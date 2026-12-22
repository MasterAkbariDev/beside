package com.beside.app.tracking

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import androidx.core.content.FileProvider
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.io.File
import java.io.FileInputStream
import java.io.RandomAccessFile
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Resumable in-app APK downloader and installer for Beside.
 *
 * - Supports HTTP Range resume (206 Partial Content) with automatic exponential backoff reconnects.
 * - Emits throttled progress events with downloaded bytes, total bytes, speed (B/s), and ETA (s).
 * - Verifies SHA-256 checksum when supplied by the server.
 * - Launches the Android package installer via FileProvider without leaving the app to a browser.
 */
object BesideApkUpdater {
  const val EVENT_NAME = "BesideApkUpdateProgress"
  private const val MAX_ATTEMPTS = 12
  private const val PROGRESS_INTERVAL_MS = 200L

  private val running = AtomicBoolean(false)
  private val cancelled = AtomicBoolean(false)

  @Volatile
  var lastState: String = "idle"
  @Volatile
  var lastDownloadedBytes: Long = 0L
  @Volatile
  var lastTotalBytes: Long = 0L
  @Volatile
  var lastSpeedBps: Double = 0.0
  @Volatile
  var lastEtaSeconds: Int = -1
  @Volatile
  var lastAttempt: Int = 0
  @Volatile
  var lastMessage: String = ""
  @Volatile
  var lastFilePath: String = ""
  @Volatile
  var lastVersion: String = ""

  private fun updatesDir(context: Context): File =
    File(context.applicationContext.cacheDir, "apk_updates").apply { mkdirs() }

  private fun safeName(version: String): String =
    version.replace(Regex("[^a-zA-Z0-9._-]+"), "_").ifBlank { "latest" }

  fun cancel() {
    cancelled.set(true)
  }

  fun canRequestPackageInstalls(context: Context): Boolean {
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      context.packageManager.canRequestPackageInstalls()
    } else {
      true
    }
  }

  fun openInstallPermissionSettings(context: Context): Boolean {
    return try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val intent = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES).apply {
          data = Uri.parse("package:${context.packageName}")
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
        true
      } else {
        true
      }
    } catch (_: Exception) {
      false
    }
  }

  fun launchInstaller(context: Context, filePath: String): Pair<Boolean, String> {
    val file = File(filePath)
    if (!file.exists() || file.length() <= 0L) {
      return Pair(false, "Downloaded installer file is missing.")
    }
    if (!canRequestPackageInstalls(context)) {
      return Pair(false, "PERMISSION_REQUIRED")
    }
    return try {
      val authority = "${context.packageName}.fileprovider"
      val uri = FileProvider.getUriForFile(context, authority, file)
      val intent = Intent(Intent.ACTION_VIEW).apply {
        setDataAndType(uri, "application/vnd.android.package-archive")
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      context.startActivity(intent)
      Pair(true, "Installer launched.")
    } catch (e: Exception) {
      Pair(false, e.message ?: "Failed to open Android package installer.")
    }
  }

  fun snapshotMap(): WritableMap = Arguments.createMap().apply {
    putString("state", lastState)
    putDouble("downloadedBytes", lastDownloadedBytes.toDouble())
    putDouble("totalBytes", lastTotalBytes.toDouble())
    putDouble("speedBytesPerSec", lastSpeedBps)
    putInt("etaSeconds", lastEtaSeconds)
    putInt("attempt", lastAttempt)
    putString("message", lastMessage)
    putString("filePath", lastFilePath)
    putString("version", lastVersion)
  }

  private fun emit(
    reactContext: ReactApplicationContext?,
    state: String,
    downloaded: Long,
    total: Long,
    speedBps: Double,
    etaSec: Int,
    attempt: Int,
    message: String,
    filePath: String = "",
    version: String = lastVersion,
  ) {
    lastState = state
    lastDownloadedBytes = downloaded
    lastTotalBytes = total
    lastSpeedBps = speedBps
    lastEtaSeconds = etaSec
    lastAttempt = attempt
    lastMessage = message
    if (filePath.isNotBlank()) lastFilePath = filePath
    lastVersion = version
    if (reactContext == null) return
    try {
      reactContext
        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
        .emit(EVENT_NAME, snapshotMap())
    } catch (_: Exception) {}
  }

  private fun sha256Hex(file: File): String {
    val digest = MessageDigest.getInstance("SHA-256")
    FileInputStream(file).use { input ->
      val buf = ByteArray(64 * 1024)
      while (true) {
        val read = input.read(buf)
        if (read <= 0) break
        digest.update(buf, 0, read)
      }
    }
    return digest.digest().joinToString("") { "%02x".format(it) }
  }

  private fun parseTotalFromContentRange(header: String?): Long {
    if (header.isNullOrBlank()) return 0L
    // e.g. "bytes 1024-2047/4096"
    val slash = header.lastIndexOf('/')
    if (slash < 0 || slash == header.length - 1) return 0L
    return header.substring(slash + 1).trim().toLongOrNull() ?: 0L
  }

  fun startDownloadAndInstall(
    reactContext: ReactApplicationContext,
    downloadUrl: String,
    version: String,
    expectedSha256: String,
    expectedSizeBytes: Long,
  ) {
    if (!running.compareAndSet(false, true)) {
      emit(reactContext, lastState, lastDownloadedBytes, lastTotalBytes, lastSpeedBps, lastEtaSeconds, lastAttempt, "Download already in progress.", lastFilePath, version)
      return
    }
    cancelled.set(false)
    lastFilePath = ""
    lastVersion = version

    Thread {
      val dir = updatesDir(reactContext)
      val safeVer = safeName(version)
      val finalFile = File(dir, "beside-update-$safeVer.apk")
      val partFile = File(dir, "beside-update-$safeVer.apk.part")

      try {
        // Reuse completed verified APK if already on disk.
        if (finalFile.exists() && finalFile.length() > 0L) {
          val matches = expectedSha256.isBlank() || sha256Hex(finalFile).equals(expectedSha256.trim(), ignoreCase = true)
          if (matches) {
            lastFilePath = finalFile.absolutePath
            val (ok, msg) = launchInstaller(reactContext, finalFile.absolutePath)
            if (ok) {
              emit(reactContext, "installing", finalFile.length(), finalFile.length(), 0.0, 0, 1, "Opening Android installer…", finalFile.absolutePath, version)
            } else if (msg == "PERMISSION_REQUIRED") {
              emit(reactContext, "permission_required", finalFile.length(), finalFile.length(), 0.0, 0, 1, "Allow Beside to install updates to finish.", finalFile.absolutePath, version)
            } else {
              emit(reactContext, "error", finalFile.length(), finalFile.length(), 0.0, -1, 1, msg, finalFile.absolutePath, version)
            }
            return@Thread
          } else {
            finalFile.delete()
          }
        }

        // Remove stale update files for other versions.
        dir.listFiles()?.forEach { f ->
          if (f.name != partFile.name && f.name != finalFile.name) {
            try { f.delete() } catch (_: Exception) {}
          }
        }

        var attempt = 0
        var totalBytes = expectedSizeBytes.coerceAtLeast(0L)
        var downloadedBytes = if (partFile.exists()) partFile.length() else 0L
        var smoothedSpeed = 0.0

        while (attempt < MAX_ATTEMPTS && !cancelled.get()) {
          attempt++
          emit(
            reactContext,
            if (attempt == 1) "connecting" else "reconnecting",
            downloadedBytes,
            totalBytes,
            smoothedSpeed,
            if (smoothedSpeed > 0 && totalBytes > downloadedBytes) ((totalBytes - downloadedBytes) / smoothedSpeed).toInt() else -1,
            attempt,
            if (attempt == 1) "Connecting to update server…" else "Connection dropped — reconnecting (attempt $attempt/$MAX_ATTEMPTS)…",
            "",
            version,
          )

          var conn: HttpURLConnection? = null
          try {
            downloadedBytes = if (partFile.exists()) partFile.length() else 0L
            conn = (URL(downloadUrl).openConnection() as HttpURLConnection).apply {
              requestMethod = "GET"
              connectTimeout = 15_000
              readTimeout = 20_000
              instanceFollowRedirects = true
              if (downloadedBytes > 0L) {
                setRequestProperty("Range", "bytes=$downloadedBytes-")
              }
            }
            val code = conn.responseCode

            // Server reports requested range is already complete.
            if (code == 416 && downloadedBytes > 0L) {
              totalBytes = downloadedBytes
              break
            }

            if (code == HttpURLConnection.HTTP_OK) {
              // Server ignored Range or starting fresh: restart file from 0.
              if (downloadedBytes > 0L) {
                partFile.delete()
                downloadedBytes = 0L
              }
              val len = conn.contentLengthLong
              if (len > 0L) totalBytes = len
            } else if (code == HttpURLConnection.HTTP_PARTIAL) {
              val rangeTotal = parseTotalFromContentRange(conn.getHeaderField("Content-Range"))
              if (rangeTotal > 0L) totalBytes = rangeTotal
              else if (conn.contentLengthLong > 0L) totalBytes = downloadedBytes + conn.contentLengthLong
            } else {
              throw RuntimeException("Server returned HTTP $code")
            }

            var windowStartMs = SystemClock.elapsedRealtime()
            var windowBytes = 0L
            var lastEmitMs = 0L

            conn.inputStream.use { input ->
              RandomAccessFile(partFile, "rw").use { raf ->
                raf.seek(downloadedBytes)
                val buf = ByteArray(32 * 1024)
                while (!cancelled.get()) {
                  val read = input.read(buf)
                  if (read <= 0) break
                  raf.write(buf, 0, read)
                  downloadedBytes += read
                  windowBytes += read

                  val now = SystemClock.elapsedRealtime()
                  val dtMs = (now - windowStartMs).coerceAtLeast(1L)
                  if (now - lastEmitMs >= PROGRESS_INTERVAL_MS) {
                    val instantSpeed = windowBytes * 1000.0 / dtMs
                    smoothedSpeed = if (smoothedSpeed <= 0.0) instantSpeed else (smoothedSpeed * 0.65 + instantSpeed * 0.35)
                    if (dtMs >= 1000L) {
                      windowStartMs = now
                      windowBytes = 0L
                    }
                    val eta = if (smoothedSpeed > 1.0 && totalBytes > downloadedBytes) {
                      ((totalBytes - downloadedBytes) / smoothedSpeed).toInt().coerceAtLeast(0)
                    } else -1
                    emit(reactContext, "downloading", downloadedBytes, totalBytes, smoothedSpeed, eta, attempt, "Downloading v$version…", "", version)
                    lastEmitMs = now
                  }
                }
                raf.fd.sync()
              }
            }

            if (cancelled.get()) {
              emit(reactContext, "cancelled", downloadedBytes, totalBytes, 0.0, -1, attempt, "Download paused. You can resume anytime.", "", version)
              return@Thread
            }

            if (totalBytes <= 0L || downloadedBytes >= totalBytes) {
              break
            }
            // Stream ended early — loop to reconnect & resume with Range.
          } catch (e: Exception) {
            if (cancelled.get()) {
              emit(reactContext, "cancelled", downloadedBytes, totalBytes, 0.0, -1, attempt, "Download paused. You can resume anytime.", "", version)
              return@Thread
            }
            if (attempt >= MAX_ATTEMPTS) {
              emit(reactContext, "error", downloadedBytes, totalBytes, 0.0, -1, attempt, e.message ?: "Download failed after $MAX_ATTEMPTS attempts.", "", version)
              return@Thread
            }
            val backoffMs = (attempt * 1500L).coerceAtMost(8000L)
            emit(
              reactContext,
              "reconnecting",
              downloadedBytes,
              totalBytes,
              0.0,
              -1,
              attempt,
              "Network interrupted — retrying in ${(backoffMs / 1000L)}s (attempt $attempt/$MAX_ATTEMPTS)…",
              "",
              version,
            )
            try { Thread.sleep(backoffMs) } catch (_: InterruptedException) {}
          } finally {
            try { conn?.disconnect() } catch (_: Exception) {}
          }
        }

        if (cancelled.get()) {
          emit(reactContext, "cancelled", downloadedBytes, totalBytes, 0.0, -1, attempt, "Download paused.", "", version)
          return@Thread
        }

        if (!partFile.exists() || partFile.length() <= 0L) {
          emit(reactContext, "error", 0L, totalBytes, 0.0, -1, attempt, "Download completed with an empty file.", "", version)
          return@Thread
        }

        if (expectedSha256.isNotBlank()) {
          emit(reactContext, "verifying", downloadedBytes, downloadedBytes, 0.0, 0, attempt, "Verifying update integrity (SHA-256)…", "", version)
          val actualSha = sha256Hex(partFile)
          if (!actualSha.equals(expectedSha256.trim(), ignoreCase = true)) {
            partFile.delete()
            emit(reactContext, "error", 0L, totalBytes, 0.0, -1, attempt, "Integrity check failed (SHA-256 mismatch). Please retry.", "", version)
            return@Thread
          }
        }

        if (finalFile.exists()) finalFile.delete()
        if (!partFile.renameTo(finalFile)) {
          partFile.copyTo(finalFile, overwrite = true)
          partFile.delete()
        }

        val finalPath = finalFile.absolutePath
        lastFilePath = finalPath
        val (ok, msg) = launchInstaller(reactContext, finalPath)
        if (ok) {
          emit(reactContext, "installing", finalFile.length(), finalFile.length(), 0.0, 0, attempt, "Opening Android installer…", finalPath, version)
        } else if (msg == "PERMISSION_REQUIRED") {
          emit(reactContext, "permission_required", finalFile.length(), finalFile.length(), 0.0, 0, attempt, "Grant Install unknown apps permission to install v$version.", finalPath, version)
        } else {
          emit(reactContext, "error", finalFile.length(), finalFile.length(), 0.0, -1, attempt, msg, finalPath, version)
        }
      } finally {
        running.set(false)
      }
    }.start()
  }
}

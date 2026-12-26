package com.beside.app.tracking

import android.app.ActivityManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.os.SystemClock
import android.provider.Settings
import androidx.core.app.NotificationCompat
import androidx.core.content.FileProvider
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.RandomAccessFile
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Background-resilient, resumable in-app APK downloader and installer for Beside.
 *
 * - Runs inside the :tracking foreground service process (stopWithTask=false) when possible
 *   so switching apps or swiping Beside from Recents does NOT kill the download.
 * - Falls back cleanly to applicationContext + partial WakeLock if service start is unavailable.
 * - Persists live download state in an atomic JSON file shared across processes.
 * - Shows a silent ongoing progress notification while downloading and a high-priority
 *   "Ready to Install — Tap to install" notification once SHA-256 verification succeeds.
 * - Supports HTTP Range resume (206 Partial Content) with automatic reconnect backoff.
 */
object BesideApkUpdater {
  const val EVENT_NAME = "BesideApkUpdateProgress"
  const val DOWNLOAD_NOTIF_ID = 4110
  private const val MAX_ATTEMPTS = 20
  private const val PROGRESS_INTERVAL_MS = 250L
  private const val NOTIF_INTERVAL_MS = 700L
  private const val STATE_FILE_NAME = "beside_apk_download_state.json"

  private val running = AtomicBoolean(false)
  private val cancelled = AtomicBoolean(false)

  @Volatile var lastState: String = "idle"
  @Volatile var lastDownloadedBytes: Long = 0L
  @Volatile var lastTotalBytes: Long = 0L
  @Volatile var lastSpeedBps: Double = 0.0
  @Volatile var lastEtaSeconds: Int = -1
  @Volatile var lastAttempt: Int = 0
  @Volatile var lastMessage: String = ""
  @Volatile var lastFilePath: String = ""
  @Volatile var lastVersion: String = ""
  @Volatile private var lastNotifMs: Long = 0L

  private fun updatesDir(context: Context): File =
    File(context.applicationContext.cacheDir, "apk_updates").apply { mkdirs() }

  private fun stateFile(context: Context): File =
    File(context.applicationContext.filesDir, STATE_FILE_NAME)

  private fun cancelFlagFile(context: Context): File =
    File(context.applicationContext.filesDir, "beside_apk_download.cancel")

  private fun safeName(version: String, sha256: String = ""): String {
    val ver = version.replace(Regex("[^a-zA-Z0-9._-]+"), "_").ifBlank { "latest" }
    val tag = sha256.trim().lowercase().replace(Regex("[^a-f0-9]+"), "").take(8)
    return if (tag.isNotBlank()) "$ver-$tag" else ver
  }

  fun clearCachedUpdate(context: Context) {
    try {
      updatesDir(context).listFiles()?.forEach { f ->
        try { f.delete() } catch (_: Exception) {}
      }
      lastFilePath = ""
    } catch (_: Exception) {}
  }

  fun cancel(context: Context? = null) {
    cancelled.set(true)
    if (context != null) {
      try { cancelFlagFile(context).writeText("1") } catch (_: Exception) {}
      try {
        val intent = Intent(context.applicationContext, BesideLocationService::class.java).apply {
          action = BesideLocationService.ACTION_CANCEL_APK_DOWNLOAD
        }
        context.applicationContext.startService(intent)
      } catch (_: Exception) {}
    }
  }

  private fun isCancelRequested(context: Context): Boolean {
    if (cancelled.get()) return true
    return try { cancelFlagFile(context).exists() } catch (_: Exception) { false }
  }

  private fun clearCancelFlag(context: Context) {
    cancelled.set(false)
    try { cancelFlagFile(context).delete() } catch (_: Exception) {}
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

  private fun buildInstallerIntent(context: Context, file: File): Intent {
    val authority = "${context.packageName}.fileprovider"
    val uri = FileProvider.getUriForFile(context, authority, file)
    return Intent(Intent.ACTION_VIEW).apply {
      setDataAndType(uri, "application/vnd.android.package-archive")
      addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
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
      context.startActivity(buildInstallerIntent(context.applicationContext, file))
      Pair(true, "Installer launched.")
    } catch (e: Exception) {
      Pair(false, e.message ?: "Failed to open Android package installer.")
    }
  }

  private fun isAppInForeground(context: Context): Boolean {
    return try {
      val am = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
      val procs = am.runningAppProcesses ?: return false
      procs.any {
        it.processName == context.packageName &&
          it.importance == ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND
      }
    } catch (_: Exception) {
      false
    }
  }

  private fun ensureUpdateChannel(context: Context): NotificationManager {
    val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      if (nm.getNotificationChannel(BesideBackgroundPrefs.UPDATE_CHANNEL_ID) == null) {
        val channel = NotificationChannel(
          BesideBackgroundPrefs.UPDATE_CHANNEL_ID,
          "App Updates",
          NotificationManager.IMPORTANCE_HIGH
        ).apply {
          description = "Progress and ready-to-install alerts for Beside updates"
        }
        nm.createNotificationChannel(channel)
      }
    }
    return nm
  }

  private fun notifIcon(context: Context): Int {
    val statIcon = context.resources.getIdentifier("ic_stat_beside", "drawable", context.packageName)
    return if (statIcon != 0) statIcon
    else if (context.applicationInfo.icon != 0) context.applicationInfo.icon
    else android.R.drawable.stat_sys_download
  }

  private fun openUpdatesPendingIntent(context: Context): PendingIntent {
    val deepLink = Intent(Intent.ACTION_VIEW, Uri.parse("beside://updates")).apply {
      setPackage(context.packageName)
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    }
    return PendingIntent.getActivity(
      context,
      4111,
      deepLink,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
  }

  private fun postProgressNotification(
    context: Context,
    version: String,
    downloaded: Long,
    total: Long,
    text: String,
    indeterminate: Boolean,
    force: Boolean = false
  ) {
    val now = SystemClock.elapsedRealtime()
    if (!force && now - lastNotifMs < NOTIF_INTERVAL_MS) return
    lastNotifMs = now
    try {
      val nm = ensureUpdateChannel(context)
      val pct = if (total > 0L) ((downloaded * 100L) / total).toInt().coerceIn(0, 100) else 0
      val notif = NotificationCompat.Builder(context, BesideBackgroundPrefs.UPDATE_CHANNEL_ID)
        .setSmallIcon(notifIcon(context))
        .setColor(0xFFF08A9D.toInt())
        .setContentTitle("Updating Beside v$version")
        .setContentText(text)
        .setProgress(100, pct, indeterminate)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setPriority(NotificationCompat.PRIORITY_LOW)
        .setContentIntent(openUpdatesPendingIntent(context))
        .build()
      nm.notify(DOWNLOAD_NOTIF_ID, notif)
    } catch (_: Exception) {}
  }

  private fun postReadyToInstallNotification(context: Context, version: String, file: File) {
    try {
      val nm = ensureUpdateChannel(context)
      val pending = if (canRequestPackageInstalls(context)) {
        PendingIntent.getActivity(
          context,
          4112,
          buildInstallerIntent(context, file),
          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
      } else {
        openUpdatesPendingIntent(context)
      }
      val body = if (canRequestPackageInstalls(context)) {
        "Download complete & verified. Tap to install Beside v$version."
      } else {
        "Download complete. Tap to allow installs and finish updating to v$version."
      }
      val notif = NotificationCompat.Builder(context, BesideBackgroundPrefs.UPDATE_CHANNEL_ID)
        .setSmallIcon(notifIcon(context))
        .setColor(0xFFF08A9D.toInt())
        .setContentTitle("Beside v$version is ready to install")
        .setContentText(body)
        .setStyle(NotificationCompat.BigTextStyle().bigText(body))
        .setAutoCancel(true)
        .setOngoing(false)
        .setPriority(NotificationCompat.PRIORITY_HIGH)
        .setDefaults(NotificationCompat.DEFAULT_ALL)
        .setContentIntent(pending)
        .build()
      nm.notify(DOWNLOAD_NOTIF_ID, notif)
    } catch (_: Exception) {}
  }

  private fun postInterruptedNotification(context: Context, version: String, message: String) {
    try {
      val nm = ensureUpdateChannel(context)
      val notif = NotificationCompat.Builder(context, BesideBackgroundPrefs.UPDATE_CHANNEL_ID)
        .setSmallIcon(notifIcon(context))
        .setColor(0xFFF08A9D.toInt())
        .setContentTitle("Beside v$version download paused")
        .setContentText("$message Tap to resume.")
        .setAutoCancel(true)
        .setOngoing(false)
        .setPriority(NotificationCompat.PRIORITY_DEFAULT)
        .setContentIntent(openUpdatesPendingIntent(context))
        .build()
      nm.notify(DOWNLOAD_NOTIF_ID, notif)
    } catch (_: Exception) {}
  }

  private fun persistState(
    context: Context,
    state: String,
    downloaded: Long,
    total: Long,
    speedBps: Double,
    etaSec: Int,
    attempt: Int,
    message: String,
    filePath: String,
    version: String
  ) {
    try {
      val obj = JSONObject()
        .put("state", state)
        .put("downloadedBytes", downloaded)
        .put("totalBytes", total)
        .put("speedBytesPerSec", speedBps)
        .put("etaSeconds", etaSec)
        .put("attempt", attempt)
        .put("message", message)
        .put("filePath", filePath)
        .put("version", version)
        .put("updatedAtMs", System.currentTimeMillis())
      val target = stateFile(context)
      val tmp = File(target.parentFile, "${target.name}.tmp.${android.os.Process.myPid()}")
      FileOutputStream(tmp).use { fos ->
        fos.write(obj.toString().toByteArray(Charsets.UTF_8))
        fos.fd.sync()
      }
      if (!tmp.renameTo(target)) {
        tmp.copyTo(target, overwrite = true)
        tmp.delete()
      }
    } catch (_: Exception) {}
  }

  fun snapshotMap(context: Context? = null): WritableMap {
    if (context != null) {
      try {
        val f = stateFile(context)
        if (f.exists()) {
          val obj = JSONObject(f.readText(Charsets.UTF_8))
          return Arguments.createMap().apply {
            putString("state", obj.optString("state", lastState))
            putDouble("downloadedBytes", obj.optDouble("downloadedBytes", lastDownloadedBytes.toDouble()))
            putDouble("totalBytes", obj.optDouble("totalBytes", lastTotalBytes.toDouble()))
            putDouble("speedBytesPerSec", obj.optDouble("speedBytesPerSec", lastSpeedBps))
            putInt("etaSeconds", obj.optInt("etaSeconds", lastEtaSeconds))
            putInt("attempt", obj.optInt("attempt", lastAttempt))
            putString("message", obj.optString("message", lastMessage))
            putString("filePath", obj.optString("filePath", lastFilePath))
            putString("version", obj.optString("version", lastVersion))
          }
        }
      } catch (_: Exception) {}
    }
    return Arguments.createMap().apply {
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
  }

  private fun emit(
    appCtx: Context,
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
    persistState(appCtx, state, downloaded, total, speedBps, etaSec, attempt, message, lastFilePath, version)
    if (reactContext == null) return
    try {
      reactContext
        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
        .emit(EVENT_NAME, snapshotMap(appCtx))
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

  private fun isValidApkArchive(context: Context, file: File): Boolean {
    return try {
      val info = context.packageManager.getPackageArchiveInfo(file.absolutePath, 0)
      info != null && info.packageName == context.packageName
    } catch (_: Exception) {
      false
    }
  }

  private fun parseTotalFromContentRange(header: String?): Long {
    if (header.isNullOrBlank()) return 0L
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
    val appCtx = reactContext.applicationContext
    clearCancelFlag(appCtx)

    // Prefer executing inside the :tracking foreground service (stopWithTask=false) so
    // switching apps or swiping Beside from Recents cannot kill the update download.
    val dispatchedToService = try {
      val intent = Intent(appCtx, BesideLocationService::class.java).apply {
        action = BesideLocationService.ACTION_DOWNLOAD_APK
        putExtra("downloadUrl", downloadUrl)
        putExtra("version", version)
        putExtra("expectedSha256", expectedSha256)
        putExtra("expectedSizeBytes", expectedSizeBytes)
      }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        appCtx.startForegroundService(intent)
      } else {
        appCtx.startService(intent)
      }
      emit(appCtx, reactContext, "connecting", 0L, expectedSizeBytes.coerceAtLeast(0L), 0.0, -1, 1, "Starting background download for v$version…", "", version)
      true
    } catch (_: Exception) {
      false
    }

    if (!dispatchedToService) {
      runDownloadWorker(appCtx, reactContext, downloadUrl, version, expectedSha256, expectedSizeBytes)
    }
  }

  fun runDownloadWorker(
    appCtx: Context,
    reactContext: ReactApplicationContext?,
    downloadUrl: String,
    version: String,
    expectedSha256: String,
    expectedSizeBytes: Long,
  ) {
    if (!running.compareAndSet(false, true)) {
      emit(appCtx, reactContext, lastState, lastDownloadedBytes, lastTotalBytes, lastSpeedBps, lastEtaSeconds, lastAttempt, "Download already in progress.", lastFilePath, version)
      return
    }
    clearCancelFlag(appCtx)
    lastFilePath = ""
    lastVersion = version

    Thread {
      val pm = appCtx.getSystemService(Context.POWER_SERVICE) as PowerManager
      val wakeLock = try {
        pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "beside:apk_update").apply {
          setReferenceCounted(false)
          acquire(10 * 60_000L)
        }
      } catch (_: Exception) { null }

      val dir = updatesDir(appCtx)
      val safeVer = safeName(version, expectedSha256)
      val finalFile = File(dir, "beside-update-$safeVer.apk")
      val partFile = File(dir, "beside-update-$safeVer.apk.part")
      val validatorFile = File(dir, "beside-update-$safeVer.validator")

      try {
        // Reuse completed verified APK if already on disk.
        if (finalFile.exists() && finalFile.length() > 0L) {
          val matches = (expectedSha256.isBlank() || sha256Hex(finalFile).equals(expectedSha256.trim(), ignoreCase = true)) &&
            isValidApkArchive(appCtx, finalFile)
          if (matches) {
            finishWithVerifiedApk(appCtx, reactContext, finalFile, version, 1)
            return@Thread
          } else {
            finalFile.delete()
          }
        }

        // Remove stale update files for other versions or previous builds of the same version.
        dir.listFiles()?.forEach { f ->
          if (f.name != partFile.name && f.name != finalFile.name && f.name != validatorFile.name) {
            try { f.delete() } catch (_: Exception) {}
          }
        }

        var attempt = 0
        var totalBytes = expectedSizeBytes.coerceAtLeast(0L)
        var downloadedBytes = if (partFile.exists()) partFile.length() else 0L
        var smoothedSpeed = 0.0

        while (attempt < MAX_ATTEMPTS && !isCancelRequested(appCtx)) {
          attempt++
          val connectMsg = if (attempt == 1) "Downloading in background…" else "Reconnecting (attempt $attempt/$MAX_ATTEMPTS)…"
          emit(appCtx, reactContext, if (attempt == 1) "connecting" else "reconnecting", downloadedBytes, totalBytes, smoothedSpeed, -1, attempt, connectMsg, "", version)
          postProgressNotification(appCtx, version, downloadedBytes, totalBytes, connectMsg, totalBytes <= 0L, force = true)

          var conn: HttpURLConnection? = null
          try {
            downloadedBytes = if (partFile.exists()) partFile.length() else 0L
            val savedValidator = try {
              if (validatorFile.exists()) validatorFile.readText(Charsets.UTF_8).trim() else ""
            } catch (_: Exception) { "" }
            conn = (URL(downloadUrl).openConnection() as HttpURLConnection).apply {
              requestMethod = "GET"
              connectTimeout = 20_000
              readTimeout = 30_000
              instanceFollowRedirects = true
              if (downloadedBytes > 0L) {
                setRequestProperty("Range", "bytes=$downloadedBytes-")
                // Send If-Range so if the server APK changed mid-resume, the server sends 200 OK
                // from byte 0 instead of splicing two incompatible APKs together.
                if (savedValidator.isNotBlank()) {
                  setRequestProperty("If-Range", savedValidator)
                }
              }
            }
            val code = conn.responseCode

            val newValidator = conn.getHeaderField("ETag")?.trim()?.takeIf { it.isNotBlank() }
              ?: conn.getHeaderField("Last-Modified")?.trim()?.takeIf { it.isNotBlank() }
              ?: ""
            if (newValidator.isNotBlank()) {
              try { validatorFile.writeText(newValidator) } catch (_: Exception) {}
            }

            if (code == 416 && downloadedBytes > 0L) {
              totalBytes = downloadedBytes
              break
            }

            if (code == HttpURLConnection.HTTP_OK) {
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
                while (!isCancelRequested(appCtx)) {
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
                    val pct = if (totalBytes > 0L) ((downloadedBytes * 100L) / totalBytes).toInt().coerceIn(0, 100) else 0
                    emit(appCtx, reactContext, "downloading", downloadedBytes, totalBytes, smoothedSpeed, eta, attempt, "Downloading v$version ($pct%) — continues in background", "", version)
                    postProgressNotification(appCtx, version, downloadedBytes, totalBytes, "$pct% downloaded • safe to leave app", totalBytes <= 0L)
                    lastEmitMs = now
                  }
                }
                raf.fd.sync()
              }
            }

            if (isCancelRequested(appCtx)) {
              emit(appCtx, reactContext, "cancelled", downloadedBytes, totalBytes, 0.0, -1, attempt, "Download paused. You can resume anytime.", "", version)
              postInterruptedNotification(appCtx, version, "Download paused.")
              return@Thread
            }

            if (totalBytes <= 0L || downloadedBytes >= totalBytes) {
              break
            }
          } catch (e: Exception) {
            if (isCancelRequested(appCtx)) {
              emit(appCtx, reactContext, "cancelled", downloadedBytes, totalBytes, 0.0, -1, attempt, "Download paused. You can resume anytime.", "", version)
              postInterruptedNotification(appCtx, version, "Download paused.")
              return@Thread
            }
            if (attempt >= MAX_ATTEMPTS) {
              val msg = e.message ?: "Download failed after $MAX_ATTEMPTS attempts."
              emit(appCtx, reactContext, "error", downloadedBytes, totalBytes, 0.0, -1, attempt, msg, "", version)
              postInterruptedNotification(appCtx, version, msg)
              return@Thread
            }
            val backoffMs = (attempt * 1500L).coerceAtMost(8000L)
            val retryMsg = "Network interrupted — retrying in ${(backoffMs / 1000L)}s ($attempt/$MAX_ATTEMPTS)…"
            emit(appCtx, reactContext, "reconnecting", downloadedBytes, totalBytes, 0.0, -1, attempt, retryMsg, "", version)
            postProgressNotification(appCtx, version, downloadedBytes, totalBytes, retryMsg, true, force = true)
            try { Thread.sleep(backoffMs) } catch (_: InterruptedException) {}
          } finally {
            try { conn?.disconnect() } catch (_: Exception) {}
          }
        }

        if (isCancelRequested(appCtx)) {
          emit(appCtx, reactContext, "cancelled", downloadedBytes, totalBytes, 0.0, -1, attempt, "Download paused.", "", version)
          postInterruptedNotification(appCtx, version, "Download paused.")
          return@Thread
        }

        if (!partFile.exists() || partFile.length() <= 0L) {
          emit(appCtx, reactContext, "error", 0L, totalBytes, 0.0, -1, attempt, "Download completed with an empty file.", "", version)
          postInterruptedNotification(appCtx, version, "Empty file received.")
          return@Thread
        }

        if (expectedSha256.isNotBlank()) {
          emit(appCtx, reactContext, "verifying", downloadedBytes, downloadedBytes, 0.0, 0, attempt, "Verifying update integrity (SHA-256)…", "", version)
          postProgressNotification(appCtx, version, downloadedBytes, downloadedBytes, "Verifying SHA-256 checksum…", true, force = true)
          val actualSha = sha256Hex(partFile)
          if (!actualSha.equals(expectedSha256.trim(), ignoreCase = true)) {
            partFile.delete()
            emit(appCtx, reactContext, "error", 0L, totalBytes, 0.0, -1, attempt, "Integrity check failed (SHA-256 mismatch). Please retry.", "", version)
            postInterruptedNotification(appCtx, version, "Integrity check failed.")
            return@Thread
          }
        }

        if (!isValidApkArchive(appCtx, partFile)) {
          partFile.delete()
          try { validatorFile.delete() } catch (_: Exception) {}
          emit(appCtx, reactContext, "error", 0L, totalBytes, 0.0, -1, attempt, "Downloaded APK file appears corrupted. Please retry.", "", version)
          postInterruptedNotification(appCtx, version, "Corrupted APK file.")
          return@Thread
        }

        if (finalFile.exists()) finalFile.delete()
        if (!partFile.renameTo(finalFile)) {
          partFile.copyTo(finalFile, overwrite = true)
          partFile.delete()
        }
        try { validatorFile.delete() } catch (_: Exception) {}

        finishWithVerifiedApk(appCtx, reactContext, finalFile, version, attempt)
      } finally {
        try {
          if (wakeLock?.isHeld == true) wakeLock.release()
        } catch (_: Exception) {}
        running.set(false)
      }
    }.start()
  }

  private fun finishWithVerifiedApk(
    appCtx: Context,
    reactContext: ReactApplicationContext?,
    finalFile: File,
    version: String,
    attempt: Int
  ) {
    val finalPath = finalFile.absolutePath
    lastFilePath = finalPath
    val size = finalFile.length()
    // Always post a high-priority "Ready to install" notification so even if the user
    // closed or switched away from Beside, tapping it immediately launches the installer.
    postReadyToInstallNotification(appCtx, version, finalFile)

    if (!canRequestPackageInstalls(appCtx)) {
      emit(appCtx, reactContext, "permission_required", size, size, 0.0, 0, attempt, "Download complete! Allow Install unknown apps to finish updating to v$version.", finalPath, version)
      return
    }

    if (isAppInForeground(appCtx)) {
      val (ok, msg) = launchInstaller(appCtx, finalPath)
      if (ok) {
        emit(appCtx, reactContext, "installing", size, size, 0.0, 0, attempt, "Opening Android installer…", finalPath, version)
      } else {
        emit(appCtx, reactContext, "ready_to_install", size, size, 0.0, 0, attempt, "Ready to install v$version — tap Install below or the notification.", finalPath, version)
      }
    } else {
      emit(appCtx, reactContext, "ready_to_install", size, size, 0.0, 0, attempt, "Download complete! Tap Install v$version or the notification to finish.", finalPath, version)
    }
  }
}

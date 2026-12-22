package com.beside.app.tracking

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Log
import com.beside.app.BuildConfig
import com.beside.app.MainApplication
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/**
 * Self-hosted background update manager for Beside.
 *
 * - Downloads verified Hermes JS bundles (~2-3 MB) silently from the Beside server.
 * - Verifies SHA-256 checksums before staging.
 * - Tracks the currently running version in memory separately from any downloaded pending version,
 *   so the UI only displays the version actually loaded right now.
 * - Automatically rolls back to the built-in app bundle if a downloaded bundle fails
 *   to boot on the first attempt.
 */
object BesideOtaManager {
  private const val PREFS = "beside_ota_prefs"
  private const val KEY_STORED_VERSION = "active_version"
  private const val KEY_STORED_RUNTIME = "active_runtime_version"
  private const val KEY_BOOT_ATTEMPTS = "boot_attempts"
  private const val KEY_LAST_ERROR = "last_error"
  private const val MAX_BOOT_ATTEMPTS = 2

  @Volatile
  private var loadedVersion: String = BuildConfig.VERSION_NAME

  @Volatile
  private var loadedFromOta: Boolean = false

  private fun otaDir(context: Context): File = File(context.filesDir, "beside_ota")
  private fun activeBundleFile(context: Context): File = File(otaDir(context), "active/index.android.bundle")
  private fun stagingBundleFile(context: Context): File = File(otaDir(context), "staging/index.android.bundle")

  fun getRuntimeVersion(): String =
    "${BuildConfig.VERSION_NAME}-native.${BuildConfig.VERSION_CODE}"

  /** Returns ONLY the version currently loaded in the JS engine right now. */
  fun getRunningVersion(): String = loadedVersion

  /** Returns the downloaded version waiting on disk if it differs from the running version, else empty. */
  fun getPendingVersion(context: Context): String {
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val file = activeBundleFile(context)
    val savedRuntime = prefs.getString(KEY_STORED_RUNTIME, "") ?: ""
    val storedVer = prefs.getString(KEY_STORED_VERSION, "") ?: ""
    if (!file.exists() || file.length() <= 0L || savedRuntime != getRuntimeVersion() || storedVer.isBlank()) {
      return ""
    }
    return if (storedVer != loadedVersion) storedVer else ""
  }

  fun hasPendingUpdate(context: Context): Boolean = getPendingVersion(context).isNotBlank()

  fun hasActiveOtaBundle(context: Context): Boolean {
    return loadedFromOta && activeBundleFile(context).exists()
  }

  fun getLastError(context: Context): String {
    return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      .getString(KEY_LAST_ERROR, "") ?: ""
  }

  /**
   * Called dynamically by MainApplication's ReactHostDelegate whenever the JS engine loads or reloads.
   * Returns null to use the built-in app bundle, or the verified on-disk Hermes bundle path.
   */
  fun getActiveBundlePath(context: Context): String? {
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val bundleFile = activeBundleFile(context)
    val currentRuntime = getRuntimeVersion()
    if (!bundleFile.exists() || bundleFile.length() <= 0L) {
      loadedVersion = BuildConfig.VERSION_NAME
      loadedFromOta = false
      return null
    }

    val savedRuntime = prefs.getString(KEY_STORED_RUNTIME, "") ?: ""
    if (savedRuntime != currentRuntime) {
      clearActiveBundle(context, "")
      loadedVersion = BuildConfig.VERSION_NAME
      loadedFromOta = false
      return null
    }

    val attempts = prefs.getInt(KEY_BOOT_ATTEMPTS, 0)
    if (attempts >= MAX_BOOT_ATTEMPTS) {
      clearActiveBundle(context, "Restored previous version automatically after a startup issue.")
      loadedVersion = BuildConfig.VERSION_NAME
      loadedFromOta = false
      return null
    }

    prefs.edit().putInt(KEY_BOOT_ATTEMPTS, attempts + 1).apply()
    loadedVersion = prefs.getString(KEY_STORED_VERSION, BuildConfig.VERSION_NAME) ?: BuildConfig.VERSION_NAME
    loadedFromOta = true
    Log.i("BesideOta", "Loading downloaded version $loadedVersion")
    return bundleFile.absolutePath
  }

  /** Called from JS once the app mounts cleanly to reset the rollback watchdog. */
  fun confirmBoot(context: Context) {
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      .edit()
      .putInt(KEY_BOOT_ATTEMPTS, 0)
      .apply()
  }

  fun clearActiveBundle(context: Context, errorMsg: String = "") {
    try {
      activeBundleFile(context).delete()
      stagingBundleFile(context).delete()
    } catch (_: Exception) {}
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      .edit()
      .remove(KEY_STORED_VERSION)
      .remove(KEY_STORED_RUNTIME)
      .putInt(KEY_BOOT_ATTEMPTS, 0)
      .putString(KEY_LAST_ERROR, errorMsg)
      .apply()
  }

  /**
   * Downloads the Hermes JS bundle in the background, verifies SHA-256, and stages it on disk.
   * Does NOT alter loadedVersion until the JS engine actually reloads the new bundle.
   */
  fun downloadAndInstall(
    context: Context,
    bundleUrl: String,
    version: String,
    runtimeVersion: String,
    expectedSha256: String
  ): Pair<Boolean, String> {
    val currentRuntime = getRuntimeVersion()
    if (runtimeVersion.isNotBlank() && runtimeVersion != currentRuntime) {
      return Pair(false, "A full app update is required for version $version.")
    }

    // Already downloaded and waiting on disk
    if (getPendingVersion(context) == version) {
      return Pair(true, "Version $version is ready and will apply automatically in the background.")
    }

    val staging = stagingBundleFile(context)
    val active = activeBundleFile(context)
    staging.parentFile?.mkdirs()
    active.parentFile?.mkdirs()

    var conn: HttpURLConnection? = null
    return try {
      conn = (URL(bundleUrl).openConnection() as HttpURLConnection).apply {
        requestMethod = "GET"
        connectTimeout = 15_000
        readTimeout = 45_000
        instanceFollowRedirects = true
      }
      val code = conn.responseCode
      if (code !in 200..299) {
        return Pair(false, "Could not download update right now (HTTP $code).")
      }

      val digest = MessageDigest.getInstance("SHA-256")
      var totalBytes = 0L
      conn.inputStream.use { input ->
        FileOutputStream(staging).use { output ->
          val buf = ByteArray(16 * 1024)
          while (true) {
            val read = input.read(buf)
            if (read <= 0) break
            output.write(buf, 0, read)
            digest.update(buf, 0, read)
            totalBytes += read
          }
          output.fd.sync()
        }
      }

      if (totalBytes <= 0L) {
        staging.delete()
        return Pair(false, "Update download was incomplete.")
      }

      if (expectedSha256.isBlank()) {
        staging.delete()
        return Pair(false, "Update verification checksum is missing.")
      }
      val actualSha = digest.digest().joinToString("") { "%02x".format(it) }
      if (!actualSha.equals(expectedSha256.trim(), ignoreCase = true)) {
        staging.delete()
        return Pair(false, "Update verification failed. Will retry later.")
      }

      if (active.exists()) active.delete()
      val moved = staging.renameTo(active)
      if (!moved) {
        staging.copyTo(active, overwrite = true)
        staging.delete()
      }

      context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        .edit()
        .putString(KEY_STORED_VERSION, version)
        .putString(KEY_STORED_RUNTIME, currentRuntime)
        .putInt(KEY_BOOT_ATTEMPTS, 0)
        .putString(KEY_LAST_ERROR, "")
        .apply()

      Log.i("BesideOta", "Downloaded version $version")
      Pair(true, "Version $version downloaded. It will apply when you reopen Beside or select Apply Now.")
    } catch (e: Exception) {
      try { staging.delete() } catch (_: Exception) {}
      Pair(false, e.message ?: "Could not download update.")
    } finally {
      try { conn?.disconnect() } catch (_: Exception) {}
    }
  }

  /** Reloads the JS engine in-place without killing BesideLocationService or showing a gray screen. */
  fun reloadJsEngine(context: Context, reason: String = "Beside update") {
    val app = context.applicationContext as? MainApplication ?: return
    Handler(Looper.getMainLooper()).post {
      try {
        app.reactHost.reload(reason)
      } catch (_: Exception) {
        // Ignore if host is not initialized yet
      }
    }
  }
}

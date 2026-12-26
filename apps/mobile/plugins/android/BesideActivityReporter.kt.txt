package com.beside.app.tracking

import android.content.Context
import android.os.SystemClock
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * Monitors whether the paired partner currently has Beside open in foreground.
 * Drives both foreground-app reporting AND adaptive live-location boost cadence
 * so the viewing partner receives fresh, accurate updates within seconds.
 */
class BesideActivityReporter(
  private val context: Context,
  private val onViewingChanged: ((Boolean) -> Unit)? = null
) {
  private val poller = Executors.newSingleThreadExecutor()
  private val reporter = Executors.newSingleThreadScheduledExecutor()
  @Volatile private var running = false
  @Volatile private var activeUntil = 0L
  @Volatile private var lastActive = false
  @Volatile private var connection: HttpURLConnection? = null
  private var lastName: String? = null
  private var lastSentAt = 0L

  val isPartnerViewing: Boolean
    get() = running && SystemClock.elapsedRealtime() < activeUntil

  fun start() {
    running = true
    poller.execute { pollViews() }
    reporter.scheduleWithFixedDelay({
      try { reportIfViewing() } catch (_: Exception) {}
    }, 0, 2, TimeUnit.SECONDS)
  }

  fun stop() {
    running = false
    activeUntil = 0L
    lastActive = false
    connection?.disconnect()
    poller.shutdownNow()
    reporter.shutdownNow()
  }

  private fun pollViews() {
    var revision = -1L
    while (running && !Thread.currentThread().isInterrupted) {
      try {
        val base = BesideBackgroundPrefs.getServerBaseUrl(context)
        var token = BesideBackgroundPrefs.getAccessToken(context)
        if (base.isBlank() || token.isBlank()) { Thread.sleep(5_000); continue }
        val conn = (URL("$base/v1/partner-view?wait=1&since=$revision").openConnection() as HttpURLConnection).apply {
          connectTimeout = 10_000
          readTimeout = 135_000
          setRequestProperty("Authorization", "Bearer $token")
        }
        connection = conn
        try {
          val code = conn.responseCode
          if (code == 401) {
            token = BesideLocationService.refreshAccessToken(context, base) ?: run {
              activeUntil = 0L
              revision = -1L
              Thread.sleep(30_000)
              ""
            }
            if (token.isNotBlank()) continue
            continue
          }
          if (code != 200) {
            activeUntil = 0L
            revision = -1L
            if (lastActive) {
              lastActive = false
              onViewingChanged?.invoke(false)
            }
            Thread.sleep(15_000)
            continue
          }
          val result = conn.inputStream.bufferedReader().use { JSONObject(it.readText()) }
          revision = result.optLong("revision", -1L)
          val active = result.optBoolean("active") || result.optBoolean("fastLocation")
          val remaining = if (active) result.optLong("expiresInMs", 0L).coerceIn(0L, 35_000L) else 0L
          activeUntil = SystemClock.elapsedRealtime() + remaining
          val nowActive = remaining > 0L
          if (nowActive != lastActive) {
            lastActive = nowActive
            onViewingChanged?.invoke(nowActive)
          }
        } finally { conn.disconnect(); connection = null }
      } catch (_: InterruptedException) { return }
      catch (_: Exception) {
        activeUntil = 0L
        revision = -1L
        if (lastActive) {
          lastActive = false
          onViewingChanged?.invoke(false)
        }
        try { Thread.sleep(4_000) } catch (_: InterruptedException) { return }
      }
    }
  }

  private fun reportIfViewing() {
    val now = SystemClock.elapsedRealtime()
    if (!running || now >= activeUntil) { lastName = null; lastSentAt = 0L; return }
    val name = BesideBackgroundPrefs.readForegroundAppName(context)
    if (name == lastName && now - lastSentAt < 8_000L) return
    val base = BesideBackgroundPrefs.getServerBaseUrl(context)
    val token = BesideBackgroundPrefs.getAccessToken(context)
    if (base.isBlank() || token.isBlank() || SystemClock.elapsedRealtime() >= activeUntil) return
    val conn = (URL("$base/v1/active-app").openConnection() as HttpURLConnection).apply {
      requestMethod = "POST"
      connectTimeout = 5_000
      readTimeout = 5_000
      doOutput = true
      setRequestProperty("Authorization", "Bearer $token")
      setRequestProperty("Content-Type", "application/json")
    }
    try {
      conn.outputStream.use { it.write(JSONObject().put("name", name).toString().toByteArray(Charsets.UTF_8)) }
      if (conn.responseCode in 200..299) { lastName = name; lastSentAt = now }
    } finally { conn.disconnect() }
  }
}

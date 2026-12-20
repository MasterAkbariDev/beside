package com.beside.app.tracking

import android.content.Context
import android.os.SystemClock
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/** Reads app usage only while a paired viewer has a live viewing session. */
class BesideActivityReporter(private val context: Context) {
  private val poller = Executors.newSingleThreadExecutor()
  private val reporter = Executors.newSingleThreadScheduledExecutor()
  @Volatile private var running = false
  @Volatile private var activeUntil = 0L
  @Volatile private var connection: HttpURLConnection? = null
  private var lastName: String? = null
  private var lastSentAt = 0L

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
    connection?.disconnect()
    poller.shutdownNow()
    reporter.shutdownNow()
  }

  private fun pollViews() {
    var revision = -1L
    while (running && !Thread.currentThread().isInterrupted) {
      try {
        val base = BesideBackgroundPrefs.getServerBaseUrl(context)
        val token = BesideBackgroundPrefs.getAccessToken(context)
        if (base.isBlank() || token.isBlank()) { Thread.sleep(5_000); continue }
        val conn = (URL("$base/v1/partner-view?wait=1&since=$revision").openConnection() as HttpURLConnection).apply {
          connectTimeout = 10_000
          readTimeout = 135_000
          setRequestProperty("Authorization", "Bearer $token")
        }
        connection = conn
        try {
          if (conn.responseCode != 200) { activeUntil = 0L; revision = -1L; Thread.sleep(60_000); continue }
          val result = conn.inputStream.bufferedReader().use { JSONObject(it.readText()) }
          revision = result.optLong("revision", -1L)
          val remaining = if (result.optBoolean("active")) result.optLong("expiresInMs", 0L).coerceIn(0L, 25_000L) else 0L
          activeUntil = SystemClock.elapsedRealtime() + remaining
        } finally { conn.disconnect(); connection = null }
      } catch (_: InterruptedException) { return }
      catch (_: Exception) {
        activeUntil = 0L
        revision = -1L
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

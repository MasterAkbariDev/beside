package com.beside.app.tracking

import android.Manifest
import android.annotation.SuppressLint
import android.app.NotificationChannel
import android.app.AppOpsManager
import android.app.NotificationManager
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.wifi.WifiManager
import android.os.BatteryManager
import android.os.Build
import android.os.PowerManager
import android.telephony.TelephonyManager
import android.widget.RemoteViews
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import java.io.File
import java.io.FileOutputStream
import java.io.RandomAccessFile
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/**
 * Shared preferences and native device telemetry helpers used by
 * BesideLocationService, BesideTrackingWorker, BesideBootReceiver, and BesideTrackingModule.
 */
object BesideBackgroundPrefs {
  private const val PREFS_NAME = "beside_bg_sync_prefs"

  const val PERSISTENT_CHANNEL_ID = "beside_persistent_partner"
  const val EVENT_CHANNEL_ID = "beside_partner_events"
  const val UPDATE_CHANNEL_ID = "beside_app_updates"
  const val PERSISTENT_NOTIF_ID = 4102
  const val UPDATE_NOTIF_ID = 4109

  @Volatile
  var overrideNetworkType: Int = 0 // TelephonyDisplayInfo.OVERRIDE_NETWORK_TYPE_*

  private val stateLock = Any()

  private fun stateFile(context: Context): File =
    File(context.applicationContext.filesDir, "beside_bg_sync_state.json")

  private fun lockFile(context: Context): File =
    File(context.applicationContext.filesDir, "beside_bg_sync_state.lock")

  private fun <T> withCrossProcessLock(context: Context, block: () -> T): T {
    synchronized(stateLock) {
      return try {
        val lf = lockFile(context)
        lf.parentFile?.mkdirs()
        RandomAccessFile(lf, "rw").use { raf ->
          raf.channel.lock().use {
            block()
          }
        }
      } catch (_: Exception) {
        block()
      }
    }
  }

  private fun readStateLocked(context: Context): JSONObject {
    val f = stateFile(context)
    if (f.exists()) {
      try {
        val raw = f.readText(Charsets.UTF_8)
        if (raw.isNotBlank()) return JSONObject(raw)
      } catch (_: Exception) {}
    }
    // One-time migration from legacy SharedPreferences
    val sp = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    val obj = JSONObject()
    for ((k, v) in sp.all) {
      if (v != null) obj.put(k, v)
    }
    if (obj.length() > 0) {
      writeStateLocked(context, obj)
    }
    return obj
  }

  private fun readState(context: Context): JSONObject =
    withCrossProcessLock(context) { readStateLocked(context) }

  private fun updateState(context: Context, mutate: (JSONObject) -> Unit) {
    withCrossProcessLock(context) {
      val obj = readStateLocked(context)
      mutate(obj)
      writeStateLocked(context, obj)
    }
  }

  private fun writeStateLocked(context: Context, obj: JSONObject) {
    try {
      val target = stateFile(context)
      val tmp = File(target.parentFile, "beside_bg_sync_state.json.tmp.${android.os.Process.myPid()}")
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

  fun saveConfig(
    context: Context,
    serverBaseUrl: String,
    accessToken: String,
    refreshToken: String,
    userId: String,
    language: String,
    savedPlacesJson: String,
    enabled: Boolean
  ) {
    updateState(context) { obj ->
      obj.put("server_base_url", serverBaseUrl.trimEnd('/'))
      obj.put("access_token", accessToken)
      obj.put("refresh_token", refreshToken)
      obj.put("user_id", userId)
      obj.put("language", language)
      obj.put("saved_places_json", savedPlacesJson)
      obj.put("tracking_enabled", enabled)
    }
  }

  fun updateTokens(context: Context, accessToken: String, refreshToken: String) {
    updateState(context) { obj ->
      obj.put("access_token", accessToken)
      obj.put("refresh_token", refreshToken)
    }
  }

  fun getServerBaseUrl(context: Context): String =
    readState(context).optString("server_base_url", "")

  fun getAccessToken(context: Context): String =
    readState(context).optString("access_token", "")

  fun getRefreshToken(context: Context): String =
    readState(context).optString("refresh_token", "")

  fun getUserId(context: Context): String =
    readState(context).optString("user_id", "")

  fun getLanguage(context: Context): String =
    readState(context).optString("language", "en").ifBlank { "en" }

  fun getSavedPlacesJson(context: Context): String =
    readState(context).optString("saved_places_json", "[]").ifBlank { "[]" }

  fun saveTrackingProfile(context: Context, profile: String) {
    updateState(context) { obj ->
      obj.put("tracking_profile", profile)
    }
  }

  fun getTrackingProfile(context: Context): String =
    readState(context).optString("tracking_profile", "balanced").ifBlank { "balanced" }

  fun saveTrackingPolicy(
    context: Context,
    movingIntervalMs: Long,
    stationaryIntervalMs: Long,
    lowBatteryIntervalMs: Long
  ) {
    updateState(context) { obj ->
      obj.put("policy_moving_ms", movingIntervalMs.coerceIn(5_000L, 120_000L))
      obj.put("policy_stationary_ms", stationaryIntervalMs.coerceIn(60_000L, 600_000L))
      obj.put("policy_low_battery_ms", lowBatteryIntervalMs.coerceIn(10_000L, 180_000L))
    }
  }

  fun getTrackingPolicy(context: Context): Triple<Long, Long, Long> {
    val s = readState(context)
    return Triple(
      s.optLong("policy_moving_ms", 8_000L).coerceIn(5_000L, 120_000L),
      s.optLong("policy_stationary_ms", 180_000L).coerceIn(60_000L, 600_000L),
      s.optLong("policy_low_battery_ms", 15_000L).coerceIn(10_000L, 180_000L)
    )
  }

  fun saveWidgetMeta(
    context: Context,
    stickyNote: String,
    togetherState: String,
    distanceText: String
  ) {
    updateState(context) { obj ->
      obj.put("widget_sticky_note", stickyNote.take(280))
      obj.put("widget_together_state", togetherState.take(40))
      obj.put("widget_distance_text", distanceText.take(24))
    }
    BesideAllWidgets.refreshAll(context)
  }

  fun saveWidgetBundle(context: Context, payloadJson: String) {
    try {
      val parsed = JSONObject(payloadJson)
      updateState(context) { obj ->
        obj.put("widget_bundle_json", parsed.toString())
      }
      val lat = parsed.optDouble("partnerLat", Double.NaN)
      val lon = parsed.optDouble("partnerLon", Double.NaN)
      if (!lat.isNaN() && !lon.isNaN()) {
        BesideMapWidget.maybeFetchMapBitmapAsync(
          context,
          lat,
          lon,
          parsed.optBoolean("isApprox", false)
        )
      }
      BesideAllWidgets.refreshAll(context)
    } catch (_: Exception) {}
  }

  fun getWidgetBundle(context: Context): JSONObject {
    return try {
      val raw = readState(context).optString("widget_bundle_json", "{}")
      if (raw.isBlank()) JSONObject() else JSONObject(raw)
    } catch (_: Exception) {
      JSONObject()
    }
  }

  data class WidgetSnapshot(
    val title: String,
    val statusText: String,
    val batteryText: String,
    val netText: String,
    val timeText: String,
    val isCharging: Boolean,
    val isOnline: Boolean,
    val networkType: String,
    val stickyNote: String,
    val togetherState: String,
    val distanceText: String
  )

  fun getWidgetSnapshot(context: Context): WidgetSnapshot {
    val s = readState(context)
    val isFa = getLanguage(context) == "fa"
    return WidgetSnapshot(
      title = s.optString("last_banner_title", "").ifBlank { if (isFa) "کنارت" else "Beside" },
      statusText = s.optString("last_banner_status", "").ifBlank {
        if (isFa) "برای اتصال ضربه بزنید" else "Open Beside to connect"
      },
      batteryText = s.optString("last_banner_battery", "—").ifBlank { "—" },
      netText = s.optString("last_banner_net", "—").ifBlank { "—" },
      timeText = s.optString("last_banner_time", "—").ifBlank { "—" },
      isCharging = s.optBoolean("last_banner_charging", false),
      isOnline = s.optBoolean("last_banner_online", false),
      networkType = s.optString("last_banner_network_type", "offline"),
      stickyNote = s.optString("widget_sticky_note", ""),
      togetherState = s.optString("widget_together_state", ""),
      distanceText = s.optString("widget_distance_text", "")
    )
  }

  private fun locQueueFile(context: Context): File =
    File(context.applicationContext.filesDir, "beside_bg_loc_queue.json")

  private fun sleepQueueFile(context: Context): File =
    File(context.applicationContext.filesDir, "beside_bg_sleep_queue.json")

  private fun nativeAlertsFile(context: Context): File =
    File(context.applicationContext.filesDir, "beside_native_alerts_queue.json")

  fun setOverrideNetworkType(context: Context, value: Int) {
    overrideNetworkType = value
    updateState(context) { obj ->
      obj.put("override_network_type", value)
    }
  }

  fun getOverrideNetworkType(context: Context): Int {
    val stored = readState(context).optInt("override_network_type", -1)
    return if (stored >= 0) stored else overrideNetworkType
  }

  fun enqueuePendingLocation(context: Context, id: String, bodyJson: String) {
    if (id.isBlank() || bodyJson.isBlank()) return
    withCrossProcessLock(context) {
      val f = locQueueFile(context)
      val arr = try {
        if (f.exists()) JSONArray(f.readText(Charsets.UTF_8)) else JSONArray()
      } catch (_: Exception) {
        JSONArray()
      }
      for (i in 0 until arr.length()) {
        if (arr.optJSONObject(i)?.optString("id") == id) return@withCrossProcessLock
      }
      arr.put(
        JSONObject()
          .put("id", id)
          .put("body", bodyJson)
          .put("createdAtMs", System.currentTimeMillis())
      )
      val trimmed = JSONArray()
      val start = (arr.length() - 100).coerceAtLeast(0)
      for (i in start until arr.length()) {
        trimmed.put(arr.get(i))
      }
      writeJsonArrayAtomic(f, trimmed)
    }
  }

  fun peekPendingLocations(context: Context, limit: Int = 20): List<Pair<String, String>> {
    return withCrossProcessLock(context) {
      val f = locQueueFile(context)
      if (!f.exists()) return@withCrossProcessLock emptyList()
      val arr = try {
        JSONArray(f.readText(Charsets.UTF_8))
      } catch (_: Exception) {
        return@withCrossProcessLock emptyList()
      }
      val out = mutableListOf<Pair<String, String>>()
      val count = arr.length().coerceAtMost(limit)
      for (i in 0 until count) {
        val obj = arr.optJSONObject(i) ?: continue
        val id = obj.optString("id")
        val body = obj.optString("body")
        if (id.isNotBlank() && body.isNotBlank()) {
          out.add(Pair(id, body))
        }
      }
      out
    }
  }

  fun removePendingLocations(context: Context, ids: Set<String>) {
    if (ids.isEmpty()) return
    withCrossProcessLock(context) {
      val f = locQueueFile(context)
      if (!f.exists()) return@withCrossProcessLock
      val arr = try {
        JSONArray(f.readText(Charsets.UTF_8))
      } catch (_: Exception) {
        return@withCrossProcessLock
      }
      val kept = JSONArray()
      for (i in 0 until arr.length()) {
        val obj = arr.optJSONObject(i) ?: continue
        if (!ids.contains(obj.optString("id"))) {
          kept.put(obj)
        }
      }
      writeJsonArrayAtomic(f, kept)
    }
  }

  /**
   * Durable cross-process queue for sleep/rest sessions captured while offline
   * (e.g. when the user disables Wi-Fi/mobile data overnight before sleeping).
   * Upserts by session id so ongoing updates replace stale queued versions cleanly.
   */
  fun enqueuePendingSleep(context: Context, id: String, bodyJson: String) {
    if (id.isBlank() || bodyJson.isBlank()) return
    withCrossProcessLock(context) {
      val f = sleepQueueFile(context)
      val arr = try {
        if (f.exists()) JSONArray(f.readText(Charsets.UTF_8)) else JSONArray()
      } catch (_: Exception) {
        JSONArray()
      }
      val next = JSONArray()
      for (i in 0 until arr.length()) {
        val obj = arr.optJSONObject(i) ?: continue
        if (obj.optString("id") != id) {
          next.put(obj)
        }
      }
      next.put(
        JSONObject()
          .put("id", id)
          .put("body", bodyJson)
          .put("updatedAtMs", System.currentTimeMillis())
      )
      val trimmed = JSONArray()
      val start = (next.length() - 50).coerceAtLeast(0)
      for (i in start until next.length()) {
        trimmed.put(next.get(i))
      }
      writeJsonArrayAtomic(f, trimmed)
    }
  }

  fun peekPendingSleep(context: Context, limit: Int = 20): List<Pair<String, String>> {
    return withCrossProcessLock(context) {
      val f = sleepQueueFile(context)
      if (!f.exists()) return@withCrossProcessLock emptyList()
      val arr = try {
        JSONArray(f.readText(Charsets.UTF_8))
      } catch (_: Exception) {
        return@withCrossProcessLock emptyList()
      }
      val out = mutableListOf<Pair<String, String>>()
      val count = arr.length().coerceAtMost(limit)
      for (i in 0 until count) {
        val obj = arr.optJSONObject(i) ?: continue
        val id = obj.optString("id")
        val body = obj.optString("body")
        if (id.isNotBlank() && body.isNotBlank()) {
          out.add(Pair(id, body))
        }
      }
      out
    }
  }

  fun removePendingSleep(context: Context, ids: Set<String>) {
    if (ids.isEmpty()) return
    withCrossProcessLock(context) {
      val f = sleepQueueFile(context)
      if (!f.exists()) return@withCrossProcessLock
      val arr = try {
        JSONArray(f.readText(Charsets.UTF_8))
      } catch (_: Exception) {
        return@withCrossProcessLock
      }
      val kept = JSONArray()
      for (i in 0 until arr.length()) {
        val obj = arr.optJSONObject(i) ?: continue
        if (!ids.contains(obj.optString("id"))) {
          kept.put(obj)
        }
      }
      writeJsonArrayAtomic(f, kept)
    }
  }

  fun appendNativeAlert(context: Context, id: String, category: String, title: String, description: String, timestampIso: String) {
    if (title.isBlank()) return
    withCrossProcessLock(context) {
      val f = nativeAlertsFile(context)
      val arr = try {
        if (f.exists()) JSONArray(f.readText(Charsets.UTF_8)) else JSONArray()
      } catch (_: Exception) {
        JSONArray()
      }
      val nowMs = System.currentTimeMillis()
      val normTitle = title.trim().lowercase(Locale.US)
      val normDesc = description.trim().lowercase(Locale.US)
      // Deduplicate identical alerts written within 5 minutes across ticks/processes.
      for (i in arr.length() - 1 downTo 0) {
        val prev = arr.optJSONObject(i) ?: continue
        val prevCat = prev.optString("category", "")
        val prevTitle = prev.optString("title", "").trim().lowercase(Locale.US)
        val prevDesc = prev.optString("description", "").trim().lowercase(Locale.US)
        val prevMs = prev.optLong("createdAtMs", 0L)
        if (prevCat == category && prevTitle == normTitle && prevDesc == normDesc &&
          prevMs > 0L && nowMs - prevMs in 0L..300_000L
        ) {
          return@withCrossProcessLock
        }
      }
      arr.put(
        JSONObject()
          .put("id", id)
          .put("category", category)
          .put("title", title)
          .put("description", description)
          .put("timestamp", timestampIso)
          .put("createdAtMs", nowMs)
      )
      val trimmed = JSONArray()
      val start = (arr.length() - 50).coerceAtLeast(0)
      for (i in start until arr.length()) {
        trimmed.put(arr.get(i))
      }
      writeJsonArrayAtomic(f, trimmed)
    }
  }

  fun consumePendingNativeAlerts(context: Context): List<JSONObject> {
    return withCrossProcessLock(context) {
      val f = nativeAlertsFile(context)
      if (!f.exists()) return@withCrossProcessLock emptyList()
      val arr = try {
        JSONArray(f.readText(Charsets.UTF_8))
      } catch (_: Exception) {
        JSONArray()
      }
      val out = mutableListOf<JSONObject>()
      for (i in 0 until arr.length()) {
        val obj = arr.optJSONObject(i)
        if (obj != null) out.add(obj)
      }
      try { f.delete() } catch (_: Exception) {}
      out
    }
  }

  private fun writeJsonArrayAtomic(target: File, arr: JSONArray) {
    try {
      val tmp = File(target.parentFile, "${target.name}.tmp.${android.os.Process.myPid()}")
      FileOutputStream(tmp).use { fos ->
        fos.write(arr.toString().toByteArray(Charsets.UTF_8))
        fos.fd.sync()
      }
      if (!tmp.renameTo(target)) {
        tmp.copyTo(target, overwrite = true)
        tmp.delete()
      }
    } catch (_: Exception) {}
  }

  fun clearSessionState(context: Context) {
    updateState(context) { obj ->
      obj.put("access_token", "")
      obj.put("refresh_token", "")
      obj.put("user_id", "")
      obj.put("saved_places_json", "[]")
      obj.put("last_message_id", "")
      obj.put("is_likely_sleeping", false)
      obj.put("sleep_started_at", "")
      obj.put("screen_off_since_ms", 0L)
      obj.put("tracking_enabled", false)
    }
    try {
      File(context.applicationContext.filesDir, "beside_partner_presence.json").delete()
    } catch (_: Exception) {}
    try {
      locQueueFile(context).delete()
    } catch (_: Exception) {}
    try {
      sleepQueueFile(context).delete()
    } catch (_: Exception) {}
    try {
      nativeAlertsFile(context).delete()
    } catch (_: Exception) {}
    try {
      context.applicationContext.getSharedPreferences("beside_partner_battery", Context.MODE_PRIVATE).edit().clear().apply()
    } catch (_: Exception) {}
  }

  fun isTrackingEnabled(context: Context): Boolean =
    readState(context).optBoolean("tracking_enabled", false)

  fun setServiceHeartbeatNow(context: Context) {
    updateState(context) { obj ->
      obj.put("service_heartbeat_ms", System.currentTimeMillis())
    }
  }

  fun getServiceHeartbeatMs(context: Context): Long =
    readState(context).optLong("service_heartbeat_ms", 0L)

  fun getLastPartnerPlace(context: Context): String? {
    val obj = readState(context)
    if (!obj.optBoolean("partner_place_initialized", false)) return null
    return obj.optString("last_partner_place", "")
  }

  fun isPartnerPlaceInitialized(context: Context): Boolean =
    readState(context).optBoolean("partner_place_initialized", false)

  fun setLastPartnerPlace(context: Context, placeName: String?) {
    updateState(context) { obj ->
      obj.put("partner_place_initialized", true)
      obj.put("last_partner_place", placeName ?: "")
      obj.put("last_partner_place_ts", System.currentTimeMillis())
    }
  }

  fun getLastPartnerPlaceTimestamp(context: Context): Long =
    readState(context).optLong("last_partner_place_ts", 0L)

  fun getLastNotifiedApkVersion(context: Context): String =
    readState(context).optString("last_notified_apk_version", "")

  fun setLastNotifiedApkVersion(context: Context, version: String) {
    updateState(context) { obj ->
      obj.put("last_notified_apk_version", version)
    }
  }

  fun showUpdateAvailableNotification(
    context: Context,
    version: String,
    notes: String,
    isForced: Boolean
  ) {
    try {
      val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        if (manager.getNotificationChannel(UPDATE_CHANNEL_ID) == null) {
          val channel = NotificationChannel(
            UPDATE_CHANNEL_ID,
            "App Updates",
            NotificationManager.IMPORTANCE_HIGH
          ).apply {
            description = "Instant alerts when a new Beside APK update is ready"
          }
          manager.createNotificationChannel(channel)
        }
      }
      val deepLink = Intent(Intent.ACTION_VIEW, android.net.Uri.parse("beside://updates?autostart=1")).apply {
        setPackage(context.packageName)
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
      }
      val pending = PendingIntent.getActivity(
        context,
        4109,
        deepLink,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      )
      val statIcon = context.resources.getIdentifier("ic_stat_beside", "drawable", context.packageName)
      val iconRes =
        if (statIcon != 0) statIcon
        else if (context.applicationInfo.icon != 0) context.applicationInfo.icon
        else android.R.drawable.stat_sys_download_done
      val title = if (isForced) "Required update: Beside v$version" else "Beside v$version is available"
      val body = notes.ifBlank { "Tap to download and install inside Beside." }
      val notif = NotificationCompat.Builder(context, UPDATE_CHANNEL_ID)
        .setContentTitle(title)
        .setContentText(body)
        .setStyle(NotificationCompat.BigTextStyle().bigText(body))
        .setSmallIcon(iconRes)
        .setColor(0xFFF08A9D.toInt())
        .setPriority(NotificationCompat.PRIORITY_HIGH)
        .setDefaults(NotificationCompat.DEFAULT_ALL)
        .setAutoCancel(true)
        .setContentIntent(pending)
        .build()
      manager.notify(UPDATE_NOTIF_ID, notif)
    } catch (_: Exception) {}
  }

  fun getLastMessageId(context: Context): String =
    readState(context).optString("last_message_id", "")

  fun setLastMessageId(context: Context, msgId: String) {
    updateState(context) { obj ->
      obj.put("last_message_id", msgId)
    }
  }

  fun recordPhoneActiveNow(context: Context) {
    val now = System.currentTimeMillis()
    updateState(context) { obj ->
      obj.put("last_phone_activity_ms", now)
      obj.put("screen_off_since_ms", 0L)
      obj.put("is_likely_sleeping", false)
      obj.put("sleep_started_at", "")
    }
  }

  fun recordScreenOffNow(context: Context) {
    val now = System.currentTimeMillis()
    updateState(context) { obj ->
      if (obj.optLong("screen_off_since_ms", 0L) == 0L) {
        obj.put("screen_off_since_ms", now)
        obj.put("last_phone_activity_ms", now)
      }
    }
  }

  fun getLastPhoneActivityMs(context: Context): Long {
    val stored = readState(context).optLong("last_phone_activity_ms", 0L)
    if (stored > 0L) return stored
    val now = System.currentTimeMillis()
    updateState(context) { obj ->
      obj.put("last_phone_activity_ms", now)
    }
    return now
  }

  fun getScreenOffSinceMs(context: Context): Long =
    readState(context).optLong("screen_off_since_ms", 0L)

  fun setSleepState(context: Context, sleeping: Boolean, startedAtIso: String) {
    updateState(context) { obj ->
      obj.put("is_likely_sleeping", sleeping)
      obj.put("sleep_started_at", if (sleeping) startedAtIso else "")
    }
  }

  fun isLikelySleeping(context: Context): Boolean =
    readState(context).optBoolean("is_likely_sleeping", false)

  fun getSleepStartedAt(context: Context): String =
    readState(context).optString("sleep_started_at", "")

  fun saveDetectedActivity(context: Context, status: String) {
    val clean = status.trim().lowercase(Locale.US)
    if (clean !in listOf("stationary", "walking", "running", "cycling", "driving")) return
    updateState(context) { obj ->
      obj.put("detected_activity", clean)
      obj.put("detected_activity_at_ms", System.currentTimeMillis())
    }
  }

  fun getFreshDetectedActivity(context: Context, maxAgeMs: Long = 10 * 60_000L): String? {
    val s = readState(context)
    val act = s.optString("detected_activity", "")
    val atMs = s.optLong("detected_activity_at_ms", 0L)
    if (act.isBlank() || atMs <= 0L) return null
    if (System.currentTimeMillis() - atMs > maxAgeMs) return null
    return act
  }

  fun saveSleepClassifySample(
    context: Context,
    timestampMs: Long,
    confidence: Int,
    motion: Int,
    light: Int
  ) {
    updateState(context) { obj ->
      obj.put("sleep_api_ts_ms", timestampMs)
      obj.put("sleep_api_conf", confidence)
      obj.put("sleep_api_motion", motion)
      obj.put("sleep_api_light", light)
    }
  }

  fun getRecentSleepClassify(context: Context, maxAgeMs: Long = 20 * 60_000L): Triple<Int, Int, Int>? {
    val s = readState(context)
    val ts = s.optLong("sleep_api_ts_ms", 0L)
    if (ts <= 0L || System.currentTimeMillis() - ts > maxAgeMs) return null
    return Triple(
      s.optInt("sleep_api_conf", -1),
      s.optInt("sleep_api_motion", -1),
      s.optInt("sleep_api_light", -1)
    )
  }

  fun isPhoneInteractive(context: Context): Boolean {
    return try {
      val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
      pm.isInteractive
    } catch (_: Exception) {
      true
    }
  }

  /**
   * Estimates likely rest/sleep across both daytime and nighttime windows using:
   * 1. Google Play Services SleepClassifyEvent confidence (when available and fresh >= 75%)
   * 2. Continuous screen-off stillness (>= 60 min at night 22:00-09:00, >= 90 min during day 09:00-22:00)
   * Note: Phone sensors estimate sleep windows — clinical EEG/REM staging requires a wearable/Health Connect.
   */
  fun evaluateSelfSleepState(context: Context, speedMps: Double?): Pair<Boolean, String> {
    val detected = getFreshDetectedActivity(context)
    val movingBySdk = detected in listOf("walking", "running", "cycling", "driving")
    if (isPhoneInteractive(context) || movingBySdk || (speedMps != null && speedMps.isFinite() && speedMps > 0.6)) {
      recordPhoneActiveNow(context)
      return Pair(false, "")
    }
    val sleepApi = getRecentSleepClassify(context)
    var offSince = getScreenOffSinceMs(context)
    if (offSince == 0L) {
      offSince = getLastPhoneActivityMs(context)
    }
    if (offSince <= 0L) {
      return Pair(false, "")
    }
    val offMinutes = ((System.currentTimeMillis() - offSince) / 60_000L).coerceAtLeast(0L)
    val hour = Calendar.getInstance().get(Calendar.HOUR_OF_DAY)
    val isNightHours = hour >= 22 || hour < 9
    val sdkLikelySleeping = sleepApi != null && sleepApi.first >= 75 && offMinutes >= 20L
    val stillnessThresholdMin = if (isNightHours) 60L else 90L
    return if (sdkLikelySleeping || offMinutes >= stillnessThresholdMin) {
      val startedIso = formatIsoUtc(offSince)
      setSleepState(context, true, startedIso)
      Pair(true, startedIso)
    } else {
      Pair(false, "")
    }
  }

  fun formatIsoUtc(ms: Long): String {
    val sdf = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US)
    sdf.timeZone = TimeZone.getTimeZone("UTC")
    return sdf.format(Date(ms))
  }

  fun formatLocalTimeHHmm(ms: Long): String {
    val sdf = SimpleDateFormat("HH:mm", Locale.US)
    return sdf.format(Date(ms))
  }

  fun formatLocalDateKey(ms: Long): String {
    val sdf = SimpleDateFormat("yyyy-MM-dd", Locale.US)
    return sdf.format(Date(ms))
  }

  fun readBatteryStatus(context: Context): Pair<Int, Boolean> {
    return try {
      val bm = context.getSystemService(Context.BATTERY_SERVICE) as BatteryManager
      val pct = bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
      val intent = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
      val status = intent?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: -1
      val isCharging = status == BatteryManager.BATTERY_STATUS_CHARGING ||
        status == BatteryManager.BATTERY_STATUS_FULL
      Pair(if (pct in 0..100) pct else -1, isCharging)
    } catch (_: Exception) {
      Pair(-1, false)
    }
  }

  /**
   * Reliable network type detection including 4.5G (LTE_CA / LTE+ / LTE Advanced Pro)
   * without falsely flagging "offline" when Google's captive portal validation is blocked.
   */
  @SuppressLint("MissingPermission")
  fun readNetworkType(context: Context): String {
    return try {
      val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
      val network = cm.activeNetwork
      val caps = if (network != null) cm.getNetworkCapabilities(network) else null
      if (caps == null) return "offline"
      // Check NET_CAPABILITY_INTERNET (do not require NET_CAPABILITY_VALIDATED, which fails when Google captive portal is unreachable)
      if (!caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)) {
        return "offline"
      }
      if (caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) return "wifi"
      if (caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)) return "wifi"
      if (!caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) {
        // VPN or other transport with internet capability
        return if (caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) "wifi" else "4g"
      }

      // Check Android 11+ TelephonyDisplayInfo override for 5G / 4.5G (LTE+ / LTE_CA / LTE_ADVANCED_PRO)
      when (getOverrideNetworkType(context)) {
        3, 5 -> return "5g" // OVERRIDE_NETWORK_TYPE_NR_NSA / NR_NSA_MMWAVE / NR_ADVANCED
        1, 2 -> return "4.5g" // OVERRIDE_NETWORK_TYPE_LTE_CA / OVERRIDE_NETWORK_TYPE_LTE_ADVANCED_PRO
      }

      val tm = context.getSystemService(Context.TELEPHONY_SERVICE) as TelephonyManager
      val netSubtype = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
        try {
          tm.dataNetworkType
        } catch (_: SecurityException) {
          @Suppress("DEPRECATION")
          cm.activeNetworkInfo?.subtype ?: TelephonyManager.NETWORK_TYPE_LTE
        }
      } else {
        @Suppress("DEPRECATION")
        cm.activeNetworkInfo?.subtype ?: TelephonyManager.NETWORK_TYPE_LTE
      }
      when (netSubtype) {
        20 -> "5g" // TelephonyManager.NETWORK_TYPE_NR
        19 -> "4.5g" // TelephonyManager.NETWORK_TYPE_LTE_CA (4.5G / LTE+)
        TelephonyManager.NETWORK_TYPE_LTE -> "4g"
        TelephonyManager.NETWORK_TYPE_UMTS,
        TelephonyManager.NETWORK_TYPE_HSDPA,
        TelephonyManager.NETWORK_TYPE_HSUPA,
        TelephonyManager.NETWORK_TYPE_HSPA,
        TelephonyManager.NETWORK_TYPE_HSPAP,
        TelephonyManager.NETWORK_TYPE_EVDO_0,
        TelephonyManager.NETWORK_TYPE_EVDO_A,
        TelephonyManager.NETWORK_TYPE_EVDO_B -> "3g"
        else -> "4g"
      }
    } catch (_: Exception) {
      "offline"
    }
  }

  fun readCarrierName(context: Context): String {
    return try {
      val tm = context.getSystemService(Context.TELEPHONY_SERVICE) as TelephonyManager
      val netOp = tm.networkOperatorName?.trim().orEmpty()
      if (netOp.isNotEmpty()) netOp else tm.simOperatorName?.trim().orEmpty()
    } catch (_: Exception) {
      ""
    }
  }

  @SuppressLint("MissingPermission")
  fun readWifiSsid(context: Context): String {
    return try {
      val hasLoc = ContextCompat.checkSelfPermission(
        context,
        Manifest.permission.ACCESS_FINE_LOCATION
      ) == PackageManager.PERMISSION_GRANTED
      if (!hasLoc) return ""
      val wm = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
      @Suppress("DEPRECATION")
      val raw = wm.connectionInfo?.ssid?.trim().orEmpty()
      val cleaned = raw.removePrefix("\"").removeSuffix("\"").trim()
      if (cleaned.isEmpty() || cleaned.equals("<unknown ssid>", ignoreCase = true) || cleaned == "0x") {
        ""
      } else {
        cleaned
      }
    } catch (_: Exception) {
      ""
    }
  }

  fun readSignalStrengthLevel(context: Context, networkType: String): Int {
    return try {
      when (networkType) {
        "offline" -> 0
        "wifi" -> {
          val wm = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
          @Suppress("DEPRECATION")
          val rssi = wm.connectionInfo?.rssi ?: -65
          @Suppress("DEPRECATION")
          WifiManager.calculateSignalLevel(rssi, 5).coerceIn(0, 4)
        }
        else -> {
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            val tm = context.getSystemService(Context.TELEPHONY_SERVICE) as TelephonyManager
            tm.signalStrength?.level?.coerceIn(0, 4) ?: 3
          } else {
            3
          }
        }
      }
    } catch (_: Exception) {
      if (networkType == "offline") 0 else 3
    }
  }

  fun resolveNetworkIconRes(context: Context, isOnline: Boolean, networkType: String): Int {
    val norm = networkType.trim().lowercase(Locale.US)
    val name = when {
      !isOnline || norm == "offline" || norm == "none" -> "ic_notif_offline"
      norm.contains("wifi") || norm.contains("wi-fi") -> "ic_notif_wifi"
      norm.isNotEmpty() -> "ic_notif_cellular"
      else -> "ic_notif_wifi"
    }
    val id = context.resources.getIdentifier(name, "drawable", context.packageName)
    return if (id != 0) id else if (isOnline) android.R.drawable.presence_online else android.R.drawable.presence_offline
  }

  fun buildPersistentPartnerNotification(
    context: Context,
    title: String,
    statusText: String,
    batteryText: String,
    netText: String,
    timeText: String,
    isCharging: Boolean,
    isOnline: Boolean,
    networkType: String = "",
    channelId: String = PERSISTENT_CHANNEL_ID
  ): android.app.Notification {
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      if (manager.getNotificationChannel(channelId) == null) {
        val channel = NotificationChannel(
          channelId,
          "Partner Live Status",
          NotificationManager.IMPORTANCE_LOW
        ).apply {
          description = "Live quick-check status for your partner"
          setShowBadge(false)
        }
        manager.createNotificationChannel(channel)
      }
    }

    val launchIntent = context.packageManager.getLaunchIntentForPackage(context.packageName)
    val pendingLaunch = if (launchIntent != null) {
      PendingIntent.getActivity(
        context,
        101,
        launchIntent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      )
    } else null

    val restoreIntent = Intent(context, BesideNotificationDismissReceiver::class.java).apply {
      action = BesideNotificationDismissReceiver.ACTION_RESTORE_PARTNER_BANNER
    }
    val pendingRestore = PendingIntent.getBroadcast(
      context,
      107,
      restoreIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    val statIcon = context.resources.getIdentifier("ic_stat_beside", "drawable", context.packageName)
    val placeIcon = context.resources.getIdentifier("ic_place_pin", "drawable", context.packageName)
    val batIconRes = context.resources.getIdentifier(
      if (isCharging) "ic_notif_charging" else "ic_notif_battery",
      "drawable",
      context.packageName
    )
    val netIconRes = resolveNetworkIconRes(context, isOnline, networkType)
    val iconRes =
      if (statIcon != 0) statIcon
      else if (context.applicationInfo.icon != 0) context.applicationInfo.icon
      else android.R.drawable.ic_dialog_map

    val pkg = context.packageName
    val compactLayoutId = context.resources.getIdentifier("notification_partner_status_compact", "layout", pkg)
    val expandedLayoutId = context.resources.getIdentifier("notification_partner_status", "layout", pkg)

    val builder = NotificationCompat.Builder(context, channelId)
      .setContentTitle(title)
      .setContentText("$statusText • $batteryText • $netText")
      .setSmallIcon(iconRes)
      .setColor(0xFFF08A9D.toInt())
      .setOngoing(true)
      .setAutoCancel(false)
      .setShowWhen(false)
      .setOnlyAlertOnce(true)
      .setCategory(NotificationCompat.CATEGORY_SERVICE)
      .setPriority(NotificationCompat.PRIORITY_LOW)
      .setDeleteIntent(pendingRestore)
      .apply {
        if (pendingLaunch != null) setContentIntent(pendingLaunch)
      }

    if (compactLayoutId != 0) {
      val rv = RemoteViews(pkg, compactLayoutId)
      val idT = context.resources.getIdentifier("notif_c_title", "id", pkg)
      val idTm = context.resources.getIdentifier("notif_c_time", "id", pkg)
      val idS = context.resources.getIdentifier("notif_c_status", "id", pkg)
      val idBT = context.resources.getIdentifier("notif_c_bat_text", "id", pkg)
      val idBI = context.resources.getIdentifier("notif_c_bat_icon", "id", pkg)
      val idNT = context.resources.getIdentifier("notif_c_net_text", "id", pkg)
      val idNI = context.resources.getIdentifier("notif_c_net_icon", "id", pkg)

      if (idT != 0) rv.setTextViewText(idT, title)
      if (idTm != 0) rv.setTextViewText(idTm, timeText)
      if (idS != 0) rv.setTextViewText(idS, statusText)
      if (idBT != 0) rv.setTextViewText(idBT, batteryText)
      if (idNT != 0) rv.setTextViewText(idNT, netText)
      if (idBI != 0 && batIconRes != 0) rv.setImageViewResource(idBI, batIconRes)
      if (idNI != 0) rv.setImageViewResource(idNI, netIconRes)
      builder.setCustomContentView(rv)
    }

    if (expandedLayoutId != 0) {
      val remoteViews = RemoteViews(pkg, expandedLayoutId)
      val idTitle = context.resources.getIdentifier("notif_partner_title", "id", pkg)
      val idTime = context.resources.getIdentifier("notif_partner_time", "id", pkg)
      val idBatText = context.resources.getIdentifier("notif_battery_text", "id", pkg)
      val idNetText = context.resources.getIdentifier("notif_net_text", "id", pkg)
      val idStatusText = context.resources.getIdentifier("notif_status_text", "id", pkg)
      val idBatIcon = context.resources.getIdentifier("notif_battery_icon", "id", pkg)
      val idNetIcon = context.resources.getIdentifier("notif_net_icon", "id", pkg)
      val idStatusIcon = context.resources.getIdentifier("notif_status_icon", "id", pkg)

      if (idTitle != 0) remoteViews.setTextViewText(idTitle, title)
      if (idTime != 0) remoteViews.setTextViewText(idTime, timeText)
      if (idBatText != 0) remoteViews.setTextViewText(idBatText, batteryText)
      if (idNetText != 0) remoteViews.setTextViewText(idNetText, netText)
      if (idStatusText != 0) remoteViews.setTextViewText(idStatusText, statusText)
      if (idBatIcon != 0 && batIconRes != 0) remoteViews.setImageViewResource(idBatIcon, batIconRes)
      if (idNetIcon != 0) remoteViews.setImageViewResource(idNetIcon, netIconRes)
      if (idStatusIcon != 0 && placeIcon != 0) remoteViews.setImageViewResource(idStatusIcon, placeIcon)
      builder.setCustomBigContentView(remoteViews)
    }

    if (compactLayoutId != 0 || expandedLayoutId != 0) {
      builder.setStyle(NotificationCompat.DecoratedCustomViewStyle())
    }

    return builder.build().apply {
      this.flags = this.flags or android.app.Notification.FLAG_NO_CLEAR or android.app.Notification.FLAG_ONGOING_EVENT
    }
  }

  fun buildLastOrDefaultPartnerNotification(context: Context): android.app.Notification {
    val s = readState(context)
    val isFa = getLanguage(context) == "fa"
    val title = s.optString("last_banner_title", "").ifBlank {
      if (isFa) "کنارت" else "Beside"
    }
    val statusText = s.optString("last_banner_status", "").ifBlank {
      if (isFa) "در حال به‌روزرسانی وضعیت..." else "Updating live status…"
    }
    return buildPersistentPartnerNotification(
      context = context,
      title = title,
      statusText = statusText,
      batteryText = s.optString("last_banner_battery", "—"),
      netText = s.optString("last_banner_net", "—"),
      timeText = s.optString("last_banner_time", "—"),
      isCharging = s.optBoolean("last_banner_charging", false),
      isOnline = s.optBoolean("last_banner_online", false),
      networkType = s.optString("last_banner_network_type", ""),
      channelId = BesideLocationService.CHANNEL_ID
    )
  }

  fun restoreLastPersistentPartnerBanner(context: Context) {
    try {
      val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      manager.cancel(PERSISTENT_NOTIF_ID)
      val notif = buildLastOrDefaultPartnerNotification(context)
      manager.notify(BesideLocationService.NOTIFICATION_ID, notif)
    } catch (_: Exception) {
      // Best-effort restore
    }
  }

  fun showPersistentPartnerBanner(
    context: Context,
    title: String,
    statusText: String,
    batteryText: String,
    netText: String,
    timeText: String,
    isCharging: Boolean,
    isOnline: Boolean,
    networkType: String = ""
  ) {
    try {
      updateState(context) { s ->
        s.put("last_banner_title", title)
        s.put("last_banner_status", statusText)
        s.put("last_banner_battery", batteryText)
        s.put("last_banner_net", netText)
        s.put("last_banner_time", timeText)
        s.put("last_banner_charging", isCharging)
        s.put("last_banner_online", isOnline)
        s.put("last_banner_network_type", networkType)
      }
      val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      // Always use the single foreground service notification ID so no duplicate "Live Connection" banner appears.
      manager.cancel(PERSISTENT_NOTIF_ID)
      val built = buildPersistentPartnerNotification(
        context = context,
        title = title,
        statusText = statusText,
        batteryText = batteryText,
        netText = netText,
        timeText = timeText,
        isCharging = isCharging,
        isOnline = isOnline,
        networkType = networkType,
        channelId = BesideLocationService.CHANNEL_ID
      )
      manager.notify(BesideLocationService.NOTIFICATION_ID, built)
      BesideAllWidgets.refreshAll(context)
    } catch (_: Exception) {
      // Ignore notification errors
    }
  }

  fun showPartnerEventNotification(
    context: Context,
    title: String,
    body: String,
    category: String = "status",
    persistInAlerts: Boolean = true
  ) {
    try {
      val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        if (manager.getNotificationChannel(EVENT_CHANNEL_ID) == null) {
          val channel = NotificationChannel(
            EVENT_CHANNEL_ID,
            "Partner Events & Alerts",
            NotificationManager.IMPORTANCE_HIGH
          ).apply {
            description = "Arrivals, departures, messages, battery and safety alerts"
          }
          manager.createNotificationChannel(channel)
        }
      }

      val launchIntent = context.packageManager.getLaunchIntentForPackage(context.packageName)
      val pendingLaunch = if (launchIntent != null) {
        PendingIntent.getActivity(
          context,
          102,
          launchIntent,
          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
      } else null

      val statIcon = context.resources.getIdentifier("ic_stat_beside", "drawable", context.packageName)
      val iconRes =
        if (statIcon != 0) statIcon
        else if (context.applicationInfo.icon != 0) context.applicationInfo.icon
        else android.R.drawable.ic_dialog_map

      val notification = NotificationCompat.Builder(context, EVENT_CHANNEL_ID)
        .setContentTitle(title)
        .setContentText(body)
        .setStyle(NotificationCompat.BigTextStyle().bigText(body))
        .setSmallIcon(iconRes)
        .setColor(0xFFF08A9D.toInt())
        .setPriority(NotificationCompat.PRIORITY_HIGH)
        .setDefaults(NotificationCompat.DEFAULT_ALL)
        .setAutoCancel(true)
        .apply {
          if (pendingLaunch != null) setContentIntent(pendingLaunch)
        }
        .build()

      manager.notify((System.currentTimeMillis() % 100000).toInt() + 2000, notification)
      if (persistInAlerts) {
        val nowMs = System.currentTimeMillis()
        val resolvedCategory = when {
          category.isNotBlank() && category != "status" -> category
          title.contains("battery", ignoreCase = true) || title.contains("باتری") -> "battery"
          else -> "status"
        }
        appendNativeAlert(
          context = context,
          id = "native-$resolvedCategory-$nowMs-${title.hashCode()}",
          category = resolvedCategory,
          title = title,
          description = body,
          timestampIso = formatIsoUtc(nowMs)
        )
      }
    } catch (_: Exception) {
      // Ignore notification errors
    }
  }

  fun hasUsageStatsPermission(context: Context): Boolean {
    return try {
      val appOps = context.getSystemService(Context.APP_OPS_SERVICE) as AppOpsManager
      val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        appOps.unsafeCheckOpNoThrow(
          AppOpsManager.OPSTR_GET_USAGE_STATS,
          android.os.Process.myUid(),
          context.packageName
        )
      } else {
        @Suppress("DEPRECATION")
        appOps.checkOpNoThrow(
          AppOpsManager.OPSTR_GET_USAGE_STATS,
          android.os.Process.myUid(),
          context.packageName
        )
      }
      mode == AppOpsManager.MODE_ALLOWED
    } catch (_: Exception) {
      false
    }
  }

  /**
   * Returns the human-readable name of the currently active foreground app (e.g. "Telegram", "Instagram")
   * when Usage Access permission is granted and the screen is ON. Returns "" when screen is OFF
   * (zero battery impact while idle/sleeping).
   */
  private var lastForegroundQueryMs = 0L
  private var lastForegroundPackage = ""

  @Synchronized
  fun readForegroundAppName(context: Context): String {
    val keyguard = context.getSystemService(Context.KEYGUARD_SERVICE) as? android.app.KeyguardManager
    if (!isPhoneInteractive(context) || keyguard?.isKeyguardLocked == true || !hasUsageStatsPermission(context)) {
      lastForegroundQueryMs = 0L
      lastForegroundPackage = ""
      return ""
    }
    return try {
      val manager = context.getSystemService(Context.USAGE_STATS_SERVICE) as? UsageStatsManager ?: return ""
      val now = System.currentTimeMillis()
      // The first query also finds an app that has been open for more than two minutes.
      val start = if (lastForegroundQueryMs in 1..now) lastForegroundQueryMs else now - 24 * 60 * 60_000L
      val events = manager.queryEvents(start, now)
      val event = UsageEvents.Event()
      while (events.hasNextEvent()) {
        events.getNextEvent(event)
        val resumed = event.eventType == UsageEvents.Event.ACTIVITY_RESUMED ||
          (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q && event.eventType == UsageEvents.Event.MOVE_TO_FOREGROUND)
        if (resumed && !event.packageName.isNullOrBlank()) {
          val pkg = event.packageName
          lastForegroundPackage = if (pkg == "com.android.systemui" || pkg.contains("launcher", ignoreCase = true)) "" else pkg
        }
      }
      lastForegroundQueryMs = now
      val pkg = lastForegroundPackage
      if (pkg.isBlank()) return ""
      if (pkg == context.packageName) return "Beside"
      val label = try {
        val pm = context.packageManager
        pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0))?.toString()?.trim().orEmpty()
      } catch (_: PackageManager.NameNotFoundException) { "" }
      if (label.isNotBlank()) label else when {
        pkg.startsWith("org.telegram.") -> "Telegram"
        pkg == "com.whatsapp" -> "WhatsApp"
        pkg == "com.instagram.android" -> "Instagram"
        else -> pkg.substringAfterLast('.')
      }
    } catch (_: Exception) { "" }
  }

}

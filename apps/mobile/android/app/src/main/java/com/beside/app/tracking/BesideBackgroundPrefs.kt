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
  const val PERSISTENT_NOTIF_ID = 4102

  @Volatile
  var overrideNetworkType: Int = 0 // TelephonyDisplayInfo.OVERRIDE_NETWORK_TYPE_*

  private val stateLock = Any()

  private fun stateFile(context: Context): File =
    File(context.applicationContext.filesDir, "beside_bg_sync_state.json")

  private fun readState(context: Context): JSONObject {
    synchronized(stateLock) {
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
  }

  private fun updateState(context: Context, mutate: (JSONObject) -> Unit) {
    synchronized(stateLock) {
      val obj = readState(context)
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

  fun isPhoneInteractive(context: Context): Boolean {
    return try {
      val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
      pm.isInteractive
    } catch (_: Exception) {
      true
    }
  }

  /**
   * Evaluates whether the user is likely sleeping based on continuous screen-off duration
   * while stationary. Uses a 45-minute threshold during night/morning hours (21:00–11:00)
   * and a 90-minute threshold during daytime naps.
   */
  fun evaluateSelfSleepState(context: Context, speedMps: Double): Pair<Boolean, String> {
    if (isPhoneInteractive(context) || speedMps > 0.6) {
      recordPhoneActiveNow(context)
      return Pair(false, "")
    }
    var offSince = getScreenOffSinceMs(context)
    if (offSince == 0L) {
      offSince = getLastPhoneActivityMs(context)
    }
    val offMinutes = ((System.currentTimeMillis() - offSince) / 60_000L).coerceAtLeast(0L)
    val hour = Calendar.getInstance().get(Calendar.HOUR_OF_DAY)
    val isSleepHours = hour >= 21 || hour < 11
    val thresholdMin = if (isSleepHours) 45L else 90L
    return if (offMinutes >= thresholdMin) {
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
      Pair(if (pct in 0..100) pct else 100, isCharging)
    } catch (_: Exception) {
      Pair(100, false)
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
      when (overrideNetworkType) {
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
      "4g"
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

  fun showPersistentPartnerBanner(
    context: Context,
    title: String,
    statusText: String,
    batteryText: String,
    netText: String,
    timeText: String,
    isCharging: Boolean,
    isOnline: Boolean
  ) {
    try {
      val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        if (manager.getNotificationChannel(PERSISTENT_CHANNEL_ID) == null) {
          val channel = NotificationChannel(
            PERSISTENT_CHANNEL_ID,
            "Partner Live Status",
            NotificationManager.IMPORTANCE_LOW
          ).apply {
            description = "Persistent quick-check status for your partner"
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

      val statIcon = context.resources.getIdentifier("ic_stat_beside", "drawable", context.packageName)
      val placeIcon = context.resources.getIdentifier("ic_place_pin", "drawable", context.packageName)
      val iconRes =
        if (statIcon != 0) statIcon
        else if (context.applicationInfo.icon != 0) context.applicationInfo.icon
        else android.R.drawable.ic_dialog_map

      val layoutId = context.resources.getIdentifier(
        "notification_partner_status",
        "layout",
        context.packageName
      )
      val builder = NotificationCompat.Builder(context, PERSISTENT_CHANNEL_ID)
        .setContentTitle(title)
        .setContentText("$batteryText • $netText • $statusText")
        .setSmallIcon(iconRes)
        .setColor(0xFFF08A9D.toInt())
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setCategory(NotificationCompat.CATEGORY_STATUS)
        .setPriority(NotificationCompat.PRIORITY_LOW)
        .apply {
          if (pendingLaunch != null) setContentIntent(pendingLaunch)
        }

      if (layoutId != 0) {
        val remoteViews = RemoteViews(context.packageName, layoutId)
        val pkg = context.packageName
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
        if (idBatIcon != 0) {
          remoteViews.setImageViewResource(
            idBatIcon,
            if (isCharging) android.R.drawable.ic_lock_idle_charging
            else android.R.drawable.ic_lock_idle_low_battery
          )
        }
        if (idNetIcon != 0) {
          remoteViews.setImageViewResource(
            idNetIcon,
            if (isOnline) android.R.drawable.presence_online
            else android.R.drawable.presence_offline
          )
        }
        if (idStatusIcon != 0 && placeIcon != 0) {
          remoteViews.setImageViewResource(idStatusIcon, placeIcon)
        }

        builder
          .setStyle(NotificationCompat.DecoratedCustomViewStyle())
          .setCustomContentView(remoteViews)
          .setCustomBigContentView(remoteViews)
      }

      manager.notify(PERSISTENT_NOTIF_ID, builder.build())
    } catch (_: Exception) {
      // Ignore notification errors
    }
  }

  fun showPartnerEventNotification(context: Context, title: String, body: String) {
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

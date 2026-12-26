package com.beside.app.tracking

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.location.Location
import android.location.LocationManager
import android.os.Build
import android.os.IBinder
import android.os.SystemClock
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Persistent foreground service that keeps Beside's location sharing, phone-activity/sleep
 * detection, partner status notification, and local alerts running even when the app UI is closed
 * and without requiring Google/FCM push services.
 */
class BesideLocationService : Service() {

  private val executor = Executors.newSingleThreadScheduledExecutor()
  private var syncTask: ScheduledFuture<*>? = null
  // Beside realtime tracking
  private val motionExecutor = Executors.newSingleThreadScheduledExecutor()
  private lateinit var motionMonitor: BesideMotionMonitor
  private lateinit var activityReporter: BesideActivityReporter
  private var lastUploadedFixMs = 0L
  private var lastLocationAttemptMs = 0L
  private var screenReceiverRegistered = false

  private val screenReceiver = object : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
      when (intent.action) {
        // Only finalize sleep on actual device unlock (USER_PRESENT), not transient notification screen-on.
        Intent.ACTION_USER_PRESENT -> {
          val wasSleeping = BesideBackgroundPrefs.isLikelySleeping(context)
          val sleepStartIso = BesideBackgroundPrefs.getSleepStartedAt(context)
          val offSinceMs = BesideBackgroundPrefs.getScreenOffSinceMs(context)
          BesideBackgroundPrefs.recordPhoneActiveNow(context)
          // Finalize long screen-off stillness even if Doze paused periodic ticks before flipping isLikelySleeping.
          if (offSinceMs > 0L) {
            val wakeMs = System.currentTimeMillis()
            val durationMin = ((wakeMs - offSinceMs) / 60_000L).toInt()
            val hour = java.util.Calendar.getInstance().get(java.util.Calendar.HOUR_OF_DAY)
            val minThreshold = if (wasSleeping || hour >= 22 || hour <= 10) 60 else 90
            if (durationMin >= minThreshold && durationMin <= 16 * 60) {
              executor.execute {
                uploadSleepSession(
                  context = applicationContext,
                  sleepStartMs = offSinceMs,
                  wakeMs = wakeMs,
                  durationMin = durationMin,
                  isOngoing = false,
                  sleepStartIsoOverride = sleepStartIso
                )
              }
            }
          }
          executor.execute { runSingleSyncCycle(applicationContext, ::motionMonitor.isInitialized && motionMonitor.isMoving()) }
        }
        Intent.ACTION_SCREEN_ON -> {
          // Transient wake (notification/alarm) must not end an active sleep bout.
          executor.execute { runSingleSyncCycle(applicationContext, ::motionMonitor.isInitialized && motionMonitor.isMoving()) }
        }
        Intent.ACTION_SCREEN_OFF -> {
          BesideBackgroundPrefs.recordScreenOffNow(context)
        }
        Intent.ACTION_SHUTDOWN,
        Intent.ACTION_BATTERY_LOW -> {
          // Best-effort last-gasp: immediately upload already-known fix + device status (no blocking GPS acquisition).
          executor.execute { sendLastGaspSnapshot(applicationContext) }
        }
      }
    }
  }

  override fun onCreate() {
    super.onCreate()
    isRunning = true
    ensureNotificationChannel()
    registerScreenReceiver()
    motionMonitor = BesideMotionMonitor(applicationContext)
    activityReporter = BesideActivityReporter(applicationContext) { viewing ->
      if (viewing && BesideBackgroundPrefs.isTrackingEnabled(applicationContext)) {
        // Partner opened Beside: send an immediate high-accuracy fix & boost live cadence.
        executor.execute {
          try {
            val fix = getBestLastKnownLocation(applicationContext, allowCoarseIndoor = true)
            if (fix != null) {
              if (sendMovingLocation(applicationContext, fix)) {
                lastUploadedFixMs = fix.time
              }
            }
            runSingleSyncCycle(applicationContext, ::motionMonitor.isInitialized && motionMonitor.isMoving())
          } catch (_: Exception) {}
        }
      }
    }
    if (BesideBackgroundPrefs.isTrackingEnabled(applicationContext)) {
      motionMonitor.start()
      activityReporter.start()
      BesideHeartbeatReceiver.scheduleNext(applicationContext)
      BesideSleepReceiver.register(applicationContext)
      BesideActivityTransitionReceiver.register(applicationContext)
      motionExecutor.scheduleWithFixedDelay({
        try {
          if (!BesideBackgroundPrefs.isTrackingEnabled(applicationContext)) return@scheduleWithFixedDelay
          val isMoving = motionMonitor.isMoving()
          val partnerViewing = ::activityReporter.isInitialized && activityReporter.isPartnerViewing
          if (!isMoving && !partnerViewing) return@scheduleWithFixedDelay
          val now = SystemClock.elapsedRealtime()
          val battery = BesideBackgroundPrefs.readBatteryStatus(applicationContext)
          val profile = BesideBackgroundPrefs.getTrackingProfile(applicationContext)
          val (policyMoving, _, policyLowBat) = BesideBackgroundPrefs.getTrackingPolicy(applicationContext)
          val baseInterval = when {
            isMoving && profile == "battery_saver" -> policyLowBat
            isMoving -> policyMoving
            partnerViewing -> 15_000L
            else -> policyMoving
          }
          val interval = if (battery.second || battery.first < 0) baseInterval else when {
            battery.first <= 10 -> 45_000L
            battery.first <= 20 -> maxOf(policyLowBat, if (partnerViewing && !isMoving) 30_000L else policyLowBat)
            else -> baseInterval
          }
          if (now - lastLocationAttemptMs < interval) return@scheduleWithFixedDelay
          lastLocationAttemptMs = now
          val fix = getBestLastKnownLocation(applicationContext, allowCoarseIndoor = partnerViewing && !isMoving)
            ?: return@scheduleWithFixedDelay
          if (fix.hasSpeed()) motionMonitor.observeSpeed(fix.speed.toDouble())
          if (fix.time <= lastUploadedFixMs && (!partnerViewing || System.currentTimeMillis() - lastAnyUploadedFixMs < 20_000L)) {
            return@scheduleWithFixedDelay
          }
          if (sendMovingLocation(applicationContext, fix)) lastUploadedFixMs = fix.time
        } catch (_: Exception) {}
      }, 0, 6, TimeUnit.SECONDS)
    }
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP) {
      isRunning = false
      syncTask?.cancel(false)
      stopForeground(STOP_FOREGROUND_REMOVE)
      stopSelf()
      return START_NOT_STICKY
    }

    ensureNotificationChannel()
    val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    nm.cancel(BesideBackgroundPrefs.PERSISTENT_NOTIF_ID)
    val notification = BesideBackgroundPrefs.buildLastOrDefaultPartnerNotification(applicationContext)

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(
        NOTIFICATION_ID,
        notification,
        ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION
      )
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }

    if (intent?.action == ACTION_CANCEL_APK_DOWNLOAD) {
      BesideApkUpdater.cancel(applicationContext)
      return START_STICKY
    }

    if (intent?.action == ACTION_DOWNLOAD_APK) {
      val url = intent.getStringExtra("downloadUrl").orEmpty()
      val ver = intent.getStringExtra("version").orEmpty()
      val sha = intent.getStringExtra("expectedSha256").orEmpty()
      val sz = intent.getLongExtra("expectedSizeBytes", 0L)
      if (url.isNotBlank() && ver.isNotBlank()) {
        BesideApkUpdater.runDownloadWorker(
          appCtx = applicationContext,
          reactContext = null,
          downloadUrl = url,
          version = ver,
          expectedSha256 = sha,
          expectedSizeBytes = sz
        )
      }
      startPeriodicLoop()
      return START_STICKY
    }

    if (intent?.action == ACTION_SYNC_NOW) {
      executor.execute { runSingleSyncCycle(applicationContext, ::motionMonitor.isInitialized && motionMonitor.isMoving()) }
    } else {
      startPeriodicLoop()
    }

    return START_STICKY
  }

  override fun onTaskRemoved(rootIntent: Intent?) {
    super.onTaskRemoved(rootIntent)
    if (!BesideBackgroundPrefs.isTrackingEnabled(applicationContext)) return
    // Automatically schedule restart when user swipes the app away from Recents
    try {
      val restartIntent = Intent(applicationContext, BesideLocationService::class.java)
      val pi = PendingIntent.getService(
        applicationContext,
        901,
        restartIntent,
        PendingIntent.FLAG_ONE_SHOT or PendingIntent.FLAG_IMMUTABLE
      )
      val am = getSystemService(Context.ALARM_SERVICE) as AlarmManager
      am.set(AlarmManager.ELAPSED_REALTIME_WAKEUP, SystemClock.elapsedRealtime() + 4_000L, pi)
    } catch (_: Exception) {
      // Fallback to WorkManager
    }
    try {
      val work = OneTimeWorkRequestBuilder<BesideTrackingWorker>().build()
      WorkManager.getInstance(applicationContext).enqueue(work)
    } catch (_: Exception) {
      // Ignore
    }
  }

  override fun onDestroy() {
    isRunning = false
    syncTask?.cancel(true)
    if (screenReceiverRegistered) {
      try {
        unregisterReceiver(screenReceiver)
      } catch (_: Exception) {
        // Ignore
      }
      screenReceiverRegistered = false
    }
    if (::motionMonitor.isInitialized) motionMonitor.stop()
    if (::activityReporter.isInitialized) activityReporter.stop()
    if (!BesideBackgroundPrefs.isTrackingEnabled(applicationContext)) {
      BesideHeartbeatReceiver.cancel(applicationContext)
      BesideSleepReceiver.unregister(applicationContext)
      BesideActivityTransitionReceiver.unregister(applicationContext)
    }
    motionExecutor.shutdownNow()
    executor.shutdownNow()
    super.onDestroy()
  }

  override fun onBind(intent: Intent?): IBinder? = null

  private fun registerScreenReceiver() {
    if (screenReceiverRegistered) return
    try {
      val filter = IntentFilter().apply {
        addAction(Intent.ACTION_SCREEN_ON)
        addAction(Intent.ACTION_SCREEN_OFF)
        addAction(Intent.ACTION_USER_PRESENT)
        addAction(Intent.ACTION_SHUTDOWN)
        addAction(Intent.ACTION_BATTERY_LOW)
      }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        registerReceiver(screenReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
      } else {
        registerReceiver(screenReceiver, filter)
      }
      screenReceiverRegistered = true
      if (BesideBackgroundPrefs.isPhoneInteractive(applicationContext)) {
        BesideBackgroundPrefs.recordPhoneActiveNow(applicationContext)
      }
    } catch (_: Exception) {
      // Ignore
    }
  }

  private fun startPeriodicLoop() {
    if (syncTask != null && !syncTask!!.isCancelled) return
    val (_, policyStationaryMs, _) = BesideBackgroundPrefs.getTrackingPolicy(applicationContext)
    val basePeriodSec = (policyStationaryMs / 1000L).coerceIn(60L, 300L)
    var idleTick = 0
    syncTask = executor.scheduleWithFixedDelay(
      {
        val screenOn = BesideBackgroundPrefs.isPhoneInteractive(applicationContext)
        if (!screenOn) {
          idleTick++
          // Skipping odd ticks doubles the cadence while screen is OFF (~6 min default).
          if (idleTick % 2 == 1) return@scheduleWithFixedDelay
        } else {
          idleTick = 0
        }
        runSingleSyncCycle(applicationContext, ::motionMonitor.isInitialized && motionMonitor.isMoving())
      },
      2L,
      basePeriodSec,
      TimeUnit.SECONDS
    )
  }

  private fun ensureNotificationChannel() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      if (manager.getNotificationChannel(CHANNEL_ID) == null) {
        val channel = NotificationChannel(
          CHANNEL_ID,
          "Beside Location Sharing",
          NotificationManager.IMPORTANCE_LOW
        ).apply {
          description = "Required system notification while live location sharing is active."
          setShowBadge(false)
        }
        manager.createNotificationChannel(channel)
      }
    }
  }

  companion object {
    const val CHANNEL_ID = "beside_tracking"
    const val NOTIFICATION_ID = 4041
    const val ACTION_STOP = "com.beside.app.tracking.STOP"
    const val ACTION_SYNC_NOW = "com.beside.app.tracking.SYNC_NOW"
    const val ACTION_DOWNLOAD_APK = "com.beside.app.tracking.DOWNLOAD_APK"
    const val ACTION_CANCEL_APK_DOWNLOAD = "com.beside.app.tracking.CANCEL_APK_DOWNLOAD"
    private const val STATIONARY_UPLOAD_INTERVAL_MS = 10 * 60_000L

    @Volatile
    var isRunning: Boolean = false

    @Volatile
    private var lastAnyUploadedFixMs: Long = 0L

    @Volatile
    private var lastAcceptedLat: Double = Double.NaN
    @Volatile
    private var lastAcceptedLon: Double = Double.NaN
    @Volatile
    private var lastAcceptedTimeMs: Long = 0L
    @Volatile
    private var lastAcceptedSpeedMps: Double = Double.NaN

    private fun sendLastGaspSnapshot(context: Context) {
      try {
        val baseUrl = BesideBackgroundPrefs.getServerBaseUrl(context)
        val token = BesideBackgroundPrefs.getAccessToken(context)
        if (baseUrl.isBlank() || token.isBlank()) return
        val battery = BesideBackgroundPrefs.readBatteryStatus(context)
        val netType = BesideBackgroundPrefs.readNetworkType(context)
        val statusBody = JSONObject().apply {
          put("trackingStatus", "sharing_active")
          if (battery.first in 0..100) put("batteryPercent", battery.first)
          put("isCharging", battery.second)
          put("networkType", netType)
          put("carrierName", BesideBackgroundPrefs.readCarrierName(context))
          if (netType == "wifi") put("wifiSsid", BesideBackgroundPrefs.readWifiSsid(context))
          put("signalStrengthLevel", BesideBackgroundPrefs.readSignalStrengthLevel(context, netType))
          put("movementStatus", "unknown")
        }
        httpPostJson(context, "$baseUrl/v1/status", token, statusBody.toString())
        val lastKnown = getBestLastKnownLocation(context)
        if (lastKnown != null) {
          sendMovingLocation(context, lastKnown)
        }
      } catch (_: Exception) {
        // Best effort only; Android does not guarantee shutdown completion.
      }
    }

    private fun sendMovingLocation(context: Context, loc: Location): Boolean {
      val baseUrl = BesideBackgroundPrefs.getServerBaseUrl(context)
      var token = BesideBackgroundPrefs.getAccessToken(context)
      val userId = BesideBackgroundPrefs.getUserId(context)
      if (baseUrl.isBlank() || token.isBlank() || userId.isBlank()) return false
      // Reject OS-flagged mock locations immediately.
      val isMock = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) loc.isMock else @Suppress("DEPRECATION") loc.isFromMockProvider
      if (isMock) return false
      if (!loc.latitude.isFinite() || !loc.longitude.isFinite() || loc.latitude !in -90.0..90.0 || loc.longitude !in -180.0..180.0) {
        return false
      }
      val hasSpeed = loc.hasSpeed() && loc.speed.isFinite() && loc.speed >= 0f
      val speed = if (hasSpeed) loc.speed.toDouble() else Double.NaN
      val acc = if (loc.hasAccuracy() && loc.accuracy.isFinite()) loc.accuracy.toDouble() else Double.NaN
      // Filter implausible teleport spikes relative to the previous accepted fix (>45 m/s over >450m)
      // and avoid uploading synthetic ~10 m/s spoofing jumps (common Tehran Mehrabad GNSS spoof pattern).
      if (!lastAcceptedLat.isNaN() && !lastAcceptedLon.isNaN() && lastAcceptedTimeMs > 0L && loc.time > lastAcceptedTimeMs) {
        val dtSec = (loc.time - lastAcceptedTimeMs) / 1000.0
        val dist = haversineMeters(lastAcceptedLat, lastAcceptedLon, loc.latitude, loc.longitude)
        val implied = if (dtSec > 0.0) dist / dtSec else 0.0
        val looksLikeTeleport = dist >= 450.0 && implied > 45.0 && dtSec < 600.0
        val looksLikeSpoofJump = dist >= 1500.0 && implied >= 28.0 && hasSpeed && speed in 8.6..11.4
        if (looksLikeTeleport || looksLikeSpoofJump) {
          return false
        }
      }
      val sdkActivity = BesideBackgroundPrefs.getFreshDetectedActivity(context)
      val movement = when {
        sdkActivity != null -> sdkActivity
        !hasSpeed -> "unknown"
        !acc.isNaN() && acc > 80.0 && speed >= 0.6 && speed < 4.5 -> "unknown"
        speed >= 8.5 -> "driving"
        speed >= 4.5 -> "cycling"
        speed >= 2.2 -> "running"
        speed >= 0.6 -> "walking"
        else -> "stationary"
      }
      val sampleId = "bg-$userId-${loc.time}"
      val sample = JSONObject().apply {
        put("id", sampleId)
        put("latitude", loc.latitude)
        put("longitude", loc.longitude)
        put("accuracyMeters", loc.accuracy.toDouble())
        if (hasSpeed) put("speedMps", speed)
        put("confidence", when {
          loc.accuracy <= 35f -> "high"
          loc.accuracy <= 100f -> "medium"
          else -> "low"
        })
        put("recordedAt", BesideBackgroundPrefs.formatIsoUtc(loc.time))
      }
      val body = JSONObject().put("movementStatus", movement).put("samples", JSONArray().put(sample)).toString()
      var code = httpPostJson(context, "$baseUrl/v1/sync/locations", token, body)
      if (code == 401) {
        token = refreshAccessToken(context, baseUrl) ?: run {
          BesideBackgroundPrefs.enqueuePendingLocation(context, sampleId, body)
          return false
        }
        code = httpPostJson(context, "$baseUrl/v1/sync/locations", token, body)
      }
      if (code in 200..299) {
        lastAnyUploadedFixMs = System.currentTimeMillis()
        lastAcceptedLat = loc.latitude
        lastAcceptedLon = loc.longitude
        lastAcceptedTimeMs = loc.time
        lastAcceptedSpeedMps = speed
        return true
      }
      BesideBackgroundPrefs.enqueuePendingLocation(context, sampleId, body)
      return false
    }

    @Synchronized
    private fun evaluatePartnerBattery(context: Context, id: String, name: String, battery: Int, charging: Boolean, lastSeen: String, isFa: Boolean) {
      if (id.isBlank() || battery !in 0..100 || lastSeen.isBlank()) return
      val seen = try {
        val format = java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", java.util.Locale.US)
        format.timeZone = java.util.TimeZone.getTimeZone("UTC")
        format.parse(lastSeen)?.time ?: return
      } catch (_: Exception) { return }
      if (System.currentTimeMillis() - seen !in -30_000L..900_000L) return
      val prefs = context.getSharedPreferences("beside_partner_battery", Context.MODE_PRIVATE)
      val previous = prefs.getInt(id, 0)
      val band = when {
        charging || battery > 25 -> 0
        battery <= 10 -> 2
        battery <= 20 -> maxOf(previous, 1)
        else -> previous
      }
      if (band != previous) prefs.edit().putInt(id, band).apply()
      if (!charging && band > previous) {
        val title = if (isFa) "باتری $name کم است" else "$name's battery is low"
        val body = if (isFa) "باتری همسفر $battery٪ است." else "Your partner's battery is at $battery%."
        BesideBackgroundPrefs.showPartnerEventNotification(context, title, body, category = "battery", persistInAlerts = true)
      }
    }

    fun runSingleSyncCycle(context: Context, moving: Boolean = false) {
      BesideBackgroundPrefs.setServiceHeartbeatNow(context)
      val baseUrl = BesideBackgroundPrefs.getServerBaseUrl(context)
      var token = BesideBackgroundPrefs.getAccessToken(context)
      val userId = BesideBackgroundPrefs.getUserId(context)
      if (baseUrl.isBlank() || token.isBlank() || userId.isBlank()) return

      try {
        // 0. Drain durable offline background location queue
        val pendingLocs = BesideBackgroundPrefs.peekPendingLocations(context, 20)
        if (pendingLocs.isNotEmpty()) {
          val drained = mutableSetOf<String>()
          for ((qId, qBody) in pendingLocs) {
            var qCode = httpPostJson(context, "$baseUrl/v1/sync/locations", token, qBody)
            if (qCode == 401) {
              token = refreshAccessToken(context, baseUrl) ?: break
              qCode = httpPostJson(context, "$baseUrl/v1/sync/locations", token, qBody)
            }
            if (qCode in 200..299) {
              drained.add(qId)
            } else if (qCode in 400..499 && qCode != 429) {
              drained.add(qId)
            } else {
              break
            }
          }
          BesideBackgroundPrefs.removePendingLocations(context, drained)
        }

        // 0b. Drain durable offline sleep/rest session queue (captures overnight sleep even with Wi-Fi/data turned off)
        val pendingSleeps = BesideBackgroundPrefs.peekPendingSleep(context, 20)
        if (pendingSleeps.isNotEmpty()) {
          val drainedSleeps = mutableSetOf<String>()
          for ((sId, sBody) in pendingSleeps) {
            var sCode = httpPostJson(context, "$baseUrl/v1/sleep", token, sBody)
            if (sCode == 401) {
              token = refreshAccessToken(context, baseUrl) ?: break
              sCode = httpPostJson(context, "$baseUrl/v1/sleep", token, sBody)
            }
            if (sCode in 200..299 || (sCode in 400..499 && sCode != 429)) {
              drainedSleeps.add(sId)
            } else {
              break
            }
          }
          BesideBackgroundPrefs.removePendingSleep(context, drainedSleeps)
        }

        // 1. Read self telemetry & location
        val battery = BesideBackgroundPrefs.readBatteryStatus(context)
        val netType = BesideBackgroundPrefs.readNetworkType(context)
        val carrier = BesideBackgroundPrefs.readCarrierName(context)
        val wifiSsid = if (netType == "wifi") BesideBackgroundPrefs.readWifiSsid(context) else ""
        val signalLevel = BesideBackgroundPrefs.readSignalStrengthLevel(context, netType)
        val speedMps: Double? = null

        val isPhoneActive = BesideBackgroundPrefs.isPhoneInteractive(context)
        if (isPhoneActive) {
          BesideBackgroundPrefs.recordPhoneActiveNow(context)
        }
        val lastPhoneActivityIso = BesideBackgroundPrefs.formatIsoUtc(
          BesideBackgroundPrefs.getLastPhoneActivityMs(context)
        )
        val (isSleeping, sleepStartedIso) = BesideBackgroundPrefs.evaluateSelfSleepState(context, speedMps)

        // Send occasional device status independently of location; never leave stale movement stuck.
        val statusBody = JSONObject().apply {
          put("trackingStatus", "sharing_active")
          if (battery.first in 0..100) put("batteryPercent", battery.first)
          put("isCharging", battery.second)
          put("networkType", netType)
          put("carrierName", carrier)
          if (netType == "wifi") put("wifiSsid", wifiSsid)
          put("signalStrengthLevel", signalLevel)
          val sdkAct = BesideBackgroundPrefs.getFreshDetectedActivity(context)
          if (sdkAct != null) {
            put("movementStatus", sdkAct)
          } else if (!moving) {
            put("movementStatus", "stationary")
          }
          put("isPhoneActive", isPhoneActive)
          put("lastPhoneActivityAt", lastPhoneActivityIso)
          put("isLikelySleeping", isSleeping)
          put("sleepStartedAt", sleepStartedIso)
        }
        val code = httpPostJson(context, "$baseUrl/v1/status", token, statusBody.toString())
        if (code == 401) {
          token = refreshAccessToken(context, baseUrl) ?: return
          httpPostJson(context, "$baseUrl/v1/status", token, statusBody.toString())
        }

        // 2a. Keep stationary users present on the map with a periodic balanced/indoor-friendly fix
        if (BesideBackgroundPrefs.isTrackingEnabled(context) &&
          !moving &&
          (lastAnyUploadedFixMs == 0L || System.currentTimeMillis() - lastAnyUploadedFixMs >= STATIONARY_UPLOAD_INTERVAL_MS)
        ) {
          val stationaryFix = getBestLastKnownLocation(context, allowCoarseIndoor = true)
          if (stationaryFix != null) {
            sendMovingLocation(context, stationaryFix)
          }
        }

        // 2b. If currently sleeping, upsert ongoing sleep session on server
        if (isSleeping) {
          val offSinceMs = BesideBackgroundPrefs.getScreenOffSinceMs(context)
          if (offSinceMs > 0L) {
            val nowMs = System.currentTimeMillis()
            val durationMin = ((nowMs - offSinceMs) / 60_000L).toInt()
            uploadSleepSession(context, offSinceMs, nowMs, durationMin, true, sleepStartedIso)
          }
        }

        // 3. Poll partner status + latest location + messages (works without Google/FCM!)
        val pairingRes = httpGetJson(baseUrl + "/v1/pairing/status", token)
        if (pairingRes.first == 401) {
          token = refreshAccessToken(context, baseUrl) ?: return
        }
        val pairingJson = if (pairingRes.first == 200) JSONObject(pairingRes.second) else null
        val isPaired = pairingJson?.optBoolean("isPaired", false) ?: false
        val partnerObj = pairingJson?.optJSONObject("partner")

        if (isPaired && partnerObj != null) {
          val isFa = BesideBackgroundPrefs.getLanguage(context) == "fa"
          val pName = partnerObj.optString("name", if (isFa) "همسفر" else "Partner")
          val pBat = partnerObj.optInt("batteryPercent", 0)
          val pChg = partnerObj.optBoolean("isCharging", false)
          val pNet = partnerObj.optString("networkType", "offline")
          val pCarrier = partnerObj.optString("carrierName", "")
          val pWifi = partnerObj.optString("wifiSsid", "")
          val pMove = partnerObj.optString("movementStatus", "unknown")
          val pLastSeen = partnerObj.optString("lastSeenAt", "")
          evaluatePartnerBattery(context, partnerObj.optString("id"), pName, pBat, pChg, pLastSeen, isFa)
          val pSleeping = partnerObj.optBoolean("isLikelySleeping", false)

          // Fetch partner latest location for place matching & arrival/departure alerts
          val histRes = httpGetJson("$baseUrl/v1/history", token)
          var currentPlaceName: String? = null
          if (histRes.first == 200) {
            val histJson = JSONObject(histRes.second)
            val locs = histJson.optJSONArray("locations") ?: JSONArray()
            for (i in 0 until locs.length()) {
              val item = locs.optJSONObject(i) ?: continue
              if (item.optString("userId") != userId) {
                val pLat = item.optDouble("latitude", Double.NaN)
                val pLon = item.optDouble("longitude", Double.NaN)
                val pAcc = item.optDouble("accuracyMeters", 50.0)
                if (!pLat.isNaN() && !pLon.isNaN() && pAcc <= 120.0) {
                  BesideMapWidget.maybeFetchMapBitmapAsync(
                    context,
                    pLat,
                    pLon,
                    partnerObj.optString("privacyMode", "exact") == "bubble"
                  )
                  currentPlaceName = evaluateAndNotifyPartnerPlace(
                    context, pName, pLat, pLon, isFa, item
                  )
                }
                break
              }
            }
          }

          // Update persistent partner notification natively
          val netDisplay = formatNetworkDisplay(pNet, pCarrier, pWifi, isFa)
          val pLastLocIso = partnerObj.optString("lastLocationAt", "")
          val pLastLocMs = parseIsoUtcMs(pLastLocIso)
          val hasRecentLoc = pLastLocMs > 0L && (System.currentTimeMillis() - pLastLocMs) <= 180_000L
          val statusDisplay = when {
            pSleeping -> if (isFa) "احتمالاً در خواب" else "Resting (est.)"
            !currentPlaceName.isNullOrBlank() -> if (isFa) "در $currentPlaceName" else "At $currentPlaceName"
            hasRecentLoc && pMove == "driving" -> if (isFa) "در حال رانندگی" else "Driving"
            hasRecentLoc && pMove == "walking" -> if (isFa) "در حال پیاده‌روی" else "Walking"
            hasRecentLoc && pMove == "running" -> if (isFa) "در حال دویدن" else "Running"
            hasRecentLoc && pMove == "cycling" -> if (isFa) "دوچرخه‌سواری" else "Cycling"
            hasRecentLoc && pMove == "stationary" -> if (isFa) "ثابت" else "Still"
            pNet != "offline" && pLastSeen.isNotBlank() -> if (isFa) "آنلاین" else "Online"
            else -> if (isFa) "آفلاین" else "Offline"
          }
          val batText = if (pLastSeen.isBlank()) "—" else "$pBat%${if (pChg) " ⚡" else ""}"
          val timeRefMs = if (pLastLocMs > 0L) pLastLocMs else parseIsoUtcMs(pLastSeen)
          val timeText = formatCompactAge(timeRefMs, isFa)
          val isOnline = pNet != "offline" && pLastSeen.isNotBlank()
          BesideBackgroundPrefs.showPersistentPartnerBanner(
            context = context,
            title = pName,
            statusText = statusDisplay,
            batteryText = batText,
            netText = netDisplay,
            timeText = timeText,
            isCharging = pChg,
            isOnline = isOnline,
            networkType = if (isOnline) pNet else "offline"
          )

          // Poll messages and notify on new partner message
          val msgRes = httpGetJson("$baseUrl/v1/messages", token)
          if (msgRes.first == 200) {
            val msgs = JSONObject(msgRes.second).optJSONArray("messages") ?: JSONArray()
            val lastSeenMsgId = BesideBackgroundPrefs.getLastMessageId(context)
            var newestPartnerMsgId = ""
            var newestPartnerText = ""
            for (i in 0 until msgs.length()) {
              val m = msgs.optJSONObject(i) ?: continue
              if (m.optString("senderId") != userId) {
                newestPartnerMsgId = m.optString("id")
                newestPartnerText = m.optString("text")
              }
            }
            if (newestPartnerMsgId.isNotBlank()) {
              if (lastSeenMsgId.isNotBlank() && newestPartnerMsgId != lastSeenMsgId) {
                BesideBackgroundPrefs.showPartnerEventNotification(context, pName, newestPartnerText, category = "chat", persistInAlerts = false)
              }
              BesideBackgroundPrefs.setLastMessageId(context, newestPartnerMsgId)
            }
          }
        }

        // 4. Check for APK updates independently of pairing so notifications arrive quickly
        checkForApkUpdateNotification(context, baseUrl, token)
      } catch (_: Exception) {
        // Transient network error; will retry next tick
      }
    }

    private fun evaluateAndNotifyPartnerPlace(
      context: Context,
      partnerName: String,
      lat: Double,
      lon: Double,
      isFa: Boolean,
      sample: JSONObject
    ): String? {
      val places = try {
        val array = JSONArray(BesideBackgroundPrefs.getSavedPlacesJson(context))
        (0 until array.length()).mapNotNull { array.optJSONObject(it) }
          .filter { it.optString("id").isNotBlank() && it.optString("name").isNotBlank() &&
            it.optDouble("latitude", Double.NaN).isFinite() && it.optDouble("longitude", Double.NaN).isFinite() }
      } catch (_: Exception) { emptyList<JSONObject>() }
      val file = java.io.File(context.filesDir, "beside_partner_presence.json")
      val previous = try { JSONObject(file.readText()) } catch (_: Exception) { JSONObject() }
      val partnerId = sample.optString("userId")
      val config = places.map {
        "${it.optString("id")}:${it.optDouble("latitude")}:${it.optDouble("longitude")}:${it.optDouble("radiusMeters", 150.0)}"
      }.sorted().joinToString("|")
      val previousId = previous.optString("placeId", "")
      val sameConfig = previous.optString("partnerId") == partnerId && previous.optString("config") == config
      fun distance(place: JSONObject) = haversineMeters(
        lat, lon, place.optDouble("latitude"), place.optDouble("longitude")
      )
      val previousPlace = places.find { it.optString("id") == previousId }
      val retained = if (sameConfig && previousPlace != null &&
        distance(previousPlace) <= previousPlace.optDouble("radiusMeters", 150.0) + 25.0) previousPlace else null
      val matched = retained ?: places.filter { distance(it) <= it.optDouble("radiusMeters", 150.0) }
        .minByOrNull { distance(it) }
      val name = matched?.optString("name")
      val targetId = matched?.optString("id") ?: ""
      val fixMs = try {
        val raw = sample.optString("recordedAt").replace(Regex("\\.(\\d+)(?=Z|[+-]\\d\\d:\\d\\d$)")) {
          "." + it.groupValues[1].take(3).padEnd(3, '0')
        }
        val pattern = if (raw.contains('.')) "yyyy-MM-dd'T'HH:mm:ss.SSSX" else "yyyy-MM-dd'T'HH:mm:ssX"
        java.text.SimpleDateFormat(pattern, java.util.Locale.US).apply { isLenient = false }.parse(raw)?.time ?: 0L
      } catch (_: Exception) { 0L }
      val now = System.currentTimeMillis()
      if (partnerId.isBlank() || fixMs <= 0L || fixMs > now + 30_000L || now - fixMs > 240_000L ||
        sample.optString("confidence") == "low") return name
      val lastFix = previous.optLong("lastFixMs", 0L)
      if (sameConfig && fixMs <= lastFix) return name

      var stableId = previousId
      var pendingId = previous.optString("pendingId", "")
      var pendingSince = previous.optLong("pendingSince", 0L)
      var event: String? = null
      if (!sameConfig || lastFix == 0L || fixMs - lastFix > 300_000L) {
        stableId = targetId
        pendingId = ""
        pendingSince = 0L
      } else if (targetId == stableId) {
        pendingId = ""
        pendingSince = 0L
      } else if (pendingSince == 0L || pendingId != targetId) {
        pendingId = targetId
        pendingSince = fixMs
      } else if (fixMs - pendingSince >= 45_000L) {
        event = if (targetId.isNotBlank()) "arrival" else "departure"
        stableId = targetId
        pendingId = ""
        pendingSince = 0L
      }
      val next = JSONObject().apply {
        put("partnerId", partnerId)
        put("config", config)
        put("placeId", stableId)
        put("lastFixMs", fixMs)
        put("pendingId", pendingId)
        put("pendingSince", pendingSince)
      }
      try {
        val tmp = java.io.File(context.filesDir, "beside_partner_presence.${android.os.Process.myPid()}.tmp")
        tmp.writeText(next.toString())
        if (!tmp.renameTo(file)) return name
      } catch (_: Exception) { return name }
      if (event == "arrival" && matched?.optBoolean("notifyArrival", true) == true && name != null) {
        val title = if (isFa) "$partnerName به $name رسید" else "$partnerName arrived at $name"
        val body = if (isFa) "موقعیت همسفر تایید شد." else "Confirmed via location update."
        BesideBackgroundPrefs.showPartnerEventNotification(context, title, body, category = "geofence", persistInAlerts = true)
      } else if (event == "departure" && previousPlace?.optBoolean("notifyDeparture", true) == true) {
        val oldName = previousPlace.optString("name")
        val title = if (isFa) "$partnerName از $oldName خارج شد" else "$partnerName left $oldName"
        val body = if (isFa) "خروج همسفر ثبت شد." else "Departure detected via location update."
        BesideBackgroundPrefs.showPartnerEventNotification(context, title, body, category = "geofence", persistInAlerts = true)
      }
      return name
    }

    fun uploadExternalSleepSegment(
      context: Context,
      sleepStartMs: Long,
      wakeMs: Long,
      durationMin: Int,
      confidenceNote: String
    ) {
      val baseUrl = BesideBackgroundPrefs.getServerBaseUrl(context)
      var token = BesideBackgroundPrefs.getAccessToken(context)
      val userId = BesideBackgroundPrefs.getUserId(context)
      if (baseUrl.isBlank() || token.isBlank() || userId.isBlank()) return
      val sessionId = "sleep-sdk-$userId-$sleepStartMs"
      val dateKey = BesideBackgroundPrefs.formatLocalDateKey(wakeMs)
      val body = JSONObject().apply {
        put("id", sessionId)
        put("dateKey", dateKey)
        put("sleepStart", BesideBackgroundPrefs.formatLocalTimeHHmm(sleepStartMs))
        put("wakeTime", BesideBackgroundPrefs.formatLocalTimeHHmm(wakeMs))
        put("sleepStartAt", BesideBackgroundPrefs.formatIsoUtc(sleepStartMs))
        put("wakeAt", BesideBackgroundPrefs.formatIsoUtc(wakeMs))
        put("durationMinutes", durationMin)
        put("isOngoing", false)
        put("confidenceNote", confidenceNote)
      }.toString()
      try {
        var code = httpPostJson(context, "$baseUrl/v1/sleep", token, body)
        if (code == 401) {
          token = refreshAccessToken(context, baseUrl) ?: run {
            BesideBackgroundPrefs.enqueuePendingSleep(context, sessionId, body)
            return
          }
          code = httpPostJson(context, "$baseUrl/v1/sleep", token, body)
        }
        if (code !in 200..299) {
          BesideBackgroundPrefs.enqueuePendingSleep(context, sessionId, body)
        }
      } catch (_: Exception) {
        BesideBackgroundPrefs.enqueuePendingSleep(context, sessionId, body)
      }
    }

    private fun uploadSleepSession(
      context: Context,
      sleepStartMs: Long,
      wakeMs: Long,
      durationMin: Int,
      isOngoing: Boolean,
      sleepStartIsoOverride: String
    ) {
      val baseUrl = BesideBackgroundPrefs.getServerBaseUrl(context)
      var token = BesideBackgroundPrefs.getAccessToken(context)
      val userId = BesideBackgroundPrefs.getUserId(context)
      if (baseUrl.isBlank() || token.isBlank() || userId.isBlank()) return
      val sessionId = "sleep-$userId-$sleepStartMs"
      val dateKey = BesideBackgroundPrefs.formatLocalDateKey(wakeMs)
      val startIso = if (sleepStartIsoOverride.isNotBlank()) sleepStartIsoOverride else BesideBackgroundPrefs.formatIsoUtc(sleepStartMs)
      val body = JSONObject().apply {
        // Unique ID per sleep bout prevents naps/short wakeups from overwriting overnight sleep.
        put("id", sessionId)
        put("dateKey", dateKey)
        put("sleepStart", BesideBackgroundPrefs.formatLocalTimeHHmm(sleepStartMs))
        put("wakeTime", if (isOngoing) "" else BesideBackgroundPrefs.formatLocalTimeHHmm(wakeMs))
        put("sleepStartAt", startIso)
        if (!isOngoing) put("wakeAt", BesideBackgroundPrefs.formatIsoUtc(wakeMs))
        put("durationMinutes", durationMin)
        put("isOngoing", isOngoing)
        put(
          "confidenceNote",
          if (isOngoing) "Estimated from screen-off & night-time inactivity"
          else "Estimated from continuous screen-off & inactivity window"
        )
      }.toString()
      try {
        var code = httpPostJson(context, "$baseUrl/v1/sleep", token, body)
        if (code == 401) {
          token = refreshAccessToken(context, baseUrl) ?: run {
            BesideBackgroundPrefs.enqueuePendingSleep(context, sessionId, body)
            return
          }
          code = httpPostJson(context, "$baseUrl/v1/sleep", token, body)
        }
        if (code !in 200..299) {
          BesideBackgroundPrefs.enqueuePendingSleep(context, sessionId, body)
        }
      } catch (_: Exception) {
        BesideBackgroundPrefs.enqueuePendingSleep(context, sessionId, body)
      }
    }

    private fun compareSemVer(a: String, b: String): Int {
      val pa = a.split(".").map { it.toIntOrNull() ?: 0 }
      val pb = b.split(".").map { it.toIntOrNull() ?: 0 }
      val len = maxOf(pa.size, pb.size)
      for (i in 0 until len) {
        val diff = pa.getOrElse(i) { 0 } - pb.getOrElse(i) { 0 }
        if (diff != 0) return diff
      }
      return 0
    }

    private fun checkForApkUpdateNotification(context: Context, baseUrl: String, token: String) {
      try {
        val res = httpGetJson("$baseUrl/v1/app/version", token)
        if (res.first != 200) return
        val json = JSONObject(res.second)
        val latest = json.optString("latestVersion", "").trim()
        val notifyUsers = json.optBoolean("notifyUsers", true)
        val isForced = json.optBoolean("isForced", false)
        val notes = json.optString("releaseNotes", "")
        if (!notifyUsers || latest.isBlank()) return
        if (compareSemVer(latest, com.beside.app.BuildConfig.VERSION_NAME) <= 0) return
        val lastNotified = BesideBackgroundPrefs.getLastNotifiedApkVersion(context)
        if (lastNotified == latest) return
        BesideBackgroundPrefs.setLastNotifiedApkVersion(context, latest)
        BesideBackgroundPrefs.showUpdateAvailableNotification(context, latest, notes, isForced)
      } catch (_: Exception) {}
    }

    private fun parseIsoUtcMs(iso: String): Long {
      if (iso.isBlank()) return 0L
      return try {
        val cleaned = iso.replace(Regex("\\.(\\d+)(?=Z|[+-]\\d\\d:\\d\\d$)")) {
          "." + it.groupValues[1].take(3).padEnd(3, '0')
        }
        val pattern = if (cleaned.contains('.')) "yyyy-MM-dd'T'HH:mm:ss.SSSX" else "yyyy-MM-dd'T'HH:mm:ssX"
        java.text.SimpleDateFormat(pattern, java.util.Locale.US).apply { isLenient = false }.parse(cleaned)?.time ?: 0L
      } catch (_: Exception) { 0L }
    }

    private fun formatCompactAge(refMs: Long, isFa: Boolean): String {
      if (refMs <= 0L) return "—"
      val diffSec = ((System.currentTimeMillis() - refMs) / 1000L).coerceAtLeast(0L)
      return when {
        diffSec < 15 -> if (isFa) "الان" else "now"
        diffSec < 60 -> if (isFa) "$diffSec ث" else "${diffSec}s"
        diffSec < 3600 -> if (isFa) "${diffSec / 60} د" else "${diffSec / 60}m"
        diffSec < 86400 -> if (isFa) "${diffSec / 3600} س" else "${diffSec / 3600}h"
        else -> if (isFa) "${diffSec / 86400} ر" else "${diffSec / 86400}d"
      }
    }

    private fun formatNetworkDisplay(net: String, carrier: String, wifiSsid: String, isFa: Boolean): String {
      return when (net) {
        "offline" -> if (isFa) "آفلاین" else "Offline"
        "wifi" -> if (wifiSsid.isNotBlank()) "Wi-Fi • $wifiSsid" else if (isFa) "وای‌فای" else "Wi-Fi"
        else -> {
          val gen = when (net) {
            "5g" -> "5G"
            "4.5g" -> "4.5G"
            "4g" -> "4G"
            "3g" -> "3G"
            else -> if (isFa) "موبایل" else "Mobile"
          }
          if (carrier.isNotBlank()) "$gen • $carrier" else gen
        }
      }
    }

    @SuppressLint("MissingPermission")
    private fun getBestLastKnownLocation(context: Context, allowCoarseIndoor: Boolean = false): Location? {
      val fine = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
      val coarse = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
      if (!fine && !(allowCoarseIndoor && coarse)) return null
      val maxAccuracy = if (allowCoarseIndoor) 150f else 50f
      val maxAgeMs = if (allowCoarseIndoor) 120_000L else 15_000L
      fun isAcceptable(location: Location?, accCap: Float) = location != null &&
        location.hasAccuracy() &&
        location.accuracy.isFinite() &&
        location.accuracy <= accCap &&
        location.time > 0L &&
        System.currentTimeMillis() - location.time in -3_000L..maxAgeMs

      val client = com.google.android.gms.location.LocationServices.getFusedLocationProviderClient(context)
      // Always attempt HIGH_ACCURACY first so outdoor/window fixes achieve 3-20m instead of 100m Wi-Fi caps.
      if (fine) {
        val hiCancel = com.google.android.gms.tasks.CancellationTokenSource()
        val hiFix = try {
          val hiReq = com.google.android.gms.location.CurrentLocationRequest.Builder()
            .setPriority(com.google.android.gms.location.Priority.PRIORITY_HIGH_ACCURACY)
            .setMaxUpdateAgeMillis(if (allowCoarseIndoor) 10_000L else 3_000L)
            .setDurationMillis(10_000L)
            .build()
          com.google.android.gms.tasks.Tasks.await(client.getCurrentLocation(hiReq, hiCancel.token), 12, TimeUnit.SECONDS)
        } catch (_: Exception) { null } finally { hiCancel.cancel() }
        if (isAcceptable(hiFix, if (allowCoarseIndoor) 80f else 50f)) return hiFix
        if (allowCoarseIndoor && isAcceptable(hiFix, maxAccuracy)) return hiFix
      }

      // Indoor fallback: balanced power (Wi-Fi / cell) when GPS times out or fine permission is absent.
      if (allowCoarseIndoor) {
        val balCancel = com.google.android.gms.tasks.CancellationTokenSource()
        val balFix = try {
          val balReq = com.google.android.gms.location.CurrentLocationRequest.Builder()
            .setPriority(com.google.android.gms.location.Priority.PRIORITY_BALANCED_POWER_ACCURACY)
            .setMaxUpdateAgeMillis(60_000L)
            .setDurationMillis(8_000L)
            .build()
          com.google.android.gms.tasks.Tasks.await(client.getCurrentLocation(balReq, balCancel.token), 10, TimeUnit.SECONDS)
        } catch (_: Exception) { null } finally { balCancel.cancel() }
        if (isAcceptable(balFix, maxAccuracy)) return balFix
      }

      return try {
        val manager = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
        listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER, LocationManager.PASSIVE_PROVIDER)
          .mapNotNull { provider -> try { manager.getLastKnownLocation(provider) } catch (_: Exception) { null } }
          .filter { isAcceptable(it, maxAccuracy) }.maxByOrNull { it.time }
      } catch (_: Exception) { null }
    }

    internal fun refreshAccessToken(context: Context, baseUrl: String): String? {
      val refresh = BesideBackgroundPrefs.getRefreshToken(context)
      if (refresh.isBlank()) return null
      var conn: HttpURLConnection? = null
      return try {
        val body = JSONObject().put("refreshToken", refresh).toString()
        conn = (URL("$baseUrl/v1/auth/refresh").openConnection() as HttpURLConnection).apply {
          requestMethod = "POST"
          connectTimeout = 10_000
          readTimeout = 10_000
          doOutput = true
          setRequestProperty("Content-Type", "application/json")
        }
        OutputStreamWriter(conn.outputStream).use { it.write(body) }
        if (conn.responseCode == 200) {
          val resp = BufferedReader(InputStreamReader(conn.inputStream)).use { it.readText() }
          val json = JSONObject(resp)
          val newAccess = json.optString("accessToken")
          val newRefresh = json.optString("refreshToken", refresh)
          if (newAccess.isNotBlank()) {
            BesideBackgroundPrefs.updateTokens(context, newAccess, newRefresh)
            newAccess
          } else null
        } else {
          null
        }
      } catch (_: Exception) {
        null
      } finally {
        conn?.disconnect()
      }
    }

    private fun httpPostJson(context: Context, urlStr: String, token: String, jsonBody: String): Int {
      var conn: HttpURLConnection? = null
      return try {
        conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
          requestMethod = "POST"
          connectTimeout = 10_000
          readTimeout = 10_000
          doOutput = true
          setRequestProperty("Content-Type", "application/json")
          setRequestProperty("Authorization", "Bearer $token")
        }
        OutputStreamWriter(conn.outputStream).use { it.write(jsonBody) }
        conn.responseCode
      } catch (_: Exception) {
        -1
      } finally {
        conn?.disconnect()
      }
    }

    private fun httpGetJson(urlStr: String, token: String): Pair<Int, String> {
      var conn: HttpURLConnection? = null
      return try {
        conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
          requestMethod = "GET"
          connectTimeout = 10_000
          readTimeout = 10_000
          setRequestProperty("Authorization", "Bearer $token")
        }
        val code = conn.responseCode
        val stream = if (code in 200..299) conn.inputStream else conn.errorStream
        val text = if (stream != null) BufferedReader(InputStreamReader(stream)).use { it.readText() } else ""
        Pair(code, text)
      } catch (_: Exception) {
        Pair(-1, "")
      } finally {
        conn?.disconnect()
      }
    }

    private fun haversineMeters(lat1: Double, lon1: Double, lat2: Double, lon2: Double): Double {
      val r = 6371000.0
      val dLat = Math.toRadians(lat2 - lat1)
      val dLon = Math.toRadians(lon2 - lon1)
      val a = sin(dLat / 2).pow(2) +
        cos(Math.toRadians(lat1)) * cos(Math.toRadians(lat2)) * sin(dLon / 2).pow(2)
      return 2 * r * atan2(sqrt(a), sqrt(1 - a))
    }
  }
}

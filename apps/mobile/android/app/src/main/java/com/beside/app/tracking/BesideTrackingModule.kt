package com.beside.app.tracking

import android.Manifest
import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import android.telephony.PhoneStateListener
import android.telephony.TelephonyCallback
import android.telephony.TelephonyDisplayInfo
import android.telephony.TelephonyManager
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.google.android.gms.location.Geofence
import com.google.android.gms.location.GeofencingRequest
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.google.android.gms.tasks.CancellationTokenSource
import java.util.concurrent.TimeUnit

class BesideTrackingModule(
  private val reactContext: ReactApplicationContext
) : ReactContextBaseJavaModule(reactContext) {

  private var displayInfoRegistered = false

  override fun getName(): String = "BesideTrackingModule"

  init {
    registerDisplayInfoListenerIfPermitted()
  }

  @SuppressLint("MissingPermission")
  private fun registerDisplayInfoListenerIfPermitted() {
    if (displayInfoRegistered) return
    if (!hasPermission(Manifest.permission.READ_PHONE_STATE)) return
    try {
      val tm = reactContext.getSystemService(Context.TELEPHONY_SERVICE) as TelephonyManager
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        val cb = object : TelephonyCallback(), TelephonyCallback.DisplayInfoListener {
          override fun onDisplayInfoChanged(telephonyDisplayInfo: TelephonyDisplayInfo) {
            BesideBackgroundPrefs.setOverrideNetworkType(reactContext, telephonyDisplayInfo.overrideNetworkType)
          }
        }
        tm.registerTelephonyCallback(reactContext.mainExecutor, cb)
        displayInfoRegistered = true
      } else if (Build.VERSION.SDK_INT == Build.VERSION_CODES.R) {
        @Suppress("DEPRECATION")
        val listener = object : PhoneStateListener() {
          @Deprecated("Deprecated in Java")
          override fun onDisplayInfoChanged(telephonyDisplayInfo: TelephonyDisplayInfo) {
            BesideBackgroundPrefs.setOverrideNetworkType(reactContext, telephonyDisplayInfo.overrideNetworkType)
          }
        }
        @Suppress("DEPRECATION")
        tm.listen(listener, PhoneStateListener.LISTEN_DISPLAY_INFO_CHANGED)
        displayInfoRegistered = true
      }
    } catch (_: Exception) {
      // Ignore if device blocks TelephonyCallback
    }
  }

  @ReactMethod
  fun configureBackgroundSync(
    serverBaseUrl: String,
    accessToken: String,
    refreshToken: String,
    userId: String,
    language: String,
    savedPlacesJson: String,
    trackingProfile: String,
    enabled: Boolean,
    promise: Promise
  ) {
    try {
      BesideBackgroundPrefs.saveTrackingProfile(reactContext, trackingProfile)
      BesideBackgroundPrefs.saveConfig(
        context = reactContext,
        serverBaseUrl = serverBaseUrl,
        accessToken = accessToken,
        refreshToken = refreshToken,
        userId = userId,
        language = language,
        savedPlacesJson = savedPlacesJson,
        enabled = enabled
      )
      if (enabled && (hasPermission(Manifest.permission.ACCESS_FINE_LOCATION) || hasPermission(Manifest.permission.ACCESS_COARSE_LOCATION))) {
        val intent = Intent(reactContext, BesideLocationService::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          reactContext.startForegroundService(intent)
        } else {
          reactContext.startService(intent)
        }
        val work = PeriodicWorkRequestBuilder<BesideTrackingWorker>(15, TimeUnit.MINUTES).build()
        WorkManager.getInstance(reactContext).enqueueUniquePeriodicWork(
          WORK_NAME,
          ExistingPeriodicWorkPolicy.KEEP,
          work
        )
      }
      // Stop background work and clear session-scoped native state when sharing is disabled.
      if (!enabled) {
        BesideBackgroundPrefs.clearSessionState(reactContext)
        reactContext.stopService(Intent(reactContext, BesideLocationService::class.java))
        WorkManager.getInstance(reactContext).cancelUniqueWork(WORK_NAME)
      }
      promise.resolve(true)
    } catch (e: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun getTrackingEnvironment(promise: Promise) {
    try {
      registerDisplayInfoListenerIfPermitted()
      val fineGranted = hasPermission(Manifest.permission.ACCESS_FINE_LOCATION)
      val coarseGranted = hasPermission(Manifest.permission.ACCESS_COARSE_LOCATION)
      val backgroundGranted = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        hasPermission(Manifest.permission.ACCESS_BACKGROUND_LOCATION)
      } else {
        fineGranted || coarseGranted
      }
      val activityRecognitionGranted = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        hasPermission(Manifest.permission.ACTIVITY_RECOGNITION)
      } else {
        true
      }

      val locManager = reactContext.getSystemService(Context.LOCATION_SERVICE) as LocationManager
      val locationServicesEnabled = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
        locManager.isLocationEnabled
      } else {
        locManager.isProviderEnabled(LocationManager.GPS_PROVIDER) ||
          locManager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)
      }

      val powerManager = reactContext.getSystemService(Context.POWER_SERVICE) as PowerManager
      val isPowerSave = powerManager.isPowerSaveMode
      val ignoringBatteryOpt = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        powerManager.isIgnoringBatteryOptimizations(reactContext.packageName)
      } else {
        true
      }

      val batteryStatus = BesideBackgroundPrefs.readBatteryStatus(reactContext)
      val networkType = BesideBackgroundPrefs.readNetworkType(reactContext)
      val carrierName = BesideBackgroundPrefs.readCarrierName(reactContext)
      val wifiSsid = if (networkType == "wifi") BesideBackgroundPrefs.readWifiSsid(reactContext) else ""
      val signalStrengthLevel = BesideBackgroundPrefs.readSignalStrengthLevel(reactContext, networkType)
      val notificationsEnabled = NotificationManagerCompat.from(reactContext).areNotificationsEnabled()
      val isPhoneActive = BesideBackgroundPrefs.isPhoneInteractive(reactContext)
      if (isPhoneActive) {
        BesideBackgroundPrefs.recordPhoneActiveNow(reactContext)
      }
      val lastPhoneActivityAt = BesideBackgroundPrefs.formatIsoUtc(
        BesideBackgroundPrefs.getLastPhoneActivityMs(reactContext)
      )

      val result = Arguments.createMap().apply {
        putBoolean("fineLocationGranted", fineGranted)
        putBoolean("coarseLocationGranted", coarseGranted)
        putBoolean("backgroundLocationGranted", backgroundGranted)
        putBoolean("activityRecognitionGranted", activityRecognitionGranted)
        putBoolean("locationServicesEnabled", locationServicesEnabled)
        putBoolean("isPowerSaveMode", isPowerSave)
        putBoolean("isIgnoringBatteryOptimizations", ignoringBatteryOpt)
        putBoolean("notificationsEnabled", notificationsEnabled)
        putInt("batteryPercent", batteryStatus.first)
        putBoolean("isCharging", batteryStatus.second)
        putString("networkType", networkType)
        putString("carrierName", carrierName)
        putString("wifiSsid", wifiSsid)
        putInt("signalStrengthLevel", signalStrengthLevel)
        putBoolean("isPhoneActive", isPhoneActive)
        putString("lastPhoneActivityAt", lastPhoneActivityAt)
        putBoolean("isLikelySleeping", BesideBackgroundPrefs.isLikelySleeping(reactContext))
        putString("sleepStartedAt", BesideBackgroundPrefs.getSleepStartedAt(reactContext))
        putBoolean("usageStatsGranted", BesideBackgroundPrefs.hasUsageStatsPermission(reactContext))
      }
      promise.resolve(result)
    } catch (e: Exception) {
      promise.reject("ENV_ERROR", e.message, e)
    }
  }

  @SuppressLint("MissingPermission")
  @ReactMethod
  fun requestCurrentLocation(priority: String, promise: Promise) {
    val fine = hasPermission(Manifest.permission.ACCESS_FINE_LOCATION)
    val coarse = hasPermission(Manifest.permission.ACCESS_COARSE_LOCATION)
    if (!fine && !coarse) {
      promise.reject("PERMISSION_REVOKED", "Location permission is not granted")
      return
    }

    val startMs = System.currentTimeMillis()
    try {
      val client = LocationServices.getFusedLocationProviderClient(reactContext)
      val gmsPriority = when (priority) {
        "high" -> Priority.PRIORITY_HIGH_ACCURACY
        "low_power" -> Priority.PRIORITY_LOW_POWER
        else -> Priority.PRIORITY_BALANCED_POWER_ACCURACY
      }

      val cts = CancellationTokenSource()
      val req = com.google.android.gms.location.CurrentLocationRequest.Builder()
        .setPriority(gmsPriority)
        .setMaxUpdateAgeMillis(5000)
        .setDurationMillis(8000)
        .build()
      client.getCurrentLocation(req, cts.token)
        .addOnSuccessListener { location: Location? ->
          if (location != null) {
            resolveLocation(location, startMs, promise)
            return@addOnSuccessListener
          }
          client.lastLocation
            .addOnSuccessListener { last: Location? ->
              val fallback = last ?: getSystemLastKnownLocation()
              if (fallback != null) {
                resolveLocation(fallback, startMs, promise)
              } else {
                promise.reject("LOCATION_UNAVAILABLE", "Fused provider and lastLocation returned null")
              }
            }
            .addOnFailureListener {
              val fallback = getSystemLastKnownLocation()
              if (fallback != null) {
                resolveLocation(fallback, startMs, promise)
              } else {
                promise.reject("LOCATION_UNAVAILABLE", "Fused provider returned null location")
              }
            }
        }
        .addOnFailureListener { err ->
          val fallback = getSystemLastKnownLocation()
          if (fallback != null) {
            resolveLocation(fallback, startMs, promise)
          } else {
            promise.reject("LOCATION_ERROR", err.message, err)
          }
        }
    } catch (_: Exception) {
      val fallback = getSystemLastKnownLocation()
      if (fallback != null) {
        resolveLocation(fallback, startMs, promise)
      } else {
        promise.reject("LOCATION_UNAVAILABLE", "Native location unavailable")
      }
    }
  }

  private fun resolveLocation(location: Location, startMs: Long, promise: Promise) {
    val elapsedMs = (System.currentTimeMillis() - startMs).toInt()
    val isMock = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      location.isMock
    } else {
      @Suppress("DEPRECATION")
      location.isFromMockProvider
    }

    val map = Arguments.createMap().apply {
      putDouble("latitude", location.latitude)
      putDouble("longitude", location.longitude)
      putDouble("accuracyMeters", location.accuracy.toDouble())
      putDouble("speedMps", if (location.hasSpeed()) location.speed.toDouble() else 0.0)
      putDouble("headingDeg", if (location.hasBearing()) location.bearing.toDouble() else 0.0)
      putString("provider", location.provider ?: "fused")
      putDouble("timestampMs", location.time.toDouble())
      putBoolean("isMock", isMock)
      putInt("acquisitionTimeMs", elapsedMs)
    }
    promise.resolve(map)
  }

  @SuppressLint("MissingPermission")
  private fun getSystemLastKnownLocation(): Location? {
    return try {
      val lm = reactContext.getSystemService(Context.LOCATION_SERVICE) as LocationManager
      val gps = lm.getLastKnownLocation(LocationManager.GPS_PROVIDER)
      val net = lm.getLastKnownLocation(LocationManager.NETWORK_PROVIDER)
      when {
        gps != null && net != null -> if (gps.time >= net.time) gps else net
        gps != null -> gps
        else -> net
      }
    } catch (_: Exception) {
      null
    }
  }

  @ReactMethod
  fun startForegroundTracking(promise: Promise) {
    if (
      !hasPermission(Manifest.permission.ACCESS_FINE_LOCATION) &&
      !hasPermission(Manifest.permission.ACCESS_COARSE_LOCATION)
    ) {
      promise.resolve(false)
      return
    }
    try {
      val intent = Intent(reactContext, BesideLocationService::class.java)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        reactContext.startForegroundService(intent)
      } else {
        reactContext.startService(intent)
      }

      val work = PeriodicWorkRequestBuilder<BesideTrackingWorker>(15, TimeUnit.MINUTES).build()
      WorkManager.getInstance(reactContext).enqueueUniquePeriodicWork(
        WORK_NAME,
        ExistingPeriodicWorkPolicy.KEEP,
        work
      )
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("FG_START_ERROR", e.message, e)
    }
  }

  @SuppressLint("MissingPermission")
  @ReactMethod
  fun registerGeofences(places: ReadableArray, promise: Promise) {
    if (!hasPermission(Manifest.permission.ACCESS_FINE_LOCATION)) {
      promise.resolve(false)
      return
    }
    try {
      val geofencingClient = LocationServices.getGeofencingClient(reactContext)
      val geofences = mutableListOf<Geofence>()
      for (i in 0 until places.size()) {
        val item = places.getMap(i) ?: continue
        val id = item.getString("id") ?: continue
        val lat = item.getDouble("latitude")
        val lon = item.getDouble("longitude")
        val radius = item.getDouble("radiusMeters").toFloat().coerceAtLeast(75f)
        geofences.add(
          Geofence.Builder()
            .setRequestId(id)
            .setCircularRegion(lat, lon, radius)
            .setExpirationDuration(Geofence.NEVER_EXPIRE)
            .setTransitionTypes(
              Geofence.GEOFENCE_TRANSITION_ENTER or
                Geofence.GEOFENCE_TRANSITION_EXIT or
                Geofence.GEOFENCE_TRANSITION_DWELL
            )
            .setLoiteringDelay(45_000)
            .build()
        )
      }
      if (geofences.isEmpty()) {
        promise.resolve(true)
        return
      }
      // Do NOT use INITIAL_TRIGGER_ENTER so registering geofences on launch never triggers immediate alerts
      val request = GeofencingRequest.Builder()
        .setInitialTrigger(0)
        .addGeofences(geofences)
        .build()
      val intent = Intent(reactContext, BesideGeofenceReceiver::class.java)
      val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
      } else {
        PendingIntent.FLAG_UPDATE_CURRENT
      }
      val pendingIntent = PendingIntent.getBroadcast(reactContext, 0, intent, flags)
      geofencingClient.addGeofences(request, pendingIntent)
        .addOnSuccessListener { promise.resolve(true) }
        .addOnFailureListener { promise.resolve(false) }
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun registerActivityReceivers(promise: Promise) {
    try {
      BesideSleepReceiver.register(reactContext.applicationContext)
      BesideActivityTransitionReceiver.register(reactContext.applicationContext)
      promise.resolve(true)
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun openAppSettings(promise: Promise) {
    try {
      val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
        data = Uri.fromParts("package", reactContext.packageName, null)
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      reactContext.startActivity(intent)
      promise.resolve(true)
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun openLocationSettings(promise: Promise) {
    try {
      val intent = Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      reactContext.startActivity(intent)
      promise.resolve(true)
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun openUsageAccessSettings(promise: Promise) {
    try {
      val intent = Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      reactApplicationContext.startActivity(intent)
      promise.resolve(true)
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun openBatteryOptimizationSettings(promise: Promise) {
    try {
      val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
      } else {
        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
          data = Uri.fromParts("package", reactContext.packageName, null)
        }
      }
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      reactContext.startActivity(intent)
      promise.resolve(true)
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun isServiceRunning(promise: Promise) {
    try {
      val am = reactContext.getSystemService(Context.ACTIVITY_SERVICE) as android.app.ActivityManager
      @Suppress("DEPRECATION")
      val running = am.getRunningServices(Int.MAX_VALUE).any {
        it.service.className == BesideLocationService::class.java.name
      }
      val heartbeatAgeMs = System.currentTimeMillis() - BesideBackgroundPrefs.getServiceHeartbeatMs(reactContext)
      val recentHeartbeat = heartbeatAgeMs in 0L..600_000L && BesideBackgroundPrefs.isTrackingEnabled(reactContext)
      promise.resolve(running || recentHeartbeat)
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun consumePendingNativeAlerts(promise: Promise) {
    try {
      val items = BesideBackgroundPrefs.consumePendingNativeAlerts(reactContext)
      val arr = Arguments.createArray()
      for (obj in items) {
        val map = Arguments.createMap().apply {
          putString("id", obj.optString("id"))
          putString("category", obj.optString("category", "status"))
          putString("title", obj.optString("title"))
          putString("description", obj.optString("description"))
          putString("timestamp", obj.optString("timestamp"))
        }
        arr.pushMap(map)
      }
      promise.resolve(arr)
    } catch (_: Exception) {
      promise.resolve(Arguments.createArray())
    }
  }

  @ReactMethod
  fun stopForegroundTracking(promise: Promise) {
    try {
      val intent = Intent(reactContext, BesideLocationService::class.java).apply {
        action = BesideLocationService.ACTION_STOP
      }
      reactContext.startService(intent)
      WorkManager.getInstance(reactContext).cancelUniqueWork(WORK_NAME)
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("FG_STOP_ERROR", e.message, e)
    }
  }

  private fun hasPermission(permission: String): Boolean {
    return ContextCompat.checkSelfPermission(reactContext, permission) ==
      PackageManager.PERMISSION_GRANTED
  }

  @ReactMethod
  fun showPersistentPartnerNotification(
    title: String,
    statusText: String,
    batteryText: String,
    netText: String,
    timeText: String,
    isCharging: Boolean,
    isOnline: Boolean,
    networkType: String?,
    promise: Promise
  ) {
    BesideBackgroundPrefs.showPersistentPartnerBanner(
      context = reactContext,
      title = title,
      statusText = statusText,
      batteryText = batteryText,
      netText = netText,
      timeText = timeText,
      isCharging = isCharging,
      isOnline = isOnline,
      networkType = networkType ?: ""
    )
    promise.resolve(true)
  }

  @ReactMethod
  fun sendPartnerEventNotification(title: String, body: String, promise: Promise) {
    BesideBackgroundPrefs.showPartnerEventNotification(reactContext, title, body)
    promise.resolve(true)
  }

  @ReactMethod
  fun copyToClipboard(text: String, promise: Promise) {
    try {
      val clipboard = reactContext.getSystemService(Context.CLIPBOARD_SERVICE) as android.content.ClipboardManager
      val clip = android.content.ClipData.newPlainText("Beside Invite Code", text)
      clipboard.setPrimaryClip(clip)
      promise.resolve(true)
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }

  /**
   * Opens Street View reliably:
   * 1. First tries native Google Maps Street View intent (google.streetview:cbll=lat,lon)
   *    which opens smooth 360° street imagery without WebView blocking.
   * 2. Falls back to an in-app Satellite + Street Panorama viewer (Esri World Imagery + Mapillary)
   *    plus an external browser button for Google Street View web URL.
   */
  @SuppressLint("SetJavaScriptEnabled")
  @ReactMethod
  fun openInAppStreetView(lat: Double, lon: Double, promise: Promise) {
    val activity = reactContext.currentActivity
    if (activity == null) {
      promise.resolve(false)
      return
    }
    activity.runOnUiThread {
      try {
        // 1. Try native Google Maps Street View intent first
        val gmmUri = Uri.parse("google.streetview:cbll=$lat,$lon")
        val mapIntent = Intent(Intent.ACTION_VIEW, gmmUri).apply {
          setPackage("com.google.android.apps.maps")
        }
        if (mapIntent.resolveActivity(activity.packageManager) != null) {
          activity.startActivity(mapIntent)
          promise.resolve(true)
          return@runOnUiThread
        }

        // 2. Fallback: in-app interactive Satellite + Mapillary viewer (works in WebView without Google blocks)
        val dialog = android.app.Dialog(activity, android.R.style.Theme_Black_NoTitleBar_Fullscreen)
        val root = android.widget.FrameLayout(activity)
        val mapillaryUrl = "https://www.mapillary.com/app/?lat=$lat&lng=$lon&z=17&focus=photo"
        val googlePanoBrowserUrl = "https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=$lat,$lon"
        val satelliteHtml = """
          <!DOCTYPE html>
          <html>
          <head>
            <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no"/>
            <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"/>
            <style>html,body,#map{margin:0;padding:0;width:100%;height:100%;background:#121016;}</style>
          </head>
          <body>
            <div id="map"></div>
            <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
            <script>
              var map = L.map('map', { zoomControl: false }).setView([$lat, $lon], 18);
              L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
                maxZoom: 19,
                attribution: 'Esri Satellite'
              }).addTo(map);
              L.circleMarker([$lat, $lon], { radius: 9, color: '#ffffff', fillColor: '#F08A9D', fillOpacity: 1, weight: 3 }).addTo(map);
            </script>
          </body>
          </html>
        """.trimIndent()

        val progressBar = android.widget.ProgressBar(activity, null, android.R.attr.progressBarStyleHorizontal).apply {
          isIndeterminate = true
        }
        val webView = android.webkit.WebView(activity).apply {
          setLayerType(android.view.View.LAYER_TYPE_HARDWARE, null)
          settings.javaScriptEnabled = true
          settings.domStorageEnabled = true
          settings.databaseEnabled = true
          settings.loadWithOverviewMode = true
          settings.useWideViewPort = true
          settings.mixedContentMode = android.webkit.WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
          webChromeClient = object : android.webkit.WebChromeClient() {
            override fun onProgressChanged(view: android.webkit.WebView?, newProgress: Int) {
              progressBar.visibility = if (newProgress < 95) android.view.View.VISIBLE else android.view.View.GONE
            }
          }
          webViewClient = object : android.webkit.WebViewClient() {
            override fun shouldOverrideUrlLoading(
              view: android.webkit.WebView?,
              request: android.webkit.WebResourceRequest?
            ): Boolean {
              val url = request?.url?.toString() ?: return false
              return !url.startsWith("http://") && !url.startsWith("https://")
            }
          }
          loadDataWithBaseURL("https://unpkg.com/", satelliteHtml, "text/html", "UTF-8", null)
        }

        val bar = android.widget.LinearLayout(activity).apply {
          orientation = android.widget.LinearLayout.HORIZONTAL
          setPadding(16, 12, 16, 12)
          setBackgroundColor(0xDD121016.toInt())
        }
        val switchBtn = android.widget.Button(activity).apply {
          var usingSatellite = true
          text = "Mapillary 360°"
          setTextColor(android.graphics.Color.WHITE)
          setBackgroundColor(0xFF282336.toInt())
          setOnClickListener {
            usingSatellite = !usingSatellite
            text = if (usingSatellite) "Mapillary 360°" else "Satellite"
            if (usingSatellite) {
              webView.loadDataWithBaseURL("https://unpkg.com/", satelliteHtml, "text/html", "UTF-8", null)
            } else {
              webView.loadUrl(mapillaryUrl)
            }
          }
        }
        val browserBtn = android.widget.Button(activity).apply {
          text = "Open Maps"
          setTextColor(android.graphics.Color.WHITE)
          setBackgroundColor(0xFF3E3754.toInt())
          setOnClickListener {
            try {
              activity.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(googlePanoBrowserUrl)))
            } catch (_: Exception) {}
          }
        }
        val spacer = android.view.View(activity).apply {
          layoutParams = android.widget.LinearLayout.LayoutParams(0, 1, 1f)
        }
        val closeBtn = android.widget.Button(activity).apply {
          text = "✕"
          setTextColor(android.graphics.Color.WHITE)
          setBackgroundColor(0xFF282336.toInt())
          setOnClickListener { dialog.dismiss() }
        }
        bar.addView(switchBtn)
        bar.addView(browserBtn)
        bar.addView(spacer)
        bar.addView(closeBtn)

        val barParams = android.widget.FrameLayout.LayoutParams(
          android.widget.FrameLayout.LayoutParams.MATCH_PARENT,
          android.widget.FrameLayout.LayoutParams.WRAP_CONTENT,
        ).apply {
          gravity = android.view.Gravity.TOP
          topMargin = 48
        }
        val progParams = android.widget.FrameLayout.LayoutParams(
          android.widget.FrameLayout.LayoutParams.MATCH_PARENT,
          10,
        ).apply {
          gravity = android.view.Gravity.TOP
          topMargin = 48
        }
        root.addView(webView)
        root.addView(bar, barParams)
        root.addView(progressBar, progParams)
        dialog.setContentView(root)
        dialog.show()
        promise.resolve(true)
      } catch (_: Exception) {
        promise.resolve(false)
      }
    }
  }

  @ReactMethod
  fun getOtaStatus(promise: Promise) {
    try {
      val map = Arguments.createMap().apply {
        putString("activeVersion", BesideOtaManager.getRunningVersion())
        putString("pendingVersion", BesideOtaManager.getPendingVersion(reactApplicationContext))
        putString("runtimeVersion", BesideOtaManager.getRuntimeVersion())
        putBoolean("hasOtaBundle", BesideOtaManager.hasActiveOtaBundle(reactApplicationContext))
        putString("lastError", BesideOtaManager.getLastError(reactApplicationContext))
      }
      promise.resolve(map)
    } catch (e: Exception) {
      promise.reject("OTA_STATUS_ERROR", e.message, e)
    }
  }

  @ReactMethod
  fun confirmOtaBoot(promise: Promise) {
    try {
      BesideOtaManager.confirmBoot(reactApplicationContext)
      promise.resolve(true)
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun downloadAndApplyOta(
    bundleUrl: String,
    version: String,
    runtimeVersion: String,
    expectedSha256: String,
    promise: Promise
  ) {
    Thread {
      val (ok, msg) = BesideOtaManager.downloadAndInstall(
        context = reactApplicationContext,
        bundleUrl = bundleUrl,
        version = version,
        runtimeVersion = runtimeVersion,
        expectedSha256 = expectedSha256
      )
      val res = Arguments.createMap().apply {
        putBoolean("ok", ok)
        putString("message", msg)
      }
      promise.resolve(res)
    }.start()
  }

  @ReactMethod
  fun rollbackOtaBundle(promise: Promise) {
    try {
      BesideOtaManager.clearActiveBundle(reactApplicationContext, "")
      promise.resolve(true)
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun restartApp(promise: Promise) {
    try {
      BesideOtaManager.reloadJsEngine(reactApplicationContext, "User applied update")
      promise.resolve(true)
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun downloadAndInstallApk(
    downloadUrl: String,
    version: String,
    expectedSha256: String,
    expectedSizeBytes: Double,
    promise: Promise
  ) {
    try {
      BesideApkUpdater.startDownloadAndInstall(
        reactContext = reactApplicationContext,
        downloadUrl = downloadUrl,
        version = version,
        expectedSha256 = expectedSha256,
        expectedSizeBytes = expectedSizeBytes.toLong().coerceAtLeast(0L)
      )
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("APK_UPDATE_ERROR", e.message, e)
    }
  }

  @ReactMethod
  fun cancelApkDownload(promise: Promise) {
    BesideApkUpdater.cancel(reactApplicationContext)
    promise.resolve(true)
  }

  @ReactMethod
  fun clearCachedApk(promise: Promise) {
    BesideApkUpdater.clearCachedUpdate(reactApplicationContext)
    promise.resolve(true)
  }

  @ReactMethod
  fun canRequestPackageInstalls(promise: Promise) {
    promise.resolve(BesideApkUpdater.canRequestPackageInstalls(reactApplicationContext))
  }

  @ReactMethod
  fun openInstallPermissionSettings(promise: Promise) {
    promise.resolve(BesideApkUpdater.openInstallPermissionSettings(reactApplicationContext))
  }

  @ReactMethod
  fun installApkAtPath(filePath: String, promise: Promise) {
    val (ok, msg) = BesideApkUpdater.launchInstaller(reactApplicationContext, filePath)
    val res = Arguments.createMap().apply {
      putBoolean("ok", ok)
      putString("message", msg)
    }
    promise.resolve(res)
  }

  @ReactMethod
  fun getApkDownloadState(promise: Promise) {
    promise.resolve(BesideApkUpdater.snapshotMap(reactApplicationContext))
  }

  @ReactMethod
  fun showUpdateNotification(version: String, notes: String, isForced: Boolean, promise: Promise) {
    try {
      val prev = BesideBackgroundPrefs.getLastNotifiedApkVersion(reactApplicationContext)
      if (prev != version) {
        BesideBackgroundPrefs.setLastNotifiedApkVersion(reactApplicationContext, version)
        BesideBackgroundPrefs.showUpdateAvailableNotification(reactApplicationContext, version, notes, isForced)
      }
      promise.resolve(true)
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun setTrackingPolicy(
    movingIntervalMs: Double,
    stationaryIntervalMs: Double,
    lowBatteryIntervalMs: Double,
    promise: Promise
  ) {
    try {
      BesideBackgroundPrefs.saveTrackingPolicy(
        reactApplicationContext,
        movingIntervalMs.toLong(),
        stationaryIntervalMs.toLong(),
        lowBatteryIntervalMs.toLong()
      )
      promise.resolve(true)
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun setWidgetMeta(
    stickyNote: String,
    togetherState: String,
    distanceText: String,
    promise: Promise
  ) {
    try {
      BesideBackgroundPrefs.saveWidgetMeta(
        reactApplicationContext,
        stickyNote,
        togetherState,
        distanceText
      )
      promise.resolve(true)
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun setWidgetBundle(payloadJson: String, promise: Promise) {
    try {
      BesideBackgroundPrefs.saveWidgetBundle(reactApplicationContext, payloadJson)
      promise.resolve(true)
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun addListener(eventName: String) {
    // Required for NativeEventEmitter / DeviceEventEmitter compatibility
  }

  @ReactMethod
  fun removeListeners(count: Int) {
    // Required for NativeEventEmitter / DeviceEventEmitter compatibility
  }

  companion object {
    const val WORK_NAME = "beside_periodic_health"
  }
}

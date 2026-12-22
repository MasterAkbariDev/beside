const fs = require('fs');
const path = require('path');

const snippets = path.join(__dirname, 'android');
const read = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');

function section(source, start, end, replacement) {
  const first = source.indexOf(start);
  const last = source.indexOf(end, first + start.length);
  if (first < 0 || last < 0) throw new Error(`Cannot find tracking section ${start}`);
  return source.slice(0, first) + replacement + source.slice(last);
}

function applyRealtimeTracking(tracking, service) {
  if (!service.includes('// Beside realtime tracking')) {
    service = service.replace(
      '  private var screenReceiverRegistered = false',
      `  // Beside realtime tracking
  private val motionExecutor = Executors.newSingleThreadScheduledExecutor()
  private lateinit var motionMonitor: BesideMotionMonitor
  private lateinit var activityReporter: BesideActivityReporter
  private var lastUploadedFixMs = 0L
  private var lastLocationAttemptMs = 0L
  private var screenReceiverRegistered = false`,
    );
    service = service.replace(
      '    registerScreenReceiver()\n  }',
      `    registerScreenReceiver()
    motionMonitor = BesideMotionMonitor(applicationContext)
    activityReporter = BesideActivityReporter(applicationContext)
    if (BesideBackgroundPrefs.isTrackingEnabled(applicationContext)) {
      motionMonitor.start()
      activityReporter.start()
      motionExecutor.scheduleWithFixedDelay({
        try {
          if (!BesideBackgroundPrefs.isTrackingEnabled(applicationContext)) return@scheduleWithFixedDelay
          val now = SystemClock.elapsedRealtime()
          val moving = motionMonitor.isMoving()
          val needsInitialOrHeartbeat = lastUploadedFixMs == 0L || (now - lastLocationAttemptMs >= 600_000L)
          if (!moving && !needsInitialOrHeartbeat) return@scheduleWithFixedDelay
          val battery = BesideBackgroundPrefs.readBatteryStatus(applicationContext)
          val profile = BesideBackgroundPrefs.getTrackingProfile(applicationContext)
          val baseInterval = if (profile == "battery_saver") 15_000L else 8_000L
          val interval = if (battery.second) baseInterval else when {
            battery.first <= 10 -> 30_000L
            battery.first <= 20 -> 15_000L
            else -> baseInterval
          }
          if (moving && now - lastLocationAttemptMs < interval) return@scheduleWithFixedDelay
          lastLocationAttemptMs = now
          val fix = getBestLastKnownLocation(applicationContext) ?: return@scheduleWithFixedDelay
          if (fix.time > lastUploadedFixMs || lastUploadedFixMs == 0L) {
            if (sendMovingLocation(applicationContext, fix)) lastUploadedFixMs = fix.time
          }
          if (fix.hasSpeed()) motionMonitor.observeSpeed(fix.speed.toDouble())
        } catch (_: Exception) {}
      }, 0, 8, TimeUnit.SECONDS)
    }
  }`,
    );
    service = service.replace(
      '    executor.shutdownNow()',
      `    if (::motionMonitor.isInitialized) motionMonitor.stop()
    if (::activityReporter.isInitialized) activityReporter.stop()
    motionExecutor.shutdownNow()
    executor.shutdownNow()`,
    );
    service = service.replace('    fun runSingleSyncCycle(context: Context) {',
      `${read(path.join(snippets, 'moving-location-sync.kt.txt'))}
    fun runSingleSyncCycle(context: Context, moving: Boolean = false) {`);
    service = section(service, '        val loc = getBestLastKnownLocation(context)',
      '        val isPhoneActive =', '        val speedMps: Double? = null\n\n');
    service = section(service, '        // 2. Upload self location + telemetry',
      '        // 2b. If currently sleeping', `        // Send occasional device status independently of location.
        val statusBody = JSONObject().apply {
          put("trackingStatus", "sharing_active")
          if (battery.first in 0..100) put("batteryPercent", battery.first)
          put("isCharging", battery.second)
          put("networkType", netType)
          put("carrierName", carrier)
          if (netType == "wifi") put("wifiSsid", wifiSsid)
          put("signalStrengthLevel", signalLevel)
          if (!moving) put("movementStatus", "unknown")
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

`);
    service = service.replaceAll('runSingleSyncCycle(applicationContext)',
      'runSingleSyncCycle(applicationContext, ::motionMonitor.isInitialized && motionMonitor.isMoving())');
    service = service.replace('        val pSleeping = partnerObj.optBoolean',
      `        evaluatePartnerBattery(context, partnerObj.optString("id"), pName, pBat, pChg, pLastSeen, isFa)
          val pSleeping = partnerObj.optBoolean`);
    service = service.replace('      60L,\n      TimeUnit.SECONDS', '      180L,\n      TimeUnit.SECONDS');
  }
  service = service.replace(
    `          val interval = if (battery.second) 8_000L else when {
            battery.first <= 10 -> 30_000L
            battery.first <= 20 -> 15_000L
            else -> 8_000L
          }`,
    `          val profile = BesideBackgroundPrefs.getTrackingProfile(applicationContext)
          val baseInterval = if (profile == "battery_saver") 15_000L else 8_000L
          val interval = if (battery.second) baseInterval else when {
            battery.first <= 10 -> 30_000L
            battery.first <= 20 -> 15_000L
            else -> baseInterval
          }`,
  );
  for (const name of ['BesideMotionMonitor', 'BesideActivityReporter']) {
    fs.writeFileSync(path.join(tracking, `${name}.kt`), read(path.join(snippets, `${name}.kt.txt`)));
  }
  const moduleFile = path.join(tracking, 'BesideTrackingModule.kt');
  let moduleSource = read(moduleFile).replace(
    '        putString("currentAppName", BesideBackgroundPrefs.readForegroundAppName(reactContext))\n', '');
  if (!moduleSource.includes('trackingProfile: String,')) {
    moduleSource = moduleSource.replace('    savedPlacesJson: String,\n    enabled: Boolean,',
      '    savedPlacesJson: String,\n    trackingProfile: String,\n    enabled: Boolean,');
    moduleSource = moduleSource.replace('      BesideBackgroundPrefs.saveConfig(',
      '      BesideBackgroundPrefs.saveTrackingProfile(reactContext, trackingProfile)\n      BesideBackgroundPrefs.saveConfig(');
  }
  if (!moduleSource.includes('// Stop background work when sharing is disabled.')) {
    const start = moduleSource.indexOf('  fun configureBackgroundSync(');
    const end = moduleSource.indexOf('  @ReactMethod', start);
    if (start < 0 || end < 0) throw new Error('Cannot locate background configuration');
    const config = moduleSource.slice(start, end).replace('      promise.resolve(true)', `      // Stop background work when sharing is disabled.
      if (!enabled) {
        BesideBackgroundPrefs.clearSessionState(reactContext)
        reactContext.stopService(Intent(reactContext, BesideLocationService::class.java))
        WorkManager.getInstance(reactContext).cancelUniqueWork(WORK_NAME)
      }
      promise.resolve(true)`);
    moduleSource = moduleSource.slice(0, start) + config + moduleSource.slice(end);
  }
  fs.writeFileSync(moduleFile, moduleSource);
  return service;
}

module.exports = { applyRealtimeTracking };

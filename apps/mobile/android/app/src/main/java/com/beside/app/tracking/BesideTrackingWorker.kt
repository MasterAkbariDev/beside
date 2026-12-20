package com.beside.app.tracking

import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters

/**
 * Periodic WorkManager watchdog (every 15 minutes) that ensures BesideLocationService
 * stays alive after OS Doze windows or background process reclamation.
 */
class BesideTrackingWorker(
  appContext: Context,
  params: WorkerParameters
) : CoroutineWorker(appContext, params) {

  override suspend fun doWork(): Result {
    if (!BesideBackgroundPrefs.isTrackingEnabled(applicationContext)) {
      return Result.success()
    }

    val lastBeat = BesideBackgroundPrefs.getServiceHeartbeatMs(applicationContext)
    val isStale = lastBeat <= 0L || (System.currentTimeMillis() - lastBeat) > 4 * 60_000L

    if (isStale) {
      try {
        val intent = Intent(applicationContext, BesideLocationService::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          applicationContext.startForegroundService(intent)
        } else {
          applicationContext.startService(intent)
        }
      } catch (_: Exception) {
        // Fallback: execute a one-shot sync directly in this worker
        BesideLocationService.runSingleSyncCycle(applicationContext)
      }
    }

    return Result.success()
  }
}

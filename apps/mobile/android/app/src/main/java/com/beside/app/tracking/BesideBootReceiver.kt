package com.beside.app.tracking

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import java.util.concurrent.TimeUnit

/**
 * Automatically restarts Beside's background foreground service and WorkManager watchdog
 * after device reboot, quick boot, or app update — without requiring the user to open the app.
 */
class BesideBootReceiver : BroadcastReceiver() {

  override fun onReceive(context: Context, intent: Intent) {
    val action = intent.action ?: return
    if (
      action != Intent.ACTION_BOOT_COMPLETED &&
      action != Intent.ACTION_LOCKED_BOOT_COMPLETED &&
      action != Intent.ACTION_MY_PACKAGE_REPLACED &&
      action != "android.intent.action.QUICKBOOT_POWERON" &&
      action != "com.htc.intent.action.QUICKBOOT_POWERON"
    ) {
      return
    }

    if (!BesideBackgroundPrefs.isTrackingEnabled(context)) return

    try {
      val serviceIntent = Intent(context, BesideLocationService::class.java)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        context.startForegroundService(serviceIntent)
      } else {
        context.startService(serviceIntent)
      }
    } catch (_: Exception) {
      // Android 12+ may restrict starting FGS from certain states; WorkManager watchdog below recovers it.
    }

    try {
      val work = PeriodicWorkRequestBuilder<BesideTrackingWorker>(15, TimeUnit.MINUTES).build()
      WorkManager.getInstance(context).enqueueUniquePeriodicWork(
        BesideTrackingModule.WORK_NAME,
        ExistingPeriodicWorkPolicy.KEEP,
        work
      )
    } catch (_: Exception) {
      // Ignore if WorkManager isn't initialized yet
    }
  }
}

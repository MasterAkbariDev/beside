package com.beside.app.tracking

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Native Android GeofencingClient monitors THIS device's own location, not the partner's.
 * Partner arrival/departure notifications are evaluated solely from partner location updates
 * (with hysteresis and persisted state) in BesideLocationService and useAppStore, so this
 * receiver intentionally does NOT emit "Partner arrived/left" notifications to prevent
 * false simultaneous arrival/departure alerts and duplicate "Partner arrived" alerts on launch.
 */
class BesideGeofenceReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    // Intentionally no-op for partner alerts; self geofence transitions can trigger an immediate sync if desired.
    if (BesideBackgroundPrefs.isTrackingEnabled(context)) {
      try {
        val syncIntent = Intent(context, BesideLocationService::class.java).apply {
          action = BesideLocationService.ACTION_SYNC_NOW
        }
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
          context.startForegroundService(syncIntent)
        } else {
          context.startService(syncIntent)
        }
      } catch (_: Exception) {
        // Ignore if background service start is restricted
      }
    }
  }
}

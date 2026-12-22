package com.beside.app.tracking

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build

/**
 * Android 14+ allows users to swipe away some ongoing foreground/status notifications.
 * Whenever either persistent Beside notification is dismissed while sharing is still enabled,
 * this receiver restores it immediately so live status remains accessible.
 */
class BesideNotificationDismissReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent?) {
    if (!BesideBackgroundPrefs.isTrackingEnabled(context)) return
    when (intent?.action) {
      ACTION_RESTORE_PARTNER_BANNER -> {
        BesideBackgroundPrefs.restoreLastPersistentPartnerBanner(context)
      }
      ACTION_RESTORE_FOREGROUND -> {
        try {
          val svc = Intent(context, BesideLocationService::class.java).apply {
            action = BesideLocationService.ACTION_SYNC_NOW
          }
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            context.startForegroundService(svc)
          } else {
            context.startService(svc)
          }
        } catch (_: Exception) {
          // Best-effort restore
        }
      }
    }
  }

  companion object {
    const val ACTION_RESTORE_PARTNER_BANNER = "com.beside.app.tracking.RESTORE_PARTNER_BANNER"
    const val ACTION_RESTORE_FOREGROUND = "com.beside.app.tracking.RESTORE_FOREGROUND"
  }
}

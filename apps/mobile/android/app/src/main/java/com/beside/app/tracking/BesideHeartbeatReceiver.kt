package com.beside.app.tracking

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.SystemClock
import java.util.concurrent.Executors

/**
 * Doze-resistant periodic heartbeat receiver (every 12 minutes via setAndAllowWhileIdle)
 * so locked/sleeping phones do not appear falsely offline for 1-2 hours when
 * in-process ScheduledExecutorService timers are suspended by Android Doze.
 */
class BesideHeartbeatReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (!BesideBackgroundPrefs.isTrackingEnabled(context)) return
    val pending = goAsync()
    val appCtx = context.applicationContext
    executor.execute {
      try {
        BesideLocationService.runSingleSyncCycle(appCtx, moving = false)
      } catch (_: Exception) {
        // Best-effort heartbeat; next alarm will retry.
      } finally {
        scheduleNext(appCtx)
        pending.finish()
      }
    }
  }

  companion object {
    const val ACTION_HEARTBEAT = "com.beside.app.tracking.ACTION_HEARTBEAT"
    private const val REQ_CODE = 4201
    private const val INTERVAL_MS = 12 * 60_000L
    private val executor = Executors.newSingleThreadExecutor()

    fun scheduleNext(context: Context) {
      if (!BesideBackgroundPrefs.isTrackingEnabled(context)) return
      try {
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val intent = Intent(context, BesideHeartbeatReceiver::class.java).apply {
          action = ACTION_HEARTBEAT
        }
        val pi = PendingIntent.getBroadcast(
          context,
          REQ_CODE,
          intent,
          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val triggerAt = SystemClock.elapsedRealtime() + INTERVAL_MS
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
          am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi)
        } else {
          am.set(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi)
        }
      } catch (_: Exception) {
        // Ignore if AlarmManager unavailable
      }
    }

    fun cancel(context: Context) {
      try {
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val intent = Intent(context, BesideHeartbeatReceiver::class.java).apply {
          action = ACTION_HEARTBEAT
        }
        val pi = PendingIntent.getBroadcast(
          context,
          REQ_CODE,
          intent,
          PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE
        )
        if (pi != null) am.cancel(pi)
      } catch (_: Exception) {}
    }
  }
}

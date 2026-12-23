package com.beside.app.tracking

import android.Manifest
import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.ContextCompat
import com.google.android.gms.location.ActivityRecognition
import com.google.android.gms.location.SleepClassifyEvent
import com.google.android.gms.location.SleepSegmentEvent
import com.google.android.gms.location.SleepSegmentRequest
import java.util.concurrent.Executors

/**
 * Integrates Google Play Services Sleep API (accelerometer + ambient light ML model)
 * so daytime AND nighttime sleep sessions are captured automatically with minimal battery drain.
 * Note: Phone-only Sleep API estimates sleep windows and confidence — clinical EEG/REM staging
 * requires a wearable/Health Connect provider.
 */
class BesideSleepReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val appCtx = context.applicationContext
    if (SleepSegmentEvent.hasEvents(intent)) {
      val events = SleepSegmentEvent.extractEvents(intent)
      val pending = goAsync()
      executor.execute {
        try {
          for (ev in events) {
            if (ev.status != SleepSegmentEvent.STATUS_SUCCESSFUL) continue
            val startMs = ev.startTimeMillis
            val endMs = ev.endTimeMillis
            val durationMin = ((endMs - startMs) / 60_000L).toInt()
            if (durationMin < 20 || startMs <= 0L || endMs <= startMs) continue
            BesideLocationService.uploadExternalSleepSegment(
              context = appCtx,
              sleepStartMs = startMs,
              wakeMs = endMs,
              durationMin = durationMin,
              confidenceNote = "Detected by Android Sleep API (motion + ambient light)"
            )
          }
        } catch (_: Exception) {
          // Best-effort upload
        } finally {
          pending.finish()
        }
      }
      return
    }
    if (SleepClassifyEvent.hasEvents(intent)) {
      val events = SleepClassifyEvent.extractEvents(intent)
      val latest = events.maxByOrNull { it.timestampMillis } ?: return
      BesideBackgroundPrefs.saveSleepClassifySample(
        context = appCtx,
        timestampMs = latest.timestampMillis,
        confidence = latest.confidence,
        motion = latest.motion,
        light = latest.light
      )
    }
  }

  companion object {
    const val ACTION_SLEEP_UPDATES = "com.beside.app.tracking.ACTION_SLEEP_UPDATES"
    private const val REQ_CODE = 4202
    private val executor = Executors.newSingleThreadExecutor()

    private fun pendingIntent(context: Context): PendingIntent {
      val intent = Intent(context, BesideSleepReceiver::class.java).apply {
        action = ACTION_SLEEP_UPDATES
      }
      val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
      } else {
        PendingIntent.FLAG_UPDATE_CURRENT
      }
      return PendingIntent.getBroadcast(context, REQ_CODE, intent, flags)
    }

    @SuppressLint("MissingPermission")
    fun register(context: Context) {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        val granted = ContextCompat.checkSelfPermission(
          context,
          Manifest.permission.ACTIVITY_RECOGNITION
        ) == PackageManager.PERMISSION_GRANTED
        if (!granted) return
      }
      try {
        if (context.packageManager.hasSystemFeature(PackageManager.FEATURE_WATCH)) return
        ActivityRecognition.getClient(context)
          .requestSleepSegmentUpdates(
            pendingIntent(context),
            SleepSegmentRequest.getDefaultSleepSegmentRequest()
          )
      } catch (_: Exception) {
        // Device without Google Play Services or Sleep API support falls back to stillness heuristic.
      }
    }

    fun unregister(context: Context) {
      try {
        ActivityRecognition.getClient(context).removeSleepSegmentUpdates(pendingIntent(context))
      } catch (_: Exception) {}
    }
  }
}

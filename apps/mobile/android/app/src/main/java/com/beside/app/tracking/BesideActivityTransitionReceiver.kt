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
import com.google.android.gms.location.ActivityTransition
import com.google.android.gms.location.ActivityTransitionRequest
import com.google.android.gms.location.ActivityTransitionResult
import com.google.android.gms.location.DetectedActivity

/**
 * Uses Google Play Services Activity Recognition Transition API (on-device sensor ML)
 * to produce accurate, battery-efficient movement statuses:
 * stationary (STILL), walking, running, cycling, driving.
 */
class BesideActivityTransitionReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (!ActivityTransitionResult.hasResult(intent)) return
    val result = ActivityTransitionResult.extractResult(intent) ?: return
    for (event in result.transitionEvents) {
      if (event.transitionType != ActivityTransition.ACTIVITY_TRANSITION_ENTER) continue
      val status = when (event.activityType) {
        DetectedActivity.STILL -> "stationary"
        DetectedActivity.WALKING -> "walking"
        DetectedActivity.RUNNING -> "running"
        DetectedActivity.ON_BICYCLE -> "cycling"
        DetectedActivity.IN_VEHICLE -> "driving"
        else -> continue
      }
      BesideBackgroundPrefs.saveDetectedActivity(context.applicationContext, status)
    }
  }

  companion object {
    const val ACTION_ACTIVITY_TRANSITION = "com.beside.app.tracking.ACTION_ACTIVITY_TRANSITION"
    private const val REQ_CODE = 4203

    private fun pendingIntent(context: Context): PendingIntent {
      val intent = Intent(context, BesideActivityTransitionReceiver::class.java).apply {
        action = ACTION_ACTIVITY_TRANSITION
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
        val types = listOf(
          DetectedActivity.STILL,
          DetectedActivity.WALKING,
          DetectedActivity.RUNNING,
          DetectedActivity.ON_BICYCLE,
          DetectedActivity.IN_VEHICLE
        )
        val transitions = mutableListOf<ActivityTransition>()
        for (t in types) {
          transitions.add(
            ActivityTransition.Builder()
              .setActivityType(t)
              .setActivityTransition(ActivityTransition.ACTIVITY_TRANSITION_ENTER)
              .build()
          )
        }
        val request = ActivityTransitionRequest(transitions)
        ActivityRecognition.getClient(context)
          .requestActivityTransitionUpdates(request, pendingIntent(context))
      } catch (_: Exception) {
        // Fallback smoothly to speed-based classification on devices without Play Services.
      }
    }

    fun unregister(context: Context) {
      try {
        ActivityRecognition.getClient(context).removeActivityTransitionUpdates(pendingIntent(context))
      } catch (_: Exception) {}
    }
  }
}

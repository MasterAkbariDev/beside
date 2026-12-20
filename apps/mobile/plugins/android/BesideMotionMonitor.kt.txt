package com.beside.app.tracking

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.hardware.TriggerEvent
import android.hardware.TriggerEventListener
import android.os.SystemClock
import kotlin.math.sqrt

/** Use the hardware motion trigger when available and sample acceleration while moving. */
class BesideMotionMonitor(context: Context) : SensorEventListener {
  private val manager = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
  private val linear = manager.getDefaultSensor(Sensor.TYPE_LINEAR_ACCELERATION)
  private val sensor = linear ?: manager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)
  private val significant = manager.getDefaultSensor(Sensor.TYPE_SIGNIFICANT_MOTION)
  private val gravity = FloatArray(3)
  private var gravityInitialized = false
  private var burstStart = 0L
  private var burstCount = 0
  private var running = false
  private var sampling = false
  private var triggerAvailable = false
  private var triggerArmed = false
  @Volatile private var movingUntil = 0L

  private val trigger = object : TriggerEventListener() {
    override fun onTrigger(event: TriggerEvent) {
      synchronized(this@BesideMotionMonitor) {
        if (!running) return
        triggerArmed = false
        movingUntil = SystemClock.elapsedRealtime() + 15_000L
        startSampling()
      }
    }
  }

  private fun startSampling() {
    if (sampling) return
    sensor?.let { sampling = manager.registerListener(this, it, SensorManager.SENSOR_DELAY_NORMAL, 5_000_000) }
  }

  @Synchronized fun start() {
    running = true
    triggerAvailable = significant != null && manager.requestTriggerSensor(trigger, significant)
    triggerArmed = triggerAvailable
    if (!triggerAvailable) startSampling()
  }

  @Synchronized fun stop() {
    running = false
    significant?.let { manager.cancelTriggerSensor(trigger, it) }
    manager.unregisterListener(this)
    sampling = false
    triggerArmed = false
    movingUntil = 0L
  }

  @Synchronized fun isMoving(): Boolean {
    val moving = SystemClock.elapsedRealtime() < movingUntil
    if (!moving && !triggerArmed && triggerAvailable && significant != null && running) {
      manager.unregisterListener(this)
      sampling = false
      gravityInitialized = false
      burstStart = 0L
      burstCount = 0
      triggerAvailable = manager.requestTriggerSensor(trigger, significant)
      triggerArmed = triggerAvailable
      if (!triggerAvailable) startSampling()
    }
    return moving
  }

  @Synchronized fun observeSpeed(speed: Double) {
    if (!speed.isFinite()) return
    if (speed >= 0.8) movingUntil = SystemClock.elapsedRealtime() + 20_000L
    else if (speed < 0.3) movingUntil = 0L
  }

  @Synchronized override fun onSensorChanged(event: SensorEvent) {
    if (linear == null && !gravityInitialized) {
      for (i in 0..2) gravity[i] = event.values[i]
      gravityInitialized = true
      return
    }
    val now = SystemClock.elapsedRealtime()
    var magnitude = 0.0
    for (i in 0..2) {
      val value = if (linear != null) event.values[i] else {
        gravity[i] = 0.9f * gravity[i] + 0.1f * event.values[i]
        event.values[i] - gravity[i]
      }
      magnitude += value * value
    }
    if (sqrt(magnitude) >= 1.0) {
      if (burstStart == 0L || now - burstStart > 3_000L) { burstStart = now; burstCount = 0 }
      burstCount++
      if (burstCount >= 3 && now - burstStart >= 500L) movingUntil = now + 20_000L
    }
  }

  override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}
}

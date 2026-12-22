package com.beside.app.tracking

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.view.View
import android.widget.RemoteViews
import com.beside.app.R

/**
 * Glanceable Midnight Twilight Rose home-screen widget displaying cached partner status,
 * battery/charging, accurate Wi-Fi/cellular/offline icon, freshness, together distance,
 * and shared sticky note. Reads exclusively from BesideBackgroundPrefs (zero network calls).
 */
class BesideStatusWidget : AppWidgetProvider() {

  override fun onUpdate(
    context: Context,
    appWidgetManager: AppWidgetManager,
    appWidgetIds: IntArray
  ) {
    for (id in appWidgetIds) {
      updateWidget(context, appWidgetManager, id)
    }
  }

  companion object {
    fun refreshAll(context: Context) {
      try {
        val manager = AppWidgetManager.getInstance(context)
        val cn = ComponentName(context, BesideStatusWidget::class.java)
        val ids = manager.getAppWidgetIds(cn)
        if (ids.isNotEmpty()) {
          for (id in ids) {
            updateWidget(context, manager, id)
          }
        }
      } catch (_: Exception) {
        // Ignore if widget host is unavailable
      }
    }

    private fun updateWidget(
      context: Context,
      manager: AppWidgetManager,
      appWidgetId: Int
    ) {
      val views = RemoteViews(context.packageName, R.layout.widget_beside_status)
      val banner = BesideBackgroundPrefs.getWidgetSnapshot(context)

      views.setTextViewText(R.id.widget_title, banner.title)
      views.setTextViewText(R.id.widget_status, banner.statusText)
      views.setTextViewText(R.id.widget_time, banner.timeText)
      views.setTextViewText(R.id.widget_bat_text, banner.batteryText)
      views.setTextViewText(R.id.widget_net_text, banner.netText)

      val batRes = if (banner.isCharging) R.drawable.ic_notif_charging else R.drawable.ic_notif_battery
      views.setImageViewResource(R.id.widget_bat_icon, batRes)

      val netRes = when {
        !banner.isOnline || banner.networkType == "offline" || banner.networkType.isBlank() ->
          R.drawable.ic_notif_offline
        banner.networkType == "wifi" -> R.drawable.ic_notif_wifi
        else -> R.drawable.ic_notif_cellular
      }
      views.setImageViewResource(R.id.widget_net_icon, netRes)

      val togetherParts = listOf(banner.togetherState, banner.distanceText)
        .filter { it.isNotBlank() && it != "Unknown" && it != "نامشخص" }
      views.setTextViewText(R.id.widget_together, togetherParts.joinToString(" • "))

      if (banner.stickyNote.isNotBlank()) {
        views.setTextViewText(R.id.widget_note, banner.stickyNote)
        views.setViewVisibility(R.id.widget_note, View.VISIBLE)
      } else {
        views.setViewVisibility(R.id.widget_note, View.GONE)
      }

      val launchIntent = context.packageManager.getLaunchIntentForPackage(context.packageName)
      if (launchIntent != null) {
        val pi = PendingIntent.getActivity(
          context,
          4099,
          launchIntent,
          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        views.setOnClickPendingIntent(R.id.widget_root, pi)
      }

      manager.updateAppWidget(appWidgetId, views)
    }
  }
}

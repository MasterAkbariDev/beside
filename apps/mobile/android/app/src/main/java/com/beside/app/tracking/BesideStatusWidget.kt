package com.beside.app.tracking

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.os.Bundle
import android.util.TypedValue
import android.view.View
import android.widget.RemoteViews
import com.beside.app.R
import java.util.Locale

/**
 * Glanceable Midnight Twilight Rose home-screen widget displaying avatar, online dot,
 * cached partner status, battery progress bar & charging state, accurate Wi-Fi/cellular/offline
 * icon, freshness pill, together distance, and optional sticky note.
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

  override fun onAppWidgetOptionsChanged(
    context: Context,
    appWidgetManager: AppWidgetManager,
    appWidgetId: Int,
    newOptions: Bundle
  ) {
    super.onAppWidgetOptionsChanged(context, appWidgetManager, appWidgetId, newOptions)
    updateWidget(context, appWidgetManager, appWidgetId)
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
      val bundle = BesideBackgroundPrefs.getWidgetBundle(context)

      val title = bundle.optString("partnerName", banner.title).ifBlank { banner.title }
      val initials = bundle.optString("partnerInitials", "")
        .ifBlank { title.take(1).uppercase(Locale.getDefault()) }
        .ifBlank { "B" }
        .take(2)
      val isOnline = bundle.optBoolean("partnerOnline", banner.isOnline)
      val batFromBundle = bundle.optInt("batteryPercent", -1)
      val batFromText = Regex("(\\d+)").find(banner.batteryText)?.groupValues?.getOrNull(1)?.toIntOrNull() ?: -1
      val batPct = if (batFromBundle in 0..100) batFromBundle else batFromText
      val isCharging = bundle.optBoolean("isCharging", banner.isCharging)

      views.setTextViewText(R.id.widget_initials, initials)
      views.setImageViewResource(
        R.id.widget_online_dot,
        if (isOnline) R.drawable.bg_widget_dot_online else R.drawable.bg_widget_dot_offline
      )
      val togetherLabel = bundle.optString("togetherState", banner.togetherState)
        .takeIf { it.isNotBlank() && it != "Unknown" && it != "نامشخص" }
      val statusSubtitle = when {
        banner.statusText.isNotBlank() &&
          !banner.statusText.equals("Unavailable", ignoreCase = true) &&
          !banner.statusText.equals("Unknown", ignoreCase = true) &&
          !banner.statusText.contains("Open Beside", ignoreCase = true) -> banner.statusText
        togetherLabel != null -> togetherLabel
        isOnline -> "Online"
        else -> "Offline"
      }
      views.setTextViewText(R.id.widget_title, title)
      views.setTextViewText(R.id.widget_status, statusSubtitle)
      views.setTextViewText(R.id.widget_time, banner.timeText)
      views.setTextViewText(
        R.id.widget_bat_text,
        if (batPct in 0..100) "$batPct%" else banner.batteryText
      )
      views.setProgressBar(R.id.widget_bat_bar, 100, batPct.coerceIn(0, 100), false)
      views.setTextViewText(R.id.widget_net_text, banner.netText)

      val batRes = if (isCharging) R.drawable.ic_notif_charging else R.drawable.ic_notif_battery
      views.setImageViewResource(R.id.widget_bat_icon, batRes)

      val netRes = when {
        !isOnline || banner.networkType == "offline" || banner.networkType.isBlank() ->
          R.drawable.ic_notif_offline
        banner.networkType == "wifi" -> R.drawable.ic_notif_wifi
        else -> R.drawable.ic_notif_cellular
      }
      views.setImageViewResource(R.id.widget_net_icon, netRes)

      val togetherParts = listOf(banner.togetherState, banner.distanceText)
        .filter { it.isNotBlank() && it != "Unknown" && it != "نامشخص" }
      views.setTextViewText(
        R.id.widget_together,
        if (togetherParts.isNotEmpty()) togetherParts.joinToString(" · ") else "Beside"
      )

      val opts = manager.getAppWidgetOptions(appWidgetId)
      val minW = opts.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 250)
      val minH = opts.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 110)
      val isCompactH = minH < 95
      val isCompactW = minW < 185

      views.setTextViewTextSize(
        R.id.widget_title,
        TypedValue.COMPLEX_UNIT_SP,
        if (isCompactW || isCompactH) 13f else if (minW >= 320 && minH >= 150) 18f else 15.5f
      )
      views.setTextViewTextSize(
        R.id.widget_status,
        TypedValue.COMPLEX_UNIT_SP,
        if (isCompactH) 11f else 12.5f
      )
      views.setViewVisibility(R.id.widget_net_text, if (isCompactW) View.GONE else View.VISIBLE)

      if (banner.stickyNote.isNotBlank() && !isCompactH) {
        views.setTextViewText(R.id.widget_note, "“${banner.stickyNote}”")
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

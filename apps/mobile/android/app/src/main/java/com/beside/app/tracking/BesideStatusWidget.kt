package com.beside.app.tracking

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.os.Build
import android.os.Bundle
import android.util.TypedValue
import android.view.View
import android.widget.RemoteViews
import com.beside.app.R
import java.util.Locale

/**
 * Borderless Midnight Twilight Rose home-screen status widget.
 * Dynamically adapts across Compact (2x1), Medium (4x2), and Large (4x3) sizes.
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
        for (id in ids) {
          updateWidget(context, manager, id)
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
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        views.setBoolean(R.id.widget_root, "setClipToOutline", true)
      }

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
      val movementLabel = bundle.optString("movementStatus", "").ifBlank {
        if (isOnline) "Still" else "Standing by"
      }
      val placeName = bundle.optString("placeName", "")

      val togetherLabel = bundle.optString("togetherState", banner.togetherState)
        .takeIf { it.isNotBlank() && it != "Unknown" && it != "نامشخص" }
      val statusSubtitle = when {
        placeName.isNotBlank() -> "$placeName · $movementLabel"
        banner.statusText.isNotBlank() &&
          !banner.statusText.equals("Unavailable", ignoreCase = true) &&
          !banner.statusText.equals("Unknown", ignoreCase = true) &&
          !banner.statusText.contains("Open Beside", ignoreCase = true) -> banner.statusText
        togetherLabel != null -> togetherLabel
        isOnline -> movementLabel
        else -> "Last check-in"
      }

      views.setTextViewText(R.id.widget_initials, initials)
      views.setImageViewResource(
        R.id.widget_online_dot,
        if (isOnline) R.drawable.bg_widget_dot_online else R.drawable.bg_widget_dot_offline
      )
      views.setTextViewText(R.id.widget_title, title)
      views.setTextViewText(R.id.widget_status, statusSubtitle)
      views.setTextViewText(R.id.widget_time, banner.timeText.ifBlank { "—" })

      val batLabel = when {
        batPct in 0..100 && isCharging -> "$batPct% · Charging"
        batPct in 0..100 -> "$batPct%"
        else -> "—"
      }
      views.setTextViewText(R.id.widget_bat_text, batLabel)
      views.setProgressBar(R.id.widget_bat_bar, 100, batPct.coerceIn(0, 100), false)
      views.setTextViewText(R.id.widget_net_text, banner.netText.ifBlank { if (isOnline) "Online" else "Offline" })

      val batRes = if (isCharging) R.drawable.ic_notif_charging else R.drawable.ic_notif_battery
      views.setImageViewResource(R.id.widget_bat_icon, batRes)

      val netRes = when {
        !isOnline || banner.networkType == "offline" || banner.networkType.isBlank() ->
          R.drawable.ic_notif_offline
        banner.networkType == "wifi" -> R.drawable.ic_notif_wifi
        else -> R.drawable.ic_notif_cellular
      }
      views.setImageViewResource(R.id.widget_net_icon, netRes)
      views.setImageViewResource(R.id.widget_compact_net, netRes)
      views.setTextViewText(
        R.id.widget_compact_bat,
        if (batPct in 0..100) "${if (isCharging) "⚡" else ""}$batPct%" else "—"
      )

      val togetherParts = listOf(banner.togetherState, banner.distanceText)
        .filter { it.isNotBlank() && it != "Unknown" && it != "نامشخص" }
      val togetherText = if (togetherParts.isNotEmpty()) togetherParts.joinToString(" · ") else "Beside"
      views.setTextViewText(R.id.widget_together, togetherText)

      // Populate large 4x3 metric tiles
      views.setTextViewText(R.id.widget_lg_bat, batLabel)
      views.setTextViewText(R.id.widget_lg_net, banner.netText.ifBlank { if (isOnline) "Online" else "Offline" })
      views.setTextViewText(R.id.widget_lg_move, if (placeName.isNotBlank()) "$movementLabel · $placeName" else movementLabel)
      views.setTextViewText(R.id.widget_lg_dist, togetherText)

      val opts = manager.getAppWidgetOptions(appWidgetId)
      val minH = opts.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 110)
      val minW = opts.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 250)

      val isCompact = minH < 96
      val isLarge = minH >= 165 && minW >= 220

      if (isCompact) {
        views.setViewVisibility(R.id.widget_compact_stats, View.VISIBLE)
        views.setViewVisibility(R.id.widget_time, View.GONE)
        views.setViewVisibility(R.id.widget_medium_section, View.GONE)
        views.setViewVisibility(R.id.widget_large_grid, View.GONE)
        views.setViewVisibility(R.id.widget_note, View.GONE)
        views.setTextViewTextSize(R.id.widget_title, TypedValue.COMPLEX_UNIT_SP, 14f)
      } else if (isLarge) {
        views.setViewVisibility(R.id.widget_compact_stats, View.GONE)
        views.setViewVisibility(R.id.widget_time, View.VISIBLE)
        views.setViewVisibility(R.id.widget_medium_section, View.GONE)
        views.setViewVisibility(R.id.widget_large_grid, View.VISIBLE)
        views.setTextViewTextSize(R.id.widget_title, TypedValue.COMPLEX_UNIT_SP, 17f)
        if (banner.stickyNote.isNotBlank()) {
          views.setTextViewText(R.id.widget_note, "●  “${banner.stickyNote}”")
          views.setViewVisibility(R.id.widget_note, View.VISIBLE)
        } else {
          views.setViewVisibility(R.id.widget_note, View.GONE)
        }
      } else {
        views.setViewVisibility(R.id.widget_compact_stats, View.GONE)
        views.setViewVisibility(R.id.widget_time, View.VISIBLE)
        views.setViewVisibility(R.id.widget_medium_section, View.VISIBLE)
        views.setViewVisibility(R.id.widget_large_grid, View.GONE)
        views.setTextViewTextSize(R.id.widget_title, TypedValue.COMPLEX_UNIT_SP, 16f)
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

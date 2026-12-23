package com.beside.app.tracking

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import android.graphics.DashPathEffect
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PorterDuff
import android.graphics.PorterDuffXfermode
import android.graphics.RectF
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.text.SpannableString
import android.text.Spanned
import android.text.style.StrikethroughSpan
import android.text.style.StyleSpan
import android.text.style.TypefaceSpan
import android.util.TypedValue
import android.view.View
import android.widget.RemoteViews
import com.beside.app.R
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.ln
import kotlin.math.roundToInt
import kotlin.math.tan

private fun deepLinkIntent(context: Context, route: String, reqCode: Int): PendingIntent? {
  return try {
    val intent = Intent(Intent.ACTION_VIEW, Uri.parse("beside://$route")).apply {
      setPackage(context.packageName)
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
    }
    PendingIntent.getActivity(
      context,
      reqCode,
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
  } catch (_: Exception) {
    val launch = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return null
    PendingIntent.getActivity(
      context,
      reqCode,
      launch,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
  }
}

private fun parseWidgetIsoMs(raw: String): Long {
  if (raw.isBlank()) return 0L
  return try {
    val norm = raw.replace(Regex("\\.\\d+"), "")
    val sdf = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US)
    sdf.timeZone = TimeZone.getTimeZone("UTC")
    sdf.parse(norm)?.time ?: 0L
  } catch (_: Exception) {
    0L
  }
}

private fun formatWidgetShortTime(iso: String): String {
  val ms = parseWidgetIsoMs(iso)
  if (ms <= 0L) return ""
  val fmt = SimpleDateFormat("HH:mm", Locale.getDefault())
  return fmt.format(Date(ms))
}

private fun formatWidgetRelAge(iso: String): String {
  val ms = parseWidgetIsoMs(iso)
  if (ms <= 0L) return ""
  val diffMin = ((System.currentTimeMillis() - ms) / 60_000L).coerceAtLeast(0L)
  return when {
    diffMin < 1L -> "now"
    diffMin < 60L -> "${diffMin}m"
    diffMin < 1440L -> "${diffMin / 60L}h"
    else -> "${diffMin / 1440L}d"
  }
}

private fun isLeapYear(year: Int): Boolean =
  (year % 4 == 0 && year % 100 != 0) || (year % 400 == 0)

private fun resolveCountdownTarget(obj: JSONObject, nowMs: Long): Triple<Long, String, Boolean>? {
  val raw = obj.optString("targetAt", "")
  val baseMs = parseWidgetIsoMs(raw)
  if (baseMs <= 0L) return null
  val repeatYearly = obj.optString("repeat", "none") == "yearly"
  var targetMs = baseMs
  if (repeatYearly) {
    val baseCal = Calendar.getInstance(TimeZone.getTimeZone("UTC")).apply { timeInMillis = baseMs }
    val month = baseCal.get(Calendar.MONTH)
    val day = baseCal.get(Calendar.DAY_OF_MONTH)
    val nowCal = Calendar.getInstance(TimeZone.getTimeZone("UTC")).apply { timeInMillis = nowMs }
    var year = nowCal.get(Calendar.YEAR)
    fun candidateFor(y: Int): Long {
      val safeDay = if (month == Calendar.FEBRUARY && day == 29 && !isLeapYear(y)) 28 else day
      return Calendar.getInstance(TimeZone.getTimeZone("UTC")).apply {
        set(y, month, safeDay, 12, 0, 0)
        set(Calendar.MILLISECOND, 0)
      }.timeInMillis
    }
    var cand = candidateFor(year)
    if (cand < nowMs - 12 * 3_600_000L) {
      year += 1
      cand = candidateFor(year)
    }
    targetMs = cand
  }
  val dateFmt = SimpleDateFormat("yyyy-MM-dd", Locale.US).apply {
    timeZone = TimeZone.getTimeZone("UTC")
  }
  return Triple(targetMs, dateFmt.format(Date(targetMs)), repeatYearly)
}

private fun enableRoundedClip(views: RemoteViews, rootId: Int) {
  if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
    views.setBoolean(rootId, "setClipToOutline", true)
  }
}

private fun getWidgetBounds(mgr: AppWidgetManager, id: Int): Pair<Int, Int> {
  val opts = mgr.getAppWidgetOptions(id)
  val w = opts.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 220)
  val h = opts.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 120)
  return Pair(w, h)
}

private fun parseSvgPathToAndroidPath(d: String, scaleX: Float, scaleY: Float): Path {
  val path = Path()
  val tokenRegex = Regex("([MLQCTZmlqctz])|(-?\\d*\\.?\\d+)")
  val tokens = tokenRegex.findAll(d).map { it.value }.toList()
  var i = 0
  var cmd = ' '
  var cx = 0f
  var cy = 0f
  fun nextFloat(): Float {
    if (i >= tokens.size) return 0f
    return tokens[i++].toFloatOrNull() ?: 0f
  }
  while (i < tokens.size) {
    val t = tokens[i]
    if (t.length == 1 && t[0].isLetter()) {
      cmd = t[0]
      i++
      if (cmd == 'Z' || cmd == 'z') {
        path.close()
        continue
      }
    }
    when (cmd) {
      'M' -> {
        cx = nextFloat() * scaleX
        cy = nextFloat() * scaleY
        path.moveTo(cx, cy)
        cmd = 'L'
      }
      'm' -> {
        cx += nextFloat() * scaleX
        cy += nextFloat() * scaleY
        path.moveTo(cx, cy)
        cmd = 'l'
      }
      'L' -> {
        cx = nextFloat() * scaleX
        cy = nextFloat() * scaleY
        path.lineTo(cx, cy)
      }
      'l' -> {
        cx += nextFloat() * scaleX
        cy += nextFloat() * scaleY
        path.lineTo(cx, cy)
      }
      'Q' -> {
        val x1 = nextFloat() * scaleX
        val y1 = nextFloat() * scaleY
        val x2 = nextFloat() * scaleX
        val y2 = nextFloat() * scaleY
        path.quadTo(x1, y1, x2, y2)
        cx = x2
        cy = y2
      }
      'q' -> {
        val x1 = cx + nextFloat() * scaleX
        val y1 = cy + nextFloat() * scaleY
        val x2 = cx + nextFloat() * scaleX
        val y2 = cy + nextFloat() * scaleY
        path.quadTo(x1, y1, x2, y2)
        cx = x2
        cy = y2
      }
      'C' -> {
        val x1 = nextFloat() * scaleX
        val y1 = nextFloat() * scaleY
        val x2 = nextFloat() * scaleX
        val y2 = nextFloat() * scaleY
        val x3 = nextFloat() * scaleX
        val y3 = nextFloat() * scaleY
        path.cubicTo(x1, y1, x2, y2, x3, y3)
        cx = x3
        cy = y3
      }
      'c' -> {
        val x1 = cx + nextFloat() * scaleX
        val y1 = cy + nextFloat() * scaleY
        val x2 = cx + nextFloat() * scaleX
        val y2 = cy + nextFloat() * scaleY
        val x3 = cx + nextFloat() * scaleX
        val y3 = cy + nextFloat() * scaleY
        path.cubicTo(x1, y1, x2, y2, x3, y3)
        cx = x3
        cy = y3
      }
      else -> i++
    }
  }
  return path
}

private fun renderNoteDrawingBitmap(drawingJson: String, widthPx: Int, heightPx: Int): Bitmap? {
  if (drawingJson.isBlank()) return null
  return try {
    val arr = JSONArray(drawingJson)
    if (arr.length() == 0) return null
    val bmp = Bitmap.createBitmap(widthPx, heightPx, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bmp)
    val scaleX = widthPx / 320f
    val scaleY = heightPx / 180f
    val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.STROKE
      strokeCap = Paint.Cap.ROUND
      strokeJoin = Paint.Join.ROUND
    }
    for (idx in 0 until arr.length().coerceAtMost(120)) {
      val s = arr.optJSONObject(idx) ?: continue
      val d = s.optString("d", "")
      if (d.isBlank()) continue
      val colorStr = s.optString("color", "#F08A9D")
      paint.color = try { Color.parseColor(colorStr) } catch (_: Exception) { Color.rgb(240, 138, 157) }
      paint.strokeWidth = (s.optDouble("width", 4.0).toFloat() * ((scaleX + scaleY) / 2f)).coerceIn(2f, 28f)
      canvas.drawPath(parseSvgPathToAndroidPath(d, scaleX, scaleY), paint)
    }
    bmp
  } catch (_: Exception) {
    null
  }
}

object BesideAllWidgets {
  fun refreshAll(context: Context) {
    BesideStatusWidget.refreshAll(context)
    BesideMapWidget.refreshAll(context)
    BesideChatWidget.refreshAll(context)
    BesideMoodWidget.refreshAll(context)
    BesideNoteWidget.refreshAll(context)
    BesideChecklistWidget.refreshAll(context)
    BesideCountdownWidget.refreshAll(context)
  }
}

// ---------------------------------------------------------------------------
// 1. Live Map Widget (4x3) — stitched 3x3 OSM tiles, exact aspect crop,
//    readable twilight dimming (no negative invert), rounded corners, glowing pin
// ---------------------------------------------------------------------------
class BesideMapWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, mgr: AppWidgetManager, ids: IntArray) {
    for (id in ids) update(context, mgr, id)
  }

  override fun onAppWidgetOptionsChanged(context: Context, mgr: AppWidgetManager, id: Int, opts: Bundle) {
    super.onAppWidgetOptionsChanged(context, mgr, id, opts)
    update(context, mgr, id)
  }

  companion object {
    @Volatile private var lastFetchMs = 0L
    @Volatile private var lastFetchKey = ""

    private fun tileFile(context: Context): File =
      File(context.applicationContext.filesDir, "widget_map_cache_v4_twilight.png")

    /**
     * Smooth, anti-aliasing-preserving Midnight Twilight Rose palette transform.
     * Keeps street names, POIs, and labels razor-sharp by smoothly inverting neutral
     * dark ink pixels into soft crisp pearl (#F2EBF6) instead of hard binary cutoffs.
     */
    private fun transformToTwilightRose(src: Bitmap): Bitmap {
      val w = src.width
      val h = src.height
      val pixels = IntArray(w * h)
      src.getPixels(pixels, 0, w, 0, 0, w, h)

      fun lerp(a: Int, b: Int, t: Float): Int =
        (a + (b - a) * t).roundToInt().coerceIn(0, 255)

      for (i in pixels.indices) {
        val c = pixels[i]
        val r = (c shr 16) and 0xFF
        val g = (c shr 8) and 0xFF
        val b = c and 0xFF
        val maxC = maxOf(r, g, b)
        val minC = minOf(r, g, b)
        val sat = maxC - minC
        val lum = (r * 0.299f + g * 0.587f + b * 0.114f) / 255f

        var outR: Int
        var outG: Int
        var outB: Int

        when {
          // Chromatic water (blue-dominant)
          b > r + 14 && b > g + 3 && sat > 14 -> {
            val t = ((b - r - 14) / 40f).coerceIn(0f, 1f)
            outR = lerp(31, 24, t)
            outG = lerp(26, 56, t)
            outB = lerp(45, 88, t)
          }
          // Chromatic parks / greenery (green-dominant)
          g > r + 7 && g > b + 5 && sat > 12 -> {
            val t = ((g - r - 7) / 36f).coerceIn(0f, 1f)
            outR = lerp(30, 27, t)
            outG = lerp(25, 62, t)
            outB = lerp(43, 53, t)
          }
          // Chromatic major roads / highways (warm orange, yellow, or pink OSM fills)
          (r > 180 && r - b > 30 && sat > 24) -> {
            val t = ((r - b - 30) / 80f).coerceIn(0f, 1f)
            outR = lerp(82, 224, t)
            outG = lerp(52, 126, t)
            outB = lerp(74, 148, t)
          }
          // Neutral land, buildings, streets, AND anti-aliased text labels
          else -> {
            when {
              // Very light minor roads (#FFFFFF) -> subtle elevated plum street line
              lum >= 0.945f -> {
                val t = ((lum - 0.945f) / 0.055f).coerceIn(0f, 1f)
                outR = lerp(30, 62, t)
                outG = lerp(25, 53, t)
                outB = lerp(42, 82, t)
              }
              // Land & buildings (mid-high light grays 0.72..0.945)
              lum >= 0.72f -> {
                val t = ((0.945f - lum) / 0.225f).coerceIn(0f, 1f)
                outR = lerp(29, 46, t)
                outG = lerp(24, 39, t)
                outB = lerp(41, 63, t)
              }
              // Dark anti-aliased street names, POIs, & crisp label strokes (smooth boost!)
              else -> {
                val ink = ((0.72f - lum) / 0.56f).coerceIn(0f, 1f)
                val crisp = Math.pow(ink.toDouble(), 0.78).toFloat()
                outR = lerp(42, 245, crisp)
                outG = lerp(36, 237, crisp)
                outB = lerp(58, 248, crisp)
              }
            }
          }
        }
        pixels[i] = (0xFF shl 24) or (outR shl 16) or (outG shl 8) or outB
      }
      val dst = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
      dst.setPixels(pixels, 0, w, 0, 0, w, h)
      return dst
    }

    private fun fetchTileBitmap(zoom: Int, x: Int, y: Int): Bitmap? {
      val maxTile = 1 shl zoom
      if (y < 0 || y >= maxTile) return null
      val wrappedX = ((x % maxTile) + maxTile) % maxTile
      return try {
        val url = URL("https://tile.openstreetmap.org/$zoom/$wrappedX/$y.png")
        val conn = (url.openConnection() as HttpURLConnection).apply {
          connectTimeout = 6000
          readTimeout = 6000
          setRequestProperty("User-Agent", "BesideApp/1.0 (Android widget)")
        }
        try {
          if (conn.responseCode !in 200..299) null
          else BitmapFactory.decodeStream(conn.inputStream)
        } finally {
          conn.disconnect()
        }
      } catch (_: Exception) {
        null
      }
    }

    fun refreshAll(context: Context) {
      try {
        val mgr = AppWidgetManager.getInstance(context)
        val ids = mgr.getAppWidgetIds(ComponentName(context, BesideMapWidget::class.java))
        for (id in ids) update(context, mgr, id)
      } catch (_: Exception) {}
    }

    fun maybeFetchMapBitmapAsync(context: Context, lat: Double, lon: Double, isApprox: Boolean) {
      if (lat.isNaN() || lon.isNaN() || lat < -85 || lat > 85 || lon < -180 || lon > 180) return
      val bundle = BesideBackgroundPrefs.getWidgetBundle(context)
      val initials = bundle.optString("partnerInitials", "")
        .ifBlank { bundle.optString("partnerName", "P").take(1).uppercase(Locale.getDefault()) }
        .take(2)
      val zoom = if (isApprox) 13 else 15
      val key = "${zoom}:${"%.3f".format(Locale.US, lat)}:${"%.3f".format(Locale.US, lon)}:$isApprox:$initials"
      val now = System.currentTimeMillis()
      if (key == lastFetchKey && now - lastFetchMs < 5 * 60_000L && tileFile(context).exists()) return
      lastFetchKey = key
      lastFetchMs = now

      Thread {
        try {
          val n = (1 shl zoom).toDouble()
          val xFloat = ((lon + 180.0) / 360.0) * n
          val latRad = lat * PI / 180.0
          val yFloat = ((1.0 - ln(tan(latRad) + 1.0 / cos(latRad)) / PI) / 2.0) * n
          val xTile = floor(xFloat).toInt()
          val yTile = floor(yFloat).toInt()

          // Stitch 3x3 OSM tiles (768x768) centered on the partner tile for exact crop
          val mosaic = Bitmap.createBitmap(768, 768, Bitmap.Config.ARGB_8888)
          val mCanvas = Canvas(mosaic)
          mCanvas.drawColor(Color.rgb(27, 23, 38))
          var loadedAny = false
          for (dy in -1..1) {
            for (dx in -1..1) {
              val bmp = fetchTileBitmap(zoom, xTile + dx, yTile + dy) ?: continue
              loadedAny = true
              mCanvas.drawBitmap(bmp, ((dx + 1) * 256).toFloat(), ((dy + 1) * 256).toFloat(), null)
              bmp.recycle()
            }
          }
          if (!loadedAny) {
            mosaic.recycle()
            return@Thread
          }

          val outW = 680
          val outH = 480
          val centerX = (256.0 + (xFloat - xTile) * 256.0).toFloat()
          val centerY = (256.0 + (yFloat - yTile) * 256.0).toFloat()
          val srcLeft = (centerX - outW / 2f).roundToInt().coerceIn(0, 768 - outW)
          val srcTop = (centerY - outH / 2f).roundToInt().coerceIn(0, 768 - outH)

          val cropped = Bitmap.createBitmap(mosaic, srcLeft, srcTop, outW, outH)
          mosaic.recycle()

          val mapLayer = transformToTwilightRose(cropped)
          cropped.recycle()
          val canvas = Canvas(mapLayer)

          // Soft ambient top-right rose wash matching app theme
          val washPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            shader = android.graphics.RadialGradient(
              outW * 0.88f, outH * 0.08f, outW * 0.55f,
              Color.argb(38, 240, 138, 157),
              Color.TRANSPARENT,
              android.graphics.Shader.TileMode.CLAMP
            )
          }
          canvas.drawRect(0f, 0f, outW.toFloat(), outH.toFloat(), washPaint)

          // Marker at exact true screen coordinate (shifted slightly upward for bottom scrim balance)
          val px = (centerX - srcLeft).coerceIn(48f, outW - 48f)
          val py = (centerY - srcTop).coerceIn(48f, outH - 48f)

          val haloRadius = if (isApprox) 86f else 42f
          val haloFill = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = if (isApprox) Color.argb(58, 141, 186, 232) else Color.argb(64, 240, 138, 157)
            style = Paint.Style.FILL
          }
          val haloStroke = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = if (isApprox) Color.rgb(141, 186, 232) else Color.rgb(240, 138, 157)
            style = Paint.Style.STROKE
            strokeWidth = 3f
            if (isApprox) pathEffect = DashPathEffect(floatArrayOf(12f, 8f), 0f)
          }
          canvas.drawCircle(px, py, haloRadius, haloFill)
          canvas.drawCircle(px, py, haloRadius, haloStroke)

          // Soft drop shadow + crisp white ring + rose pin + partner initial
          val shadowPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.argb(110, 10, 8, 16)
            style = Paint.Style.FILL
          }
          canvas.drawCircle(px, py + 4f, 22f, shadowPaint)

          val whiteRing = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.WHITE
            style = Paint.Style.FILL
          }
          val roseCore = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = if (isApprox) Color.rgb(141, 186, 232) else Color.rgb(240, 138, 157)
            style = Paint.Style.FILL
          }
          canvas.drawCircle(px, py, 21f, whiteRing)
          canvas.drawCircle(px, py, 17f, roseCore)

          val txtPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.rgb(22, 19, 31)
            textSize = 18f
            typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
            textAlign = Paint.Align.CENTER
          }
          val fm = txtPaint.fontMetrics
          val textY = py - (fm.ascent + fm.descent) / 2f
          canvas.drawText(initials, px, textY, txtPaint)

          val tmp = File(context.applicationContext.filesDir, "widget_map_cache_v4.tmp")
          FileOutputStream(tmp).use { fos ->
            mapLayer.compress(Bitmap.CompressFormat.PNG, 92, fos)
            fos.fd.sync()
          }
          mapLayer.recycle()
          if (!tmp.renameTo(tileFile(context))) {
            tmp.copyTo(tileFile(context), overwrite = true)
            tmp.delete()
          }
          refreshAll(context)
        } catch (_: Exception) {
          // Offline fallback handled cleanly by update()
        }
      }.start()
    }

    private fun update(context: Context, mgr: AppWidgetManager, id: Int) {
      val views = RemoteViews(context.packageName, R.layout.widget_beside_map)
      enableRoundedClip(views, R.id.map_widget_root)
      val snap = BesideBackgroundPrefs.getWidgetSnapshot(context)
      val bundle = BesideBackgroundPrefs.getWidgetBundle(context)
      val isApprox = bundle.optBoolean("isApprox", false)
      val pName = bundle.optString("partnerName", snap.title).ifBlank { snap.title }
      val initials = bundle.optString("partnerInitials", "")
        .ifBlank { pName.take(1).uppercase(Locale.getDefault()) }
        .ifBlank { "B" }
        .take(2)
      val isOnline = bundle.optBoolean("partnerOnline", snap.isOnline)
      val batPct = bundle.optInt("batteryPercent", -1)
      val isCharging = bundle.optBoolean("isCharging", snap.isCharging)

      val togetherLabel = bundle.optString("togetherState", snap.togetherState)
        .takeIf { it.isNotBlank() && it != "Unknown" && it != "نامشخص" }
      val statusSubtitle = when {
        snap.statusText.isNotBlank() &&
          !snap.statusText.equals("Unavailable", ignoreCase = true) &&
          !snap.statusText.equals("Unknown", ignoreCase = true) &&
          !snap.statusText.contains("Open Beside", ignoreCase = true) -> snap.statusText
        togetherLabel != null -> togetherLabel
        isOnline -> "Online"
        else -> "Offline"
      }
      views.setTextViewText(R.id.map_widget_name, pName)
      views.setTextViewText(R.id.map_widget_initials, initials)
      views.setTextViewText(R.id.map_widget_status, statusSubtitle)
      views.setTextViewText(R.id.map_widget_age, snap.timeText.ifBlank { "—" })
      views.setTextViewText(R.id.map_widget_dist, snap.distanceText)
      views.setTextViewText(R.id.map_widget_badge, if (isApprox) "◉ AREA" else if (isOnline) "● LIVE" else "● LAST SEEN")
      views.setImageViewResource(
        R.id.map_widget_online_dot,
        if (isOnline) R.drawable.bg_widget_dot_online else R.drawable.bg_widget_dot_offline
      )
      views.setTextViewText(
        R.id.map_widget_bat,
        if (batPct in 0..100) "${if (isCharging) "⚡" else ""}$batPct%" else ""
      )

      val (minW, minH) = getWidgetBounds(mgr, id)
      views.setViewVisibility(R.id.map_widget_dist, if (minW < 170) View.GONE else View.VISIBLE)
      views.setViewVisibility(R.id.map_widget_bat, if (minW < 185 || minH < 130) View.GONE else View.VISIBLE)
      views.setTextViewTextSize(R.id.map_widget_name, TypedValue.COMPLEX_UNIT_SP, if (minW < 175) 12f else 14f)

      val f = tileFile(context)
      if (f.exists()) {
        try {
          val bmp = BitmapFactory.decodeFile(f.absolutePath)
          if (bmp != null) {
            views.setImageViewBitmap(R.id.map_widget_image, bmp)
            views.setViewVisibility(R.id.map_widget_empty, View.GONE)
          } else {
            views.setViewVisibility(R.id.map_widget_empty, View.VISIBLE)
          }
        } catch (_: Exception) {
          views.setViewVisibility(R.id.map_widget_empty, View.VISIBLE)
        }
      } else {
        views.setViewVisibility(R.id.map_widget_empty, View.VISIBLE)
      }

      val pi = deepLinkIntent(context, "(tabs)", 4111)
      if (pi != null) views.setOnClickPendingIntent(R.id.map_widget_root, pi)
      mgr.updateAppWidget(id, views)
    }
  }
}

// ---------------------------------------------------------------------------
// 2. Chat Messages Widget (4x2) — Real styled chat bubbles + avatar + timestamps
// ---------------------------------------------------------------------------
class BesideChatWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, mgr: AppWidgetManager, ids: IntArray) {
    for (id in ids) update(context, mgr, id)
  }

  override fun onAppWidgetOptionsChanged(context: Context, mgr: AppWidgetManager, id: Int, opts: Bundle) {
    super.onAppWidgetOptionsChanged(context, mgr, id, opts)
    update(context, mgr, id)
  }

  companion object {
    fun refreshAll(context: Context) {
      try {
        val mgr = AppWidgetManager.getInstance(context)
        val ids = mgr.getAppWidgetIds(ComponentName(context, BesideChatWidget::class.java))
        for (id in ids) update(context, mgr, id)
      } catch (_: Exception) {}
    }

    private fun update(context: Context, mgr: AppWidgetManager, id: Int) {
      val views = RemoteViews(context.packageName, R.layout.widget_beside_chat)
      enableRoundedClip(views, R.id.chat_widget_root)
      val bundle = BesideBackgroundPrefs.getWidgetBundle(context)
      val pName = bundle.optString("partnerName", "Partner").ifBlank { "Partner" }
      val selfName = bundle.optString("selfName", "")
      val isOnline = bundle.optBoolean("partnerOnline", false)
      val initials = bundle.optString("partnerInitials", "")
        .ifBlank { pName.take(1).uppercase(Locale.getDefault()) }
        .take(2)

      views.setTextViewText(R.id.chat_widget_title, pName)
      views.setTextViewText(R.id.chat_widget_initials, initials)
      views.setTextViewText(R.id.chat_widget_sub, if (isOnline) "Online" else "Last check-in")
      views.setTextColor(R.id.chat_widget_sub, if (isOnline) 0xFF72D6B0.toInt() else 0xFF9A8FA8.toInt())
      views.setImageViewResource(
        R.id.chat_widget_dot,
        if (isOnline) R.drawable.bg_widget_dot_online else R.drawable.bg_widget_dot_offline
      )

      val rawMsgs = bundle.optJSONArray("messages") ?: JSONArray()
      val msgList = mutableListOf<JSONObject>()
      for (i in 0 until rawMsgs.length()) {
        rawMsgs.optJSONObject(i)?.let { msgList.add(it) }
      }
      // Guarantee chronological order (oldest -> newest) so the bottom slot is ALWAYS the latest message.
      msgList.sortBy { parseWidgetIsoMs(it.optString("timestamp", "")) }

      val inRows = intArrayOf(R.id.chat_s1_in, R.id.chat_s2_in, R.id.chat_s3_in, R.id.chat_s4_in)
      val inTexts = intArrayOf(R.id.chat_s1_in_text, R.id.chat_s2_in_text, R.id.chat_s3_in_text, R.id.chat_s4_in_text)
      val inTimes = intArrayOf(R.id.chat_s1_in_time, R.id.chat_s2_in_time, R.id.chat_s3_in_time, R.id.chat_s4_in_time)
      val outRows = intArrayOf(R.id.chat_s1_out, R.id.chat_s2_out, R.id.chat_s3_out, R.id.chat_s4_out)
      val outTexts = intArrayOf(R.id.chat_s1_out_text, R.id.chat_s2_out_text, R.id.chat_s3_out_text, R.id.chat_s4_out_text)
      val outTimes = intArrayOf(R.id.chat_s1_out_time, R.id.chat_s2_out_time, R.id.chat_s3_out_time, R.id.chat_s4_out_time)

      val (_, minH) = getWidgetBounds(mgr, id)
      val isLarge = minH >= 200
      views.setViewVisibility(R.id.chat_widget_today, if (isLarge && msgList.isNotEmpty()) View.VISIBLE else View.GONE)

      if (msgList.isEmpty()) {
        views.setViewVisibility(R.id.chat_widget_empty, View.VISIBLE)
        for (i in 0..3) {
          views.setViewVisibility(inRows[i], View.GONE)
          views.setViewVisibility(outRows[i], View.GONE)
        }
      } else {
        views.setViewVisibility(R.id.chat_widget_empty, View.GONE)
        val maxShown = when {
          minH < 115 -> 1
          minH < 155 -> 2
          minH < 205 -> 3
          else -> 4
        }
        val shown = msgList.takeLast(maxShown)
        for (slot in 0..3) {
          if (slot < shown.size) {
            val m = shown[slot]
            val sender = m.optString("sender", "")
            val isSelf = if (m.has("isSelf")) m.optBoolean("isSelf", false)
            else (selfName.isNotBlank() && sender == selfName)
            val text = m.optString("text", "")
            val hm = formatWidgetShortTime(m.optString("timestamp", ""))

            if (isSelf) {
              views.setViewVisibility(inRows[slot], View.GONE)
              views.setViewVisibility(outRows[slot], View.VISIBLE)
              views.setTextViewText(outTexts[slot], text)
              views.setTextViewText(outTimes[slot], hm)
            } else {
              views.setViewVisibility(outRows[slot], View.GONE)
              views.setViewVisibility(inRows[slot], View.VISIBLE)
              views.setTextViewText(inTexts[slot], text)
              views.setTextViewText(inTimes[slot], hm)
            }
          } else {
            views.setViewVisibility(inRows[slot], View.GONE)
            views.setViewVisibility(outRows[slot], View.GONE)
          }
        }
      }

      val pi = deepLinkIntent(context, "(tabs)/chat", 4112)
      if (pi != null) views.setOnClickPendingIntent(R.id.chat_widget_root, pi)
      mgr.updateAppWidget(id, views)
    }
  }
}

// ---------------------------------------------------------------------------
// 3. Quick Mood Widget (2x2) — Bold, cozy mood tile with online dot
// ---------------------------------------------------------------------------
class BesideMoodWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, mgr: AppWidgetManager, ids: IntArray) {
    for (id in ids) update(context, mgr, id)
  }

  override fun onAppWidgetOptionsChanged(context: Context, mgr: AppWidgetManager, id: Int, opts: Bundle) {
    super.onAppWidgetOptionsChanged(context, mgr, id, opts)
    update(context, mgr, id)
  }

  companion object {
    fun refreshAll(context: Context) {
      try {
        val mgr = AppWidgetManager.getInstance(context)
        val ids = mgr.getAppWidgetIds(ComponentName(context, BesideMoodWidget::class.java))
        for (id in ids) update(context, mgr, id)
      } catch (_: Exception) {}
    }

    private fun update(context: Context, mgr: AppWidgetManager, id: Int) {
      val views = RemoteViews(context.packageName, R.layout.widget_beside_mood)
      enableRoundedClip(views, R.id.mood_widget_root)
      val bundle = BesideBackgroundPrefs.getWidgetBundle(context)
      val pName = bundle.optString("partnerName", "Partner").ifBlank { "Partner" }
      val selfName = bundle.optString("selfName", "You").ifBlank { "You" }
      val isOnline = bundle.optBoolean("partnerOnline", false)
      val emoji = bundle.optString("moodEmoji", "").ifBlank { "❤️" }
      val text = bundle.optString("moodText", "").ifBlank { "Set mood" }
      val selfEmoji = bundle.optString("selfMoodEmoji", "").ifBlank { "✨" }
      val selfText = bundle.optString("selfMoodText", "").ifBlank { "Set mood" }

      val (minW, minH) = getWidgetBounds(mgr, id)
      val isWide = minW >= 220
      views.setViewVisibility(R.id.mood_self_col, if (isWide) View.VISIBLE else View.GONE)
      views.setViewVisibility(R.id.mood_divider_heart, if (isWide) View.VISIBLE else View.GONE)
      views.setTextViewText(R.id.mood_self_name, selfName)
      views.setTextViewText(R.id.mood_self_emoji, selfEmoji)
      views.setTextViewText(R.id.mood_self_text, selfText)

      val emojiSp = when {
        minW >= 200 && minH >= 170 -> 46f
        minW < 100 || minH < 95 -> 26f
        else -> 34f
      }
      views.setTextViewTextSize(R.id.mood_widget_emoji, TypedValue.COMPLEX_UNIT_SP, emojiSp)
      views.setTextViewTextSize(R.id.mood_self_emoji, TypedValue.COMPLEX_UNIT_SP, emojiSp)
      views.setTextViewText(R.id.mood_widget_emoji, emoji)
      views.setTextViewText(R.id.mood_widget_name, pName)
      views.setTextViewText(R.id.mood_widget_text, text)
      views.setViewVisibility(R.id.mood_widget_text, if (minH < 88) View.GONE else View.VISIBLE)
      views.setImageViewResource(
        R.id.mood_widget_dot,
        if (isOnline) R.drawable.bg_widget_dot_online else R.drawable.bg_widget_dot_offline
      )

      val pi = deepLinkIntent(context, "hub/mood", 4113)
      if (pi != null) views.setOnClickPendingIntent(R.id.mood_widget_root, pi)
      mgr.updateAppWidget(id, views)
    }
  }
}

// ---------------------------------------------------------------------------
// 4. Fancy Sticky Note Widget (4x2) — Selectable fonts & 6 color themes
// ---------------------------------------------------------------------------
class BesideNoteWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, mgr: AppWidgetManager, ids: IntArray) {
    for (id in ids) update(context, mgr, id)
  }

  override fun onAppWidgetOptionsChanged(context: Context, mgr: AppWidgetManager, id: Int, opts: Bundle) {
    super.onAppWidgetOptionsChanged(context, mgr, id, opts)
    update(context, mgr, id)
  }

  companion object {
    fun refreshAll(context: Context) {
      try {
        val mgr = AppWidgetManager.getInstance(context)
        val ids = mgr.getAppWidgetIds(ComponentName(context, BesideNoteWidget::class.java))
        for (id in ids) update(context, mgr, id)
      } catch (_: Exception) {}
    }

    private fun update(context: Context, mgr: AppWidgetManager, id: Int) {
      val views = RemoteViews(context.packageName, R.layout.widget_beside_note)
      enableRoundedClip(views, R.id.note_widget_root)
      val bundle = BesideBackgroundPrefs.getWidgetBundle(context)
      val snap = BesideBackgroundPrefs.getWidgetSnapshot(context)
      val (minW, minH) = getWidgetBounds(mgr, id)
      val rawText = bundle.optString("noteText", snap.stickyNote)
      val drawingJson = bundle.optString("noteDrawingJson", "")
      val hasDrawing = drawingJson.isNotBlank() && drawingJson != "[]"
      val text = if (rawText.isBlank() && hasDrawing) "" else rawText.ifBlank { "Write or draw in Hub…" }
      val font = bundle.optString("noteFont", "love")
      val color = bundle.optString("noteColor", "rose")
      val age = formatWidgetRelAge(bundle.optString("noteUpdatedAt", ""))

      // Unmistakable author identity: YOU WROTE (sky badge) vs ♥ FROM <PARTNER> (rose/gold badge)
      val isSelfAuthor = bundle.optBoolean("noteAuthorIsSelf", false)
      val authorName = bundle.optString("noteAuthorName", if (isSelfAuthor) "You" else bundle.optString("partnerName", "Partner"))
      val authorInitials = bundle.optString("noteAuthorInitials", authorName.take(1).uppercase(Locale.getDefault())).ifBlank { "♥" }.take(2)
      val effectiveColor = if (isSelfAuthor && color == "rose") "ocean" else color

      val (bgRes, textColor, accentColor) = when (effectiveColor) {
        "gold" -> Triple(R.drawable.bg_note_gold, 0xFFFFF4DC.toInt(), 0xFFF0C987.toInt())
        "mint" -> Triple(R.drawable.bg_note_mint, 0xFFE6FBF2.toInt(), 0xFF72D6B0.toInt())
        "ocean" -> Triple(R.drawable.bg_note_ocean, 0xFFEAF3FC.toInt(), 0xFF8DBAE8.toInt())
        "berry" -> Triple(R.drawable.bg_note_berry, 0xFFF6EBFC.toInt(), 0xFFC98BE8.toInt())
        "cream" -> Triple(R.drawable.bg_note_cream, 0xFF2F241A.toInt(), 0xFFB87846.toInt())
        else -> Triple(R.drawable.bg_note_rose, 0xFFFFF0F4.toInt(), 0xFFF08A9D.toInt())
      }

      views.setInt(R.id.note_widget_root, "setBackgroundResource", bgRes)
      views.setTextColor(R.id.note_widget_text, textColor)
      views.setTextColor(R.id.note_widget_label, accentColor)
      views.setTextColor(R.id.note_widget_time, accentColor)
      views.setTextViewText(R.id.note_widget_time, if (age.isNotBlank()) age else "")
      views.setTextViewText(R.id.note_widget_avatar, authorInitials)
      views.setInt(
        R.id.note_widget_avatar,
        "setBackgroundResource",
        if (isSelfAuthor) R.drawable.bg_widget_avatar_sky else R.drawable.bg_widget_avatar_rose
      )
      views.setInt(
        R.id.note_widget_label,
        "setBackgroundResource",
        when {
          isSelfAuthor -> R.drawable.bg_widget_author_sky
          effectiveColor == "gold" -> R.drawable.bg_widget_author_gold
          else -> R.drawable.bg_widget_author_rose
        }
      )
      val senderPillText = if (isSelfAuthor) {
        if (minW < 150) "YOU" else "YOU WROTE"
      } else {
        val shortName = authorName.uppercase(Locale.getDefault()).take(12)
        if (minW < 150) shortName else "♥ FROM $shortName"
      }
      views.setTextViewText(R.id.note_widget_label, senderPillText)

      val drawingBmp = if (hasDrawing) renderNoteDrawingBitmap(drawingJson, 640, 360) else null
      if (drawingBmp != null) {
        views.setImageViewBitmap(R.id.note_widget_drawing, drawingBmp)
        views.setViewVisibility(R.id.note_widget_drawing, View.VISIBLE)
      } else {
        views.setViewVisibility(R.id.note_widget_drawing, View.GONE)
      }

      if (text.isBlank()) {
        views.setViewVisibility(R.id.note_widget_text, View.GONE)
      } else {
        views.setViewVisibility(R.id.note_widget_text, View.VISIBLE)
        val noteSp = when {
          hasDrawing -> if (minH < 130) 13f else 15f
          minW >= 280 && minH >= 160 -> 23f
          minW < 150 || minH < 100 -> 14f
          else -> 19f
        }
        views.setTextViewTextSize(R.id.note_widget_text, TypedValue.COMPLEX_UNIT_SP, noteSp)
        val spanned = SpannableString(text)
        when (font) {
          "love" -> {
            spanned.setSpan(TypefaceSpan("serif"), 0, text.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
            spanned.setSpan(StyleSpan(Typeface.ITALIC), 0, text.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
          }
          "serif" -> spanned.setSpan(TypefaceSpan("serif"), 0, text.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
          "mono" -> spanned.setSpan(TypefaceSpan("monospace"), 0, text.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
        }
        views.setTextViewText(R.id.note_widget_text, spanned)
      }

      val pi = deepLinkIntent(context, "hub/note", 4114)
      if (pi != null) views.setOnClickPendingIntent(R.id.note_widget_root, pi)
      mgr.updateAppWidget(id, views)
    }
  }
}

// ---------------------------------------------------------------------------
// 5. Shared Checklist Widget (3x2) — Progress bar + rounded checkbox rows
// ---------------------------------------------------------------------------
class BesideChecklistWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, mgr: AppWidgetManager, ids: IntArray) {
    for (id in ids) update(context, mgr, id)
  }

  override fun onAppWidgetOptionsChanged(context: Context, mgr: AppWidgetManager, id: Int, opts: Bundle) {
    super.onAppWidgetOptionsChanged(context, mgr, id, opts)
    update(context, mgr, id)
  }

  companion object {
    fun refreshAll(context: Context) {
      try {
        val mgr = AppWidgetManager.getInstance(context)
        val ids = mgr.getAppWidgetIds(ComponentName(context, BesideChecklistWidget::class.java))
        for (id in ids) update(context, mgr, id)
      } catch (_: Exception) {}
    }

    private fun update(context: Context, mgr: AppWidgetManager, id: Int) {
      val views = RemoteViews(context.packageName, R.layout.widget_beside_checklist)
      enableRoundedClip(views, R.id.chk_widget_root)
      val bundle = BesideBackgroundPrefs.getWidgetBundle(context)
      val items = bundle.optJSONArray("checklist") ?: JSONArray()

      val total = items.length()
      var doneCount = 0
      val parsed = mutableListOf<Pair<Boolean, String>>()
      for (i in 0 until total) {
        val it = items.optJSONObject(i) ?: continue
        val done = it.optBoolean("completed", false)
        if (done) doneCount++
        parsed.add(Pair(done, it.optString("text", "")))
      }
      // Show incomplete items first so the widget stays actionable
      val sorted = parsed.sortedBy { if (it.first) 1 else 0 }
      val pct = if (total > 0) ((doneCount * 100f) / total).roundToInt() else 0

      views.setTextViewText(R.id.chk_widget_count, "$doneCount/$total")
      views.setProgressBar(R.id.chk_widget_progress, 100, pct, false)

      val rows = intArrayOf(R.id.chk_row_1, R.id.chk_row_2, R.id.chk_row_3, R.id.chk_row_4)
      val boxes = intArrayOf(R.id.chk_box_1, R.id.chk_box_2, R.id.chk_box_3, R.id.chk_box_4)
      val texts = intArrayOf(R.id.chk_text_1, R.id.chk_text_2, R.id.chk_text_3, R.id.chk_text_4)

      if (sorted.isEmpty()) {
        views.setViewVisibility(R.id.chk_widget_empty, View.VISIBLE)
        for (r in rows) views.setViewVisibility(r, View.GONE)
      } else {
        views.setViewVisibility(R.id.chk_widget_empty, View.GONE)
        val (_, minH) = getWidgetBounds(mgr, id)
        val maxRows = when {
          minH < 110 -> 2
          minH < 150 -> 3
          else -> 4
        }
        for (s in 0..3) {
          if (s < maxRows && s < sorted.size) {
            val (done, label) = sorted[s]
            views.setViewVisibility(rows[s], View.VISIBLE)
            views.setInt(
              boxes[s],
              "setBackgroundResource",
              if (done) R.drawable.bg_widget_check_done else R.drawable.bg_widget_check_open
            )
            views.setTextViewText(boxes[s], if (done) "✓" else "")
            if (done) {
              val sp = SpannableString(label).apply {
                setSpan(StrikethroughSpan(), 0, label.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
              }
              views.setTextViewText(texts[s], sp)
              views.setTextColor(texts[s], 0xFF8A7E96.toInt())
            } else {
              views.setTextViewText(texts[s], label)
              views.setTextColor(texts[s], 0xFFF6F2F4.toInt())
            }
          } else {
            views.setViewVisibility(rows[s], View.GONE)
          }
        }
      }

      val pi = deepLinkIntent(context, "hub/checklist", 4115)
      if (pi != null) views.setOnClickPendingIntent(R.id.chk_widget_root, pi)
      mgr.updateAppWidget(id, views)
    }
  }
}

// ---------------------------------------------------------------------------
// 6. Shared Countdowns / Calendar Widget (3x2) — Tear-off tile + yearly repeat
// ---------------------------------------------------------------------------
class BesideCountdownWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, mgr: AppWidgetManager, ids: IntArray) {
    for (id in ids) update(context, mgr, id)
  }

  override fun onAppWidgetOptionsChanged(context: Context, mgr: AppWidgetManager, id: Int, opts: Bundle) {
    super.onAppWidgetOptionsChanged(context, mgr, id, opts)
    update(context, mgr, id)
  }

  companion object {
    fun refreshAll(context: Context) {
      try {
        val mgr = AppWidgetManager.getInstance(context)
        val ids = mgr.getAppWidgetIds(ComponentName(context, BesideCountdownWidget::class.java))
        for (id in ids) update(context, mgr, id)
      } catch (_: Exception) {}
    }

    private fun update(context: Context, mgr: AppWidgetManager, id: Int) {
      val views = RemoteViews(context.packageName, R.layout.widget_beside_countdown)
      enableRoundedClip(views, R.id.cd_widget_root)
      val bundle = BesideBackgroundPrefs.getWidgetBundle(context)
      val arr = bundle.optJSONArray("countdowns") ?: JSONArray()
      val nowMs = System.currentTimeMillis()
      val monthFmt = SimpleDateFormat("MMM", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }

      data class ResolvedCd(val targetMs: Long, val dateStr: String, val yearly: Boolean, val obj: JSONObject)

      val list = mutableListOf<ResolvedCd>()
      for (i in 0 until arr.length()) {
        val obj = arr.optJSONObject(i) ?: continue
        val res = resolveCountdownTarget(obj, nowMs) ?: continue
        list.add(ResolvedCd(res.first, res.second, res.third, obj))
      }
      list.sortBy { it.targetMs }
      val primary = list.firstOrNull { it.targetMs >= nowMs - 86_400_000L } ?: list.firstOrNull()

      if (primary == null) {
        views.setTextViewText(R.id.cd_widget_month, "EVENT")
        views.setTextViewText(R.id.cd_widget_days, "—")
        views.setTextViewText(R.id.cd_widget_days_lbl, "DAYS")
        views.setTextViewText(R.id.cd_widget_title, "✨ Add a countdown")
        views.setTextViewText(R.id.cd_widget_date, "Tap to plan in Hub")
        views.setViewVisibility(R.id.cd_widget_yearly, View.GONE)
        views.setViewVisibility(R.id.cd_widget_next, View.GONE)
      } else {
        val diffDays = ((primary.targetMs - nowMs) / 86_400_000L).toInt()
        views.setTextViewText(R.id.cd_widget_month, monthFmt.format(Date(primary.targetMs)).uppercase(Locale.US))
        views.setTextViewText(R.id.cd_widget_days, "${abs(diffDays)}")
        views.setTextViewText(R.id.cd_widget_days_lbl, if (diffDays < 0) "AGO" else "DAYS")
        views.setTextViewText(
          R.id.cd_widget_title,
          "${primary.obj.optString("emoji", "✨")} ${primary.obj.optString("title", "")}"
        )
        views.setTextViewText(R.id.cd_widget_date, primary.dateStr)
        views.setViewVisibility(R.id.cd_widget_yearly, if (primary.yearly) View.VISIBLE else View.GONE)

        val (minW, minH) = getWidgetBounds(mgr, id)
        views.setTextViewTextSize(
          R.id.cd_widget_days,
          TypedValue.COMPLEX_UNIT_SP,
          if (minW < 150 || minH < 95) 22f else if (minW >= 280 && minH >= 140) 34f else 28f
        )
        val second = list.firstOrNull { it.obj.optString("id") != primary.obj.optString("id") }
        if (second != null && minH >= 112) {
          val sd = ((second.targetMs - nowMs) / 86_400_000L).toInt()
          views.setTextViewText(
            R.id.cd_widget_next,
            "Next: ${second.obj.optString("emoji", "✨")} ${second.obj.optString("title", "")} · ${abs(sd)}d"
          )
          views.setViewVisibility(R.id.cd_widget_next, View.VISIBLE)
        } else {
          views.setViewVisibility(R.id.cd_widget_next, View.GONE)
        }
      }

      val pi = deepLinkIntent(context, "hub/countdowns", 4116)
      if (pi != null) views.setOnClickPendingIntent(R.id.cd_widget_root, pi)
      mgr.updateAppWidget(id, views)
    }
  }
}

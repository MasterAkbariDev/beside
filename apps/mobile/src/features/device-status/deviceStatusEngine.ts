import {
  PairAlert,
  PartnerProfile,
  TrackingAvailabilityStatus,
} from '../../types/domain';
import { formatDurationMinutes, formatTrackingStatus } from '../../utils/format';
import { PARTNER_ONLINE_WINDOW_MS } from './timing';

export interface PartnerContextEstimate {
  label: string;
  detail: string;
  kind: 'sleeping' | 'working' | 'moving' | 'at_place' | 'idle';
}

/**
 * Estimates partner's current activity context from real connectivity, foreground app name,
 * OS phone screen activity (`isPhoneActive` / `lastPhoneActivityAt`), sleep detection, saved places, and movement.
 */
export function estimatePartnerContext(
  partner: PartnerProfile,
  hourOfDay = new Date().getHours(),
  phoneIdleMinutes?: number,
  lang: 'en' | 'fa' = 'en',
): PartnerContextEstimate {
  const isFa = lang === 'fa';

  if (!partner.lastUpdatedAt && !partner.lastPhoneActivityAt) {
    return {
      label: isFa ? 'در انتظار همگام‌سازی' : 'Waiting for sync',
      detail: isFa ? 'هنوز داده‌ای دریافت نشده است' : 'No recent activity received yet',
      kind: 'idle',
    };
  }

  // Offline / Disconnected check FIRST: never claim "Screen active right now" or "At rest" when offline!
  const lastSeenMs = partner.lastUpdatedAt ? Date.parse(partner.lastUpdatedAt) : NaN;
  const offlineAgeMin = !Number.isNaN(lastSeenMs)
    ? Math.max(1, Math.round((Date.now() - lastSeenMs) / 60000))
    : 0;
  const isDisconnected =
    !partner.isOnline ||
    (partner.networkType === 'offline' && !partner.currentAppName?.trim()) ||
    (!Number.isNaN(lastSeenMs) && Date.now() - lastSeenMs >= PARTNER_ONLINE_WINDOW_MS);

  if (isDisconnected) {
    const placePart = partner.currentPlaceName
      ? isFa
        ? ` • آخرین مکان: ${partner.currentPlaceName}`
        : ` • Last at ${partner.currentPlaceName}`
      : '';
    return {
      label: isFa ? 'آفلاین • بدون اینترنت' : 'Offline • Disconnected',
      detail: offlineAgeMin > 0
        ? isFa
          ? `آخرین اتصال ${formatDurationMinutes(offlineAgeMin, 'fa')} پیش${placePart}`
          : `Last seen ${formatDurationMinutes(offlineAgeMin, 'en')} ago${placePart}`
        : isFa
          ? `دستگاه آفلاین است${placePart}`
          : `Device is currently offline${placePart}`,
      kind: 'idle',
    };
  }

  // Prefer actual OS-reported phone interaction timestamp over location sync timestamp
  const phoneActivitySource = partner.lastPhoneActivityAt || partner.lastUpdatedAt;
  const computedIdleMin =
    phoneIdleMinutes ??
    (partner.isPhoneActive
      ? 0
      : phoneActivitySource
        ? Math.max(0, Math.round((Date.now() - Date.parse(phoneActivitySource)) / 60000))
        : 0);

  const activeApp = partner.currentAppName?.trim() || '';

  if (
    partner.movementStatus === 'driving' ||
    partner.movementStatus === 'cycling' ||
    partner.movementStatus === 'running' ||
    partner.movementStatus === 'walking'
  ) {
    return {
      label:
        partner.movementStatus === 'driving'
          ? isFa ? 'در حال حرکت • رانندگی' : 'On the move • Driving'
          : partner.movementStatus === 'running'
            ? isFa ? 'در حال دویدن' : 'Out for a run'
            : partner.movementStatus === 'cycling'
              ? isFa ? 'دوچرخه‌سواری' : 'Cycling'
              : isFa ? 'در حال پیاده‌روی' : 'Walking',
      detail: partner.etaDestinationName
        ? isFa
          ? `به سمت ${partner.etaDestinationName} (~${partner.etaMinutes ?? '?'} دقیقه)`
          : `Heading toward ${partner.etaDestinationName} (~${partner.etaMinutes ?? '?'}m)`
        : activeApp
          ? isFa ? `در حال استفاده از ${activeApp}` : `Using ${activeApp}`
          : isFa ? 'حرکت فعال تشخیص داده شد' : 'Active movement detected',
      kind: 'moving',
    };
  }

  // Real sleep detection: either explicitly detected by partner's device service OR phone screen off >= 45m at night
  const isNightWindow = hourOfDay >= 22 || hourOfDay < 8;
  const isLikelySleeping = !activeApp && (
    Boolean(partner.isLikelySleeping) ||
    (!partner.isPhoneActive && isNightWindow && computedIdleMin >= 45)
  );

  if (isLikelySleeping) {
    const sleepDurationMin = partner.sleepStartedAt
      ? Math.max(computedIdleMin, Math.round((Date.now() - Date.parse(partner.sleepStartedAt)) / 60000))
      : computedIdleMin;
    const durText = formatDurationMinutes(Math.max(1, sleepDurationMin), lang);
    const placeSuffix = partner.currentPlaceName
      ? isFa
        ? ` • در ${partner.currentPlaceName}`
        : ` • At ${partner.currentPlaceName}`
      : '';
    return {
      label: isFa ? `احتمالاً در خواب${placeSuffix}` : `Likely Sleeping${placeSuffix}`,
      detail: isFa
        ? `صفحه گوشی خاموش و بدون حرکت برای ${durText}`
        : `Phone screen off & stationary for ${durText}`,
      kind: 'sleeping',
    };
  }

  // Always show saved place instead of generic "At rest" when inside a saved place
  if (partner.currentPlaceName) {
    const lower = partner.currentPlaceName.toLowerCase();
    const activityDetail = activeApp
      ? isFa
        ? `در حال استفاده از ${activeApp}`
        : `Using ${activeApp}`
      : partner.isPhoneActive
        ? isFa
          ? 'هم‌اکنون در حال استفاده از گوشی'
          : 'Using phone now'
        : computedIdleMin <= 1
          ? isFa
            ? 'هم‌اکنون فعال روی گوشی'
            : 'Phone active just now'
          : isFa
            ? `آخرین استفاده از گوشی ${formatDurationMinutes(computedIdleMin, 'fa')} پیش`
            : `Last phone activity ${formatDurationMinutes(computedIdleMin, 'en')} ago`;

    if (
      (lower.includes('work') || lower.includes('studio') || lower.includes('office')) &&
      hourOfDay >= 8 &&
      hourOfDay < 19
    ) {
      return {
        label: isFa ? `در ${partner.currentPlaceName}` : `Working at ${partner.currentPlaceName}`,
        detail: activityDetail,
        kind: 'working',
      };
    }
    return {
      label: isFa ? `در ${partner.currentPlaceName}` : `At ${partner.currentPlaceName}`,
      detail: activityDetail,
      kind: 'at_place',
    };
  }

  return {
    label: activeApp
      ? isFa
        ? `در حال استفاده از ${activeApp}`
        : `Using ${activeApp}`
      : partner.isPhoneActive
        ? isFa
          ? 'در حال استفاده از گوشی'
          : 'Using Phone Now'
        : computedIdleMin >= 30
          ? isFa
            ? 'گوشی بدون استفاده'
            : 'Phone Idle'
          : isFa
            ? 'فعال روی گوشی'
            : 'Active on Phone',
    detail: activeApp
      ? isFa
        ? `اپلیکیشن فعال: ${activeApp}`
        : `Currently in ${activeApp}`
      : partner.isPhoneActive
        ? isFa
          ? 'صفحه گوشی روشن است'
          : 'Screen active right now'
        : computedIdleMin <= 1
          ? isFa
            ? 'هم‌اکنون فعال'
            : 'Active just now'
          : isFa
            ? `آخرین استفاده از گوشی ${formatDurationMinutes(computedIdleMin, 'fa')} پیش`
            : `Last phone activity ${formatDurationMinutes(computedIdleMin, 'en')} ago`,
    kind: 'idle',
  };
}

export interface DeviceStatusSnapshot {
  batteryPercent: number;
  isCharging: boolean;
  trackingStatus: TrackingAvailabilityStatus;
}

/**
 * Generates honest partner alerts when meaningful battery or tracking-status
 * transitions occur.
 */
export function evaluateDeviceStatusTransitions(
  prev: DeviceStatusSnapshot,
  next: DeviceStatusSnapshot,
  partnerName: string,
): PairAlert[] {
  const alerts: PairAlert[] = [];
  const now = new Date().toISOString();

  if (prev.batteryPercent > 20 && next.batteryPercent <= 20 && !next.isCharging) {
    alerts.push({
      id: `bat-low-${Date.now()}`,
      category: 'battery',
      title: `${partnerName}’s battery is low (${next.batteryPercent}%)`,
      description: 'Adaptive batching engaged to preserve location sharing.',
      timestamp: now,
      isRead: false,
      severity: 'warning',
    });
  }

  if (!prev.isCharging && next.isCharging) {
    alerts.push({
      id: `bat-chg-${Date.now()}`,
      category: 'battery',
      title: `${partnerName}’s device is charging (${next.batteryPercent}%)`,
      description: 'Normal tracking cadence restored.',
      timestamp: now,
      isRead: true,
      severity: 'info',
    });
  }

  if (prev.trackingStatus !== next.trackingStatus) {
    const meta = formatTrackingStatus(next.trackingStatus);
    alerts.push({
      id: `trk-${Date.now()}`,
      category: 'status',
      title:
        next.trackingStatus === 'tracking_resumed' ||
        next.trackingStatus === 'sharing_active'
          ? `${partnerName}: Tracking resumed`
          : `${partnerName}: ${meta.label}`,
      description: meta.isHealthy
        ? 'Location updates are flowing normally.'
        : 'Reported honestly from device OS status.',
      timestamp: now,
      isRead: false,
      severity: meta.isHealthy ? 'info' : 'warning',
    });
  }

  return alerts;
}

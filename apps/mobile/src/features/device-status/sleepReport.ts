import { formatDurationMinutes } from '../../utils/format';
import { PartnerProfile, SleepReportSummary } from '../../types/domain';

export function speedMpsToKmh(speedMps: number | null | undefined): number {
  if (speedMps === null || speedMps === undefined || speedMps < 0) return 0;
  return Math.round(speedMps * 3.6);
}

export function classifyMovementFromSpeed(
  speedMps: number | null | undefined,
  accuracyMeters?: number | null,
): PartnerProfile['movementStatus'] {
  if (
    speedMps === null ||
    speedMps === undefined ||
    !Number.isFinite(speedMps) ||
    speedMps < 0
  ) {
    return 'unknown';
  }
  // Poor GPS fixes (> 80m) cannot reliably prove walking/driving from Doppler speed alone.
  if (
    accuracyMeters !== null &&
    accuracyMeters !== undefined &&
    Number.isFinite(accuracyMeters) &&
    accuracyMeters > 80 &&
    speedMps >= 0.6 &&
    speedMps < 4.5
  ) {
    return 'unknown';
  }
  if (speedMps < 0.6) return 'stationary';
  if (speedMps < 2.2) return 'walking';
  if (speedMps < 4.5) return 'running';
  if (speedMps < 8.5) return 'cycling';
  return 'driving';
}

export function formatMovementWithSpeed(
  status: PartnerProfile['movementStatus'] | 'sleeping' | 'stale',
  speedMps: number | null | undefined,
): string {
  const kmh = speedMpsToKmh(speedMps);
  switch (status) {
    case 'stationary':
      return 'Still';
    case 'walking':
      return kmh > 0 ? `Walking • ${kmh} km/h` : 'Walking';
    case 'running':
      return kmh > 0 ? `Running • ${kmh} km/h` : 'Running';
    case 'cycling':
      return kmh > 0 ? `Cycling • ${kmh} km/h` : 'Cycling';
    case 'driving':
      return kmh > 0 ? `Driving • ${kmh} km/h` : 'Driving';
    case 'sleeping':
      return 'Resting (est.)';
    case 'stale':
      return 'Outdated';
    default:
      return 'Standing by';
  }
}

export function formatSleepEstimateLabel(minutes: number, lang: 'en' | 'fa' = 'en'): string {
  return formatDurationMinutes(minutes, lang);
}

/**
 * Estimates a Smart Sleep Report from overnight stationary & low-motion windows.
 * Clearly labeled as an estimate rather than medical sleep tracking.
 */
export function buildSmartSleepReport(
  overnightStationaryMinutes: number,
  sleepStart = '23:40',
  wakeTime = '07:10',
): SleepReportSummary {
  return {
    dateLabel: 'Last Night',
    sleepStart,
    wakeTime,
    durationMinutes: overnightStationaryMinutes,
    confidenceNote: 'Estimated from stationary & device-idle window',
  };
}

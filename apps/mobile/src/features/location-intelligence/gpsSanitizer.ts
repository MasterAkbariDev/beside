import { ServerLocationItem } from '../../services/apiClient';
import { haversineDistanceMeters, isValidCoordinates } from './quality';

/**
 * Known real-world GNSS spoofing zone signature observed in Iran server audit:
 * Tehran spoofers broadcast fake tracks circling Mehrabad Airport (~35.689, 51.313)
 * with constant synthetic Doppler speed ~10.0 m/s (36 km/h) and fake high accuracy (4–30m).
 *
 * We never hard-block legitimate visits to the airport; instead, a point is flagged as
 * spoofed ONLY when behavioral evidence matches:
 *   1. An implausible teleport jump (>= 1.5 km with implied speed > 30 m/s OR jumping back to the prior anchor), OR
 *   2. A sustained synthetic constant-speed burst (~9.0–11.5 m/s with low variance) starting after a jump.
 */
const MAX_HISTORY_ACCURACY_M = 120;
const TELEPORT_SPEED_MPS = 42; // ~151 km/h urban teleport threshold
const TELEPORT_MIN_DIST_M = 400;
const JUMP_BURST_SPEED_MPS = 28; // ~100 km/h urban jump trigger
const JUMP_BURST_MIN_DIST_M = 1500;
const SPOOF_SPEED_MIN_MPS = 8.6;
const SPOOF_SPEED_MAX_MPS = 11.4;

export interface SanitizedTrackResult {
  points: ServerLocationItem[];
  rejectedCount: number;
  spoofBurstCount: number;
  teleportCount: number;
  poorAccuracyCount: number;
}

function parseTimeMs(iso: string): number {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : NaN;
}

function distMeters(a: ServerLocationItem, b: ServerLocationItem): number {
  return haversineDistanceMeters(
    { latitude: a.latitude, longitude: a.longitude },
    { latitude: b.latitude, longitude: b.longitude },
  );
}

function hasConstantSyntheticSpeed(points: ServerLocationItem[], idx: number): boolean {
  const cur = points[idx];
  const sp = cur.speedMps;
  if (typeof sp !== 'number' || !Number.isFinite(sp)) return false;
  if (sp < SPOOF_SPEED_MIN_MPS || sp > SPOOF_SPEED_MAX_MPS) return false;

  // Check immediate neighbors (within 10 minutes) for the exact same ~10 m/s synthetic speed signature
  let matchCount = 1;
  const curMs = parseTimeMs(cur.recordedAt);
  for (let k = Math.max(0, idx - 3); k <= Math.min(points.length - 1, idx + 3); k++) {
    if (k === idx) continue;
    const other = points[k];
    const oMs = parseTimeMs(other.recordedAt);
    if (!Number.isFinite(oMs) || Math.abs(oMs - curMs) > 10 * 60_000) continue;
    const oSp = other.speedMps;
    if (typeof oSp === 'number' && Number.isFinite(oSp) && oSp >= SPOOF_SPEED_MIN_MPS && oSp <= SPOOF_SPEED_MAX_MPS) {
      if (Math.abs(oSp - sp) <= 1.2) matchCount++;
    }
  }
  return matchCount >= 2;
}

function returnsNearAnchorLater(
  points: ServerLocationItem[],
  startIdx: number,
  anchor: ServerLocationItem,
  maxReturnWindowMs = 90 * 60_000,
): number {
  const startMs = parseTimeMs(points[startIdx].recordedAt);
  for (let j = startIdx + 1; j < points.length; j++) {
    const jMs = parseTimeMs(points[j].recordedAt);
    if (!Number.isFinite(jMs) || jMs - startMs > maxReturnWindowMs) break;
    if (distMeters(anchor, points[j]) <= Math.max(450, anchor.accuracyMeters * 3)) {
      return j;
    }
  }
  return -1;
}

/**
 * Cleans raw server location history before map rendering or timeline reconstruction.
 * Filters out:
 *  - invalid coordinates / bad timestamps / unavailable confidence
 *  - duplicate identical timestamps (keeps highest accuracy)
 *  - coarse cell-tower fixes (> 120m accuracy)
 *  - single-point and multi-point teleport/Wi-Fi spikes (e.g. East Tehran 12.5 km ping-pong)
 *  - synthetic GNSS spoofing loops (e.g. Mehrabad Airport ~10 m/s bursts with fake high accuracy)
 */
export function sanitizeLocationHistory(
  rawPoints: ServerLocationItem[],
): SanitizedTrackResult {
  let poorAccuracyCount = 0;
  let teleportCount = 0;
  let spoofBurstCount = 0;

  // Step 1: validate basic coords, timestamp, confidence & accuracy
  const valid: ServerLocationItem[] = [];
  for (const p of rawPoints) {
    if (!p || p.confidence === 'unavailable') {
      poorAccuracyCount++;
      continue;
    }
    if (!isValidCoordinates({ latitude: p.latitude, longitude: p.longitude })) {
      poorAccuracyCount++;
      continue;
    }
    const ms = parseTimeMs(p.recordedAt);
    if (!Number.isFinite(ms) || ms < 946_684_800_000) {
      poorAccuracyCount++;
      continue;
    }
    if (
      !Number.isFinite(p.accuracyMeters) ||
      p.accuracyMeters < 0 ||
      p.accuracyMeters > MAX_HISTORY_ACCURACY_M
    ) {
      poorAccuracyCount++;
      continue;
    }
    valid.push(p);
  }

  // Step 2: sort chronologically & deduplicate identical timestamps (keep best accuracy)
  valid.sort((a, b) => parseTimeMs(a.recordedAt) - parseTimeMs(b.recordedAt));
  const deduped: ServerLocationItem[] = [];
  for (const p of valid) {
    const prev = deduped[deduped.length - 1];
    if (prev && Math.abs(parseTimeMs(p.recordedAt) - parseTimeMs(prev.recordedAt)) < 1000) {
      if (p.accuracyMeters < prev.accuracyMeters) {
        deduped[deduped.length - 1] = p;
      }
      continue;
    }
    deduped.push(p);
  }

  if (deduped.length === 0) {
    return {
      points: [],
      rejectedCount: rawPoints.length,
      spoofBurstCount: 0,
      teleportCount: 0,
      poorAccuracyCount,
    };
  }

  // Step 3: reject synthetic spoofed bursts (jump >= 1.5 km into a constant ~10 m/s loop that returns)
  // AND reject Wi-Fi/cell teleport spikes (implausible speed or ping-pong back to anchor)
  const accepted: ServerLocationItem[] = [deduped[0]];
  let i = 1;
  while (i < deduped.length) {
    const anchor = accepted[accepted.length - 1];
    const cur = deduped[i];
    const dtSec = Math.max(1, (parseTimeMs(cur.recordedAt) - parseTimeMs(anchor.recordedAt)) / 1000);
    const d = distMeters(anchor, cur);
    const impliedSpeed = d / dtSec;

    // 3a. Multi-point synthetic GNSS spoofing burst (e.g. jump to Mehrabad at ~10 m/s, then back home)
    const isSyntheticSpoofStart =
      d >= JUMP_BURST_MIN_DIST_M &&
      (impliedSpeed >= JUMP_BURST_SPEED_MPS || hasConstantSyntheticSpeed(deduped, i));
    if (isSyntheticSpoofStart) {
      const returnIdx = returnsNearAnchorLater(deduped, i, anchor, 90 * 60_000);
      if (returnIdx > i && hasConstantSyntheticSpeed(deduped, i)) {
        spoofBurstCount += returnIdx - i;
        i = returnIdx;
        continue;
      }
      // Also catch a burst whose start is synthetic ~10 m/s even if it ends at the end of the dataset
      if (d >= 3000 && hasConstantSyntheticSpeed(deduped, i)) {
        let j = i;
        while (
          j < deduped.length &&
          distMeters(anchor, deduped[j]) >= JUMP_BURST_MIN_DIST_M &&
          (hasConstantSyntheticSpeed(deduped, j) ||
            (typeof deduped[j].speedMps === 'number' &&
              deduped[j].speedMps! >= SPOOF_SPEED_MIN_MPS - 1.5 &&
              deduped[j].speedMps! <= SPOOF_SPEED_MAX_MPS + 1.5))
        ) {
          j++;
        }
        if (j - i >= 2) {
          spoofBurstCount += j - i;
          i = j;
          continue;
        }
      }
    }

    // 3b. Single-point or short teleport / mislocated Wi-Fi cluster spike
    if (d >= TELEPORT_MIN_DIST_M && impliedSpeed > TELEPORT_SPEED_MPS) {
      const returnIdx = returnsNearAnchorLater(deduped, i, anchor, 30 * 60_000);
      if (returnIdx > i && returnIdx - i <= 8) {
        teleportCount += returnIdx - i;
        i = returnIdx;
        continue;
      }
      teleportCount++;
      i++;
      continue;
    }

    // 3c. Persistent relocated Wi-Fi AP spike (e.g. jump > 5 km with stationary speed <= 1.2 m/s, then returns within 90 min)
    if (
      d >= 5000 &&
      (cur.speedMps === null || cur.speedMps <= 1.2)
    ) {
      const returnIdx = returnsNearAnchorLater(deduped, i, anchor, 90 * 60_000);
      if (returnIdx > i && returnIdx - i <= 12) {
        teleportCount += returnIdx - i;
        i = returnIdx;
        continue;
      }
    }

    accepted.push(cur);
    i++;
  }

  return {
    points: accepted,
    rejectedCount: rawPoints.length - accepted.length,
    spoofBurstCount,
    teleportCount,
    poorAccuracyCount,
  };
}

/**
 * Checks whether a single incoming live partner sample looks like an implausible
 * teleport or synthetic spoof jump relative to the previous valid sample.
 */
export function isLiveSampleSuspicious(
  prev: { latitude: number; longitude: number; timestampIso: string } | null,
  next: {
    latitude: number;
    longitude: number;
    accuracyMeters: number;
    speedMps: number | null;
    timestampIso: string;
  },
): { suspicious: boolean; reason: string | null } {
  if (!isValidCoordinates({ latitude: next.latitude, longitude: next.longitude })) {
    return { suspicious: true, reason: 'Invalid coordinates' };
  }
  if (!Number.isFinite(next.accuracyMeters) || next.accuracyMeters > 250) {
    return { suspicious: true, reason: 'Accuracy too coarse' };
  }
  const nextMs = parseTimeMs(next.timestampIso);
  if (!Number.isFinite(nextMs)) {
    return { suspicious: true, reason: 'Invalid timestamp' };
  }
  if (!prev) return { suspicious: false, reason: null };
  const prevMs = parseTimeMs(prev.timestampIso);
  if (!Number.isFinite(prevMs)) return { suspicious: false, reason: null };
  const dtSec = (nextMs - prevMs) / 1000;
  if (dtSec <= 0) return { suspicious: false, reason: null };
  const d = haversineDistanceMeters(
    { latitude: prev.latitude, longitude: prev.longitude },
    { latitude: next.latitude, longitude: next.longitude },
  );
  const impliedSpeed = d / dtSec;
  if (d >= TELEPORT_MIN_DIST_M && impliedSpeed > TELEPORT_SPEED_MPS) {
    return { suspicious: true, reason: `Teleport jump (${Math.round(d)}m in ${Math.round(dtSec)}s)` };
  }
  if (
    d >= JUMP_BURST_MIN_DIST_M &&
    impliedSpeed >= JUMP_BURST_SPEED_MPS &&
    typeof next.speedMps === 'number' &&
    next.speedMps >= SPOOF_SPEED_MIN_MPS &&
    next.speedMps <= SPOOF_SPEED_MAX_MPS
  ) {
    return { suspicious: true, reason: 'Suspected GNSS spoofing jump' };
  }
  return { suspicious: false, reason: null };
}

import { Coordinates } from '../../types/domain';

/**
 * Motion-aware 2D Kalman filter for GNSS coordinate smoothing.
 * Adapts process noise (Q) based on speed so moving journeys do not suffer
 * excessive smoothing lag, while stationary multipath jitter is damped.
 * Never mutates raw historical measurements.
 */
export class PositionKalmanFilter {
  private lat: number | null = null;
  private lon: number | null = null;
  private variance = -1;
  private lastTimestampMs = 0;

  reset(): void {
    this.lat = null;
    this.lon = null;
    this.variance = -1;
    this.lastTimestampMs = 0;
  }

  update(
    raw: Coordinates,
    accuracyMeters: number,
    timestampMs: number,
    speedMps: number | null = null,
  ): Coordinates {
    const clampedAccuracy = Math.max(accuracyMeters, 3);
    const measurementVariance = clampedAccuracy * clampedAccuracy;

    if (this.variance < 0 || this.lat === null || this.lon === null) {
      this.lat = raw.latitude;
      this.lon = raw.longitude;
      this.variance = measurementVariance;
      this.lastTimestampMs = timestampMs;
      return { ...raw };
    }

    const dtSec = Math.max(0, (timestampMs - this.lastTimestampMs) / 1000);
    if (dtSec > 0) {
      // Motion-aware process noise: higher when moving, low when stationary
      const qMps = speedMps !== null && speedMps > 1.5 ? Math.min(speedMps, 25) : 1.2;
      this.variance += dtSec * qMps * qMps;
      this.lastTimestampMs = timestampMs;
    }

    const kalmanGain = this.variance / (this.variance + measurementVariance);
    this.lat = this.lat + kalmanGain * (raw.latitude - this.lat);
    this.lon = this.lon + kalmanGain * (raw.longitude - this.lon);
    this.variance = (1 - kalmanGain) * this.variance;

    return {
      latitude: this.lat,
      longitude: this.lon,
    };
  }
}

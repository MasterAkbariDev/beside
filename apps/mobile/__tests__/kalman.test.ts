import { describe, expect, it } from 'vitest';
import { PositionKalmanFilter } from '../src/features/location-intelligence/kalmanFilter';

describe('PositionKalmanFilter', () => {
  it('damps noisy stationary jitter toward the true mean without mutating input', () => {
    const filter = new PositionKalmanFilter();
    const t0 = 1_700_000_000_000;

    const raw1 = { latitude: 35.7219, longitude: 51.3347 };
    const f1 = filter.update(raw1, 15, t0, 0);
    expect(f1).toEqual(raw1);

    // Noisy 40m spike while stationary
    const rawSpike = { latitude: 35.7224, longitude: 51.3352 };
    const f2 = filter.update(rawSpike, 40, t0 + 5_000, 0);

    // Filtered point should move less than the raw spike
    expect(f2.latitude).toBeLessThan(rawSpike.latitude);
    expect(f2.latitude).toBeGreaterThan(raw1.latitude);
  });

  it('tracks moving coordinates responsively when speed is high', () => {
    const filter = new PositionKalmanFilter();
    const t0 = 1_700_000_000_000;
    filter.update({ latitude: 35.7219, longitude: 51.3347 }, 10, t0, 15);

    const next = { latitude: 35.724, longitude: 51.336 };
    const filtered = filter.update(next, 10, t0 + 15_000, 15);

    // With high motion process noise and 10m accuracy, filter follows closely
    expect(Math.abs(filtered.latitude - next.latitude)).toBeLessThan(0.0002);
  });
});

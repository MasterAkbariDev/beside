import { describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({
  NativeModules: {},
  PermissionsAndroid: { PERMISSIONS: {}, RESULTS: { GRANTED: 'granted' }, request: vi.fn() },
  Platform: { OS: 'android', Version: 34 },
}));

import { TrackingEngine } from '../src/features/tracking/engine/TrackingEngine';
import {
  LOCATION_FRESH_MS,
  shouldForceStationaryRefresh,
} from '../src/features/location-intelligence/quality';
import {
  NativeTrackingEnvironment,
  resolveTrackingAvailabilityStatus,
} from '../src/features/tracking/providers/nativeBridge';

const HEALTHY_ENV: NativeTrackingEnvironment = {
  fineLocationGranted: true,
  coarseLocationGranted: true,
  backgroundLocationGranted: true,
  locationServicesEnabled: true,
  isPowerSaveMode: false,
  isIgnoringBatteryOptimizations: true,
  batteryPercent: 82,
  isCharging: false,
  networkType: 'wifi',
};

describe('Phase 3 Native Tracking Engine', () => {
  it('does not request a location while stationary', async () => {
    const acquireLocation = vi.fn();
    const engine = new TrackingEngine({ getEnvironment: async () => HEALTHY_ENV, acquireLocation });
    const result = await engine.sampleOnce('high_accuracy', false, true);
    expect(result.sample).toBeNull();
    expect(acquireLocation).not.toHaveBeenCalled();
  });

  it('acquires an initial fix while stationary when forced', async () => {
    const acquireLocation = vi.fn(async () => ({
      latitude: 35.72,
      longitude: 51.33,
      accuracyMeters: 10,
      speedMps: 0,
      headingDeg: 0,
      provider: 'fused' as const,
      timestampMs: Date.now() - 1000,
      isMock: false,
      acquisitionTimeMs: 120,
    }));
    const engine = new TrackingEngine({ getEnvironment: async () => HEALTHY_ENV, acquireLocation });
    const result = await engine.sampleOnce('balanced', false, false, true);
    expect(acquireLocation).toHaveBeenCalledTimes(1);
    expect(result.sample).not.toBeNull();
    expect(result.isOutlier).toBe(false);
  });

  it('maps OS environment flags to honest TrackingAvailabilityStatus', () => {
    expect(resolveTrackingAvailabilityStatus(HEALTHY_ENV)).toBe('sharing_active');
    expect(
      resolveTrackingAvailabilityStatus({
        ...HEALTHY_ENV,
        fineLocationGranted: false,
        coarseLocationGranted: false,
      }),
    ).toBe('permission_revoked');
    expect(
      resolveTrackingAvailabilityStatus({
        ...HEALTHY_ENV,
        locationServicesEnabled: false,
      }),
    ).toBe('location_services_disabled');
    expect(
      resolveTrackingAvailabilityStatus({
        ...HEALTHY_ENV,
        fineLocationGranted: false,
      }),
    ).toBe('precise_unavailable');
    expect(
      resolveTrackingAvailabilityStatus({
        ...HEALTHY_ENV,
        backgroundLocationGranted: false,
      }),
    ).toBe('background_restricted');
    expect(
      resolveTrackingAvailabilityStatus({
        ...HEALTHY_ENV,
        networkType: 'offline',
      }),
    ).toBe('device_offline');
  });

  it('halts sampling and increments backgroundInterruptions when permission is revoked', async () => {
    const acquireLocation = vi.fn();
    const engine = new TrackingEngine({
      getEnvironment: async () => ({
        ...HEALTHY_ENV,
        fineLocationGranted: false,
        coarseLocationGranted: false,
      }),
      acquireLocation,
    });

    const outcome = await engine.sampleOnce('balanced', true);
    expect(outcome.sample).toBeNull();
    expect(outcome.availabilityStatus).toBe('permission_revoked');
    expect(acquireLocation).not.toHaveBeenCalled();
    expect(outcome.diagnostics.backgroundInterruptions).toBe(1);
  });

  it('acquires fixes, rejects GPS jump outliers, and tracks offline pending syncs', async () => {
    const persisted: { isOutlier: boolean }[] = [];
    let call = 0;
    const now = Date.now();

    const engine = new TrackingEngine({
      getEnvironment: async () => ({
        ...HEALTHY_ENV,
        networkType: call >= 1 ? 'offline' : 'wifi',
      }),
      acquireLocation: async () => {
        call += 1;
        if (call === 1) {
          return {
            latitude: 35.7219,
            longitude: 51.3347,
            accuracyMeters: 12,
            speedMps: 4,
            headingDeg: 90,
            provider: 'fused',
            timestampMs: now - 10_000,
            isMock: false,
            acquisitionTimeMs: 280,
          };
        }
        // Sudden 25km jump in 5 seconds -> outlier!
        return {
          latitude: 35.95,
          longitude: 51.55,
          accuracyMeters: 15,
          speedMps: 0,
          headingDeg: 0,
          provider: 'fused',
          timestampMs: now - 5_000,
          isMock: false,
          acquisitionTimeMs: 310,
        };
      },
      persistSample: async (_s, isOutlier) => {
        persisted.push({ isOutlier });
      },
    });

    const r1 = await engine.sampleOnce('balanced', true);
    expect(r1.sample?.confidence).toBe('high');
    expect(r1.diagnostics.locationUpdatesReceived).toBe(1);

    const r2 = await engine.sampleOnce('balanced', true);
    expect(r2.diagnostics.rejectedOutliersCount).toBe(1);
    expect(r2.diagnostics.pendingSyncRecords).toBe(1);
    // Preserves last reliable coordinate when jump outlier is detected
    expect(r2.sample?.coordinates).toEqual({
      latitude: 35.7219,
      longitude: 51.3347,
    });
    expect(persisted).toEqual([{ isOutlier: false }, { isOutlier: true }]);
  });

  it('forces stationary refresh when cached self fix is missing, unavailable, invalid, or stale', () => {
    const now = Date.UTC(2026, 11, 23, 9, 30, 0);
    const makeSample = (iso: string, conf: 'high' | 'low' | 'unavailable' = 'high') => ({
      id: 's1',
      coordinates: { latitude: 35.63, longitude: 51.49 },
      accuracyMeters: 20,
      timestamp: iso,
      provider: 'fused' as const,
      speedMps: 0,
      headingDeg: 0,
      confidence: conf,
      presentationState: conf === 'unavailable' ? ('unavailable' as const) : ('fresh' as const),
      isFiltered: true,
      suspiciousReason: null,
    });

    expect(shouldForceStationaryRefresh(null, now)).toBe(true);
    expect(shouldForceStationaryRefresh(makeSample(new Date(now - 5_000).toISOString(), 'unavailable'), now)).toBe(true);
    expect(shouldForceStationaryRefresh(makeSample('not-a-timestamp'), now)).toBe(true);
    expect(shouldForceStationaryRefresh(makeSample(new Date(now - 30_000).toISOString()), now)).toBe(false);
    expect(shouldForceStationaryRefresh(makeSample(new Date(now - LOCATION_FRESH_MS).toISOString()), now)).toBe(true);
    expect(shouldForceStationaryRefresh(makeSample('2026-12-22T06:29:38Z', 'low'), now)).toBe(true);
  });
});

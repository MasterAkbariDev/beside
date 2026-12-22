import {
  LocationSample,
  TrackingAvailabilityStatus,
  TrackingDiagnosticsSnapshot,
  TrackingProfile,
} from '../../../types/domain';
import { PositionKalmanFilter } from '../../location-intelligence/kalmanFilter';
import { assessLocationQuality } from '../../location-intelligence/quality';
import { evaluateTrackingPolicy } from '../policy';
import {
  acquireNativeLocation,
  getNativeTrackingEnvironment,
  NativeLocationReading,
  NativeTrackingEnvironment,
  resolveTrackingAvailabilityStatus,
  startNativeForegroundTracking,
  stopNativeForegroundTracking,
} from '../providers/nativeBridge';

export interface TrackingSampleOutcome {
  sample: LocationSample | null;
  isOutlier?: boolean;
  availabilityStatus: TrackingAvailabilityStatus;
  environment: NativeTrackingEnvironment;
  diagnostics: TrackingDiagnosticsSnapshot;
  reducedQualityNotice: string | null;
}

export interface TrackingEngineDeps {
  getEnvironment?: () => Promise<NativeTrackingEnvironment>;
  acquireLocation?: (
    priority: 'high' | 'balanced' | 'low_power',
  ) => Promise<NativeLocationReading | null>;
  persistSample?: (sample: LocationSample, isOutlier: boolean) => Promise<void>;
}

/**
 * Standalone native-aware Tracking Engine (Phase 3).
 * Coordinates OS permission/environment checks, adaptive policy, Fused Location
 * acquisition, Location Intelligence filtering, and live diagnostics.
 */
export class TrackingEngine {
  private lastAcceptedSample: LocationSample | undefined;
  private previousAcceptedSample: LocationSample | undefined;
  private readonly kalman = new PositionKalmanFilter();
  private accuracyHistory: number[] = [];
  private foregroundActive = false;
  private diagnostics: TrackingDiagnosticsSnapshot = {
    locationRequestsPerHour: 0,
    locationUpdatesReceived: 0,
    averageAccuracyMeters: 0,
    lastAcquisitionTimeMs: 0,
    backgroundInterruptions: 0,
    pendingSyncRecords: 0,
    networkRequestsLastHour: 0,
    rejectedOutliersCount: 0,
    estimatedBatteryImpactPercentPerHour: 0.35,
    activePolicyIntervalSec: 20,
    activeState: 'stationary',
  };

  private readonly getEnvironment: () => Promise<NativeTrackingEnvironment>;
  private readonly acquireLocation: (
    priority: 'high' | 'balanced' | 'low_power',
  ) => Promise<NativeLocationReading | null>;
  private readonly persistSample?: (
    sample: LocationSample,
    isOutlier: boolean,
  ) => Promise<void>;

  constructor(deps: TrackingEngineDeps = {}) {
    this.getEnvironment = deps.getEnvironment ?? getNativeTrackingEnvironment;
    this.acquireLocation = deps.acquireLocation ?? acquireNativeLocation;
    this.persistSample = deps.persistSample;
  }

  getDiagnostics(): TrackingDiagnosticsSnapshot {
    return { ...this.diagnostics };
  }

  isForegroundServiceActive(): boolean {
    return this.foregroundActive;
  }

  async setForegroundServiceEnabled(enabled: boolean): Promise<boolean> {
    if (enabled) {
      const ok = await startNativeForegroundTracking();
      this.foregroundActive = ok;
      return ok;
    }
    const ok = await stopNativeForegroundTracking();
    if (ok) this.foregroundActive = false;
    return ok;
  }

  async sampleOnce(
    profile: TrackingProfile,
    isMoving: boolean,
    nearGeofence = false,
    force = false,
  ): Promise<TrackingSampleOutcome> {
    const env = await this.getEnvironment();
    const availabilityStatus = resolveTrackingAvailabilityStatus(env);

    const policy = evaluateTrackingPolicy({
      profile,
      isMoving,
      batteryPercent: env.batteryPercent,
      isCharging: env.isCharging,
      isOnline: env.networkType !== 'offline',
      nearGeofence,
    });

    this.diagnostics.activePolicyIntervalSec = policy.targetIntervalSec;
    this.diagnostics.activeState =
      env.networkType === 'offline'
        ? 'offline'
        : !env.isCharging && env.batteryPercent <= 25
          ? 'low_battery'
          : isMoving
            ? 'moving'
            : 'stationary';

    if (
      availabilityStatus === 'permission_revoked' ||
      availabilityStatus === 'location_services_disabled'
    ) {
      this.diagnostics.backgroundInterruptions += 1;
      return {
        sample: null,
        availabilityStatus,
        environment: env,
        diagnostics: this.getDiagnostics(),
        reducedQualityNotice: policy.reducedQualityNotice,
      };
    }

    if (!isMoving && !force) {
      return {
        sample: null,
        availabilityStatus,
        environment: env,
        diagnostics: this.getDiagnostics(),
        reducedQualityNotice: policy.reducedQualityNotice,
      };
    }

    this.diagnostics.locationRequestsPerHour += 1;
    const reading = await this.acquireLocation(policy.desiredAccuracy);
    if (!reading) {
      return {
        sample: null,
        availabilityStatus: 'location_unavailable',
        environment: env,
        diagnostics: this.getDiagnostics(),
        reducedQualityNotice: policy.reducedQualityNotice,
      };
    }

    this.diagnostics.locationUpdatesReceived += 1;
    this.diagnostics.lastAcquisitionTimeMs = reading.acquisitionTimeMs;

    const quality = assessLocationQuality({
      accuracyMeters: reading.accuracyMeters,
      ageSeconds: Math.max(0, (Date.now() - reading.timestampMs) / 1000),
      isMockProvider: reading.isMock,
      trackingStatus: availabilityStatus,
      previous: this.lastAcceptedSample,
      previousBefore: this.previousAcceptedSample,
      currentCoordinates: {
        latitude: reading.latitude,
        longitude: reading.longitude,
      },
      timestampMs: reading.timestampMs,
    });

    const isRejected = quality.isJumpOutlier || quality.isOscillation;

    if (isRejected) {
      this.diagnostics.rejectedOutliersCount += 1;
    } else {
      this.accuracyHistory.push(reading.accuracyMeters);
      if (this.accuracyHistory.length > 50) {
        this.accuracyHistory.shift();
      }
      const sum = this.accuracyHistory.reduce((a, b) => a + b, 0);
      this.diagnostics.averageAccuracyMeters = Number(
        (sum / this.accuracyHistory.length).toFixed(1),
      );
    }

    const rawCoordinates = {
      latitude: reading.latitude,
      longitude: reading.longitude,
    };

    const filteredCoordinates =
      isRejected && this.lastAcceptedSample
        ? this.lastAcceptedSample.coordinates
        : this.kalman.update(
            rawCoordinates,
            reading.accuracyMeters,
            reading.timestampMs,
            reading.speedMps,
          );

    const sample: LocationSample = {
      id: `loc-${reading.timestampMs}`,
      coordinates: filteredCoordinates,
      rawCoordinates,
      accuracyMeters: reading.accuracyMeters,
      timestamp: new Date(reading.timestampMs).toISOString(),
      provider: reading.provider,
      speedMps: reading.speedMps,
      headingDeg: reading.headingDeg,
      confidence: quality.confidence,
      presentationState: quality.presentationState,
      isFiltered: true,
      suspiciousReason: quality.suspiciousReason,
    };

    if (!isRejected) {
      this.previousAcceptedSample = this.lastAcceptedSample;
      this.lastAcceptedSample = sample;
    }

    if (env.networkType === 'offline') {
      this.diagnostics.pendingSyncRecords += 1;
    }

    if (this.persistSample) {
      await this.persistSample(sample, isRejected);
    }

    return {
      sample,
      isOutlier: isRejected,
      availabilityStatus,
      environment: env,
      diagnostics: this.getDiagnostics(),
      reducedQualityNotice: policy.reducedQualityNotice,
    };
  }
}

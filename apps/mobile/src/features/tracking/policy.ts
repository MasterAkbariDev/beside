import { TrackingProfile } from '../../types/domain';

export interface TrackingPolicyInput {
  profile: TrackingProfile;
  isMoving: boolean;
  batteryPercent: number;
  isCharging: boolean;
  isOnline: boolean;
  nearGeofence: boolean;
}

export interface TrackingPolicyDecision {
  targetIntervalSec: number;
  syncBatchIntervalSec: number;
  desiredAccuracy: 'high' | 'balanced' | 'low_power';
  useContinuousGps: boolean;
  reducedQualityNotice: string | null;
}

/**
 * Pure adaptive tracking policy calculator.
 * Target intervals are desired policies, not guaranteed OS execution schedules.
 */
export function evaluateTrackingPolicy(
  input: TrackingPolicyInput,
): TrackingPolicyDecision {
  const { profile, isMoving, batteryPercent, isCharging, isOnline } = input;
  if (!isMoving) {
    return {
      targetIntervalSec: 180,
      syncBatchIntervalSec: isOnline ? 180 : 0,
      desiredAccuracy: 'low_power',
      useContinuousGps: false,
      reducedQualityNotice: null,
    };
  }

  const lowBattery = !isCharging && batteryPercent <= 20;
  const interval = !isCharging && batteryPercent <= 10
    ? 30
    : lowBattery || profile === 'battery_saver' ? 15 : 8;
  return {
    targetIntervalSec: interval,
    syncBatchIntervalSec: isOnline ? interval : 0,
    desiredAccuracy: 'high',
    useContinuousGps: false,
    reducedQualityNotice: lowBattery
      ? 'Location checks are less frequent while the battery is low.'
      : null,
  };
}

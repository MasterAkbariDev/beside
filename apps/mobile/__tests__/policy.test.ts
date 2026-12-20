import { describe, expect, it } from 'vitest';
import { evaluateTrackingPolicy } from '../src/features/tracking/policy';

describe('Adaptive Tracking Policy', () => {
  it('reduces continuous GPS when stationary', () => {
    const decision = evaluateTrackingPolicy({
      profile: 'balanced',
      isMoving: false,
      batteryPercent: 80,
      isCharging: false,
      isOnline: true,
      nearGeofence: false,
    });
    expect(decision.useContinuousGps).toBe(false);
    expect(decision.targetIntervalSec).toBe(180);
    expect(decision.desiredAccuracy).toBe('low_power');
  });

  it('requests precise one-shot fixes while moving', () => {
    const decision = evaluateTrackingPolicy({
      profile: 'balanced',
      isMoving: true,
      batteryPercent: 75,
      isCharging: false,
      isOnline: true,
      nearGeofence: false,
    });
    expect(decision.useContinuousGps).toBe(false);
    expect(decision.targetIntervalSec).toBe(8);
    expect(decision.desiredAccuracy).toBe('high');
  });

  it('reduces frequency on low battery while preserving moving accuracy', () => {
    const decision = evaluateTrackingPolicy({
      profile: 'high_accuracy',
      isMoving: true,
      batteryPercent: 11,
      isCharging: false,
      isOnline: true,
      nearGeofence: true,
    });
    expect(decision.useContinuousGps).toBe(false);
    expect(decision.desiredAccuracy).toBe('high');
    expect(decision.targetIntervalSec).toBe(15);
    expect(decision.reducedQualityNotice).toBeTruthy();
  });

  it('backs off further at 10% battery', () => {
    expect(evaluateTrackingPolicy({
      profile: 'balanced', isMoving: true, batteryPercent: 10,
      isCharging: false, isOnline: true, nearGeofence: false,
    }).targetIntervalSec).toBe(30);
  });
});

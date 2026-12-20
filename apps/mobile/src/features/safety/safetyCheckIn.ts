import { Coordinates } from '../../types/domain';

export type SafetyCheckInState = 'active' | 'confirmed' | 'missed';

export interface SafetyCheckIn {
  id: string;
  label: string;
  createdAt: string;
  deadlineAt: string;
  confirmedAt?: string;
  lastKnownCoordinates?: Coordinates;
}

export const SAFETY_NON_EMERGENCY_DISCLAIMER =
  'A missed check-in is not proof of an emergency. Connectivity loss, low battery, or OS background limits can delay confirmation.';

export function createSafetyCheckIn(
  label: string,
  deadlineMinutes: number,
  lastKnownCoordinates?: Coordinates,
  nowMs: number = Date.now(),
): SafetyCheckIn {
  const clampedMinutes = Math.max(5, Math.min(720, deadlineMinutes));
  return {
    id: `safety-${nowMs}`,
    label: label.trim() || 'Safety Check-in',
    createdAt: new Date(nowMs).toISOString(),
    deadlineAt: new Date(nowMs + clampedMinutes * 60_000).toISOString(),
    lastKnownCoordinates,
  };
}

export function evaluateSafetyCheckIn(
  checkIn: SafetyCheckIn,
  nowMs: number = Date.now(),
): {
  state: SafetyCheckInState;
  remainingMinutes: number;
  disclaimer: string;
} {
  if (checkIn.confirmedAt) {
    return {
      state: 'confirmed',
      remainingMinutes: 0,
      disclaimer: SAFETY_NON_EMERGENCY_DISCLAIMER,
    };
  }

  const deadlineMs = new Date(checkIn.deadlineAt).getTime();
  const diffMs = deadlineMs - nowMs;

  if (diffMs <= 0) {
    return {
      state: 'missed',
      remainingMinutes: 0,
      disclaimer: SAFETY_NON_EMERGENCY_DISCLAIMER,
    };
  }

  return {
    state: 'active',
    remainingMinutes: Math.ceil(diffMs / 60_000),
    disclaimer: SAFETY_NON_EMERGENCY_DISCLAIMER,
  };
}

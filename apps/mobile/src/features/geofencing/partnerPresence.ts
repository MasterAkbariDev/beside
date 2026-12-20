import { Coordinates, SavedPlace } from '../../types/domain';
import { haversineDistanceMeters } from '../location-intelligence/quality';

export interface PartnerPresenceState {
  partnerId: string;
  config: string;
  placeId: string | null;
  lastFixMs: number;
  pendingPlaceId: string | null;
  pendingSinceMs: number;
}

export function evaluatePartnerPresence(input: {
  previous: PartnerPresenceState | null;
  partnerId: string;
  coordinates: Coordinates;
  accuracyMeters: number;
  confidence: string;
  recordedAt: string;
  places: SavedPlace[];
  nowMs: number;
}): { state: PartnerPresenceState | null; event: { type: 'arrival' | 'departure'; place: SavedPlace } | null } {
  const { previous, partnerId, coordinates, accuracyMeters, confidence, places, nowMs } = input;
  const fixMs = Date.parse(input.recordedAt);
  const unchanged = { state: previous, event: null };
  if (!partnerId || !Number.isFinite(fixMs) || fixMs > nowMs + 30_000 || nowMs - fixMs > 240_000 ||
    !Number.isFinite(accuracyMeters) || accuracyMeters <= 0 || accuracyMeters > 100 ||
    confidence === 'low' || confidence === 'unavailable' ||
    !Number.isFinite(coordinates.latitude) || !Number.isFinite(coordinates.longitude)) return unchanged;

  const config = places.map((p) => `${p.id}:${p.coordinates.latitude}:${p.coordinates.longitude}:${p.radiusMeters}`)
    .sort().join('|');
  const sameConfig = previous?.partnerId === partnerId && previous.config === config;
  if (sameConfig && fixMs <= previous.lastFixMs) return unchanged;
  const oldPlace = sameConfig ? places.find((p) => p.id === previous.placeId) : undefined;
  const retained = oldPlace && haversineDistanceMeters(coordinates, oldPlace.coordinates) <= oldPlace.radiusMeters + 25;
  const matched = retained ? oldPlace : places
    .map((place) => ({ place, distance: haversineDistanceMeters(coordinates, place.coordinates) }))
    .filter(({ place, distance }) => distance <= place.radiusMeters)
    .sort((a, b) => a.distance - b.distance)[0]?.place;
  const targetId = matched?.id ?? null;
  const base: PartnerPresenceState = {
    partnerId, config, placeId: targetId, lastFixMs: fixMs, pendingPlaceId: null, pendingSinceMs: 0,
  };
  if (!sameConfig || fixMs - previous.lastFixMs > 300_000) return { state: base, event: null };
  if (targetId === previous.placeId) return { state: base, event: null };
  if (!previous.pendingSinceMs || previous.pendingPlaceId !== targetId) {
    return { state: { ...base, placeId: previous.placeId, pendingPlaceId: targetId, pendingSinceMs: fixMs }, event: null };
  }
  if (fixMs - previous.pendingSinceMs < 45_000) {
    return { state: { ...previous, lastFixMs: fixMs }, event: null };
  }
  const eventPlace = matched ?? oldPlace;
  const type = matched ? 'arrival' : 'departure';
  const enabled = type === 'arrival' ? eventPlace?.notifyArrival : eventPlace?.notifyDeparture;
  return { state: base, event: eventPlace && enabled ? { type, place: eventPlace } : null };
}

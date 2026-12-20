import { describe, expect, it } from 'vitest';
import { evaluatePartnerPresence, PartnerPresenceState } from '../src/features/geofencing/partnerPresence';
import { SavedPlace } from '../src/types/domain';

const place: SavedPlace = {
  id: 'home', name: 'Home', category: 'home', coordinates: { latitude: 0, longitude: 0 },
  radiusMeters: 150, color: '#fff', notifyArrival: true, notifyDeparture: true,
  monitoredPartnerId: 'partner', createdAt: '2026-01-01T00:00:00Z',
};
const start = Date.parse('2026-01-01T12:00:00Z');
function evaluate(previous: PartnerPresenceState | null, seconds: number, latitude: number, places = [place], age = 0) {
  return evaluatePartnerPresence({
    previous, partnerId: 'partner', coordinates: { latitude, longitude: 0 }, accuracyMeters: 20,
    confidence: 'high', recordedAt: new Date(start + seconds * 1000).toISOString(),
    nowMs: start + (seconds + age) * 1000, places,
  });
}

describe('partner presence', () => {
  it('seeds an already occupied place silently and ignores repeated or stale fixes', () => {
    const first = evaluate(null, 0, 0);
    expect(first.state?.placeId).toBe('home');
    expect(first.event).toBeNull();
    expect(evaluate(first.state, 0, 0).event).toBeNull();
    expect(evaluate(first.state, 60, 0.01, [place], 300).state).toEqual(first.state);
  });

  it('confirms real arrivals and departures using distinct fresh fixes', () => {
    const outside = evaluate(null, 0, 0.01);
    const entering = evaluate(outside.state, 60, 0);
    expect(entering.event).toBeNull();
    const arrived = evaluate(entering.state, 120, 0);
    expect(arrived.event?.type).toBe('arrival');
    const leaving = evaluate(arrived.state, 180, 0.01);
    expect(evaluate(leaving.state, 240, 0.01).event?.type).toBe('departure');
  });

  it('silently rebaselines after a long gap or place edits', () => {
    const outside = evaluate(null, 0, 0.01);
    const resumed = evaluate(outside.state, 400, 0);
    expect(resumed.event).toBeNull();
    expect(resumed.state?.placeId).toBe('home');
    const changed = evaluate(outside.state, 60, 0, [{ ...place, radiusMeters: 200 }]);
    expect(changed.event).toBeNull();
    expect(changed.state?.placeId).toBe('home');
  });
});

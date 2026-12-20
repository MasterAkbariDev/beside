import { describe, expect, it } from 'vitest';
import {
  estimateTransportMode,
  reconstructTimelineFromSamples,
} from '../src/features/trip-detection/tripEngine';
import { LocationSample, SavedPlace } from '../src/types/domain';

const PLACES: SavedPlace[] = [
  {
    id: 'home',
    name: 'Home',
    category: 'home',
    coordinates: { latitude: 35.7219, longitude: 51.3347 },
    radiusMeters: 150,
    color: '#F08A9D',
    notifyArrival: true,
    notifyDeparture: true,
    monitoredPartnerId: 'partner-sara',
    createdAt: '2026-11-01T00:00:00Z',
  },
  {
    id: 'work',
    name: 'Design Studio',
    category: 'work',
    coordinates: { latitude: 35.7582, longitude: 51.4098 },
    radiusMeters: 200,
    color: '#8DBAE8',
    notifyArrival: true,
    notifyDeparture: true,
    monitoredPartnerId: 'partner-sara',
    createdAt: '2026-11-01T00:00:00Z',
  },
];

function makeSample(
  id: string,
  lat: number,
  lon: number,
  offsetMin: number,
  speedMps = 0,
): LocationSample {
  const base = Date.parse('2026-12-18T08:00:00Z');
  return {
    id,
    coordinates: { latitude: lat, longitude: lon },
    accuracyMeters: 12,
    timestamp: new Date(base + offsetMin * 60_000).toISOString(),
    provider: 'fused',
    speedMps,
    headingDeg: 90,
    confidence: 'high',
    presentationState: 'fresh',
    isFiltered: true,
  };
}

describe('Phase 5 Trip Detection & Reconstruction Engine', () => {
  it('estimates transportation modes conservatively without false certainty', () => {
    expect(estimateTransportMode(1.3, 1.8)).toBe('walking');
    expect(estimateTransportMode(4.5, 6.2)).toBe('cycling');
    expect(estimateTransportMode(11.0, 16.5)).toBe('driving');
    expect(estimateTransportMode(0.2, 0.4)).toBe('unknown');
  });

  it('reconstructs stay -> trip -> intermediate stop -> arrival stay from samples', () => {
    const samples: LocationSample[] = [
      // Stay at Home (08:00 - 08:10)
      makeSample('s1', 35.7219, 51.3347, 0, 0.1),
      makeSample('s2', 35.722, 51.3348, 10, 0.1),
      // Moving trip toward Design Studio with a 3-min stop mid-way
      makeSample('s3', 35.735, 51.36, 18, 10.5),
      makeSample('s4', 35.7351, 51.3601, 21, 0.2), // 3-min stop
      makeSample('s5', 35.748, 51.385, 28, 12.0),
      // Arrival & stay at Design Studio (08:35 - 08:45)
      makeSample('s6', 35.7582, 51.4098, 35, 0.3),
      makeSample('s7', 35.7583, 51.4099, 45, 0.1),
    ];

    const timeline = reconstructTimelineFromSamples(samples, PLACES);
    expect(timeline.length).toBe(3);

    expect(timeline[0].type).toBe('stay');
    expect(timeline[0].title).toBe('Home');

    expect(timeline[1].type).toBe('trip');
    expect(timeline[1].title).toBe('Journey to Design Studio');
    expect(timeline[1].transportMode).toBe('driving');
    expect(timeline[1].stops?.length).toBe(1);
    expect(timeline[1].distanceKm).toBeGreaterThan(5);

    expect(timeline[2].type).toBe('stay');
    expect(timeline[2].title).toBe('Design Studio');
  });

  it('does not classify minor GPS jitter within 75m as a journey', () => {
    const samples: LocationSample[] = [
      makeSample('j1', 35.7219, 51.3347, 0, 0.2),
      makeSample('j2', 35.7221, 51.3349, 5, 0.3),
      makeSample('j3', 35.7218, 51.3346, 12, 0.1),
    ];
    const timeline = reconstructTimelineFromSamples(samples, PLACES);
    expect(timeline.length).toBe(1);
    expect(timeline[0].type).toBe('stay');
  });
});

import { describe, expect, it } from 'vitest';
import {
  estimateRegionSizeMb,
  GeoBounds,
  generateSmartOfflineSuggestions,
  isBoundsCoveredByExisting,
} from '../src/features/smart-offline/coverageAnalyzer';
import {
  OfflineRegionPackage,
  SavedPlace,
  TimelineEntry,
} from '../src/types/domain';

const tehranHomeBounds: GeoBounds = {
  ne: { latitude: 35.72, longitude: 51.42 },
  sw: { latitude: 35.67, longitude: 51.36 },
};

const samplePlace: SavedPlace = {
  id: 'place-home',
  name: 'Home',
  category: 'home',
  coordinates: { latitude: 35.695, longitude: 51.39 },
  radiusMeters: 150,
  color: '#72D6B0',
  notifyArrival: true,
  notifyDeparture: true,
  monitoredPartnerId: 'partner-sara',
  createdAt: '2026-12-01T08:00:00Z',
};

const sampleTrip: TimelineEntry = {
  id: 'trip-1',
  type: 'trip',
  title: 'Morning Commute',
  subtitle: 'Home to University',
  originName: 'Home',
  destinationName: 'University',
  startTime: '2026-12-17T08:00:00Z',
  endTime: '2026-12-17T08:30:00Z',
  durationMinutes: 30,
  distanceKm: 7.4,
  transportMode: 'driving',
  confidenceSummary: 'high',
  routePoints: [
    {
      coordinates: { latitude: 35.695, longitude: 51.39 },
      timestamp: '2026-12-17T08:00:00Z',
      speedMps: 0,
      accuracyMeters: 8,
      confidence: 'high',
    },
    {
      coordinates: { latitude: 35.745, longitude: 51.44 },
      timestamp: '2026-12-17T08:30:00Z',
      speedMps: 10,
      accuracyMeters: 10,
      confidence: 'high',
    },
  ],
};

describe('Phase 9 — Smart Offline Coverage Analyzer', () => {
  it('estimates larger package sizes for wider bounds and higher maxZoom', () => {
    const base = estimateRegionSizeMb(tehranHomeBounds, 10, 14);
    const zoomed = estimateRegionSizeMb(tehranHomeBounds, 10, 16);
    const tiny = estimateRegionSizeMb(
      {
        ne: { latitude: 35.7, longitude: 51.4 },
        sw: { latitude: 35.699, longitude: 51.399 },
      },
      10,
      12,
    );

    expect(base).toBeGreaterThan(4.5);
    expect(zoomed).toBeGreaterThan(base);
    expect(tiny).toBeGreaterThanOrEqual(4.5);
  });

  it('detects when a candidate region is already covered by a downloaded package', () => {
    const downloaded: OfflineRegionPackage = {
      id: 'pkg-tehran',
      name: 'Tehran Core',
      subtitle: 'City pack',
      reason: 'User downloaded',
      bounds: {
        ne: { latitude: 35.8, longitude: 51.55 },
        sw: { latitude: 35.6, longitude: 51.25 },
      },
      minZoom: 10,
      maxZoom: 15,
      estimatedSizeMb: 42,
      status: 'downloaded',
      progress: 1,
    };

    const suggestedOnly: OfflineRegionPackage = {
      ...downloaded,
      id: 'pkg-suggested',
      status: 'suggested',
      progress: 0,
    };

    expect(isBoundsCoveredByExisting(tehranHomeBounds, [downloaded])).toBe(true);
    expect(isBoundsCoveredByExisting(tehranHomeBounds, [suggestedOnly])).toBe(false);
  });

  it('generates place and trip corridor suggestions when not covered and storage allows', () => {
    const suggestions = generateSmartOfflineSuggestions(
      [samplePlace],
      [sampleTrip],
      [],
      2000,
    );

    expect(suggestions.map((s) => s.id)).toEqual([
      'smart-place-place-home',
      'smart-corridor-trip-1',
    ]);
    expect(suggestions[0].status).toBe('suggested');
    expect(suggestions[1].name).toBe('Home ↔ University');
  });

  it('excludes already-downloaded regions and respects availableStorageMb budget', () => {
    const existingDownloaded: OfflineRegionPackage = {
      id: 'pkg-home-area',
      name: 'Home Area',
      subtitle: 'Downloaded',
      reason: 'Manual',
      bounds: {
        ne: { latitude: 35.725, longitude: 51.425 },
        sw: { latitude: 35.665, longitude: 51.355 },
      },
      minZoom: 10,
      maxZoom: 15,
      estimatedSizeMb: 35,
      status: 'downloaded',
      progress: 1,
    };

    // Place is covered by existingDownloaded, trip corridor is not covered
    const afterCovered = generateSmartOfflineSuggestions(
      [samplePlace],
      [sampleTrip],
      [existingDownloaded],
      2000,
    );
    expect(afterCovered.map((s) => s.id)).toEqual(['smart-corridor-trip-1']);

    // Low available storage filters out suggestions exceeding budget
    const lowStorage = generateSmartOfflineSuggestions(
      [samplePlace],
      [sampleTrip],
      [],
      5,
    );
    expect(lowStorage).toEqual([]);
  });
});

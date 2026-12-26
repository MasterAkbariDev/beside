import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/database/client', () => ({
  getDatabase: async () => {
    throw new Error('SQLite unavailable in unit test');
  },
}));
vi.mock('expo-sqlite', () => ({
  openDatabaseAsync: async () => {
    throw new Error('SQLite unavailable in unit test');
  },
}));
vi.mock('react-native', () => ({
  Platform: { OS: 'android' },
}));
import { sanitizeLocationHistory, isLiveSampleSuspicious } from '../src/features/location-intelligence/gpsSanitizer';
import { reconstructPartnerTimeline } from '../src/features/journey-history/partnerTimeline';
import { deduplicateAlerts, isChatLikeAlert } from '../src/features/alerts/alertFilters';
import { analyzeSleepNights, get24hBarSegments } from '../src/features/device-status/sleepAnalytics';
import { parseNoteElements } from '../src/features/hub/noteStyles';
import type { ServerLocationItem } from '../src/services/apiClient';
import type { PairAlert, SavedPlace, SleepSessionRecord } from '../src/types/domain';

describe('GPS sanitizer — real Tehran server anomaly regressions', () => {
  it('filters Mehrabad Airport ~10 m/s spoofing loop with fake high accuracy', () => {
    const samples: ServerLocationItem[] = [
      // Ali stationary home
      { id: 'h1', userId: 'u-ali', latitude: 35.63156, longitude: 51.49226, accuracyMeters: 80, speedMps: 0, confidence: 'medium', recordedAt: '2026-12-26T18:00:00Z' },
      { id: 'h2', userId: 'u-ali', latitude: 35.63158, longitude: 51.49224, accuracyMeters: 75, speedMps: 0, confidence: 'medium', recordedAt: '2026-12-26T18:10:00Z' },
      // Spoofed Mehrabad loop (~14.5 km west, constant ~10 m/s, fake 6-12m accuracy)
      { id: 's1', userId: 'u-ali', latitude: 35.68001, longitude: 51.34319, accuracyMeters: 12.2, speedMps: 10.15, confidence: 'high', recordedAt: '2026-12-26T18:20:07Z' },
      { id: 's2', userId: 'u-ali', latitude: 35.68086, longitude: 51.3399, accuracyMeters: 11.2, speedMps: 10.04, confidence: 'high', recordedAt: '2026-12-26T18:20:39Z' },
      { id: 's3', userId: 'u-ali', latitude: 35.68225, longitude: 51.33462, accuracyMeters: 7.7, speedMps: 10.05, confidence: 'high', recordedAt: '2026-12-26T18:21:30Z' },
      { id: 's4', userId: 'u-ali', latitude: 35.6849, longitude: 51.3257, accuracyMeters: 7.7, speedMps: 9.98, confidence: 'high', recordedAt: '2026-12-26T18:22:54Z' },
      // Snaps back home
      { id: 'h3', userId: 'u-ali', latitude: 35.63168, longitude: 51.49251, accuracyMeters: 85, speedMps: 0, confidence: 'medium', recordedAt: '2026-12-26T18:49:14Z' },
    ];
    const res = sanitizeLocationHistory(samples);
    expect(res.spoofBurstCount).toBeGreaterThanOrEqual(4);
    expect(res.points.map((p) => p.id)).toEqual(['h1', 'h2', 'h3']);

    const timeline = reconstructPartnerTimeline(samples, [], 'en');
    const trips = timeline.filter((e) => e.type === 'trip');
    expect(trips).toHaveLength(0);
  });

  it('filters East Tehran 12.5 km ping-pong Wi-Fi/cell teleport spikes', () => {
    const samples: ServerLocationItem[] = [
      { id: 'w1', userId: 'u-amir', latitude: 35.69295, longitude: 51.42225, accuracyMeters: 25, speedMps: 0, confidence: 'high', recordedAt: '2026-12-23T09:40:00Z' },
      { id: 'e1', userId: 'u-amir', latitude: 35.68631, longitude: 51.56397, accuracyMeters: 15, speedMps: 0.4, confidence: 'high', recordedAt: '2026-12-23T09:40:23Z' },
      { id: 'w2', userId: 'u-amir', latitude: 35.69295, longitude: 51.42225, accuracyMeters: 30, speedMps: 0, confidence: 'high', recordedAt: '2026-12-23T09:40:55Z' },
      { id: 'e2', userId: 'u-amir', latitude: 35.68627, longitude: 51.56399, accuracyMeters: 20, speedMps: 0.5, confidence: 'high', recordedAt: '2026-12-23T09:41:18Z' },
      { id: 'w3', userId: 'u-amir', latitude: 35.69295, longitude: 51.42225, accuracyMeters: 28, speedMps: 0, confidence: 'high', recordedAt: '2026-12-23T09:42:00Z' },
    ];
    const res = sanitizeLocationHistory(samples);
    expect(res.points.map((p) => p.id)).toEqual(['w1', 'w2', 'w3']);
    expect(res.teleportCount).toBe(2);
  });

  it('suppresses Home -> Home jitter loops and preserves real stay', () => {
    const home: SavedPlace = {
      id: 'pl-home',
      name: 'Home',
      category: 'home',
      coordinates: { latitude: 35.6994, longitude: 51.4266 },
      radiusMeters: 150,
      color: '#F08A9D',
      monitoredPartnerId: 'u-amir',
      notifyArrival: true,
      notifyDeparture: true,
      createdAt: '2026-12-01T00:00:00Z',
    };
    const samples: ServerLocationItem[] = [
      { id: '1', userId: 'u-amir', latitude: 35.69938, longitude: 51.42664, accuracyMeters: 90, speedMps: 0, confidence: 'medium', recordedAt: '2026-12-25T18:00:00Z' },
      { id: '2', userId: 'u-amir', latitude: 35.7016, longitude: 51.4262, accuracyMeters: 100, speedMps: 0, confidence: 'medium', recordedAt: '2026-12-25T18:04:00Z' },
      { id: '3', userId: 'u-amir', latitude: 35.69939, longitude: 51.42665, accuracyMeters: 50, speedMps: 0, confidence: 'medium', recordedAt: '2026-12-25T18:08:00Z' },
    ];
    const timeline = reconstructPartnerTimeline(samples, [home], 'en');
    expect(timeline.filter((e) => e.type === 'trip')).toHaveLength(0);
    expect(timeline.some((e) => e.type === 'stay' && e.title === 'Home')).toBe(true);
  });

  it('trims leading/trailing stationary points so a 15m walk is not inflated to 45m', () => {
    const home: SavedPlace = {
      id: 'pl-home',
      name: 'Home',
      category: 'home',
      coordinates: { latitude: 35.6994, longitude: 51.4266 },
      radiusMeters: 120,
      color: '#F08A9D',
      monitoredPartnerId: 'u-amir',
      notifyArrival: true,
      notifyDeparture: true,
      createdAt: '2026-12-01T00:00:00Z',
    };
    const work: SavedPlace = {
      id: 'pl-work',
      name: 'Work',
      category: 'work',
      coordinates: { latitude: 35.69295, longitude: 51.42225 },
      radiusMeters: 120,
      color: '#F08A9D',
      monitoredPartnerId: 'u-amir',
      notifyArrival: true,
      notifyDeparture: true,
      createdAt: '2026-12-01T00:00:00Z',
    };
    const samples: ServerLocationItem[] = [
      // Waiting at Home 10 min before leaving
      { id: 'a', userId: 'u', latitude: 35.6994, longitude: 51.4266, accuracyMeters: 12, speedMps: 0, confidence: 'high', recordedAt: '2026-12-26T09:00:00Z' },
      { id: 'b', userId: 'u', latitude: 35.69938, longitude: 51.42659, accuracyMeters: 12, speedMps: 0, confidence: 'high', recordedAt: '2026-12-26T09:10:00Z' },
      // Actual 15-min walk
      { id: 'c', userId: 'u', latitude: 35.6975, longitude: 51.4252, accuracyMeters: 10, speedMps: 1.2, confidence: 'high', recordedAt: '2026-12-26T09:15:00Z' },
      { id: 'd', userId: 'u', latitude: 35.6952, longitude: 51.4239, accuracyMeters: 10, speedMps: 1.3, confidence: 'high', recordedAt: '2026-12-26T09:20:00Z' },
      { id: 'e', userId: 'u', latitude: 35.69295, longitude: 51.42225, accuracyMeters: 12, speedMps: 0.9, confidence: 'high', recordedAt: '2026-12-26T09:25:00Z' },
      // Sitting at Work 10 min after arriving
      { id: 'f', userId: 'u', latitude: 35.69296, longitude: 51.42224, accuracyMeters: 14, speedMps: 0, confidence: 'high', recordedAt: '2026-12-26T09:35:00Z' },
    ];
    const timeline = reconstructPartnerTimeline(samples, [home, work], 'en');
    const trip = timeline.find((e) => e.type === 'trip');
    expect(trip).toBeDefined();
    expect(trip!.originName).toBe('Home');
    expect(trip!.destinationName).toBe('Work');
    expect(trip!.durationMinutes).toBeLessThanOrEqual(20);
  });

  it('flags live suspicious teleport jump', () => {
    const res = isLiveSampleSuspicious(
      { latitude: 35.63156, longitude: 51.49226, timestampIso: '2026-12-26T18:19:50Z' },
      { latitude: 35.68001, longitude: 51.34319, accuracyMeters: 12, speedMps: 10.1, timestampIso: '2026-12-26T18:20:07Z' },
    );
    expect(res.suspicious).toBe(true);
  });

  it('preserves real Work -> 650m delivery -> Work round trip with good GPS', () => {
    const work: SavedPlace = {
      id: 'pl-work',
      name: 'Work',
      category: 'work',
      coordinates: { latitude: 35.69295, longitude: 51.42225 },
      radiusMeters: 120,
      color: '#F08A9D',
      monitoredPartnerId: 'u-amir',
      notifyArrival: true,
      notifyDeparture: true,
      createdAt: '2026-12-01T00:00:00Z',
    };
    const samples: ServerLocationItem[] = [
      { id: 'd1', userId: 'u-amir', latitude: 35.69295, longitude: 51.42225, accuracyMeters: 12, speedMps: 0.8, confidence: 'high', recordedAt: '2026-12-26T10:00:00Z' },
      { id: 'd2', userId: 'u-amir', latitude: 35.6960, longitude: 51.42225, accuracyMeters: 10, speedMps: 3.2, confidence: 'high', recordedAt: '2026-12-26T10:02:00Z' },
      { id: 'd3', userId: 'u-amir', latitude: 35.6989, longitude: 51.42225, accuracyMeters: 10, speedMps: 0.5, confidence: 'high', recordedAt: '2026-12-26T10:04:00Z' },
      { id: 'd4', userId: 'u-amir', latitude: 35.6958, longitude: 51.42225, accuracyMeters: 12, speedMps: 3.5, confidence: 'high', recordedAt: '2026-12-26T10:06:00Z' },
      { id: 'd5', userId: 'u-amir', latitude: 35.69295, longitude: 51.42225, accuracyMeters: 12, speedMps: 0.4, confidence: 'high', recordedAt: '2026-12-26T10:08:00Z' },
    ];
    const timeline = reconstructPartnerTimeline(samples, [work], 'en');
    const trip = timeline.find((e) => e.type === 'trip');
    expect(trip).toBeDefined();
    expect(trip!.distanceKm).toBeGreaterThan(1.0);
  });
});

describe('Alert deduplication and chat filtering', () => {
  it('excludes chat notifications and self check-ins, and collapses duplicates within 5m', () => {
    const raw: PairAlert[] = [
      { id: '1', category: 'status', title: 'AmirDLPZ', description: 'سلام داش', timestamp: '2026-12-26T10:00:00Z', isRead: false, severity: 'info' },
      { id: '2', category: 'check_in', title: 'You sent: Safe & sound', description: 'Delivered', timestamp: '2026-12-26T10:01:00Z', isRead: true, severity: 'info' },
      { id: '3', category: 'geofence', title: 'AmirDLPZ arrived at Work', description: 'Confirmed', timestamp: '2026-12-26T10:02:00Z', isRead: false, severity: 'info' },
      { id: '4', category: 'geofence', title: 'AmirDLPZ arrived at Work', description: 'Confirmed', timestamp: '2026-12-26T10:04:00Z', isRead: false, severity: 'info' },
      { id: '5', category: 'battery', title: "AmirDLPZ's battery is low", description: '15%', timestamp: '2026-12-26T11:00:00Z', isRead: false, severity: 'warning' },
    ];
    expect(isChatLikeAlert(raw[0], { partnerName: 'AmirDLPZ' })).toBe(true);
    expect(isChatLikeAlert(raw[1])).toBe(true);
    const cleaned = deduplicateAlerts(raw, { partnerName: 'AmirDLPZ', excludeChat: true });
    expect(cleaned).toHaveLength(2);
    expect(cleaned.map((a) => a.category)).toEqual(['battery', 'geofence']);
  });
});

describe('Sleep analytics — Dec 26 daytime main sleep regression', () => {
  it('treats long 11:35 -> 21:30 rest (588m, empty wakeTime) as main sleep & derives wakeHHmm from wakeAt', () => {
    const sessions: SleepSessionRecord[] = [
      {
        id: 'sleep-u-ali-1798272316051',
        userId: 'u-ali',
        dateKey: '2026-12-26',
        sleepStart: '11:35',
        wakeTime: '',
        sleepStartAt: '2026-12-26T08:05:16Z',
        wakeAt: '2026-12-26T18:00:00Z',
        durationMinutes: 588,
        isOngoing: false,
        confidenceNote: 'Estimated from screen-off & night-time inactivity',
        updatedAt: '2026-12-26T18:00:00Z',
      },
    ];
    const nights = analyzeSleepNights(sessions, 'u-ali');
    expect(nights).toHaveLength(1);
    expect(nights[0].selfMain).not.toBeNull();
    expect(nights[0].selfMain!.durationMinutes).toBe(588);
    expect(nights[0].selfMain!.isNap).toBe(false);
    expect(nights[0].selfMain!.isDaytimeSleep).toBe(true);
    expect(nights[0].selfMain!.wakeHHmm).not.toBe('');
    expect(nights[0].timelineMode).toBe('full24h');
    expect(get24hBarSegments(nights[0].selfMain).length).toBeGreaterThanOrEqual(1);
  });
});

describe('Love Note multi-text elements parser', () => {
  it('parses multiple draggable text elements and preserves legacy fallback', () => {
    const json = JSON.stringify([
      { id: 't1', text: 'Miss you', x: 0.3, y: 0.25, fontStyle: 'script', fontSize: 32, color: '#F08A9D', rotation: -5, align: 'center' },
      { id: 't2', text: 'Always', x: 0.7, y: 0.75, fontStyle: 'handwritten', fontSize: 26, color: '#F0C987', rotation: 6, align: 'center' },
    ]);
    const parsed = parseNoteElements(json);
    expect(parsed).toHaveLength(2);
    expect(parsed[0].fontStyle).toBe('script');
    expect(parsed[1].x).toBe(0.7);

    const legacy = parseNoteElements('', 'Hello love', 'love', '#FDECF0');
    expect(legacy).toHaveLength(1);
    expect(legacy[0].text).toBe('Hello love');
    expect(legacy[0].fontStyle).toBe('love');
  });
});

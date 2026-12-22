import { describe, expect, it } from 'vitest';
import {
  buildSmartSleepReport,
  classifyMovementFromSpeed,
  formatMovementWithSpeed,
  speedMpsToKmh,
} from '../src/features/device-status/sleepReport';
import { detectRecurringPartnerPlaces } from '../src/features/place-recognition/placeRecognition';
import { getTranslations } from '../src/i18n/translations';

describe('Phase 6 Place Recognition, Speed, Sleep & i18n', () => {
  it('detects recurring partner visits meeting thresholds and excludes saved places', () => {
    const visits = [
      {
        coordinates: { latitude: 35.7365, longitude: 51.3881 },
        arrivedAt: '2026-12-01T18:00:00Z',
        dwellMinutes: 45,
        confidence: 'high' as const,
      },
      {
        coordinates: { latitude: 35.7366, longitude: 51.3882 },
        arrivedAt: '2026-12-03T18:10:00Z',
        dwellMinutes: 50,
        confidence: 'high' as const,
      },
      {
        coordinates: { latitude: 35.7364, longitude: 51.388 },
        arrivedAt: '2026-12-05T18:05:00Z',
        dwellMinutes: 40,
        confidence: 'medium' as const,
      },
      {
        coordinates: { latitude: 35.7365, longitude: 51.3881 },
        arrivedAt: '2026-12-07T18:15:00Z',
        dwellMinutes: 55,
        confidence: 'high' as const,
      },
      {
        coordinates: { latitude: 35.7365, longitude: 51.3881 },
        arrivedAt: '2026-12-09T18:00:00Z',
        dwellMinutes: 60,
        confidence: 'high' as const,
      },
    ];

    const suggestions = detectRecurringPartnerPlaces(visits, []);
    expect(suggestions.length).toBe(1);
    expect(suggestions[0].visitCount).toBe(5);
    expect(suggestions[0].distinctDays).toBe(5);
  });

  it('classifies walking, running, cycling, driving and returns unknown for missing speed', () => {
    expect(speedMpsToKmh(10)).toBe(36);
    expect(classifyMovementFromSpeed(null)).toBe('unknown');
    expect(classifyMovementFromSpeed(undefined)).toBe('unknown');
    expect(classifyMovementFromSpeed(Number.NaN)).toBe('unknown');
    expect(classifyMovementFromSpeed(-2)).toBe('unknown');
    expect(classifyMovementFromSpeed(0)).toBe('stationary');
    expect(classifyMovementFromSpeed(1.4)).toBe('walking');
    expect(classifyMovementFromSpeed(3.2)).toBe('running');
    expect(classifyMovementFromSpeed(6.0)).toBe('cycling');
    expect(classifyMovementFromSpeed(12.0)).toBe('driving');
    expect(formatMovementWithSpeed('running', 3.2)).toBe('Running • 12 km/h');
  });

  it('builds Smart Sleep Report with honest estimation note', () => {
    const report = buildSmartSleepReport(450);
    expect(report.durationMinutes).toBe(450);
    expect(report.confidenceNote).toContain('Estimated');
  });

  it('provides complete English and Persian translations', () => {
    expect(getTranslations('en').tabs.map).toBe('Map');
    expect(getTranslations('fa').tabs.map).toBe('نقشه');
  });
});

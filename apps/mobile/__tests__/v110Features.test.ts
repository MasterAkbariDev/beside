import { describe, expect, it } from 'vitest';
import {
  parseDrawingJson,
  serializeDrawing,
  MAX_STROKES,
} from '../src/features/hub/drawingUtils';
import {
  formatIsoDate,
  parseIsoDate,
} from '../src/features/hub/dateUtils';
import { PARTNER_ONLINE_WINDOW_MS } from '../src/features/device-status/timing';
import { translateMovementStatus } from '../src/i18n/translations';
import { formatMovementWithSpeed } from '../src/features/device-status/sleepReport';
import {
  formatConfidenceLabel,
  formatPresentationLabel,
} from '../src/features/location-intelligence/quality';
import { formatTrackingStatus } from '../src/utils/format';

describe('v1.1.0 features & regressions', () => {
  it('validates drawing strokes and strips unsafe SVG path commands', () => {
    const valid = [
      { color: '#F08A9D', width: 4, d: 'M10 10Q20 30 40 20L80 50' },
      { color: 'javascript:alert(1)', width: 4, d: 'M0 0L1 1' },
      { color: '#FFFFFF', width: 3, d: 'M0 0 <script>' },
      { color: '#72D6B0', width: 99, d: 'M0 0L10 10' },
    ];
    const parsed = parseDrawingJson(JSON.stringify(valid));
    expect(parsed).toHaveLength(1);
    expect(parsed[0].color).toBe('#F08A9D');
    expect(serializeDrawing(parsed)).toContain('M10 10');
    expect(serializeDrawing([])).toBe('');
  });

  it('caps drawing strokes to MAX_STROKES', () => {
    const many = Array.from({ length: MAX_STROKES + 25 }, () => ({
      color: '#F08A9D',
      width: 3,
      d: 'M1 1L2 2',
    }));
    const serialized = serializeDrawing(many);
    expect(parseDrawingJson(serialized)).toHaveLength(MAX_STROKES);
  });

  it('formats and parses ISO dates with day clamping', () => {
    expect(formatIsoDate(2026, 0, 5)).toBe('2026-01-05');
    expect(parseIsoDate('2026-02-31')).toEqual({ year: 2026, monthIdx: 1, day: 28 });
    expect(parseIsoDate('2024-02-29')).toEqual({ year: 2024, monthIdx: 1, day: 29 });
  });

  it('uses a 20-minute online window to match the 12-minute Doze heartbeat', () => {
    expect(PARTNER_ONLINE_WINDOW_MS).toBe(20 * 60_000);
  });

  it('removes user-facing "Unavailable" labels across status formatters', () => {
    expect(translateMovementStatus('unknown', 'en')).not.toMatch(/unavailable/i);
    expect(translateMovementStatus('unknown', 'fa')).not.toBe('نامشخص');
    expect(formatMovementWithSpeed('unknown', null)).not.toMatch(/unavailable/i);
    expect(formatConfidenceLabel('unavailable')).not.toMatch(/unavailable/i);
    expect(formatPresentationLabel('unavailable')).not.toMatch(/unavailable/i);
    expect(formatTrackingStatus('location_unavailable').label).not.toMatch(/unavailable/i);
    expect(formatTrackingStatus('precise_unavailable').label).not.toMatch(/unavailable/i);
    expect(formatTrackingStatus('tracking_unavailable').label).not.toMatch(/unavailable/i);
  });
});

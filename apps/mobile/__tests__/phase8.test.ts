import { describe, expect, it } from 'vitest';
import {
  estimatePartnerContext,
  evaluateDeviceStatusTransitions,
} from '../src/features/device-status/deviceStatusEngine';
import { formatCompactTime } from '../src/utils/format';
import { fontForLang } from '../src/i18n/translations';
import { MOCK_PARTNER } from '../src/data/mockData';

describe('Phase 8 Device Status, Smart Context & Formatting', () => {
  it('estimates Likely Sleeping during night hours when stationary and idle', () => {
    const sleepingPartner = {
      ...MOCK_PARTNER,
      movementStatus: 'stationary' as const,
      currentPlaceName: 'Home',
    };
    const est = estimatePartnerContext(sleepingPartner, 2, 120);
    expect(est.kind).toBe('sleeping');
    expect(est.label).toBe('Likely Sleeping • At Home');
  });

  it('estimates Working when at Work place during workday hours', () => {
    const workingPartner = {
      ...MOCK_PARTNER,
      movementStatus: 'stationary' as const,
      currentPlaceName: 'Design Studio',
    };
    const est = estimatePartnerContext(workingPartner, 14, 10);
    expect(est.kind).toBe('working');
    expect(est.label).toContain('Working at Design Studio');
  });

  it('generates low battery and tracking-resumed alerts on transitions', () => {
    const alerts = evaluateDeviceStatusTransitions(
      { batteryPercent: 25, isCharging: false, trackingStatus: 'device_offline' },
      { batteryPercent: 18, isCharging: false, trackingStatus: 'sharing_active' },
      'Sara',
    );
    expect(alerts.length).toBe(2);
    expect(alerts[0].category).toBe('battery');
    expect(alerts[1].title).toContain('Tracking resumed');
  });

  it('formats compact relative time and selects Vazirmatn for Persian', () => {
    const now = 1_700_000_100_000;
    expect(formatCompactTime(new Date(now - 33_000).toISOString(), now)).toBe('33s');
    expect(formatCompactTime(new Date(now - 240_000).toISOString(), now)).toBe('4m');
    expect(fontForLang('fa', 'bold')).toBe('Vazirmatn_700Bold');
    expect(fontForLang('en', 'bold')).toBe('Inter_700Bold');
  });

  it('never reports walking or driving when location is unavailable or stale', () => {
    const stalePartner = {
      ...MOCK_PARTNER,
      isOnline: true,
      movementStatus: 'driving' as const,
      currentPlaceName: null,
      lastUpdatedAt: new Date().toISOString(),
      location: {
        ...MOCK_PARTNER.location,
        timestamp: new Date(Date.now() - 10 * 60_000).toISOString(),
      },
    };
    expect(estimatePartnerContext(stalePartner, 14, 5).kind).not.toBe('moving');

    const unavailablePartner = {
      ...stalePartner,
      movementStatus: 'walking' as const,
      location: {
        ...MOCK_PARTNER.location,
        confidence: 'unavailable' as const,
        presentationState: 'unavailable' as const,
        timestamp: '',
      },
    };
    expect(estimatePartnerContext(unavailablePartner, 14, 5).kind).not.toBe('moving');
  });
});

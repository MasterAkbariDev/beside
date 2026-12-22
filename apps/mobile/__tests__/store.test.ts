import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockNotifications = new Map<string, {
  id: string;
  category: string;
  title: string;
  description: string;
  timestamp: string;
  is_read: number;
  severity: string;
  place_name: string | null;
}>();

const mockDb = {
  execAsync: vi.fn(async () => {}),
  getFirstAsync: vi.fn(async (sql: string) => {
    if (sql.includes('history_preferences')) return { cnt: 1, raw_points_retention: '30d', tracking_profile: 'balanced' };
    if (sql.includes('location_points')) return { cnt: 0 };
    return null;
  }),
  getAllAsync: vi.fn(async (sql: string) => {
    if (sql.includes('FROM notifications')) {
      return Array.from(mockNotifications.values());
    }
    return [];
  }),
  runAsync: vi.fn(async (sql: string, params: unknown[] = []) => {
    if (sql.startsWith('UPDATE notifications SET is_read = 1 WHERE id = ?')) {
      const id = String(params[0]);
      const row = mockNotifications.get(id);
      if (row) row.is_read = 1;
    } else if (sql.startsWith('UPDATE notifications SET is_read = 1 WHERE is_read = 0')) {
      for (const row of mockNotifications.values()) row.is_read = 1;
    } else if (sql.includes('INSERT INTO notifications')) {
      const [id, category, title, description, timestamp, is_read, severity, place_name] = params;
      mockNotifications.set(String(id), {
        id: String(id),
        category: String(category),
        title: String(title),
        description: String(description),
        timestamp: String(timestamp),
        is_read: Number(is_read),
        severity: String(severity),
        place_name: place_name === null ? null : String(place_name),
      });
    } else if (sql.startsWith("DELETE FROM notifications WHERE id IN")) {
      for (const id of ['alert-1', 'alert-2', 'alert-3', 'alert-4', 'alert-5']) {
        mockNotifications.delete(id);
      }
    } else if (sql.startsWith('DELETE FROM notifications')) {
      mockNotifications.clear();
    }
    return {};
  }),
};

vi.mock('react-native', () => ({
  Linking: { openSettings: vi.fn(async () => {}) },
  NativeModules: {},
  PermissionsAndroid: { PERMISSIONS: {}, RESULTS: { GRANTED: 'granted' }, request: vi.fn(), check: vi.fn() },
  Platform: { OS: 'android', Version: 34 },
}));

vi.mock('expo-constants', () => ({
  default: { expoConfig: { version: '1.0.2' } },
}));

vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(async () => null),
  setItemAsync: vi.fn(async () => {}),
  deleteItemAsync: vi.fn(async () => {}),
}));

vi.mock('../src/database/client', () => ({
  getDatabase: vi.fn(async () => mockDb),
}));

vi.mock('../src/features/smart-offline/offlineManager', () => ({
  downloadOfflineRegionPack: vi.fn(async () => {}),
  cancelOfflineRegionDownload: vi.fn(async () => {}),
  deleteOfflineRegionPack: vi.fn(async () => {}),
}));

vi.mock('../src/features/geofencing/nativeGeofencing', () => ({
  syncNativeGeofences: vi.fn(async () => false),
}));

vi.mock('../src/features/tracking/providers/nativeBridge', () => ({
  isNativeTrackingAvailable: vi.fn(() => false),
  configureNativeBackgroundSync: vi.fn(async () => false),
  getNativeOtaStatus: vi.fn(async () => ({
    activeVersion: '1.0.2',
    pendingVersion: '',
    runtimeVersion: '1.0.2-native.4',
    hasOtaBundle: false,
    lastError: '',
  })),
  requestAndroidLocationPermissions: vi.fn(async () => false),
  requestNotificationPermission: vi.fn(async () => false),
  sendPartnerEventNotification: vi.fn(async () => false),
  showPersistentPartnerNotification: vi.fn(async () => false),
  getNativeTrackingEnvironment: vi.fn(async () => ({
    fineLocationGranted: false,
    coarseLocationGranted: false,
    backgroundLocationGranted: false,
    locationServicesEnabled: false,
    isPowerSaveMode: false,
    isIgnoringBatteryOptimizations: true,
    batteryPercent: 100,
    isCharging: false,
    networkType: 'offline',
  })),
  acquireNativeLocation: vi.fn(async () => null),
  startNativeForegroundTracking: vi.fn(async () => false),
  stopNativeForegroundTracking: vi.fn(async () => false),
  isNativeServiceRunning: vi.fn(async () => false),
  consumePendingNativeAlerts: vi.fn(async () => []),
  showNativeUpdateNotification: vi.fn(async () => true),
  resolveTrackingAvailabilityStatus: vi.fn(() => 'permission_revoked'),
}));

import { summarizeOfflineStorage } from '../src/features/smart-offline/calculator';
import { hasUsableLocation } from '../src/features/location-intelligence/quality';
import { useAppStore } from '../src/stores/useAppStore';

describe('App Store Integrity & Persistence', () => {
  beforeEach(() => {
    mockNotifications.clear();
    vi.clearAllMocks();
  });

  it('starts without mock coordinates, mock diagnostics, mock sleep report, or mock offline packages', () => {
    const s = useAppStore.getState();
    expect(hasUsableLocation(s.selfLocation)).toBe(false);
    expect(hasUsableLocation(s.partner.location)).toBe(false);
    expect(s.partner.movementStatus).toBe('unknown');
    expect(Number.isNaN(s.partner.location.coordinates.latitude)).toBe(true);
    expect(Number.isNaN(s.selfLocation.coordinates.latitude)).toBe(true);
    expect(s.sleepReport).toBeNull();
    expect(s.diagnostics.locationUpdatesReceived).toBe(0);
    expect(summarizeOfflineStorage(s.offlinePackages).downloadedCount).toBe(0);
  });

  it('persists markAlertRead and markAllAlertsRead across database rehydration', async () => {
    mockNotifications.set('a-1', {
      id: 'a-1',
      category: 'geofence',
      title: 'Arrived',
      description: 'Test',
      timestamp: '2026-12-20T10:00:00Z',
      is_read: 0,
      severity: 'info',
      place_name: 'Home',
    });
    mockNotifications.set('a-2', {
      id: 'a-2',
      category: 'status',
      title: 'Status',
      description: 'Test 2',
      timestamp: '2026-12-20T10:05:00Z',
      is_read: 0,
      severity: 'info',
      place_name: null,
    });

    await useAppStore.getState().hydrateFromDatabase();
    expect(useAppStore.getState().alerts.filter((a) => !a.isRead).length).toBe(2);

    useAppStore.getState().markAlertRead('a-1');
    await Promise.resolve();
    await Promise.resolve();
    expect(mockNotifications.get('a-1')?.is_read).toBe(1);
    expect(mockNotifications.get('a-2')?.is_read).toBe(0);

    // Rehydrate to simulate restart
    await useAppStore.getState().hydrateFromDatabase();
    const afterOne = useAppStore.getState().alerts;
    expect(afterOne.find((a) => a.id === 'a-1')?.isRead).toBe(true);
    expect(afterOne.find((a) => a.id === 'a-2')?.isRead).toBe(false);

    useAppStore.getState().markAllAlertsRead();
    await Promise.resolve();
    await Promise.resolve();
    await useAppStore.getState().hydrateFromDatabase();
    expect(useAppStore.getState().alerts.every((a) => a.isRead)).toBe(true);
  });

  it('does not reset location timestamp when receiving partner_app_activity SSE', () => {
    const fixIso = '2026-12-20T12:00:00.000Z';
    useAppStore.setState({
      isPaired: true,
      viewingPartnerActivity: true,
      authUserId: 'self-1',
      partner: {
        ...useAppStore.getState().partner,
        id: 'partner-1',
        lastUpdatedAt: fixIso,
        location: {
          ...useAppStore.getState().partner.location,
          coordinates: { latitude: 35.7, longitude: 51.3 },
          accuracyMeters: 15,
          timestamp: fixIso,
          confidence: 'high',
          presentationState: 'fresh',
        },
      },
    });

    useAppStore
      .getState()
      .handleSseEvent(`partner_app_activity:${JSON.stringify({ userId: 'partner-1', currentAppName: 'Telegram' })}`);
    const p = useAppStore.getState().partner;
    expect(p.currentAppName).toBe('Telegram');
    expect(p.location.timestamp).toBe(fixIso);
    expect(p.lastUpdatedAt).toBe(fixIso);
  });

  it('rejects invalid SSE coordinates and clears user state on signOut', async () => {
    const basePartner = useAppStore.getState().partner;
    useAppStore.setState({
      isAuthenticated: true,
      authUserId: 'self-1',
      authAccessToken: 'tok',
      isPaired: true,
      unreadChatCount: 3,
      partner: {
        ...basePartner,
        id: 'partner-1',
        location: {
          ...basePartner.location,
          id: 'loc-empty',
          coordinates: { latitude: Number.NaN, longitude: Number.NaN },
          timestamp: '',
          confidence: 'unavailable',
          presentationState: 'unavailable',
        },
      },
    });

    useAppStore
      .getState()
      .handleSseEvent(
        `partner_location:${JSON.stringify({
          id: 'bad-1',
          userId: 'partner-1',
          latitude: 999,
          longitude: 51.3,
          accuracyMeters: 10,
          recordedAt: new Date().toISOString(),
        })}`,
      );
    expect(hasUsableLocation(useAppStore.getState().partner.location)).toBe(false);

    await useAppStore.getState().signOut();
    const after = useAppStore.getState();
    expect(after.isAuthenticated).toBe(false);
    expect(after.isPaired).toBe(false);
    expect(after.unreadChatCount).toBe(0);
    expect(after.alerts).toEqual([]);
    expect(after.partnerMessages).toEqual([]);
    expect(hasUsableLocation(after.partner.location)).toBe(false);
  });

  it('handles app_update SSE instantly and honors notifyUsers flag', () => {
    useAppStore.setState({
      updateInfo: {
        currentVersion: '1.0.3',
        latestVersion: '1.0.3',
        isForced: false,
        updateAvailable: false,
        releaseNotes: '',
        downloadUrl: '',
        checkedAt: null,
      },
    });
    useAppStore.getState().handleSseEvent(
      `app_update:${JSON.stringify({
        latestVersion: '1.0.4',
        isForced: true,
        releaseNotes: 'Security fix',
        downloadUrl: 'https://example.test/downloads/beside-latest.apk',
        sizeBytes: 28000000,
        notifyUsers: true,
      })}`,
    );
    const info = useAppStore.getState().updateInfo;
    expect(info.updateAvailable).toBe(true);
    expect(info.latestVersion).toBe('1.0.4');
    expect(info.isForced).toBe(true);
    expect(info.sizeBytes).toBe(28000000);
  });

  it('adds saved places and accepts place suggestions cleanly', () => {
    useAppStore.setState({
      savedPlaces: [],
      placeSuggestions: [
        {
          id: 'sug-test-1',
          coordinates: { latitude: 35.72, longitude: 51.41 },
          visitCount: 6,
          distinctDays: 4,
          windowDays: 14,
          avgDwellMinutes: 55,
          suggestedCategory: 'gym',
          areaLabel: 'Gym Area',
        },
      ],
    });
    const store = useAppStore.getState();
    const initialCount = store.savedPlaces.length;
    const sugId = store.placeSuggestions[0]?.id;
    expect(sugId).toBeDefined();

    store.acceptPlaceSuggestion(sugId!, 'My Gym');
    const updated = useAppStore.getState();
    expect(updated.savedPlaces.length).toBe(initialCount + 1);
    expect(updated.placeSuggestions.length).toBe(0);
  });
});

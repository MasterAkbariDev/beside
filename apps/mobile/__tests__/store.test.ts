import { describe, expect, it, vi } from 'vitest';

vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(async () => null),
  setItemAsync: vi.fn(async () => {}),
  deleteItemAsync: vi.fn(async () => {}),
}));

vi.mock('../src/database/client', () => ({
  getDatabase: vi.fn(async () => {
    throw new Error('SQLite mocked in unit test');
  }),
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
  requestAndroidLocationPermissions: vi.fn(async () => false),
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
  resolveTrackingAvailabilityStatus: vi.fn(() => 'permission_revoked'),
}));

import { summarizeOfflineStorage } from '../src/features/smart-offline/calculator';
import { useAppStore } from '../src/stores/useAppStore';

describe('Smart Offline & App Store', () => {
  it('summarizes downloaded vs suggested offline packages accurately', () => {
    const packages = useAppStore.getState().offlinePackages;
    const summary = summarizeOfflineStorage(packages);
    expect(summary.downloadedCount).toBe(1);
    expect(summary.suggestedCount).toBe(3);
    expect(summary.totalDownloadedMb).toBe(42.6);
  });

  it('adds saved places and accepts place suggestions cleanly', () => {
    useAppStore.setState({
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

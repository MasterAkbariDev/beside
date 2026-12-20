import { Linking, NativeModules, PermissionsAndroid, Platform } from 'react-native';
import {
  NetworkType,
  TrackingAvailabilityStatus,
} from '../../../types/domain';

export interface NativeTrackingEnvironment {
  fineLocationGranted: boolean;
  coarseLocationGranted: boolean;
  backgroundLocationGranted: boolean;
  locationServicesEnabled: boolean;
  isPowerSaveMode: boolean;
  isIgnoringBatteryOptimizations: boolean;
  notificationsEnabled?: boolean;
  batteryPercent: number;
  isCharging: boolean;
  networkType: NetworkType;
  carrierName?: string;
  wifiSsid?: string;
  signalStrengthLevel?: number;
  isPhoneActive?: boolean;
  lastPhoneActivityAt?: string;
  isLikelySleeping?: boolean;
  sleepStartedAt?: string;
  currentAppName?: string;
  usageStatsGranted?: boolean;
}

export interface NativeLocationReading {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  speedMps: number;
  headingDeg: number;
  provider: 'gnss' | 'fused' | 'wifi' | 'cell';
  timestampMs: number;
  isMock: boolean;
  acquisitionTimeMs: number;
}

interface BesideNativeModuleShape {
  getTrackingEnvironment: () => Promise<NativeTrackingEnvironment>;
  requestCurrentLocation: (
    priority: 'high' | 'balanced' | 'low_power',
  ) => Promise<NativeLocationReading>;
  startForegroundTracking: () => Promise<boolean>;
  stopForegroundTracking: () => Promise<boolean>;
  configureBackgroundSync?: (
    serverBaseUrl: string,
    accessToken: string,
    refreshToken: string,
    userId: string,
    language: string,
    savedPlacesJson: string,
    trackingProfile: string,
    enabled: boolean,
  ) => Promise<boolean>;
  openAppSettings?: () => Promise<boolean>;
  openLocationSettings?: () => Promise<boolean>;
  openBatteryOptimizationSettings?: () => Promise<boolean>;
  openUsageAccessSettings?: () => Promise<boolean>;
  showPersistentPartnerNotification?: (
    title: string,
    statusText: string,
    batteryText: string,
    netText: string,
    timeText: string,
    isCharging: boolean,
    isOnline: boolean,
  ) => Promise<boolean>;
  sendPartnerEventNotification?: (title: string, body: string) => Promise<boolean>;
  copyToClipboard?: (text: string) => Promise<boolean>;
  openInAppStreetView?: (lat: number, lon: number) => Promise<boolean>;
  getOtaStatus?: () => Promise<NativeOtaStatus>;
  confirmOtaBoot?: () => Promise<boolean>;
  downloadAndApplyOta?: (
    bundleUrl: string,
    version: string,
    runtimeVersion: string,
    expectedSha256: string,
  ) => Promise<{ ok: boolean; message: string }>;
  rollbackOtaBundle?: () => Promise<boolean>;
  restartApp?: () => Promise<boolean>;
}

const nativeModule: BesideNativeModuleShape | undefined =
  NativeModules?.BesideTrackingModule;

export function isNativeTrackingAvailable(): boolean {
  return Platform.OS === 'android' && Boolean(nativeModule);
}

export async function requestAndroidLocationPermissions(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  const fine = await PermissionsAndroid.request(
    PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
  );
  if (fine !== PermissionsAndroid.RESULTS.GRANTED) {
    return false;
  }
  if (Platform.Version >= 29) {
    await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.ACCESS_BACKGROUND_LOCATION,
    );
  }
  // Carrier name works without READ_PHONE_STATE; do not prompt scary Call Management permission.
  return true;
}

export async function getNativeTrackingEnvironment(): Promise<NativeTrackingEnvironment> {
  if (nativeModule) {
    return nativeModule.getTrackingEnvironment();
  }
  return {
    fineLocationGranted: false,
    coarseLocationGranted: false,
    backgroundLocationGranted: false,
    locationServicesEnabled: false,
    isPowerSaveMode: false,
    isIgnoringBatteryOptimizations: true,
    batteryPercent: 100,
    isCharging: false,
    networkType: 'offline',
    carrierName: '',
    wifiSsid: '',
    isPhoneActive: true,
  };
}

export async function configureNativeBackgroundSync(params: {
  serverBaseUrl: string;
  accessToken: string;
  refreshToken: string;
  userId: string;
  language: string;
  savedPlacesJson: string;
  trackingProfile: string;
  enabled: boolean;
}): Promise<boolean> {
  if (!nativeModule?.configureBackgroundSync) return false;
  return nativeModule.configureBackgroundSync(
    params.serverBaseUrl,
    params.accessToken,
    params.refreshToken,
    params.userId,
    params.language,
    params.savedPlacesJson,
    params.trackingProfile,
    params.enabled,
  );
}

export async function acquireNativeLocation(
  priority: 'high' | 'balanced' | 'low_power',
): Promise<NativeLocationReading | null> {
  if (!nativeModule) return null;
  return nativeModule.requestCurrentLocation(priority);
}

export async function startNativeForegroundTracking(): Promise<boolean> {
  if (!nativeModule) return false;
  return nativeModule.startForegroundTracking();
}

export async function stopNativeForegroundTracking(): Promise<boolean> {
  if (!nativeModule) return false;
  return nativeModule.stopForegroundTracking();
}

export async function openDeviceAppSettings(): Promise<void> {
  if (nativeModule?.openAppSettings) {
    await nativeModule.openAppSettings();
  } else {
    await Linking.openSettings();
  }
}

export async function openDeviceLocationSettings(): Promise<void> {
  if (nativeModule?.openLocationSettings) {
    await nativeModule.openLocationSettings();
  } else {
    await Linking.openSettings();
  }
}

export async function openDeviceBatterySettings(): Promise<void> {
  if (nativeModule?.openBatteryOptimizationSettings) {
    await nativeModule.openBatteryOptimizationSettings();
  } else {
    await Linking.openSettings();
  }
}

export async function showPersistentPartnerNotification(
  title: string,
  statusText: string,
  batteryText: string,
  netText: string,
  timeText: string,
  isCharging: boolean,
  isOnline: boolean,
): Promise<boolean> {
  if (nativeModule?.showPersistentPartnerNotification) {
    return nativeModule.showPersistentPartnerNotification(
      title,
      statusText,
      batteryText,
      netText,
      timeText,
      isCharging,
      isOnline,
    );
  }
  return false;
}

export async function sendPartnerEventNotification(
  title: string,
  body: string,
): Promise<boolean> {
  if (nativeModule?.sendPartnerEventNotification) {
    return nativeModule.sendPartnerEventNotification(title, body);
  }
  return false;
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (nativeModule?.copyToClipboard) {
    return nativeModule.copyToClipboard(text);
  }
  return false;
}

export async function openInAppStreetView(
  lat: number,
  lon: number,
): Promise<boolean> {
  if (nativeModule?.openInAppStreetView) {
    return nativeModule.openInAppStreetView(lat, lon);
  }
  return false;
}

export async function requestNotificationPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  const apiLevel =
    typeof Platform.Version === 'number'
      ? Platform.Version
      : Number(Platform.Version);
  if (!Number.isNaN(apiLevel) && apiLevel < 33) return true;
  const perm = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;
  if (!perm) return true;
  try {
    const already = await PermissionsAndroid.check(perm);
    if (already) return true;
    const result = await PermissionsAndroid.request(perm);
    return result === PermissionsAndroid.RESULTS.GRANTED;
  } catch {
    return false;
  }
}

/**
 * Maps OS environment flags to an honest, non-misleading TrackingAvailabilityStatus.
 */
export function resolveTrackingAvailabilityStatus(
  env: NativeTrackingEnvironment,
): TrackingAvailabilityStatus {
  if (!env.fineLocationGranted && !env.coarseLocationGranted) {
    return 'permission_revoked';
  }
  if (!env.locationServicesEnabled) {
    return 'location_services_disabled';
  }
  if (!env.fineLocationGranted && env.coarseLocationGranted) {
    return 'precise_unavailable';
  }
  if (env.isPowerSaveMode || !env.backgroundLocationGranted) {
    return 'background_restricted';
  }
  if (env.networkType === 'offline') {
    return 'device_offline';
  }
  return 'sharing_active';
}


export interface NativeOtaStatus {
  activeVersion: string;
  pendingVersion: string;
  runtimeVersion: string;
  hasOtaBundle: boolean;
  lastError: string;
}

export async function getNativeOtaStatus(): Promise<NativeOtaStatus> {
  if (Platform.OS !== 'android' || !nativeModule?.getOtaStatus) {
    return {
      activeVersion: '1.0.0',
      pendingVersion: '',
      runtimeVersion: '1.0.0',
      hasOtaBundle: false,
      lastError: '',
    };
  }
  try {
    return await nativeModule.getOtaStatus();
  } catch {
    return {
      activeVersion: '1.0.0',
      pendingVersion: '',
      runtimeVersion: '1.0.0',
      hasOtaBundle: false,
      lastError: '',
    };
  }
}

export async function confirmNativeOtaBoot(): Promise<void> {
  if (Platform.OS !== 'android' || !nativeModule?.confirmOtaBoot) return;
  try {
    await nativeModule.confirmOtaBoot();
  } catch {
    // non-fatal
  }
}

export async function downloadAndApplyNativeOta(
  bundleUrl: string,
  version: string,
  runtimeVersion: string,
  expectedSha256: string,
): Promise<{ ok: boolean; message: string }> {
  if (Platform.OS !== 'android' || !nativeModule?.downloadAndApplyOta) {
    return { ok: false, message: 'OTA updates require the native Android build.' };
  }
  try {
    return await nativeModule.downloadAndApplyOta(
      bundleUrl,
      version,
      runtimeVersion,
      expectedSha256,
    );
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : 'OTA install failed.' };
  }
}

export async function rollbackNativeOtaBundle(): Promise<boolean> {
  if (Platform.OS !== 'android' || !nativeModule?.rollbackOtaBundle) return false;
  try {
    return Boolean(await nativeModule.rollbackOtaBundle());
  } catch {
    return false;
  }
}

export async function restartNativeApp(): Promise<void> {
  if (Platform.OS !== 'android' || !nativeModule?.restartApp) return;
  try {
    await nativeModule.restartApp();
  } catch {
    // non-fatal
  }
}

export async function openUsageAccessSettings(): Promise<boolean> {
  if (Platform.OS !== 'android' || !nativeModule?.openUsageAccessSettings) return false;
  try {
    return Boolean(await nativeModule.openUsageAccessSettings());
  } catch {
    return false;
  }
}

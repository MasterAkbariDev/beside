import { DeviceEventEmitter, Linking, NativeModules, PermissionsAndroid, Platform } from 'react-native';
import appConfig from '../../../../app.json';
import {
  NetworkType,
  TrackingAvailabilityStatus,
} from '../../../types/domain';

export interface NativeTrackingEnvironment {
  fineLocationGranted: boolean;
  coarseLocationGranted: boolean;
  backgroundLocationGranted: boolean;
  activityRecognitionGranted?: boolean;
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
  isServiceRunning?: () => Promise<boolean>;
  consumePendingNativeAlerts?: () => Promise<Array<{
    id: string;
    category: string;
    title: string;
    description: string;
    timestamp: string;
  }>>;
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
  registerActivityReceivers?: () => Promise<boolean>;
  showPersistentPartnerNotification?: (
    title: string,
    statusText: string,
    batteryText: string,
    netText: string,
    timeText: string,
    isCharging: boolean,
    isOnline: boolean,
    networkType?: string,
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
  downloadAndInstallApk?: (
    downloadUrl: string,
    version: string,
    expectedSha256: string,
    expectedSizeBytes: number,
  ) => Promise<boolean>;
  cancelApkDownload?: () => Promise<boolean>;
  clearCachedApk?: () => Promise<boolean>;
  canRequestPackageInstalls?: () => Promise<boolean>;
  openInstallPermissionSettings?: () => Promise<boolean>;
  installApkAtPath?: (filePath: string) => Promise<{ ok: boolean; message: string }>;
  getApkDownloadState?: () => Promise<ApkUpdateProgressEvent>;
  showUpdateNotification?: (
    version: string,
    notes: string,
    isForced: boolean,
  ) => Promise<boolean>;
  setTrackingPolicy?: (
    movingIntervalMs: number,
    stationaryIntervalMs: number,
    lowBatteryIntervalMs: number,
  ) => Promise<boolean>;
  setWidgetMeta?: (
    stickyNote: string,
    togetherState: string,
    distanceText: string,
  ) => Promise<boolean>;
  setWidgetBundle?: (payloadJson: string) => Promise<boolean>;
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
    // Optional motion activity permission powers accurate STILL/WALKING/RUNNING/DRIVING transitions.
    if (PermissionsAndroid.PERMISSIONS.ACTIVITY_RECOGNITION) {
      await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.ACTIVITY_RECOGNITION,
      ).catch(() => {});
    }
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

export async function setNativeTrackingPolicy(params: {
  movingIntervalMs: number;
  stationaryIntervalMs: number;
  lowBatteryIntervalMs: number;
}): Promise<boolean> {
  if (Platform.OS !== 'android' || !nativeModule?.setTrackingPolicy) return false;
  try {
    return await nativeModule.setTrackingPolicy(
      params.movingIntervalMs,
      params.stationaryIntervalMs,
      params.lowBatteryIntervalMs,
    );
  } catch {
    return false;
  }
}

export async function setNativeWidgetMeta(params: {
  stickyNote: string;
  togetherState: string;
  distanceText: string;
}): Promise<boolean> {
  if (Platform.OS !== 'android' || !nativeModule?.setWidgetMeta) return false;
  try {
    return await nativeModule.setWidgetMeta(
      params.stickyNote,
      params.togetherState,
      params.distanceText,
    );
  } catch {
    return false;
  }
}

export async function setNativeWidgetBundle(payload: {
  partnerName: string;
  partnerInitials?: string;
  partnerOnline?: boolean;
  movementStatus?: string;
  placeName?: string;
  selfName?: string;
  selfInitials?: string;
  selfMoodEmoji?: string;
  selfMoodText?: string;
  batteryPercent?: number;
  isCharging?: boolean;
  networkType?: string;
  wifiSsid?: string;
  moodEmoji: string;
  moodText: string;
  moodUpdatedAt?: string;
  noteText: string;
  noteFont: string;
  noteColor: string;
  noteDrawingJson?: string;
  noteAuthorIsSelf?: boolean;
  noteAuthorName?: string;
  noteAuthorInitials?: string;
  noteUpdatedAt?: string;
  togetherState: string;
  distanceText: string;
  partnerLat?: number;
  partnerLon?: number;
  partnerAccuracyM?: number;
  isApprox?: boolean;
  countdowns: Array<{ id: string; title: string; targetAt: string; emoji: string; repeat?: string }>;
  checklist: Array<{ id: string; text: string; completed: boolean }>;
  messages: Array<{ id: string; sender: string; text: string; timestamp: string; isSelf?: boolean }>;
}): Promise<boolean> {
  if (Platform.OS !== 'android' || !nativeModule?.setWidgetBundle) return false;
  try {
    return await nativeModule.setWidgetBundle(JSON.stringify(payload));
  } catch {
    return false;
  }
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

export async function isNativeServiceRunning(): Promise<boolean> {
  if (Platform.OS !== 'android' || !nativeModule?.isServiceRunning) return false;
  try {
    return Boolean(await nativeModule.isServiceRunning());
  } catch {
    return false;
  }
}

export interface PendingNativeAlert {
  id: string;
  category: string;
  title: string;
  description: string;
  timestamp: string;
}

export async function consumePendingNativeAlerts(): Promise<PendingNativeAlert[]> {
  if (Platform.OS !== 'android' || !nativeModule?.consumePendingNativeAlerts) return [];
  try {
    const items = await nativeModule.consumePendingNativeAlerts();
    return Array.isArray(items) ? items : [];
  } catch {
    return [];
  }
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
  networkType = '',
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
      networkType,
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

export async function requestActivityRecognitionPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  if (Platform.Version < 29) return true;
  const perm = PermissionsAndroid.PERMISSIONS.ACTIVITY_RECOGNITION;
  if (!perm) return true;
  try {
    const already = await PermissionsAndroid.check(perm);
    if (already) {
      nativeModule?.registerActivityReceivers?.().catch(() => {});
      return true;
    }
    const result = await PermissionsAndroid.request(perm);
    const granted = result === PermissionsAndroid.RESULTS.GRANTED;
    if (granted) {
      nativeModule?.registerActivityReceivers?.().catch(() => {});
    }
    return granted;
  } catch {
    return false;
  }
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
  const fallbackVer = appConfig.expo?.version ?? 'unknown';
  const fallbackCode = appConfig.expo?.android?.versionCode ?? 0;
  const fallbackRuntime = fallbackCode ? `${fallbackVer}-native.${fallbackCode}` : fallbackVer;
  if (Platform.OS !== 'android' || !nativeModule?.getOtaStatus) {
    return {
      activeVersion: fallbackVer,
      pendingVersion: '',
      runtimeVersion: fallbackRuntime,
      hasOtaBundle: false,
      lastError: '',
    };
  }
  try {
    return await nativeModule.getOtaStatus();
  } catch {
    return {
      activeVersion: fallbackVer,
      pendingVersion: '',
      runtimeVersion: fallbackRuntime,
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

export type ApkUpdateState =
  | 'idle'
  | 'connecting'
  | 'downloading'
  | 'reconnecting'
  | 'verifying'
  | 'permission_required'
  | 'ready_to_install'
  | 'installing'
  | 'cancelled'
  | 'error';

export interface ApkUpdateProgressEvent {
  state: ApkUpdateState;
  downloadedBytes: number;
  totalBytes: number;
  speedBytesPerSec: number;
  etaSeconds: number;
  attempt: number;
  message: string;
  filePath: string;
  version: string;
}

export async function startNativeApkUpdate(params: {
  downloadUrl: string;
  version: string;
  expectedSha256?: string;
  expectedSizeBytes?: number;
}): Promise<boolean> {
  if (Platform.OS !== 'android' || !nativeModule?.downloadAndInstallApk) return false;
  return Boolean(
    await nativeModule.downloadAndInstallApk(
      params.downloadUrl,
      params.version,
      params.expectedSha256 ?? '',
      params.expectedSizeBytes ?? 0,
    ),
  );
}

export async function cancelNativeApkUpdate(): Promise<void> {
  if (Platform.OS !== 'android' || !nativeModule?.cancelApkDownload) return;
  try {
    await nativeModule.cancelApkDownload();
  } catch {
    // ignore
  }
}

export async function clearNativeCachedApk(): Promise<void> {
  if (Platform.OS !== 'android' || !nativeModule?.clearCachedApk) return;
  try {
    await nativeModule.clearCachedApk();
  } catch {
    // ignore
  }
}

export async function canInstallUnknownApps(): Promise<boolean> {
  if (Platform.OS !== 'android' || !nativeModule?.canRequestPackageInstalls) return false;
  try {
    return Boolean(await nativeModule.canRequestPackageInstalls());
  } catch {
    return false;
  }
}

export async function openInstallUnknownAppsSettings(): Promise<boolean> {
  if (Platform.OS !== 'android' || !nativeModule?.openInstallPermissionSettings) return false;
  try {
    return Boolean(await nativeModule.openInstallPermissionSettings());
  } catch {
    return false;
  }
}

export async function installNativeApkAtPath(filePath: string): Promise<{ ok: boolean; message: string }> {
  if (Platform.OS !== 'android' || !nativeModule?.installApkAtPath) {
    return { ok: false, message: 'In-app APK install requires Android native build.' };
  }
  try {
    return await nativeModule.installApkAtPath(filePath);
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : 'Failed to launch installer.' };
  }
}

export async function getNativeApkDownloadState(): Promise<ApkUpdateProgressEvent | null> {
  if (Platform.OS !== 'android' || !nativeModule?.getApkDownloadState) return null;
  try {
    return await nativeModule.getApkDownloadState();
  } catch {
    return null;
  }
}

export async function showNativeUpdateNotification(
  version: string,
  notes: string,
  isForced: boolean,
): Promise<boolean> {
  if (Platform.OS !== 'android' || !nativeModule?.showUpdateNotification) return false;
  try {
    return Boolean(await nativeModule.showUpdateNotification(version, notes, isForced));
  } catch {
    return false;
  }
}

export function subscribeApkUpdateProgress(
  listener: (event: ApkUpdateProgressEvent) => void,
): () => void {
  if (Platform.OS !== 'android') return () => {};
  const sub = DeviceEventEmitter.addListener('BesideApkUpdateProgress', listener);
  return () => sub.remove();
}

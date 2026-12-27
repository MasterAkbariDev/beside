import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import appConfig from '../../app.json';
import { create } from 'zustand';
import {
  AppUpdateInfo,
  HistoryRetention,
  LocationPresentationState,
  LocationSample,
  OfflineRegionPackage,
  PairAlert,
  PartnerMessage,
  PartnerProfile,
  PlaceSuggestion,
  SavedPlace,
  SelfProfile,
  SleepReportSummary,
  SleepSessionRecord,
  TimelineEntry,
  TrackingAvailabilityStatus,
  TrackingDiagnosticsSnapshot,
  TrackingProfile,
} from '../types/domain';
import {
  clearUserData,
  deletePlace,
  deleteQueuedLocations,
  getLocationQueueStats,
  insertLocationPoint,
  insertPartnerMessage,
  listMapPackages,
  listNotifications,
  listPartnerMessages,
  listPendingLocationQueue,
  listPlaces,
  listTimelineForDate,
  loadPreferences,
  markAllNotificationsRead,
  markNotificationRead,
  markQueuedLocationsFailed,
  pruneExpiredLocationPoints,
  savePreferences,
  seedInitialDataIfEmpty,
  upsertMapPackage,
  upsertNotification,
  upsertPlace,
} from '../database/repository';
import {
  cancelOfflineRegionDownload,
  deleteOfflineRegionPack,
  downloadOfflineRegionPack,
} from '../features/smart-offline/offlineManager';
import { syncNativeGeofences } from '../features/geofencing/nativeGeofencing';
import { evaluatePartnerPresence, PartnerPresenceState } from '../features/geofencing/partnerPresence';
import {
  evaluateTogetherPresence,
  isWithinQuietHours,
  TogetherPresenceSnapshot,
  TogetherState,
  translateTogetherState,
} from '../features/geofencing/togetherPresence';
import { evaluateTrackingPolicy } from '../features/tracking/policy';
import { AppLanguage, translateMovementStatus } from '../i18n/translations';
import { PARTNER_ONLINE_WINDOW_MS } from '../features/device-status/timing';
import { TrackingEngine } from '../features/tracking/engine/TrackingEngine';
import {
  configureNativeBackgroundSync,
  consumePendingNativeAlerts,
  getNativeOtaStatus,
  getNativeTrackingEnvironment,
  isNativeServiceRunning,
  isNativeTrackingAvailable,
  NativeTrackingEnvironment,
  requestAndroidLocationPermissions,
  requestNotificationPermission,
  sendPartnerEventNotification,
  setNativeTrackingPolicy,
  setNativeWidgetBundle,
  setNativeWidgetMeta,
  showNativeUpdateNotification,
  showPersistentPartnerNotification,
} from '../features/tracking/providers/nativeBridge';
import {
  apiDeletePlace,
  apiGetHistoryPage,
  apiGetPairingStatus,
  apiGetPrivacySettings,
  apiGetProximity,
  apiGetStickyNote,
  apiListChecklist,
  apiListCountdowns,
  apiListMessagesPage,
  apiListPlaces,
  apiListSleep,
  apiRefreshToken,
  apiSyncLocations,
  apiPostMessage,
  apiUnpair,
  apiUpdateProfile,
  apiUpdateStatus,
  apiUpsertPlace,
  apiUpsertSleep,
  ChecklistItem,
  CountdownItem,
  ServerLocationItem,
  StickyNoteData,
} from '../services/apiClient';
import { deduplicateAlerts, isChatLikeAlert } from '../features/alerts/alertFilters';
import { isLiveSampleSuspicious } from '../features/location-intelligence/gpsSanitizer';
import { formatCompactTime, formatLocalDateKey } from '../utils/format';
import { compareSemVer } from '../utils/semver';
import {
  computeLocationPresentationState,
  hasUsableLocation,
  haversineDistanceMeters,
  isValidCoordinates,
  LOCATION_FRESH_MS,
  MOVEMENT_FRESH_MS,
  shouldForceStationaryRefresh,
} from '../features/location-intelligence/quality';
import { classifyMovementFromSpeed } from '../features/device-status/sleepReport';
import { getDatabase } from '../database/client';
import { SqliteExecutor } from '../database/migrations';
import {
  enrichTimelineStreetNames,
  reconstructPartnerTimeline,
} from '../features/journey-history/partnerTimeline';

function pushPersistentPartnerBanner(state: {
  language: AppLanguage;
  isPaired: boolean;
  partner: PartnerProfile;
}) {
  const isFa = state.language === 'fa';
  if (!state.isPaired) {
    showPersistentPartnerNotification(
      isFa ? 'کنارت • آماده اتصال' : 'Beside • Ready to Pair',
      isFa ? 'برای اتصال با همسفر خود ضربه بزنید' : 'Tap to connect with your partner',
      '—',
      isFa ? 'آماده' : 'Ready',
      isFa ? 'آفلاین' : 'Waiting',
      false,
      false,
      'offline',
    ).catch(() => { });
    return;
  }
  const p = state.partner;
  const baseGen =
    p.networkType === '4.5g'
      ? '4.5G'
      : p.networkType === '5g'
        ? '5G'
        : p.networkType === '4g'
          ? '4G'
          : p.networkType === '3g'
            ? '3G'
            : isFa
              ? 'موبایل'
              : 'Mobile';
  const netLabel = !p.isOnline || p.networkType === 'offline'
    ? isFa
      ? 'آفلاین'
      : 'Offline'
    : p.networkType === 'wifi'
      ? p.wifiSsid
        ? `Wi-Fi • ${p.wifiSsid}`
        : isFa
          ? 'وای‌فای'
          : 'Wi-Fi'
      : p.carrierName
        ? `${baseGen} • ${p.carrierName}`
        : baseGen;
  const hasLoc = hasUsableLocation(p.location);
  const locAgeMs = hasLoc ? Date.now() - Date.parse(p.location.timestamp) : Infinity;
  const moveLabel =
    hasLoc && locAgeMs <= MOVEMENT_FRESH_MS
      ? translateMovementStatus(p.movementStatus, state.language)
      : isFa
        ? 'نامشخص'
        : 'Unknown';
  const placeOrMove = p.isLikelySleeping
    ? p.currentPlaceName
      ? isFa
        ? `در خواب • ${p.currentPlaceName}`
        : `Sleeping • ${p.currentPlaceName}`
      : isFa
        ? 'احتمالاً در خواب'
        : 'Likely Sleeping'
    : p.currentPlaceName
      ? isFa
        ? `در ${p.currentPlaceName}`
        : `At ${p.currentPlaceName}`
      : moveLabel;
  const batteryText = !p.lastSeenAt && !p.lastUpdatedAt
    ? '—'
    : `${p.batteryPercent}%${p.isCharging ? ' ⚡' : ''}`;
  const timeText = hasLoc
    ? formatCompactTime(p.location.timestamp, Date.now(), state.language)
    : p.lastSeenAt
      ? formatCompactTime(p.lastSeenAt, Date.now(), state.language)
      : '—';
  showPersistentPartnerNotification(
    p.name,
    placeOrMove,
    batteryText,
    netLabel,
    timeText,
    p.isCharging,
    p.isOnline,
    p.isOnline ? p.networkType : 'offline',
  ).catch(() => { });
}


let partnerPresenceState: PartnerPresenceState | null = null;

function updatePartnerPresence(location: {
  userId: string;
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  confidence: string;
  recordedAt: string;
}) {
  const state = useAppStore.getState();
  const result = evaluatePartnerPresence({
    previous: partnerPresenceState,
    partnerId: location.userId,
    coordinates: { latitude: location.latitude, longitude: location.longitude },
    accuracyMeters: location.accuracyMeters,
    confidence: location.confidence,
    recordedAt: location.recordedAt,
    places: state.savedPlaces,
    nowMs: Date.now(),
  });
  partnerPresenceState = result.state;
  if (!result.event) return;
  const { type, place } = result.event;
  const isFa = state.language === 'fa';
  const title = type === 'arrival'
    ? isFa ? `${state.partner.name} به ${place.name} رسید` : `${state.partner.name} arrived at ${place.name}`
    : isFa ? `${state.partner.name} از ${place.name} خارج شد` : `${state.partner.name} left ${place.name}`;
  const body = type === 'arrival'
    ? isFa ? 'موقعیت همسفر تایید شد.' : 'Confirmed via location update.'
    : isFa ? 'حرکت همسفر ثبت شد.' : 'Departure detected via location update.';
  const alert: PairAlert = {
    id: `alert-${type}-${Date.now()}`, category: 'geofence', title, description: body,
    timestamp: new Date().toISOString(), isRead: false, severity: 'info',
  };
  useAppStore.setState((s) => ({ alerts: [alert, ...s.alerts] }));
  getDatabase().then((db) => upsertNotification(db as unknown as SqliteExecutor, alert)).catch(() => { });
  const quiet = isWithinQuietHours(state.quietStart, state.quietEnd);
  if (!isNativeTrackingAvailable() && !quiet) sendPartnerEventNotification(title, body).catch(() => { });
}

let togetherPresenceState: TogetherPresenceSnapshot | null = null;

function notifyIfNotQuiet(title: string, body: string) {
  const st = useAppStore.getState();
  if (!isWithinQuietHours(st.quietStart, st.quietEnd)) {
    sendPartnerEventNotification(title, body).catch(() => { });
  }
}

function updateTogetherAndWidget() {
  const st = useAppStore.getState();
  const res = evaluateTogetherPresence({
    previous: togetherPresenceState,
    selfLocation: st.selfLocation,
    partnerLocation: st.partner.location,
    partnerOnline: st.partner.isOnline,
    partnerSharingPaused: st.partner.trackingStatus === 'sharing_paused',
    proximityRadiusMeters: st.proximityRadiusMeters,
    nowMs: Date.now(),
  });
  togetherPresenceState = res.snapshot;
  useAppStore.setState({
    togetherState: res.snapshot.state,
    togetherDistanceMeters: res.snapshot.distanceMeters,
  });
  const distText = res.snapshot.distanceMeters !== null
    ? res.snapshot.distanceMeters < 1000
      ? `${res.snapshot.distanceMeters} m`
      : `${(res.snapshot.distanceMeters / 1000).toFixed(1)} km`
    : '';
  setNativeWidgetMeta({
    stickyNote: st.stickyNote?.text ?? '',
    togetherState: translateTogetherState(res.snapshot.state, st.language),
    distanceText: distText,
  }).catch(() => { });
  const pHasLoc = hasUsableLocation(st.partner.location);
  const recentMsgs = st.partnerMessages
    .filter((m) => m.sender !== 'system' && m.kind !== 'system')
    .slice()
    .sort((a, b) => (Date.parse(a.timestamp) || 0) - (Date.parse(b.timestamp) || 0))
    .slice(-5)
    .map((m) => ({
      id: m.id,
      sender: m.sender === 'self' ? st.selfProfile.name : st.partner.name,
      text: m.text,
      timestamp: m.timestamp,
      isSelf: m.sender === 'self',
    }));
  const noteUpdatedBy = st.stickyNote?.updatedBy ?? '';
  const noteAuthorIsSelf = Boolean(noteUpdatedBy && st.authUserId && noteUpdatedBy === st.authUserId);
  const noteAuthorName = noteAuthorIsSelf ? (st.selfProfile.name || 'You') : (st.partner.name || 'Partner');
  const noteAuthorInitials = noteAuthorIsSelf
    ? (st.selfProfile.initials || (st.selfProfile.name || 'Y').slice(0, 1).toUpperCase())
    : (st.partner.initials || (st.partner.name || 'P').slice(0, 1).toUpperCase());
  setNativeWidgetBundle({
    partnerName: st.partner.name,
    partnerInitials: st.partner.initials,
    partnerOnline: st.partner.isOnline,
    movementStatus: st.partner.isLikelySleeping
      ? 'Resting'
      : st.partner.movementStatus !== 'unknown'
        ? st.partner.movementStatus.charAt(0).toUpperCase() + st.partner.movementStatus.slice(1)
        : st.partner.isOnline
          ? 'Still'
          : 'Standing by',
    placeName: st.partner.currentPlaceName ?? '',
    selfName: st.selfProfile.name,
    selfInitials: st.selfProfile.initials || (st.selfProfile.name || 'Y').slice(0, 1).toUpperCase(),
    selfMoodEmoji: st.selfProfile.moodEmoji ?? '',
    selfMoodText: st.selfProfile.moodText ?? '',
    batteryPercent: st.partner.batteryPercent,
    isCharging: st.partner.isCharging,
    networkType: st.partner.networkType,
    wifiSsid: st.partner.wifiSsid,
    moodEmoji: st.partner.moodEmoji ?? '',
    moodText: st.partner.moodText ?? '',
    moodUpdatedAt: st.partner.moodExpiresAt ?? '',
    noteText: st.stickyNote?.text ?? '',
    noteFont: st.stickyNote?.fontStyle ?? 'modern',
    noteColor: st.stickyNote?.themeColor ?? 'rose',
    noteDrawingJson: st.stickyNote?.drawingJson ?? '',
    noteAuthorIsSelf,
    noteAuthorName,
    noteAuthorInitials,
    noteUpdatedAt: st.stickyNote?.updatedAt ?? '',
    togetherState: translateTogetherState(res.snapshot.state, st.language),
    distanceText: distText,
    partnerLat: pHasLoc ? st.partner.location.coordinates.latitude : undefined,
    partnerLon: pHasLoc ? st.partner.location.coordinates.longitude : undefined,
    partnerAccuracyM: pHasLoc ? st.partner.location.accuracyMeters : undefined,
    isApprox: st.partner.privacyMode === 'bubble',
    countdowns: st.countdowns.slice(0, 8).map((c) => ({
      id: c.id,
      title: c.title,
      targetAt: c.targetAt,
      emoji: c.emoji,
      repeat: c.repeat === 'yearly' ? 'yearly' : 'none',
    })),
    checklist: st.checklist.slice(0, 10).map((c) => ({
      id: c.id,
      text: c.text,
      completed: c.completed,
    })),
    messages: recentMsgs,
  }).catch(() => { });
  if (res.proximityAlertFired && st.proximityEnabled && st.isPaired) {
    const isFa = st.language === 'fa';
    const title = isFa
      ? `${st.partner.name} نزدیک شماست`
      : `${st.partner.name} is nearby`;
    const body = isFa
      ? `فاصله شما حدود ${distText || `${st.proximityRadiusMeters} m`} است.`
      : `Within your ${st.proximityRadiusMeters} m proximity circle.`;
    const alert: PairAlert = {
      id: `alert-prox-${Date.now()}`,
      category: 'geofence',
      title,
      description: body,
      timestamp: new Date().toISOString(),
      isRead: false,
      severity: 'info',
    };
    useAppStore.setState((s) => ({ alerts: [alert, ...s.alerts] }));
    getDatabase().then((db) => upsertNotification(db as unknown as SqliteExecutor, alert)).catch(() => { });
    notifyIfNotQuiet(title, body);
  }
}

function pushPolicyIntervals(profile: TrackingProfile) {
  const moving = evaluateTrackingPolicy({
    profile,
    isMoving: true,
    batteryPercent: 80,
    isCharging: false,
    isOnline: true,
    nearGeofence: false,
  });
  const stationary = evaluateTrackingPolicy({
    profile,
    isMoving: false,
    batteryPercent: 80,
    isCharging: false,
    isOnline: true,
    nearGeofence: false,
  });
  const lowBat = evaluateTrackingPolicy({
    profile,
    isMoving: true,
    batteryPercent: 15,
    isCharging: false,
    isOnline: true,
    nearGeofence: false,
  });
  setNativeTrackingPolicy({
    movingIntervalMs: moving.targetIntervalSec * 1000,
    stationaryIntervalMs: stationary.targetIntervalSec * 1000,
    lowBatteryIntervalMs: lowBat.targetIntervalSec * 1000,
  }).catch(() => { });
}

function syncNativeBackgroundConfig(state: {
  serverBaseUrl: string;
  authAccessToken: string | null;
  authRefreshToken: string | null;
  authUserId: string | null;
  language: AppLanguage;
  trackingProfile: TrackingProfile;
  savedPlaces: SavedPlace[];
  isAuthenticated: boolean;
}) {
  if (!state.isAuthenticated || !state.authAccessToken || !state.authUserId) {
    configureNativeBackgroundSync({
      serverBaseUrl: state.serverBaseUrl,
      accessToken: '',
      refreshToken: '',
      userId: '',
      language: state.language,
      savedPlacesJson: '[]',
      trackingProfile: state.trackingProfile,
      enabled: false,
    }).catch(() => { });
    return;
  }
  const compactPlaces = state.savedPlaces.map((pl) => ({
    id: pl.id,
    name: pl.name,
    latitude: pl.coordinates.latitude,
    longitude: pl.coordinates.longitude,
    radiusMeters: pl.radiusMeters,
    notifyArrival: pl.notifyArrival,
    notifyDeparture: pl.notifyDeparture,
  }));
  configureNativeBackgroundSync({
    serverBaseUrl: state.serverBaseUrl,
    accessToken: state.authAccessToken,
    refreshToken: state.authRefreshToken ?? '',
    userId: state.authUserId,
    language: state.language,
    savedPlacesJson: JSON.stringify(compactPlaces),
    trackingProfile: state.trackingProfile,
    enabled: true,
  }).catch(() => { });
  pushPolicyIntervals(state.trackingProfile);
}

function isDuplicateSavedPlace(
  existing: SavedPlace[],
  name: string,
  coordinates: { latitude: number; longitude: number },
): boolean {
  const normalized = name.trim().toLowerCase();
  return existing.some(
    (p) =>
      p.name.trim().toLowerCase() === normalized ||
      haversineDistanceMeters(p.coordinates, coordinates) < 60,
  );
}

interface AppState {
  selfLocation: LocationSample;
  viewingPartnerActivity: boolean;
  setPartnerActivityViewing: (viewing: boolean) => void;
  selfProfile: SelfProfile;
  isPaired: boolean;
  partner: PartnerProfile;
  savedPlaces: SavedPlace[];
  placeSuggestions: PlaceSuggestion[];
  timelineEntries: TimelineEntry[];
  alerts: PairAlert[];
  offlinePackages: OfflineRegionPackage[];
  diagnostics: TrackingDiagnosticsSnapshot;
  partnerMessages: PartnerMessage[];
  hasMoreMessages: boolean;
  messagesNextBefore: string | null;
  loadingOlderMessages: boolean;
  partnerHistoryRaw: ServerLocationItem[];
  hasMoreHistory: boolean;
  historyNextBefore: string | null;
  loadingOlderHistory: boolean;
  sleepReport: SleepReportSummary | null;
  sleepSessions: SleepSessionRecord[];
  trackingEnv: NativeTrackingEnvironment | null;
  updateInfo: AppUpdateInfo;
  serverBaseUrl: string;

  isAuthenticated: boolean;
  authChecked: boolean;
  permissionsOnboarded: boolean;
  authUserId: string | null;
  authAccessToken: string | null;
  authRefreshToken: string | null;
  authEmail: string | null;
  unreadChatCount: number;
  language: AppLanguage;
  trackingProfile: TrackingProfile;
  autoBatterySaverEnabled: boolean;
  historyRetention: HistoryRetention;
  showOfflineOverlay: boolean;
  showQualitySimulation: boolean;
  safetyDeadlineActive: boolean;
  safetyRequestPending: boolean;
  dbReady: boolean;
  selfTrackingStatus: TrackingAvailabilityStatus;
  foregroundTrackingActive: boolean;
  partnerStatusPopup: string | null;
  dismissPartnerStatusPopup: () => void;

  togetherState: TogetherState;
  togetherDistanceMeters: number | null;
  privacyMode: 'exact' | 'bubble';
  privacyRadiusM: number;
  quietStart: string;
  quietEnd: string;
  sharingPaused: boolean;
  proximityEnabled: boolean;
  proximityRadiusMeters: number;
  stickyNote: StickyNoteData | null;
  countdowns: CountdownItem[];
  checklist: ChecklistItem[];
  lastSuccessfulSyncAt: string | null;
  lastSyncError: string | null;
  pendingQueueCount: number;
  oldestQueuedAt: string | null;
  setPrivacyLocal: (patch: {
    privacyMode?: 'exact' | 'bubble';
    privacyRadiusM?: number;
    quietStart?: string;
    quietEnd?: string;
    sharingPaused?: boolean;
  }) => void;
  setProximityLocal: (patch: { enabled?: boolean; radiusMeters?: number }) => void;
  setCoupleHubData: (patch: {
    stickyNote?: StickyNoteData | null;
    countdowns?: CountdownItem[];
    checklist?: ChecklistItem[];
  }) => void;
  refreshCoupleHub: () => Promise<void>;

  setLanguage: (lang: AppLanguage) => void;
  setAuthSession: (session: {
    userId: string;
    accessToken: string;
    refreshToken: string;
    email: string;
  }) => Promise<void>;
  signOut: () => Promise<void>;
  markChatRead: () => void;
  markAlertRead: (alertId: string) => void;
  setAutoBatterySaverEnabled: (enabled: boolean) => void;
  updateSelfProfile: (patch: Partial<SelfProfile>) => void;
  unpairPartner: () => void;
  refreshTrackingEnvironment: () => Promise<void>;
  checkForUpdates: () => Promise<void>;
  setServerBaseUrl: (url: string) => void;
  hydrateFromDatabase: () => Promise<void>;
  sampleNativeLocation: (force?: boolean) => Promise<void>;
  toggleForegroundTracking: () => Promise<void>;
  requestLocationPermissions: () => Promise<boolean>;
  requestNotifications: () => Promise<boolean>;
  completePermissionsOnboarding: () => void;
  syncCloudOnce: () => Promise<void>;
  handleSseEvent: (rawData: string) => void;
  setTrackingProfile: (profile: TrackingProfile) => void;
  setHistoryRetention: (retention: HistoryRetention) => void;
  toggleOfflineOverlay: () => void;
  simulatePartnerQuality: (
    presentationState: LocationPresentationState,
    trackingStatus: TrackingAvailabilityStatus,
    accuracyMeters: number,
  ) => void;
  addSavedPlace: (place: Omit<SavedPlace, 'id' | 'createdAt'>) => void;
  updatePlaceRadius: (id: string, radiusMeters: number) => void;
  updateSavedPlace: (place: SavedPlace) => void;
  deleteSavedPlace: (placeId: string) => void;
  acceptPlaceSuggestion: (suggestionId: string, name: string) => void;
  dismissPlaceSuggestion: (suggestionId: string) => void;
  sendPartnerMessage: (text: string, kind?: PartnerMessage['kind']) => void;
  sendQuickCheckIn: (message: string) => void;
  loadOlderMessages: () => Promise<void>;
  loadOlderHistory: () => Promise<void>;
  logSleepSession: (payload: {
    dateKey: string;
    sleepStart: string;
    wakeTime: string;
    sleepStartAt: string;
    wakeAt: string;
    durationMinutes: number;
    confidenceNote?: string;
  }) => Promise<boolean>;
  acceptSafetyRequest: () => void;
  snoozeSafetyRequest: () => void;
  toggleSafetyDeadline: () => void;
  markAllAlertsRead: () => void;
  startOfflineDownload: (packageId: string) => void;
  cancelOfflineDownload: (packageId: string) => void;
  deleteOfflinePackage: (packageId: string) => void;
}

const trackingEngine = new TrackingEngine({
  persistSample: async (sample, isOutlier) => {
    try {
      const db = (await getDatabase()) as unknown as SqliteExecutor;
      await insertLocationPoint(db, 'self', sample, isOutlier);
    } catch {
      // Ignore if SQLite unavailable in unit tests
    }
  },
});

const APP_VERSION = Constants.expoConfig?.version ?? appConfig.expo?.version ?? '1.0.0';

const DEFAULT_SERVER_URL = (process.env.EXPO_PUBLIC_API_URL ?? '').trim().replace(/\/+$/, '');

const IS_DEV_MODE = typeof __DEV__ !== 'undefined' && __DEV__;

const EMPTY_SELF_LOCATION: LocationSample = {
  id: 'unavailable',
  coordinates: { latitude: Number.NaN, longitude: Number.NaN },
  accuracyMeters: 0,
  timestamp: '',
  provider: 'fused',
  speedMps: null,
  headingDeg: null,
  confidence: 'unavailable',
  presentationState: 'unavailable',
  isFiltered: false,
};

const EMPTY_DIAGNOSTICS: TrackingDiagnosticsSnapshot = {
  locationRequestsPerHour: 0,
  locationUpdatesReceived: 0,
  averageAccuracyMeters: 0,
  lastAcquisitionTimeMs: 0,
  backgroundInterruptions: 0,
  pendingSyncRecords: 0,
  networkRequestsLastHour: 0,
  rejectedOutliersCount: 0,
  estimatedBatteryImpactPercentPerHour: 0,
  activePolicyIntervalSec: 0,
  activeState: 'stationary',
};

const EMPTY_PARTNER: PartnerProfile = {
  id: 'partner-unpaired',
  name: 'Partner',
  initials: 'P',
  avatarId: 'kitty',
  avatarColor: '#F08A9D',
  isOnline: false,
  lastUpdatedAt: '',
  lastSeenAt: '',
  location: {
    id: 'loc-empty',
    coordinates: { latitude: Number.NaN, longitude: Number.NaN },
    accuracyMeters: 0,
    timestamp: '',
    provider: 'fused',
    speedMps: null,
    headingDeg: null,
    confidence: 'unavailable',
    presentationState: 'unavailable',
    isFiltered: true,
  },
  currentPlaceName: null,
  batteryPercent: 0,
  isCharging: false,
  networkType: 'offline',
  movementStatus: 'unknown',
  trackingStatus: 'location_unavailable',
  etaMinutes: null,
  etaDistanceKm: null,
  etaDestinationName: null,
  lastCheckIn: null,
};

let partnerActivityExpiry: ReturnType<typeof setTimeout> | undefined;
let timelineEnrichGen = 0;
let lastHistoryEtag: string | undefined;
let lastHistoryEtagKey = '';

function locationFromUpdate(loc: {
  id?: string;
  latitude?: number;
  longitude?: number;
  accuracyMeters?: number;
  speedMps?: number | null;
  confidence?: string;
  recordedAt?: string;
}): LocationSample | null {
  if (
    !loc.id ||
    typeof loc.latitude !== 'number' ||
    typeof loc.longitude !== 'number' ||
    typeof loc.accuracyMeters !== 'number' ||
    !loc.recordedAt
  ) {
    return null;
  }
  const coords = { latitude: loc.latitude, longitude: loc.longitude };
  const ts = Date.parse(loc.recordedAt);
  if (!isValidCoordinates(coords) || !Number.isFinite(ts) || !Number.isFinite(loc.accuracyMeters) || loc.accuracyMeters < 0) {
    return null;
  }
  const normalizedIso = new Date(ts).toISOString();
  return {
    id: loc.id,
    coordinates: coords,
    accuracyMeters: loc.accuracyMeters,
    speedMps: typeof loc.speedMps === 'number' && Number.isFinite(loc.speedMps) && loc.speedMps >= 0 ? loc.speedMps : null,
    headingDeg: null,
    provider: 'fused',
    timestamp: normalizedIso,
    confidence: loc.confidence === 'high' || loc.confidence === 'low' ? loc.confidence : 'medium',
    presentationState: computeLocationPresentationState(normalizedIso, true, loc.accuracyMeters),
    isFiltered: false,
  };
}

export const useAppStore = create<AppState>((set, get) => ({
  selfLocation: EMPTY_SELF_LOCATION,
  viewingPartnerActivity: false,
  setPartnerActivityViewing: (viewing) => {
    if (partnerActivityExpiry) clearTimeout(partnerActivityExpiry);
    set((s) => ({
      viewingPartnerActivity: viewing,
      partner: { ...s.partner, currentAppName: '' },
    }));
  },
  selfProfile: { name: 'Me', initials: 'ME', avatarId: 'fox' },
  isPaired: false,
  partner: EMPTY_PARTNER,
  savedPlaces: [],
  placeSuggestions: [],
  timelineEntries: [],
  alerts: [],
  offlinePackages: [],
  diagnostics: EMPTY_DIAGNOSTICS,
  partnerMessages: [],
  hasMoreMessages: false,
  messagesNextBefore: null,
  loadingOlderMessages: false,
  partnerHistoryRaw: [],
  hasMoreHistory: false,
  historyNextBefore: null,
  loadingOlderHistory: false,
  sleepReport: null,
  sleepSessions: [],
  trackingEnv: null,
  serverBaseUrl: DEFAULT_SERVER_URL,
  updateInfo: {
    currentVersion: APP_VERSION,
    latestVersion: APP_VERSION,
    isForced: false,
    updateAvailable: false,
    releaseNotes: 'You are on the latest Beside release.',
    downloadUrl: DEFAULT_SERVER_URL ? `${DEFAULT_SERVER_URL}/downloads/beside-latest.apk` : '',
    checkedAt: null,
  },

  isAuthenticated: false,
  authChecked: false,
  permissionsOnboarded: false,
  authUserId: null,
  authAccessToken: null,
  authRefreshToken: null,
  authEmail: null,
  unreadChatCount: 0,
  language: 'en',
  trackingProfile: 'balanced',
  autoBatterySaverEnabled: true,
  historyRetention: '30d',
  showOfflineOverlay: false,
  showQualitySimulation: false,
  safetyDeadlineActive: false,
  safetyRequestPending: false,
  dbReady: false,
  selfTrackingStatus: 'sharing_active',
  foregroundTrackingActive: false,
  partnerStatusPopup: null,
  dismissPartnerStatusPopup: () => set({ partnerStatusPopup: null }),

  togetherState: 'unknown',
  togetherDistanceMeters: null,
  privacyMode: 'exact',
  privacyRadiusM: 1500,
  quietStart: '',
  quietEnd: '',
  sharingPaused: false,
  proximityEnabled: true,
  proximityRadiusMeters: 500,
  stickyNote: null,
  countdowns: [],
  checklist: [],
  lastSuccessfulSyncAt: null,
  lastSyncError: null,
  pendingQueueCount: 0,
  oldestQueuedAt: null,
  setPrivacyLocal: (patch) => set((s) => ({ ...s, ...patch })),
  setProximityLocal: (patch) =>
    set((s) => ({
      proximityEnabled: patch.enabled ?? s.proximityEnabled,
      proximityRadiusMeters: patch.radiusMeters ?? s.proximityRadiusMeters,
    })),
  setCoupleHubData: (patch) => {
    set((s) => ({ ...s, ...patch }));
    updateTogetherAndWidget();
  },
  refreshCoupleHub: async () => {
    const st = get();
    if (!st.isAuthenticated || !st.authAccessToken || !st.serverBaseUrl) return;
    try {
      const [priv, prox, note, cds, chk] = await Promise.all([
        apiGetPrivacySettings(st.serverBaseUrl, st.authAccessToken),
        apiGetProximity(st.serverBaseUrl, st.authAccessToken),
        st.isPaired ? apiGetStickyNote(st.serverBaseUrl, st.authAccessToken) : Promise.resolve(null),
        st.isPaired ? apiListCountdowns(st.serverBaseUrl, st.authAccessToken) : Promise.resolve([]),
        st.isPaired ? apiListChecklist(st.serverBaseUrl, st.authAccessToken) : Promise.resolve([]),
      ]);
      if (priv) {
        set({
          privacyMode: priv.privacyMode,
          privacyRadiusM: priv.privacyRadiusM,
          quietStart: priv.quietStart,
          quietEnd: priv.quietEnd,
          sharingPaused: priv.sharingPaused,
        });
      }
      if (prox) {
        set({
          proximityEnabled: prox.enabled,
          proximityRadiusMeters: prox.radiusMeters,
        });
      }
      if (st.isPaired) {
        set({ stickyNote: note, countdowns: cds, checklist: chk });
      }
      updateTogetherAndWidget();
    } catch {
      // Ignore transient offline error
    }
  },

  setLanguage: (language) => {
    set({ language });
    pushPersistentPartnerBanner(get());
    syncNativeBackgroundConfig(get());
  },
  setAuthSession: async (session) => {
    let prevUserId: string | null = get().authUserId;
    try {
      if (!prevUserId) {
        prevUserId = await SecureStore.getItemAsync('beside_last_auth_user_id');
      }
    } catch {
      // Ignore outside native runtime
    }
    const switchingAccounts = Boolean(session.userId && prevUserId !== session.userId);
    if (switchingAccounts) {
      if (partnerActivityExpiry) clearTimeout(partnerActivityExpiry);
      timelineEnrichGen += 1;
    lastHistoryEtag = undefined;
    lastHistoryEtagKey = '';
      partnerPresenceState = null;
      togetherPresenceState = null;
      set({
        isPaired: false,
        partner: EMPTY_PARTNER,
        selfLocation: EMPTY_SELF_LOCATION,
        savedPlaces: [],
        placeSuggestions: [],
        timelineEntries: [],
        alerts: [],
        partnerMessages: [],
        sleepSessions: [],
        unreadChatCount: 0,
        viewingPartnerActivity: false,
        partnerStatusPopup: null,
        diagnostics: EMPTY_DIAGNOSTICS,
        togetherState: 'unknown',
        togetherDistanceMeters: null,
        stickyNote: null,
        countdowns: [],
        checklist: [],
        privacyMode: 'exact',
        sharingPaused: false,
        quietStart: '',
        quietEnd: '',
        lastSuccessfulSyncAt: null,
        lastSyncError: null,
        pendingQueueCount: 0,
        oldestQueuedAt: null,
      });
      try {
        const db = (await getDatabase()) as unknown as SqliteExecutor;
        await clearUserData(db);
      } catch {
        // Ignore if SQLite unavailable in unit tests
      }
      try {
        await SecureStore.deleteItemAsync('beside_last_read_message_id');
      } catch {
        // Ignore outside native runtime
      }
    }
    set({
      isAuthenticated: true,
      authUserId: session.userId,
      authAccessToken: session.accessToken,
      authRefreshToken: session.refreshToken,
      authEmail: session.email,
    });
    try {
      await Promise.all([
        SecureStore.setItemAsync('beside_auth_session', JSON.stringify(session)),
        SecureStore.setItemAsync('beside_last_auth_user_id', session.userId),
      ]);
    } catch {
      // Ignore outside native runtime
    }
    syncNativeBackgroundConfig(get());
  },
  signOut: async () => {
    if (partnerActivityExpiry) clearTimeout(partnerActivityExpiry);
    timelineEnrichGen += 1;
    lastHistoryEtag = undefined;
    lastHistoryEtagKey = '';
    partnerPresenceState = null;
    togetherPresenceState = null;
    set({
      isAuthenticated: false,
      authUserId: null,
      authAccessToken: null,
      authRefreshToken: null,
      authEmail: null,
      isPaired: false,
      partner: EMPTY_PARTNER,
      selfLocation: EMPTY_SELF_LOCATION,
      savedPlaces: [],
      placeSuggestions: [],
      timelineEntries: [],
      alerts: [],
      partnerMessages: [],
      sleepSessions: [],
      unreadChatCount: 0,
      viewingPartnerActivity: false,
      partnerStatusPopup: null,
      diagnostics: EMPTY_DIAGNOSTICS,
      togetherState: 'unknown',
      togetherDistanceMeters: null,
      stickyNote: null,
      countdowns: [],
      checklist: [],
      privacyMode: 'exact',
      sharingPaused: false,
      quietStart: '',
      quietEnd: '',
      lastSuccessfulSyncAt: null,
      lastSyncError: null,
      pendingQueueCount: 0,
      oldestQueuedAt: null,
    });
    try {
      await Promise.all([
        SecureStore.deleteItemAsync('beside_auth_session'),
        SecureStore.deleteItemAsync('beside_last_read_message_id'),
      ]);
    } catch {
      // Ignore outside native runtime
    }
    try {
      const db = (await getDatabase()) as unknown as SqliteExecutor;
      await clearUserData(db);
    } catch {
      // Ignore if SQLite unavailable in unit tests
    }
    syncNativeBackgroundConfig(get());
    pushPersistentPartnerBanner(get());
  },
  markChatRead: () => {
    const msgs = get().partnerMessages;
    const lastId = msgs.length > 0 ? msgs[msgs.length - 1].id : '';
    set({ unreadChatCount: 0 });
    if (lastId) {
      SecureStore.setItemAsync('beside_last_read_message_id', lastId).catch(() => { });
    }
  },
  markAlertRead: (alertId) => {
    set((s) => ({
      alerts: s.alerts.map((a) =>
        a.id === alertId ? { ...a, isRead: true } : a,
      ),
    }));
    getDatabase()
      .then((db) =>
        markNotificationRead(db as unknown as SqliteExecutor, alertId),
      )
      .catch(() => { });
  },
  setAutoBatterySaverEnabled: (autoBatterySaverEnabled) =>
    set({ autoBatterySaverEnabled }),
  setServerBaseUrl: (serverBaseUrl) => set({ serverBaseUrl }),
  updateSelfProfile: (patch) => {
    set((s) => {
      const nextName = patch.name ?? s.selfProfile.name;
      const computedInitials =
        patch.initials ??
        (nextName
          .trim()
          .split(/\s+/)
          .map((w) => w[0]?.toUpperCase() ?? '')
          .join('')
          .slice(0, 2) ||
          'ME');
      const updatedSelf = {
        ...s.selfProfile,
        ...patch,
        initials: computedInitials,
      };
      SecureStore.setItemAsync(
        'beside_self_profile',
        JSON.stringify(updatedSelf),
      ).catch(() => { });
      return { selfProfile: updatedSelf };
    });
    const st = get();
    if (st.isAuthenticated && st.authAccessToken) {
      apiUpdateProfile(st.serverBaseUrl, st.authAccessToken, {
        name: patch.name,
        avatarId: patch.avatarId,
      }).catch(() => { });
    }
  },
  unpairPartner: () => {
    const st = get();
    if (st.isAuthenticated && st.authAccessToken) {
      apiUnpair(st.serverBaseUrl, st.authAccessToken).catch(() => { });
    }
    timelineEnrichGen += 1;
    lastHistoryEtag = undefined;
    lastHistoryEtagKey = '';
    partnerPresenceState = null;
    togetherPresenceState = null;
    set({
      isPaired: false,
      partner: EMPTY_PARTNER,
      savedPlaces: [],
      placeSuggestions: [],
      partnerMessages: [],
      alerts: [],
      timelineEntries: [],
      sleepSessions: [],
      unreadChatCount: 0,
      partnerStatusPopup: null,
      togetherState: 'unknown',
      togetherDistanceMeters: null,
      stickyNote: null,
      countdowns: [],
      checklist: [],
    });
    getDatabase()
      .then((db) => clearUserData(db as unknown as SqliteExecutor))
      .catch(() => { });
    SecureStore.deleteItemAsync('beside_last_read_message_id').catch(() => { });
    syncNativeBackgroundConfig(get());
    pushPersistentPartnerBanner(get());
  },
  refreshTrackingEnvironment: async () => {
    try {
      const [env, svcRunning] = await Promise.all([
        getNativeTrackingEnvironment(),
        isNativeServiceRunning(),
      ]);
      const state = get();
      let nextProfile = state.trackingProfile;
      if (
        state.autoBatterySaverEnabled &&
        env.batteryPercent <= 20 &&
        !env.isCharging &&
        state.trackingProfile !== 'battery_saver'
      ) {
        nextProfile = 'battery_saver';
      }
      const nextSelfStatus: TrackingAvailabilityStatus = !env.locationServicesEnabled
        ? 'location_services_disabled'
        : !env.fineLocationGranted && !env.coarseLocationGranted
          ? 'permission_revoked'
          : 'sharing_active';
      const statusChanged = nextSelfStatus !== state.selfTrackingStatus;
      set({
        trackingEnv: env,
        trackingProfile: nextProfile,
        selfTrackingStatus: nextSelfStatus,
        foregroundTrackingActive: svcRunning,
      });
      if (nextProfile !== state.trackingProfile) syncNativeBackgroundConfig(get());
      if (state.isAuthenticated && state.authAccessToken && (!isNativeTrackingAvailable() || statusChanged)) {
        apiUpdateStatus(state.serverBaseUrl, state.authAccessToken, {
          trackingStatus: nextSelfStatus,
          batteryPercent: env.batteryPercent,
          isCharging: env.isCharging,
          networkType: env.networkType,
          carrierName: env.carrierName,
          wifiSsid: env.wifiSsid,
          signalStrengthLevel: env.signalStrengthLevel,
          isPhoneActive: env.isPhoneActive,
          lastPhoneActivityAt: env.lastPhoneActivityAt,
          isLikelySleeping: env.isLikelySleeping,
          sleepStartedAt: env.sleepStartedAt,
        }).catch(() => { });
      }
      pushPersistentPartnerBanner(get());
    } catch {
      // Ignore outside native runtime
    }
  },
  requestNotifications: async () => {
    const granted = await requestNotificationPermission();
    await get().refreshTrackingEnvironment();
    if (granted) {
      pushPersistentPartnerBanner(get());
    }
    return granted;
  },
  completePermissionsOnboarding: () => {
    set({ permissionsOnboarded: true });
    SecureStore.setItemAsync('beside_permissions_onboarded', '1').catch(() => { });
  },
  handleSseEvent: (rawData) => {
    const state = get();
    const isFa = state.language === 'fa';
    if (rawData.startsWith('partner_mood:')) {
      try {
        const m = JSON.parse(rawData.slice('partner_mood:'.length)) as {
          userId?: string;
          emoji?: string;
          text?: string;
          expiresAt?: string;
        };
        if (m.userId && m.userId !== state.authUserId) {
          set((s) => ({
            partner: {
              ...s.partner,
              moodEmoji: m.emoji ?? '',
              moodText: m.text ?? '',
              moodExpiresAt: m.expiresAt ?? '',
            },
          }));
          updateTogetherAndWidget();
        }
      } catch { }
      return;
    }
    if (rawData.startsWith('partner_poke:')) {
      try {
        const pk = JSON.parse(rawData.slice('partner_poke:'.length)) as {
          id?: string;
          senderId?: string;
          senderName?: string;
          message?: string;
          createdAt?: string;
        };
        if (pk.senderId && pk.senderId !== state.authUserId) {
          const title = isFa
            ? `${pk.senderName || state.partner.name} به یاد شماست`
            : `${pk.senderName || state.partner.name} nudged you`;
          const desc = pk.message || (isFa ? 'دلم برات تنگ شده' : 'Thinking of you');
          const alert: PairAlert = {
            id: pk.id || `alert-poke-${Date.now()}`,
            category: 'check_in',
            title,
            description: desc,
            timestamp: pk.createdAt || new Date().toISOString(),
            isRead: false,
            severity: 'info',
          };
          set((s) => ({ alerts: [alert, ...s.alerts], partnerStatusPopup: `${title}: ${desc}` }));
          getDatabase().then((db) => upsertNotification(db as unknown as SqliteExecutor, alert)).catch(() => { });
          notifyIfNotQuiet(title, desc);
        }
      } catch { }
      return;
    }
    if (rawData.startsWith('sticky_note:')) {
      try {
        const note = JSON.parse(rawData.slice('sticky_note:'.length)) as StickyNoteData;
        set({ stickyNote: note });
        updateTogetherAndWidget();
      } catch { }
      return;
    }
    if (rawData.startsWith('countdowns_updated:')) {
      if (state.authAccessToken && state.serverBaseUrl) {
        apiListCountdowns(state.serverBaseUrl, state.authAccessToken)
          .then((countdowns) => {
            set({ countdowns });
            updateTogetherAndWidget();
          })
          .catch(() => { });
      }
      return;
    }
    if (rawData.startsWith('checklist_updated:')) {
      if (state.authAccessToken && state.serverBaseUrl) {
        apiListChecklist(state.serverBaseUrl, state.authAccessToken)
          .then((checklist) => {
            set({ checklist });
            updateTogetherAndWidget();
          })
          .catch(() => { });
      }
      return;
    }
    if (rawData.startsWith('partner_battery_low:')) {
      try {
        const bat = JSON.parse(rawData.slice('partner_battery_low:'.length)) as {
          userId?: string;
          batteryPercent?: number;
          recordedAt?: string;
        };
        if (bat.userId && bat.userId !== state.authUserId && typeof bat.batteryPercent === 'number') {
          const title = isFa
            ? `شارژ گوشی ${state.partner.name} کم است (${bat.batteryPercent}%)`
            : `${state.partner.name}'s battery is low (${bat.batteryPercent}%)`;
          const desc = isFa
            ? 'ممکن است به زودی گوشی خاموش شود.'
            : 'Let them know before their phone turns off.';
          const alert: PairAlert = {
            id: `alert-bat-${Date.now()}`,
            category: 'battery',
            title,
            description: desc,
            timestamp: bat.recordedAt || new Date().toISOString(),
            isRead: false,
            severity: 'warning',
          };
          set((s) => ({ alerts: [alert, ...s.alerts] }));
          getDatabase().then((db) => upsertNotification(db as unknown as SqliteExecutor, alert)).catch(() => { });
          notifyIfNotQuiet(title, desc);
        }
      } catch { }
      return;
    }
    if (rawData.startsWith('app_update:')) {
      try {
        const upd = JSON.parse(rawData.slice('app_update:'.length)) as {
          latestVersion?: string;
          isForced?: boolean;
          releaseNotes?: string;
          downloadUrl?: string;
          sha256?: string;
          sizeBytes?: number;
          notifyUsers?: boolean;
          publishedAt?: string;
        };
        if (upd.latestVersion) {
          const current = state.updateInfo.currentVersion || APP_VERSION;
          const isNewer = compareSemVer(upd.latestVersion, current) > 0;
          set({
            updateInfo: {
              currentVersion: current,
              latestVersion: isNewer ? upd.latestVersion : current,
              isForced: isNewer && Boolean(upd.isForced),
              updateAvailable: isNewer,
              releaseNotes: upd.releaseNotes ?? '',
              downloadUrl: upd.downloadUrl ?? '',
              sha256: upd.sha256 ?? '',
              sizeBytes: upd.sizeBytes ?? 0,
              notifyUsers: upd.notifyUsers ?? true,
              publishedAt: upd.publishedAt ?? '',
              checkedAt: new Date().toISOString(),
            },
          });
          if (isNewer && upd.notifyUsers !== false) {
            showNativeUpdateNotification(
              upd.latestVersion,
              upd.releaseNotes ?? '',
              Boolean(upd.isForced),
            ).catch(() => { });
          }
        }
      } catch {
        // Ignore malformed app_update SSE payload
      }
      return;
    }
    if (rawData.startsWith('partner_app_activity:')) {
      try {
        const activity = JSON.parse(rawData.slice('partner_app_activity:'.length)) as {
          userId?: string;
          currentAppName?: string;
        };
        if (state.viewingPartnerActivity && activity.userId === state.partner.id &&
          typeof activity.currentAppName === 'string') {
          if (partnerActivityExpiry) clearTimeout(partnerActivityExpiry);
          // Do NOT overwrite lastUpdatedAt or location.timestamp on app-activity heartbeats.
          set((s) => ({
            partner: {
              ...s.partner,
              currentAppName: activity.currentAppName!,
              isOnline: true,
              lastSeenAt: new Date().toISOString(),
            }
          }));
          partnerActivityExpiry = setTimeout(() => {
            set((s) => ({ partner: { ...s.partner, currentAppName: '' } }));
          }, 15_000);
        }
      } catch { }
      return;
    }
    if (rawData.startsWith('partner_message:')) {
      try {
        const parsed = JSON.parse(rawData.slice('partner_message:'.length)) as {
          id?: string;
          senderId?: string;
          text?: string;
          createdAt?: string;
        };
        if (
          parsed.id &&
          parsed.text &&
          parsed.senderId &&
          parsed.senderId !== state.authUserId &&
          !state.partnerMessages.some((m) => m.id === parsed.id)
        ) {
          const msg: PartnerMessage = {
            id: parsed.id,
            sender: 'partner',
            kind: 'text',
            text: parsed.text,
            timestamp: parsed.createdAt || new Date().toISOString(),
            synced: true,
          };
          set((s) => ({
            partnerMessages: [...s.partnerMessages, msg],
            unreadChatCount: s.unreadChatCount + 1,
          }));
          getDatabase()
            .then((db) => insertPartnerMessage(db as unknown as SqliteExecutor, msg))
            .catch(() => { });
          updateTogetherAndWidget();
          const senderName = get().partner.name || (isFa ? 'همسفر' : 'Partner');
          notifyIfNotQuiet(senderName, msg.text);
        }
      } catch {
        // Ignore non-JSON SSE message
      }
      return;
    }
    if (rawData.startsWith('partner_location:')) {
      try {
        const loc = JSON.parse(rawData.slice('partner_location:'.length)) as {
          id?: string;
          userId?: string;
          latitude?: number;
          longitude?: number;
          accuracyMeters?: number;
          speedMps?: number;
          confidence?: string;
          recordedAt?: string;
          batteryPercent?: number;
          isCharging?: boolean;
          networkType?: PartnerProfile['networkType'];
          carrierName?: string;
          wifiSsid?: string;
          signalStrengthLevel?: number;
          movementStatus?: PartnerProfile['movementStatus'];
          isPhoneActive?: boolean;
          lastPhoneActivityAt?: string;
          isLikelySleeping?: boolean;
          sleepStartedAt?: string;
          currentAppName?: string;
          lastSeenAt?: string;
        };
        if (loc.userId && loc.userId === state.authUserId) {
          const sample = locationFromUpdate(loc);
          if (sample && Date.parse(sample.timestamp) > (Date.parse(state.selfLocation.timestamp) || 0)) {
            set({ selfLocation: sample });
          }
          return;
        }
        if (
          loc.userId &&
          loc.userId !== state.authUserId &&
          typeof loc.latitude === 'number' &&
          typeof loc.longitude === 'number' &&
          loc.recordedAt
        ) {
          const coords = { latitude: loc.latitude, longitude: loc.longitude };
          const recMs = Date.parse(loc.recordedAt);
          if (!isValidCoordinates(coords) || !Number.isFinite(recMs)) return;
          const prevLocMs = Date.parse(state.partner.location.timestamp || '') || 0;
          if (recMs < prevLocMs && hasUsableLocation(state.partner.location)) return;
          const normalizedRecAt = new Date(recMs).toISOString();
          const accuracy = typeof loc.accuracyMeters === 'number' && Number.isFinite(loc.accuracyMeters) && loc.accuracyMeters >= 0
            ? loc.accuracyMeters
            : state.partner.location.accuracyMeters;
          const confidence: LocationSample['confidence'] =
            loc.confidence === 'high' || loc.confidence === 'medium' || loc.confidence === 'low'
              ? loc.confidence
              : 'medium';
          updatePartnerPresence({
            userId: loc.userId,
            latitude: coords.latitude,
            longitude: coords.longitude,
            accuracyMeters: accuracy,
            confidence,
            recordedAt: normalizedRecAt,
          });
          const nextOnline = (loc.networkType ?? state.partner.networkType) !== 'offline';
          const nextPresentation = computeLocationPresentationState(
            normalizedRecAt,
            nextOnline,
            accuracy,
          );
          const isFixFresh = Date.now() - recMs <= MOVEMENT_FRESH_MS;
          const matchedPlace = state.savedPlaces.find(
            (pl) => haversineDistanceMeters(pl.coordinates, coords) <= pl.radiusMeters,
          );
          const rawMove = loc.movementStatus;
          const nextMove: PartnerProfile['movementStatus'] = isFixFresh
            ? rawMove || classifyMovementFromSpeed(loc.speedMps)
            : 'unknown';
          set((s) => ({
            isPaired: true,
            partner: {
              ...s.partner,
              isOnline: nextOnline,
              trackingStatus: 'sharing_active',
              lastSeenAt: loc.lastSeenAt || s.partner.lastSeenAt || normalizedRecAt,
              lastUpdatedAt: normalizedRecAt,
              currentPlaceName: matchedPlace ? matchedPlace.name : null,
              batteryPercent: loc.batteryPercent ?? s.partner.batteryPercent,
              isCharging: loc.isCharging ?? s.partner.isCharging,
              networkType: loc.networkType ?? s.partner.networkType,
              carrierName: loc.carrierName !== undefined ? loc.carrierName : s.partner.carrierName,
              wifiSsid: loc.wifiSsid !== undefined ? loc.wifiSsid : s.partner.wifiSsid,
              signalStrengthLevel: loc.signalStrengthLevel ?? s.partner.signalStrengthLevel,
              isPhoneActive: loc.isPhoneActive ?? s.partner.isPhoneActive,
              lastPhoneActivityAt: loc.lastPhoneActivityAt || s.partner.lastPhoneActivityAt,
              isLikelySleeping: loc.isLikelySleeping ?? s.partner.isLikelySleeping,
              sleepStartedAt: loc.sleepStartedAt !== undefined ? loc.sleepStartedAt : s.partner.sleepStartedAt,
              movementStatus: nextMove,
              location: {
                ...s.partner.location,
                id: loc.id || s.partner.location.id,
                coordinates: coords,
                accuracyMeters: accuracy,
                speedMps: typeof loc.speedMps === 'number' && Number.isFinite(loc.speedMps) && loc.speedMps >= 0 ? loc.speedMps : null,
                timestamp: normalizedRecAt,
                presentationState: nextPresentation,
                confidence,
              },
            },
          }));
          updateTogetherAndWidget();
          pushPersistentPartnerBanner(get());
        }
      } catch {
        // Ignore malformed SSE location
      }
      return;
    }
    if (rawData.startsWith('partner_profile:')) {
      try {
        const prof = JSON.parse(rawData.slice('partner_profile:'.length)) as {
          userId?: string;
          name?: string;
          avatarId?: string;
        };
        if (prof.userId && prof.userId !== state.authUserId) {
          set((s) => ({
            partner: {
              ...s.partner,
              name: prof.name || s.partner.name,
              avatarId: prof.avatarId || s.partner.avatarId,
            },
          }));
          pushPersistentPartnerBanner(get());
        }
      } catch {
        // Ignore
      }
      return;
    }
    if (rawData.startsWith('places_updated:')) {
      const st = get();
      if (st.isAuthenticated && st.authAccessToken && st.isPaired) {
        apiListPlaces(st.serverBaseUrl, st.authAccessToken)
          .then(async (remote) => {
            if (!remote) return;
            const mapped: SavedPlace[] = remote.map((p) => ({
              id: p.id,
              name: p.name,
              category: p.category,
              coordinates: { latitude: p.latitude, longitude: p.longitude },
              radiusMeters: p.radiusMeters,
              color: p.color,
              monitoredPartnerId: p.ownerUserId || st.partner.id || '',
              notifyArrival: p.notifyArrival,
              notifyDeparture: p.notifyDeparture,
              createdAt: p.createdAt,
            }));
            set({ savedPlaces: mapped });
            syncNativeGeofences(mapped).catch(() => {});
            syncNativeBackgroundConfig(get());
            try {
              const db = (await getDatabase()) as unknown as SqliteExecutor;
              for (const pl of mapped) await upsertPlace(db, pl);
            } catch {}
          })
          .catch(() => {});
      }
      return;
    }
    if (rawData.startsWith('partner_status:')) {
      try {
        const st = JSON.parse(rawData.slice('partner_status:'.length)) as {
          userId?: string;
          trackingStatus?: TrackingAvailabilityStatus;
          batteryPercent?: number;
          isCharging?: boolean;
          networkType?: PartnerProfile['networkType'];
          carrierName?: string;
          wifiSsid?: string;
          signalStrengthLevel?: number;
          movementStatus?: PartnerProfile['movementStatus'];
          isPhoneActive?: boolean;
          lastPhoneActivityAt?: string;
          isLikelySleeping?: boolean;
          sleepStartedAt?: string;
          currentAppName?: string;
          lastSeenAt?: string;
        };
        if (st.userId && st.userId !== state.authUserId && st.trackingStatus) {
          const prevStatus = get().partner.trackingStatus;
          const nextStatus = st.trackingStatus;
          set((s) => {
            const nextOnline =
              nextStatus !== 'device_offline' &&
              (st.networkType ?? s.partner.networkType) !== 'offline';
            const locMs = s.partner.location.timestamp
              ? Date.parse(s.partner.location.timestamp)
              : NaN;
            const locFresh =
              hasUsableLocation(s.partner.location) &&
              Number.isFinite(locMs) &&
              Date.now() - locMs <= MOVEMENT_FRESH_MS;
            return {
              partner: {
                ...s.partner,
                trackingStatus: nextStatus,
                isOnline: nextOnline,
                lastSeenAt: st.lastSeenAt || s.partner.lastSeenAt,
                batteryPercent: st.batteryPercent ?? s.partner.batteryPercent,
                isCharging: st.isCharging ?? s.partner.isCharging,
                networkType: st.networkType ?? s.partner.networkType,
                carrierName: st.carrierName !== undefined ? st.carrierName : s.partner.carrierName,
                wifiSsid: st.wifiSsid !== undefined ? st.wifiSsid : s.partner.wifiSsid,
                signalStrengthLevel: st.signalStrengthLevel ?? s.partner.signalStrengthLevel,
                movementStatus:
                  nextOnline && locFresh
                    ? st.movementStatus || s.partner.movementStatus
                    : 'unknown',
                isPhoneActive: st.isPhoneActive ?? s.partner.isPhoneActive,
                lastPhoneActivityAt: st.lastPhoneActivityAt || s.partner.lastPhoneActivityAt,
                isLikelySleeping: st.isLikelySleeping ?? s.partner.isLikelySleeping,
                sleepStartedAt: st.sleepStartedAt !== undefined ? st.sleepStartedAt : s.partner.sleepStartedAt,
              },
            };
          });
          if (nextStatus !== prevStatus) {
            const pName = get().partner.name || (isFa ? 'همسفر' : 'Partner');
            let title = '';
            let desc = '';
            if (nextStatus === 'location_services_disabled') {
              title = isFa ? `${pName} موقعیت مکانی گوشی را خاموش کرد` : `${pName} turned off location services`;
              desc = isFa ? 'موقعیت زنده تا روشن شدن مجدد در دسترس نیست.' : 'Live location is paused until location services are re-enabled.';
            } else if (nextStatus === 'permission_revoked') {
              title = isFa ? `${pName} دسترسی موقعیت را لغو کرد` : `${pName} revoked location permission`;
              desc = isFa ? 'برنامه دیگر به موقعیت مکانی دسترسی ندارد.' : 'Beside no longer has permission to access location.';
            } else if (nextStatus === 'sharing_paused') {
              title = isFa ? `${pName} اشتراک موقعیت را موقتاً متوقف کرد` : `${pName} paused location sharing`;
              desc = isFa ? 'موقعیت زنده تا فعال‌سازی مجدد پنهان است.' : 'Live location is hidden until sharing resumes.';
            } else if (nextStatus === 'sharing_active' && prevStatus !== 'sharing_active') {
              title = isFa ? `${pName} اشتراک موقعیت را فعال کرد` : `${pName} resumed location sharing`;
              desc = isFa ? 'موقعیت زنده دوباره در دسترس است.' : 'Live location updates are active again.';
            }
            if (title) {
              const alert: PairAlert = {
                id: `alert-st-${Date.now()}`,
                category: 'status',
                title,
                description: desc,
                timestamp: new Date().toISOString(),
                isRead: false,
                severity: nextStatus === 'sharing_active' ? 'info' : 'warning',
              };
              set((s) => ({
                alerts: deduplicateAlerts([alert, ...s.alerts], {
                  partnerName: s.partner.name,
                  partnerMessages: s.partnerMessages,
                  excludeChat: true,
                }),
                partnerStatusPopup: title,
              }));
              getDatabase()
                .then((db) => upsertNotification(db as unknown as SqliteExecutor, alert))
                .catch(() => { });
              notifyIfNotQuiet(title, desc);
            }
          }
          pushPersistentPartnerBanner(get());
        }
      } catch {
        // Ignore
      }
    }
  },
  syncCloudOnce: async () => {
    const state = get();
    if (!state.isAuthenticated || !state.authAccessToken) return;
    const baseUrl = state.serverBaseUrl;
    let token = state.authAccessToken;
    const isFa = state.language === 'fa';

    // 0. Sync pairing status + partner & self profile from server (with auto JWT refresh on 401)
    try {
      let pairingRes = await apiGetPairingStatus(baseUrl, token);
      if (pairingRes.status === 401) {
        if (state.authRefreshToken) {
          const refreshed = await apiRefreshToken(baseUrl, state.authRefreshToken);
          if (refreshed?.accessToken) {
            token = refreshed.accessToken;
            await get().setAuthSession({
              userId: refreshed.userId || state.authUserId || '',
              accessToken: refreshed.accessToken,
              refreshToken: refreshed.refreshToken || state.authRefreshToken,
              email: state.authEmail || '',
            });
            pairingRes = await apiGetPairingStatus(baseUrl, token);
          }
        }
        // If still 401 after refresh attempt (deleted/expired user or fresh server DB), auto sign out
        if (pairingRes.status === 401) {
          await get().signOut();
          return;
        }
      }
      const pairing = pairingRes.data;
      if (pairing) {
        if (pairing.self?.name) {
          const initials =
            pairing.self.name
              .trim()
              .split(/\s+/)
              .map((w) => w[0]?.toUpperCase() ?? '')
              .join('')
              .slice(0, 2) || 'ME';
          set((s) => ({
            privacyMode: pairing.self!.privacyMode ?? s.privacyMode,
            privacyRadiusM: pairing.self!.privacyRadiusM ?? s.privacyRadiusM,
            quietStart: pairing.self!.quietStart ?? s.quietStart,
            quietEnd: pairing.self!.quietEnd ?? s.quietEnd,
            sharingPaused: pairing.self!.trackingStatus === 'sharing_paused',
            selfProfile: {
              ...s.selfProfile,
              name: pairing.self!.name,
              avatarId: pairing.self!.avatarId || s.selfProfile.avatarId,
              initials,
            },
          }));
        }
        if (pairing.isPaired && pairing.partner) {
          const p = pairing.partner;
          const initials =
            p.name
              .trim()
              .split(/\s+/)
              .map((w) => w[0]?.toUpperCase() ?? '')
              .join('')
              .slice(0, 2) || 'P';
          const lastSeenMs = p.lastSeenAt ? Date.parse(p.lastSeenAt) : NaN;
          const withinOnlineWindow = !Number.isNaN(lastSeenMs) && Date.now() - lastSeenMs < PARTNER_ONLINE_WINDOW_MS;
          const partnerTrackingStatus = (p.trackingStatus as TrackingAvailabilityStatus) || (p.lastSeenAt ? 'sharing_active' : 'location_unavailable');
          const partnerIsOnline =
            withinOnlineWindow &&
            p.networkType !== 'offline' &&
            partnerTrackingStatus !== 'device_offline';
          const partnerLocMs = p.lastLocationAt ? Date.parse(p.lastLocationAt) : NaN;
          const hasRecentLoc =
            Number.isFinite(partnerLocMs) && Date.now() - partnerLocMs <= MOVEMENT_FRESH_MS;
          set((s) => ({
            isPaired: true,
            partner: {
              ...s.partner,
              id: p.id,
              name: p.name,
              email: p.email,
              initials,
              avatarId: p.avatarId || s.partner.avatarId,
              batteryPercent: p.lastSeenAt ? p.batteryPercent : 0,
              isCharging: p.lastSeenAt ? p.isCharging : false,
              networkType: p.lastSeenAt ? p.networkType || s.partner.networkType : 'offline',
              carrierName: p.carrierName ?? s.partner.carrierName,
              wifiSsid: p.wifiSsid ?? s.partner.wifiSsid,
              signalStrengthLevel: p.signalStrengthLevel ?? s.partner.signalStrengthLevel,
              isPhoneActive: p.isPhoneActive ?? s.partner.isPhoneActive,
              lastPhoneActivityAt: p.lastPhoneActivityAt || s.partner.lastPhoneActivityAt,
              isLikelySleeping: p.isLikelySleeping ?? s.partner.isLikelySleeping,
              sleepStartedAt: p.sleepStartedAt ?? s.partner.sleepStartedAt,
              currentAppName: partnerIsOnline && s.viewingPartnerActivity ? (p.currentAppName ?? '') : '',
              movementStatus:
                partnerIsOnline && hasRecentLoc
                  ? p.movementStatus || 'unknown'
                  : 'unknown',
              isOnline: partnerIsOnline,
              trackingStatus: partnerTrackingStatus,
              privacyMode: p.privacyMode ?? s.partner.privacyMode,
              moodEmoji: p.moodEmoji ?? '',
              moodText: p.moodText ?? '',
              moodExpiresAt: p.moodExpiresAt ?? '',
              lastSeenAt: p.lastSeenAt || s.partner.lastSeenAt,
              lastUpdatedAt: s.partner.location.timestamp || s.partner.lastUpdatedAt,
            },
          }));
          set({ lastSuccessfulSyncAt: new Date().toISOString(), lastSyncError: null });
          updateTogetherAndWidget();
        } else if (!pairing.isPaired && get().isPaired) {
          set({ isPaired: false, partner: EMPTY_PARTNER });
        }
      }
    } catch (err) {
      set({ lastSyncError: err instanceof Error ? err.message : 'Sync unreachable' });
    }

    // 1. Upload any unsynced self messages (read latest state after awaits)
    const unsynced = get().partnerMessages.filter(
      (m) => m.sender === 'self' && !m.synced,
    );
    for (const msg of unsynced) {
      try {
        const ok = await apiPostMessage(baseUrl, token, msg.id, msg.text);
        if (ok) {
          set((s) => ({
            partnerMessages: s.partnerMessages.map((m) =>
              m.id === msg.id ? { ...m, synced: true } : m,
            ),
          }));
        }
      } catch {
        // Retry next sync cycle
      }
    }

    // 2. Fetch pair messages (both self and partner) in true chronological order
    try {
      const msgPage = await apiListMessagesPage(baseUrl, token, { limit: 50 });
      const serverMsgs = msgPage.messages;
      if (msgPage.hasMore || !get().messagesNextBefore) {
        set((s) => ({
          hasMoreMessages: s.messagesNextBefore ? s.hasMoreMessages : msgPage.hasMore,
          messagesNextBefore: s.messagesNextBefore ?? msgPage.nextBefore ?? null,
        }));
      }
      if (serverMsgs.length > 0) {
        const existingIds = new Set(get().partnerMessages.map((m) => m.id));
        const incoming = serverMsgs.filter((m) => !existingIds.has(m.id));
        if (incoming.length > 0) {
          const mapped: PartnerMessage[] = incoming
            .map((m): PartnerMessage => ({
              id: m.id,
              sender: m.senderId === state.authUserId ? 'self' : 'partner',
              kind: 'text',
              text: m.text,
              timestamp: m.createdAt,
              synced: true,
            }))
            .sort((a, b) => (Date.parse(a.timestamp) || 0) - (Date.parse(b.timestamp) || 0));
          const partnerNew = mapped.filter((m) => m.sender === 'partner');
          set((s) => ({
            partnerMessages: [...s.partnerMessages, ...mapped].sort(
              (a, b) => (Date.parse(a.timestamp) || 0) - (Date.parse(b.timestamp) || 0),
            ),
            unreadChatCount: s.unreadChatCount + partnerNew.length,
          }));
          for (const msg of mapped) {
            getDatabase()
              .then((db) => insertPartnerMessage(db as unknown as SqliteExecutor, msg))
              .catch(() => { });
          }
          if (partnerNew.length > 0) {
            const latest = partnerNew[partnerNew.length - 1];
            const senderName = get().partner.name || (isFa ? 'همسفر' : 'Partner');
            notifyIfNotQuiet(senderName, latest.text);
          }
          updateTogetherAndWidget();
        }
      }
    } catch {
      // Ignore transient network errors
    }

    // 3. Fetch partner location history (incremental ?since= + ETag/304), reconstruct timeline, & evaluate geofences
    try {
      const existingHistory = get().partnerHistoryRaw;
      const isIncremental = existingHistory.length > 0;
      const latestRecordedMs = isIncremental
        ? existingHistory.reduce((mx, item) => Math.max(mx, Date.parse(item.recordedAt) || 0), 0)
        : 0;
      // 5-minute overlap catches slightly delayed/out-of-order samples while avoiding re-downloading 1,500 points.
      const sinceIso =
        isIncremental && latestRecordedMs > 0
          ? new Date(latestRecordedMs - 5 * 60_000).toISOString()
          : undefined;
      const histKey = `${state.authUserId}:${sinceIso ?? 'full'}`;
      const histPage = await apiGetHistoryPage(baseUrl, token, {
        limit: isIncremental ? 250 : 1500,
        since: sinceIso,
        etag: lastHistoryEtagKey === histKey ? lastHistoryEtag : undefined,
      });
      if (histPage.etag) {
        lastHistoryEtag = histPage.etag;
        lastHistoryEtagKey = histKey;
      }
      if (histPage.notModified) {
        // Nothing changed on server since last sync; skip merge & timeline reconstruction.
      } else {
        const locs = histPage.locations;
        const own = locs.find((l) => l.userId === state.authUserId);
        if (own) {
          const sample = locationFromUpdate(own);
          if (sample && Date.parse(sample.timestamp) > (Date.parse(get().selfLocation.timestamp) || 0)) {
            set({ selfLocation: sample });
          }
        }
        const partnerLocs = locs.filter((l) => l.userId !== state.authUserId);
        if (partnerLocs.length > 0) {
          // Merge newly fetched page with any older pages already loaded by the user.
          const byId = new Map<string, ServerLocationItem>();
          for (const p of get().partnerHistoryRaw) byId.set(p.id, p);
          for (const p of partnerLocs) byId.set(p.id, p);
          const mergedLocs = Array.from(byId.values()).sort(
            (a, b) => (Date.parse(b.recordedAt) || 0) - (Date.parse(a.recordedAt) || 0),
          );
          set((s) => ({
            partnerHistoryRaw: mergedLocs,
            hasMoreHistory:
              isIncremental || s.historyNextBefore ? s.hasMoreHistory : histPage.hasMore,
            historyNextBefore:
              isIncremental ? s.historyNextBefore : (s.historyNextBefore ?? histPage.nextBefore ?? null),
          }));
          const reconstructed = reconstructPartnerTimeline(
            mergedLocs,
            get().savedPlaces,
            state.language,
          );
          if (reconstructed.length > 0) {
            const gen = ++timelineEnrichGen;
            set({ timelineEntries: reconstructed });
            enrichTimelineStreetNames(reconstructed, get().savedPlaces, state.language)
              .then((enriched) => {
                if (gen === timelineEnrichGen && get().isAuthenticated && get().isPaired) {
                  set({ timelineEntries: enriched });
                }
              })
              .catch(() => { });
          }
        }
        const validPartnerCandidates = partnerLocs
          .filter((l) => isValidCoordinates({ latitude: l.latitude, longitude: l.longitude }) && Number.isFinite(Date.parse(l.recordedAt)))
          .sort((a, b) => Date.parse(b.recordedAt) - Date.parse(a.recordedAt));
        const curPartnerLoc = get().partner.location;
        const curPartnerRef = hasUsableLocation(curPartnerLoc)
          ? {
              latitude: curPartnerLoc.coordinates.latitude,
              longitude: curPartnerLoc.coordinates.longitude,
              timestampIso: curPartnerLoc.timestamp,
            }
          : null;
        const partnerLoc =
          validPartnerCandidates.find(
            (l) =>
              !isLiveSampleSuspicious(curPartnerRef, {
                latitude: l.latitude,
                longitude: l.longitude,
                accuracyMeters: l.accuracyMeters,
                speedMps: l.speedMps,
                timestampIso: l.recordedAt,
              }).suspicious,
          ) ?? validPartnerCandidates[0];
        if (partnerLoc) {
        updatePartnerPresence(partnerLoc);
        const prevLocTs = Date.parse(get().partner.location.timestamp || '') || 0;
        const nextUpdated = Date.parse(partnerLoc.recordedAt) || 0;
        if (nextUpdated > prevLocTs || !hasUsableLocation(get().partner.location)) {
          const prevPlace = get().partner.currentPlaceName;
          const coords = {
            latitude: partnerLoc.latitude,
            longitude: partnerLoc.longitude,
          };
          const matchedPlace = get().savedPlaces.find(
            (pl) => haversineDistanceMeters(pl.coordinates, coords) <= pl.radiusMeters,
          );
          // Apply 25m exit hysteresis so GPS jitter near the boundary never fires simultaneous left/arrived alerts
          const prevPlaceObj = prevPlace
            ? get().savedPlaces.find((pl) => pl.name === prevPlace)
            : undefined;
          const stillInPrevHysteresis = Boolean(
            prevPlaceObj &&
            haversineDistanceMeters(prevPlaceObj.coordinates, coords) <=
            prevPlaceObj.radiusMeters + 25,
          );
          const nextPlaceName = matchedPlace
            ? matchedPlace.name
            : stillInPrevHysteresis
              ? prevPlace
              : null;

          const normalizedRecAt = new Date(nextUpdated).toISOString();
          const locAgeMs = Date.now() - nextUpdated;
          set((s) => {
            const nextOnline = s.partner.isOnline || (locAgeMs < 600_000 && s.partner.networkType !== 'offline');
            return {
              isPaired: true,
              partner: {
                ...s.partner,
                isOnline: nextOnline,
                trackingStatus: s.partner.trackingStatus === 'location_unavailable' ? 'sharing_active' : s.partner.trackingStatus,
                lastUpdatedAt: normalizedRecAt,
                currentPlaceName: nextPlaceName,
                movementStatus:
                  nextOnline && locAgeMs <= MOVEMENT_FRESH_MS
                    ? s.partner.movementStatus
                    : 'unknown',
                location: {
                  ...s.partner.location,
                  id: partnerLoc.id,
                  coordinates: coords,
                  accuracyMeters: partnerLoc.accuracyMeters,
                  speedMps: partnerLoc.speedMps,
                  timestamp: normalizedRecAt,
                  presentationState: computeLocationPresentationState(
                    normalizedRecAt,
                    nextOnline,
                    partnerLoc.accuracyMeters,
                  ),
                  confidence:
                    partnerLoc.confidence === 'high' ||
                      partnerLoc.confidence === 'medium' ||
                      partnerLoc.confidence === 'low'
                      ? partnerLoc.confidence
                      : 'medium',
                },
              },
            };
          });

          pushPersistentPartnerBanner(get());
        }
      }
      }
    } catch {
      // Ignore transient network errors
    }

    // 4. Drain offline location queue with exponential backoff + backfill safety
    try {
      const db = (await getDatabase()) as unknown as SqliteExecutor;
      const qStats = await getLocationQueueStats(db);
      set({
        pendingQueueCount: qStats.count,
        oldestQueuedAt: qStats.oldestCreatedAt,
      });
      const queued = await listPendingLocationQueue(db, 25);
      if (queued.length > 0 && get().isPaired) {
        const samplesToSend: {
          id: string;
          latitude: number;
          longitude: number;
          accuracyMeters: number;
          speedMps: number | null;
          confidence: string;
          recordedAt: string;
          isBackfill?: boolean;
        }[] = [];
        const queuedRows: { id: string; attempts: number }[] = [];
        for (const row of queued) {
          try {
            const sample = JSON.parse(row.payload_json) as LocationSample;
            if (isValidCoordinates(sample.coordinates) && sample.timestamp && Number.isFinite(Date.parse(sample.timestamp))) {
              samplesToSend.push({
                id: sample.id,
                latitude: sample.coordinates.latitude,
                longitude: sample.coordinates.longitude,
                accuracyMeters: sample.accuracyMeters,
                speedMps: sample.speedMps,
                confidence: sample.confidence,
                recordedAt: sample.timestamp,
                isBackfill: true,
              });
              queuedRows.push({ id: row.id, attempts: row.attempts });
            } else {
              await deleteQueuedLocations(db, [row.id]);
            }
          } catch {
            await deleteQueuedLocations(db, [row.id]);
          }
        }
        if (samplesToSend.length > 0) {
          const env = get().trackingEnv;
          const ok = await apiSyncLocations(baseUrl, token, {
            batteryPercent: env?.batteryPercent ?? 0,
            isCharging: env?.isCharging ?? false,
            networkType: env?.networkType ?? 'offline',
            movementStatus: 'unknown',
            isBackfill: true,
            samples: samplesToSend,
          }).catch(() => false);
          if (ok) {
            await deleteQueuedLocations(db, queuedRows.map((r) => r.id));
            const nextStats = await getLocationQueueStats(db);
            set({
              pendingQueueCount: nextStats.count,
              oldestQueuedAt: nextStats.oldestCreatedAt,
            });
          } else {
            await markQueuedLocationsFailed(db, queuedRows);
          }
        }
      }
    } catch {
      // Ignore if SQLite unavailable in unit tests
    }

    // 4b. Opportunistically refresh couple hub metadata
    get().refreshCoupleHub().catch(() => { });

    // 4c. Sync saved places with server so reinstalls preserve all places automatically.
    try {
      const remotePlaces = await apiListPlaces(baseUrl, token);
      if (remotePlaces !== null) {
        const localPlaces = get().savedPlaces;
        const remoteById = new Map(remotePlaces.map((p) => [p.id, p]));
        // Migrate any local-only SQLite places up to the server seamlessly.
        const toUpload = localPlaces.filter((lp) => !remoteById.has(lp.id));
        for (const lp of toUpload) {
          const uploaded = await apiUpsertPlace(baseUrl, token, {
            id: lp.id,
            name: lp.name,
            category: lp.category,
            latitude: lp.coordinates.latitude,
            longitude: lp.coordinates.longitude,
            radiusMeters: lp.radiusMeters,
            color: lp.color,
            notifyArrival: lp.notifyArrival,
            notifyDeparture: lp.notifyDeparture,
            createdAt: lp.createdAt,
          }).catch(() => null);
          if (uploaded) remoteById.set(uploaded.id, uploaded);
        }
        const mergedPlaces: SavedPlace[] = Array.from(remoteById.values()).map((p) => ({
          id: p.id,
          name: p.name,
          category: p.category,
          coordinates: { latitude: p.latitude, longitude: p.longitude },
          radiusMeters: p.radiusMeters,
          color: p.color,
          monitoredPartnerId: p.ownerUserId || get().partner.id || '',
          notifyArrival: p.notifyArrival,
          notifyDeparture: p.notifyDeparture,
          createdAt: p.createdAt,
        }));
        if (mergedPlaces.length !== localPlaces.length || mergedPlaces.some((mp, idx) => mp.id !== localPlaces[idx]?.id || mp.radiusMeters !== localPlaces[idx]?.radiusMeters || mp.name !== localPlaces[idx]?.name)) {
          set({ savedPlaces: mergedPlaces });
          syncNativeGeofences(mergedPlaces).catch(() => {});
          setTimeout(() => syncNativeBackgroundConfig(get()), 0);
          const db = (await getDatabase()) as unknown as SqliteExecutor;
          for (const pl of mergedPlaces) await upsertPlace(db, pl);
        }
      }
    } catch {
      // Keep local SQLite places when offline
    }

    // 5. Fetch real sleep sessions for self & partner
    try {
      const sessions = await apiListSleep(baseUrl, token);
      set({ sleepSessions: sessions });
    } catch {
      // Ignore transient network errors
    }

    // 6. Sync background-posted native notifications into SQLite alerts
    try {
      const nativeAlerts = await consumePendingNativeAlerts();
      if (nativeAlerts.length > 0) {
        const db = (await getDatabase()) as unknown as SqliteExecutor;
        const existingIds = new Set(get().alerts.map((a) => a.id));
        const mapped: PairAlert[] = [];
        for (const na of nativeAlerts) {
          if (!na.id || existingIds.has(na.id)) continue;
          const cat: PairAlert['category'] =
            na.category === 'battery' ? 'battery' : na.category === 'geofence' ? 'geofence' : 'status';
          const alert: PairAlert = {
            id: na.id,
            category: cat,
            title: na.title,
            description: na.description,
            timestamp: na.timestamp || new Date().toISOString(),
            isRead: false,
            severity: cat === 'battery' ? 'warning' : 'info',
          };
          // Skip legacy native chat notifications so messages never pollute Alerts.
          if (isChatLikeAlert(alert, { partnerName: get().partner.name, partnerMessages: get().partnerMessages })) {
            continue;
          }
          await upsertNotification(db, alert);
          mapped.push(alert);
        }
        if (mapped.length > 0) {
          set((s) => ({
            alerts: deduplicateAlerts([...mapped, ...s.alerts], {
              partnerName: s.partner.name,
              partnerMessages: s.partnerMessages,
              excludeChat: true,
            }),
          }));
        }
      }
    } catch {
      // Ignore if native module or SQLite unavailable
    }
  },
  checkForUpdates: async () => {
    const baseUrl = get().serverBaseUrl;
    if (!baseUrl) return;
    const otaStatus = await getNativeOtaStatus().catch(() => null);
    const current = (otaStatus?.activeVersion && otaStatus.activeVersion.trim()) || get().updateInfo.currentVersion;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(`${baseUrl}/v1/app/version`, { signal: controller.signal });
      if (!res.ok) throw new Error('Version endpoint unreachable');
      const data = (await res.json()) as {
        latestVersion: string;
        isForced: boolean;
        releaseNotes: string;
        downloadUrl: string;
        sha256?: string;
        sizeBytes?: number;
        notifyUsers?: boolean;
        publishedAt?: string;
      };
      const isNewer = compareSemVer(data.latestVersion, current) > 0;
      set({
        updateInfo: {
          currentVersion: current,
          latestVersion: isNewer ? data.latestVersion : current,
          isForced: isNewer && Boolean(data.isForced),
          updateAvailable: isNewer,
          releaseNotes: data.releaseNotes ?? '',
          downloadUrl: data.downloadUrl ?? '',
          sha256: data.sha256 ?? '',
          sizeBytes: data.sizeBytes ?? 0,
          notifyUsers: data.notifyUsers ?? true,
          publishedAt: data.publishedAt ?? '',
          checkedAt: new Date().toISOString(),
        },
      });
      if (isNewer && data.notifyUsers !== false) {
        showNativeUpdateNotification(
          data.latestVersion,
          data.releaseNotes ?? '',
          Boolean(data.isForced),
        ).catch(() => { });
      }
    } catch {
      set((s) => ({
        updateInfo: {
          ...s.updateInfo,
          checkedAt: new Date().toISOString(),
          releaseNotes: s.updateInfo.releaseNotes || 'Unable to reach update server. Check connection.',
        },
      }));
    } finally {
      clearTimeout(timer);
    }
  },

  requestLocationPermissions: async () => {
    const granted = await requestAndroidLocationPermissions();
    if (granted) {
      await get().sampleNativeLocation();
    } else {
      set({ selfTrackingStatus: 'permission_revoked' });
    }
    await get().refreshTrackingEnvironment();
    return granted;
  },

  sampleNativeLocation: async (force = false) => {
    const initial = get();
    const shouldForce =
      force || shouldForceStationaryRefresh(initial.selfLocation, Date.now(), LOCATION_FRESH_MS);
    const outcome = await trackingEngine.sampleOnce(
      initial.trackingProfile,
      (initial.selfLocation.speedMps ?? 0) > 0.6,
      false,
      shouldForce,
    );
    set((s) => ({
      selfLocation: outcome.sample && !outcome.isOutlier ? outcome.sample : s.selfLocation,
      selfTrackingStatus: outcome.sample ? 'sharing_active' : outcome.availabilityStatus,
      diagnostics: outcome.diagnostics,
    }));
    // Re-read latest store state after async GPS acquisition so we get freshly hydrated/refreshed auth tokens
    const fresh = get();
    if (outcome.sample && !outcome.isOutlier && fresh.isAuthenticated && fresh.authAccessToken) {
      const env = outcome.environment;
      const spd = outcome.sample.speedMps;
      const movementStatus = classifyMovementFromSpeed(spd);
      const payload = {
        batteryPercent: env.batteryPercent,
        isCharging: env.isCharging,
        networkType: env.networkType,
        carrierName: env.carrierName,
        wifiSsid: env.wifiSsid,
        signalStrengthLevel: env.signalStrengthLevel,
        movementStatus,
        isPhoneActive: env.isPhoneActive,
        lastPhoneActivityAt: env.lastPhoneActivityAt,
        isLikelySleeping: env.isLikelySleeping,
        sleepStartedAt: env.sleepStartedAt,
        samples: [
          {
            id: outcome.sample.id,
            latitude: outcome.sample.coordinates.latitude,
            longitude: outcome.sample.coordinates.longitude,
            accuracyMeters: outcome.sample.accuracyMeters,
            speedMps: spd,
            confidence: outcome.sample.confidence,
            recordedAt: outcome.sample.timestamp,
          },
        ],
      };
      const ok = await apiSyncLocations(fresh.serverBaseUrl, fresh.authAccessToken, payload).catch(() => false);
      if (!ok && fresh.authRefreshToken) {
        const refreshed = await apiRefreshToken(fresh.serverBaseUrl, fresh.authRefreshToken).catch(() => null);
        if (refreshed?.accessToken) {
          await get().setAuthSession({
            userId: refreshed.userId || fresh.authUserId || '',
            accessToken: refreshed.accessToken,
            refreshToken: refreshed.refreshToken || fresh.authRefreshToken,
            email: fresh.authEmail || '',
          });
          await apiSyncLocations(fresh.serverBaseUrl, refreshed.accessToken, payload).catch(() => false);
        }
      }
    }
  },

  toggleForegroundTracking: async () => {
    const next = !get().foregroundTrackingActive;
    const ok = await trackingEngine.setForegroundServiceEnabled(next);
    if (ok) {
      set({ foregroundTrackingActive: next });
    }
  },

  hydrateFromDatabase: async () => {
    try {
      const [rawSession, rawProfile, rawPerms] = await Promise.all([
        SecureStore.getItemAsync('beside_auth_session'),
        SecureStore.getItemAsync('beside_self_profile'),
        SecureStore.getItemAsync('beside_permissions_onboarded'),
      ]);
      if (rawPerms === '1') {
        set({ permissionsOnboarded: true });
      }
      if (rawProfile) {
        try {
          const prof = JSON.parse(rawProfile) as Partial<SelfProfile>;
          if (prof.name || prof.avatarId) {
            set((s) => ({ selfProfile: { ...s.selfProfile, ...prof } }));
          }
        } catch {
          // Ignore malformed profile
        }
      }
      if (rawSession) {
        const parsed = JSON.parse(rawSession) as {
          userId?: string;
          accessToken?: string;
          refreshToken?: string;
          email?: string;
        };
        if (parsed.userId && parsed.accessToken) {
          set({
            isAuthenticated: true,
            authUserId: parsed.userId,
            authAccessToken: parsed.accessToken,
            authRefreshToken: parsed.refreshToken ?? null,
            authEmail: parsed.email ?? null,
          });
        }
      }
    } catch {
      // Ignore outside native runtime
    }
    try {
      const db = (await getDatabase()) as unknown as SqliteExecutor;
      await seedInitialDataIfEmpty(db);
      const todayKey = formatLocalDateKey();
      const [places, packages, alerts, prefs, timeline, msgs, lastReadMsgId, nativeAlerts] = await Promise.all([
        listPlaces(db),
        listMapPackages(db),
        listNotifications(db),
        loadPreferences(db),
        listTimelineForDate(db, todayKey),
        listPartnerMessages(db),
        SecureStore.getItemAsync('beside_last_read_message_id').catch(() => null),
        consumePendingNativeAlerts().catch(() => []),
      ]);
      const mergedAlerts = [...alerts];
      const existingAlertIds = new Set(alerts.map((a) => a.id));
      for (const na of nativeAlerts) {
        if (!na.id || existingAlertIds.has(na.id)) continue;
        const cat: PairAlert['category'] =
          na.category === 'battery' ? 'battery' : na.category === 'geofence' ? 'geofence' : 'status';
        const alert: PairAlert = {
          id: na.id,
          category: cat,
          title: na.title,
          description: na.description,
          timestamp: na.timestamp || new Date().toISOString(),
          isRead: false,
          severity: cat === 'battery' ? 'warning' : 'info',
        };
        if (isChatLikeAlert(alert, { partnerMessages: msgs })) {
          continue;
        }
        await upsertNotification(db, alert);
        mergedAlerts.unshift(alert);
        existingAlertIds.add(alert.id);
      }
      const cleanAlerts = deduplicateAlerts(mergedAlerts, {
        partnerMessages: msgs,
        excludeChat: true,
      });
      let unreadCount = 0;
      if (lastReadMsgId) {
        const idx = msgs.findIndex((m) => m.id === lastReadMsgId);
        if (idx >= 0) {
          unreadCount = msgs.slice(idx + 1).filter((m) => m.sender === 'partner').length;
        } else {
          unreadCount = msgs.filter((m) => m.sender === 'partner').length;
        }
      }
      await pruneExpiredLocationPoints(db, prefs.historyRetention);
      set({
        savedPlaces: places,
        offlinePackages: packages,
        alerts: cleanAlerts,
        timelineEntries: timeline,
        partnerMessages: msgs,
        unreadChatCount: unreadCount,
        trackingProfile: prefs.trackingProfile,
        historyRetention: prefs.historyRetention,
        dbReady: true,
        authChecked: true,
      });
      syncNativeGeofences(places).catch(() => { });
      syncNativeBackgroundConfig(get());
    } catch {
      // Fallback gracefully if SQLite is unavailable (e.g. unit tests)
      set({ dbReady: false, authChecked: true });
    }
  },

  setTrackingProfile: (trackingProfile) => {
    set({ trackingProfile });
    syncNativeBackgroundConfig(get());
    const retention = get().historyRetention;
    getDatabase()
      .then((db) =>
        savePreferences(
          db as unknown as SqliteExecutor,
          trackingProfile,
          retention,
        ),
      )
      .catch(() => { });
  },

  setHistoryRetention: (historyRetention) => {
    set({ historyRetention });
    const profile = get().trackingProfile;
    getDatabase()
      .then(async (db) => {
        const exec = db as unknown as SqliteExecutor;
        await savePreferences(exec, profile, historyRetention);
        await pruneExpiredLocationPoints(exec, historyRetention);
      })
      .catch(() => { });
  },
  toggleOfflineOverlay: () =>
    set((s) => ({ showOfflineOverlay: !s.showOfflineOverlay })),

  simulatePartnerQuality: (presentationState, trackingStatus, accuracyMeters) =>
    set((s) => ({
      partner: {
        ...s.partner,
        trackingStatus,
        isOnline: trackingStatus !== 'device_offline',
        location: {
          ...s.partner.location,
          accuracyMeters,
          presentationState,
          confidence:
            presentationState === 'fresh'
              ? 'high'
              : presentationState === 'approximate'
                ? 'medium'
                : presentationState === 'unavailable'
                  ? 'unavailable'
                  : 'low',
        },
      },
    })),

  addSavedPlace: (place) => {
    const existing = get().savedPlaces;
    if (isDuplicateSavedPlace(existing, place.name, place.coordinates)) {
      return;
    }
    const created: SavedPlace = {
      ...place,
      id: `place-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };
    set((s) => {
      const next = [...s.savedPlaces, created];
      syncNativeGeofences(next).catch(() => { });
      setTimeout(() => syncNativeBackgroundConfig(get()), 0);
      return { savedPlaces: next };
    });
    getDatabase()
      .then((db) => upsertPlace(db as unknown as SqliteExecutor, created))
      .catch(() => { });
    const st = get();
    if (st.isAuthenticated && st.authAccessToken && st.isPaired) {
      apiUpsertPlace(st.serverBaseUrl, st.authAccessToken, {
        id: created.id,
        name: created.name,
        category: created.category,
        latitude: created.coordinates.latitude,
        longitude: created.coordinates.longitude,
        radiusMeters: created.radiusMeters,
        color: created.color,
        notifyArrival: created.notifyArrival,
        notifyDeparture: created.notifyDeparture,
        createdAt: created.createdAt,
      }).catch(() => {});
    }
  },

  updatePlaceRadius: (id, radiusMeters) => {
    set((s) => ({
      savedPlaces: s.savedPlaces.map((p) =>
        p.id === id ? { ...p, radiusMeters } : p,
      ),
    }));
    const updated = get().savedPlaces.find((p) => p.id === id);
    if (updated) {
      syncNativeGeofences(get().savedPlaces).catch(() => { });
      syncNativeBackgroundConfig(get());
      getDatabase()
        .then((db) => upsertPlace(db as unknown as SqliteExecutor, updated))
        .catch(() => { });
      const st = get();
      if (st.isAuthenticated && st.authAccessToken && st.isPaired) {
        apiUpsertPlace(st.serverBaseUrl, st.authAccessToken, {
          id: updated.id,
          name: updated.name,
          category: updated.category,
          latitude: updated.coordinates.latitude,
          longitude: updated.coordinates.longitude,
          radiusMeters: updated.radiusMeters,
          color: updated.color,
          notifyArrival: updated.notifyArrival,
          notifyDeparture: updated.notifyDeparture,
          createdAt: updated.createdAt,
        }).catch(() => {});
      }
    }
  },

  updateSavedPlace: (place) => {
    set((s) => {
      const next = s.savedPlaces.map((p) => (p.id === place.id ? place : p));
      syncNativeGeofences(next).catch(() => { });
      setTimeout(() => syncNativeBackgroundConfig(get()), 0);
      return { savedPlaces: next };
    });
    getDatabase()
      .then((db) => upsertPlace(db as unknown as SqliteExecutor, place))
      .catch(() => { });
    const st = get();
    if (st.isAuthenticated && st.authAccessToken && st.isPaired) {
      apiUpsertPlace(st.serverBaseUrl, st.authAccessToken, {
        id: place.id,
        name: place.name,
        category: place.category,
        latitude: place.coordinates.latitude,
        longitude: place.coordinates.longitude,
        radiusMeters: place.radiusMeters,
        color: place.color,
        notifyArrival: place.notifyArrival,
        notifyDeparture: place.notifyDeparture,
        createdAt: place.createdAt,
      }).catch(() => {});
    }
  },

  deleteSavedPlace: (placeId) => {
    set((s) => {
      const next = s.savedPlaces.filter((p) => p.id !== placeId);
      syncNativeGeofences(next).catch(() => { });
      setTimeout(() => syncNativeBackgroundConfig(get()), 0);
      return { savedPlaces: next };
    });
    getDatabase()
      .then((db) => deletePlace(db as unknown as SqliteExecutor, placeId))
      .catch(() => { });
    const st = get();
    if (st.isAuthenticated && st.authAccessToken && st.isPaired) {
      apiDeletePlace(st.serverBaseUrl, st.authAccessToken, placeId).catch(() => {});
    }
  },

  acceptPlaceSuggestion: (suggestionId, name) => {
    const state = get();
    const sug = state.placeSuggestions.find((item) => item.id === suggestionId);
    if (!sug) return;
    if (isDuplicateSavedPlace(state.savedPlaces, name, sug.coordinates)) {
      set((s) => ({
        placeSuggestions: s.placeSuggestions.filter(
          (item) => item.id !== suggestionId,
        ),
      }));
      return;
    }
    const newPlace: SavedPlace = {
      id: `place-${Date.now()}`,
      name,
      category: sug.suggestedCategory,
      coordinates: sug.coordinates,
      radiusMeters: 150,
      color: '#F08A9D',
      notifyArrival: true,
      notifyDeparture: true,
      monitoredPartnerId: state.partner.id,
      createdAt: new Date().toISOString(),
    };
    set((s) => {
      const next = [...s.savedPlaces, newPlace];
      syncNativeGeofences(next).catch(() => { });
      setTimeout(() => syncNativeBackgroundConfig(get()), 0);
      return {
        savedPlaces: next,
        placeSuggestions: s.placeSuggestions.filter(
          (item) => item.id !== suggestionId,
        ),
      };
    });
    getDatabase()
      .then((db) => upsertPlace(db as unknown as SqliteExecutor, newPlace))
      .catch(() => { });
    if (state.isAuthenticated && state.authAccessToken && state.isPaired) {
      apiUpsertPlace(state.serverBaseUrl, state.authAccessToken, {
        id: newPlace.id,
        name: newPlace.name,
        category: newPlace.category,
        latitude: newPlace.coordinates.latitude,
        longitude: newPlace.coordinates.longitude,
        radiusMeters: newPlace.radiusMeters,
        color: newPlace.color,
        notifyArrival: newPlace.notifyArrival,
        notifyDeparture: newPlace.notifyDeparture,
        createdAt: newPlace.createdAt,
      }).catch(() => {});
    }
  },

  dismissPlaceSuggestion: (suggestionId) =>
    set((s) => ({
      placeSuggestions: s.placeSuggestions.filter((item) => item.id !== suggestionId),
    })),

  sendPartnerMessage: (text, kind = 'text') => {
    const trimmed = text.trim();
    if (!trimmed) return;
    const msg: PartnerMessage = {
      id: `msg-${Date.now()}`,
      sender: kind === 'system' ? 'system' : 'self',
      kind,
      text: trimmed,
      timestamp: new Date().toISOString(),
      synced: false,
    };
    set((s) => ({ partnerMessages: [...s.partnerMessages, msg] }));
    getDatabase()
      .then((db) => insertPartnerMessage(db as unknown as SqliteExecutor, msg))
      .catch(() => { });
    const st = get();
    if (st.isAuthenticated && st.authAccessToken) {
      apiPostMessage(st.serverBaseUrl, st.authAccessToken, msg.id, msg.text)
        .then((ok) => {
          if (ok) {
            set((s) => ({
              partnerMessages: s.partnerMessages.map((m) =>
                m.id === msg.id ? { ...m, synced: true } : m,
              ),
            }));
          }
        })
        .catch(() => { });
    }
  },

  sendQuickCheckIn: (message) => {
    // Quick check-ins belong in the Chat timeline — do not duplicate them into Alerts.
    get().sendPartnerMessage(message, 'check_in');
  },

  loadOlderMessages: async () => {
    const st = get();
    if (!st.isAuthenticated || !st.authAccessToken || st.loadingOlderMessages || !st.hasMoreMessages) return;
    const before =
      st.messagesNextBefore ??
      (st.partnerMessages.length > 0 ? st.partnerMessages[0].timestamp : null);
    if (!before) {
      set({ hasMoreMessages: false });
      return;
    }
    set({ loadingOlderMessages: true });
    try {
      const page = await apiListMessagesPage(st.serverBaseUrl, st.authAccessToken, {
        limit: 40,
        before,
      });
      if (page.messages.length > 0) {
        const existingIds = new Set(get().partnerMessages.map((m) => m.id));
        const mapped: PartnerMessage[] = page.messages
          .filter((m) => !existingIds.has(m.id))
          .map((m) => ({
            id: m.id,
            sender: m.senderId === st.authUserId ? 'self' : 'partner',
            kind: 'text',
            text: m.text,
            timestamp: m.createdAt,
            synced: true,
          }));
        set((s) => ({
          partnerMessages: [...mapped, ...s.partnerMessages].sort(
            (a, b) => (Date.parse(a.timestamp) || 0) - (Date.parse(b.timestamp) || 0),
          ),
          hasMoreMessages: page.hasMore,
          messagesNextBefore: page.nextBefore ?? null,
        }));
        const db = (await getDatabase()) as unknown as SqliteExecutor;
        for (const msg of mapped) {
          await insertPartnerMessage(db, msg).catch(() => {});
        }
      } else {
        set({ hasMoreMessages: false, messagesNextBefore: null });
      }
    } catch {
      // Keep cursor so user can retry on next scroll
    } finally {
      set({ loadingOlderMessages: false });
    }
  },

  loadOlderHistory: async () => {
    const st = get();
    if (!st.isAuthenticated || !st.authAccessToken || st.loadingOlderHistory || !st.hasMoreHistory) return;
    const before = st.historyNextBefore;
    if (!before) {
      set({ hasMoreHistory: false });
      return;
    }
    set({ loadingOlderHistory: true });
    try {
      const page = await apiGetHistoryPage(st.serverBaseUrl, st.authAccessToken, {
        limit: 1500,
        before,
      });
      const olderPartner = page.locations.filter((l) => l.userId !== st.authUserId);
      const byId = new Map<string, ServerLocationItem>();
      for (const p of get().partnerHistoryRaw) byId.set(p.id, p);
      for (const p of olderPartner) byId.set(p.id, p);
      const mergedLocs = Array.from(byId.values()).sort(
        (a, b) => (Date.parse(b.recordedAt) || 0) - (Date.parse(a.recordedAt) || 0),
      );
      set({
        partnerHistoryRaw: mergedLocs,
        hasMoreHistory: page.hasMore,
        historyNextBefore: page.nextBefore ?? null,
      });
      if (olderPartner.length > 0) {
        const reconstructed = reconstructPartnerTimeline(
          mergedLocs,
          get().savedPlaces,
          st.language,
        );
        const gen = ++timelineEnrichGen;
        set({ timelineEntries: reconstructed });
        enrichTimelineStreetNames(reconstructed, get().savedPlaces, st.language)
          .then((enriched) => {
            if (gen === timelineEnrichGen && get().isAuthenticated && get().isPaired) {
              set({ timelineEntries: enriched });
            }
          })
          .catch(() => {});
      }
    } catch {
      // Keep cursor so user can retry
    } finally {
      set({ loadingOlderHistory: false });
    }
  },

  logSleepSession: async (payload) => {
    const st = get();
    if (!st.isAuthenticated || !st.authAccessToken || !st.serverBaseUrl) return false;
    const ok = await apiUpsertSleep(st.serverBaseUrl, st.authAccessToken, {
      id: `sleep-manual-${st.authUserId}-${Date.parse(payload.sleepStartAt) || Date.now()}`,
      dateKey: payload.dateKey,
      sleepStart: payload.sleepStart,
      wakeTime: payload.wakeTime,
      sleepStartAt: payload.sleepStartAt,
      wakeAt: payload.wakeAt,
      durationMinutes: payload.durationMinutes,
      isOngoing: false,
      confidenceNote: payload.confidenceNote || 'Manually logged by user',
    }).catch(() => false);
    if (ok) {
      const sessions = await apiListSleep(st.serverBaseUrl, st.authAccessToken).catch(() => null);
      if (sessions) set({ sleepSessions: sessions });
    }
    return ok;
  },

  acceptSafetyRequest: () => {
    const alert: PairAlert = {
      id: `alert-${Date.now()}`,
      category: 'safety',
      title: "Safety confirmed: I'm Safe",
      description: 'Your partner was notified with your latest confirmed location.',
      timestamp: new Date().toISOString(),
      isRead: true,
      severity: 'info',
    };
    set((s) => ({
      safetyRequestPending: false,
      safetyDeadlineActive: false,
      alerts: [alert, ...s.alerts],
    }));
    getDatabase()
      .then((db) => upsertNotification(db as unknown as SqliteExecutor, alert))
      .catch(() => { });
  },

  snoozeSafetyRequest: () => {
    set({ safetyRequestPending: false });
  },

  toggleSafetyDeadline: () =>
    set((s) => ({ safetyDeadlineActive: !s.safetyDeadlineActive })),

  markAllAlertsRead: () => {
    set((s) => ({
      alerts: s.alerts.map((a) => ({ ...a, isRead: true })),
    }));
    getDatabase()
      .then((db) => markAllNotificationsRead(db as unknown as SqliteExecutor))
      .catch(() => { });
  },

  startOfflineDownload: (packageId) => {
    const target = get().offlinePackages.find((p) => p.id === packageId);
    if (!target || target.status === 'downloading') return;

    const downloadingPkg: OfflineRegionPackage = {
      ...target,
      status: 'downloading',
      progress: 0.08,
    };
    set((s) => ({
      offlinePackages: s.offlinePackages.map((pkg) =>
        pkg.id === packageId ? downloadingPkg : pkg,
      ),
    }));

    downloadOfflineRegionPack(target, 'dark', (progress) => {
      set((s) => ({
        offlinePackages: s.offlinePackages.map((pkg) =>
          pkg.id === packageId && pkg.status === 'downloading'
            ? { ...pkg, progress }
            : pkg,
        ),
      }));
    })
      .then(() => {
        const current = get().offlinePackages.find((p) => p.id === packageId);
        if (current?.status !== 'downloading') return;
        const donePkg: OfflineRegionPackage = {
          ...target,
          status: 'downloaded',
          progress: 1,
          downloadedAt: new Date().toISOString(),
        };
        set((s) => ({
          offlinePackages: s.offlinePackages.map((pkg) =>
            pkg.id === packageId ? donePkg : pkg,
          ),
        }));
        getDatabase()
          .then((db) =>
            upsertMapPackage(db as unknown as SqliteExecutor, donePkg),
          )
          .catch(() => { });
      })
      .catch(() => {
        set((s) => ({
          offlinePackages: s.offlinePackages.map((pkg) =>
            pkg.id === packageId
              ? { ...pkg, status: 'suggested', progress: 0 }
              : pkg,
          ),
        }));
      });
  },

  cancelOfflineDownload: (packageId) => {
    cancelOfflineRegionDownload(packageId).catch(() => { });
    set((s) => ({
      offlinePackages: s.offlinePackages.map((pkg) =>
        pkg.id === packageId
          ? { ...pkg, status: 'suggested', progress: 0 }
          : pkg,
      ),
    }));
  },

  deleteOfflinePackage: (packageId) => {
    const target = get().offlinePackages.find((p) => p.id === packageId);
    if (!target) return;
    const resetPkg: OfflineRegionPackage = {
      ...target,
      status: 'suggested',
      progress: 0,
      downloadedAt: undefined,
    };
    set((s) => ({
      offlinePackages: s.offlinePackages.map((pkg) =>
        pkg.id === packageId ? resetPkg : pkg,
      ),
    }));
    deleteOfflineRegionPack(packageId).catch(() => { });
    getDatabase()
      .then((db) => upsertMapPackage(db as unknown as SqliteExecutor, resetPkg))
      .catch(() => { });
  },
}));

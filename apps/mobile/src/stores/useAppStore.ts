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
  MOCK_ALERTS,
  MOCK_DIAGNOSTICS,
  MOCK_OFFLINE_PACKAGES,
  MOCK_PARTNER,
  MOCK_PARTNER_MESSAGES,
  MOCK_PLACE_SUGGESTIONS,
  MOCK_SAVED_PLACES,
  MOCK_SELF_LOCATION,
  MOCK_SLEEP_REPORT,
  MOCK_TIMELINE_ENTRIES,
} from '../data/mockData';
import { getDatabase } from '../database/client';
import { SqliteExecutor } from '../database/migrations';
import {
  deletePlace,
  insertLocationPoint,
  insertPartnerMessage,
  listMapPackages,
  listNotifications,
  listPartnerMessages,
  listPlaces,
  listTimelineForDate,
  loadPreferences,
  markAllNotificationsRead,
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
import { AppLanguage, translateMovementStatus } from '../i18n/translations';
import { PARTNER_ONLINE_WINDOW_MS } from '../features/device-status/timing';
import { TrackingEngine } from '../features/tracking/engine/TrackingEngine';
import {
  configureNativeBackgroundSync,
  getNativeOtaStatus,
  getNativeTrackingEnvironment,
  isNativeTrackingAvailable,
  NativeTrackingEnvironment,
  requestAndroidLocationPermissions,
  requestNotificationPermission,
  sendPartnerEventNotification,
  showPersistentPartnerNotification,
} from '../features/tracking/providers/nativeBridge';
import {
  apiGetHistory,
  apiGetPairingStatus,
  apiListMessages,
  apiListSleep,
  apiRefreshToken,
  apiSyncLocations,
  apiPostMessage,
  apiUnpair,
  apiUpdateProfile,
  apiUpdateStatus,
} from '../services/apiClient';
import { formatCompactTime } from '../utils/format';
import { haversineDistanceMeters } from '../features/location-intelligence/quality';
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
      isFa ? 'کنارِ هم • در انتظار اتصال همسفر' : 'Beside • Waiting to pair',
      isFa ? 'برای اتصال همسفر ضربه بزنید' : 'Tap to pair with your partner',
      '—',
      isFa ? 'آماده' : 'Ready',
      isFa ? 'آفلاین' : 'Unpaired',
      false,
      false,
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
      : translateMovementStatus(p.movementStatus, state.language);
  const batteryText = !p.lastUpdatedAt
    ? '—'
    : `${p.batteryPercent}%${p.isCharging ? ' ⚡' : ''}`;
  const timeText = p.lastUpdatedAt
    ? formatCompactTime(p.lastUpdatedAt, Date.now(), state.language)
    : isFa
      ? 'زنده'
      : 'Live';
  showPersistentPartnerNotification(
    p.name,
    placeOrMove,
    batteryText,
    netLabel,
    timeText,
    p.isCharging,
    p.isOnline,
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
  if (!isNativeTrackingAvailable()) sendPartnerEventNotification(title, body).catch(() => { });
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
  sleepReport: SleepReportSummary;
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
  sampleNativeLocation: () => Promise<void>;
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

const DEFAULT_SERVER_URL =
  process.env.EXPO_PUBLIC_API_URL ?? 'https://api.example.com';

const IS_DEV_MODE = typeof __DEV__ !== 'undefined' && __DEV__;

const EMPTY_PARTNER: PartnerProfile = {
  id: 'partner-unpaired',
  name: 'Partner',
  initials: 'P',
  avatarId: 'kitty',
  avatarColor: '#F08A9D',
  isOnline: false,
  lastUpdatedAt: '',
  location: {
    id: 'loc-empty',
    coordinates: { latitude: 35.6997, longitude: 51.338 },
    accuracyMeters: 0,
    timestamp: '',
    provider: 'fused',
    speedMps: 0,
    headingDeg: 0,
    confidence: 'unavailable',
    presentationState: 'unavailable',
    isFiltered: true,
  },
  currentPlaceName: null,
  batteryPercent: 0,
  isCharging: false,
  networkType: 'offline',
  movementStatus: 'stationary',
  trackingStatus: 'location_unavailable',
  etaMinutes: null,
  etaDistanceKm: null,
  etaDestinationName: null,
  lastCheckIn: null,
};

let partnerActivityExpiry: ReturnType<typeof setTimeout> | undefined;

function locationFromUpdate(loc: {
  id?: string;
  latitude?: number;
  longitude?: number;
  accuracyMeters?: number;
  speedMps?: number;
  confidence?: string;
  recordedAt?: string;
}): LocationSample | null {
  if (!loc.id || typeof loc.latitude !== 'number' || typeof loc.longitude !== 'number' ||
    typeof loc.accuracyMeters !== 'number' || !loc.recordedAt) return null;
  return {
    id: loc.id,
    coordinates: { latitude: loc.latitude, longitude: loc.longitude },
    accuracyMeters: loc.accuracyMeters,
    speedMps: loc.speedMps ?? null,
    headingDeg: null,
    provider: 'fused',
    timestamp: loc.recordedAt,
    confidence: loc.confidence === 'high' || loc.confidence === 'low' ? loc.confidence : 'medium',
    presentationState: Date.now() - Date.parse(loc.recordedAt) < 60_000 ? 'fresh' : 'last_known',
    isFiltered: false,
  };
}

export const useAppStore = create<AppState>((set, get) => ({
  selfLocation: {
    ...MOCK_SELF_LOCATION,
    id: 'unavailable',
    timestamp: '',
    confidence: 'unavailable',
    presentationState: 'unavailable',
    speedMps: null,
    headingDeg: null,
  },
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
  diagnostics: MOCK_DIAGNOSTICS,
  partnerMessages: [],
  sleepReport: MOCK_SLEEP_REPORT,
  sleepSessions: [],
  trackingEnv: null,
  serverBaseUrl: DEFAULT_SERVER_URL,
  updateInfo: {
    currentVersion: APP_VERSION,
    latestVersion: APP_VERSION,
    isForced: false,
    updateAvailable: false,
    releaseNotes: 'You are on the latest Beside release.',
    downloadUrl: `${DEFAULT_SERVER_URL}/downloads/beside-latest.apk`,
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

  setLanguage: (language) => {
    set({ language });
    pushPersistentPartnerBanner(get());
    syncNativeBackgroundConfig(get());
  },
  setAuthSession: async (session) => {
    set({
      isAuthenticated: true,
      authUserId: session.userId,
      authAccessToken: session.accessToken,
      authRefreshToken: session.refreshToken,
      authEmail: session.email,
    });
    try {
      await SecureStore.setItemAsync(
        'beside_auth_session',
        JSON.stringify(session),
      );
    } catch {
      // Ignore outside native runtime
    }
    syncNativeBackgroundConfig(get());
  },
  signOut: async () => {
    set({
      isAuthenticated: false,
      authUserId: null,
      authAccessToken: null,
      authRefreshToken: null,
      authEmail: null,
    });
    try {
      await SecureStore.deleteItemAsync('beside_auth_session');
    } catch {
      // Ignore
    }
    partnerPresenceState = null;
    syncNativeBackgroundConfig(get());
  },
  markChatRead: () => set({ unreadChatCount: 0 }),
  markAlertRead: (alertId) =>
    set((s) => ({
      alerts: s.alerts.map((a) =>
        a.id === alertId ? { ...a, isRead: true } : a,
      ),
    })),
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
    set({
      isPaired: false,
      partner: EMPTY_PARTNER,
      savedPlaces: [],
      placeSuggestions: [],
      partnerMessages: [],
      alerts: [],
    });
    pushPersistentPartnerBanner(get());
  },
  refreshTrackingEnvironment: async () => {
    try {
      const env = await getNativeTrackingEnvironment();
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
    if (rawData.startsWith('partner_app_activity:')) {
      try {
        const activity = JSON.parse(rawData.slice('partner_app_activity:'.length)) as {
          userId?: string;
          currentAppName?: string;
        };
        if (state.viewingPartnerActivity && activity.userId === state.partner.id &&
          typeof activity.currentAppName === 'string') {
          if (partnerActivityExpiry) clearTimeout(partnerActivityExpiry);
          set((s) => ({
            partner: {
              ...s.partner, currentAppName: activity.currentAppName!,
              isOnline: true, lastUpdatedAt: new Date().toISOString(),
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
          const senderName = get().partner.name || (isFa ? 'همسفر' : 'Partner');
          sendPartnerEventNotification(senderName, msg.text).catch(() => { });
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
          typeof loc.longitude === 'number'
        ) {
          const matchedPlace = state.savedPlaces.find(
            (pl) =>
              haversineDistanceMeters(pl.coordinates, {
                latitude: loc.latitude!,
                longitude: loc.longitude!,
              }) <= pl.radiusMeters,
          );
          set((s) => ({
            isPaired: true,
            partner: {
              ...s.partner,
              isOnline: (loc.networkType ?? s.partner.networkType) !== 'offline',
              trackingStatus: 'sharing_active',
              lastUpdatedAt: loc.lastSeenAt || loc.recordedAt || new Date().toISOString(),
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
              movementStatus: loc.movementStatus ?? s.partner.movementStatus,
              location: {
                ...s.partner.location,
                id: loc.id || s.partner.location.id,
                coordinates: { latitude: loc.latitude!, longitude: loc.longitude! },
                accuracyMeters: loc.accuracyMeters ?? s.partner.location.accuracyMeters,
                speedMps: loc.speedMps ?? s.partner.location.speedMps,
                timestamp: loc.recordedAt || new Date().toISOString(),
                presentationState: 'fresh',
                confidence:
                  loc.confidence === 'high' ||
                    loc.confidence === 'medium' ||
                    loc.confidence === 'low'
                    ? loc.confidence
                    : 'medium',
              },
            },
          }));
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
          set((s) => ({
            partner: {
              ...s.partner,
              trackingStatus: nextStatus,
              isOnline: nextStatus !== 'device_offline' && (st.networkType ?? s.partner.networkType) !== 'offline',
              lastUpdatedAt: st.lastSeenAt || s.partner.lastUpdatedAt,
              batteryPercent: st.batteryPercent ?? s.partner.batteryPercent,
              isCharging: st.isCharging ?? s.partner.isCharging,
              networkType: st.networkType ?? s.partner.networkType,
              carrierName: st.carrierName !== undefined ? st.carrierName : s.partner.carrierName,
              wifiSsid: st.wifiSsid !== undefined ? st.wifiSsid : s.partner.wifiSsid,
              signalStrengthLevel: st.signalStrengthLevel ?? s.partner.signalStrengthLevel,
              isPhoneActive: st.isPhoneActive ?? s.partner.isPhoneActive,
              lastPhoneActivityAt: st.lastPhoneActivityAt || s.partner.lastPhoneActivityAt,
              isLikelySleeping: st.isLikelySleeping ?? s.partner.isLikelySleeping,
              sleepStartedAt: st.sleepStartedAt !== undefined ? st.sleepStartedAt : s.partner.sleepStartedAt,
            },
          }));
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
                alerts: [alert, ...s.alerts],
                partnerStatusPopup: title,
              }));
              getDatabase()
                .then((db) => upsertNotification(db as unknown as SqliteExecutor, alert))
                .catch(() => { });
              sendPartnerEventNotification(title, desc).catch(() => { });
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
              signalStrengthLevel: p.signalStrengthLevel ?? s.partner.signalStrengthLevel ?? 3,
              isPhoneActive: p.isPhoneActive ?? s.partner.isPhoneActive,
              lastPhoneActivityAt: p.lastPhoneActivityAt || s.partner.lastPhoneActivityAt,
              isLikelySleeping: p.isLikelySleeping ?? s.partner.isLikelySleeping,
              sleepStartedAt: p.sleepStartedAt ?? s.partner.sleepStartedAt,
              currentAppName: partnerIsOnline && s.viewingPartnerActivity ? (p.currentAppName ?? '') : '',
              movementStatus: p.movementStatus || s.partner.movementStatus,
              isOnline: partnerIsOnline,
              trackingStatus: partnerTrackingStatus,
              lastUpdatedAt: p.lastSeenAt || s.partner.lastUpdatedAt,
            },
          }));
        } else if (!pairing.isPaired && get().isPaired) {
          set({ isPaired: false, partner: EMPTY_PARTNER });
        }
      }
    } catch {
      // Ignore transient network errors
    }

    // 1. Upload any unsynced self messages
    const unsynced = state.partnerMessages.filter(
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

    // 2. Fetch incoming partner messages
    try {
      const serverMsgs = await apiListMessages(baseUrl, token);
      if (serverMsgs.length > 0) {
        const existingIds = new Set(get().partnerMessages.map((m) => m.id));
        const incoming = serverMsgs.filter(
          (m) => m.senderId !== state.authUserId && !existingIds.has(m.id),
        );
        if (incoming.length > 0) {
          const mapped: PartnerMessage[] = incoming.map((m) => ({
            id: m.id,
            sender: 'partner',
            kind: 'text',
            text: m.text,
            timestamp: m.createdAt,
            synced: true,
          }));
          set((s) => ({
            partnerMessages: [...s.partnerMessages, ...mapped],
            unreadChatCount: s.unreadChatCount + mapped.length,
          }));
          for (const msg of mapped) {
            getDatabase()
              .then((db) => insertPartnerMessage(db as unknown as SqliteExecutor, msg))
              .catch(() => { });
          }
          const latest = mapped[mapped.length - 1];
          const senderName = get().partner.name || (isFa ? 'همسفر' : 'Partner');
          sendPartnerEventNotification(senderName, latest.text).catch(() => { });
        }
      }
    } catch {
      // Ignore transient network errors
    }

    // 3. Fetch partner location history, reconstruct timeline, & evaluate geofences
    try {
      const locs = await apiGetHistory(baseUrl, token);
      const own = locs.find((l) => l.userId === state.authUserId);
      if (own) {
        const sample = locationFromUpdate(own);
        if (sample && Date.parse(sample.timestamp) > (Date.parse(get().selfLocation.timestamp) || 0)) {
          set({ selfLocation: sample });
        }
      }
      const partnerLocs = locs.filter((l) => l.userId !== state.authUserId);
      if (partnerLocs.length > 0) {
        const reconstructed = reconstructPartnerTimeline(
          partnerLocs,
          get().savedPlaces,
          state.language,
        );
        if (reconstructed.length > 0) {
          set({ timelineEntries: reconstructed });
          enrichTimelineStreetNames(reconstructed, get().savedPlaces, state.language)
            .then((enriched) => {
              set({ timelineEntries: enriched });
            })
            .catch(() => { });
        }
      }
      const partnerLoc = partnerLocs[0];
      if (partnerLoc) {
        updatePartnerPresence(partnerLoc);
        const prevLocTs = Date.parse(get().partner.location.timestamp || '') || 0;
        const nextUpdated = Date.parse(partnerLoc.recordedAt) || 0;
        if (nextUpdated > prevLocTs || get().partner.location.confidence === 'unavailable') {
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

          const locAgeMs = Date.now() - nextUpdated;
          set((s) => ({
            isPaired: true,
            partner: {
              ...s.partner,
              isOnline: s.partner.isOnline || (locAgeMs < 600_000 && s.partner.networkType !== 'offline'),
              trackingStatus: s.partner.trackingStatus === 'location_unavailable' ? 'sharing_active' : s.partner.trackingStatus,
              lastUpdatedAt: s.partner.lastUpdatedAt && Date.parse(s.partner.lastUpdatedAt) > nextUpdated
                ? s.partner.lastUpdatedAt
                : partnerLoc.recordedAt,
              currentPlaceName: nextPlaceName,
              location: {
                ...s.partner.location,
                id: partnerLoc.id,
                coordinates: {
                  latitude: partnerLoc.latitude,
                  longitude: partnerLoc.longitude,
                },
                accuracyMeters: partnerLoc.accuracyMeters,
                speedMps: partnerLoc.speedMps,
                timestamp: partnerLoc.recordedAt,
                presentationState: !s.partner.isOnline
                  ? 'last_known'
                  : locAgeMs < 180_000
                    ? 'fresh'
                    : locAgeMs < 900_000
                      ? 'last_known'
                      : 'stale',
                confidence:
                  partnerLoc.confidence === 'high' ||
                    partnerLoc.confidence === 'medium' ||
                    partnerLoc.confidence === 'low'
                    ? partnerLoc.confidence
                    : 'medium',
              },
            },
          }));

          pushPersistentPartnerBanner(get());
        }
      }
    } catch {
      // Ignore transient network errors
    }

    // 4. Fetch real sleep sessions for self & partner
    try {
      const sessions = await apiListSleep(baseUrl, token);
      set({ sleepSessions: sessions });
    } catch {
      // Ignore transient network errors
    }
  },
  checkForUpdates: async () => {
    const baseUrl = get().serverBaseUrl;
    const otaStatus = await getNativeOtaStatus().catch(() => null);
    const current = (otaStatus?.activeVersion && otaStatus.activeVersion.trim()) || get().updateInfo.currentVersion;
    const compareSemVer = (a: string, b: string) => {
      const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
      const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
      for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
        const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
        if (diff !== 0) return diff;
      }
      return 0;
    };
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
      };
      const isNewer = compareSemVer(data.latestVersion, current) > 0;
      set({
        updateInfo: {
          currentVersion: current,
          latestVersion: isNewer ? data.latestVersion : current,
          isForced: isNewer && data.isForced,
          updateAvailable: isNewer,
          releaseNotes: data.releaseNotes,
          downloadUrl: data.downloadUrl,
          checkedAt: new Date().toISOString(),
        },
      });
    } catch {
      set((s) => ({
        updateInfo: {
          ...s.updateInfo,
          checkedAt: new Date().toISOString(),
          releaseNotes: 'Unable to reach update server. Check connection.',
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

  sampleNativeLocation: async () => {
    const initial = get();
    const outcome = await trackingEngine.sampleOnce(
      initial.trackingProfile,
      (initial.selfLocation.speedMps ?? 0) > 0.6,
      false,
    );
    set((s) => ({
      selfLocation: outcome.sample ?? s.selfLocation,
      selfTrackingStatus: outcome.sample ? 'sharing_active' : outcome.availabilityStatus,
      diagnostics: outcome.diagnostics,
    }));
    // Re-read latest store state after async GPS acquisition so we get freshly hydrated/refreshed auth tokens
    const fresh = get();
    if (outcome.sample && fresh.isAuthenticated && fresh.authAccessToken) {
      const env = outcome.environment;
      const spd = outcome.sample.speedMps ?? 0;
      const movementStatus =
        spd > 4.5 ? 'driving' : spd > 2.4 ? 'running' : spd > 0.6 ? 'walking' : 'stationary';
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
            authChecked: true,
          });
        }
      }
    } catch {
      // Ignore outside native runtime
    }
    try {
      const db = (await getDatabase()) as unknown as SqliteExecutor;
      await seedInitialDataIfEmpty(db);
      const todayKey = new Date().toISOString().slice(0, 10);
      const [places, packages, alerts, prefs, timeline, msgs] = await Promise.all([
        listPlaces(db),
        listMapPackages(db),
        listNotifications(db),
        loadPreferences(db),
        listTimelineForDate(db, todayKey),
        listPartnerMessages(db),
      ]);
      await pruneExpiredLocationPoints(db, prefs.historyRetention);
      set({
        savedPlaces: places,
        offlinePackages: packages,
        alerts,
        timelineEntries: timeline,
        partnerMessages: msgs,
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
      getDatabase()
        .then((db) => upsertPlace(db as unknown as SqliteExecutor, updated))
        .catch(() => { });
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
    get().sendPartnerMessage(message);
    const partnerLabel = get().partner.name || 'your partner';
    const alert: PairAlert = {
      id: `alert-${Date.now()}`,
      category: 'check_in',
      title: `You sent: ${message}`,
      description: `Delivered to ${partnerLabel} with your current confirmed location.`,
      timestamp: new Date().toISOString(),
      isRead: true,
      severity: 'info',
    };
    set((s) => ({
      alerts: [alert, ...s.alerts],
    }));
    getDatabase()
      .then((db) => upsertNotification(db as unknown as SqliteExecutor, alert))
      .catch(() => { });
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

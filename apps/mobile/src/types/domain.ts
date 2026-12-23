export type LocationConfidence = 'high' | 'medium' | 'low' | 'unavailable';

export type LocationPresentationState =
  | 'fresh'
  | 'approximate'
  | 'last_known'
  | 'stale'
  | 'unavailable';

export type TrackingAvailabilityStatus =
  | 'sharing_active'
  | 'sharing_paused'
  | 'permission_revoked'
  | 'precise_unavailable'
  | 'location_services_disabled'
  | 'tracking_unavailable'
  | 'background_restricted'
  | 'device_offline'
  | 'location_stale'
  | 'location_unavailable'
  | 'tracking_resumed';

export type TrackingProfile = 'balanced' | 'high_accuracy' | 'battery_saver';

export type HistoryRetention = '7d' | '30d' | '90d' | 'unlimited';

export type TransportMode =
  | 'walking'
  | 'running'
  | 'cycling'
  | 'driving'
  | 'transit'
  | 'unknown';

export type NetworkType = 'wifi' | '5g' | '4.5g' | '4g' | '3g' | 'offline';

export type PlaceCategory =
  | 'home'
  | 'work'
  | 'university'
  | 'gym'
  | 'cafe'
  | 'park'
  | 'heart'
  | 'custom';

export interface SelfProfile {
  name: string;
  initials: string;
  avatarId: string;
  moodEmoji?: string;
  moodText?: string;
  moodExpiresAt?: string;
}

export interface AppUpdateInfo {
  currentVersion: string;
  latestVersion: string;
  isForced: boolean;
  updateAvailable: boolean;
  releaseNotes: string;
  downloadUrl: string;
  sha256?: string;
  sizeBytes?: number;
  notifyUsers?: boolean;
  publishedAt?: string;
  checkedAt: string | null;
}

export interface Coordinates {
  latitude: number;
  longitude: number;
}

export interface LocationSample {
  id: string;
  coordinates: Coordinates;
  accuracyMeters: number;
  timestamp: string; // ISO-8601
  provider: 'gnss' | 'fused' | 'wifi' | 'cell';
  speedMps: number | null;
  headingDeg: number | null;
  confidence: LocationConfidence;
  presentationState: LocationPresentationState;
  isFiltered: boolean;
  rawCoordinates?: Coordinates;
  suspiciousReason?: string | null;
}

export interface PartnerProfile {
  id: string;
  name: string;
  email?: string;
  initials: string;
  avatarId?: string;
  avatarColor: string;
  isOnline: boolean;
  lastUpdatedAt: string;
  lastSeenAt?: string;
  location: LocationSample;
  currentPlaceName: string | null;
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
  movementStatus:
    | 'stationary'
    | 'walking'
    | 'running'
    | 'cycling'
    | 'driving'
    | 'unknown';
  trackingStatus: TrackingAvailabilityStatus;
  privacyMode?: 'exact' | 'bubble';
  moodEmoji?: string;
  moodText?: string;
  moodExpiresAt?: string;
  etaMinutes: number | null;
  etaDistanceKm: number | null;
  etaDestinationName: string | null;
  lastCheckIn?: {
    message: string;
    timestamp: string;
  } | null;
}

export interface SavedPlace {
  id: string;
  name: string;
  category: PlaceCategory;
  coordinates: Coordinates;
  radiusMeters: number;
  color: string;
  notifyArrival: boolean;
  notifyDeparture: boolean;
  monitoredPartnerId: string;
  createdAt: string;
}

export interface PlaceSuggestion {
  id: string;
  coordinates: Coordinates;
  visitCount: number;
  distinctDays: number;
  windowDays: number;
  avgDwellMinutes: number;
  suggestedCategory: PlaceCategory;
  areaLabel: string;
}

export interface TripStop {
  id: string;
  coordinates: Coordinates;
  label: string;
  arrivedAt: string;
  departedAt: string;
  dwellMinutes: number;
}

export interface JourneyPoint {
  coordinates: Coordinates;
  timestamp: string;
  speedMps: number | null;
  accuracyMeters: number;
  confidence: LocationConfidence;
}

export interface TimelineEntry {
  id: string;
  type: 'stay' | 'trip';
  title: string;
  subtitle: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  placeId?: string | null;
  originName?: string;
  destinationName?: string;
  distanceKm?: number;
  transportMode?: TransportMode;
  confidenceSummary?: LocationConfidence;
  hasMissingDataGap?: boolean;
  coordinates?: Coordinates;
  stops?: TripStop[];
  routePoints?: JourneyPoint[];
}

export interface PairAlert {
  id: string;
  category: 'geofence' | 'battery' | 'status' | 'check_in' | 'safety';
  title: string;
  description: string;
  timestamp: string;
  isRead: boolean;
  severity: 'info' | 'warning' | 'critical';
  placeName?: string;
}

export interface OfflineRegionPackage {
  id: string;
  name: string;
  subtitle: string;
  reason: string;
  bounds: {
    ne: Coordinates;
    sw: Coordinates;
  };
  minZoom: number;
  maxZoom: number;
  estimatedSizeMb: number;
  status: 'suggested' | 'downloading' | 'downloaded';
  progress: number; // 0..1
  downloadedAt?: string;
}

export interface PartnerMessage {
  id: string;
  sender: 'self' | 'partner' | 'system';
  kind?: 'text' | 'check_in' | 'system';
  text: string;
  timestamp: string;
  synced: boolean;
}

export interface SleepReportSummary {
  dateLabel: string;
  sleepStart: string;
  wakeTime: string;
  sleepStartAt?: string;
  wakeAt?: string;
  durationMinutes: number;
  confidenceNote: string;
}

export interface SleepSessionRecord {
  id: string;
  userId: string;
  dateKey: string;
  sleepStart: string;
  wakeTime: string;
  sleepStartAt?: string;
  wakeAt?: string;
  durationMinutes: number;
  isOngoing: boolean;
  confidenceNote: string;
  updatedAt: string;
}

export interface TrackingDiagnosticsSnapshot {
  locationRequestsPerHour: number;
  locationUpdatesReceived: number;
  averageAccuracyMeters: number;
  lastAcquisitionTimeMs: number;
  backgroundInterruptions: number;
  pendingSyncRecords: number;
  networkRequestsLastHour: number;
  rejectedOutliersCount: number;
  estimatedBatteryImpactPercentPerHour: number;
  activePolicyIntervalSec: number;
  activeState: 'stationary' | 'moving' | 'low_battery' | 'offline';
}

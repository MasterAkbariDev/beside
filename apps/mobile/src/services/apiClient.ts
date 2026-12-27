import { NetworkType, SleepSessionRecord } from '../types/domain';

export interface AuthResponse {
  userId: string;
  accessToken: string;
  refreshToken: string;
}

export async function apiRegister(
  baseUrl: string,
  email: string,
  name: string,
  password: string,
): Promise<AuthResponse> {
  const res = await fetch(`${baseUrl}/v1/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, name, password }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Registration failed');
  return data as AuthResponse;
}

export async function apiLogin(
  baseUrl: string,
  email: string,
  password: string,
): Promise<AuthResponse> {
  const res = await fetch(`${baseUrl}/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Login failed');
  return data as AuthResponse;
}

export async function apiRefreshToken(
  baseUrl: string,
  refreshToken: string,
): Promise<AuthResponse | null> {
  const res = await fetch(`${baseUrl}/v1/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken }),
  });
  if (!res.ok) return null;
  return (await res.json()) as AuthResponse;
}

export async function apiCreateInvite(
  baseUrl: string,
  accessToken: string,
): Promise<{ pairId: string; inviteCode: string }> {
  const res = await fetch(`${baseUrl}/v1/pairing/invite`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to create invite');
  return data as { pairId: string; inviteCode: string };
}

export async function apiAcceptInvite(
  baseUrl: string,
  accessToken: string,
  inviteCode: string,
): Promise<{ pairId: string; status: string }> {
  const res = await fetch(`${baseUrl}/v1/pairing/accept`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ inviteCode: inviteCode.trim().toUpperCase() }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to accept invite');
  return data as { pairId: string; status: string };
}

export async function apiForgotPassword(
  baseUrl: string,
  email: string,
): Promise<{ message: string }> {
  const res = await fetch(`${baseUrl}/v1/auth/forgot-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to request reset');
  return data as { message: string };
}

export async function apiResetPassword(
  baseUrl: string,
  email: string,
  code: string,
  newPassword: string,
): Promise<{ status: string }> {
  const res = await fetch(`${baseUrl}/v1/auth/reset-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, code, newPassword }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to reset password');
  return data as { status: string };
}

export interface ServerMessage {
  id: string;
  senderId: string;
  text: string;
  createdAt: string;
}

export interface PaginatedMessagesResponse {
  messages: ServerMessage[];
  hasMore: boolean;
  nextBefore?: string;
}

export async function apiListMessagesPage(
  baseUrl: string,
  accessToken: string,
  opts: { limit?: number; before?: string } = {},
): Promise<PaginatedMessagesResponse> {
  const params = new URLSearchParams();
  if (opts.limit) params.set('limit', String(opts.limit));
  if (opts.before) params.set('before', opts.before);
  const qs = params.toString();
  const res = await fetch(`${baseUrl}/v1/messages${qs ? `?${qs}` : ''}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return { messages: [], hasMore: false };
  const data = (await res.json()) as {
    messages?: ServerMessage[];
    hasMore?: boolean;
    nextBefore?: string;
  };
  return {
    messages: data.messages ?? [],
    hasMore: Boolean(data.hasMore),
    nextBefore: data.nextBefore || undefined,
  };
}

export async function apiListMessages(
  baseUrl: string,
  accessToken: string,
): Promise<ServerMessage[]> {
  const page = await apiListMessagesPage(baseUrl, accessToken, { limit: 100 });
  return page.messages;
}

export async function apiPostMessage(
  baseUrl: string,
  accessToken: string,
  id: string,
  text: string,
): Promise<boolean> {
  const res = await fetch(`${baseUrl}/v1/messages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ id, text }),
  });
  return res.ok;
}

export interface ServerLocationItem {
  id: string;
  userId: string;
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  speedMps: number | null;
  confidence: string;
  recordedAt: string;
}

export interface PaginatedHistoryResponse {
  locations: ServerLocationItem[];
  hasMore: boolean;
  nextBefore?: string;
  notModified?: boolean;
  etag?: string;
}

export async function apiGetHistoryPage(
  baseUrl: string,
  accessToken: string,
  opts: { limit?: number; days?: number; before?: string; since?: string; etag?: string } = {},
): Promise<PaginatedHistoryResponse> {
  const params = new URLSearchParams();
  if (opts.limit) params.set('limit', String(opts.limit));
  if (opts.days) params.set('days', String(opts.days));
  if (opts.before) params.set('before', opts.before);
  if (opts.since) params.set('since', opts.since);
  const qs = params.toString();
  const headers: Record<string, string> = { Authorization: `Bearer ${accessToken}` };
  if (opts.etag) headers['If-None-Match'] = opts.etag;
  const res = await fetch(`${baseUrl}/v1/history${qs ? `?${qs}` : ''}`, {
    headers,
  });
  if (res.status === 304) {
    return { locations: [], hasMore: false, notModified: true, etag: opts.etag };
  }
  if (!res.ok) return { locations: [], hasMore: false };
  const etag = res.headers.get('etag') || res.headers.get('ETag') || undefined;
  const data = (await res.json()) as {
    locations?: ServerLocationItem[];
    hasMore?: boolean;
    nextBefore?: string;
  };
  return {
    locations: data.locations ?? [],
    hasMore: Boolean(data.hasMore),
    nextBefore: data.nextBefore || undefined,
    etag,
  };
}

export async function apiGetHistory(
  baseUrl: string,
  accessToken: string,
): Promise<ServerLocationItem[]> {
  const page = await apiGetHistoryPage(baseUrl, accessToken, { limit: 1500 });
  return page.locations;
}

export interface ServerPairingStatus {
  isPaired: boolean;
  pairId?: string;
  inviteCode?: string;
  status?: string;
  self?: {
    id: string;
    name: string;
    email: string;
    avatarId: string;
    trackingStatus?: string;
    privacyMode?: 'exact' | 'bubble';
    privacyRadiusM?: number;
    quietStart?: string;
    quietEnd?: string;
  };
  partner?: {
    id: string;
    name: string;
    email: string;
    avatarId: string;
    batteryPercent: number;
    isCharging: boolean;
    networkType: NetworkType;
    carrierName?: string;
    wifiSsid?: string;
    signalStrengthLevel?: number;
    movementStatus: 'stationary' | 'walking' | 'running' | 'cycling' | 'driving' | 'unknown';
    trackingStatus?: string;
    privacyMode?: 'exact' | 'bubble';
    moodEmoji?: string;
    moodText?: string;
    moodExpiresAt?: string;
    lastSeenAt: string;
    lastLocationAt?: string;
    isPhoneActive?: boolean;
    lastPhoneActivityAt?: string;
    isLikelySleeping?: boolean;
    sleepStartedAt?: string;
    currentAppName?: string;
  } | null;
}

export async function apiGetPairingStatus(
  baseUrl: string,
  accessToken: string,
): Promise<{ status: number; data: ServerPairingStatus | null }> {
  const res = await fetch(`${baseUrl}/v1/pairing/status`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return { status: res.status, data: null };
  return { status: res.status, data: (await res.json()) as ServerPairingStatus };
}

export async function apiUpdateProfile(
  baseUrl: string,
  accessToken: string,
  payload: { name?: string; avatarId?: string },
): Promise<boolean> {
  const res = await fetch(`${baseUrl}/v1/profile`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(payload),
  });
  return res.ok;
}

export async function apiUnpair(
  baseUrl: string,
  accessToken: string,
): Promise<boolean> {
  const res = await fetch(`${baseUrl}/v1/pairing`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  return res.ok;
}

export async function apiUpdateStatus(
  baseUrl: string,
  accessToken: string,
  payload: {
    trackingStatus: string;
    batteryPercent?: number;
    isCharging?: boolean;
    networkType?: string;
    carrierName?: string;
    wifiSsid?: string;
    signalStrengthLevel?: number;
    movementStatus?: string;
    isPhoneActive?: boolean;
    lastPhoneActivityAt?: string;
    isLikelySleeping?: boolean;
    sleepStartedAt?: string;
    currentAppName?: string;
  },
): Promise<boolean> {
  const res = await fetch(`${baseUrl}/v1/status`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(payload),
  });
  return res.ok;
}

export async function apiSyncLocations(
  baseUrl: string,
  accessToken: string,
  payload: {
    batteryPercent: number;
    isCharging: boolean;
    networkType: string;
    carrierName?: string;
    wifiSsid?: string;
    signalStrengthLevel?: number;
    movementStatus: string;
    isPhoneActive?: boolean;
    lastPhoneActivityAt?: string;
    isLikelySleeping?: boolean;
    sleepStartedAt?: string;
    currentAppName?: string;
    isBackfill?: boolean;
    isImported?: boolean;
    samples: {
      id: string;
      latitude: number;
      longitude: number;
      accuracyMeters: number;
      speedMps: number | null;
      confidence: string;
      recordedAt: string;
      isBackfill?: boolean;
    }[];
  },
): Promise<boolean> {
  const res = await fetch(`${baseUrl}/v1/sync/locations`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(payload),
  });
  return res.ok;
}

export async function apiListSleep(
  baseUrl: string,
  accessToken: string,
): Promise<SleepSessionRecord[]> {
  const res = await fetch(`${baseUrl}/v1/sleep`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return [];
  const data = (await res.json()) as { sessions?: SleepSessionRecord[] };
  return data.sessions ?? [];
}

export async function apiUpsertSleep(
  baseUrl: string,
  accessToken: string,
  payload: {
    id?: string;
    dateKey: string;
    sleepStart: string;
    wakeTime: string;
    sleepStartAt?: string;
    wakeAt?: string;
    durationMinutes: number;
    isOngoing: boolean;
    confidenceNote: string;
  },
): Promise<boolean> {
  const res = await fetch(`${baseUrl}/v1/sleep`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(payload),
  });
  return res.ok;
}


export interface ServerPlaceItem {
  id: string;
  name: string;
  category: 'home' | 'work' | 'university' | 'gym' | 'cafe' | 'park' | 'heart' | 'custom';
  latitude: number;
  longitude: number;
  radiusMeters: number;
  color: string;
  notifyArrival: boolean;
  notifyDeparture: boolean;
  ownerUserId?: string;
  createdAt: string;
}

export async function apiListPlaces(
  baseUrl: string,
  accessToken: string,
): Promise<ServerPlaceItem[] | null> {
  const res = await fetch(`${baseUrl}/v1/places`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { places?: ServerPlaceItem[] };
  return data.places ?? [];
}

export async function apiUpsertPlace(
  baseUrl: string,
  accessToken: string,
  place: {
    id: string;
    name: string;
    category: string;
    latitude: number;
    longitude: number;
    radiusMeters: number;
    color: string;
    notifyArrival: boolean;
    notifyDeparture: boolean;
    createdAt: string;
  },
): Promise<ServerPlaceItem | null> {
  const res = await fetch(`${baseUrl}/v1/places`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(place),
  });
  if (!res.ok) return null;
  return (await res.json()) as ServerPlaceItem;
}

export async function apiDeletePlace(
  baseUrl: string,
  accessToken: string,
  id: string,
): Promise<boolean> {
  const res = await fetch(`${baseUrl}/v1/places/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  return res.ok;
}

export interface OtaLatestResponse {
  hasUpdate: boolean;
  version?: string;
  runtimeVersion: string;
  sha256?: string;
  sizeBytes?: number;
  bundleUrl?: string;
  releaseNotes?: string;
  isMandatory?: boolean;
  createdAt?: string;
}

export async function apiGetOtaLatest(
  baseUrl: string,
  runtimeVersion: string,
): Promise<OtaLatestResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(
      `${baseUrl}/v1/ota/latest?runtimeVersion=${encodeURIComponent(runtimeVersion)}`,
      { signal: controller.signal },
    );
    if (!res.ok) {
      return { hasUpdate: false, runtimeVersion };
    }
    return (await res.json()) as OtaLatestResponse;
  } catch {
    return { hasUpdate: false, runtimeVersion };
  } finally {
    clearTimeout(timer);
  }
}

// --- Additive Upgrade APIs ---

export interface PrivacySettings {
  privacyMode: 'exact' | 'bubble';
  privacyRadiusM: number;
  quietStart: string;
  quietEnd: string;
  sharingPaused: boolean;
  trackingStatus: string;
}

export async function apiGetPrivacySettings(
  baseUrl: string,
  accessToken: string,
): Promise<PrivacySettings | null> {
  const res = await fetch(`${baseUrl}/v1/privacy/settings`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return null;
  return (await res.json()) as PrivacySettings;
}

export async function apiUpdatePrivacySettings(
  baseUrl: string,
  accessToken: string,
  patch: Partial<PrivacySettings>,
): Promise<PrivacySettings | null> {
  const res = await fetch(`${baseUrl}/v1/privacy/settings`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(patch),
  });
  if (!res.ok) return null;
  return (await res.json()) as PrivacySettings;
}

export async function apiGetProximity(
  baseUrl: string,
  accessToken: string,
): Promise<{ enabled: boolean; radiusMeters: number } | null> {
  const res = await fetch(`${baseUrl}/v1/proximity`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return null;
  return (await res.json()) as { enabled: boolean; radiusMeters: number };
}

export async function apiUpdateProximity(
  baseUrl: string,
  accessToken: string,
  patch: { enabled?: boolean; radiusMeters?: number },
): Promise<{ enabled: boolean; radiusMeters: number } | null> {
  const res = await fetch(`${baseUrl}/v1/proximity`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(patch),
  });
  if (!res.ok) return null;
  return (await res.json()) as { enabled: boolean; radiusMeters: number };
}

export async function apiUpdateMood(
  baseUrl: string,
  accessToken: string,
  payload: { emoji: string; text: string; ttlHours?: number },
): Promise<{ emoji: string; text: string; expiresAt: string } | null> {
  const res = await fetch(`${baseUrl}/v1/mood`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) return null;
  return (await res.json()) as { emoji: string; text: string; expiresAt: string };
}

export async function apiSendPoke(
  baseUrl: string,
  accessToken: string,
  message?: string,
): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch(`${baseUrl}/v1/poke`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ message: message ?? '' }),
  });
  if (res.ok) return { ok: true };
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  return { ok: false, error: data.error || 'Could not send nudge' };
}

export type NoteFontStyle =
  | 'love'
  | 'serif'
  | 'modern'
  | 'mono'
  | 'script'
  | 'handwritten'
  | 'playful'
  | 'editorial';
export type NoteThemeColor = 'rose' | 'gold' | 'mint' | 'ocean' | 'berry' | 'cream';

export interface NoteTextElement {
  id: string;
  text: string;
  x: number; // normalized 0..1 relative to canvas width
  y: number; // normalized 0..1 relative to canvas height
  fontStyle: NoteFontStyle;
  fontSize: number;
  color: string;
  rotation: number;
  align: 'left' | 'center' | 'right';
}

export interface StickyNoteData {
  text: string;
  updatedBy: string;
  updatedAt: string;
  fontStyle?: NoteFontStyle;
  themeColor?: NoteThemeColor;
  drawingJson?: string;
  elementsJson?: string;
}

export async function apiGetStickyNote(
  baseUrl: string,
  accessToken: string,
): Promise<StickyNoteData | null> {
  const res = await fetch(`${baseUrl}/v1/notes/sticky`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return null;
  return (await res.json()) as StickyNoteData;
}

export async function apiPutStickyNote(
  baseUrl: string,
  accessToken: string,
  text: string,
  fontStyle: NoteFontStyle = 'modern',
  themeColor: NoteThemeColor = 'rose',
  drawingJson?: string,
  elementsJson?: string,
): Promise<StickyNoteData | null> {
  const body: Record<string, unknown> = { text, fontStyle, themeColor };
  if (drawingJson !== undefined) {
    body.drawingJson = drawingJson;
  }
  if (elementsJson !== undefined) {
    body.elementsJson = elementsJson;
  }
  const res = await fetch(`${baseUrl}/v1/notes/sticky`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) return null;
  return (await res.json()) as StickyNoteData;
}

export interface CountdownItem {
  id: string;
  title: string;
  targetAt: string;
  emoji: string;
  repeat?: 'none' | 'yearly';
  createdBy: string;
  createdAt: string;
}

export async function apiListCountdowns(
  baseUrl: string,
  accessToken: string,
): Promise<CountdownItem[]> {
  const res = await fetch(`${baseUrl}/v1/countdowns`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return [];
  const data = (await res.json()) as { countdowns?: CountdownItem[] };
  return data.countdowns ?? [];
}

export async function apiCreateCountdown(
  baseUrl: string,
  accessToken: string,
  payload: { title: string; targetAt: string; emoji: string; repeat?: 'none' | 'yearly' },
): Promise<CountdownItem | null> {
  const res = await fetch(`${baseUrl}/v1/countdowns`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) return null;
  return (await res.json()) as CountdownItem;
}

export async function apiDeleteCountdown(
  baseUrl: string,
  accessToken: string,
  id: string,
): Promise<boolean> {
  const res = await fetch(`${baseUrl}/v1/countdowns/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  return res.ok;
}

export interface ChecklistItem {
  id: string;
  text: string;
  completed: boolean;
  createdBy: string;
  updatedAt: string;
}

export async function apiListChecklist(
  baseUrl: string,
  accessToken: string,
): Promise<ChecklistItem[]> {
  const res = await fetch(`${baseUrl}/v1/checklist`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return [];
  const data = (await res.json()) as { items?: ChecklistItem[] };
  return data.items ?? [];
}

export async function apiCreateChecklistItem(
  baseUrl: string,
  accessToken: string,
  text: string,
): Promise<ChecklistItem | null> {
  const res = await fetch(`${baseUrl}/v1/checklist`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ text }),
  });
  if (!res.ok) return null;
  return (await res.json()) as ChecklistItem;
}

export async function apiToggleChecklistItem(
  baseUrl: string,
  accessToken: string,
  id: string,
  completed: boolean,
): Promise<ChecklistItem | null> {
  const res = await fetch(`${baseUrl}/v1/checklist/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ completed }),
  });
  if (!res.ok) return null;
  return (await res.json()) as ChecklistItem;
}

export async function apiDeleteChecklistItem(
  baseUrl: string,
  accessToken: string,
  id: string,
): Promise<boolean> {
  const res = await fetch(`${baseUrl}/v1/checklist/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  return res.ok;
}

export interface ShareLinkItem {
  id: string;
  label: string;
  expiresAt: string;
  revoked: boolean;
  expired: boolean;
  createdAt: string;
}

export async function apiListShareLinks(
  baseUrl: string,
  accessToken: string,
): Promise<ShareLinkItem[]> {
  const res = await fetch(`${baseUrl}/v1/share-links`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return [];
  const data = (await res.json()) as { links?: ShareLinkItem[] };
  return data.links ?? [];
}

export async function apiCreateShareLink(
  baseUrl: string,
  accessToken: string,
  payload: { duration: '1h' | '4h' | 'eod'; label?: string },
): Promise<{ id: string; label: string; url: string; expiresAt: string } | null> {
  const res = await fetch(`${baseUrl}/v1/share-links`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) return null;
  return (await res.json()) as { id: string; label: string; url: string; expiresAt: string };
}

export async function apiRevokeShareLink(
  baseUrl: string,
  accessToken: string,
  id: string,
): Promise<boolean> {
  const res = await fetch(`${baseUrl}/v1/share-links/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  return res.ok;
}

export interface DeviceSessionItem {
  id: string;
  deviceLabel: string;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
  revoked: boolean;
  isCurrent: boolean;
}

export async function apiListSessions(
  baseUrl: string,
  accessToken: string,
): Promise<DeviceSessionItem[]> {
  const res = await fetch(`${baseUrl}/v1/auth/sessions`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return [];
  const data = (await res.json()) as { sessions?: DeviceSessionItem[] };
  return data.sessions ?? [];
}

export async function apiRevokeSession(
  baseUrl: string,
  accessToken: string,
  id: string,
): Promise<boolean> {
  const res = await fetch(`${baseUrl}/v1/auth/sessions/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  return res.ok;
}

export async function apiRevokeAllSessions(
  baseUrl: string,
  accessToken: string,
  exceptCurrent = true,
): Promise<boolean> {
  const res = await fetch(`${baseUrl}/v1/auth/sessions/revoke-all`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ exceptCurrent }),
  });
  return res.ok;
}

export interface WebhookItem {
  id: string;
  url: string;
  events: string[];
  includeCoords: boolean;
  enabled: boolean;
  allowLan: boolean;
  lastStatus: string;
  lastError: string;
  createdAt: string;
}

export async function apiListWebhooks(
  baseUrl: string,
  accessToken: string,
): Promise<WebhookItem[]> {
  const res = await fetch(`${baseUrl}/v1/webhooks`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return [];
  const data = (await res.json()) as { webhooks?: WebhookItem[] };
  return data.webhooks ?? [];
}

export async function apiCreateWebhook(
  baseUrl: string,
  accessToken: string,
  payload: { url: string; events?: string[]; includeCoords?: boolean; allowLan?: boolean },
): Promise<{ id: string; secret: string; error?: string }> {
  const res = await fetch(`${baseUrl}/v1/webhooks`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as { id?: string; secret?: string; error?: string };
  if (!res.ok) return { id: '', secret: '', error: data.error || 'Could not create webhook' };
  return { id: data.id || '', secret: data.secret || '' };
}

export async function apiDeleteWebhook(
  baseUrl: string,
  accessToken: string,
  id: string,
): Promise<boolean> {
  const res = await fetch(`${baseUrl}/v1/webhooks/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  return res.ok;
}

export async function apiDownloadExport(
  baseUrl: string,
  accessToken: string,
  format: 'gpx' | 'geojson' | 'csv',
  scope: 'self' | 'pair' = 'self',
): Promise<string | null> {
  const res = await fetch(`${baseUrl}/v1/export?format=${format}&scope=${scope}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return null;
  return res.text();
}

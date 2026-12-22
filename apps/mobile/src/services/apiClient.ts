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

export async function apiListMessages(
  baseUrl: string,
  accessToken: string,
): Promise<ServerMessage[]> {
  const res = await fetch(`${baseUrl}/v1/messages`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return [];
  const data = (await res.json()) as { messages?: ServerMessage[] };
  return data.messages ?? [];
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

export async function apiGetHistory(
  baseUrl: string,
  accessToken: string,
): Promise<ServerLocationItem[]> {
  const res = await fetch(`${baseUrl}/v1/history`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return [];
  const data = (await res.json()) as { locations?: ServerLocationItem[] };
  return data.locations ?? [];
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
    samples: {
      id: string;
      latitude: number;
      longitude: number;
      accuracyMeters: number;
      speedMps: number | null;
      confidence: string;
      recordedAt: string;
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

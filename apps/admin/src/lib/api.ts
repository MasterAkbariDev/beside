export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const res = await fetch(`/admin/api${path}`, {
    credentials: 'same-origin',
    headers: {
      ...(options.body instanceof FormData
        ? {}
        : { 'Content-Type': 'application/json' }),
      ...options.headers,
    },
    ...options,
  });
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }
  if (!res.ok) {
    const msg =
      (data && typeof data === 'object' && 'error' in data && typeof (data as { error?: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `Request failed (${res.status})`);
    throw new ApiError(msg, res.status);
  }
  return data as T;
}

export function uploadWithProgress<T>(
  path: string,
  formData: FormData,
  onProgress: (percent: number) => void,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/admin/api${path}`, true);
    xhr.withCredentials = true;
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        onProgress(Math.round((ev.loaded / ev.total) * 100));
      }
    };
    xhr.onerror = () => reject(new ApiError('Network upload error', 0));
    xhr.onload = () => {
      let data: unknown = null;
      try {
        data = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        data = { error: xhr.responseText };
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(data as T);
      } else {
        const msg =
          data && typeof data === 'object' && 'error' in data && typeof (data as { error?: unknown }).error === 'string'
            ? (data as { error: string }).error
            : `Upload failed (${xhr.status})`;
        reject(new ApiError(msg, xhr.status));
      }
    };
    xhr.send(formData);
  });
}

export interface SeriesBucket {
  label: string;
  users: number;
  locations: number;
  messages: number;
  sleepSessions: number;
}

export interface OtaManifest {
  version: string;
  runtimeVersion: string;
  sha256: string;
  sizeBytes: number;
  bundlePath: string;
  releaseNotes: string;
  isMandatory: boolean;
  createdAt: string;
}

export interface OverviewResponse {
  counts: {
    users: number;
    activePairs: number;
    pendingPairs: number;
    locations: number;
    messages: number;
    sleepSessions: number;
    activeResets: number;
  };
  apk: {
    version: string;
    isForced: boolean;
    notes: string;
    downloadUrl: string;
    defaultUrl: string;
    publishedAt: string;
    exists: boolean;
    sizeBytes: number;
    modifiedAt: string;
    sha256: string;
  };
  ota: OtaManifest | null;
  runtime: {
    uptimeSeconds: number;
    goroutines: number;
    heapBytes: number;
    sysBytes: number;
    dbSizeBytes: number;
    goVersion: string;
    hub: {
      activeRooms: number;
      activeSubscribers: number;
      publishedCount: number;
      droppedCount: number;
    };
  };
  series7d: SeriesBucket[];
}

export interface AnalyticsResponse {
  range: string;
  series: SeriesBucket[];
  movement: Record<string, number>;
  networks: Record<string, number>;
  activePairs: number;
  totalUsers: number;
}

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  createdAt: string;
  batteryPercent: number;
  isCharging: boolean;
  networkType: string;
  movementStatus: string;
  trackingStatus: string;
  lastSeenAt: string;
  isLikelySleeping: boolean;
  pairId: string;
}

export interface AdminPair {
  id: string;
  userA: string;
  userB: string;
  userAEmail: string;
  userBEmail: string;
  inviteCode: string;
  status: string;
  createdAt: string;
  locationCount: number;
  messageCount: number;
}

export interface AdminReset {
  id: number;
  email: string;
  maskedCode: string;
  expiresAt: string;
  used: boolean;
  createdAt: string;
}

export interface AppVersionRow {
  id: number;
  version: string;
  versionCode?: number;
  runtimeVersion?: string;
  isForced: boolean;
  releaseNotes: string;
  downloadUrl: string;
  createdAt: string;
}

export interface OtaBundleInfo {
  name: string;
  sizeBytes: number;
  modifiedAt: string;
  sha256: string;
  active: boolean;
}

export interface AuditLogRow {
  id: number;
  level: string;
  action: string;
  detail: string;
  createdAt: string;
}

export interface SettingsResponse {
  publicBaseUrl: string;
  httpsRequest: boolean;
  secureCookie: boolean;
  jwtUsingDefault: boolean;
  adminUsingDefault: boolean;
  sessionTtlHours: number;
  goVersion: string;
  uptimeSeconds: number;
  diskUsage: {
    downloadsBytes: number;
    otaBundlesBytes: number;
  };
}

import { Coordinates } from '../../../types/domain';

/**
 * iOS Native Location Capability Contract (Phase 10 preparation).
 * Note: iOS Core Location background execution differs fundamentally from Android
 * Fused Location + Foreground Service; iOS relies on Significant Location Changes,
 * CLMonitor/Region Monitoring, CLVisit events, and CLBackgroundActivitySession
 * rather than arbitrary persistent foreground-service polling.
 */
export interface IosLocationProviderContract {
  requestWhenInUseAuthorization(): Promise<'authorized' | 'denied' | 'restricted'>;
  requestAlwaysAuthorization(): Promise<'authorized' | 'denied' | 'restricted'>;
  startSignificantLocationChanges(): Promise<void>;
  stopSignificantLocationChanges(): Promise<void>;
  startVisitsMonitoring(): Promise<void>;
  stopVisitsMonitoring(): Promise<void>;
  startRegionMonitoring(regions: Array<{
    id: string;
    center: Coordinates;
    radiusMeters: number;
  }>): Promise<void>;
  beginBackgroundActivitySession(reason: string): Promise<{ sessionId: string }>;
  endBackgroundActivitySession(sessionId: string): Promise<void>;
}

export const IOS_PLATFORM_LIMITATIONS = {
  maxMonitoredRegions: 20,
  supportsPersistentForegroundNotificationService: false,
  supportsArbitraryAppUsageStats: false,
  supportsCallStateMonitoring: false,
} as const;

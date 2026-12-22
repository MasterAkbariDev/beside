import React, { useEffect } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowLeft, Crosshair, Play, Shield, Square } from 'lucide-react-native';
import { useTheme } from '../src/theme/ThemeProvider';
import { useAppStore } from '../src/stores/useAppStore';
import { SurfaceCard } from '../src/components/SurfaceCard';
import { StatusPill } from '../src/components/StatusPill';
import { SnappyPressable } from '../src/components/SnappyPressable';
import { formatRelativeTime, formatTrackingStatus } from '../src/utils/format';

export default function DiagnosticsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { theme } = useTheme();
  const diagnostics = useAppStore((s) => s.diagnostics);
  const trackingProfile = useAppStore((s) => s.trackingProfile);
  const selfTrackingStatus = useAppStore((s) => s.selfTrackingStatus);
  const foregroundTrackingActive = useAppStore(
    (s) => s.foregroundTrackingActive,
  );
  const pendingQueueCount = useAppStore((s) => s.pendingQueueCount);
  const oldestQueuedAt = useAppStore((s) => s.oldestQueuedAt);
  const lastSuccessfulSyncAt = useAppStore((s) => s.lastSuccessfulSyncAt);
  const lastSyncError = useAppStore((s) => s.lastSyncError);
  const sharingPaused = useAppStore((s) => s.sharingPaused);
  const trackingEnv = useAppStore((s) => s.trackingEnv);
  const selfLocation = useAppStore((s) => s.selfLocation);
  const sampleNativeLocation = useAppStore((s) => s.sampleNativeLocation);
  const toggleForegroundTracking = useAppStore(
    (s) => s.toggleForegroundTracking,
  );
  const requestLocationPermissions = useAppStore(
    (s) => s.requestLocationPermissions,
  );
  const refreshTrackingEnvironment = useAppStore(
    (s) => s.refreshTrackingEnvironment,
  );

  useEffect(() => {
    refreshTrackingEnvironment().catch(() => {});
  }, [refreshTrackingEnvironment]);

  const statusMeta = formatTrackingStatus(selfTrackingStatus);

  const rows: [string, string][] = [
    ['Tracking Availability', statusMeta.label],
    ['Foreground Service', foregroundTrackingActive ? 'Running' : 'Stopped'],
    ['Active Tracking Profile', trackingProfile],
    ['Active Policy State', diagnostics.activeState],
    ['Target Interval', `${diagnostics.activePolicyIntervalSec}s`],
    ['Location Requests / hr', `${diagnostics.locationRequestsPerHour}`],
    ['Location Updates Received', `${diagnostics.locationUpdatesReceived}`],
    ['Average Accuracy', `±${Math.round(diagnostics.averageAccuracyMeters)}m`],
    ['Last GPS Acquisition Time', `${diagnostics.lastAcquisitionTimeMs} ms`],
    ['Background Interruptions', `${diagnostics.backgroundInterruptions}`],
    ['Pending Sync Queue', `${Math.max(diagnostics.pendingSyncRecords, pendingQueueCount)}`],
    ['Oldest Queued Sample', oldestQueuedAt ? formatRelativeTime(oldestQueuedAt) : 'None'],
    ['Last Successful Sync', lastSuccessfulSyncAt ? formatRelativeTime(lastSuccessfulSyncAt) : 'Not yet'],
    ['Last Sync Error', lastSyncError ? lastSyncError.slice(0, 60) : 'None'],
    ['Sharing Paused', sharingPaused ? 'Yes (user paused)' : 'No'],
    ['Last Fix Age', selfLocation.timestamp ? formatRelativeTime(selfLocation.timestamp) : 'Unavailable'],
    ['Battery Optimization Ignored', trackingEnv?.isIgnoringBatteryOptimizations ? 'Yes' : 'Restricted'],
    ['Network Type', trackingEnv?.networkType ?? 'Unknown'],
    ['Network Requests (1h)', `${diagnostics.networkRequestsLastHour}`],
    ['Rejected Outliers', `${diagnostics.rejectedOutliersCount}`],
    [
      'Est. Battery Impact (where measurable)',
      `${diagnostics.estimatedBatteryImpactPercentPerHour}% / hr`,
    ],
  ];

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: theme.colors.background, paddingTop: insets.top + 8 },
      ]}
    >
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={8}>
          <ArrowLeft size={20} color={theme.colors.primaryText} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: theme.colors.primaryText }]}>
            Tracking Diagnostics
          </Text>
          <Text style={[styles.subtitle, { color: theme.colors.secondaryText }]}>
            Native Fused Location & adaptive engine telemetry
          </Text>
        </View>
        <StatusPill
          label={statusMeta.isHealthy ? 'Healthy' : 'Restricted'}
          tone={statusMeta.isHealthy ? 'accent' : 'warning'}
          dot
        />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.actionsRow}>
          <SnappyPressable
            onPress={() => requestLocationPermissions()}
            style={[
              styles.actionBtn,
              {
                backgroundColor: theme.colors.elevatedSurface,
                borderColor: theme.colors.border,
                borderRadius: theme.radii.card,
              },
            ]}
          >
            <Shield size={15} color={theme.colors.secondaryAccent} />
            <Text style={{ color: theme.colors.primaryText, fontSize: 12, fontWeight: '600' }}>
              Permissions
            </Text>
          </SnappyPressable>

          <SnappyPressable
            onPress={() => sampleNativeLocation()}
            style={[
              styles.actionBtn,
              {
                backgroundColor: theme.colors.accentSubtle,
                borderColor: theme.colors.primaryAccent,
                borderRadius: theme.radii.card,
              },
            ]}
          >
            <Crosshair size={15} color={theme.colors.primaryAccent} />
            <Text style={{ color: theme.colors.primaryAccent, fontSize: 12, fontWeight: '700' }}>
              Sample Fix
            </Text>
          </SnappyPressable>

          <SnappyPressable
            onPress={() => toggleForegroundTracking()}
            style={[
              styles.actionBtn,
              {
                backgroundColor: foregroundTrackingActive
                  ? theme.colors.dangerSubtle
                  : theme.colors.partnerWarmthSubtle,
                borderColor: foregroundTrackingActive
                  ? theme.colors.danger
                  : theme.colors.partnerWarmth,
                borderRadius: theme.radii.card,
              },
            ]}
          >
            {foregroundTrackingActive ? (
              <Square size={14} color={theme.colors.danger} />
            ) : (
              <Play size={14} color={theme.colors.partnerWarmth} />
            )}
            <Text
              style={{
                color: foregroundTrackingActive
                  ? theme.colors.danger
                  : theme.colors.partnerWarmth,
                fontSize: 12,
                fontWeight: '700',
              }}
            >
              {foregroundTrackingActive ? 'Stop Service' : 'Start Service'}
            </Text>
          </SnappyPressable>
        </View>

        <SurfaceCard>
          {rows.map(([label, value], idx) => (
            <View
              key={label}
              style={[
                styles.row,
                idx < rows.length - 1 && {
                  borderBottomWidth: StyleSheet.hairlineWidth,
                  borderBottomColor: theme.colors.border,
                },
              ]}
            >
              <Text style={[styles.label, { color: theme.colors.secondaryText }]}>
                {label}
              </Text>
              <Text style={[styles.value, { color: theme.colors.primaryText }]}>
                {value}
              </Text>
            </View>
          ))}
        </SurfaceCard>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  title: { fontSize: 19, fontWeight: '700' },
  subtitle: { fontSize: 12 },
  content: { padding: 16, gap: 12, paddingBottom: 40 },
  actionsRow: { flexDirection: 'row', gap: 8 },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderWidth: 1,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 11,
  },
  label: { fontSize: 13 },
  value: { fontSize: 13, fontWeight: '600' },
});

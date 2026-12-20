import React, { useCallback, useEffect, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowLeft, CheckCircle2, Download, RefreshCw, RotateCcw, Sparkles } from 'lucide-react-native';
import { useTheme } from '../src/theme/ThemeProvider';
import { useAppStore } from '../src/stores/useAppStore';
import { SurfaceCard } from '../src/components/SurfaceCard';
import { StatusPill } from '../src/components/StatusPill';
import { SnappyPressable } from '../src/components/SnappyPressable';
import { apiGetOtaLatest } from '../src/services/apiClient';
import {
  downloadAndApplyNativeOta,
  getNativeOtaStatus,
  NativeOtaStatus,
  restartNativeApp,
  rollbackNativeOtaBundle,
} from '../src/features/tracking/providers/nativeBridge';

function compareSemVer(a: string, b: string): number {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export default function UpdatesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { theme } = useTheme();
  const updateInfo = useAppStore((s) => s.updateInfo);
  const serverBaseUrl = useAppStore((s) => s.serverBaseUrl);
  const checkForUpdates = useAppStore((s) => s.checkForUpdates);

  const [checking, setChecking] = useState(false);
  const [downloadingQuick, setDownloadingQuick] = useState(false);
  const [quickReleaseNotes, setQuickReleaseNotes] = useState('');
  const [statusNote, setStatusNote] = useState('');
  const [quickStatus, setQuickStatus] = useState<NativeOtaStatus>({
    activeVersion: updateInfo.currentVersion,
    pendingVersion: '',
    runtimeVersion: updateInfo.currentVersion,
    hasOtaBundle: false,
    lastError: '',
  });

  const syncQuickUpdates = useCallback(async () => {
    const status = await getNativeOtaStatus();
    setQuickStatus(status);
    const latest = await apiGetOtaLatest(serverBaseUrl, status.runtimeVersion);
    if (latest.releaseNotes) {
      setQuickReleaseNotes(latest.releaseNotes);
    }

    if (
      latest.hasUpdate &&
      latest.version &&
      latest.bundleUrl &&
      latest.version !== status.activeVersion &&
      latest.version !== status.pendingVersion
    ) {
      setDownloadingQuick(true);
      const res = await downloadAndApplyNativeOta(
        latest.bundleUrl,
        latest.version,
        latest.runtimeVersion,
        latest.sha256 ?? '',
      );
      setDownloadingQuick(false);
      setStatusNote(res.message);
      const refreshed = await getNativeOtaStatus();
      setQuickStatus(refreshed);
    }
  }, [serverBaseUrl]);

  useEffect(() => {
    Promise.allSettled([checkForUpdates(), syncQuickUpdates()]).catch(() => {});
  }, [checkForUpdates, syncQuickUpdates]);

  const onCheck = async () => {
    setChecking(true);
    setStatusNote('');
    try {
      await Promise.allSettled([checkForUpdates(), syncQuickUpdates()]);
    } finally {
      setChecking(false);
    }
  };

  const onApplyNow = async () => {
    await restartNativeApp();
  };

  const onRestoreOriginal = async () => {
    const ok = await rollbackNativeOtaBundle();
    if (ok) {
      setStatusNote('Restoring previous version…');
      await restartNativeApp();
    }
  };

  // Single unified version currently running on this phone
  const currentVersion = quickStatus.activeVersion || updateInfo.currentVersion;
  const hasPending = Boolean(quickStatus.pendingVersion);
  const hasFullUpdate =
    updateInfo.updateAvailable &&
    compareSemVer(updateInfo.latestVersion, currentVersion) > 0;

  const pillLabel = downloadingQuick
    ? 'Updating…'
    : hasFullUpdate
      ? updateInfo.isForced
        ? 'Update Required'
        : 'Update Available'
      : hasPending
        ? 'Ready to Apply'
        : 'Up to Date';

  const pillTone =
    hasFullUpdate && updateInfo.isForced
      ? 'danger'
      : hasFullUpdate || hasPending
        ? 'warning'
        : 'accent';

  const cardTitle = downloadingQuick
    ? 'Downloading Update…'
    : hasFullUpdate
      ? `Version ${updateInfo.latestVersion} Available`
      : hasPending
        ? `Version ${quickStatus.pendingVersion} Ready`
        : `Beside v${currentVersion}`;

  const cardBody = downloadingQuick
    ? 'Downloading the latest improvements quietly in the background.'
    : hasFullUpdate
      ? updateInfo.releaseNotes
      : hasPending
        ? quickReleaseNotes ||
          `Version ${quickStatus.pendingVersion} is downloaded and ready to apply.`
        : 'You are on the latest version. Beside automatically downloads fixes and improvements in the background.';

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
            App Updates
          </Text>
          <Text style={{ color: theme.colors.secondaryText, fontSize: 12 }}>
            Current version: v{currentVersion}
          </Text>
        </View>
        <StatusPill label={pillLabel} tone={pillTone} />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <SurfaceCard elevated>
          <View style={styles.row}>
            {hasPending || downloadingQuick ? (
              <Sparkles size={22} color="#2DD4BF" />
            ) : (
              <CheckCircle2
                size={22}
                color={hasFullUpdate ? theme.colors.champagne : theme.colors.primaryAccent}
              />
            )}
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={{ color: theme.colors.primaryText, fontSize: 16, fontWeight: '700' }}>
                {cardTitle}
              </Text>
              <Text style={{ color: theme.colors.secondaryText, fontSize: 13, lineHeight: 19 }}>
                {cardBody}
              </Text>
              {quickStatus.lastError ? (
                <Text style={{ color: '#F59E0B', fontSize: 12, marginTop: 2 }}>
                  {quickStatus.lastError}
                </Text>
              ) : null}
              {statusNote ? (
                <Text style={{ color: '#2DD4BF', fontSize: 12, marginTop: 2 }}>
                  {statusNote}
                </Text>
              ) : null}
            </View>
          </View>
        </SurfaceCard>

        {hasFullUpdate ? (
          <SnappyPressable
            onPress={() => Linking.openURL(updateInfo.downloadUrl)}
            style={[
              styles.btn,
              {
                backgroundColor: theme.colors.primaryAccent,
                borderColor: theme.colors.primaryAccent,
                borderRadius: theme.radii.card,
              },
            ]}
          >
            <Download size={16} color="#121016" />
            <Text style={{ color: '#121016', fontWeight: '700', fontSize: 14 }}>
              Download Beside v{updateInfo.latestVersion}
            </Text>
          </SnappyPressable>
        ) : hasPending ? (
          <SnappyPressable
            onPress={onApplyNow}
            style={[
              styles.btn,
              {
                backgroundColor: '#2DD4BF',
                borderColor: '#2DD4BF',
                borderRadius: theme.radii.card,
              },
            ]}
          >
            <Sparkles size={16} color="#0D1418" />
            <Text style={{ color: '#0D1418', fontWeight: '700', fontSize: 14 }}>
              Apply v{quickStatus.pendingVersion} Now
            </Text>
          </SnappyPressable>
        ) : null}

        <SnappyPressable
          onPress={onCheck}
          disabled={checking}
          style={[
            styles.btn,
            {
              backgroundColor: theme.colors.elevatedSurface,
              borderColor: theme.colors.border,
              borderRadius: theme.radii.card,
              opacity: checking ? 0.65 : 1,
            },
          ]}
        >
          <RefreshCw size={16} color={theme.colors.primaryText} />
          <Text style={{ color: theme.colors.primaryText, fontWeight: '700', fontSize: 14 }}>
            {checking ? 'Checking…' : 'Check for Updates'}
          </Text>
        </SnappyPressable>

        {quickStatus.hasOtaBundle ? (
          <SnappyPressable
            onPress={onRestoreOriginal}
            style={[
              styles.btn,
              {
                backgroundColor: 'transparent',
                borderColor: theme.colors.border,
                borderRadius: theme.radii.card,
              },
            ]}
          >
            <RotateCcw size={15} color={theme.colors.secondaryText} />
            <Text style={{ color: theme.colors.secondaryText, fontWeight: '600', fontSize: 13 }}>
              Restore Previous Version
            </Text>
          </SnappyPressable>
        ) : null}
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
  content: { padding: 16, gap: 12 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    borderWidth: 1,
  },
});

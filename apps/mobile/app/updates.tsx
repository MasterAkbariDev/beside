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

export default function UpdatesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { theme } = useTheme();
  const updateInfo = useAppStore((s) => s.updateInfo);
  const serverBaseUrl = useAppStore((s) => s.serverBaseUrl);
  const checkForUpdates = useAppStore((s) => s.checkForUpdates);

  const [checking, setChecking] = useState(false);
  const [downloadingQuick, setDownloadingQuick] = useState(false);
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

    // Automatically download smaller improvements in the background without interrupting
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
    syncQuickUpdates().catch(() => {});
  }, [syncQuickUpdates]);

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

  const hasPending = Boolean(quickStatus.pendingVersion);

  const pillLabel = downloadingQuick
    ? 'Updating…'
    : hasPending
      ? 'Ready to Apply'
      : updateInfo.updateAvailable
        ? updateInfo.isForced
          ? 'Update Required'
          : 'Update Available'
        : 'Up to Date';

  const pillTone =
    updateInfo.updateAvailable && updateInfo.isForced
      ? 'danger'
      : updateInfo.updateAvailable || hasPending
        ? 'warning'
        : 'accent';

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
            Beside v{quickStatus.activeVersion}
          </Text>
        </View>
        <StatusPill label={pillLabel} tone={pillTone} />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {/* Automatic Background Improvements Card */}
        <SurfaceCard elevated>
          <View style={styles.row}>
            <Sparkles
              size={22}
              color={hasPending || downloadingQuick ? '#2DD4BF' : theme.colors.primaryAccent}
            />
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={{ color: theme.colors.primaryText, fontSize: 16, fontWeight: '700' }}>
                {downloadingQuick
                  ? 'Downloading Improvements…'
                  : hasPending
                    ? `Version ${quickStatus.pendingVersion} Ready`
                    : 'Automatic Updates Active'}
              </Text>
              <Text style={{ color: theme.colors.secondaryText, fontSize: 13, lineHeight: 19 }}>
                {downloadingQuick
                  ? 'Downloading the latest improvements quietly in the background.'
                  : hasPending
                    ? `Version ${quickStatus.pendingVersion} is downloaded and will apply automatically in the background after you leave Beside.`
                    : 'Beside automatically downloads small fixes and improvements in the background without interrupting you.'}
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

        {hasPending ? (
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

        {/* Full App Version Card */}
        <SurfaceCard elevated>
          <View style={styles.row}>
            <CheckCircle2
              size={22}
              color={
                updateInfo.updateAvailable
                  ? theme.colors.champagne
                  : theme.colors.primaryAccent
              }
            />
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={{ color: theme.colors.primaryText, fontSize: 16, fontWeight: '700' }}>
                {updateInfo.updateAvailable
                  ? `New App Version: v${updateInfo.latestVersion}`
                  : `Latest Release: v${updateInfo.latestVersion}`}
              </Text>
              <Text style={{ color: theme.colors.secondaryText, fontSize: 13, lineHeight: 19 }}>
                {updateInfo.releaseNotes}
              </Text>
            </View>
          </View>
        </SurfaceCard>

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

        {updateInfo.updateAvailable ? (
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
        ) : null}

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
              Restore Original Version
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

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  WifiOff,
  X,
} from 'lucide-react-native';
import { useTheme } from '../src/theme/ThemeProvider';
import { useAppStore } from '../src/stores/useAppStore';
import { SurfaceCard } from '../src/components/SurfaceCard';
import { StatusPill } from '../src/components/StatusPill';
import { SnappyPressable } from '../src/components/SnappyPressable';
import { apiGetOtaLatest } from '../src/services/apiClient';
import {
  ApkUpdateProgressEvent,
  cancelNativeApkUpdate,
  clearNativeCachedApk,
  canInstallUnknownApps,
  downloadAndApplyNativeOta,
  getNativeApkDownloadState,
  getNativeOtaStatus,
  installNativeApkAtPath,
  NativeOtaStatus,
  openInstallUnknownAppsSettings,
  restartNativeApp,
  rollbackNativeOtaBundle,
  startNativeApkUpdate,
  subscribeApkUpdateProgress,
} from '../src/features/tracking/providers/nativeBridge';
import {
  compareSemVer,
  formatBytes,
  formatEtaSeconds,
  formatSpeed,
} from '../src/utils/semver';

const EMPTY_PROGRESS: ApkUpdateProgressEvent = {
  state: 'idle',
  downloadedBytes: 0,
  totalBytes: 0,
  speedBytesPerSec: 0,
  etaSeconds: -1,
  attempt: 0,
  message: '',
  filePath: '',
  version: '',
};

export default function UpdatesScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ autostart?: string }>();
  const insets = useSafeAreaInsets();
  const { theme } = useTheme();
  const updateInfo = useAppStore((s) => s.updateInfo);
  const serverBaseUrl = useAppStore((s) => s.serverBaseUrl);
  const checkForUpdates = useAppStore((s) => s.checkForUpdates);

  const [checking, setChecking] = useState(false);
  const [downloadingQuick, setDownloadingQuick] = useState(false);
  const [quickReleaseNotes, setQuickReleaseNotes] = useState('');
  const [statusNote, setStatusNote] = useState('');
  const [apkProgress, setApkProgress] = useState<ApkUpdateProgressEvent>(EMPTY_PROGRESS);
  const [quickStatus, setQuickStatus] = useState<NativeOtaStatus>({
    activeVersion: updateInfo.currentVersion,
    pendingVersion: '',
    runtimeVersion: updateInfo.currentVersion,
    hasOtaBundle: false,
    lastError: '',
  });
  const autoStartedRef = useRef(false);

  const syncQuickUpdates = useCallback(async () => {
    if (!serverBaseUrl) return;
    const status = await getNativeOtaStatus();
    setQuickStatus(status);
    try {
      const latest = await apiGetOtaLatest(serverBaseUrl, status.runtimeVersion);
      if (latest.releaseNotes) {
        setQuickReleaseNotes(latest.releaseNotes);
      }
      if (
        latest.hasUpdate &&
        latest.version &&
        latest.bundleUrl &&
        latest.sha256 &&
        latest.sha256.trim().length === 64 &&
        latest.version !== status.activeVersion &&
        latest.version !== status.pendingVersion
      ) {
        setDownloadingQuick(true);
        const res = await downloadAndApplyNativeOta(
          latest.bundleUrl,
          latest.version,
          latest.runtimeVersion,
          latest.sha256.trim(),
        );
        setDownloadingQuick(false);
        setStatusNote(res.message);
        const refreshed = await getNativeOtaStatus();
        setQuickStatus(refreshed);
      }
    } catch {
      setDownloadingQuick(false);
    }
  }, [serverBaseUrl]);

  // Subscribe to native progress events AND poll cross-process download state
  // so updates running in :tracking stay live even after switching/reopening Beside.
  useEffect(() => {
    const syncSnap = () => {
      getNativeApkDownloadState()
        .then((snap) => {
          if (snap && snap.state && snap.state !== 'idle') {
            setApkProgress(snap);
          }
        })
        .catch(() => {});
    };
    syncSnap();
    const unsub = subscribeApkUpdateProgress((evt) => {
      setApkProgress(evt);
    });
    const poll = setInterval(syncSnap, 650);
    const appSub = AppState.addEventListener('change', (next) => {
      if (next === 'active') syncSnap();
    });
    return () => {
      unsub();
      clearInterval(poll);
      appSub.remove();
    };
  }, []);

  // Automatically resume installing once user returns from "Install unknown apps" settings.
  useEffect(() => {
    const sub = AppState.addEventListener('change', async (next) => {
      if (next === 'active' && apkProgress.state === 'permission_required' && apkProgress.filePath) {
        const granted = await canInstallUnknownApps();
        if (granted) {
          const res = await installNativeApkAtPath(apkProgress.filePath);
          setApkProgress((prev) => ({
            ...prev,
            state: res.ok ? 'installing' : 'error',
            message: res.ok ? 'Opening Android installer…' : res.message,
          }));
        }
      }
    });
    return () => sub.remove();
  }, [apkProgress.state, apkProgress.filePath]);

  const goHomeOrBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)');
    }
  }, [router]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (updateInfo.isForced) return true;
      if (!router.canGoBack()) {
        router.replace('/(tabs)');
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [router, updateInfo.isForced]);

  useEffect(() => {
    Promise.allSettled([checkForUpdates(), syncQuickUpdates()]).catch(() => {});
  }, [checkForUpdates, syncQuickUpdates]);

  const currentVersion = quickStatus.activeVersion || updateInfo.currentVersion;
  const hasPending = Boolean(quickStatus.pendingVersion);
  const hasFullUpdate =
    updateInfo.updateAvailable &&
    compareSemVer(updateInfo.latestVersion, currentVersion) > 0;

  const isApkActive =
    apkProgress.state === 'connecting' ||
    apkProgress.state === 'downloading' ||
    apkProgress.state === 'reconnecting' ||
    apkProgress.state === 'verifying';
  const isReadyToInstall = apkProgress.state === 'ready_to_install';

  const startApkUpdate = useCallback(async () => {
    if (!updateInfo.downloadUrl) {
      setApkProgress({
        ...EMPTY_PROGRESS,
        state: 'error',
        message: 'Download URL is missing from update server.',
      });
      return;
    }
    const ok = await startNativeApkUpdate({
      downloadUrl: updateInfo.downloadUrl,
      version: updateInfo.latestVersion,
      expectedSha256: updateInfo.sha256,
      expectedSizeBytes: updateInfo.sizeBytes,
    });
    if (!ok) {
      setApkProgress({
        ...EMPTY_PROGRESS,
        state: 'error',
        message: 'In-app APK updater requires the native Android build.',
      });
    }
  }, [updateInfo]);

  const onRedownload = useCallback(async () => {
    await clearNativeCachedApk();
    await startApkUpdate();
  }, [startApkUpdate]);

  useEffect(() => {
    if (
      params.autostart === '1' &&
      !autoStartedRef.current &&
      hasFullUpdate &&
      updateInfo.downloadUrl &&
      apkProgress.state === 'idle'
    ) {
      autoStartedRef.current = true;
      startApkUpdate().catch(() => {});
    }
  }, [params.autostart, hasFullUpdate, updateInfo.downloadUrl, apkProgress.state, startApkUpdate]);

  const onCheck = async () => {
    setChecking(true);
    setStatusNote('');
    try {
      await Promise.allSettled([checkForUpdates(), syncQuickUpdates()]);
    } finally {
      setChecking(false);
    }
  };

  const onCancel = async () => {
    await cancelNativeApkUpdate();
  };

  const onGrantAndInstall = async () => {
    const granted = await canInstallUnknownApps();
    if (!granted) {
      await openInstallUnknownAppsSettings();
      return;
    }
    if (apkProgress.filePath) {
      const res = await installNativeApkAtPath(apkProgress.filePath);
      setApkProgress((prev) => ({
        ...prev,
        state: res.ok ? 'installing' : 'error',
        message: res.ok ? 'Opening Android installer…' : res.message,
      }));
    }
  };

  const totalBytes = apkProgress.totalBytes || updateInfo.sizeBytes || 0;
  const downloadedBytes = apkProgress.downloadedBytes || 0;
  const progressPct =
    totalBytes > 0
      ? Math.min(100, Math.max(0, Math.round((downloadedBytes / totalBytes) * 100)))
      : 0;

  const pillLabel =
    apkProgress.state === 'downloading'
      ? `${progressPct}%`
      : apkProgress.state === 'reconnecting'
        ? 'Reconnecting'
        : apkProgress.state === 'verifying'
          ? 'Verifying'
          : apkProgress.state === 'permission_required'
            ? 'Permission Needed'
            : isReadyToInstall
              ? 'Ready to Install'
              : apkProgress.state === 'installing'
                ? 'Installing'
                : downloadingQuick
                  ? 'Updating…'
                  : hasFullUpdate
                    ? updateInfo.isForced
                      ? 'Required'
                      : 'Update Available'
                    : hasPending
                      ? 'Ready to Apply'
                      : 'Up to Date';

  const pillTone =
    apkProgress.state === 'error' || (hasFullUpdate && updateInfo.isForced)
      ? 'danger'
      : apkProgress.state === 'reconnecting' ||
          apkProgress.state === 'permission_required' ||
          hasFullUpdate ||
          hasPending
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
        {!updateInfo.isForced ? (
          <Pressable onPress={goHomeOrBack} hitSlop={8}>
            <ArrowLeft size={20} color={theme.colors.primaryText} />
          </Pressable>
        ) : null}
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: theme.colors.primaryText }]}>
            App Updates
          </Text>
          <Text style={{ color: theme.colors.secondaryText, fontSize: 12 }}>
            Installed: v{currentVersion}
          </Text>
        </View>
        <StatusPill label={pillLabel} tone={pillTone} dot />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <SurfaceCard elevated>
          <View style={styles.row}>
            {apkProgress.state === 'reconnecting' ? (
              <WifiOff size={22} color={theme.colors.champagne} />
            ) : apkProgress.state === 'error' ? (
              <AlertTriangle size={22} color={theme.colors.danger} />
            ) : apkProgress.state === 'verifying' || apkProgress.state === 'installing' ? (
              <ShieldCheck size={22} color="#72D6B0" />
            ) : hasPending || downloadingQuick ? (
              <Sparkles size={22} color="#72D6B0" />
            ) : (
              <CheckCircle2
                size={22}
                color={hasFullUpdate ? theme.colors.champagne : theme.colors.primaryAccent}
              />
            )}
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={{ color: theme.colors.primaryText, fontSize: 16, fontWeight: '700' }}>
                {hasFullUpdate
                  ? `Beside v${updateInfo.latestVersion} Available`
                  : hasPending
                    ? `Version ${quickStatus.pendingVersion} Ready`
                    : `Beside v${currentVersion}`}
              </Text>
              <Text style={{ color: theme.colors.secondaryText, fontSize: 13, lineHeight: 19 }}>
                {hasFullUpdate
                  ? updateInfo.releaseNotes || 'A newer version of Beside is ready to install right here.'
                  : hasPending
                    ? quickReleaseNotes ||
                      `Version ${quickStatus.pendingVersion} is downloaded and ready to apply.`
                    : 'You are on the latest version. Beside will notify you immediately when a new release is published.'}
              </Text>
              {quickStatus.lastError ? (
                <Text style={{ color: theme.colors.champagne, fontSize: 12, marginTop: 2 }}>
                  {quickStatus.lastError}
                </Text>
              ) : null}
              {statusNote ? (
                <Text style={{ color: '#72D6B0', fontSize: 12, marginTop: 2 }}>
                  {statusNote}
                </Text>
              ) : null}
            </View>
          </View>
        </SurfaceCard>

        {hasFullUpdate || apkProgress.state !== 'idle' ? (
          <SurfaceCard>
            <View style={{ gap: 12 }}>
              <View style={styles.metaRow}>
                <Text style={{ color: theme.colors.primaryText, fontSize: 14, fontWeight: '700' }}>
                  {apkProgress.state === 'idle'
                    ? 'Ready to Download'
                    : apkProgress.state === 'connecting'
                      ? 'Connecting…'
                      : apkProgress.state === 'downloading'
                        ? `Downloading… ${progressPct}%`
                        : apkProgress.state === 'reconnecting'
                          ? `Reconnecting (attempt ${apkProgress.attempt})…`
                          : apkProgress.state === 'verifying'
                            ? 'Verifying SHA-256…'
                            : apkProgress.state === 'permission_required'
                              ? 'Allow Install Permission'
                              : isReadyToInstall
                                ? 'Ready to Install'
                                : apkProgress.state === 'installing'
                                  ? 'Launching Installer…'
                                  : apkProgress.state === 'cancelled'
                                    ? 'Download Paused'
                                    : 'Download Failed'}
                </Text>
                {apkProgress.state === 'downloading' || apkProgress.state === 'reconnecting' ? (
                  <Text style={{ color: theme.colors.primaryAccent, fontSize: 12, fontWeight: '700' }}>
                    {formatEtaSeconds(apkProgress.etaSeconds)}
                  </Text>
                ) : null}
              </View>

              <View
                style={[
                  styles.progressTrack,
                  { backgroundColor: theme.colors.elevatedSurface },
                ]}
              >
                <View
                  style={[
                    styles.progressFill,
                    {
                      width: `${apkProgress.state === 'verifying' || apkProgress.state === 'installing' || apkProgress.state === 'permission_required' || isReadyToInstall ? 100 : progressPct}%`,
                      backgroundColor:
                        apkProgress.state === 'error'
                          ? theme.colors.danger
                          : apkProgress.state === 'reconnecting'
                            ? theme.colors.champagne
                            : apkProgress.state === 'installing' || apkProgress.state === 'verifying' || isReadyToInstall
                              ? '#72D6B0'
                              : theme.colors.primaryAccent,
                    },
                  ]}
                />
              </View>

              <View style={styles.metaRow}>
                <Text style={[styles.monoText, { color: theme.colors.secondaryText }]}>
                  {formatBytes(downloadedBytes)} / {totalBytes > 0 ? formatBytes(totalBytes) : '—'}
                </Text>
                <Text style={[styles.monoText, { color: theme.colors.secondaryText }]}>
                  {apkProgress.state === 'downloading'
                    ? formatSpeed(apkProgress.speedBytesPerSec)
                    : updateInfo.sha256
                      ? `SHA-256: ${updateInfo.sha256.slice(0, 10)}…`
                      : 'Verified inside app'}
                </Text>
              </View>

              {apkProgress.message ? (
                <Text
                  style={{
                    color:
                      apkProgress.state === 'error'
                        ? theme.colors.danger
                        : apkProgress.state === 'reconnecting' || apkProgress.state === 'permission_required'
                          ? theme.colors.champagne
                          : theme.colors.secondaryText,
                    fontSize: 12,
                    lineHeight: 17,
                  }}
                >
                  {apkProgress.message}
                </Text>
              ) : null}

              {apkProgress.state === 'permission_required' ? (
                <SnappyPressable
                  onPress={onGrantAndInstall}
                  style={[
                    styles.btn,
                    {
                      backgroundColor: theme.colors.champagne,
                      borderColor: theme.colors.champagne,
                      borderRadius: theme.radii.card,
                    },
                  ]}
                >
                  <ShieldCheck size={16} color="#121016" />
                  <Text style={{ color: '#121016', fontWeight: '700', fontSize: 14 }}>
                    Allow App Installs &amp; Continue
                  </Text>
                </SnappyPressable>
              ) : isReadyToInstall ? (
                <View style={{ gap: 8 }}>
                  <SnappyPressable
                    onPress={onGrantAndInstall}
                    style={[
                      styles.btn,
                      {
                        backgroundColor: '#72D6B0',
                        borderColor: '#72D6B0',
                        borderRadius: theme.radii.card,
                      },
                    ]}
                  >
                    <Download size={16} color="#0D1418" />
                    <Text style={{ color: '#0D1418', fontWeight: '700', fontSize: 14 }}>
                      Install v{apkProgress.version || updateInfo.latestVersion} Now
                    </Text>
                  </SnappyPressable>
                  {hasFullUpdate ? (
                    <Pressable
                      onPress={onRedownload}
                      style={[
                        styles.btn,
                        {
                          backgroundColor: 'transparent',
                          borderColor: theme.colors.border,
                          borderRadius: theme.radii.card,
                          paddingVertical: 10,
                        },
                      ]}
                    >
                      <RefreshCw size={14} color={theme.colors.secondaryText} />
                      <Text style={{ color: theme.colors.secondaryText, fontWeight: '600', fontSize: 13 }}>
                        Re-download Update
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              ) : isApkActive ? (
                <SnappyPressable
                  onPress={onCancel}
                  style={[
                    styles.btn,
                    {
                      backgroundColor: theme.colors.surface,
                      borderColor: theme.colors.border,
                      borderRadius: theme.radii.card,
                    },
                  ]}
                >
                  <X size={16} color={theme.colors.primaryText} />
                  <Text style={{ color: theme.colors.primaryText, fontWeight: '700', fontSize: 14 }}>
                    Pause Download
                  </Text>
                </SnappyPressable>
              ) : hasFullUpdate ? (
                <SnappyPressable
                  onPress={startApkUpdate}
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
                    {apkProgress.state === 'cancelled' || apkProgress.state === 'error'
                      ? `Resume Update v${updateInfo.latestVersion}`
                      : apkProgress.state === 'installing'
                        ? `Open Installer (v${updateInfo.latestVersion})`
                        : `Download & Install v${updateInfo.latestVersion}`}
                  </Text>
                </SnappyPressable>
              ) : null}
            </View>
          </SurfaceCard>
        ) : null}

        {hasPending && !hasFullUpdate ? (
          <SnappyPressable
            onPress={() => restartNativeApp()}
            style={[
              styles.btn,
              {
                backgroundColor: '#72D6B0',
                borderColor: '#72D6B0',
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
          disabled={checking || isApkActive}
          style={[
            styles.btn,
            {
              backgroundColor: theme.colors.elevatedSurface,
              borderColor: theme.colors.border,
              borderRadius: theme.radii.card,
              opacity: checking || isApkActive ? 0.65 : 1,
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
            onPress={async () => {
              const ok = await rollbackNativeOtaBundle();
              if (ok) {
                setStatusNote('Restoring previous version…');
                await restartNativeApp();
              }
            }}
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
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  progressTrack: {
    height: 10,
    borderRadius: 999,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
  },
  monoText: {
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    borderWidth: 1,
  },
});

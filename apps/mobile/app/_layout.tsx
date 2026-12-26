import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, AppState, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack, usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import {
  useFonts,
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
} from '@expo-google-fonts/inter';
import {
  Vazirmatn_400Regular,
  Vazirmatn_500Medium,
  Vazirmatn_700Bold,
} from '@expo-google-fonts/vazirmatn';
import { DancingScript_700Bold } from '@expo-google-fonts/dancing-script';
import { PlayfairDisplay_600SemiBold_Italic, PlayfairDisplay_600SemiBold } from '@expo-google-fonts/playfair-display';
import { Caveat_600SemiBold } from '@expo-google-fonts/caveat';
import { SpaceMono_400Regular } from '@expo-google-fonts/space-mono';
import { Fredoka_600SemiBold } from '@expo-google-fonts/fredoka';
import { ThemeProvider, useTheme } from '../src/theme/ThemeProvider';
import { useAppStore } from '../src/stores/useAppStore';
import { HandwrittenSplash } from '../src/components/HandwrittenSplash';
import { AppUpdateModal } from '../src/components/AppUpdateModal';
import { AuthGateScreen } from '../src/features/auth/AuthGateScreen';
import { PermissionsGateScreen } from '../src/features/auth/PermissionsGateScreen';
import {
  confirmNativeOtaBoot,
  downloadAndApplyNativeOta,
  getNativeOtaStatus,
} from '../src/features/tracking/providers/nativeBridge';
import { apiGetOtaLatest } from '../src/services/apiClient';

const queryClient = new QueryClient();

function StartupLoading() {
  return (
    <View style={styles.startupLoading} accessibilityRole="progressbar" accessibilityLabel="Loading Beside">
      <ActivityIndicator color="#F08A9D" />
    </View>
  );
}

function RootNavigator() {
  const { theme } = useTheme();
  const isAuthenticated = useAppStore((s) => s.isAuthenticated);
  const isPaired = useAppStore((s) => s.isPaired);
  const authChecked = useAppStore((s) => s.authChecked);
  const permissionsOnboarded = useAppStore((s) => s.permissionsOnboarded);
  const trackingEnv = useAppStore((s) => s.trackingEnv);
  const serverBaseUrl = useAppStore((s) => s.serverBaseUrl);
  const authAccessToken = useAppStore((s) => s.authAccessToken);
  const sampleNativeLocation = useAppStore((s) => s.sampleNativeLocation);
  const syncCloudOnce = useAppStore((s) => s.syncCloudOnce);
  const handleSseEvent = useAppStore((s) => s.handleSseEvent);
  const updateInfo = useAppStore((s) => s.updateInfo);
  const checkForUpdates = useAppStore((s) => s.checkForUpdates);
  const [showSplash, setShowSplash] = useState(true);
  const [dismissedApkVersion, setDismissedApkVersion] = useState('');
  const pathname = usePathname();
  const finishSplash = useCallback(() => setShowSplash(false), []);

  useEffect(() => {
    if (!showSplash && authChecked) {
      confirmNativeOtaBoot().catch(() => {});
    }
  }, [showSplash, authChecked]);

  // Silently download small JS updates in the background.
  // Full app (APK) updates are checked and shown in our custom AppUpdateModal.
  useEffect(() => {
    let lastCheckedAt = 0;

    const runBackgroundUpdateCheck = async () => {
      const now = Date.now();
      if (now - lastCheckedAt < 30 * 60 * 1000) return;
      lastCheckedAt = now;

      // 1. Check full app (APK) version for custom modal
      checkForUpdates().catch(() => {});

      // 2. Silently download small JS improvements in the background; applies automatically on next launch
      if (!serverBaseUrl) return;
      try {
        const status = await getNativeOtaStatus();
        const latest = await apiGetOtaLatest(serverBaseUrl, status.runtimeVersion);
        if (
          latest.hasUpdate &&
          latest.version &&
          latest.bundleUrl &&
          latest.sha256 &&
          latest.sha256.trim().length === 64 &&
          latest.version !== status.activeVersion
        ) {
          await downloadAndApplyNativeOta(
            latest.bundleUrl,
            latest.version,
            latest.runtimeVersion,
            latest.sha256.trim(),
          );
        }
      } catch {
        // Ignore transient offline/server errors silently
      }
    };

    runBackgroundUpdateCheck().catch(() => {});
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        runBackgroundUpdateCheck().catch(() => {});
      }
    });
    return () => sub.remove();
  }, [serverBaseUrl, checkForUpdates]);

  // Global SSE channel for instant app_update notifications (works even when logged out or unpaired).
  useEffect(() => {
    if (!serverBaseUrl) return;
    let xhr: XMLHttpRequest | null = null;
    let lastIndex = 0;
    let pendingLine = '';
    let closed = false;
    let reconnect: ReturnType<typeof setTimeout> | undefined;
    const connectUpdates = () => {
      if (closed || AppState.currentState !== 'active' || xhr) return;
      xhr = new XMLHttpRequest();
      lastIndex = 0;
      pendingLine = '';
      xhr.open('GET', `${serverBaseUrl}/v1/events/updates`, true);
      xhr.setRequestHeader('Accept', 'text/event-stream');
      xhr.onprogress = () => {
        if (!xhr) return;
        const chunk = xhr.responseText.slice(lastIndex);
        lastIndex = xhr.responseText.length;
        const lines = (pendingLine + chunk).split('\n');
        pendingLine = lines.pop() ?? '';
        for (const line of lines) {
          if (line.startsWith('data: ')) {
            handleSseEvent(line.slice(6).trim());
          }
        }
      };
      xhr.onloadend = () => {
        xhr = null;
        if (!closed && AppState.currentState === 'active') {
          reconnect = setTimeout(connectUpdates, 8000);
        }
      };
      xhr.send();
    };
    connectUpdates();
    const appSub = AppState.addEventListener('change', (next) => {
      if (next === 'active') {
        connectUpdates();
      } else {
        if (reconnect) clearTimeout(reconnect);
        const stream = xhr;
        xhr = null;
        if (stream) { stream.onloadend = null; stream.abort(); }
      }
    });
    return () => {
      closed = true;
      appSub.remove();
      if (reconnect) clearTimeout(reconnect);
      xhr?.abort();
    };
  }, [serverBaseUrl, handleSseEvent]);

  const setPartnerActivityViewing = useAppStore((s) => s.setPartnerActivityViewing);

  // Keep partner live-location boost active whenever this user has Beside open in the foreground.
  useEffect(() => {
    if (!isAuthenticated || !isPaired || !authAccessToken || !serverBaseUrl) return;
    let session = '';
    let renewTimer: ReturnType<typeof setInterval> | undefined;
    let posting = false;
    const send = (method: 'POST' | 'DELETE', id: string) =>
      fetch(`${serverBaseUrl}/v1/partner-view`, {
        method,
        headers: {
          Authorization: `Bearer ${authAccessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ sessionId: id }),
      }).catch(() => null);
    const renew = async () => {
      if (!session || posting) return;
      const id = session;
      posting = true;
      await send('POST', id);
      posting = false;
      if (session !== id) await send('DELETE', id);
    };
    const start = () => {
      if (session) return;
      session = `fg-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      setPartnerActivityViewing(true);
      void renew();
      renewTimer = setInterval(() => { void renew(); }, 8000);
    };
    const stop = () => {
      if (renewTimer) clearInterval(renewTimer);
      renewTimer = undefined;
      if (session) {
        const id = session;
        session = '';
        void send('DELETE', id);
        setPartnerActivityViewing(false);
      }
    };
    if (AppState.currentState === 'active') start();
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') start();
      else stop();
    });
    return () => {
      sub.remove();
      stop();
    };
  }, [isAuthenticated, isPaired, authAccessToken, serverBaseUrl, setPartnerActivityViewing]);

  useEffect(() => {
    if (!isAuthenticated || !authAccessToken || !serverBaseUrl) return;
    // Keep the live stream open only while the UI is active.
    let xhr: XMLHttpRequest | null = null;
    let lastIndex = 0;
    let pendingLine = '';
    let lastEventId = '';
    let closed = false;
    let reconnect: ReturnType<typeof setTimeout> | undefined;
    const connectSse = () => {
      if (closed || AppState.currentState !== 'active' || xhr) return;
      xhr = new XMLHttpRequest();
      lastIndex = 0;
      pendingLine = '';
      xhr.open('GET', `${serverBaseUrl}/v1/events/stream`, true);
      xhr.setRequestHeader('Authorization', `Bearer ${authAccessToken}`);
      xhr.setRequestHeader('Accept', 'text/event-stream');
      if (lastEventId) {
        xhr.setRequestHeader('Last-Event-ID', lastEventId);
      }
      xhr.onprogress = () => {
        if (!xhr) return;
        const chunk = xhr.responseText.slice(lastIndex);
        lastIndex = xhr.responseText.length;
        const lines = (pendingLine + chunk).split('\n');
        pendingLine = lines.pop() ?? '';
        for (const line of lines) {
          if (line.startsWith('id: ')) {
            lastEventId = line.slice(4).trim();
          } else if (line.startsWith('data: ')) {
            handleSseEvent(line.slice(6).trim());
          }
        }
      };
      xhr.onloadend = () => {
        xhr = null;
        if (!closed && AppState.currentState === 'active') reconnect = setTimeout(connectSse, 5000);
      };
      xhr.send();
    };
    connectSse();
    const syncThenSample = async () => {
      await syncCloudOnce().catch(() => {});
      await sampleNativeLocation(true).catch(() => {});
    };
    if (AppState.currentState === 'active') {
      syncThenSample().catch(() => {});
    }
    const appSub = AppState.addEventListener('change', (next) => {
      if (next === 'active') {
        connectSse();
        syncThenSample().catch(() => {});
      } else {
        if (reconnect) clearTimeout(reconnect);
        const stream = xhr;
        xhr = null;
        if (stream) { stream.onloadend = null; stream.abort(); }
      }
    });
    const locTimer = setInterval(() => {
      if (AppState.currentState === 'active') sampleNativeLocation().catch(() => {});
    }, 30000);
    const syncTimer = setInterval(() => {
      if (AppState.currentState === 'active') syncCloudOnce().catch(() => {});
    }, 30000);

    return () => {
      closed = true;
      appSub.remove();
      if (reconnect) clearTimeout(reconnect);
      xhr?.abort();
      clearInterval(locTimer);
      clearInterval(syncTimer);
    };
  }, [
    isAuthenticated,
    authAccessToken,
    serverBaseUrl,
    sampleNativeLocation,
    syncCloudOnce,
    handleSseEvent,
  ]);

  const needsPermissionsGate =
    !permissionsOnboarded &&
    (!(trackingEnv?.fineLocationGranted ?? false) ||
      !(trackingEnv?.notificationsEnabled ?? false));

  if (showSplash) {
    return (
      <>
        <StatusBar style={theme.mode === 'dark' ? 'light' : 'dark'} />
        <HandwrittenSplash onFinish={finishSplash} />
      </>
    );
  }

  if (!authChecked) {
    return <StartupLoading />;
  }

  return (
    <>
      <StatusBar style={theme.mode === 'dark' ? 'light' : 'dark'} />
      {!isAuthenticated ? (
        <AuthGateScreen />
      ) : needsPermissionsGate ? (
        <PermissionsGateScreen />
      ) : (
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: theme.colors.background },
          }}
        >
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="settings" />
          <Stack.Screen name="alerts" />
          <Stack.Screen name="updates" />
          <Stack.Screen name="journey/[id]" />
          <Stack.Screen name="place/new" />
          <Stack.Screen name="place/[id]" />
          <Stack.Screen name="partner-chat" />
          <Stack.Screen name="smart-offline" />
          <Stack.Screen name="diagnostics" />
          <Stack.Screen name="couple" />
          <Stack.Screen name="hub/note" />
          <Stack.Screen name="hub/countdowns" />
          <Stack.Screen name="hub/checklist" />
          <Stack.Screen name="hub/mood" />
          <Stack.Screen name="privacy" />
        </Stack>
      )}
      <AppUpdateModal
        visible={
          pathname !== '/updates' &&
          Boolean(updateInfo.updateAvailable) &&
          (updateInfo.isForced || dismissedApkVersion !== updateInfo.latestVersion)
        }
        latestVersion={updateInfo.latestVersion}
        currentVersion={updateInfo.currentVersion}
        releaseNotes={updateInfo.releaseNotes}
        downloadUrl={updateInfo.downloadUrl}
        sizeBytes={updateInfo.sizeBytes}
        isForced={updateInfo.isForced}
        onDismiss={() => setDismissedApkVersion(updateInfo.latestVersion)}
      />
    </>
  );
}

export default function RootLayout() {
  const hydrateFromDatabase = useAppStore((s) => s.hydrateFromDatabase);
  const refreshTrackingEnvironment = useAppStore(
    (s) => s.refreshTrackingEnvironment,
  );

  useEffect(() => {
    hydrateFromDatabase();
    refreshTrackingEnvironment();
    const envTimer = setInterval(() => {
      if (AppState.currentState === 'active') refreshTrackingEnvironment();
    }, 180000);
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        refreshTrackingEnvironment();
      }
    });
    return () => {
      clearInterval(envTimer);
      sub.remove();
    };
  }, [hydrateFromDatabase, refreshTrackingEnvironment]);

  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    Vazirmatn_400Regular,
    Vazirmatn_500Medium,
    Vazirmatn_700Bold,
    DancingScript_700Bold,
    PlayfairDisplay_600SemiBold,
    PlayfairDisplay_600SemiBold_Italic,
    Caveat_600SemiBold,
    SpaceMono_400Regular,
    Fredoka_600SemiBold,
  });
  const [fontWaitExpired, setFontWaitExpired] = useState(false);

  useEffect(() => {
    if (fontsLoaded || fontError) return;
    const timer = setTimeout(() => setFontWaitExpired(true), 4000);
    return () => clearTimeout(timer);
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError && !fontWaitExpired) {
    return <StartupLoading />;
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <RootNavigator />
        </ThemeProvider>
      </QueryClientProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  startupLoading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#1B1826',
  },
});

import React, { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowLeft, Download, HardDrive, Trash2, X } from 'lucide-react-native';
import { useTheme } from '../src/theme/ThemeProvider';
import { useAppStore } from '../src/stores/useAppStore';
import { summarizeOfflineStorage } from '../src/features/smart-offline/calculator';
import { SurfaceCard } from '../src/components/SurfaceCard';
import { StatusPill } from '../src/components/StatusPill';
import { SnappyPressable } from '../src/components/SnappyPressable';

export default function SmartOfflineScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { theme } = useTheme();

  const offlinePackages = useAppStore((s) => s.offlinePackages);
  const startOfflineDownload = useAppStore((s) => s.startOfflineDownload);
  const cancelOfflineDownload = useAppStore((s) => s.cancelOfflineDownload);
  const deleteOfflinePackage = useAppStore((s) => s.deleteOfflinePackage);

  const summary = useMemo(
    () => summarizeOfflineStorage(offlinePackages),
    [offlinePackages],
  );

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
        <View>
          <Text style={[styles.title, { color: theme.colors.primaryText }]}>
            Smart Offline Coverage
          </Text>
          <Text style={[styles.subtitle, { color: theme.colors.secondaryText }]}>
            Downloaded offline map regions
          </Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <SurfaceCard elevated>
          <View style={styles.storageRow}>
            <HardDrive size={20} color={theme.colors.primaryAccent} />
            <View style={{ flex: 1 }}>
              <Text
                style={{
                  color: theme.colors.primaryText,
                  fontSize: 15,
                  fontWeight: '700',
                }}
              >
                {summary.totalDownloadedMb} MB stored offline
              </Text>
              <Text style={{ color: theme.colors.secondaryText, fontSize: 12 }}>
                {summary.downloadedCount} downloaded region{summary.downloadedCount === 1 ? '' : 's'}
              </Text>
            </View>
          </View>
        </SurfaceCard>

        {offlinePackages.length === 0 ? (
          <SurfaceCard>
            <Text style={[styles.pkgName, { color: theme.colors.primaryText, marginBottom: 4 }]}>
              No offline regions downloaded
            </Text>
            <Text style={[styles.pkgSub, { color: theme.colors.secondaryText, marginBottom: 0 }]}>
              Map tiles cache automatically as you browse. Any offline packs you download will appear here.
            </Text>
          </SurfaceCard>
        ) : null}

        {offlinePackages.filter((pkg) => pkg.status !== 'suggested').map((pkg) => {
          const isDownloaded = pkg.status === 'downloaded';
          const isDownloading = pkg.status === 'downloading';
          return (
            <SurfaceCard key={pkg.id}>
              <View style={styles.pkgHeader}>
                <Text
                  style={[styles.pkgName, { color: theme.colors.primaryText }]}
                >
                  {pkg.name}
                </Text>
                <StatusPill
                  label={
                    isDownloaded
                      ? 'Downloaded'
                      : isDownloading
                        ? `${Math.round(pkg.progress * 100)}%`
                        : 'Suggested'
                  }
                  tone={
                    isDownloaded
                      ? 'accent'
                      : isDownloading
                        ? 'warning'
                        : 'secondary'
                  }
                />
              </View>
              <Text
                style={[styles.pkgSub, { color: theme.colors.secondaryText }]}
              >
                {pkg.subtitle} • Zoom {pkg.minZoom}–{pkg.maxZoom} •{' '}
                {pkg.estimatedSizeMb} MB
              </Text>
              <Text style={[styles.pkgReason, { color: theme.colors.muted }]}>
                Why: {pkg.reason}
              </Text>

              {isDownloading ? (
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
                        backgroundColor: theme.colors.primaryAccent,
                        width: `${Math.max(8, Math.round(pkg.progress * 100))}%`,
                      },
                    ]}
                  />
                </View>
              ) : null}

              <View style={styles.pkgActions}>
                {isDownloaded ? (
                  <SnappyPressable
                    onPress={() => deleteOfflinePackage(pkg.id)}
                    style={[
                      styles.actionBtn,
                      {
                        backgroundColor: theme.colors.dangerSubtle,
                        borderRadius: theme.radii.sm,
                      },
                    ]}
                  >
                    <Trash2 size={15} color={theme.colors.danger} />
                    <Text
                      style={{
                        color: theme.colors.danger,
                        fontSize: 13,
                        fontWeight: '600',
                      }}
                    >
                      Remove Region
                    </Text>
                  </SnappyPressable>
                ) : isDownloading ? (
                  <SnappyPressable
                    onPress={() => cancelOfflineDownload(pkg.id)}
                    style={[
                      styles.actionBtn,
                      {
                        backgroundColor: theme.colors.warningSubtle,
                        borderRadius: theme.radii.sm,
                      },
                    ]}
                  >
                    <X size={15} color={theme.colors.warning} />
                    <Text
                      style={{
                        color: theme.colors.warning,
                        fontSize: 13,
                        fontWeight: '600',
                      }}
                    >
                      Cancel Download
                    </Text>
                  </SnappyPressable>
                ) : (
                  <SnappyPressable
                    onPress={() => startOfflineDownload(pkg.id)}
                    style={[
                      styles.actionBtn,
                      {
                        backgroundColor: theme.colors.primaryAccent,
                        borderRadius: theme.radii.sm,
                      },
                    ]}
                  >
                    <Download size={15} color="#121016" />
                    <Text
                      style={{
                        color: '#121016',
                        fontSize: 13,
                        fontWeight: '700',
                      }}
                    >
                      Download ({pkg.estimatedSizeMb} MB)
                    </Text>
                  </SnappyPressable>
                )}
              </View>
            </SurfaceCard>
          );
        })}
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
  storageRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  pkgHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  pkgName: { fontSize: 15, fontWeight: '700', flex: 1 },
  pkgSub: { fontSize: 13, marginBottom: 4 },
  pkgReason: { fontSize: 12, marginBottom: 10 },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
    marginBottom: 10,
  },
  progressFill: { height: '100%', borderRadius: 3 },
  pkgActions: { flexDirection: 'row' },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
});

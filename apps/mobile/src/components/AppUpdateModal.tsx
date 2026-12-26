import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Download, Sparkles, X } from 'lucide-react-native';
import { useTheme } from '../theme/ThemeProvider';
import { formatBytes } from '../utils/semver';
import { SnappyPressable } from './SnappyPressable';

interface AppUpdateModalProps {
  visible: boolean;
  latestVersion: string;
  currentVersion: string;
  releaseNotes: string;
  downloadUrl: string;
  sizeBytes?: number;
  isForced: boolean;
  onDismiss: () => void;
}

export function AppUpdateModal({
  visible,
  latestVersion,
  currentVersion,
  releaseNotes,
  sizeBytes,
  isForced,
  onDismiss,
}: AppUpdateModalProps) {
  const { theme } = useTheme();
  const router = useRouter();

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => {
        if (!isForced) onDismiss();
      }}
    >
      <View style={styles.backdrop}>
        <View
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.elevatedSurface,
              borderColor: theme.colors.border,
            },
          ]}
        >
          {!isForced ? (
            <Pressable
              onPress={onDismiss}
              hitSlop={10}
              accessibilityLabel="Close update dialog"
              style={[
                styles.closeBtn,
                { backgroundColor: theme.colors.surface, borderColor: theme.colors.border },
              ]}
            >
              <X size={16} color={theme.colors.secondaryText} />
            </Pressable>
          ) : null}

          <View
            style={[
              styles.iconBadge,
              { backgroundColor: 'rgba(240, 138, 157, 0.16)' },
            ]}
          >
            <Sparkles size={24} color={theme.colors.primaryAccent} />
          </View>

          <Text style={[styles.title, { color: theme.colors.primaryText }]}>
            {isForced ? 'Required Update Ready' : 'New Version Available'}
          </Text>

          <View
            style={[
              styles.versionPill,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
              },
            ]}
          >
            <Text style={{ color: theme.colors.secondaryText, fontSize: 12, fontWeight: '600' }}>
              v{currentVersion} →{' '}
            </Text>
            <Text style={{ color: theme.colors.primaryAccent, fontSize: 12, fontWeight: '700' }}>
              v{latestVersion}
            </Text>
            {sizeBytes && sizeBytes > 0 ? (
              <Text style={{ color: theme.colors.secondaryText, fontSize: 11, fontWeight: '600' }}>
                {' '}• {formatBytes(sizeBytes)}
              </Text>
            ) : null}
          </View>

          {/* Scrollable patch notes box so long release notes never push buttons off-screen */}
          <ScrollView
            style={[
              styles.notesScroll,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
              },
            ]}
            contentContainerStyle={styles.notesContent}
            showsVerticalScrollIndicator
          >
            <Text style={[styles.notes, { color: theme.colors.secondaryText }]}>
              {releaseNotes || 'A newer version of Beside is ready with improvements and fixes.'}
            </Text>
          </ScrollView>

          <View style={styles.actions}>
            {!isForced ? (
              <SnappyPressable
                onPress={onDismiss}
                style={[
                  styles.btn,
                  {
                    flex: 1,
                    backgroundColor: theme.colors.surface,
                    borderColor: theme.colors.border,
                  },
                ]}
              >
                <Text style={{ color: theme.colors.secondaryText, fontWeight: '600', fontSize: 14 }}>
                  Later
                </Text>
              </SnappyPressable>
            ) : null}

            <SnappyPressable
              onPress={() => {
                onDismiss();
                router.push('/updates?autostart=1');
              }}
              style={[
                styles.btn,
                {
                  flex: 1.35,
                  backgroundColor: theme.colors.primaryAccent,
                  borderColor: theme.colors.primaryAccent,
                },
              ]}
            >
              <Download size={16} color="#121016" />
              <Text style={{ color: '#121016', fontWeight: '700', fontSize: 14 }}>
                Update Now
              </Text>
            </SnappyPressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(8, 7, 12, 0.76)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 32,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    maxHeight: '82%',
    borderRadius: 24,
    borderWidth: 1,
    padding: 20,
    alignItems: 'center',
    gap: 10,
    position: 'relative',
  },
  closeBtn: {
    position: 'absolute',
    top: 14,
    right: 14,
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 5,
  },
  iconBadge: {
    width: 50,
    height: 50,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 18.5,
    fontWeight: '700',
    textAlign: 'center',
    paddingHorizontal: 24,
  },
  versionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  notesScroll: {
    width: '100%',
    maxHeight: 280,
    flexShrink: 1,
    borderRadius: 14,
    borderWidth: 1,
  },
  notesContent: {
    paddingHorizontal: 13,
    paddingVertical: 11,
  },
  notes: {
    fontSize: 13,
    lineHeight: 20,
    textAlign: 'left',
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
    marginTop: 4,
    flexShrink: 0,
  },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 13,
    borderRadius: 14,
    borderWidth: 1,
  },
});

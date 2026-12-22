import React from 'react';
import { Modal, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Download, Sparkles } from 'lucide-react-native';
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

          <Text style={[styles.notes, { color: theme.colors.secondaryText }]}>
            {releaseNotes || 'A newer version of Beside is ready with improvements and fixes.'}
          </Text>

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
    backgroundColor: 'rgba(8, 7, 12, 0.72)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 24,
    borderWidth: 1,
    padding: 22,
    alignItems: 'center',
    gap: 12,
  },
  iconBadge: {
    width: 52,
    height: 52,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  title: {
    fontSize: 19,
    fontWeight: '700',
    textAlign: 'center',
  },
  versionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  notes: {
    fontSize: 13.5,
    lineHeight: 20,
    textAlign: 'center',
    marginVertical: 4,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
    marginTop: 6,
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

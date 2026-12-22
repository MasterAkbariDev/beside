import React, { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowLeft, Send } from 'lucide-react-native';
import { useTheme } from '../src/theme/ThemeProvider';
import { useAppStore } from '../src/stores/useAppStore';
import { formatRelativeTime } from '../src/utils/format';
import { useNow } from '../src/hooks/useNow';
import { SnappyPressable } from '../src/components/SnappyPressable';

const QUICK_NOTES = [
  'Thinking of you',
  "I'm on my way",
  'Safe & sound',
  "I've arrived",
];

export default function PartnerChatScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { theme } = useTheme();
  const partner = useAppStore((s) => s.partner);
  const partnerMessages = useAppStore((s) => s.partnerMessages);
  const sendPartnerMessage = useAppStore((s) => s.sendPartnerMessage);

  const [draft, setDraft] = useState('');
  const nowMs = useNow(30_000);

  const onSend = () => {
    if (!draft.trim()) return;
    sendPartnerMessage(draft);
    setDraft('');
  };

  return (
    <KeyboardAvoidingView
      style={[
        styles.container,
        { backgroundColor: theme.colors.background, paddingTop: insets.top + 8 },
      ]}
      behavior="padding"
    >
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={8}>
          <ArrowLeft size={20} color={theme.colors.primaryText} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: theme.colors.primaryText }]}>
            Notes with {partner.name}
          </Text>
          <Text style={{ color: theme.colors.secondaryText, fontSize: 12 }}>
            Stored locally in SQLite • Syncs when online
          </Text>
        </View>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={styles.messagesList}
        showsVerticalScrollIndicator={false}
      >
        {partnerMessages.map((msg) => {
          const isSelf = msg.sender === 'self';
          return (
            <View
              key={msg.id}
              style={[
                styles.bubble,
                {
                  alignSelf: isSelf ? 'flex-end' : 'flex-start',
                  backgroundColor: isSelf
                    ? theme.colors.primaryAccent
                    : theme.colors.surface,
                  borderColor: theme.colors.border,
                  borderWidth: isSelf ? 0 : 1,
                  borderRadius: theme.radii.card,
                },
              ]}
            >
              <Text
                style={{
                  color: isSelf ? '#121016' : theme.colors.primaryText,
                  fontSize: 14,
                  fontWeight: isSelf ? '600' : '400',
                }}
              >
                {msg.text}
              </Text>
              <Text
                style={{
                  color: isSelf
                    ? 'rgba(18,16,22,0.72)'
                    : theme.colors.secondaryText,
                  fontSize: 10,
                  marginTop: 4,
                }}
              >
                {formatRelativeTime(msg.timestamp, nowMs)} •{' '}
                {msg.synced ? 'Synced' : 'Queued'}
              </Text>
            </View>
          );
        })}
      </ScrollView>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.quickBar}
        contentContainerStyle={styles.quickBarContent}
      >
        {QUICK_NOTES.map((note) => (
          <SnappyPressable
            key={note}
            onPress={() => sendPartnerMessage(note)}
            style={[
              styles.quickChip,
              {
                backgroundColor: theme.colors.elevatedSurface,
                borderColor: theme.colors.border,
                borderRadius: theme.radii.pill,
              },
            ]}
          >
            <Text style={{ color: theme.colors.primaryText, fontSize: 12 }}>
              {note}
            </Text>
          </SnappyPressable>
        ))}
      </ScrollView>

      <View
        style={[
          styles.composer,
          {
            backgroundColor: theme.colors.surface,
            borderColor: theme.colors.border,
            paddingBottom: Math.max(insets.bottom, 12),
          },
        ]}
      >
        <TextInput
          value={draft}
          onChangeText={setDraft}
          placeholder={`Send a note to ${partner.name}…`}
          placeholderTextColor={theme.colors.muted}
          style={[
            styles.input,
            {
              color: theme.colors.primaryText,
              backgroundColor: theme.colors.elevatedSurface,
              borderRadius: theme.radii.card,
            },
          ]}
        />
        <SnappyPressable
          onPress={onSend}
          style={[
            styles.sendBtn,
            {
              backgroundColor: theme.colors.primaryAccent,
              borderRadius: theme.radii.card,
            },
          ]}
        >
          <Send size={17} color="#121016" />
        </SnappyPressable>
      </View>
    </KeyboardAvoidingView>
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
  messagesList: { padding: 16, gap: 10 },
  bubble: { maxWidth: '80%', paddingHorizontal: 14, paddingVertical: 10 },
  quickBar: { maxHeight: 44 },
  quickBarContent: { paddingHorizontal: 16, gap: 8, alignItems: 'center' },
  quickChip: { paddingHorizontal: 12, paddingVertical: 6, borderWidth: 1 },
  composer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingTop: 10,
    borderTopWidth: 1,
  },
  input: { flex: 1, paddingHorizontal: 14, paddingVertical: 10, fontSize: 14 },
  sendBtn: {
    width: 42,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

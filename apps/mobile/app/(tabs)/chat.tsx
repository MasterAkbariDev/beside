import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import {
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  BatteryWarning,
  Calendar,
  CheckCheck,
  Clock,
  Heart,
  MapPin,
  Reply,
  Search,
  Send,
  X,
} from 'lucide-react-native';
import { useTheme } from '../../src/theme/ThemeProvider';
import { useAppStore } from '../../src/stores/useAppStore';
import { formatCompactTime } from '../../src/utils/format';
import { useNow } from '../../src/hooks/useNow';
import { shouldHideQuickCheckIns } from '../../src/features/chat/quickBarVisibility';
import { SnappyPressable } from '../../src/components/SnappyPressable';
import { UserAvatar } from '../../src/components/UserAvatar';
import {
  ChatDatePickerModal,
  toDateKey,
} from '../../src/components/ChatDatePickerModal';
import {
  fontForLang,
  getTranslations,
  localizeSystemEventText,
} from '../../src/i18n/translations';
import { PartnerMessage } from '../../src/types/domain';

const QUICK_NOTES = [
  'Thinking of you',
  "I'm on my way",
  'Safe & sound',
  "I've arrived",
];

const REACTION_EMOJIS = ['❤️', '😘', '👍', '✨'];

type ChatFilterKind = 'all' | 'text' | 'check_in' | 'system';

function getDayLabel(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return 'Today';
  const yest = new Date(now);
  yest.setDate(now.getDate() - 1);
  if (d.toDateString() === yest.toDateString()) return 'Yesterday';
  return d.toLocaleDateString();
}

interface ChatRowItem {
  key: string;
  dayHeader?: string;
  msg: PartnerMessage;
}

export default function ChatTabScreen() {
  const insets = useSafeAreaInsets();
  const { theme } = useTheme();
  const partner = useAppStore((s) => s.partner);
  const partnerMessages = useAppStore((s) => s.partnerMessages);
  const sendPartnerMessage = useAppStore((s) => s.sendPartnerMessage);
  const markChatRead = useAppStore((s) => s.markChatRead);
  const language = useAppStore((s) => s.language);
  const t = getTranslations(language);
  const isRtl = language === 'fa';

  const nowMs = useNow(30_000);
  const [composerFocused, setComposerFocused] = useState(false);
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, () => setKeyboardVisible(true));
    const hideSub = Keyboard.addListener(hideEvent, () => setKeyboardVisible(false));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  useFocusEffect(
    useCallback(() => {
      markChatRead();
      return () => {
        setComposerFocused(false);
      };
    }, [markChatRead]),
  );

  const hideQuickCheckIns = shouldHideQuickCheckIns(composerFocused, keyboardVisible);

  const [draft, setDraft] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterKind, setFilterKind] = useState<ChatFilterKind>('all');
  const [selectedDateKey, setSelectedDateKey] = useState<string | null>(null);
  const [dateModalOpen, setDateModalOpen] = useState(false);
  const [reactionsByMsgId, setReactionsByMsgId] = useState<Record<string, string[]>>({});
  const [activeActionMsgId, setActiveActionMsgId] = useState<string | null>(null);
  const [replyTarget, setReplyTarget] = useState<PartnerMessage | null>(null);

  const availableDateKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const msg of partnerMessages) {
      keys.add(toDateKey(new Date(msg.timestamp)));
    }
    return keys;
  }, [partnerMessages]);

  const filteredRows = useMemo<ChatRowItem[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    const source = partnerMessages.filter((m) => {
      if (q && !m.text.toLowerCase().includes(q)) return false;
      if (selectedDateKey && toDateKey(new Date(m.timestamp)) !== selectedDateKey) {
        return false;
      }
      if (filterKind !== 'all') {
        const msgKind =
          m.sender === 'system' || m.kind === 'system'
            ? 'system'
            : m.kind === 'check_in'
              ? 'check_in'
              : 'text';
        if (msgKind !== filterKind) return false;
      }
      return true;
    });

    const out: ChatRowItem[] = [];
    let lastDay = '';
    for (const msg of source) {
      const day = getDayLabel(msg.timestamp);
      out.push({
        key: msg.id,
        dayHeader: day !== lastDay ? day : undefined,
        msg,
      });
      lastDay = day;
    }
    return out;
  }, [partnerMessages, searchQuery, selectedDateKey, filterKind]);

  const onSend = () => {
    if (!draft.trim()) return;
    const text = replyTarget
      ? `↩ "${replyTarget.text.slice(0, 32)}${replyTarget.text.length > 32 ? '…' : ''}"\n${draft.trim()}`
      : draft.trim();
    sendPartnerMessage(text, 'text');
    setDraft('');
    setReplyTarget(null);
  };

  const toggleReaction = (msgId: string, emoji: string) => {
    setReactionsByMsgId((prev) => {
      const cur = prev[msgId] ?? [];
      const next = cur.includes(emoji)
        ? cur.filter((e) => e !== emoji)
        : [...cur, emoji];
      return { ...prev, [msgId]: next };
    });
    setActiveActionMsgId(null);
  };

  const hasActiveFilters = Boolean(
    searchQuery.trim() || selectedDateKey || filterKind !== 'all',
  );

  const renderItem = ({ item }: { item: ChatRowItem }) => {
    const { dayHeader, msg } = item;
    const isSystem = msg.sender === 'system' || msg.kind === 'system';
    const isCheckIn = msg.kind === 'check_in';
    const isSelf = msg.sender === 'self';
    const reactions = reactionsByMsgId[msg.id] ?? [];
    const actionsOpen = activeActionMsgId === msg.id;

    return (
      <View style={{ gap: 8, marginBottom: 10 }}>
        {dayHeader ? (
          <View style={styles.dayDividerWrap}>
            <View
              style={[
                styles.dayPill,
                { backgroundColor: theme.colors.elevatedSurface },
              ]}
            >
              <Text
                style={{
                  color: theme.colors.secondaryText,
                  fontSize: 11,
                  fontWeight: '600',
                }}
              >
                {dayHeader}
              </Text>
            </View>
          </View>
        ) : null}

        {isSystem ? (
          <View style={styles.systemWrap}>
            <View
              style={[
                styles.systemPill,
                {
                  backgroundColor: theme.colors.elevatedSurface,
                  borderColor: theme.colors.border,
                },
              ]}
            >
              {msg.text.toLowerCase().includes('battery') ? (
                <BatteryWarning size={13} color={theme.colors.warning} />
              ) : (
                <MapPin size={12} color={theme.colors.secondaryText} />
              )}
              <Text style={{ color: theme.colors.secondaryText, fontSize: 12 }}>
                {localizeSystemEventText(msg.text, language)} •{' '}
                {formatCompactTime(msg.timestamp, nowMs, language)}
              </Text>
            </View>
          </View>
        ) : (
          <View style={{ alignItems: isSelf ? 'flex-end' : 'flex-start', gap: 4 }}>
            <Pressable
              onPress={() =>
                setActiveActionMsgId((cur) => (cur === msg.id ? null : msg.id))
              }
              style={[
                isCheckIn ? styles.checkInCard : styles.bubble,
                isCheckIn
                  ? {
                      backgroundColor: theme.colors.partnerWarmthSubtle,
                      borderColor: theme.colors.partnerWarmth,
                      borderRadius: theme.radii.card,
                    }
                  : {
                      backgroundColor: isSelf
                        ? theme.colors.primaryAccent
                        : theme.colors.surface,
                      borderColor: theme.colors.border,
                      borderWidth: isSelf ? 0 : 1,
                      borderRadius: theme.radii.card,
                    },
              ]}
            >
              {isCheckIn ? (
                <View style={styles.checkInTop}>
                  <Heart
                    size={13}
                    color={theme.colors.partnerWarmth}
                    fill={theme.colors.partnerWarmth}
                  />
                  <Text
                    style={{
                      color: theme.colors.partnerWarmth,
                      fontSize: 11,
                      fontWeight: '700',
                    }}
                  >
                    {t.chat.checkInLabel}
                  </Text>
                </View>
              ) : null}
              <Text
                style={{
                  color:
                    isSelf && !isCheckIn ? '#121016' : theme.colors.primaryText,
                  fontSize: 14,
                  fontWeight: isCheckIn || isSelf ? '600' : '400',
                  lineHeight: 20,
                  textAlign: isRtl ? 'right' : 'left',
                  fontFamily: fontForLang(language, 'regular'),
                }}
              >
                {localizeSystemEventText(msg.text, language)}
              </Text>
              <View style={styles.metaRow}>
                <Text
                  style={{
                    color:
                      isSelf && !isCheckIn
                        ? 'rgba(18,16,22,0.72)'
                        : theme.colors.secondaryText,
                    fontSize: 10,
                  }}
                >
                  {formatCompactTime(msg.timestamp, nowMs, language)}
                </Text>
                {isSelf ? (
                  msg.synced ? (
                    <CheckCheck
                      size={12}
                      color={
                        isCheckIn
                          ? theme.colors.primaryAccent
                          : 'rgba(18,16,22,0.75)'
                      }
                    />
                  ) : (
                    <Clock
                      size={11}
                      color={
                        isCheckIn
                          ? theme.colors.secondaryText
                          : 'rgba(18,16,22,0.75)'
                      }
                    />
                  )
                ) : null}
              </View>
            </Pressable>

            {reactions.length > 0 ? (
              <View
                style={[
                  styles.reactionBadge,
                  {
                    backgroundColor: theme.colors.elevatedSurface,
                    borderColor: theme.colors.border,
                  },
                ]}
              >
                <Text style={{ fontSize: 12 }}>{reactions.join(' ')}</Text>
              </View>
            ) : null}

            {actionsOpen ? (
              <View
                style={[
                  styles.reactionPicker,
                  {
                    backgroundColor: theme.colors.surface,
                    borderColor: theme.colors.border,
                  },
                ]}
              >
                {REACTION_EMOJIS.map((emoji) => (
                  <SnappyPressable
                    key={emoji}
                    onPress={() => toggleReaction(msg.id, emoji)}
                    style={styles.reactionBtn}
                  >
                    <Text style={{ fontSize: 16 }}>{emoji}</Text>
                  </SnappyPressable>
                ))}
                <SnappyPressable
                  onPress={() => {
                    setReplyTarget(msg);
                    setActiveActionMsgId(null);
                  }}
                  style={[
                    styles.replyPillBtn,
                    { backgroundColor: theme.colors.elevatedSurface },
                  ]}
                >
                  <Reply size={13} color={theme.colors.primaryAccent} />
                  <Text
                    style={{
                      color: theme.colors.primaryAccent,
                      fontSize: 11,
                      fontWeight: '600',
                    }}
                  >
                    Reply
                  </Text>
                </SnappyPressable>
              </View>
            ) : null}
          </View>
        )}
      </View>
    );
  };

  return (
    <KeyboardAvoidingView
      style={[
        styles.container,
        { backgroundColor: theme.colors.background, paddingTop: insets.top + 8 },
      ]}
      behavior="padding"
    >
      <View style={[styles.header, { borderBottomColor: theme.colors.border }]}>
        <UserAvatar avatarId={partner.avatarId} size={40} />
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: theme.colors.primaryText }]}>
            {partner.name}
          </Text>
          <Text style={{ color: theme.colors.secondaryText, fontSize: 12 }}>
            {hasActiveFilters
              ? `${filteredRows.length} / ${partnerMessages.length} ${t.chat.messagesCount}`
              : `${partnerMessages.length} ${t.chat.messagesCount} • ${t.chat.tapToReact}`}
          </Text>
        </View>
        <SnappyPressable
          onPress={() => setDateModalOpen(true)}
          style={[
            styles.headerIconBtn,
            {
              backgroundColor: selectedDateKey
                ? theme.colors.partnerWarmthSubtle
                : theme.colors.elevatedSurface,
              borderColor: selectedDateKey
                ? theme.colors.primaryAccent
                : theme.colors.border,
            },
          ]}
        >
          <Calendar
            size={17}
            color={
              selectedDateKey
                ? theme.colors.primaryAccent
                : theme.colors.primaryText
            }
          />
        </SnappyPressable>
        <SnappyPressable
          onPress={() => {
            setSearchOpen((o) => !o);
            if (searchOpen) setSearchQuery('');
          }}
          style={[
            styles.headerIconBtn,
            {
              backgroundColor: searchOpen
                ? theme.colors.partnerWarmthSubtle
                : theme.colors.elevatedSurface,
              borderColor: searchOpen
                ? theme.colors.primaryAccent
                : theme.colors.border,
            },
          ]}
        >
          {searchOpen ? (
            <X size={17} color={theme.colors.primaryAccent} />
          ) : (
            <Search size={17} color={theme.colors.primaryText} />
          )}
        </SnappyPressable>
      </View>

      {searchOpen || selectedDateKey ? (
        <View
          style={[
            styles.searchDrawer,
            {
              top: insets.top + 66,
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
            },
          ]}
        >
          {searchOpen ? (
            <View
              style={[
                styles.searchInputRow,
                {
                  backgroundColor: theme.colors.elevatedSurface,
                  borderColor: theme.colors.border,
                },
              ]}
            >
              <Search size={15} color={theme.colors.secondaryText} />
              <TextInput
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Search notes, places, check-ins…"
                placeholderTextColor={theme.colors.muted}
                style={{ flex: 1, color: theme.colors.primaryText, fontSize: 13 }}
              />
              {searchQuery ? (
                <Pressable onPress={() => setSearchQuery('')} hitSlop={8}>
                  <X size={14} color={theme.colors.secondaryText} />
                </Pressable>
              ) : null}
            </View>
          ) : null}

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterChipsRow}
          >
            {selectedDateKey ? (
              <SnappyPressable
                onPress={() => setSelectedDateKey(null)}
                style={[
                  styles.filterChip,
                  {
                    backgroundColor: theme.colors.champagneSubtle,
                    borderColor: theme.colors.champagne,
                  },
                ]}
              >
                <Calendar size={12} color={theme.colors.champagne} />
                <Text
                  style={{
                    color: theme.colors.champagne,
                    fontSize: 11,
                    fontWeight: '700',
                  }}
                >
                  {selectedDateKey}
                </Text>
                <X size={12} color={theme.colors.champagne} />
              </SnappyPressable>
            ) : null}

            {(
              [
                { id: 'all', label: 'All' },
                { id: 'text', label: 'Notes' },
                { id: 'check_in', label: 'Check-ins' },
                { id: 'system', label: 'Events' },
              ] as const
            ).map((chip) => {
              const active = filterKind === chip.id;
              return (
                <SnappyPressable
                  key={chip.id}
                  onPress={() => setFilterKind(chip.id)}
                  style={[
                    styles.filterChip,
                    {
                      backgroundColor: active
                        ? theme.colors.partnerWarmthSubtle
                        : theme.colors.elevatedSurface,
                      borderColor: active
                        ? theme.colors.primaryAccent
                        : theme.colors.border,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: active
                        ? theme.colors.primaryAccent
                        : theme.colors.secondaryText,
                      fontSize: 11,
                      fontWeight: '600',
                    }}
                  >
                    {chip.label}
                  </Text>
                </SnappyPressable>
              );
            })}
          </ScrollView>
        </View>
      ) : null}

      {/* Virtualized FlatList handles thousands of chat messages smoothly */}
      <FlatList
        data={filteredRows}
        keyExtractor={(item) => item.key}
        renderItem={renderItem}
        contentContainerStyle={styles.messagesList}
        initialNumToRender={20}
        maxToRenderPerBatch={15}
        windowSize={9}
        removeClippedSubviews
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          <View style={styles.emptyWrap}>
            <Text style={{ color: theme.colors.secondaryText, fontSize: 13 }}>
              No messages match this filter.
            </Text>
            {hasActiveFilters ? (
              <SnappyPressable
                onPress={() => {
                  setSearchQuery('');
                  setSelectedDateKey(null);
                  setFilterKind('all');
                }}
                style={[
                  styles.clearBtn,
                  {
                    backgroundColor: theme.colors.partnerWarmthSubtle,
                    borderColor: theme.colors.primaryAccent,
                  },
                ]}
              >
                <Text
                  style={{
                    color: theme.colors.primaryAccent,
                    fontSize: 12,
                    fontWeight: '600',
                  }}
                >
                  Reset Filters
                </Text>
              </SnappyPressable>
            ) : null}
          </View>
        }
      />

      {/* Large, easy-to-tap Quick Check-in Chips (hidden only when composer is focused AND keyboard is visible) */}
      {!hideQuickCheckIns ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          style={styles.quickBar}
          contentContainerStyle={styles.quickBarContent}
        >
          {t.chat.quickNotes.map((note) => (
            <SnappyPressable
              key={note}
              onPress={() => sendPartnerMessage(note, 'check_in')}
              style={[
                styles.quickChip,
                {
                  backgroundColor: theme.colors.elevatedSurface,
                  borderColor: theme.colors.primaryAccent,
                  borderRadius: theme.radii.pill,
                },
              ]}
            >
              <Heart size={12} color={theme.colors.primaryAccent} />
              <Text
                style={{
                  color: theme.colors.primaryText,
                  fontSize: 13,
                  fontWeight: '600',
                }}
              >
                {note}
              </Text>
            </SnappyPressable>
          ))}
        </ScrollView>
      ) : null}

      {replyTarget ? (
        <View
          style={[
            styles.replyBanner,
            {
              backgroundColor: theme.colors.elevatedSurface,
              borderTopColor: theme.colors.border,
            },
          ]}
        >
          <Reply size={14} color={theme.colors.primaryAccent} />
          <Text
            numberOfLines={1}
            style={{ flex: 1, color: theme.colors.secondaryText, fontSize: 12 }}
          >
            Replying to: {replyTarget.text}
          </Text>
          <Pressable onPress={() => setReplyTarget(null)} hitSlop={8}>
            <X size={14} color={theme.colors.secondaryText} />
          </Pressable>
        </View>
      ) : null}

      <View
        style={[
          styles.composer,
          {
            backgroundColor: theme.colors.surface,
            borderColor: theme.colors.border,
          },
        ]}
      >
        <TextInput
          value={draft}
          onChangeText={setDraft}
          onFocus={() => setComposerFocused(true)}
          onBlur={() => setComposerFocused(false)}
          placeholder={`${t.chat.writeNote} ${partner.name}…`}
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

      <ChatDatePickerModal
        visible={dateModalOpen}
        selectedDateKey={selectedDateKey}
        availableDateKeys={availableDateKeys}
        onSelectDate={setSelectedDateKey}
        onClose={() => setDateModalOpen(false)}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  title: { fontSize: 18, fontWeight: '700' },
  headerIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchDrawer: {
    position: 'absolute',
    left: 12,
    right: 12,
    zIndex: 30,
    elevation: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 8,
    borderRadius: 18,
    borderWidth: 1,
  },
  searchInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 12,
    borderWidth: 1,
  },
  filterChipsRow: { gap: 8, alignItems: 'center' },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  messagesList: { padding: 16, paddingBottom: 16 },
  emptyWrap: { alignItems: 'center', paddingVertical: 40, gap: 10 },
  clearBtn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  dayDividerWrap: { alignItems: 'center', marginVertical: 4 },
  dayPill: { paddingHorizontal: 12, paddingVertical: 4, borderRadius: 12 },
  systemWrap: { alignItems: 'center' },
  systemPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 14,
    borderWidth: 1,
  },
  checkInCard: {
    maxWidth: '82%',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderWidth: 1,
    gap: 4,
  },
  checkInTop: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  bubble: { maxWidth: '80%', paddingHorizontal: 14, paddingVertical: 10 },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 5,
    marginTop: 4,
  },
  reactionBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  reactionPicker: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  reactionBtn: { paddingHorizontal: 5, paddingVertical: 2 },
  replyPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    marginLeft: 2,
  },
  quickBar: { maxHeight: 54, zIndex: 10 },
  quickBarContent: { paddingHorizontal: 16, gap: 8, alignItems: 'center' },
  quickChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderWidth: 1,
  },
  replyBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 7,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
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

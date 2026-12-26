import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import {
  ActivityIndicator,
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
  PauseCircle,
  Reply,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react-native';
import { useTheme } from '../../src/theme/ThemeProvider';
import { useAppStore } from '../../src/stores/useAppStore';
import { formatCompactTime } from '../../src/utils/format';
import { useNow } from '../../src/hooks/useNow';
import { shouldHideQuickCheckIns } from '../../src/features/chat/quickBarVisibility';
import { translateTogetherState } from '../../src/features/geofencing/togetherPresence';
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
import { PairAlert, PartnerMessage } from '../../src/types/domain';

const REACTION_EMOJIS = ['❤️', '😘', '👍', '✨'];

type ChatFilterKind = 'all' | 'text' | 'check_in' | 'places' | 'events';

interface UnifiedEntry {
  id: string;
  source: 'message' | 'alert';
  kind: 'text' | 'check_in' | 'places' | 'events';
  sender: 'self' | 'partner' | 'system';
  title?: string;
  text: string;
  timestamp: string;
  synced?: boolean;
  alertCategory?: PairAlert['category'];
  severity?: PairAlert['severity'];
  originalMsg?: PartnerMessage;
}

interface ChatRowItem {
  key: string;
  dayHeader?: string;
  entry: UnifiedEntry;
}

function getDayLabel(iso: string, isRtl: boolean): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return isRtl ? 'امروز' : 'Today';
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return isRtl ? 'امروز' : 'Today';
  const yest = new Date(now);
  yest.setDate(now.getDate() - 1);
  if (d.toDateString() === yest.toDateString()) return isRtl ? 'دیروز' : 'Yesterday';
  return d.toLocaleDateString(isRtl ? 'fa-IR' : 'en-US', { month: 'short', day: 'numeric' });
}

export default function ChatTabScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { theme } = useTheme();
  const partner = useAppStore((s) => s.partner);
  const partnerMessages = useAppStore((s) => s.partnerMessages);
  const alerts = useAppStore((s) => s.alerts);
  const togetherState = useAppStore((s) => s.togetherState);
  const togetherDistanceMeters = useAppStore((s) => s.togetherDistanceMeters);
  const sendPartnerMessage = useAppStore((s) => s.sendPartnerMessage);
  const markChatRead = useAppStore((s) => s.markChatRead);
  const hasMoreMessages = useAppStore((s) => s.hasMoreMessages);
  const loadingOlderMessages = useAppStore((s) => s.loadingOlderMessages);
  const loadOlderMessages = useAppStore((s) => s.loadOlderMessages);
  const language = useAppStore((s) => s.language);
  const listRef = useRef<FlatList<ChatRowItem>>(null);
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
      // Keep the latest message visible immediately when opening Chat.
      requestAnimationFrame(() => {
        listRef.current?.scrollToOffset({ offset: 0, animated: false });
      });
      return () => {
        setComposerFocused(false);
      };
    }, [markChatRead]),
  );

  // Quick check-in bar MUST hide ONLY when composer is focused AND keyboard is visible.
  const hideQuickCheckIns = shouldHideQuickCheckIns(composerFocused, keyboardVisible);

  const [draft, setDraft] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterKind, setFilterKind] = useState<ChatFilterKind>('all');
  const [selectedDateKey, setSelectedDateKey] = useState<string | null>(null);
  const [dateModalOpen, setDateModalOpen] = useState(false);
  const [reactionsByMsgId, setReactionsByMsgId] = useState<Record<string, string[]>>({});
  const [activeActionMsgId, setActiveActionMsgId] = useState<string | null>(null);
  const [replyTarget, setReplyTarget] = useState<UnifiedEntry | null>(null);

  // Merge chat messages + partner/place/battery/status/nudge alerts into one rich timeline.
  const allEntries = useMemo<UnifiedEntry[]>(() => {
    const out: UnifiedEntry[] = [];
    const seenCheckInSignatures = new Set<string>();

    for (const m of partnerMessages) {
      const kind: UnifiedEntry['kind'] =
        m.sender === 'system' || m.kind === 'system'
          ? 'events'
          : m.kind === 'check_in'
            ? 'check_in'
            : 'text';
      if (kind === 'check_in') {
        seenCheckInSignatures.add(m.text.trim().toLowerCase());
      }
      out.push({
        id: m.id,
        source: 'message',
        kind,
        sender: m.sender,
        text: m.text,
        timestamp: m.timestamp,
        synced: m.synced,
        originalMsg: m,
      });
    }

    for (const a of alerts) {
      // Avoid duplicating quick check-ins already shown as chat cards
      const titleLower = (a.title || '').toLowerCase();
      if (a.category === 'check_in' && titleLower.startsWith('you sent:')) {
        const core = titleLower.replace('you sent:', '').trim();
        if (seenCheckInSignatures.has(core)) continue;
      }
      const kind: UnifiedEntry['kind'] =
        a.category === 'geofence'
          ? 'places'
          : a.category === 'check_in'
            ? 'check_in'
            : 'events';
      out.push({
        id: `ev-${a.id}`,
        source: 'alert',
        kind,
        sender: 'system',
        title: a.title,
        text: a.description || a.title,
        timestamp: a.timestamp,
        alertCategory: a.category,
        severity: a.severity,
      });
    }

    return out.sort((a, b) => (Date.parse(a.timestamp) || 0) - (Date.parse(b.timestamp) || 0));
  }, [partnerMessages, alerts]);

  const counts = useMemo(() => {
    const c = { all: allEntries.length, text: 0, check_in: 0, places: 0, events: 0 };
    for (const e of allEntries) c[e.kind] += 1;
    return c;
  }, [allEntries]);

  const availableDateKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const e of allEntries) {
      const d = new Date(e.timestamp);
      if (!Number.isNaN(d.getTime())) keys.add(toDateKey(d));
    }
    return keys;
  }, [allEntries]);

  const filteredRows = useMemo<ChatRowItem[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    const source = allEntries.filter((e) => {
      if (q && !`${e.title ?? ''} ${e.text}`.toLowerCase().includes(q)) return false;
      if (selectedDateKey) {
        const d = new Date(e.timestamp);
        if (Number.isNaN(d.getTime()) || toDateKey(d) !== selectedDateKey) return false;
      }
      if (filterKind !== 'all' && e.kind !== filterKind) return false;
      return true;
    });

    const out: ChatRowItem[] = [];
    let lastDay = '';
    for (const entry of source) {
      const day = getDayLabel(entry.timestamp, isRtl);
      out.push({
        key: entry.id,
        dayHeader: day !== lastDay ? day : undefined,
        entry,
      });
      lastDay = day;
    }
    return out;
  }, [allEntries, searchQuery, selectedDateKey, filterKind, isRtl]);

  // Inverted FlatList renders index 0 at the bottom, so opening Chat lands instantly on the newest message
  // and scrolling upward cleanly triggers pagination without jumping the viewport.
  const invertedRows = useMemo<ChatRowItem[]>(
    () => [...filteredRows].reverse(),
    [filteredRows],
  );

  const onSend = () => {
    if (!draft.trim()) return;
    const text = replyTarget
      ? `↩ "${replyTarget.text.slice(0, 32)}${replyTarget.text.length > 32 ? '…' : ''}"\n${draft.trim()}`
      : draft.trim();
    sendPartnerMessage(text, 'text');
    setDraft('');
    setReplyTarget(null);
    requestAnimationFrame(() => {
      listRef.current?.scrollToOffset({ offset: 0, animated: true });
    });
  };

  const toggleReaction = (msgId: string, emoji: string) => {
    setReactionsByMsgId((prev) => {
      const cur = prev[msgId] ?? [];
      const next = cur.includes(emoji) ? cur.filter((e) => e !== emoji) : [...cur, emoji];
      return { ...prev, [msgId]: next };
    });
    setActiveActionMsgId(null);
  };

  const hasActiveFilters = Boolean(searchQuery.trim() || selectedDateKey || filterKind !== 'all');
  const moodActive = Boolean(
    (partner.moodEmoji || partner.moodText) &&
      (!partner.moodExpiresAt || Date.parse(partner.moodExpiresAt) > nowMs),
  );

  const renderEventCard = (entry: UnifiedEntry) => {
    const cat = entry.alertCategory;
    const isPlace = entry.kind === 'places' || cat === 'geofence';
    const isBattery = cat === 'battery' || entry.text.toLowerCase().includes('battery');
    const isSafety = cat === 'safety';
    const isPaused = (entry.title ?? '').toLowerCase().includes('paused') || (entry.title ?? '').includes('متوقف');

    const icon = isBattery ? (
      <BatteryWarning size={15} color={theme.colors.warning} />
    ) : isSafety ? (
      <ShieldAlert size={15} color={theme.colors.danger} />
    ) : isPaused ? (
      <PauseCircle size={15} color={theme.colors.warning} />
    ) : isPlace ? (
      <MapPin size={15} color={theme.colors.success} />
    ) : (
      <Sparkles size={14} color={theme.colors.champagne} />
    );

    const accent = isBattery || isPaused
      ? theme.colors.warning
      : isSafety
        ? theme.colors.danger
        : isPlace
          ? theme.colors.success
          : theme.colors.secondaryAccent;

    return (
      <View style={styles.eventWrap}>
        <View
          style={[
            styles.eventCard,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
              borderLeftColor: accent,
            },
          ]}
        >
          <View style={[styles.eventIconWell, { backgroundColor: theme.colors.elevatedSurface }]}>
            {icon}
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            {entry.title ? (
              <Text
                style={{
                  color: theme.colors.primaryText,
                  fontSize: 13,
                  fontFamily: fontForLang(language, 'semibold'),
                  textAlign: isRtl ? 'right' : 'left',
                }}
              >
                {localizeSystemEventText(entry.title, language)}
              </Text>
            ) : null}
            <Text
              style={{
                color: theme.colors.secondaryText,
                fontSize: 12,
                lineHeight: 17,
                textAlign: isRtl ? 'right' : 'left',
              }}
            >
              {localizeSystemEventText(entry.text, language)}
            </Text>
          </View>
          <Text style={{ color: theme.colors.muted, fontSize: 10.5, fontWeight: '600' }}>
            {formatCompactTime(entry.timestamp, nowMs, language)}
          </Text>
        </View>
      </View>
    );
  };

  const renderItem = ({ item }: { item: ChatRowItem }) => {
    const { dayHeader, entry } = item;
    const isSystem = entry.sender === 'system';
    const isCheckIn = entry.kind === 'check_in';
    const isSelf = entry.sender === 'self';
    const reactions = reactionsByMsgId[entry.id] ?? [];
    const actionsOpen = activeActionMsgId === entry.id;

    return (
      <View style={{ gap: 8, marginBottom: 10 }}>
        {dayHeader ? (
          <View style={styles.dayDividerWrap}>
            <View style={[styles.dayPill, { backgroundColor: theme.colors.elevatedSurface }]}>
              <Text style={{ color: theme.colors.secondaryText, fontSize: 11, fontWeight: '700' }}>
                {dayHeader}
              </Text>
            </View>
          </View>
        ) : null}

        {isSystem ? (
          renderEventCard(entry)
        ) : (
          <View style={{ alignItems: isSelf ? 'flex-end' : 'flex-start', gap: 4 }}>
            <Pressable
              onPress={() => setActiveActionMsgId((cur) => (cur === entry.id ? null : entry.id))}
              style={[
                isCheckIn ? styles.checkInCard : styles.bubble,
                isCheckIn
                  ? {
                      backgroundColor: theme.colors.partnerWarmthSubtle,
                      borderColor: theme.colors.partnerWarmth,
                      borderRadius: theme.radii.card,
                    }
                  : {
                      backgroundColor: isSelf ? theme.colors.primaryAccent : theme.colors.surface,
                      borderColor: theme.colors.border,
                      borderWidth: isSelf ? 0 : 1,
                      borderRadius: theme.radii.card,
                    },
              ]}
            >
              {isCheckIn ? (
                <View style={styles.checkInTop}>
                  <Heart size={13} color={theme.colors.partnerWarmth} fill={theme.colors.partnerWarmth} />
                  <Text style={{ color: theme.colors.partnerWarmth, fontSize: 11, fontWeight: '800' }}>
                    {t.chat.checkInLabel}
                  </Text>
                </View>
              ) : null}
              <Text
                style={{
                  color: isSelf && !isCheckIn ? '#121016' : theme.colors.primaryText,
                  fontSize: 14,
                  fontWeight: isCheckIn || isSelf ? '600' : '400',
                  lineHeight: 20,
                  textAlign: isRtl ? 'right' : 'left',
                  fontFamily: fontForLang(language, 'regular'),
                }}
              >
                {localizeSystemEventText(entry.text, language)}
              </Text>
              <View style={styles.metaRow}>
                <Text
                  style={{
                    color: isSelf && !isCheckIn ? 'rgba(18,16,22,0.72)' : theme.colors.secondaryText,
                    fontSize: 10,
                  }}
                >
                  {formatCompactTime(entry.timestamp, nowMs, language)}
                </Text>
                {isSelf ? (
                  entry.synced ? (
                    <CheckCheck size={12} color={isCheckIn ? theme.colors.primaryAccent : 'rgba(18,16,22,0.75)'} />
                  ) : (
                    <Clock size={11} color={isCheckIn ? theme.colors.secondaryText : 'rgba(18,16,22,0.75)'} />
                  )
                ) : null}
              </View>
            </Pressable>

            {reactions.length > 0 ? (
              <View style={[styles.reactionBadge, { backgroundColor: theme.colors.elevatedSurface, borderColor: theme.colors.border }]}>
                <Text style={{ fontSize: 12 }}>{reactions.join(' ')}</Text>
              </View>
            ) : null}

            {actionsOpen ? (
              <View style={[styles.reactionPicker, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
                {REACTION_EMOJIS.map((emoji) => (
                  <SnappyPressable key={emoji} onPress={() => toggleReaction(entry.id, emoji)} style={styles.reactionBtn}>
                    <Text style={{ fontSize: 16 }}>{emoji}</Text>
                  </SnappyPressable>
                ))}
                <SnappyPressable
                  onPress={() => {
                    setReplyTarget(entry);
                    setActiveActionMsgId(null);
                  }}
                  style={[styles.replyPillBtn, { backgroundColor: theme.colors.elevatedSurface }]}
                >
                  <Reply size={13} color={theme.colors.primaryAccent} />
                  <Text style={{ color: theme.colors.primaryAccent, fontSize: 11, fontWeight: '600' }}>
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

  const filterChips: { id: ChatFilterKind; label: string; count: number }[] = [
    { id: 'all', label: isRtl ? 'همه' : 'All', count: counts.all },
    { id: 'text', label: isRtl ? 'پیام‌ها' : 'Messages', count: counts.text },
    { id: 'check_in', label: isRtl ? 'اعلام وضعیت' : 'Check-ins', count: counts.check_in },
    { id: 'places', label: isRtl ? 'مکان‌ها' : 'Places', count: counts.places },
    { id: 'events', label: isRtl ? 'رویدادها' : 'Events', count: counts.events },
  ];

  return (
    <KeyboardAvoidingView
      style={[
        styles.container,
        { backgroundColor: theme.colors.background, paddingTop: insets.top + 8 },
      ]}
      behavior="padding"
    >
      {/* Clean Header */}
      <View style={[styles.header, { borderBottomColor: theme.colors.border }]}>
        <UserAvatar avatarId={partner.avatarId} size={42} />
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: theme.colors.primaryText, fontFamily: fontForLang(language, 'bold') }]}>
            {partner.name}
          </Text>
          <Text style={{ color: theme.colors.secondaryText, fontSize: 11.5 }} numberOfLines={1}>
            {moodActive
              ? `${partner.moodEmoji ?? ''} ${partner.moodText ?? ''}`
              : togetherState !== 'unknown'
                ? `${translateTogetherState(togetherState, language)}${togetherDistanceMeters !== null ? ` • ${togetherDistanceMeters < 1000 ? `${togetherDistanceMeters} m` : `${(togetherDistanceMeters / 1000).toFixed(1)} km`}` : ''}`
                : `${allEntries.length} ${isRtl ? 'پیام و رویداد' : 'messages & events'}`}
          </Text>
        </View>
        <SnappyPressable
          onPress={() => router.push('/(tabs)/hub')}
          style={[styles.headerIconBtn, { backgroundColor: theme.colors.accentSubtle, borderColor: theme.colors.primaryAccent }]}
          accessibilityLabel="Open Together Hub"
        >
          <Heart size={16} color={theme.colors.primaryAccent} />
        </SnappyPressable>
        <SnappyPressable
          onPress={() => setDateModalOpen(true)}
          style={[
            styles.headerIconBtn,
            {
              backgroundColor: selectedDateKey ? theme.colors.partnerWarmthSubtle : theme.colors.elevatedSurface,
              borderColor: selectedDateKey ? theme.colors.primaryAccent : theme.colors.border,
            },
          ]}
        >
          <Calendar size={16} color={selectedDateKey ? theme.colors.primaryAccent : theme.colors.primaryText} />
        </SnappyPressable>
        <SnappyPressable
          onPress={() => {
            setSearchOpen((o) => !o);
            if (searchOpen) setSearchQuery('');
          }}
          style={[
            styles.headerIconBtn,
            {
              backgroundColor: searchOpen ? theme.colors.partnerWarmthSubtle : theme.colors.elevatedSurface,
              borderColor: searchOpen ? theme.colors.primaryAccent : theme.colors.border,
            },
          ]}
        >
          {searchOpen ? <X size={16} color={theme.colors.primaryAccent} /> : <Search size={16} color={theme.colors.primaryText} />}
        </SnappyPressable>
      </View>

      {/* Always-visible filter strip with live counts */}
      <View style={styles.filterWrap}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterChipsRow}>
          {selectedDateKey ? (
            <SnappyPressable
              onPress={() => setSelectedDateKey(null)}
              style={[styles.filterChip, { backgroundColor: theme.colors.champagneSubtle, borderColor: theme.colors.champagne }]}
            >
              <Calendar size={11} color={theme.colors.champagne} />
              <Text style={{ color: theme.colors.champagne, fontSize: 11.5, fontWeight: '700' }}>{selectedDateKey}</Text>
              <X size={11} color={theme.colors.champagne} />
            </SnappyPressable>
          ) : null}
          {filterChips.map((chip) => {
            const active = filterKind === chip.id;
            return (
              <SnappyPressable
                key={chip.id}
                onPress={() => setFilterKind(chip.id)}
                style={[
                  styles.filterChip,
                  {
                    backgroundColor: active ? theme.colors.primaryAccent : theme.colors.surface,
                    borderColor: active ? theme.colors.primaryAccent : theme.colors.border,
                  },
                ]}
              >
                <Text
                  style={{
                    color: active ? '#13111C' : theme.colors.primaryText,
                    fontSize: 11.5,
                    fontWeight: '700',
                    includeFontPadding: false,
                  }}
                >
                  {chip.label} ({chip.count})
                </Text>
              </SnappyPressable>
            );
          })}
        </ScrollView>
      </View>

      {searchOpen ? (
        <View style={[styles.searchInline, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
          <Search size={15} color={theme.colors.secondaryText} />
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder={isRtl ? 'جستجو در پیام‌ها، مکان‌ها و رویدادها…' : 'Search messages, places & events…'}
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

      {/* Unified Chronological Timeline of Messages & Events (inverted: newest anchored at bottom) */}
      <FlatList
        ref={listRef}
        data={invertedRows}
        inverted
        keyExtractor={(item) => item.key}
        renderItem={renderItem}
        contentContainerStyle={styles.messagesList}
        initialNumToRender={24}
        maxToRenderPerBatch={18}
        windowSize={10}
        maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
        onEndReachedThreshold={0.25}
        onEndReached={() => {
          if (hasMoreMessages && !loadingOlderMessages && !hasActiveFilters) {
            void loadOlderMessages();
          }
        }}
        ListFooterComponent={
          loadingOlderMessages ? (
            <View style={{ paddingVertical: 14, alignItems: 'center' }}>
              <ActivityIndicator size="small" color={theme.colors.primaryAccent} />
            </View>
          ) : hasMoreMessages && !hasActiveFilters ? (
            <Pressable
              onPress={() => { void loadOlderMessages(); }}
              style={{ paddingVertical: 12, alignItems: 'center' }}
            >
              <Text style={{ color: theme.colors.secondaryAccent, fontSize: 12, fontWeight: '600' }}>
                {isRtl ? 'بارگذاری پیام‌های قدیمی‌تر' : 'Load older messages'}
              </Text>
            </Pressable>
          ) : undefined
        }
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          <View style={styles.emptyWrap}>
            <Text style={{ color: theme.colors.secondaryText, fontSize: 13.5 }}>
              {isRtl ? 'هنوز پیام یا رویدادی با این فیلتر نیست.' : 'No messages or events match this filter.'}
            </Text>
            {hasActiveFilters ? (
              <SnappyPressable
                onPress={() => {
                  setSearchQuery('');
                  setSelectedDateKey(null);
                  setFilterKind('all');
                }}
                style={[styles.clearBtn, { backgroundColor: theme.colors.partnerWarmthSubtle, borderColor: theme.colors.primaryAccent }]}
              >
                <Text style={{ color: theme.colors.primaryAccent, fontSize: 12, fontWeight: '700' }}>
                  {isRtl ? 'پاک کردن فیلترها' : 'Reset Filters'}
                </Text>
              </SnappyPressable>
            ) : null}
          </View>
        }
      />

      {/* Quick Check-in Chips — hidden ONLY while composer TextInput is focused AND keyboard is visible */}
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
              <Text style={{ color: theme.colors.primaryText, fontSize: 13, fontWeight: '600' }}>
                {note}
              </Text>
            </SnappyPressable>
          ))}
        </ScrollView>
      ) : null}

      {replyTarget ? (
        <View style={[styles.replyBanner, { backgroundColor: theme.colors.elevatedSurface, borderTopColor: theme.colors.border }]}>
          <Reply size={14} color={theme.colors.primaryAccent} />
          <Text numberOfLines={1} style={{ flex: 1, color: theme.colors.secondaryText, fontSize: 12 }}>
            Replying to: {replyTarget.text}
          </Text>
          <Pressable onPress={() => setReplyTarget(null)} hitSlop={8}>
            <X size={14} color={theme.colors.secondaryText} />
          </Pressable>
        </View>
      ) : null}

      <View style={[styles.composer, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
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
          style={[styles.sendBtn, { backgroundColor: draft.trim() ? theme.colors.primaryAccent : theme.colors.elevatedSurface }]}
        >
          <Send size={17} color={draft.trim() ? '#121016' : theme.colors.muted} />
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
    gap: 9,
    paddingHorizontal: 14,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  title: { fontSize: 18 },
  headerIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterWrap: {
    height: 44,
    flexShrink: 0,
    flexGrow: 0,
    justifyContent: 'center',
  },
  filterChipsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 14,
    height: 44,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 30,
    flexShrink: 0,
    paddingHorizontal: 11,
    borderRadius: 999,
    borderWidth: 1,
    justifyContent: 'center',
  },
  searchInline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 14,
    marginBottom: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 12,
    borderWidth: 1,
  },
  messagesList: { paddingHorizontal: 14, paddingTop: 6, paddingBottom: 14 },
  dayDividerWrap: { alignItems: 'center', marginVertical: 4 },
  dayPill: { paddingHorizontal: 11, paddingVertical: 3, borderRadius: 999 },
  eventWrap: { paddingHorizontal: 2 },
  eventCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 15,
    borderWidth: 1,
    borderLeftWidth: 3.5,
  },
  eventIconWell: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bubble: { maxWidth: '82%', paddingHorizontal: 13, paddingVertical: 9, gap: 4 },
  checkInCard: { maxWidth: '86%', borderWidth: 1, paddingHorizontal: 13, paddingVertical: 10, gap: 4 },
  checkInTop: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  metaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4 },
  reactionBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, borderWidth: 1 },
  reactionPicker: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  reactionBtn: { paddingHorizontal: 4, paddingVertical: 2 },
  replyPillBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999 },
  emptyWrap: { alignItems: 'center', gap: 12, paddingTop: 72 },
  clearBtn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, borderWidth: 1 },
  quickBar: { flexGrow: 0, flexShrink: 0, maxHeight: 50 },
  quickBarContent: { paddingHorizontal: 14, paddingVertical: 6, gap: 8, alignItems: 'center' },
  quickChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderWidth: 1,
  },
  replyBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  input: {
    flex: 1,
    paddingHorizontal: 13,
    paddingVertical: 9,
    fontSize: 14,
    maxHeight: 110,
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

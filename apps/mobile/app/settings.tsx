import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Image,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  Activity,
  ArrowLeft,
  BatteryCharging,
  Check,
  ChevronRight,
  Copy,
  DownloadCloud,
  Globe,
  HardDriveDownload,
  Heart,
  HeartCrack,
  LogOut,
  Palette,
  Share2,
  Shield,
  Sliders,
} from 'lucide-react-native';
import { useTheme } from '../src/theme/ThemeProvider';
import { THEME_PRESETS, ThemePreference } from '../src/theme/tokens';
import { useAppStore } from '../src/stores/useAppStore';
import { SurfaceCard } from '../src/components/SurfaceCard';
import { SnappyPressable } from '../src/components/SnappyPressable';
import { AVATAR_PRESETS, UserAvatar } from '../src/components/UserAvatar';
import { HistoryRetention, TrackingProfile } from '../src/types/domain';
import { AppLanguage, fontForLang, getTranslations } from '../src/i18n/translations';
import { apiAcceptInvite, apiCreateInvite } from '../src/services/apiClient';
import {
  copyTextToClipboard,
  openDeviceAppSettings,
  openDeviceBatterySettings,
  openDeviceLocationSettings,
  openUsageAccessSettings,
} from '../src/features/tracking/providers/nativeBridge';

const MODE_OPTIONS: { value: ThemePreference; en: string; fa: string }[] = [
  { value: 'dark', en: 'Dark', fa: 'تیره' },
  { value: 'light', en: 'Light', fa: 'روشن' },
  { value: 'system', en: 'System', fa: 'سیستم' },
];

const PROFILE_OPTIONS: { value: TrackingProfile; en: string; fa: string; hintEn: string; hintFa: string }[] = [
  { value: 'balanced', en: 'Balanced', fa: 'متعادل', hintEn: 'Great accuracy with light battery use', hintFa: 'دقت خوب با مصرف کم باتری' },
  { value: 'high_accuracy', en: 'Live GPS', fa: 'دقت بالا', hintEn: 'Fastest updates while on the move', hintFa: 'سریع‌ترین به‌روزرسانی هنگام حرکت' },
  { value: 'battery_saver', en: 'Saver', fa: 'ذخیره باتری', hintEn: 'Lowest battery drain on long days', hintFa: 'کمترین مصرف باتری در روزهای طولانی' },
];

const RETENTION_OPTIONS: { value: HistoryRetention; en: string; fa: string }[] = [
  { value: '7d', en: '7 days', fa: '۷ روز' },
  { value: '30d', en: '30 days', fa: '۳۰ روز' },
  { value: '90d', en: '90 days', fa: '۹۰ روز' },
  { value: 'unlimited', en: 'Always', fa: 'همیشه' },
];

export default function SettingsScreen() {
  const { theme, preference, setPreference, preset, setPreset } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const selfProfile = useAppStore((s) => s.selfProfile);
  const partner = useAppStore((s) => s.partner);
  const updateSelfProfile = useAppStore((s) => s.updateSelfProfile);
  const unpairPartner = useAppStore((s) => s.unpairPartner);
  const isPaired = useAppStore((s) => s.isPaired);
  const signOut = useAppStore((s) => s.signOut);
  const language = useAppStore((s) => s.language);
  const setLanguage = useAppStore((s) => s.setLanguage);
  const trackingProfile = useAppStore((s) => s.trackingProfile);
  const setTrackingProfile = useAppStore((s) => s.setTrackingProfile);
  const autoBatterySaverEnabled = useAppStore((s) => s.autoBatterySaverEnabled);
  const setAutoBatterySaverEnabled = useAppStore((s) => s.setAutoBatterySaverEnabled);
  const historyRetention = useAppStore((s) => s.historyRetention);
  const setHistoryRetention = useAppStore((s) => s.setHistoryRetention);
  const trackingEnv = useAppStore((s) => s.trackingEnv);
  const refreshTrackingEnvironment = useAppStore((s) => s.refreshTrackingEnvironment);
  const updateInfo = useAppStore((s) => s.updateInfo);
  const serverBaseUrl = useAppStore((s) => s.serverBaseUrl);
  const accessToken = useAppStore((s) => s.authAccessToken);
  const authEmail = useAppStore((s) => s.authEmail);
  const syncCloudOnce = useAppStore((s) => s.syncCloudOnce);

  const isFa = language === 'fa';
  const t = getTranslations(language);

  const [nameInput, setNameInput] = useState(selfProfile.name);
  const nameSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [inviteCode, setInviteCode] = useState<string | null>(null);
  const [codeCopied, setCodeCopied] = useState(false);
  const [partnerCodeInput, setPartnerCodeInput] = useState('');
  const [pairFeedback, setPairFeedback] = useState<string | null>(null);

  useEffect(() => {
    setNameInput(selfProfile.name);
  }, [selfProfile.name]);

  useEffect(() => {
    refreshTrackingEnvironment();
    return () => {
      if (nameSaveTimer.current) clearTimeout(nameSaveTimer.current);
    };
  }, [refreshTrackingEnvironment]);

  const onNameChange = (text: string) => {
    setNameInput(text);
    if (nameSaveTimer.current) clearTimeout(nameSaveTimer.current);
    nameSaveTimer.current = setTimeout(() => {
      const clean = text.trim();
      if (clean.length >= 2) {
        updateSelfProfile({ name: clean });
      }
    }, 500);
  };

  const onGenerateInvite = async () => {
    if (!accessToken) {
      setPairFeedback(isFa ? 'ابتدا وارد حساب شوید.' : 'Please sign in first.');
      return;
    }
    try {
      const res = await apiCreateInvite(serverBaseUrl, accessToken);
      setInviteCode(res.inviteCode);
      setPairFeedback(isFa ? 'کد دعوت آماده ارسال است.' : 'Invite code ready to share.');
    } catch (err) {
      setPairFeedback(err instanceof Error ? err.message : 'Could not create invite');
    }
  };

  const onAcceptInvite = async () => {
    if (!accessToken || !partnerCodeInput.trim()) return;
    try {
      await apiAcceptInvite(serverBaseUrl, accessToken, partnerCodeInput.trim());
      setPartnerCodeInput('');
      setPairFeedback(isFa ? 'اتصال با موفقیت انجام شد!' : 'Connected successfully!');
      await syncCloudOnce();
    } catch (err) {
      setPairFeedback(err instanceof Error ? err.message : 'Invalid invite code');
    }
  };

  const handleUnpair = () => {
    Alert.alert(
      isFa ? 'قطع اتصال؟' : 'Disconnect Partner?',
      isFa
        ? 'تمام مکان‌های ذخیره و پیام‌های مشترک از این دستگاه پاک می‌شوند.'
        : 'Shared places, messages, and alerts will be cleared from this device.',
      [
        { text: isFa ? 'انصراف' : 'Cancel', style: 'cancel' },
        { text: isFa ? 'قطع اتصال' : 'Disconnect', style: 'destructive', onPress: () => unpairPartner() },
      ],
    );
  };

  const permRows = [
    { label: isFa ? 'موقعیت دقیق' : 'Precise Location', ok: trackingEnv?.fineLocationGranted ?? false, onPress: openDeviceAppSettings },
    { label: isFa ? 'موقعیت در پس‌زمینه' : 'Background Location', ok: trackingEnv?.backgroundLocationGranted ?? false, onPress: openDeviceAppSettings },
    { label: isFa ? 'سرویس موقعیت دستگاه' : 'Device Location Services', ok: trackingEnv?.locationServicesEnabled ?? false, onPress: openDeviceLocationSettings },
    { label: isFa ? 'بدون محدودیت باتری' : 'Unrestricted Battery', ok: trackingEnv?.isIgnoringBatteryOptimizations ?? false, onPress: openDeviceBatterySettings },
    { label: isFa ? 'اعلان‌ها' : 'Notifications', ok: trackingEnv?.notificationsEnabled ?? true, onPress: openDeviceAppSettings },
    { label: isFa ? 'دسترسی مصرف برنامه' : 'Active App Visibility', ok: trackingEnv?.usageStatsGranted ?? false, onPress: openUsageAccessSettings },
  ];

  const activeProfileMeta =
    PROFILE_OPTIONS.find((p) => p.value === trackingProfile) ?? PROFILE_OPTIONS[0];

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: theme.colors.background, paddingTop: insets.top + 8 },
      ]}
    >
      {/* Clean Header */}
      <View style={[styles.header, isFa && { flexDirection: 'row-reverse' }]}>
        <SnappyPressable
          onPress={() => router.back()}
          style={[styles.backBtn, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}
        >
          <ArrowLeft size={18} color={theme.colors.primaryText} />
        </SnappyPressable>
        <View style={{ flex: 1 }}>
          <Text
            style={[
              styles.title,
              {
                color: theme.colors.primaryText,
                fontFamily: fontForLang(language, 'bold'),
                textAlign: isFa ? 'right' : 'left',
              },
            ]}
          >
            {t.settings.title}
          </Text>
          <Text
            style={{
              color: theme.colors.secondaryText,
              fontSize: 12,
              textAlign: isFa ? 'right' : 'left',
            }}
          >
            {isFa ? 'ظاهر، اتصال، حریم خصوصی و به‌روزرسانی' : 'Themes, pairing, privacy & updates'}
          </Text>
        </View>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          {/* 1. Profile & Partner Connection */}
          <SurfaceCard elevated>
            <View style={[styles.profileHero, isFa && { flexDirection: 'row-reverse' }]}>
              <View style={{ padding: 2, borderRadius: 999, borderWidth: 2, borderColor: theme.colors.primaryAccent }}>
                <UserAvatar avatarId={selfProfile.avatarId} size={52} />
              </View>
              <View style={{ flex: 1, gap: 4 }}>
                <TextInput
                  value={nameInput}
                  onChangeText={onNameChange}
                  placeholder={isFa ? 'نام شما' : 'Your name'}
                  placeholderTextColor={theme.colors.muted}
                  style={[
                    styles.nameInput,
                    {
                      color: theme.colors.primaryText,
                      fontFamily: fontForLang(language, 'bold'),
                      textAlign: isFa ? 'right' : 'left',
                    },
                  ]}
                />
                {authEmail ? (
                  <Text style={{ color: theme.colors.secondaryText, fontSize: 12, textAlign: isFa ? 'right' : 'left' }}>
                    {authEmail}
                  </Text>
                ) : null}
              </View>
            </View>

            {/* Avatar Presets */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 10, paddingTop: 12 }}
            >
              {AVATAR_PRESETS.map((av) => {
                const selected = selfProfile.avatarId === av.id;
                return (
                  <Pressable
                    key={av.id}
                    onPress={() => updateSelfProfile({ avatarId: av.id })}
                    style={{
                      padding: 2,
                      borderRadius: 999,
                      borderWidth: 2,
                      borderColor: selected ? theme.colors.primaryAccent : 'transparent',
                    }}
                  >
                    <UserAvatar avatarId={av.id} size={36} />
                  </Pressable>
                );
              })}
            </ScrollView>

            <View style={[styles.divider, { backgroundColor: theme.colors.border, marginVertical: 14 }]} />

            {/* Pairing Block */}
            {isPaired ? (
              <View style={[styles.pairedRow, isFa && { flexDirection: 'row-reverse' }]}>
                <View style={[styles.pairIconWell, { backgroundColor: theme.colors.accentSubtle }]}>
                  <Heart size={16} color={theme.colors.primaryAccent} fill={theme.colors.primaryAccent} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: theme.colors.primaryText, fontSize: 14, fontFamily: fontForLang(language, 'semibold'), textAlign: isFa ? 'right' : 'left' }}>
                    {isFa ? `متصل به ${partner.name}` : `Connected with ${partner.name}`}
                  </Text>
                  <Text style={{ color: theme.colors.success, fontSize: 11.5, textAlign: isFa ? 'right' : 'left' }}>
                    {isFa ? 'اشتراک‌گذاری دو نفره فعال است' : 'Private pair link active'}
                  </Text>
                </View>
                <Pressable onPress={handleUnpair} style={[styles.pillBtn, { backgroundColor: theme.colors.dangerSubtle }]}>
                  <HeartCrack size={13} color={theme.colors.danger} />
                  <Text style={{ color: theme.colors.danger, fontSize: 12, fontWeight: '700' }}>
                    {isFa ? 'قطع' : 'Unpair'}
                  </Text>
                </Pressable>
              </View>
            ) : (
              <View style={{ gap: 10 }}>
                <View style={[styles.rowBetween, isFa && { flexDirection: 'row-reverse' }]}>
                  <Text style={{ color: theme.colors.primaryText, fontSize: 13.5, fontFamily: fontForLang(language, 'semibold') }}>
                    {isFa ? 'اتصال به همسفر' : 'Pair with your partner'}
                  </Text>
                  <SnappyPressable
                    onPress={onGenerateInvite}
                    style={[styles.pillBtn, { backgroundColor: theme.colors.accentSubtle }]}
                  >
                    <Text style={{ color: theme.colors.primaryAccent, fontSize: 12, fontWeight: '700' }}>
                      {isFa ? 'ساخت کد دعوت' : 'Create Code'}
                    </Text>
                  </SnappyPressable>
                </View>

                {inviteCode ? (
                  <View
                    style={[
                      styles.codeCard,
                      { backgroundColor: theme.colors.elevatedSurface, borderColor: theme.colors.border },
                    ]}
                  >
                    <Text style={{ color: theme.colors.primaryAccent, fontSize: 20, fontWeight: '800', letterSpacing: 3 }}>
                      {inviteCode}
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <Pressable
                        onPress={async () => {
                          await copyTextToClipboard(inviteCode);
                          setCodeCopied(true);
                          setTimeout(() => setCodeCopied(false), 1800);
                        }}
                        style={[styles.iconChip, { backgroundColor: theme.colors.surface }]}
                      >
                        {codeCopied ? <Check size={14} color={theme.colors.success} /> : <Copy size={14} color={theme.colors.primaryText} />}
                      </Pressable>
                      <Pressable
                        onPress={() => Share.share({ message: inviteCode }).catch(() => {})}
                        style={[styles.iconChip, { backgroundColor: theme.colors.surface }]}
                      >
                        <Share2 size={14} color={theme.colors.primaryText} />
                      </Pressable>
                    </View>
                  </View>
                ) : null}

                <View style={[styles.acceptRow, isFa && { flexDirection: 'row-reverse' }]}>
                  <TextInput
                    value={partnerCodeInput}
                    onChangeText={setPartnerCodeInput}
                    autoCapitalize="characters"
                    placeholder={isFa ? 'کد دعوت همسفر را وارد کنید' : 'Enter partner invite code'}
                    placeholderTextColor={theme.colors.muted}
                    style={[
                      styles.codeInput,
                      {
                        backgroundColor: theme.colors.elevatedSurface,
                        borderColor: theme.colors.border,
                        color: theme.colors.primaryText,
                        textAlign: isFa ? 'right' : 'left',
                      },
                    ]}
                  />
                  <SnappyPressable
                    onPress={onAcceptInvite}
                    style={[styles.joinBtn, { backgroundColor: theme.colors.primaryAccent }]}
                  >
                    <Text style={{ color: '#13111C', fontWeight: '700', fontSize: 13 }}>
                      {isFa ? 'اتصال' : 'Join'}
                    </Text>
                  </SnappyPressable>
                </View>

                {pairFeedback ? (
                  <Text style={{ color: theme.colors.secondaryText, fontSize: 12, textAlign: isFa ? 'right' : 'left' }}>
                    {pairFeedback}
                  </Text>
                ) : null}
              </View>
            )}
          </SurfaceCard>

          {/* 2. Appearance & Theme Gallery */}
          <SurfaceCard>
            <View style={[styles.sectionHead, isFa && { flexDirection: 'row-reverse' }]}>
              <Palette size={16} color={theme.colors.primaryAccent} />
              <Text style={[styles.sectionTitle, { color: theme.colors.primaryText, fontFamily: fontForLang(language, 'bold') }]}>
                {isFa ? 'تم‌ها و ظاهر' : 'Themes & Look'}
              </Text>
            </View>

            {/* Dark / Light / System Segmented Control */}
            <View style={[styles.segmentWrap, { backgroundColor: theme.colors.elevatedSurface }]}>
              {MODE_OPTIONS.map((opt) => {
                const active = preference === opt.value;
                return (
                  <Pressable
                    key={opt.value}
                    onPress={() => setPreference(opt.value)}
                    style={[
                      styles.segmentItem,
                      active && { backgroundColor: theme.colors.surface },
                    ]}
                  >
                    <Text
                      style={{
                        color: active ? theme.colors.primaryText : theme.colors.secondaryText,
                        fontSize: 12.5,
                        fontFamily: fontForLang(language, active ? 'bold' : 'medium'),
                      }}
                    >
                      {isFa ? opt.fa : opt.en}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* 6 Curated Theme Preset Cards */}
            <View style={styles.themeGrid}>
              {THEME_PRESETS.map((p) => {
                const active = preset === p.id;
                return (
                  <SnappyPressable
                    key={p.id}
                    onPress={() => setPreset(p.id)}
                    style={[
                      styles.themeCard,
                      {
                        backgroundColor: theme.colors.elevatedSurface,
                        borderColor: active ? p.swatches[1] : theme.colors.border,
                      },
                    ]}
                  >
                    <View style={styles.swatchRow}>
                      {p.swatches.map((hex, idx) => (
                        <View
                          key={`${p.id}-${idx}`}
                          style={[
                            styles.swatchDot,
                            {
                              backgroundColor: hex,
                              borderColor: 'rgba(255,255,255,0.22)',
                              marginLeft: idx > 0 ? -6 : 0,
                            },
                          ]}
                        />
                      ))}
                      <View style={{ flex: 1 }} />
                      {active ? <Check size={14} color={p.swatches[1]} /> : null}
                    </View>
                    <Text
                      style={{
                        color: theme.colors.primaryText,
                        fontSize: 13,
                        fontFamily: fontForLang(language, 'bold'),
                        textAlign: isFa ? 'right' : 'left',
                      }}
                    >
                      {isFa ? p.labelFa : p.label}
                    </Text>
                    <Text
                      numberOfLines={2}
                      style={{
                        color: theme.colors.secondaryText,
                        fontSize: 10.5,
                        lineHeight: 14,
                        textAlign: isFa ? 'right' : 'left',
                      }}
                    >
                      {isFa ? p.subtitleFa : p.subtitle}
                    </Text>
                  </SnappyPressable>
                );
              })}
            </View>

            {/* Language Picker */}
            <View style={[styles.divider, { backgroundColor: theme.colors.border, marginVertical: 14 }]} />
            <View style={[styles.rowBetween, isFa && { flexDirection: 'row-reverse' }]}>
              <View style={[styles.row, isFa && { flexDirection: 'row-reverse' }]}>
                <Globe size={15} color={theme.colors.secondaryAccent} />
                <Text style={{ color: theme.colors.primaryText, fontSize: 13.5, fontFamily: fontForLang(language, 'semibold') }}>
                  {t.settings.language}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                {(['en', 'fa'] as AppLanguage[]).map((lng) => {
                  const active = language === lng;
                  return (
                    <Pressable
                      key={lng}
                      onPress={() => setLanguage(lng)}
                      style={[
                        styles.pillBtn,
                        {
                          backgroundColor: active ? theme.colors.primaryAccent : theme.colors.elevatedSurface,
                        },
                      ]}
                    >
                      <Text style={{ color: active ? '#13111C' : theme.colors.primaryText, fontSize: 12, fontWeight: '700' }}>
                        {lng === 'en' ? 'English' : 'فارسی'}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </SurfaceCard>

          {/* 3. Sharing & Battery */}
          <SurfaceCard>
            <View style={[styles.sectionHead, isFa && { flexDirection: 'row-reverse' }]}>
              <Sliders size={16} color={theme.colors.secondaryAccent} />
              <Text style={[styles.sectionTitle, { color: theme.colors.primaryText, fontFamily: fontForLang(language, 'bold') }]}>
                {isFa ? 'ردیابی و باتری' : 'Location & Battery'}
              </Text>
            </View>

            <View style={[styles.segmentWrap, { backgroundColor: theme.colors.elevatedSurface }]}>
              {PROFILE_OPTIONS.map((opt) => {
                const active = trackingProfile === opt.value;
                return (
                  <Pressable
                    key={opt.value}
                    onPress={() => setTrackingProfile(opt.value)}
                    style={[styles.segmentItem, active && { backgroundColor: theme.colors.surface }]}
                  >
                    <Text
                      style={{
                        color: active ? theme.colors.primaryText : theme.colors.secondaryText,
                        fontSize: 12,
                        fontFamily: fontForLang(language, active ? 'bold' : 'medium'),
                      }}
                    >
                      {isFa ? opt.fa : opt.en}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <Text style={{ color: theme.colors.muted, fontSize: 11.5, marginTop: 6, textAlign: isFa ? 'right' : 'left' }}>
              {isFa ? activeProfileMeta.hintFa : activeProfileMeta.hintEn}
            </Text>

            <View style={[styles.switchRow, { marginTop: 14 }, isFa && { flexDirection: 'row-reverse' }]}>
              <View style={[styles.row, { flex: 1 }, isFa && { flexDirection: 'row-reverse' }]}>
                <BatteryCharging size={15} color={theme.colors.champagne} />
                <Text style={{ color: theme.colors.primaryText, fontSize: 13, fontFamily: fontForLang(language, 'medium') }}>
                  {isFa ? 'ذخیره خودکار باتری زیر ۲۰٪' : 'Auto battery saver below 20%'}
                </Text>
              </View>
              <Switch value={autoBatterySaverEnabled} onValueChange={setAutoBatterySaverEnabled} />
            </View>

            <View style={[styles.divider, { backgroundColor: theme.colors.border, marginVertical: 12 }]} />
            <Text style={{ color: theme.colors.secondaryText, fontSize: 12, marginBottom: 8, textAlign: isFa ? 'right' : 'left' }}>
              {isFa ? 'مدت نگهداری تاریخچه' : 'Keep journey history for'}
            </Text>
            <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
              {RETENTION_OPTIONS.map((r) => {
                const active = historyRetention === r.value;
                return (
                  <Pressable
                    key={r.value}
                    onPress={() => setHistoryRetention(r.value)}
                    style={[
                      styles.pillBtn,
                      {
                        backgroundColor: active ? theme.colors.secondaryAccentSubtle : theme.colors.elevatedSurface,
                        borderWidth: 1,
                        borderColor: active ? theme.colors.secondaryAccent : 'transparent',
                      },
                    ]}
                  >
                    <Text style={{ color: active ? theme.colors.secondaryAccent : theme.colors.secondaryText, fontSize: 12, fontWeight: '600' }}>
                      {isFa ? r.fa : r.en}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </SurfaceCard>

          {/* 4. Permissions */}
          <SurfaceCard>
            <View style={[styles.sectionHead, isFa && { flexDirection: 'row-reverse' }]}>
              <Shield size={16} color={theme.colors.success} />
              <Text style={[styles.sectionTitle, { color: theme.colors.primaryText, fontFamily: fontForLang(language, 'bold') }]}>
                {isFa ? 'دسترسی‌های دستگاه' : 'Device Permissions'}
              </Text>
            </View>
            {permRows.map((p, idx) => (
              <Pressable
                key={p.label}
                onPress={() => p.onPress().catch(() => {})}
                style={[
                  styles.listRow,
                  isFa && { flexDirection: 'row-reverse' },
                  idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.colors.border },
                ]}
              >
                <Text style={{ color: theme.colors.primaryText, fontSize: 13.5, flex: 1, textAlign: isFa ? 'right' : 'left' }}>
                  {p.label}
                </Text>
                <Text style={{ color: p.ok ? theme.colors.success : theme.colors.warning, fontSize: 12, fontWeight: '700' }}>
                  {p.ok ? (isFa ? 'فعال' : 'Ready') : (isFa ? 'تنظیم' : 'Fix')}
                </Text>
                <ChevronRight size={15} color={theme.colors.muted} />
              </Pressable>
            ))}
          </SurfaceCard>

          {/* 5. App, Updates & Tools */}
          <SurfaceCard>
            <View style={[styles.rowBetween, { marginBottom: 10 }, isFa && { flexDirection: 'row-reverse' }]}>
              <View style={[styles.row, { gap: 10 }, isFa && { flexDirection: 'row-reverse' }]}>
                <Image
                  source={require('../assets/icon.png')}
                  style={{ width: 38, height: 38, borderRadius: 11 }}
                  resizeMode="cover"
                />
                <View>
                  <Text style={{ color: theme.colors.primaryText, fontSize: 15, fontFamily: fontForLang(language, 'bold') }}>
                    {t.brand.name}
                  </Text>
                  <Text style={{ color: theme.colors.muted, fontSize: 11.5 }}>
                    v{updateInfo.currentVersion}
                  </Text>
                </View>
              </View>
            </View>

            <Pressable onPress={() => router.push('/couple')} style={[styles.listRow, isFa && { flexDirection: 'row-reverse' }, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.colors.border }]}>
              <Heart size={16} color={theme.colors.primaryAccent} />
              <Text style={{ color: theme.colors.primaryText, fontSize: 13.5, flex: 1, textAlign: isFa ? 'right' : 'left' }}>
                {isFa ? 'فضای دو نفره (یادداشت، حس‌و‌حال، لیست)' : 'Together Hub (Moods, Notes & Lists)'}
              </Text>
              <ChevronRight size={15} color={theme.colors.muted} />
            </Pressable>

            <Pressable onPress={() => router.push('/privacy')} style={[styles.listRow, isFa && { flexDirection: 'row-reverse' }, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.colors.border }]}>
              <Shield size={16} color={theme.colors.success} />
              <Text style={{ color: theme.colors.primaryText, fontSize: 13.5, flex: 1, textAlign: isFa ? 'right' : 'left' }}>
                {isFa ? 'حریم خصوصی، لینک موقت و خروجی' : 'Privacy, Share Links & Export'}
              </Text>
              <ChevronRight size={15} color={theme.colors.muted} />
            </Pressable>

            <Pressable onPress={() => router.push('/updates')} style={[styles.listRow, isFa && { flexDirection: 'row-reverse' }, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.colors.border }]}>
              <DownloadCloud size={16} color={theme.colors.primaryAccent} />
              <Text style={{ color: theme.colors.primaryText, fontSize: 13.5, flex: 1, textAlign: isFa ? 'right' : 'left' }}>
                {isFa ? 'به‌روزرسانی برنامه' : 'App Updates'}
              </Text>
              <ChevronRight size={15} color={theme.colors.muted} />
            </Pressable>

            <Pressable onPress={() => router.push('/smart-offline')} style={[styles.listRow, isFa && { flexDirection: 'row-reverse' }, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.colors.border }]}>
              <HardDriveDownload size={16} color={theme.colors.secondaryAccent} />
              <Text style={{ color: theme.colors.primaryText, fontSize: 13.5, flex: 1, textAlign: isFa ? 'right' : 'left' }}>
                {t.settings.smartOffline}
              </Text>
              <ChevronRight size={15} color={theme.colors.muted} />
            </Pressable>

            <Pressable onPress={() => router.push('/diagnostics')} style={[styles.listRow, isFa && { flexDirection: 'row-reverse' }, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.colors.border }]}>
              <Activity size={16} color={theme.colors.champagne} />
              <Text style={{ color: theme.colors.primaryText, fontSize: 13.5, flex: 1, textAlign: isFa ? 'right' : 'left' }}>
                {isFa ? 'وضعیت اتصال' : 'Connection Status'}
              </Text>
              <ChevronRight size={15} color={theme.colors.muted} />
            </Pressable>
          </SurfaceCard>

          {/* 6. Sign Out */}
          <SnappyPressable
            onPress={() => signOut()}
            style={[
              styles.signOutBtn,
              {
                backgroundColor: theme.colors.dangerSubtle,
                borderColor: theme.colors.danger,
                borderRadius: theme.radii.card,
              },
            ]}
          >
            <LogOut size={16} color={theme.colors.danger} />
            <Text style={{ color: theme.colors.danger, fontSize: 14, fontFamily: fontForLang(language, 'bold') }}>
              {t.auth.signOut}
            </Text>
          </SnappyPressable>
        </ScrollView>
      </KeyboardAvoidingView>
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
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 13,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 22, lineHeight: 28 },
  scrollContent: { padding: 16, gap: 14, paddingBottom: 60 },
  profileHero: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  nameInput: { fontSize: 19, paddingVertical: 0 },
  divider: { height: StyleSheet.hairlineWidth },
  pairedRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  pairIconWell: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  pillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  codeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 14,
    borderWidth: 1,
  },
  iconChip: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  acceptRow: { flexDirection: 'row', gap: 8 },
  codeInput: {
    flex: 1,
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 13.5,
  },
  joinBtn: {
    paddingHorizontal: 18,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
  sectionTitle: { fontSize: 15 },
  segmentWrap: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: 13,
    gap: 4,
  },
  segmentItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    borderRadius: 10,
  },
  themeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 9,
    marginTop: 12,
  },
  themeCard: {
    width: '48.4%',
    padding: 12,
    borderRadius: 15,
    borderWidth: 1.5,
    gap: 6,
  },
  swatchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 2,
  },
  swatchDot: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
  },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
  },
  signOutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    borderWidth: 1,
  },
});

import React, { useEffect, useState } from 'react';
import {
  Alert,
  Pressable,
  KeyboardAvoidingView,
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
  Check,
  ChevronRight,
  Copy,
  DownloadCloud,
  Globe,
  HardDriveDownload,
  HeartCrack,
  MapPin,
  Palette,
  Share2,
  Shield,
  ShieldAlert,
  Sliders,
  User,
} from 'lucide-react-native';
import { useTheme } from '../src/theme/ThemeProvider';
import { ThemePreference } from '../src/theme/tokens';
import { useAppStore } from '../src/stores/useAppStore';
import { openUsageAccessSettings } from '../src/features/tracking/providers/nativeBridge';
import { SurfaceCard } from '../src/components/SurfaceCard';
import { StatusPill } from '../src/components/StatusPill';
import { SnappyPressable } from '../src/components/SnappyPressable';
import { AVATAR_PRESETS, UserAvatar } from '../src/components/UserAvatar';
import { HistoryRetention, TrackingProfile } from '../src/types/domain';
import { AppLanguage, fontForLang, getTranslations } from '../src/i18n/translations';
import {
  apiAcceptInvite,
  apiCreateInvite,
} from '../src/services/apiClient';
import {
  copyTextToClipboard,
  openDeviceAppSettings,
  openDeviceBatterySettings,
  openDeviceLocationSettings,
} from '../src/features/tracking/providers/nativeBridge';

const THEME_OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'dark', label: 'Dark' },
  { value: 'light', label: 'Light' },
];

const LANGUAGE_OPTIONS: { value: AppLanguage; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'fa', label: 'فارسی (Persian)' },
];

const PROFILE_OPTIONS: { value: TrackingProfile; label: string }[] = [
  { value: 'balanced', label: 'Balanced' },
  { value: 'high_accuracy', label: 'High Accuracy' },
  { value: 'battery_saver', label: 'Battery Saver' },
];

const RETENTION_OPTIONS: { value: HistoryRetention; label: string }[] = [
  { value: '7d', label: '7d' },
  { value: '30d', label: '30d' },
  { value: '90d', label: '90d' },
  { value: 'unlimited', label: 'Unlimited' },
];

export default function SettingsScreen() {
  const { theme, preference, setPreference } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const selfProfile = useAppStore((s) => s.selfProfile);
  const partner = useAppStore((s) => s.partner);
  const updateSelfProfile = useAppStore((s) => s.updateSelfProfile);
  const unpairPartner = useAppStore((s) => s.unpairPartner);
  const syncCloudOnce = useAppStore((s) => s.syncCloudOnce);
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
  const refreshTrackingEnvironment = useAppStore(
    (s) => s.refreshTrackingEnvironment,
  );
  const updateInfo = useAppStore((s) => s.updateInfo);
  const serverBaseUrl = useAppStore((s) => s.serverBaseUrl);
  const accessToken = useAppStore((s) => s.authAccessToken);
  const authEmail = useAppStore((s) => s.authEmail);

  const [nameInput, setNameInput] = useState(selfProfile.name);
  const nameSaveTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    setNameInput(selfProfile.name);
  }, [selfProfile.name]);
  useEffect(() => () => {
    if (nameSaveTimer.current) clearTimeout(nameSaveTimer.current);
  }, []);
  const [inviteCode, setInviteCode] = useState<string | null>(null);
  const [codeCopied, setCodeCopied] = useState(false);
  const [partnerCodeInput, setPartnerCodeInput] = useState('');
  const [cloudStatusMsg, setCloudStatusMsg] = useState<string | null>(null);
  const t = getTranslations(language);

  const onGenerateInvite = async () => {
    if (!accessToken) {
      setCloudStatusMsg('Sign in first to generate a pairing code.');
      return;
    }
    try {
      const res = await apiCreateInvite(serverBaseUrl, accessToken);
      setInviteCode(res.inviteCode);
      setCloudStatusMsg(`Share code: ${res.inviteCode}`);
    } catch (err) {
      setCloudStatusMsg(
        err instanceof Error ? err.message : 'Could not create invite',
      );
    }
  };

  const onAcceptInvite = async () => {
    if (!accessToken) {
      setCloudStatusMsg('Sign in first to accept a pairing code.');
      return;
    }
    try {
      const res = await apiAcceptInvite(
        serverBaseUrl,
        accessToken,
        partnerCodeInput,
      );
      setCloudStatusMsg(res.pairId ? `Paired! (${res.pairId})` : 'Paired!');
    } catch (err) {
      setCloudStatusMsg(
        err instanceof Error ? err.message : 'Invalid pairing code',
      );
    }
  };

  useEffect(() => {
    refreshTrackingEnvironment();
  }, [refreshTrackingEnvironment]);

  const permissionItems: {
    label: string;
    granted: boolean;
    required: boolean;
    onOpen: () => Promise<void>;
  }[] = [
    {
      label: 'Precise Location (GPS)',
      granted: trackingEnv?.fineLocationGranted ?? false,
      required: true,
      onOpen: openDeviceAppSettings,
    },
    {
      label: 'Background Location (Always)',
      granted: trackingEnv?.backgroundLocationGranted ?? false,
      required: true,
      onOpen: openDeviceAppSettings,
    },
    {
      label: 'Device Location Services',
      granted: trackingEnv?.locationServicesEnabled ?? false,
      required: true,
      onOpen: openDeviceLocationSettings,
    },
    {
      label: 'Unrestricted Battery (Prevent OS Kill)',
      granted: trackingEnv?.isIgnoringBatteryOptimizations ?? false,
      required: false,
      onOpen: openDeviceBatterySettings,
    },
    {
      label: 'Notifications',
      granted: trackingEnv?.notificationsEnabled ?? true,
      required: false,
      onOpen: openDeviceAppSettings,
    },
  ];

  const handleBreakUp = () => {
    Alert.alert(
      'Unpair & Erase Pair Data?',
      'This will disconnect your pair and remove shared places, messages, and alerts from this device.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Unpair',
          style: 'destructive',
          onPress: () => unpairPartner(),
        },
      ],
    );
  };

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
          <Text
            style={[
              styles.title,
              {
                color: theme.colors.primaryText,
                fontFamily: fontForLang(language, 'bold'),
              },
            ]}
          >
            {t.settings.title}
          </Text>
          <Text
            style={[
              styles.subtitle,
              {
                color: theme.colors.secondaryText,
                fontFamily: fontForLang(language, 'regular'),
              },
            ]}
          >
            {t.settings.subtitle}
          </Text>
        </View>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Partner Code Pairing */}
        <SurfaceCard elevated>
          <View style={styles.cardTitleRow}>
            <Shield size={17} color={theme.colors.primaryAccent} />
            <Text
              style={[
                styles.cardTitle,
                {
                  color: theme.colors.primaryText,
                  fontFamily: fontForLang(language, 'semibold'),
                },
              ]}
            >
              {t.settings.accountPairing}
            </Text>
          </View>
          {authEmail ? (
            <Text
              style={{
                color: theme.colors.secondaryText,
                fontSize: 12,
                marginBottom: 8,
                fontFamily: fontForLang(language, 'regular'),
              }}
            >
              {language === 'fa' ? `وارد شده با: ${authEmail}` : `Signed in as: ${authEmail}`}
            </Text>
          ) : null}

          {isPaired ? (
            <View
              style={{
                marginTop: 8,
                padding: 14,
                borderRadius: theme.radii.card,
                backgroundColor: theme.colors.elevatedSurface,
                borderWidth: 1,
                borderColor: theme.colors.primaryAccent,
                gap: 12,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <UserAvatar
                  avatarId={partner.avatarId}
                  initials={partner.initials}
                  size={44}
                />
                <View style={{ flex: 1 }}>
                  <Text
                    style={{
                      color: theme.colors.primaryText,
                      fontSize: 16,
                      fontWeight: '700',
                      fontFamily: fontForLang(language, 'bold'),
                    }}
                  >
                    {partner.name}
                  </Text>
                  <Text
                    style={{
                      color: theme.colors.secondaryText,
                      fontSize: 12,
                      fontFamily: fontForLang(language, 'regular'),
                    }}
                  >
                    {partner.email ||
                      (language === 'fa'
                        ? 'متصل به عنوان همسفر'
                        : 'Paired partner')}
                  </Text>
                </View>
                <StatusPill
                  label={
                    partner.isOnline
                      ? language === 'fa'
                        ? 'آنلاین'
                        : 'Online'
                      : language === 'fa'
                        ? 'متصل'
                        : 'Paired'
                  }
                  tone="accent"
                  dot
                />
              </View>
              <SnappyPressable
                onPress={() => {
                  Alert.alert(
                    language === 'fa' ? 'قطع اتصال همسفر' : 'Unpair Partner',
                    language === 'fa'
                      ? `آیا مطمئن هستید می‌خواهید اتصال با ${partner.name} را قطع کنید؟`
                      : `Disconnect from ${partner.name}?`,
                    [
                      {
                        text: language === 'fa' ? 'لغو' : 'Cancel',
                        style: 'cancel',
                      },
                      {
                        text: language === 'fa' ? 'قطع اتصال' : 'Unpair',
                        style: 'destructive',
                        onPress: () => unpairPartner(),
                      },
                    ],
                  );
                }}
                style={[
                  styles.segBtn,
                  {
                    backgroundColor: theme.colors.surface,
                    borderRadius: theme.radii.sm,
                    borderWidth: 1,
                    borderColor: theme.colors.danger,
                    flexDirection: 'row',
                    justifyContent: 'center',
                    alignItems: 'center',
                    gap: 6,
                    paddingVertical: 10,
                  },
                ]}
              >
                <HeartCrack size={15} color={theme.colors.danger} />
                <Text
                  style={{
                    color: theme.colors.danger,
                    fontSize: 13,
                    fontWeight: '700',
                    fontFamily: fontForLang(language, 'bold'),
                  }}
                >
                  {language === 'fa' ? 'قطع اتصال همسفر' : 'Unpair Partner'}
                </Text>
              </SnappyPressable>
            </View>
          ) : (
            <>
              {inviteCode ? (
                <View
                  style={{
                    marginTop: 10,
                    padding: 14,
                    borderRadius: theme.radii.card,
                    backgroundColor: theme.colors.elevatedSurface,
                    borderWidth: 1,
                    borderColor: theme.colors.primaryAccent,
                    gap: 10,
                  }}
                >
                  <Text
                    style={{
                      color: theme.colors.secondaryText,
                      fontSize: 11,
                      fontFamily: fontForLang(language, 'semibold'),
                      textAlign: language === 'fa' ? 'right' : 'left',
                    }}
                  >
                    {language === 'fa'
                      ? 'کد دعوت اختصاصی شما (برای همسفر بفرستید)'
                      : 'Your Partner Invite Code'}
                  </Text>
                  <Text
                    selectable
                    style={{
                      color: theme.colors.primaryText,
                      fontSize: 22,
                      fontWeight: '800',
                      letterSpacing: 2,
                      textAlign: 'center',
                    }}
                  >
                    {inviteCode}
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <SnappyPressable
                      onPress={async () => {
                        await copyTextToClipboard(inviteCode);
                        setCodeCopied(true);
                        setTimeout(() => setCodeCopied(false), 2000);
                      }}
                      style={[
                        styles.segBtn,
                        {
                          backgroundColor: theme.colors.primaryAccent,
                          borderRadius: theme.radii.sm,
                          flexDirection: 'row',
                          justifyContent: 'center',
                          alignItems: 'center',
                          gap: 6,
                        },
                      ]}
                    >
                      {codeCopied ? (
                        <Check size={14} color="#121016" />
                      ) : (
                        <Copy size={14} color="#121016" />
                      )}
                      <Text style={{ color: '#121016', fontSize: 12, fontWeight: '700' }}>
                        {codeCopied
                          ? language === 'fa'
                            ? 'کپی شد!'
                            : 'Copied!'
                          : language === 'fa'
                            ? 'کپی کد'
                            : 'Copy Code'}
                      </Text>
                    </SnappyPressable>
                    <SnappyPressable
                      onPress={() => {
                        Share.share({
                          message:
                            language === 'fa'
                              ? `کد دعوت من در کنارِ هم (Beside): ${inviteCode}`
                              : `Join me on Beside! My invite code: ${inviteCode}`,
                        }).catch(() => {});
                      }}
                      style={[
                        styles.segBtn,
                        {
                          backgroundColor: theme.colors.surface,
                          borderRadius: theme.radii.sm,
                          borderWidth: 1,
                          borderColor: theme.colors.border,
                          flexDirection: 'row',
                          justifyContent: 'center',
                          alignItems: 'center',
                          gap: 6,
                        },
                      ]}
                    >
                      <Share2 size={14} color={theme.colors.primaryText} />
                      <Text
                        style={{
                          color: theme.colors.primaryText,
                          fontSize: 12,
                          fontWeight: '700',
                        }}
                      >
                        {language === 'fa' ? 'اشتراک‌گذاری' : 'Share'}
                      </Text>
                    </SnappyPressable>
                  </View>
                </View>
              ) : (
                <View style={[styles.segmentedRow, { marginTop: 10 }]}>
                  <SnappyPressable
                    onPress={onGenerateInvite}
                    style={[
                      styles.segBtn,
                      {
                        backgroundColor: theme.colors.elevatedSurface,
                        borderRadius: theme.radii.sm,
                      },
                    ]}
                  >
                    <Text style={{ color: theme.colors.primaryAccent, fontSize: 12, fontWeight: '700' }}>
                      {language === 'fa' ? 'ساخت کد دعوت' : 'Get Invite Code'}
                    </Text>
                  </SnappyPressable>
                </View>
              )}

              <View style={[styles.profileRow, { marginTop: 10 }]}>
                <TextInput
                  value={partnerCodeInput}
                  onChangeText={setPartnerCodeInput}
                  placeholder={language === 'fa' ? 'کد دعوت همسفر (BS-XXXX-XXXX)' : 'Partner code (e.g. BS-XXXX-XXXX)'}
                  placeholderTextColor={theme.colors.muted}
                  autoCapitalize="characters"
                  style={[
                    styles.nameInput,
                    {
                      color: theme.colors.primaryText,
                      backgroundColor: theme.colors.surface,
                      borderColor: theme.colors.border,
                      borderRadius: theme.radii.sm,
                    },
                  ]}
                />
                <SnappyPressable
                  onPress={async () => {
                    await onAcceptInvite();
                    await syncCloudOnce();
                  }}
                  style={{
                    backgroundColor: theme.colors.primaryAccent,
                    borderRadius: theme.radii.sm,
                    paddingHorizontal: 14,
                    paddingVertical: 10,
                  }}
                >
                  <Text style={{ color: '#121016', fontSize: 12, fontWeight: '700' }}>
                    {language === 'fa' ? 'اتصال' : 'Pair'}
                  </Text>
                </SnappyPressable>
              </View>
            </>
          )}

          {cloudStatusMsg ? (
            <Text style={{ color: theme.colors.secondaryText, fontSize: 12, marginTop: 8 }}>
              {cloudStatusMsg}
            </Text>
          ) : null}
        </SurfaceCard>

        {/* Profile & Built-in Avatar Picker */}
        <SurfaceCard elevated>
          <View style={styles.cardTitleRow}>
            <User size={17} color={theme.colors.primaryAccent} />
            <Text
              style={[
                styles.cardTitle,
                {
                  color: theme.colors.primaryText,
                  fontFamily: fontForLang(language, 'semibold'),
                },
              ]}
            >
              {language === 'fa' ? 'پروفایل و آواتار شما' : 'Your Profile & Avatar'}
            </Text>
          </View>
          <View style={styles.profileRow}>
            <UserAvatar
              avatarId={selfProfile.avatarId}
              initials={selfProfile.initials}
              size={50}
            />
            <TextInput
              value={nameInput}
              onChangeText={(val) => {
                setNameInput(val);
                if (nameSaveTimer.current) clearTimeout(nameSaveTimer.current);
                nameSaveTimer.current = setTimeout(() => {
                  updateSelfProfile({ name: val });
                }, 500);
              }}
              placeholder="Your display name"
              placeholderTextColor={theme.colors.muted}
              style={[
                styles.nameInput,
                {
                  color: theme.colors.primaryText,
                  backgroundColor: theme.colors.surface,
                  borderColor: theme.colors.border,
                  borderRadius: theme.radii.sm,
                },
              ]}
            />
          </View>
          <View style={styles.avatarGrid}>
            {AVATAR_PRESETS.map((preset) => {
              const selected = selfProfile.avatarId === preset.id;
              return (
                <Pressable
                  key={preset.id}
                  onPress={() => updateSelfProfile({ avatarId: preset.id })}
                  style={[
                    styles.avatarChoice,
                    {
                      borderColor: selected
                        ? theme.colors.primaryAccent
                        : 'transparent',
                      borderRadius: theme.radii.pill,
                    },
                  ]}
                >
                  <UserAvatar
                    avatarId={preset.id}
                    initials={selfProfile.initials}
                    size={38}
                  />
                </Pressable>
              );
            })}
          </View>
        </SurfaceCard>

        {/* Permissions & System Health */}
        <SurfaceCard>
          <View style={styles.cardTitleRow}>
            <ShieldAlert size={17} color={theme.colors.champagne} />
            <Text
              style={[
                styles.cardTitle,
                {
                  color: theme.colors.primaryText,
                  fontFamily: fontForLang(language, 'semibold'),
                },
              ]}
            >
              {language === 'fa'
                ? 'دسترسی‌ها و بهینه‌سازی باتری'
                : 'Permissions & Battery Protection'}
            </Text>
          </View>
          {permissionItems.map((item, idx) => (
            <View
              key={item.label}
              style={[
                styles.permRow,
                idx < permissionItems.length - 1 && {
                  borderBottomWidth: StyleSheet.hairlineWidth,
                  borderBottomColor: theme.colors.border,
                },
              ]}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ color: theme.colors.primaryText, fontSize: 13, fontWeight: '600' }}>
                  {item.label}
                </Text>
                <Text style={{ color: theme.colors.secondaryText, fontSize: 11 }}>
                  {item.required ? 'Required for reliable tracking' : 'Recommended'}
                </Text>
              </View>
              {item.granted ? (
                <StatusPill label="Granted" tone="accent" />
              ) : (
                <SnappyPressable
                  onPress={() => item.onOpen()}
                  style={[
                    styles.fixBtn,
                    {
                      backgroundColor: theme.colors.warningSubtle,
                      borderColor: theme.colors.warning,
                      borderRadius: theme.radii.pill,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: theme.colors.warning,
                      fontSize: 11,
                      fontWeight: '700',
                    }}
                  >
                    Open Settings
                  </Text>
                </SnappyPressable>
              )}
            </View>
          ))}
        </SurfaceCard>

        {/* Language Selector */}
        <SurfaceCard>
          <View style={styles.cardTitleRow}>
            <Globe size={17} color={theme.colors.champagne} />
            <Text
              style={[
                styles.cardTitle,
                {
                  color: theme.colors.primaryText,
                  fontFamily: fontForLang(language, 'semibold'),
                },
              ]}
            >
              {t.settings.language}
            </Text>
          </View>
          <View style={styles.segmentedRow}>
            {LANGUAGE_OPTIONS.map((opt) => {
              const active = language === opt.value;
              return (
                <Pressable
                  key={opt.value}
                  onPress={() => setLanguage(opt.value)}
                  style={[
                    styles.segBtn,
                    {
                      backgroundColor: active
                        ? theme.colors.primaryAccent
                        : theme.colors.elevatedSurface,
                      borderRadius: theme.radii.sm,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: active ? '#121016' : theme.colors.primaryText,
                      fontSize: 13,
                      fontWeight: '600',
                      fontFamily:
                        opt.value === 'fa'
                          ? theme.typography.fontFamily.persianMedium
                          : theme.typography.fontFamily.semibold,
                    }}
                  >
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </SurfaceCard>

        {/* Theme Selector */}
        <SurfaceCard>
          <View style={styles.cardTitleRow}>
            <Palette size={17} color={theme.colors.primaryAccent} />
            <Text
              style={[
                styles.cardTitle,
                {
                  color: theme.colors.primaryText,
                  fontFamily: fontForLang(language, 'semibold'),
                },
              ]}
            >
              {t.settings.appearance}
            </Text>
          </View>
          <View style={styles.segmentedRow}>
            {THEME_OPTIONS.map((opt) => {
              const active = preference === opt.value;
              return (
                <Pressable
                  key={opt.value}
                  onPress={() => setPreference(opt.value)}
                  style={[
                    styles.segBtn,
                    {
                      backgroundColor: active
                        ? theme.colors.primaryAccent
                        : theme.colors.elevatedSurface,
                      borderRadius: theme.radii.sm,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: active ? '#121016' : theme.colors.primaryText,
                      fontSize: 13,
                      fontWeight: '600',
                    }}
                  >
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </SurfaceCard>

        {/* Tracking Profile */}
        <SurfaceCard>
          <View style={styles.cardTitleRow}>
            <Sliders size={17} color={theme.colors.secondaryAccent} />
            <Text
              style={[
                styles.cardTitle,
                {
                  color: theme.colors.primaryText,
                  fontFamily: fontForLang(language, 'semibold'),
                },
              ]}
            >
              {t.settings.trackingProfile}
            </Text>
          </View>
          <View style={styles.segmentedRow}>
            {PROFILE_OPTIONS.map((opt) => {
              const active = trackingProfile === opt.value;
              return (
                <Pressable
                  key={opt.value}
                  onPress={() => setTrackingProfile(opt.value)}
                  style={[
                    styles.segBtn,
                    {
                      backgroundColor: active
                        ? theme.colors.secondaryAccent
                        : theme.colors.elevatedSurface,
                      borderRadius: theme.radii.sm,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: active ? '#121016' : theme.colors.primaryText,
                      fontSize: 12,
                      fontWeight: '600',
                    }}
                  >
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginTop: 8,
            }}
          >
            <View style={{ flex: 1, paddingRight: 10 }}>
              <Text style={{ color: theme.colors.primaryText, fontSize: 13, fontWeight: '600' }}>
                Auto Battery Saver (≤ 20%)
              </Text>
              <Text style={{ color: theme.colors.secondaryText, fontSize: 11 }}>
                Automatically reduce GPS polling when battery is low
              </Text>
            </View>
            <Switch
              value={autoBatterySaverEnabled}
              onValueChange={setAutoBatterySaverEnabled}
              trackColor={{
                false: theme.colors.elevatedSurface,
                true: theme.colors.primaryAccent,
              }}
            />
          </View>
        </SurfaceCard>

        {/* History Retention */}
        <SurfaceCard>
          <View style={styles.cardTitleRow}>
            <Shield size={17} color={theme.colors.primaryAccent} />
            <Text
              style={[
                styles.cardTitle,
                {
                  color: theme.colors.primaryText,
                  fontFamily: fontForLang(language, 'semibold'),
                },
              ]}
            >
              {t.settings.retention}
            </Text>
          </View>
          <View style={styles.segmentedRow}>
            {RETENTION_OPTIONS.map((opt) => {
              const active = historyRetention === opt.value;
              return (
                <Pressable
                  key={opt.value}
                  onPress={() => setHistoryRetention(opt.value)}
                  style={[
                    styles.segBtn,
                    {
                      backgroundColor: active
                        ? theme.colors.primaryAccent
                        : theme.colors.elevatedSurface,
                      borderRadius: theme.radii.sm,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: active ? '#121016' : theme.colors.primaryText,
                      fontSize: 12,
                      fontWeight: '600',
                    }}
                  >
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </SurfaceCard>

        {/* App Updates (Auto-Updater) */}
        <Pressable onPress={() => openUsageAccessSettings()}>
          <SurfaceCard elevated>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: theme.colors.primaryText, fontSize: 15, fontWeight: '700' }}>
                  Share Active App
                </Text>
                <Text style={{ color: theme.colors.secondaryText, fontSize: 12, marginTop: 2 }}>
                  {trackingEnv?.usageStatsGranted
                    ? 'Enabled • Shows which app you are using (e.g. Telegram)'
                    : 'Optional • Tap to allow Usage Access so partner sees active app'}
                </Text>
              </View>
              <Text style={{ color: trackingEnv?.usageStatsGranted ? '#2DD4BF' : theme.colors.primaryAccent, fontSize: 12, fontWeight: '700' }}>
                {trackingEnv?.usageStatsGranted ? 'On' : 'Enable'}
              </Text>
            </View>
          </SurfaceCard>
        </Pressable>

        <Pressable onPress={() => router.push('/updates')}>
          <SurfaceCard>
            <View style={styles.navRow}>
              <DownloadCloud size={19} color={theme.colors.champagne} />
              <View style={styles.navCol}>
                <Text
                  style={[styles.navTitle, { color: theme.colors.primaryText }]}
                >
                  App Updates (v{updateInfo.currentVersion})
                </Text>
                <Text
                  style={[styles.navSub, { color: theme.colors.secondaryText }]}
                >
                  {updateInfo.updateAvailable
                    ? `v${updateInfo.latestVersion} available`
                    : 'Up to date • Automatic improvements enabled'}
                </Text>
              </View>
              <ChevronRight size={18} color={theme.colors.secondaryText} />
            </View>
          </SurfaceCard>
        </Pressable>

        {/* Smart Offline Coverage */}
        <Pressable onPress={() => router.push('/smart-offline')}>
          <SurfaceCard>
            <View style={styles.navRow}>
              <HardDriveDownload size={19} color={theme.colors.primaryAccent} />
              <View style={styles.navCol}>
                <Text
                  style={[
                    styles.navTitle,
                    {
                      color: theme.colors.primaryText,
                      fontFamily: fontForLang(language, 'semibold'),
                    },
                  ]}
                >
                  {t.settings.smartOffline}
                </Text>
                <Text
                  style={[styles.navSub, { color: theme.colors.secondaryText }]}
                >
                  Whole cities (Tehran) & corridor suggestions
                </Text>
              </View>
              <ChevronRight size={18} color={theme.colors.secondaryText} />
            </View>
          </SurfaceCard>
        </Pressable>

        {/* Developer Tracking Diagnostics (Dev builds only) */}
        {__DEV__ ? (
          <Pressable onPress={() => router.push('/diagnostics')}>
            <SurfaceCard>
              <View style={styles.navRow}>
                <Activity size={19} color={theme.colors.secondaryAccent} />
                <View style={styles.navCol}>
                  <Text
                    style={[
                      styles.navTitle,
                      {
                        color: theme.colors.primaryText,
                        fontFamily: fontForLang(language, 'semibold'),
                      },
                    ]}
                  >
                    {t.settings.diagnostics}
                  </Text>
                  <Text
                    style={[styles.navSub, { color: theme.colors.secondaryText }]}
                  >
                    Requests/hr, accuracy, outliers, battery impact
                  </Text>
                </View>
                <ChevronRight size={18} color={theme.colors.secondaryText} />
              </View>
            </SurfaceCard>
          </Pressable>
        ) : null}

        {/* Map Attribution & Licenses */}
        <SurfaceCard>
          <View style={styles.cardTitleRow}>
            <MapPin size={17} color={theme.colors.secondaryAccent} />
            <Text
              style={[
                styles.cardTitle,
                {
                  color: theme.colors.primaryText,
                  fontFamily: fontForLang(language, 'semibold'),
                },
              ]}
            >
              {t.settings.attribution}
            </Text>
          </View>
          <Text style={{ color: theme.colors.secondaryText, fontSize: 12, lineHeight: 18 }}>
            Vector maps powered by MapLibre Native • © OpenStreetMap contributors • Map tiles via OpenFreeMap.
          </Text>
        </SurfaceCard>

        {/* Sign Out */}
        <SnappyPressable
          onPress={signOut}
          style={[
            styles.unpairBtn,
            {
              backgroundColor: theme.colors.elevatedSurface,
              borderColor: theme.colors.border,
              borderRadius: theme.radii.card,
            },
          ]}
        >
          <Text
            style={{
              color: theme.colors.primaryText,
              fontSize: 14,
              fontWeight: '700',
              fontFamily: fontForLang(language, 'semibold'),
            }}
          >
            {t.auth.signOut}
          </Text>
        </SnappyPressable>

        {/* Unpair / Break Up */}
        {isPaired ? (
          <SnappyPressable
            onPress={handleBreakUp}
            style={[
              styles.unpairBtn,
              {
                backgroundColor: theme.colors.dangerSubtle,
                borderColor: theme.colors.danger,
                borderRadius: theme.radii.card,
              },
            ]}
          >
            <HeartCrack size={17} color={theme.colors.danger} />
            <Text
              style={{
                color: theme.colors.danger,
                fontSize: 14,
                fontWeight: '700',
              }}
            >
              Unpair & Erase Local Pair Data
            </Text>
          </SnappyPressable>
        ) : null}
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
  title: { fontSize: 21, lineHeight: 26 },
  subtitle: { fontSize: 12 },
  scrollContent: { padding: 16, gap: 12, paddingBottom: 40 },
  cardTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  cardTitle: { fontSize: 15, fontWeight: '600' },
  profileRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
  nameInput: {
    flex: 1,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
  },
  avatarGrid: { flexDirection: 'row', justifyContent: 'space-between' },
  avatarChoice: { borderWidth: 2, padding: 2 },
  permRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
  },
  fixBtn: {
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  segmentedRow: { flexDirection: 'row', gap: 8 },
  segBtn: { flex: 1, alignItems: 'center', paddingVertical: 9 },
  navRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  navCol: { flex: 1, gap: 2 },
  navTitle: { fontSize: 15, fontWeight: '600' },
  navSub: { fontSize: 12 },
  unpairBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    borderWidth: 1,
    marginTop: 4,
  },
});

import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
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
  ArrowLeft,
  Download,
  EyeOff,
  Home,
  Link2,
  Moon,
  PauseCircle,
  Shield,
  Smartphone,
  Trash2,
} from 'lucide-react-native';
import { useTheme } from '../src/theme/ThemeProvider';
import { useAppStore } from '../src/stores/useAppStore';
import { SurfaceCard } from '../src/components/SurfaceCard';
import { SnappyPressable } from '../src/components/SnappyPressable';
import { fontForLang } from '../src/i18n/translations';
import { formatRelativeTime } from '../src/utils/format';
import { copyTextToClipboard } from '../src/features/tracking/providers/nativeBridge';
import {
  apiCreateShareLink,
  apiCreateWebhook,
  apiDeleteWebhook,
  apiDownloadExport,
  apiListSessions,
  apiListShareLinks,
  apiListWebhooks,
  apiRevokeAllSessions,
  apiRevokeSession,
  apiRevokeShareLink,
  apiUpdatePrivacySettings,
  DeviceSessionItem,
  ShareLinkItem,
  WebhookItem,
} from '../src/services/apiClient';

export default function PrivacyScreen() {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const language = useAppStore((s) => s.language);
  const isFa = language === 'fa';
  const serverBaseUrl = useAppStore((s) => s.serverBaseUrl);
  const accessToken = useAppStore((s) => s.authAccessToken);
  const privacyMode = useAppStore((s) => s.privacyMode);
  const privacyRadiusM = useAppStore((s) => s.privacyRadiusM);
  const quietStart = useAppStore((s) => s.quietStart);
  const quietEnd = useAppStore((s) => s.quietEnd);
  const sharingPaused = useAppStore((s) => s.sharingPaused);
  const setPrivacyLocal = useAppStore((s) => s.setPrivacyLocal);

  const [qsDraft, setQsDraft] = useState(quietStart);
  const [qeDraft, setQeDraft] = useState(quietEnd);
  const [links, setLinks] = useState<ShareLinkItem[]>([]);
  const [lastCreatedUrl, setLastCreatedUrl] = useState('');
  const [sessions, setSessions] = useState<DeviceSessionItem[]>([]);
  const [webhooks, setWebhooks] = useState<WebhookItem[]>([]);
  const [whUrl, setWhUrl] = useState('');
  const [whAllowLan, setWhAllowLan] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    if (!accessToken || !serverBaseUrl) return;
    const [l, s, w] = await Promise.all([
      apiListShareLinks(serverBaseUrl, accessToken),
      apiListSessions(serverBaseUrl, accessToken),
      apiListWebhooks(serverBaseUrl, accessToken),
    ]);
    setLinks(l);
    setSessions(s);
    setWebhooks(w);
  }, [accessToken, serverBaseUrl]);

  useEffect(() => {
    loadAll().catch(() => {});
  }, [loadAll]);

  useEffect(() => {
    setQsDraft(quietStart);
    setQeDraft(quietEnd);
  }, [quietStart, quietEnd]);

  const patchPrivacy = async (patch: {
    privacyMode?: 'exact' | 'bubble';
    privacyRadiusM?: number;
    quietStart?: string;
    quietEnd?: string;
    sharingPaused?: boolean;
  }) => {
    setPrivacyLocal(patch);
    if (!accessToken || !serverBaseUrl) return;
    const saved = await apiUpdatePrivacySettings(serverBaseUrl, accessToken, patch);
    if (!saved) {
      setFeedback(isFa ? 'ذخیره تنظیمات ناموفق بود.' : 'Could not save privacy setting.');
    } else {
      setFeedback(isFa ? 'تنظیمات ذخیره شد.' : 'Privacy settings updated.');
    }
  };

  const onCreateShare = async (duration: '1h' | '4h' | 'eod') => {
    if (!accessToken || !serverBaseUrl) return;
    const created = await apiCreateShareLink(serverBaseUrl, accessToken, {
      duration,
      label: duration === 'eod' ? 'End of day' : `Live (${duration})`,
    });
    if (created) {
      setLastCreatedUrl(created.url);
      await copyTextToClipboard(created.url).catch(() => {});
      setFeedback(isFa ? 'لینک موقت ساخته و کپی شد!' : 'Temporary link created and copied!');
      loadAll().catch(() => {});
    }
  };

  const onRevokeLink = async (id: string) => {
    if (!accessToken || !serverBaseUrl) return;
    await apiRevokeShareLink(serverBaseUrl, accessToken, id);
    loadAll().catch(() => {});
  };

  const onExport = async (format: 'gpx' | 'geojson' | 'csv') => {
    if (!accessToken || !serverBaseUrl) return;
    const text = await apiDownloadExport(serverBaseUrl, accessToken, format, 'self');
    if (!text) {
      setFeedback(isFa ? 'دریافت خروجی ناموفق بود.' : 'Export failed.');
      return;
    }
    await Share.share({
      title: `beside-export.${format}`,
      message: text.slice(0, 120_000),
    }).catch(() => {});
  };

  const onAddWebhook = async () => {
    if (!accessToken || !serverBaseUrl || !whUrl.trim()) return;
    const res = await apiCreateWebhook(serverBaseUrl, accessToken, {
      url: whUrl.trim(),
      allowLan: whAllowLan,
      includeCoords: false,
    });
    if (res.error) {
      Alert.alert(isFa ? 'خطا' : 'Webhook error', res.error);
      return;
    }
    setWhUrl('');
    Alert.alert(
      isFa ? 'وب‌هوک ساخته شد' : 'Webhook Created',
      `${isFa ? 'کلید امضا (فقط همین یک بار نمایش داده می‌شود):' : 'Signing secret (shown once):'}\n${res.secret}`,
    );
    loadAll().catch(() => {});
  };

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: theme.colors.background, paddingTop: insets.top + 8 },
      ]}
    >
      <View style={[styles.header, isFa && { flexDirection: 'row-reverse' }]}>
        <SnappyPressable
          onPress={() => router.back()}
          style={[
            styles.backBtn,
            { backgroundColor: theme.colors.surface, borderColor: theme.colors.border },
          ]}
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
            {isFa ? 'حریم خصوصی و اشتراک' : 'Privacy, Share & Export'}
          </Text>
          <Text style={{ color: theme.colors.secondaryText, fontSize: 12, textAlign: isFa ? 'right' : 'left' }}>
            {isFa
              ? 'کنترل دقیق اشتراک‌گذاری، لینک موقت، نشست‌ها و خروجی'
              : 'Pause sharing, bubble area, temp links, sessions & export'}
          </Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {feedback ? (
          <View
            style={[
              styles.banner,
              { backgroundColor: theme.colors.accentSubtle, borderColor: theme.colors.primaryAccent },
            ]}
          >
            <Text style={{ color: theme.colors.primaryText, fontSize: 12.5 }}>{feedback}</Text>
          </View>
        ) : null}

        {/* 1. Pause Sharing & Bubble Mode */}
        <SurfaceCard elevated>
          <View style={[styles.switchRow, isFa && { flexDirection: 'row-reverse' }]}>
            <View style={[styles.row, { flex: 1 }, isFa && { flexDirection: 'row-reverse' }]}>
              <PauseCircle size={17} color={theme.colors.warning} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: theme.colors.primaryText, fontSize: 14, fontWeight: '700' }}>
                  {isFa ? 'توقف موقت اشتراک‌گذاری' : 'Pause Location Sharing'}
                </Text>
                <Text style={{ color: theme.colors.secondaryText, fontSize: 11.5 }}>
                  {isFa
                    ? 'به جای آفلاین، حالت «متوقف شده» نمایش داده می‌شود.'
                    : 'Shown transparently as paused instead of offline.'}
                </Text>
              </View>
            </View>
            <Switch
              value={sharingPaused}
              onValueChange={(v) => patchPrivacy({ sharingPaused: v })}
            />
          </View>

          <View style={[styles.divider, { backgroundColor: theme.colors.border, marginVertical: 14 }]} />

          <View style={[styles.switchRow, isFa && { flexDirection: 'row-reverse' }]}>
            <View style={[styles.row, { flex: 1 }, isFa && { flexDirection: 'row-reverse' }]}>
              <EyeOff size={17} color={theme.colors.secondaryAccent} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: theme.colors.primaryText, fontSize: 14, fontWeight: '700' }}>
                  {isFa ? 'حالت محدوده تقریبی (اختیاری)' : 'Approximate Area (Bubble Mode)'}
                </Text>
                <Text style={{ color: theme.colors.secondaryText, fontSize: 11.5 }}>
                  {isFa
                    ? 'به‌جای نقطه دقیق، مرکز یک محدوده نمایش داده می‌شود.'
                    : 'Shows a fixed neighborhood center instead of exact pin.'}
                </Text>
              </View>
            </View>
            <Switch
              value={privacyMode === 'bubble'}
              onValueChange={(v) =>
                patchPrivacy({ privacyMode: v ? 'bubble' : 'exact' })
              }
            />
          </View>

          {privacyMode === 'bubble' ? (
            <View style={[styles.chipRow, { marginTop: 10 }]}>
              {[1000, 1500, 2000].map((r) => (
                <Pressable
                  key={r}
                  onPress={() => patchPrivacy({ privacyRadiusM: r })}
                  style={[
                    styles.chip,
                    {
                      backgroundColor:
                        privacyRadiusM === r
                          ? theme.colors.secondaryAccentSubtle
                          : theme.colors.elevatedSurface,
                      borderColor:
                        privacyRadiusM === r
                          ? theme.colors.secondaryAccent
                          : theme.colors.border,
                    },
                  ]}
                >
                  <Text style={{ color: theme.colors.primaryText, fontSize: 12, fontWeight: '700' }}>
                    {(r / 1000).toFixed(1)} km
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </SurfaceCard>

        {/* 2. Quiet Hours */}
        <SurfaceCard>
          <View style={[styles.sectionHead, isFa && { flexDirection: 'row-reverse' }]}>
            <Moon size={16} color={theme.colors.champagne} />
            <Text style={[styles.sectionTitle, { color: theme.colors.primaryText }]}>
              {isFa ? 'ساعت‌های سکوت اعلان‌ها' : 'Quiet Hours'}
            </Text>
          </View>
          <Text style={{ color: theme.colors.secondaryText, fontSize: 12, marginBottom: 10 }}>
            {isFa
              ? 'فقط صدای اعلان‌ها متوقف می‌شود؛ ردیابی و ثبت تاریخچه ادامه دارد.'
              : 'Mutes pop-up alerts only. Background tracking keeps working.'}
          </Text>
          <View style={[styles.row, { gap: 8 }]}>
            <TextInput
              value={qsDraft}
              onChangeText={setQsDraft}
              placeholder="23:00"
              placeholderTextColor={theme.colors.muted}
              style={[styles.input, { flex: 1, color: theme.colors.primaryText, borderColor: theme.colors.border, backgroundColor: theme.colors.elevatedSurface }]}
            />
            <Text style={{ color: theme.colors.muted }}>→</Text>
            <TextInput
              value={qeDraft}
              onChangeText={setQeDraft}
              placeholder="07:00"
              placeholderTextColor={theme.colors.muted}
              style={[styles.input, { flex: 1, color: theme.colors.primaryText, borderColor: theme.colors.border, backgroundColor: theme.colors.elevatedSurface }]}
            />
            <SnappyPressable
              onPress={() => patchPrivacy({ quietStart: qsDraft.trim(), quietEnd: qeDraft.trim() })}
              style={[styles.btn, { backgroundColor: theme.colors.primaryAccent }]}
            >
              <Text style={{ color: '#13111C', fontWeight: '700', fontSize: 12.5 }}>
                {isFa ? 'ذخیره' : 'Save'}
              </Text>
            </SnappyPressable>
          </View>
        </SurfaceCard>

        {/* 3. Temporary Web Share Links */}
        <SurfaceCard>
          <View style={[styles.sectionHead, isFa && { flexDirection: 'row-reverse' }]}>
            <Link2 size={16} color={theme.colors.primaryAccent} />
            <Text style={[styles.sectionTitle, { color: theme.colors.primaryText }]}>
              {isFa ? 'لینک اشتراک موقت' : 'Temporary Share Links'}
            </Text>
          </View>
          <Text style={{ color: theme.colors.secondaryText, fontSize: 12, marginBottom: 10 }}>
            {isFa
              ? 'یک لینک نقشه زنده برای دوستان یا خانواده بسازید. پس از انقضا یا لغو، فوراً غیرفعال می‌شود و هیچ تاریخچه‌ای نشان نمی‌دهد.'
              : 'Share an interactive live map with anyone temporarily. Stops working the moment it expires or is revoked — zero history shared.'}
          </Text>
          <View style={[styles.chipRow, { marginBottom: 10 }]}>
            {(['1h', '4h', 'eod'] as const).map((d) => (
              <SnappyPressable
                key={d}
                onPress={() => onCreateShare(d)}
                style={[styles.btn, { backgroundColor: theme.colors.elevatedSurface, borderWidth: 1, borderColor: theme.colors.border }]}
              >
                <Text style={{ color: theme.colors.primaryText, fontSize: 12, fontWeight: '700' }}>
                  {d === 'eod' ? (isFa ? 'تا پایان روز' : 'End of day') : d}
                </Text>
              </SnappyPressable>
            ))}
          </View>
          {lastCreatedUrl ? (
            <Pressable
              onPress={() => Share.share({ message: lastCreatedUrl }).catch(() => {})}
              style={[styles.linkBox, { backgroundColor: theme.colors.elevatedSurface, borderColor: theme.colors.primaryAccent }]}
            >
              <Text style={{ color: theme.colors.primaryAccent, fontSize: 12 }} numberOfLines={2}>
                {lastCreatedUrl}
              </Text>
            </Pressable>
          ) : null}
          <View style={{ gap: 8, marginTop: 10 }}>
            {links.filter((lk) => !lk.revoked).slice(0, 6).map((lk) => (
              <View
                key={lk.id}
                style={[styles.itemRow, { backgroundColor: theme.colors.elevatedSurface, borderColor: theme.colors.border }]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={{ color: theme.colors.primaryText, fontSize: 13, fontWeight: '600' }}>
                    {lk.label}
                  </Text>
                  <Text style={{ color: lk.expired ? theme.colors.danger : theme.colors.secondaryText, fontSize: 11 }}>
                    {lk.expired
                      ? isFa ? 'منقضی شده' : 'Expired'
                      : `${isFa ? 'انقضا: ' : 'Expires '}${lk.expiresAt.slice(0, 16).replace('T', ' ')} UTC`}
                  </Text>
                </View>
                {!lk.expired ? (
                  <Pressable onPress={() => onRevokeLink(lk.id)} hitSlop={8}>
                    <Trash2 size={15} color={theme.colors.danger} />
                  </Pressable>
                ) : null}
              </View>
            ))}
            {links.filter((lk) => !lk.revoked).length === 0 ? (
              <Text style={{ color: theme.colors.muted, fontSize: 12 }}>
                {isFa ? 'هیچ لینک فعالی وجود ندارد.' : 'No active share links right now.'}
              </Text>
            ) : null}
          </View>
        </SurfaceCard>

        {/* 4. Active Device Sessions */}
        <SurfaceCard>
          <View style={[styles.rowBetween, { marginBottom: 4 }]}>
            <View style={styles.row}>
              <Smartphone size={16} color={theme.colors.secondaryAccent} />
              <Text style={[styles.sectionTitle, { color: theme.colors.primaryText }]}>
                {isFa ? 'دستگاه فعال' : 'Active Session'}
              </Text>
            </View>
            {sessions.length > 1 ? (
              <Pressable
                onPress={async () => {
                  if (!accessToken || !serverBaseUrl) return;
                  await apiRevokeAllSessions(serverBaseUrl, accessToken, true);
                  loadAll().catch(() => {});
                }}
              >
                <Text style={{ color: theme.colors.danger, fontSize: 12, fontWeight: '700' }}>
                  {isFa ? 'خروج بقیه' : 'Sign out others'}
                </Text>
              </Pressable>
            ) : null}
          </View>
          <Text style={{ color: theme.colors.secondaryText, fontSize: 12, marginBottom: 10 }}>
            {isFa
              ? 'برای دقت ردیابی، در هر لحظه فقط یک دستگاه می‌تواند وارد حساب باشد.'
              : 'For tracking accuracy, only one device can be signed in per account at a time.'}
          </Text>
          <View style={{ gap: 8 }}>
            {sessions.slice(0, 6).map((ses) => (
              <View
                key={ses.id}
                style={[styles.itemRow, { backgroundColor: theme.colors.elevatedSurface, borderColor: theme.colors.border }]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={{ color: theme.colors.primaryText, fontSize: 13, fontWeight: '600' }}>
                    {ses.deviceLabel} {ses.isCurrent ? (isFa ? '(همین دستگاه)' : '(This device)') : ''}
                  </Text>
                  <Text style={{ color: theme.colors.secondaryText, fontSize: 11 }}>
                    {ses.revoked
                      ? isFa ? 'لغو شده' : 'Revoked'
                      : formatRelativeTime(ses.lastUsedAt, Date.now(), language)}
                  </Text>
                </View>
                {!ses.revoked && !ses.isCurrent ? (
                  <Pressable
                    onPress={async () => {
                      if (!accessToken || !serverBaseUrl) return;
                      await apiRevokeSession(serverBaseUrl, accessToken, ses.id);
                      loadAll().catch(() => {});
                    }}
                    hitSlop={8}
                  >
                    <Trash2 size={15} color={theme.colors.danger} />
                  </Pressable>
                ) : null}
              </View>
            ))}
          </View>
        </SurfaceCard>

        {/* 5. Export Data */}
        <SurfaceCard>
          <View style={[styles.sectionHead, isFa && { flexDirection: 'row-reverse' }]}>
            <Download size={16} color={theme.colors.success} />
            <Text style={[styles.sectionTitle, { color: theme.colors.primaryText }]}>
              {isFa ? 'خروجی تاریخچه موقعیت' : 'Export Your Data'}
            </Text>
          </View>
          <Text style={{ color: theme.colors.secondaryText, fontSize: 12, marginBottom: 10 }}>
            {isFa
              ? 'یک نسخه پشتیبان از تاریخچه موقعیت خودتان با فرمت استاندارد دانلود یا به اشتراک بگذارید.'
              : 'Download or share a copy of your own recorded history in standard map formats (GPX, GeoJSON, or CSV).'}
          </Text>
          <View style={styles.chipRow}>
            {(['gpx', 'geojson', 'csv'] as const).map((fmt) => (
              <SnappyPressable
                key={fmt}
                onPress={() => onExport(fmt)}
                style={[styles.btn, { backgroundColor: theme.colors.elevatedSurface, borderWidth: 1, borderColor: theme.colors.border }]}
              >
                <Text style={{ color: theme.colors.primaryText, fontWeight: '700', fontSize: 12.5 }}>
                  {fmt.toUpperCase()}
                </Text>
              </SnappyPressable>
            ))}
          </View>
        </SurfaceCard>

        {/* 6. Optional Home Assistant Webhook */}
        <SurfaceCard>
          <View style={[styles.sectionHead, isFa && { flexDirection: 'row-reverse' }]}>
            <Home size={16} color={theme.colors.champagne} />
            <Text style={[styles.sectionTitle, { color: theme.colors.primaryText }]}>
              {isFa ? 'اتصال به خانه هوشمند (اختیاری)' : 'Home Assistant Webhook'}
            </Text>
          </View>
          <Text style={{ color: theme.colors.secondaryText, fontSize: 12, marginBottom: 10 }}>
            {isFa
              ? 'اگر از خانه هوشمند (Home Assistant) استفاده می‌کنید، با رسیدن به خانه یا کم شدن شارژ به آن خبر می‌دهیم. مختصات دقیق ارسال نمی‌شود.'
              : 'Optional automation for smart-home users (e.g. turn on lights when arriving home). Exact coordinates are never sent by default.'}
          </Text>
          <TextInput
            value={whUrl}
            onChangeText={setWhUrl}
            autoCapitalize="none"
            placeholder="https://home.example/api/webhook/beside"
            placeholderTextColor={theme.colors.muted}
            style={[styles.input, { color: theme.colors.primaryText, borderColor: theme.colors.border, backgroundColor: theme.colors.elevatedSurface }]}
          />
          <View style={[styles.switchRow, { marginTop: 10 }]}>
            <Text style={{ color: theme.colors.secondaryText, fontSize: 12, flex: 1 }}>
              {isFa ? 'اجازه به آدرس شبکه محلی (LAN)' : 'Allow private LAN address'}
            </Text>
            <Switch value={whAllowLan} onValueChange={setWhAllowLan} />
          </View>
          <SnappyPressable
            onPress={onAddWebhook}
            style={[styles.btn, { backgroundColor: theme.colors.primaryAccent, marginTop: 10, alignSelf: 'flex-start' }]}
          >
            <Shield size={13} color="#13111C" />
            <Text style={{ color: '#13111C', fontWeight: '700', fontSize: 12.5 }}>
              {isFa ? 'افزودن وب‌هوک' : 'Add Webhook'}
            </Text>
          </SnappyPressable>
          <View style={{ gap: 8, marginTop: 10 }}>
            {webhooks.map((w) => (
              <View
                key={w.id}
                style={[styles.itemRow, { backgroundColor: theme.colors.elevatedSurface, borderColor: theme.colors.border }]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={{ color: theme.colors.primaryText, fontSize: 12.5 }} numberOfLines={1}>
                    {w.url}
                  </Text>
                  <Text style={{ color: theme.colors.muted, fontSize: 11 }}>
                    {w.lastStatus ? `Status: ${w.lastStatus}` : 'No deliveries yet'} · No exact coords
                  </Text>
                </View>
                <Pressable
                  onPress={async () => {
                    if (!accessToken || !serverBaseUrl) return;
                    await apiDeleteWebhook(serverBaseUrl, accessToken, w.id);
                    loadAll().catch(() => {});
                  }}
                  hitSlop={8}
                >
                  <Trash2 size={15} color={theme.colors.danger} />
                </Pressable>
              </View>
            ))}
          </View>
        </SurfaceCard>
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
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 13,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 21, lineHeight: 27 },
  content: { padding: 16, gap: 14, paddingBottom: 60 },
  banner: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  sectionTitle: { fontSize: 15, fontWeight: '700' },
  divider: { height: StyleSheet.hairlineWidth },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13.5,
  },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 12,
  },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  linkBox: {
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 4,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
});

import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BatteryCharging, Bell, CheckCircle2, MapPin, ShieldCheck } from 'lucide-react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { useAppStore } from '../../stores/useAppStore';
import { SurfaceCard } from '../../components/SurfaceCard';
import { SnappyPressable } from '../../components/SnappyPressable';
import { openDeviceBatterySettings } from '../tracking/providers/nativeBridge';
import { fontForLang } from '../../i18n/translations';

export function PermissionsGateScreen() {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const language = useAppStore((s) => s.language);
  const isRtl = language === 'fa';
  const trackingEnv = useAppStore((s) => s.trackingEnv);
  const requestLocationPermissions = useAppStore((s) => s.requestLocationPermissions);
  const requestNotifications = useAppStore((s) => s.requestNotifications);
  const refreshTrackingEnvironment = useAppStore((s) => s.refreshTrackingEnvironment);
  const completePermissionsOnboarding = useAppStore((s) => s.completePermissionsOnboarding);
  const [busy, setBusy] = useState(false);

  const locationOk = trackingEnv?.fineLocationGranted ?? false;
  const notifOk = trackingEnv?.notificationsEnabled ?? false;
  const batteryOk = trackingEnv?.isIgnoringBatteryOptimizations ?? false;

  const grantAll = async () => {
    setBusy(true);
    try {
      await requestLocationPermissions();
      await requestNotifications();
      await refreshTrackingEnvironment();
    } finally {
      setBusy(false);
    }
  };

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: theme.colors.background,
          paddingTop: insets.top + 28,
          paddingBottom: insets.bottom + 24,
        },
      ]}
    >
      <View style={styles.header}>
        <View
          style={[
            styles.iconCircle,
            { backgroundColor: theme.colors.accentSubtle },
          ]}
        >
          <ShieldCheck size={30} color={theme.colors.primaryAccent} />
        </View>
        <Text
          style={[
            styles.title,
            {
              color: theme.colors.primaryText,
              fontFamily: fontForLang(language, 'bold'),
            },
          ]}
        >
          {isRtl ? 'دسترسی‌های ضروری کنارِ هم' : 'Permissions Needed'}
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
          {isRtl
            ? 'برای نمایش دقیق موقعیت، اعلان‌های لحظه‌ای و وضعیت زنده همسفر، این دسترسی‌ها را فعال کنید.'
            : 'Enable these permissions once so live location, arrival alerts, and partner status work reliably.'}
        </Text>
      </View>

      <View style={styles.cards}>
        <SurfaceCard elevated>
          <View style={[styles.row, isRtl && { flexDirection: 'row-reverse' }]}>
            <MapPin size={20} color={locationOk ? theme.colors.success : theme.colors.primaryAccent} />
            <View style={{ flex: 1 }}>
              <Text
                style={{
                  color: theme.colors.primaryText,
                  fontSize: 15,
                  fontWeight: '700',
                  fontFamily: fontForLang(language, 'semibold'),
                  textAlign: isRtl ? 'right' : 'left',
                }}
              >
                {isRtl ? 'موقعیت مکانی (دقیق و پس‌زمینه)' : 'Location (Precise & Background)'}
              </Text>
              <Text
                style={{
                  color: theme.colors.secondaryText,
                  fontSize: 12,
                  fontFamily: fontForLang(language, 'regular'),
                  textAlign: isRtl ? 'right' : 'left',
                }}
              >
                {isRtl ? 'اشتراک‌گذاری موقعیت و ثبت مسیرها' : 'Share your location and detect trips'}
              </Text>
            </View>
            {locationOk ? (
              <CheckCircle2 size={20} color={theme.colors.success} />
            ) : (
              <SnappyPressable
                onPress={() => requestLocationPermissions()}
                style={[styles.grantBtn, { backgroundColor: theme.colors.primaryAccent }]}
              >
                <Text style={styles.grantBtnText}>{isRtl ? 'فعال‌سازی' : 'Allow'}</Text>
              </SnappyPressable>
            )}
          </View>
        </SurfaceCard>

        <SurfaceCard elevated>
          <View style={[styles.row, isRtl && { flexDirection: 'row-reverse' }]}>
            <Bell size={20} color={notifOk ? theme.colors.success : theme.colors.primaryAccent} />
            <View style={{ flex: 1 }}>
              <Text
                style={{
                  color: theme.colors.primaryText,
                  fontSize: 15,
                  fontWeight: '700',
                  fontFamily: fontForLang(language, 'semibold'),
                  textAlign: isRtl ? 'right' : 'left',
                }}
              >
                {isRtl ? 'اعلان‌ها و نوار وضعیت زنده' : 'Notifications & Live Status Bar'}
              </Text>
              <Text
                style={{
                  color: theme.colors.secondaryText,
                  fontSize: 12,
                  fontFamily: fontForLang(language, 'regular'),
                  textAlign: isRtl ? 'right' : 'left',
                }}
              >
                {isRtl ? 'پیام‌ها، ورود و خروج، باتری همسفر' : 'Messages, arrivals, battery & live status'}
              </Text>
            </View>
            {notifOk ? (
              <CheckCircle2 size={20} color={theme.colors.success} />
            ) : (
              <SnappyPressable
                onPress={() => requestNotifications()}
                style={[styles.grantBtn, { backgroundColor: theme.colors.primaryAccent }]}
              >
                <Text style={styles.grantBtnText}>{isRtl ? 'فعال‌سازی' : 'Allow'}</Text>
              </SnappyPressable>
            )}
          </View>
        </SurfaceCard>

        <SurfaceCard elevated>
          <View style={[styles.row, isRtl && { flexDirection: 'row-reverse' }]}>
            <BatteryCharging size={20} color={batteryOk ? theme.colors.success : theme.colors.warning} />
            <View style={{ flex: 1 }}>
              <Text
                style={{
                  color: theme.colors.primaryText,
                  fontSize: 15,
                  fontWeight: '700',
                  fontFamily: fontForLang(language, 'semibold'),
                  textAlign: isRtl ? 'right' : 'left',
                }}
              >
                {isRtl ? 'اجرای بدون محدودیت باتری' : 'Unrestricted Battery'}
              </Text>
              <Text
                style={{
                  color: theme.colors.secondaryText,
                  fontSize: 12,
                  fontFamily: fontForLang(language, 'regular'),
                  textAlign: isRtl ? 'right' : 'left',
                }}
              >
                {isRtl ? 'جلوگیری از بسته شدن برنامه در پس‌زمینه' : 'Prevents Android from pausing updates'}
              </Text>
            </View>
            {batteryOk ? (
              <CheckCircle2 size={20} color={theme.colors.success} />
            ) : (
              <SnappyPressable
                onPress={() => openDeviceBatterySettings()}
                style={[styles.grantBtn, { backgroundColor: theme.colors.elevatedSurface }]}
              >
                <Text style={[styles.grantBtnText, { color: theme.colors.primaryText }]}>
                  {isRtl ? 'تنظیمات' : 'Settings'}
                </Text>
              </SnappyPressable>
            )}
          </View>
        </SurfaceCard>
      </View>

      <View style={styles.footer}>
        {(!locationOk || !notifOk) ? (
          <SnappyPressable
            disabled={busy}
            onPress={grantAll}
            style={[styles.primaryBtn, { backgroundColor: theme.colors.primaryAccent }]}
          >
            <Text style={[styles.primaryBtnText, { fontFamily: fontForLang(language, 'bold') }]}>
              {isRtl ? 'فعال‌سازی همه دسترسی‌ها' : 'Grant All Permissions'}
            </Text>
          </SnappyPressable>
        ) : null}

        <SnappyPressable
          onPress={completePermissionsOnboarding}
          style={[
            styles.primaryBtn,
            {
              backgroundColor:
                locationOk && notifOk
                  ? theme.colors.primaryAccent
                  : theme.colors.elevatedSurface,
            },
          ]}
        >
          <Text
            style={[
              styles.primaryBtnText,
              {
                color: locationOk && notifOk ? '#121016' : theme.colors.secondaryText,
                fontFamily: fontForLang(language, 'bold'),
              },
            ]}
          >
            {locationOk && notifOk
              ? isRtl
                ? 'ورود به کنارِ هم'
                : 'Continue to Beside'
              : isRtl
                ? 'ادامه با دسترسی محدود'
                : 'Continue anyway'}
          </Text>
        </SnappyPressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 20, justifyContent: 'space-between' },
  header: { alignItems: 'center', gap: 10 },
  iconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 22, fontWeight: '800', textAlign: 'center' },
  subtitle: { fontSize: 13, textAlign: 'center', lineHeight: 20, paddingHorizontal: 10 },
  cards: { gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  grantBtn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10 },
  grantBtnText: { color: '#121016', fontSize: 12, fontWeight: '700' },
  footer: { gap: 10 },
  primaryBtn: { paddingVertical: 15, borderRadius: 16, alignItems: 'center' },
  primaryBtnText: { color: '#121016', fontSize: 15, fontWeight: '800' },
});

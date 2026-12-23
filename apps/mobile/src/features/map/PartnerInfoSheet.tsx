import React, { useMemo, useState } from 'react';
import {
  Dimensions,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useRouter } from 'expo-router';
import {
  Activity,
  Battery,
  BatteryCharging,
  Bike,
  Car,
  Footprints,
  Heart,
  MapPin,
  Navigation,
  PauseCircle,
  Radio,
  ShieldAlert,
  Signal,
  Sparkles,
  Wifi,
  WifiOff,
} from 'lucide-react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { useAppStore } from '../../stores/useAppStore';
import {
  formatCompactTime,
  formatDurationMinutes,
  formatTrackingStatus,
} from '../../utils/format';
import {
  formatConfidenceLabel,
  formatPresentationLabel,
  hasUsableLocation,
  MOVEMENT_FRESH_MS,
} from '../location-intelligence/quality';
import { useNow } from '../../hooks/useNow';
import { translateTogetherState } from '../geofencing/togetherPresence';
import { formatMovementWithSpeed } from '../device-status/sleepReport';
import { estimatePartnerContext } from '../device-status/deviceStatusEngine';
import {
  AccuracyBarsIcon,
  BatteryIllustration,
  OfflineAntennaIcon,
  PermissionRevokedIcon,
  RealSignalIcon,
  RealWifiIcon,
} from '../../components/ColoredIcons';
import { StatusIllustration } from '../../components/StatusIllustration';
import { UserAvatar } from '../../components/UserAvatar';
import {
  fontForLang,
  translateMovementStatus,
} from '../../i18n/translations';
import { PartnerProfile } from '../../types/domain';

type SheetSnap = 'collapsed' | 'intermediate' | 'expanded';

const SCREEN_HEIGHT = Dimensions.get('window').height;
const SNAP_HEIGHTS: Record<SheetSnap, number> = {
  collapsed: 74,
  intermediate: Math.min(280, SCREEN_HEIGHT * 0.38),
  expanded: Math.min(470, SCREEN_HEIGHT * 0.65),
};

function MovementIcon({
  status,
  color,
}: {
  status: PartnerProfile['movementStatus'];
  color: string;
}) {
  switch (status) {
    case 'walking':
      return <Footprints size={14} color={color} />;
    case 'running':
      return <Activity size={14} color={color} />;
    case 'cycling':
      return <Bike size={14} color={color} />;
    case 'driving':
      return <Car size={14} color={color} />;
    default:
      return <MapPin size={14} color={color} />;
  }
}

export function PartnerInfoSheet() {
  const { theme } = useTheme();
  const router = useRouter();
  const partner = useAppStore((s) => s.partner);
  const togetherState = useAppStore((s) => s.togetherState);
  const togetherDistanceMeters = useAppStore((s) => s.togetherDistanceMeters);
  const trackingEnv = useAppStore((s) => s.trackingEnv);
  const language = useAppStore((s) => s.language);
  const isRtl = language === 'fa';
  const nowMs = useNow(1000);
  const moodActive = Boolean(
    (partner.moodEmoji || partner.moodText) &&
      (!partner.moodExpiresAt || Date.parse(partner.moodExpiresAt) > nowMs),
  );
  const signalLevel = partner.signalStrengthLevel ?? 0;
  const simulatePartnerQuality = useAppStore((s) => s.simulatePartnerQuality);

  const [snap, setSnap] = useState<SheetSnap>('collapsed');

  const sheetHeight = useSharedValue(SNAP_HEIGHTS.collapsed);
  const startHeight = useSharedValue(SNAP_HEIGHTS.collapsed);

  const snapTo = (target: SheetSnap) => {
    setSnap(target);
    sheetHeight.value = withSpring(SNAP_HEIGHTS[target], {
      damping: 26,
      stiffness: 380,
      mass: 0.75,
    });
  };

  const panGesture = useMemo(
    () =>
      Gesture.Pan()
        .onBegin(() => {
          startHeight.value = sheetHeight.value;
        })
        .onUpdate((e) => {
          const next = startHeight.value - e.translationY;
          sheetHeight.value = Math.max(
            SNAP_HEIGHTS.collapsed - 20,
            Math.min(SNAP_HEIGHTS.expanded + 20, next),
          );
        })
        .onEnd((e) => {
          const current = sheetHeight.value;
          let target: SheetSnap = 'collapsed';
          if (e.velocityY < -450) {
            target =
              current > SNAP_HEIGHTS.intermediate ? 'expanded' : 'intermediate';
          } else if (e.velocityY > 450) {
            target =
              current < SNAP_HEIGHTS.intermediate ? 'collapsed' : 'intermediate';
          } else {
            const dists: [SheetSnap, number][] = [
              ['collapsed', Math.abs(current - SNAP_HEIGHTS.collapsed)],
              ['intermediate', Math.abs(current - SNAP_HEIGHTS.intermediate)],
              ['expanded', Math.abs(current - SNAP_HEIGHTS.expanded)],
            ];
            dists.sort((a, b) => a[1] - b[1]);
            target = dists[0][0];
          }
          sheetHeight.value = withSpring(SNAP_HEIGHTS[target], {
            damping: 26,
            stiffness: 380,
            mass: 0.75,
          });
          runOnJS(setSnap)(target);
        }),
    [sheetHeight, startHeight],
  );

  const animatedStyle = useAnimatedStyle(() => ({
    height: sheetHeight.value,
  }));

  const hasPartnerLoc = hasUsableLocation(partner.location);
  const locTimestamp = hasPartnerLoc ? partner.location.timestamp : '';
  const locTsMs = locTimestamp ? Date.parse(locTimestamp) : NaN;
  const hasFreshMovement =
    hasPartnerLoc &&
    partner.isOnline &&
    Number.isFinite(locTsMs) &&
    nowMs - locTsMs <= MOVEMENT_FRESH_MS;
  const displayedMovementStatus: PartnerProfile['movementStatus'] =
    hasFreshMovement && partner.movementStatus !== 'unknown'
      ? partner.movementStatus
      : partner.isOnline
        ? 'stationary'
        : 'unknown';
  const displayedStatusKey: PartnerProfile['movementStatus'] | 'sleeping' | 'stale' =
    partner.isLikelySleeping
      ? 'sleeping'
      : hasFreshMovement && partner.movementStatus !== 'unknown'
        ? partner.movementStatus
        : partner.isOnline
          ? 'stationary'
          : hasPartnerLoc
            ? 'stale'
            : 'unknown';
  const trackingMeta = formatTrackingStatus(partner.trackingStatus);
  const movementLabel = formatMovementWithSpeed(
    displayedStatusKey,
    hasFreshMovement ? partner.location.speedMps : null,
  );
  const contextEstimate = estimatePartnerContext(
    partner,
    new Date(nowMs).getHours(),
    undefined,
    language,
  );

  const isPermRestricted =
    partner.trackingStatus === 'permission_revoked' ||
    partner.trackingStatus === 'location_services_disabled' ||
    partner.trackingStatus === 'background_restricted';

  const NetworkIcon = isPermRestricted
    ? PermissionRevokedIcon
    : !partner.isOnline || partner.networkType === 'offline'
      ? OfflineAntennaIcon
      : partner.networkType === 'wifi'
        ? RealWifiIcon
        : RealSignalIcon;

  return (
    <Animated.View
      style={[
        styles.sheet,
        {
          backgroundColor: theme.colors.surface,
          borderColor: theme.colors.border,
          borderTopLeftRadius: theme.radii.sheet,
          borderTopRightRadius: theme.radii.sheet,
          shadowColor: theme.colors.cardShadow,
        },
        animatedStyle,
      ]}
    >
      <GestureDetector gesture={panGesture}>
        <Pressable
          onPress={() =>
            snapTo(
              snap === 'collapsed'
                ? 'intermediate'
                : snap === 'intermediate'
                  ? 'expanded'
                  : 'collapsed',
            )
          }
          style={styles.handleArea}
        >
          <View
            style={[styles.handle, { backgroundColor: theme.colors.border }]}
          />

          {/* Header Summary: Icon-based accuracy bars & network, compact time */}
          <View style={styles.headerRow}>
            <View style={styles.avatarRow}>
              <UserAvatar
                avatarId={partner.avatarId}
                initials={partner.initials}
                size={42}
              />

              <View style={styles.nameCol}>
                <View style={styles.nameLine}>
                  <Text
                    style={[
                      styles.partnerName,
                      {
                        color: theme.colors.primaryText,
                        fontFamily: theme.typography.fontFamily.bold,
                      },
                    ]}
                  >
                    {partner.name}
                  </Text>
                  <View style={styles.iconStrip}>
                    <NetworkIcon
                      level={signalLevel}
                      size={14}
                      color={
                        isPermRestricted || !partner.isOnline
                          ? theme.colors.warning
                          : theme.colors.primaryAccent
                      }
                    />
                    <AccuracyBarsIcon
                      confidence={partner.location.confidence}
                      size={14}
                    />
                  </View>
                </View>

                <View style={styles.movementLine}>
                  <StatusIllustration
                    status={displayedMovementStatus}
                    size={18}
                  />
                  <Text
                    style={[
                      styles.metaSub,
                      {
                        color: theme.colors.secondaryText,
                        fontFamily: theme.typography.fontFamily.regular,
                      },
                    ]}
                    numberOfLines={1}
                  >
                    {partner.currentPlaceName && hasPartnerLoc
                      ? `${partner.currentPlaceName} • ${formatCompactTime(locTimestamp, nowMs, language)}`
                      : `${translateMovementStatus(displayedStatusKey, language)} • ${formatCompactTime(locTimestamp, nowMs, language)}`}
                  </Text>
                </View>
              </View>
            </View>

            <View style={styles.batteryChip}>
              <BatteryIllustration
                percent={partner.batteryPercent}
                isCharging={partner.isCharging}
                size={20}
              />
              <Text
                style={[
                  styles.batteryText,
                  {
                    color: theme.colors.primaryText,
                    fontFamily: theme.typography.fontFamily.semibold,
                  },
                ]}
              >
                {partner.lastUpdatedAt ? `${partner.batteryPercent}%` : '—'}
              </Text>
            </View>
          </View>
        </Pressable>
      </GestureDetector>

      {/* Intermediate & Expanded Content (visible live while dragging) */}
      <ScrollView
        style={styles.scrollBody}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {partner.location.suspiciousReason ? (
          <View
            style={[
              styles.etaCard,
              {
                backgroundColor: theme.colors.warningSubtle,
                borderColor: theme.colors.warning,
                borderRadius: theme.radii.card,
              },
            ]}
          >
            <ShieldAlert size={16} color={theme.colors.warning} />
            <Text
              style={[
                styles.etaText,
                {
                  color: theme.colors.warning,
                  fontFamily: theme.typography.fontFamily.medium,
                },
              ]}
            >
              {partner.location.suspiciousReason}
            </Text>
          </View>
        ) : null}

        {/* Partner Mood, Together Status & Transparent Sharing Pause Chips */}
        {(moodActive || togetherState !== 'unknown' || partner.trackingStatus === 'sharing_paused' || partner.privacyMode === 'bubble') ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
            {partner.trackingStatus === 'sharing_paused' ? (
              <View
                style={[
                  styles.etaCard,
                  {
                    paddingVertical: 6,
                    paddingHorizontal: 10,
                    backgroundColor: theme.colors.warningSubtle,
                    borderColor: theme.colors.warning,
                    borderRadius: 999,
                  },
                ]}
              >
                <PauseCircle size={13} color={theme.colors.warning} />
                <Text style={{ fontSize: 12, fontWeight: '600', color: theme.colors.warning }}>
                  {isRtl ? 'اشتراک موقتاً متوقف است' : 'Sharing paused'}
                </Text>
              </View>
            ) : null}
            {partner.privacyMode === 'bubble' ? (
              <View
                style={[
                  styles.etaCard,
                  {
                    paddingVertical: 6,
                    paddingHorizontal: 10,
                    backgroundColor: theme.colors.elevatedSurface,
                    borderColor: theme.colors.border,
                    borderRadius: 999,
                  },
                ]}
              >
                <Text style={{ fontSize: 12, fontWeight: '600', color: theme.colors.secondaryText }}>
                  {isRtl ? 'محدوده تقریبی' : 'Approximate area'}
                </Text>
              </View>
            ) : null}
            {togetherState !== 'unknown' ? (
              <Pressable
                onPress={() => router.push('/couple')}
                style={[
                  styles.etaCard,
                  {
                    paddingVertical: 6,
                    paddingHorizontal: 10,
                    backgroundColor:
                      togetherState === 'together'
                        ? theme.colors.accentSubtle
                        : theme.colors.elevatedSurface,
                    borderColor:
                      togetherState === 'together'
                        ? theme.colors.primaryAccent
                        : theme.colors.border,
                    borderRadius: 999,
                  },
                ]}
              >
                <Heart size={13} color={theme.colors.primaryAccent} />
                <Text style={{ fontSize: 12, fontWeight: '600', color: theme.colors.primaryText }}>
                  {translateTogetherState(togetherState, language)}
                  {togetherDistanceMeters !== null
                    ? ` • ${togetherDistanceMeters < 1000 ? `${togetherDistanceMeters} m` : `${(togetherDistanceMeters / 1000).toFixed(1)} km`}`
                    : ''}
                </Text>
              </Pressable>
            ) : null}
            {moodActive ? (
              <Pressable
                onPress={() => router.push('/couple')}
                style={[
                  styles.etaCard,
                  {
                    paddingVertical: 6,
                    paddingHorizontal: 10,
                    backgroundColor: theme.colors.elevatedSurface,
                    borderColor: theme.colors.border,
                    borderRadius: 999,
                  },
                ]}
              >
                <Text style={{ fontSize: 12, fontWeight: '600', color: theme.colors.primaryText }}>
                  {[partner.moodEmoji, partner.moodText].filter(Boolean).join(' ')}
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {/* Smart Estimated Partner Context (Working, Sleeping, Driving, etc.) */}
        <View
          style={[
            styles.contextCard,
            {
              backgroundColor: theme.colors.elevatedSurface,
              borderColor: theme.colors.border,
              borderRadius: theme.radii.card,
            },
          ]}
        >
          <Sparkles size={16} color={theme.colors.champagne} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text
              style={{
                color: theme.colors.primaryText,
                fontSize: 13,
                fontWeight: '700',
                textAlign: isRtl ? 'right' : 'left',
                fontFamily: fontForLang(language, 'semibold'),
              }}
            >
              {partner.trackingStatus === 'location_unavailable' && isRtl
                ? 'هنوز همسفری متصل نشده است'
                : contextEstimate.label}
            </Text>
            <Text
              style={{
                color: theme.colors.secondaryText,
                fontSize: 12,
                textAlign: isRtl ? 'right' : 'left',
                fontFamily: fontForLang(language, 'regular'),
              }}
            >
              {partner.trackingStatus === 'location_unavailable' && isRtl
                ? 'از تنظیمات کد دعوت بسازید یا کد همسفر خود را وارد کنید.'
                : contextEstimate.detail}
            </Text>
          </View>
        </View>

        {partner.etaMinutes !== null && partner.etaDestinationName ? (
          <View
            style={[
              styles.etaCard,
              {
                backgroundColor: theme.colors.elevatedSurface,
                borderColor: theme.colors.border,
                borderRadius: theme.radii.card,
              },
            ]}
          >
            <Navigation size={16} color={theme.colors.primaryAccent} />
            <Text
              style={[
                styles.etaText,
                {
                  color: theme.colors.primaryText,
                  fontFamily: theme.typography.fontFamily.medium,
                },
              ]}
            >
              Approx. {formatDurationMinutes(partner.etaMinutes, language)} ({partner.etaDistanceKm} km) to{' '}
              {partner.etaDestinationName}
            </Text>
          </View>
        ) : null}

        {/* Device & Location Telemetry Grid */}
        <View style={styles.grid}>
          <View
            style={[
              styles.gridItem,
              {
                backgroundColor: theme.colors.elevatedSurface,
                borderRadius: theme.radii.card,
              },
            ]}
          >
            <Radio size={15} color={theme.colors.secondaryAccent} />
            <Text style={[styles.gridLabel, { color: theme.colors.secondaryText, fontFamily: fontForLang(language, 'regular') }]}>
              {isRtl ? 'دقت موقعیت' : 'Accuracy'}
            </Text>
            <Text style={[styles.gridValue, { color: theme.colors.primaryText, fontFamily: fontForLang(language, 'semibold') }]}>
              ±{Math.round(partner.location.accuracyMeters)}m (
              {isRtl
                ? partner.location.presentationState === 'fresh'
                  ? 'زنده'
                  : partner.location.presentationState === 'unavailable'
                    ? 'نامشخص'
                    : 'تقریبی'
                : formatPresentationLabel(partner.location.presentationState)})
            </Text>
          </View>

          <View
            style={[
              styles.gridItem,
              {
                backgroundColor: theme.colors.elevatedSurface,
                borderRadius: theme.radii.card,
              },
            ]}
          >
            <NetworkIcon size={15} color={theme.colors.secondaryAccent} />
            <Text style={[styles.gridLabel, { color: theme.colors.secondaryText, fontFamily: fontForLang(language, 'regular') }]}>
              {isRtl ? 'شبکه و شارژ' : 'Network'}
            </Text>
            <Text style={[styles.gridValue, { color: theme.colors.primaryText, fontFamily: fontForLang(language, 'semibold') }]} numberOfLines={2}>
              {(() => {
                const netGen =
                  partner.networkType === 'wifi'
                    ? partner.wifiSsid
                      ? `Wi-Fi (${partner.wifiSsid})`
                      : isRtl
                        ? 'وای‌فای'
                        : 'Wi-Fi'
                    : partner.networkType === 'offline' || !partner.isOnline
                      ? isRtl
                        ? 'آفلاین'
                        : 'Offline'
                      : `${partner.networkType.toUpperCase()}${partner.carrierName ? ` (${partner.carrierName})` : ''}`;
                const power = partner.isCharging
                  ? isRtl
                    ? 'در حال شارژ'
                    : 'Charging'
                  : isRtl
                    ? 'روی باتری'
                    : 'On battery';
                return `${netGen} • ${power}`;
              })()}
            </Text>
          </View>

          <View
            style={[
              styles.gridItem,
              {
                backgroundColor: theme.colors.elevatedSurface,
                borderRadius: theme.radii.card,
              },
            ]}
          >
            <ShieldAlert
              size={15}
              color={
                trackingMeta.isHealthy
                  ? theme.colors.primaryAccent
                  : theme.colors.warning
              }
            />
            <Text style={[styles.gridLabel, { color: theme.colors.secondaryText, fontFamily: fontForLang(language, 'regular') }]}>
              {isRtl ? 'وضعیت ردیابی' : 'Tracking Status'}
            </Text>
            <Text style={[styles.gridValue, { color: theme.colors.primaryText, fontFamily: fontForLang(language, 'semibold') }]}>
              {isRtl
                ? trackingMeta.isHealthy
                  ? 'اشتراک‌گذاری فعال'
                  : 'موقعیت در دسترس نیست'
                : trackingMeta.label}
            </Text>
          </View>

          <View
            style={[
              styles.gridItem,
              {
                backgroundColor: theme.colors.elevatedSurface,
                borderRadius: theme.radii.card,
              },
            ]}
          >
            <MapPin size={15} color={theme.colors.primaryAccent} />
            <Text style={[styles.gridLabel, { color: theme.colors.secondaryText, fontFamily: fontForLang(language, 'regular') }]}>
              {isRtl ? 'اطمینان GPS' : 'Confidence'}
            </Text>
            <Text style={[styles.gridValue, { color: theme.colors.primaryText, fontFamily: fontForLang(language, 'semibold') }]}>
              {isRtl
                ? partner.location.confidence === 'high'
                  ? 'اطمینان بالا'
                  : partner.location.confidence === 'medium'
                    ? 'اطمینان متوسط'
                    : partner.location.confidence === 'low'
                      ? 'اطمینان کم'
                      : 'نامشخص'
                : formatConfidenceLabel(partner.location.confidence)}
            </Text>
          </View>
        </View>

        {/* GPS Quality Preview Switcher (Dev only) */}
        {__DEV__ ? (
          <>
            <Text
              style={[
                styles.sectionTitle,
                {
                  color: theme.colors.secondaryText,
                  fontFamily: theme.typography.fontFamily.semibold,
                },
              ]}
            >
              GPS QUALITY VISUALIZATION
            </Text>
            <View style={styles.chipRow}>
          <Pressable
            onPress={() =>
              simulatePartnerQuality('fresh', 'sharing_active', 18)
            }
            style={[
              styles.checkInChip,
              {
                backgroundColor: theme.colors.accentSubtle,
                borderColor: theme.colors.primaryAccent,
                borderRadius: theme.radii.pill,
              },
            ]}
          >
            <Text style={[styles.checkInText, { color: theme.colors.primaryAccent }]}>
              Live (18m)
            </Text>
          </Pressable>
          <Pressable
            onPress={() =>
              simulatePartnerQuality('approximate', 'sharing_active', 85)
            }
            style={[
              styles.checkInChip,
              {
                backgroundColor: theme.colors.warningSubtle,
                borderColor: theme.colors.warning,
                borderRadius: theme.radii.pill,
              },
            ]}
          >
            <Text style={[styles.checkInText, { color: theme.colors.warning }]}>
              Approximate (85m)
            </Text>
          </Pressable>
          <Pressable
            onPress={() =>
              simulatePartnerQuality('stale', 'device_offline', 210)
            }
            style={[
              styles.checkInChip,
              {
                backgroundColor: theme.colors.warningSubtle,
                borderColor: theme.colors.warning,
                borderRadius: theme.radii.pill,
              },
            ]}
          >
            <Text style={[styles.checkInText, { color: theme.colors.warning }]}>
              Stale / Offline
            </Text>
          </Pressable>
          <Pressable
            onPress={() =>
              simulatePartnerQuality('unavailable', 'permission_revoked', 0)
            }
            style={[
              styles.checkInChip,
              {
                backgroundColor: theme.colors.dangerSubtle,
                borderColor: theme.colors.danger,
                borderRadius: theme.radii.pill,
              },
            ]}
          >
            <Text style={[styles.checkInText, { color: theme.colors.danger }]}>
              Permission Revoked
            </Text>
          </Pressable>
          </View>
          </>
        ) : null}
      </ScrollView>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    borderTopWidth: 1,
    paddingBottom: 0,
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.18,
    shadowRadius: 12,
    elevation: 10,
    overflow: 'hidden',
  },
  handleArea: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 10,
  },
  handle: {
    alignSelf: 'center',
    width: 38,
    height: 4,
    borderRadius: 2,
    marginBottom: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  avatarRow: { flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 },
  nameCol: { flex: 1, gap: 3 },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  partnerName: { fontSize: 17, lineHeight: 22 },
  iconStrip: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  movementLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  metaSub: { fontSize: 13, lineHeight: 18, flex: 1 },
  batteryChip: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  batteryText: { fontSize: 13 },
  scrollBody: { flex: 1 },
  scrollContent: { paddingHorizontal: 16, paddingBottom: 24, gap: 12 },
  etaCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderWidth: 1,
  },
  etaText: { fontSize: 13, flex: 1 },
  contextCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderWidth: 1,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  gridItem: {
    width: '48.5%',
    padding: 10,
    gap: 4,
  },
  gridLabel: { fontSize: 11 },
  gridValue: { fontSize: 13 },
  sectionTitle: { fontSize: 11, letterSpacing: 0.6, marginTop: 4 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  checkInChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderWidth: 1,
  },
  checkInText: { fontSize: 12 },
});

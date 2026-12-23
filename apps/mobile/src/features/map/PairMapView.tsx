import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import {
  Camera,
  type CameraRef,
  GeoJSONSource,
  Layer,
  Map,
  Marker,
} from '@maplibre/maplibre-react-native';
import {
  Activity,
  Battery,
  Bell,
  Bike,
  Box,
  Car,
  Check,
  Compass,
  Footprints,
  Heart,
  Minus,
  Plus,
  RefreshCw,
  Settings,
  ShieldAlert,
  Signal,
  Sparkles,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useTheme } from '../../theme/ThemeProvider';
import { useAppStore } from '../../stores/useAppStore';
import { createGeoJsonCircle, formatDistance, formatRelativeTime } from '../../utils/format';
import {
  formatPresentationLabel,
  hasUsableLocation,
  haversineDistanceMeters,
  MOVEMENT_FRESH_MS,
} from '../location-intelligence/quality';
import { useThemedMapStyle } from './themedMapStyle';
import { openInAppStreetView } from '../tracking/providers/nativeBridge';
import { StatusPill } from '../../components/StatusPill';
import { SnappyPressable } from '../../components/SnappyPressable';
import { StatusIllustration } from '../../components/StatusIllustration';
import {
  BatteryIllustration,
  OfflineAntennaIcon,
  PermissionRevokedIcon,
  RealSignalIcon,
  RealWifiIcon,
} from '../../components/ColoredIcons';
import { UserAvatar } from '../../components/UserAvatar';
import { PlaceIllustration } from '../../components/PlaceIllustration';
import { fontForLang, getTranslations } from '../../i18n/translations';
import {
  openDeviceAppSettings,
  openDeviceBatterySettings,
} from '../tracking/providers/nativeBridge';

function MiniMovementIcon({
  status,
  color,
}: {
  status: string;
  color: string;
}) {
  switch (status) {
    case 'walking':
      return <Footprints size={11} color={color} />;
    case 'running':
      return <Activity size={11} color={color} />;
    case 'cycling':
      return <Bike size={11} color={color} />;
    case 'driving':
      return <Car size={11} color={color} />;
    default:
      return <Heart size={10} color={color} fill={color} />;
  }
}

export function PairMapView() {
  const { theme } = useTheme();
  const router = useRouter();
  const cameraRef = useRef<CameraRef>(null);
  const didInitialFit = useRef(false);

  const selfLocation = useAppStore((s) => s.selfLocation);
  const isPaired = useAppStore((s) => s.isPaired);
  const selfProfile = useAppStore((s) => s.selfProfile);
  const partner = useAppStore((s) => s.partner);
  const savedPlaces = useAppStore((s) => s.savedPlaces);
  const placeSuggestions = useAppStore((s) => s.placeSuggestions);
  const acceptPlaceSuggestion = useAppStore((s) => s.acceptPlaceSuggestion);
  const dismissPlaceSuggestion = useAppStore((s) => s.dismissPlaceSuggestion);
  const trackingEnv = useAppStore((s) => s.trackingEnv);
  const alerts = useAppStore((s) => s.alerts);
  const unreadAlertsCount = alerts.filter((a) => !a.isRead).length;
  const partnerStatusPopup = useAppStore((s) => s.partnerStatusPopup);
  const dismissPartnerStatusPopup = useAppStore((s) => s.dismissPartnerStatusPopup);
  const language = useAppStore((s) => s.language);
  const [is3DMode, setIs3DMode] = useState(false);
  const isOnlineMode = (trackingEnv?.networkType ?? 'wifi') !== 'offline';
  const t = getTranslations(language);

  const [zoomLevel, setZoomLevel] = useState(12.6);
  const [isDefaultOverview, setIsDefaultOverview] = useState(true);
  const [focusTarget, setFocusTarget] = useState<'partner' | 'self'>('partner');
  const [mapLoading, setMapLoading] = useState(true);
  const [mapError, setMapError] = useState<string | null>(null);
  const [permBannerDismissed, setPermBannerDismissed] = useState(false);

  const styleUrl = useThemedMapStyle(theme.mode, is3DMode, theme.preset);

  const hasSelfLocation = hasUsableLocation(selfLocation);
  const hasPartnerLocation = isPaired && hasUsableLocation(partner.location);

  const fitBothUsers = useCallback(() => {
    if (hasSelfLocation && hasPartnerLocation) {
      const lats = [
        selfLocation.coordinates.latitude,
        partner.location.coordinates.latitude,
      ];
      const lons = [
        selfLocation.coordinates.longitude,
        partner.location.coordinates.longitude,
      ];
      cameraRef.current?.fitBounds(
        [
          Math.min(...lons) - 0.015,
          Math.min(...lats) - 0.015,
          Math.max(...lons) + 0.015,
          Math.max(...lats) + 0.015,
        ],
        {
          padding: { top: 90, right: 48, bottom: 230, left: 48 },
          duration: 380,
        },
      );
      setZoomLevel(12.6);
      setIsDefaultOverview(true);
      return;
    }
    const target = hasPartnerLocation
      ? partner.location.coordinates
      : hasSelfLocation
        ? selfLocation.coordinates
        : null;
    if (!target) return;
    cameraRef.current?.easeTo({
      center: [target.longitude, target.latitude],
      zoom: 14.5,
      duration: 380,
    });
    setZoomLevel(14.5);
    setIsDefaultOverview(true);
  }, [
    hasSelfLocation,
    hasPartnerLocation,
    selfLocation.coordinates,
    partner.location.coordinates,
  ]);

  const didFitSelf = useRef(false);
  const didFitPartner = useRef(false);
  useEffect(() => {
    if (mapLoading) return;
    const newlySelf = hasSelfLocation && !didFitSelf.current;
    const newlyPartner = hasPartnerLocation && !didFitPartner.current;
    if (newlySelf || newlyPartner) {
      if (hasSelfLocation) didFitSelf.current = true;
      if (hasPartnerLocation) didFitPartner.current = true;
      fitBothUsers();
    }
  }, [mapLoading, hasSelfLocation, hasPartnerLocation, fitBothUsers]);

  // Android Hardware Back Button: zoom out to default overview first, then allow exit
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (!isDefaultOverview || zoomLevel > 13.4) {
          fitBothUsers();
          return true;
        }
        return false;
      });
      return () => sub.remove();
    }, [isDefaultOverview, zoomLevel, fitBothUsers]),
  );

  const selfAccuracyCircle = useMemo(
    () =>
      hasSelfLocation
        ? createGeoJsonCircle(
            selfLocation.coordinates,
            Math.max(selfLocation.accuracyMeters, 15),
          )
        : null,
    [hasSelfLocation, selfLocation.coordinates, selfLocation.accuracyMeters],
  );

  const partnerAccuracyCircle = useMemo(
    () =>
      hasPartnerLocation
        ? createGeoJsonCircle(
            partner.location.coordinates,
            Math.max(partner.location.accuracyMeters, 20),
          )
        : null,
    [hasPartnerLocation, partner.location.coordinates, partner.location.accuracyMeters],
  );

  const geofenceCollection = useMemo(
    () => ({
      type: 'FeatureCollection' as const,
      features: savedPlaces.map((place) =>
        createGeoJsonCircle(place.coordinates, place.radiusMeters),
      ),
    }),
    [savedPlaces],
  );

  const distanceLabel = useMemo(() => {
    if (!isPaired) {
      return language === 'fa' ? 'در انتظار اتصال همسفر' : 'Not paired yet';
    }
    if (!hasPartnerLocation) {
      return language === 'fa'
        ? 'در انتظار موقعیت همسفر'
        : 'Waiting for partner location';
    }
    if (!hasSelfLocation) {
      return language === 'fa'
        ? 'در انتظار موقعیت شما'
        : 'Waiting for your location';
    }
    const meters = haversineDistanceMeters(
      selfLocation.coordinates,
      partner.location.coordinates,
    );
    if (meters < 150) return t.map.togetherNearby;
    return `${formatDistance(meters, language)} ${t.map.apart}`;
  }, [
    isPaired,
    language,
    hasSelfLocation,
    hasPartnerLocation,
    selfLocation.coordinates,
    partner.location.coordinates,
    t,
  ]);

  const toggleAvatarFocus = () => {
    const next = focusTarget === 'partner' ? 'self' : 'partner';
    focusOnPerson(next);
  };

  const focusOnPerson = (target: 'self' | 'partner') => {
    if (target === 'partner' && !hasPartnerLocation) return;
    if (target === 'self' && !hasSelfLocation) return;
    setFocusTarget(target);
    const coords =
      target === 'self'
        ? selfLocation.coordinates
        : partner.location.coordinates;
    cameraRef.current?.easeTo({
      center: [coords.longitude, coords.latitude],
      zoom: 15.2,
      duration: 360,
    });
    setZoomLevel(15.2);
    setIsDefaultOverview(false);
  };

  const adjustZoom = (delta: number) => {
    const next = Math.min(18, Math.max(4, zoomLevel + delta));
    setZoomLevel(next);
    setIsDefaultOverview(next <= 13.2);
    cameraRef.current?.zoomTo(next, { duration: 180 });
  };

  const activeSuggestion = placeSuggestions[0] ?? null;
  const previewSuggestionOnMap = () => {
    if (!activeSuggestion) return;
    cameraRef.current?.easeTo({
      center: [
        activeSuggestion.coordinates.longitude,
        activeSuggestion.coordinates.latitude,
      ],
      zoom: 15.2,
      duration: 360,
    });
    setZoomLevel(15.2);
    setIsDefaultOverview(false);
  };

  const needsPermissionBanner =
    !permBannerDismissed &&
    trackingEnv !== null &&
    (!trackingEnv.fineLocationGranted ||
      !trackingEnv.isIgnoringBatteryOptimizations);

  const presentation = partner.location.presentationState;
  const isPartnerStaleOrApprox = presentation !== 'fresh';
  const isPermRestricted =
    partner.trackingStatus === 'permission_revoked' ||
    partner.trackingStatus === 'location_services_disabled';

  const signalLevel = partner.signalStrengthLevel ?? 0;
  const partnerLocMs = partner.location.timestamp ? Date.parse(partner.location.timestamp) : NaN;
  const partnerMovementForIcon =
    hasPartnerLocation &&
    partner.isOnline &&
    Number.isFinite(partnerLocMs) &&
    Date.now() - partnerLocMs <= MOVEMENT_FRESH_MS
      ? partner.movementStatus
      : 'unknown';
  const PartnerNetIcon = isPermRestricted
    ? PermissionRevokedIcon
    : !partner.isOnline || partner.networkType === 'offline'
      ? OfflineAntennaIcon
      : partner.networkType === 'wifi'
        ? RealWifiIcon
        : RealSignalIcon;

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      {styleUrl ? (
      <Map
        style={styles.map}
        mapStyle={styleUrl}
        logo={false}
        attribution={false}
        onRegionDidChange={(e) => {
          const z = (e.nativeEvent as { zoom?: number })?.zoom;
          if (
            typeof z === 'number' &&
            ((z >= 12.2) !== (zoomLevel >= 12.2) || Math.abs(z - zoomLevel) >= 1.2)
          ) {
            setZoomLevel(z);
          }
        }}
        onDidFinishLoadingMap={() => {
          setMapLoading(false);
          setMapError(null);
          if (!didInitialFit.current && (hasSelfLocation || hasPartnerLocation)) {
            didInitialFit.current = true;
            fitBothUsers();
          }
        }}
        onDidFailLoadingMap={() => {
          setMapLoading(false);
          setMapError(
            'Unable to load online map tiles. Downloaded offline regions remain usable.',
          );
        }}
      >
        <Camera
          ref={cameraRef}
          initialViewState={
            hasSelfLocation && hasPartnerLocation
              ? {
                  center: [
                    (selfLocation.coordinates.longitude +
                      partner.location.coordinates.longitude) /
                      2,
                    (selfLocation.coordinates.latitude +
                      partner.location.coordinates.latitude) /
                      2,
                  ],
                  zoom: 12.6,
                }
              : hasPartnerLocation
                ? {
                    center: [
                      partner.location.coordinates.longitude,
                      partner.location.coordinates.latitude,
                    ],
                    zoom: 13.5,
                  }
                : hasSelfLocation
                  ? {
                      center: [
                        selfLocation.coordinates.longitude,
                        selfLocation.coordinates.latitude,
                      ],
                      zoom: 13.5,
                    }
                  : { center: [0, 20], zoom: 1.5 }
          }
        />

        <GeoJSONSource id="saved-geofences" data={geofenceCollection}>
          <Layer
            id="geofence-fill"
            type="fill"
            paint={{
              'fill-color': '#2DD4BF',
              'fill-opacity': 0.12,
            }}
          />
          <Layer
            id="geofence-stroke"
            type="line"
            paint={{
              'line-color': '#2DD4BF',
              'line-width': 1.8,
              'line-dasharray': [3, 2],
              'line-opacity': 0.85,
            }}
          />
        </GeoJSONSource>

        {selfAccuracyCircle ? (
          <GeoJSONSource id="self-accuracy" data={selfAccuracyCircle}>
            <Layer
              id="self-accuracy-fill"
              type="fill"
              paint={{
                'fill-color': theme.colors.secondaryAccent,
                'fill-opacity': 0.16,
              }}
            />
          </GeoJSONSource>
        ) : null}

        {partnerAccuracyCircle ? (
          <GeoJSONSource id="partner-accuracy" data={partnerAccuracyCircle}>
            <Layer
              id="partner-accuracy-fill"
              type="fill"
              paint={{
                'fill-color': isPartnerStaleOrApprox
                  ? theme.colors.warning
                  : theme.colors.primaryAccent,
                'fill-opacity': isPartnerStaleOrApprox ? 0.2 : 0.15,
              }}
            />
            <Layer
              id="partner-accuracy-line"
              type="line"
              paint={{
                'line-color': isPartnerStaleOrApprox
                  ? theme.colors.warning
                  : theme.colors.primaryAccent,
                'line-width': 1.2,
                'line-opacity': 0.5,
              }}
            />
          </GeoJSONSource>
        ) : null}

        {/* Saved Place Pins anchored at exact place center (never geographically offset) */}
        {zoomLevel >= 11.5 ? savedPlaces.map((place) => (
          <Marker
            key={place.id}
            id={`place-${place.id}`}
            anchor="bottom"
            style={{ zIndex: 1 }}
            lngLat={[
              place.coordinates.longitude,
              place.coordinates.latitude,
            ]}
          >
            <View style={styles.bubbleWrap}>
              <View
                style={[
                  styles.bubbleBox,
                  {
                    backgroundColor: theme.colors.surface,
                    borderColor: '#2DD4BF',
                  },
                ]}
              >
                <PlaceIllustration category={place.category} size={20} />
              </View>
              <View
                style={[
                  styles.bubblePointer,
                  { borderTopColor: '#2DD4BF' },
                ]}
              />
            </View>
          </Marker>
        )) : null}

        {/* Suggested Partner Place Marker */}
        {activeSuggestion ? (
          <Marker
            id="suggested-place-pin"
            lngLat={[
              activeSuggestion.coordinates.longitude,
              activeSuggestion.coordinates.latitude,
            ]}
          >
            <View style={styles.bubbleWrap}>
              <View
                style={[
                  styles.bubbleBox,
                  {
                    backgroundColor: theme.colors.champagneSubtle,
                    borderColor: theme.colors.champagne,
                  },
                ]}
              >
                <Sparkles size={15} color={theme.colors.champagne} />
              </View>
              <View
                style={[
                  styles.bubblePointer,
                  { borderTopColor: theme.colors.champagne },
                ]}
              />
            </View>
          </Marker>
        ) : null}

        {/* Current User Avatar + Bottom Status Pill (tap to zoom) */}
        {hasSelfLocation ? <Marker
          id="self-marker"
          anchor="center"
          style={{ zIndex: 10 }}
          lngLat={[
            selfLocation.coordinates.longitude,
            selfLocation.coordinates.latitude,
          ]}
          onPress={() => focusOnPerson('self')}
        >
          <View style={styles.personMarkerWrap}>
            <UserAvatar
              avatarId={selfProfile.avatarId}
              initials={selfProfile.initials}
              size={38}
            />
            <View
              style={[
                styles.personStatusPill,
                {
                  backgroundColor: theme.colors.surface,
                  borderColor: theme.colors.secondaryAccent,
                },
              ]}
            >
              <StatusIllustration status="stationary" size={14} />
            </View>
          </View>
        </Marker> : null}

        {/* Partner Avatar + Movement Particles + Bottom Status Pill (tap to zoom) */}
        {hasPartnerLocation ? (
          <Marker
            id="partner-marker"
            anchor="center"
            style={{ zIndex: 11 }}
            lngLat={[
              partner.location.coordinates.longitude,
              partner.location.coordinates.latitude,
            ]}
            onPress={() => focusOnPerson('partner')}
          >
            <View style={styles.personMarkerWrap}>
              <View style={{ opacity: presentation === 'stale' ? 0.72 : 1 }}>
                <UserAvatar
                  avatarId={partner.avatarId}
                  initials={partner.initials}
                  size={40}
                />
              </View>

              <View
                style={[
                  styles.personStatusPill,
                  {
                    backgroundColor: theme.colors.surface,
                    borderColor: isPartnerStaleOrApprox
                      ? theme.colors.warning
                      : theme.colors.primaryAccent,
                  },
                ]}
              >
                <StatusIllustration status={partnerMovementForIcon} size={14} />
                <PartnerNetIcon
                  level={signalLevel}
                  size={12}
                  color={
                    isPermRestricted || !partner.isOnline
                      ? theme.colors.warning
                      : theme.colors.secondaryAccent
                  }
                />
                <BatteryIllustration
                  percent={partner.batteryPercent}
                  isCharging={partner.isCharging}
                  size={14}
                />
              </View>
            </View>
          </Marker>
        ) : null}
      </Map>
      ) : null}

      {/* Top Status Banner + Separate Alerts & Settings Floating Boxes */}
      <View style={[styles.topOverlay, { zIndex: 20 }]} pointerEvents="box-none">
        <View style={styles.topBarRow} pointerEvents="box-none">
          <View
            style={[
              styles.statusHeader,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
                borderRadius: 20,
                flexDirection: 'column',
                alignItems: 'stretch',
                gap: 4,
              },
            ]}
          >
            <View
              style={{
                flexDirection: language === 'fa' ? 'row-reverse' : 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <View style={[styles.brandRow, { flex: 1, minWidth: 0, flexShrink: 1 }]}>
                <Heart
                  size={14}
                  color={theme.colors.partnerWarmth}
                  fill={theme.colors.partnerWarmth}
                />
                <Text
                  style={[
                    styles.brandTitle,
                    {
                      color: theme.colors.primaryText,
                      fontFamily: fontForLang(language, 'bold'),
                      flexShrink: 1,
                    },
                  ]}
                  numberOfLines={1}
                  ellipsizeMode="tail"
                >
                  {isPaired ? `${t.map.youAnd} ${partner.name}` : selfProfile.name}
                </Text>
              </View>
              <View style={{ flexShrink: 0 }}>
                <StatusPill
                  label={formatPresentationLabel(presentation)}
                  tone={
                    presentation === 'fresh'
                      ? 'accent'
                      : presentation === 'unavailable'
                        ? 'danger'
                        : 'warning'
                  }
                  dot
                  pulse={presentation === 'fresh'}
                />
              </View>
            </View>
            <Text
              style={[
                styles.brandSub,
                {
                  color: theme.colors.secondaryText,
                  fontFamily: fontForLang(language, 'regular'),
                  writingDirection: language === 'fa' ? 'rtl' : 'ltr',
                  textAlign: language === 'fa' ? 'right' : 'left',
                },
              ]}
              numberOfLines={2}
            >
              {distanceLabel}
            </Text>
          </View>

          <View
            style={[
              styles.headerActionCapsule,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
              },
            ]}
          >
            <SnappyPressable
              onPress={() => router.push('/alerts')}
              style={[
                styles.capsuleIconWell,
                { backgroundColor: theme.colors.champagneSubtle },
              ]}
              accessibilityLabel="Alerts"
            >
              <Bell size={17} color={theme.colors.champagne} />
              {unreadAlertsCount > 0 ? (
                <View
                  style={[
                    styles.unreadDot,
                    {
                      backgroundColor: theme.colors.partnerWarmth,
                      borderColor: theme.colors.surface,
                    },
                  ]}
                />
              ) : null}
            </SnappyPressable>
            <View
              style={[
                styles.capsuleDivider,
                { backgroundColor: theme.colors.border },
              ]}
            />
            <SnappyPressable
              onPress={() => router.push('/settings')}
              style={[
                styles.capsuleIconWell,
                { backgroundColor: theme.colors.elevatedSurface },
              ]}
              accessibilityLabel="Settings"
            >
              <Settings size={17} color={theme.colors.primaryText} />
            </SnappyPressable>
          </View>
        </View>

        {/* Partner Tracking Status Change Popup */}
        {partnerStatusPopup ? (
          <View
            style={[
              styles.permBanner,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.partnerWarmth,
                borderRadius: theme.radii.card,
              },
            ]}
          >
            <Bell size={16} color={theme.colors.partnerWarmth} />
            <Text
              style={{
                color: theme.colors.primaryText,
                fontSize: 12,
                fontWeight: '600',
                flex: 1,
                textAlign: language === 'fa' ? 'right' : 'left',
                fontFamily: fontForLang(language, 'semibold'),
              }}
            >
              {partnerStatusPopup}
            </Text>
            <SnappyPressable onPress={dismissPartnerStatusPopup} hitSlop={8}>
              <X size={15} color={theme.colors.secondaryText} />
            </SnappyPressable>
          </View>
        ) : null}

        {/* Required Permission / Battery-Kill Warning Banner (full width) */}
        {needsPermissionBanner ? (
          <View
            style={[
              styles.permBanner,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.warning,
                borderRadius: theme.radii.card,
              },
            ]}
          >
            <PermissionRevokedIcon size={18} color={theme.colors.warning} />
            <Text
              style={{
                color: theme.colors.primaryText,
                fontSize: 12,
                flex: 1,
                textAlign: language === 'fa' ? 'right' : 'left',
                fontFamily: fontForLang(language, 'regular'),
              }}
            >
              {!trackingEnv?.fineLocationGranted
                ? t.map.permLocation
                : t.map.permBattery}
            </Text>
            <SnappyPressable
              onPress={() =>
                !trackingEnv?.fineLocationGranted
                  ? openDeviceAppSettings()
                  : openDeviceBatterySettings()
              }
              style={[
                styles.permFixBtn,
                {
                  backgroundColor: theme.colors.warningSubtle,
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
                Fix
              </Text>
            </SnappyPressable>
            <Pressable
              onPress={() => setPermBannerDismissed(true)}
              hitSlop={8}
            >
              <X size={14} color={theme.colors.secondaryText} />
            </Pressable>
          </View>
        ) : null}

        {/* Partner Place Suggestion Map Popup (full width) */}
        {activeSuggestion ? (
          <View
            style={[
              styles.suggestionPopup,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.champagne,
                borderRadius: theme.radii.card,
              },
            ]}
          >
            <Pressable
              onPress={previewSuggestionOnMap}
              style={styles.suggestionTop}
            >
              <Sparkles size={15} color={theme.colors.champagne} />
              <View style={{ flex: 1 }}>
                <Text
                  style={{
                    color: theme.colors.primaryText,
                    fontSize: 13,
                    fontWeight: '700',
                  }}
                >
                  {t.map.partnerSuggestionTitle} • {activeSuggestion.areaLabel}
                </Text>
                <Text
                  style={{
                    color: theme.colors.secondaryText,
                    fontSize: 12,
                  }}
                >
                  {partner.name} visited {activeSuggestion.visitCount} times in{' '}
                  {activeSuggestion.windowDays} days (tap to preview)
                </Text>
              </View>
            </Pressable>
            <View style={styles.suggestionBtns}>
              <SnappyPressable
                onPress={() =>
                  acceptPlaceSuggestion(activeSuggestion.id, 'Gym')
                }
                style={[
                  styles.sugActionBtn,
                  {
                    backgroundColor: theme.colors.accentSubtle,
                    borderRadius: theme.radii.pill,
                  },
                ]}
              >
                <Check size={13} color={theme.colors.primaryAccent} />
                <Text
                  style={{
                    color: theme.colors.primaryAccent,
                    fontSize: 12,
                    fontWeight: '700',
                  }}
                >
                  {t.map.savePlace}
                </Text>
              </SnappyPressable>
              <SnappyPressable
                onPress={() => dismissPlaceSuggestion(activeSuggestion.id)}
                style={[
                  styles.sugActionBtn,
                  {
                    backgroundColor: theme.colors.elevatedSurface,
                    borderRadius: theme.radii.pill,
                  },
                ]}
              >
                <X size={13} color={theme.colors.secondaryText} />
                <Text
                  style={{
                    color: theme.colors.secondaryText,
                    fontSize: 12,
                    fontWeight: '600',
                  }}
                >
                  {t.map.dismiss}
                </Text>
              </SnappyPressable>
            </View>
          </View>
        ) : null}
      </View>

      {/* Two-Avatar Switcher Pill (Bottom-left with real plushie avatars) */}
      <View
        style={[styles.leftAvatarColumn, { bottom: 98 }]}
        pointerEvents="box-none"
      >
        <SnappyPressable
          onPress={isPaired ? toggleAvatarFocus : () => focusOnPerson('self')}
          accessibilityLabel="Switch camera between self and partner"
          style={[
            styles.avatarSwitcher,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
              borderRadius: theme.radii.pill,
            },
          ]}
        >
          <View
            style={[
              styles.miniAvatarRing,
              {
                borderColor:
                  focusTarget === 'self'
                    ? theme.colors.secondaryAccent
                    : 'transparent',
              },
            ]}
          >
            <UserAvatar
              avatarId={selfProfile.avatarId}
              initials={selfProfile.initials}
              size={30}
            />
          </View>
          {isPaired ? (
            <View
              style={[
                styles.miniAvatarRing,
                {
                  borderColor:
                    focusTarget === 'partner'
                      ? theme.colors.primaryAccent
                      : 'transparent',
                },
              ]}
            >
              <UserAvatar
                avatarId={partner.avatarId}
                initials={partner.initials}
                size={30}
              />
            </View>
          ) : null}
        </SnappyPressable>
      </View>

      {/* Map Zoom & Layer Controls (Bottom-right) */}
      <View
        style={[styles.controlsColumn, { bottom: 98 }]}
        pointerEvents="box-none"
      >

        <View
          style={[
            styles.controlGroup,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
              borderRadius: theme.radii.card,
            },
          ]}
        >
          <SnappyPressable
            style={styles.controlBtn}
            onPress={() => adjustZoom(1)}
            accessibilityLabel="Zoom in"
          >
            <Plus size={18} color={theme.colors.primaryText} />
          </SnappyPressable>
          <View
            style={[styles.divider, { backgroundColor: theme.colors.border }]}
          />
          <SnappyPressable
            style={styles.controlBtn}
            onPress={() => adjustZoom(-1)}
            accessibilityLabel="Zoom out"
          >
            <Minus size={18} color={theme.colors.primaryText} />
          </SnappyPressable>
          <View
            style={[styles.divider, { backgroundColor: theme.colors.border }]}
          />
          <SnappyPressable
            style={styles.controlBtn}
            onPress={fitBothUsers}
            accessibilityLabel="Fit both users"
          >
            <Users size={18} color={theme.colors.primaryText} />
          </SnappyPressable>
          {/* 3D Buildings & Pitch Toggle (works both online & offline) */}
          <View
            style={[styles.divider, { backgroundColor: theme.colors.border }]}
          />
          <SnappyPressable
            style={styles.controlBtn}
            onPress={() => {
              const next = !is3DMode;
              setIs3DMode(next);
              const targetCoords =
                focusTarget === 'partner' && hasPartnerLocation
                  ? partner.location.coordinates
                  : hasSelfLocation
                    ? selfLocation.coordinates
                    : hasPartnerLocation
                      ? partner.location.coordinates
                      : null;
              if (!targetCoords) return;
              cameraRef.current?.easeTo({
                center: [targetCoords.longitude, targetCoords.latitude],
                pitch: next ? 54 : 0,
                bearing: next ? 18 : 0,
                duration: 450,
              });
            }}
            accessibilityLabel="Toggle 3D buildings"
          >
            <Box
              size={18}
              color={
                is3DMode
                  ? theme.colors.primaryAccent
                  : theme.colors.secondaryText
              }
            />
          </SnappyPressable>
          {isOnlineMode ? (
            <>
              <View
                style={[styles.divider, { backgroundColor: theme.colors.border }]}
              />
              <SnappyPressable
                style={styles.controlBtn}
                onPress={() => {
                  const target = hasPartnerLocation
                    ? partner.location.coordinates
                    : hasSelfLocation
                      ? selfLocation.coordinates
                      : null;
                  if (!target) return;
                  openInAppStreetView(target.latitude, target.longitude).catch(() => {});
                }}
                accessibilityLabel="Open in-app Street View"
              >
                <Compass size={18} color={theme.colors.secondaryAccent} />
              </SnappyPressable>
            </>
          ) : null}
        </View>
      </View>

      {/* Tasteful atmospheric veil while waiting for first valid coordinate — prevents ugly whole-world/Asia flash */}
      {!(hasSelfLocation || hasPartnerLocation) ? (
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            {
              backgroundColor: theme.colors.background,
              alignItems: 'center',
              justifyContent: 'center',
              paddingHorizontal: 32,
              zIndex: 4,
            },
          ]}
        >
          <View
            style={{
              width: 96,
              height: 96,
              borderRadius: 26,
              overflow: 'hidden',
              borderWidth: 1,
              borderColor: theme.colors.border,
              marginBottom: 18,
              elevation: 12,
              shadowColor: theme.colors.primaryAccent,
              shadowOpacity: 0.28,
              shadowRadius: 24,
              shadowOffset: { width: 0, height: 10 },
            }}
          >
            <Image
              source={require('../../../assets/icon.png')}
              style={{ width: '100%', height: '100%' }}
              resizeMode="cover"
            />
          </View>
          <Text
            style={{
              color: theme.colors.primaryText,
              fontSize: 18,
              fontFamily: fontForLang(language, 'bold'),
              marginBottom: 6,
              textAlign: 'center',
            }}
          >
            {isPaired
              ? language === 'fa'
                ? 'در حال پیدا کردن موقعیت زنده…'
                : 'Finding your live location…'
              : language === 'fa'
                ? 'آماده برای نقشه دو نفره'
                : 'Ready for your shared map'}
          </Text>
          <Text
            style={{
              color: theme.colors.secondaryText,
              fontSize: 13,
              lineHeight: 20,
              fontFamily: fontForLang(language, 'regular'),
              textAlign: 'center',
              marginBottom: 16,
            }}
          >
            {isPaired
              ? language === 'fa'
                ? 'به محض دریافت اولین سیگنال دقیق، نقشه به صورت خودکار نمایش داده می‌شود.'
                : 'Your map will glide right into view as soon as the first accurate fix arrives.'
              : language === 'fa'
                ? 'برای مشاهده موقعیت زنده، از بخش تنظیمات به همسفر خود متصل شوید.'
                : 'Connect with your partner in Settings to start sharing your live map.'}
          </Text>
          <ActivityIndicator size="small" color={theme.colors.primaryAccent} />
        </View>
      ) : null}

      {mapLoading && (hasSelfLocation || hasPartnerLocation) ? (
        <View
          style={[
            styles.loadingChip,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
            },
          ]}
        >
          <ActivityIndicator size="small" color={theme.colors.primaryAccent} />
          <Text
            style={[
              styles.loadingText,
              {
                color: theme.colors.secondaryText,
                fontFamily: theme.typography.fontFamily.medium,
              },
            ]}
          >
            {language === 'fa' ? 'در حال بارگذاری نقشه…' : 'Loading map…'}
          </Text>
        </View>
      ) : null}

      {mapError ? (
        <View
          style={[
            styles.errorBanner,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.warning,
              borderRadius: theme.radii.card,
            },
          ]}
        >
          <WifiOff size={16} color={theme.colors.warning} />
          <Text
            style={[
              styles.errorText,
              {
                color: theme.colors.primaryText,
                fontFamily: theme.typography.fontFamily.medium,
              },
            ]}
          >
            {mapError}
          </Text>
          <Pressable onPress={() => setMapError(null)} hitSlop={8}>
            <RefreshCw size={15} color={theme.colors.secondaryText} />
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  map: { flex: 1 },
  topOverlay: {
    position: 'absolute',
    top: 50,
    left: 14,
    right: 14,
    gap: 8,
  },
  topBarRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 8,
  },
  statusHeader: {
    flex: 1,
    minHeight: 58,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderWidth: 1,
    gap: 8,
  },
  statusHeaderLeft: {
    flex: 1,
    gap: 2,
  },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  brandTitle: { fontSize: 16, lineHeight: 20 },
  brandSub: { fontSize: 12, lineHeight: 16 },
  headerActionCapsule: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 58,
    paddingHorizontal: 7,
    gap: 6,
    borderRadius: 20,
    borderWidth: 1,
  },
  capsuleIconWell: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  capsuleDivider: {
    width: 1,
    height: 22,
  },
  unreadDot: {
    position: 'absolute',
    top: 7,
    right: 7,
    width: 8,
    height: 8,
    borderRadius: 4,
    borderWidth: 1.5,
  },
  permBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderWidth: 1,
  },
  permFixBtn: { paddingHorizontal: 10, paddingVertical: 4 },
  suggestionPopup: {
    borderWidth: 1,
    padding: 12,
    gap: 10,
  },
  suggestionTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  suggestionBtns: { flexDirection: 'row', gap: 8 },
  sugActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  leftAvatarColumn: {
    position: 'absolute',
    left: 14,
  },
  controlsColumn: {
    position: 'absolute',
    right: 14,
    gap: 10,
    alignItems: 'flex-end',
  },
  avatarSwitcher: {
    flexDirection: 'column',
    padding: 4,
    gap: 6,
    borderWidth: 1,
  },
  miniAvatarRing: {
    borderRadius: 18,
    borderWidth: 2,
    padding: 1,
  },
  controlGroup: {
    borderWidth: 1,
    overflow: 'hidden',
  },
  controlBtn: {
    width: 42,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  divider: { height: 1, width: '100%' },
  bubbleWrap: { alignItems: 'center' },
  bubbleBox: {
    width: 32,
    height: 32,
    borderRadius: 10,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bubblePointer: {
    width: 0,
    height: 0,
    borderLeftWidth: 6,
    borderRightWidth: 6,
    borderTopWidth: 7,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    marginTop: -1,
  },
  personMarkerWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 52,
    minHeight: 52,
    gap: 2,
  },
  personStatusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 10,
    borderWidth: 1.5,
  },
  particleDot: {
    position: 'absolute',
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  loadingChip: {
    position: 'absolute',
    top: 130,
    left: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 14,
    borderWidth: 1,
  },
  loadingText: { fontSize: 12 },
  errorBanner: {
    position: 'absolute',
    top: 130,
    left: 14,
    right: 72,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
  },
  errorText: { flex: 1, fontSize: 12, lineHeight: 16 },
});

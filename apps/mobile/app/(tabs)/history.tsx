import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Dimensions,
  FlatList,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  Camera,
  type CameraRef,
  GeoJSONSource,
  Layer,
  Map,
  Marker,
} from '@maplibre/maplibre-react-native';
import {
  ArrowRight,
  Clock,
  Layers,
  List,
  MapPin,
  Pause,
  Play,
  Route,
} from 'lucide-react-native';
import { useThemedMapStyle } from '../../src/features/map/themedMapStyle';
import { TimelineEntry } from '../../src/types/domain';
import { useTheme } from '../../src/theme/ThemeProvider';
import { useAppStore } from '../../src/stores/useAppStore';
import { SnappyPressable } from '../../src/components/SnappyPressable';
import { formatDurationMinutes, formatLocalDateKey } from '../../src/utils/format';
import {
  buildElevatedArc,
  samplePointAt,
} from '../../src/features/journey-history/arcGeometry';
import {
  fontForLang,
  getTranslations,
  translateMovementStatus,
} from '../../src/i18n/translations';
import { PlaceIllustration } from '../../src/components/PlaceIllustration';

type HistoryKindFilter = 'all' | 'trip' | 'stay';
type HistoryViewMode = 'list' | 'swipe';

const SCREEN_W = Dimensions.get('window').width;
const CARD_GAP = 12;
const CARD_WIDTH = Math.min(360, SCREEN_W - 44);
const SNAP_INTERVAL = CARD_WIDTH + CARD_GAP;

function formatHm(val: string): string {
  if (!val || val.length <= 5) return val || '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return val;
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function dateKeyFromEntry(entry: TimelineEntry): string {
  const ms = Date.parse(entry.startTime);
  if (Number.isFinite(ms)) {
    return formatLocalDateKey(new Date(ms));
  }
  return formatLocalDateKey();
}

export default function HistoryScreen() {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const cameraRef = useRef<CameraRef>(null);

  const partner = useAppStore((s) => s.partner);
  const timelineEntries = useAppStore((s) => s.timelineEntries);
  const language = useAppStore((s) => s.language);
  const t = getTranslations(language);
  const isFa = language === 'fa';
  const mapStyleUrl = useThemedMapStyle(theme.mode, false, theme.preset);

  const [kindFilter, setKindFilter] = useState<HistoryKindFilter>('all');
  const [selectedDateKey, setSelectedDateKey] = useState<string>('all');
  const [viewMode, setViewMode] = useState<HistoryViewMode>('list');
  const [activeIndex, setActiveIndex] = useState(0);

  // Replay state
  const [playing, setPlaying] = useState(false);
  const [replayProgress, setReplayProgress] = useState(0);
  const [replaySpeed, setReplaySpeed] = useState<1 | 2 | 4>(1);

  const dateTabs = useMemo(() => {
    const keys = new Set<string>();
    for (const e of timelineEntries) {
      keys.add(dateKeyFromEntry(e));
    }
    const todayKey = formatLocalDateKey();
    const yDate = new Date();
    yDate.setDate(yDate.getDate() - 1);
    const yesterdayKey = formatLocalDateKey(yDate);
    const sorted = Array.from(keys).sort().reverse().slice(0, 6);
    return [
      { key: 'all', label: isFa ? 'همه روزها' : 'All days' },
      ...sorted.map((k) => {
        if (k === todayKey) return { key: k, label: t.history.today };
        if (k === yesterdayKey) return { key: k, label: t.history.yesterday };
        const d = new Date(`${k}T12:00:00`);
        return {
          key: k,
          label: Number.isNaN(d.getTime())
            ? k
            : d.toLocaleDateString(isFa ? 'fa-IR' : 'en-US', { month: 'short', day: 'numeric' }),
        };
      }),
    ];
  }, [timelineEntries, isFa, t.history.today, t.history.yesterday]);

  const visibleEntries = useMemo(() => {
    return timelineEntries.filter((e) => {
      if (selectedDateKey !== 'all' && dateKeyFromEntry(e) !== selectedDateKey) return false;
      if (kindFilter !== 'all' && e.type !== kindFilter) return false;
      return true;
    });
  }, [timelineEntries, selectedDateKey, kindFilter]);

  useEffect(() => {
    if (activeIndex >= visibleEntries.length) {
      setActiveIndex(0);
    }
    setPlaying(false);
    setReplayProgress(0);
  }, [visibleEntries.length, selectedDateKey, kindFilter]);

  const activeEntry = visibleEntries[activeIndex] ?? null;

  const arcData = useMemo(() => {
    if (!activeEntry || activeEntry.type !== 'trip') return null;
    const pts = activeEntry.routePoints ?? [];
    if (pts.length < 2) return null;
    return buildElevatedArc(pts[0].coordinates, pts[pts.length - 1].coordinates, 40);
  }, [activeEntry]);

  const groundTrailGeoJson = useMemo(() => {
    if (!activeEntry?.routePoints || activeEntry.routePoints.length < 2) return null;
    return {
      type: 'Feature' as const,
      properties: {},
      geometry: {
        type: 'LineString' as const,
        coordinates: activeEntry.routePoints.map((p) => [
          p.coordinates.longitude,
          p.coordinates.latitude,
        ]),
      },
    };
  }, [activeEntry]);

  const airArcGeoJson = useMemo(() => {
    if (!arcData) return null;
    return {
      type: 'Feature' as const,
      properties: {},
      geometry: { type: 'LineString' as const, coordinates: arcData.airArc },
    };
  }, [arcData]);

  const shadowArcGeoJson = useMemo(() => {
    if (!arcData) return null;
    return {
      type: 'Feature' as const,
      properties: {},
      geometry: { type: 'LineString' as const, coordinates: arcData.groundShadow },
    };
  }, [arcData]);

  useEffect(() => {
    if (!playing || !arcData) return;
    const stepMs = 40;
    const totalMs = Math.max(2500, 9000 / replaySpeed);
    const id = setInterval(() => {
      setReplayProgress((prev) => {
        const next = prev + stepMs / totalMs;
        if (next >= 1) {
          setPlaying(false);
          return 1;
        }
        return next;
      });
    }, stepMs);
    return () => clearInterval(id);
  }, [playing, arcData, replaySpeed]);

  useEffect(() => {
    if (!activeEntry || !cameraRef.current) return;
    if (arcData) {
      const lats = arcData.airArc.map((p) => p[1]).concat(arcData.groundShadow.map((p) => p[1]));
      const lons = arcData.airArc.map((p) => p[0]).concat(arcData.groundShadow.map((p) => p[0]));
      const padLat = Math.max(0.004, (Math.max(...lats) - Math.min(...lats)) * 0.25);
      const padLon = Math.max(0.004, (Math.max(...lons) - Math.min(...lons)) * 0.25);
      cameraRef.current.fitBounds(
        [
          Math.min(...lons) - padLon,
          Math.min(...lats) - padLat,
          Math.max(...lons) + padLon,
          Math.max(...lats) + padLat,
        ],
        { padding: { top: 38, right: 38, bottom: 64, left: 38 }, duration: 480 },
      );
    } else if (activeEntry.coordinates) {
      cameraRef.current.easeTo({
        center: [activeEntry.coordinates.longitude, activeEntry.coordinates.latitude],
        zoom: 15.2,
        duration: 460,
      });
    }
  }, [activeEntry, arcData]);

  const replayAirPos = arcData ? samplePointAt(arcData.airArc, replayProgress) : null;
  const replayGroundPos = arcData ? samplePointAt(arcData.groundShadow, replayProgress) : null;

  const summary = useMemo(() => {
    const trips = visibleEntries.filter((e) => e.type === 'trip');
    const km = trips.reduce((sum, item) => sum + (item.distanceKm ?? 0), 0);
    const min = trips.reduce((sum, item) => sum + (item.durationMinutes || 0), 0);
    const stays = visibleEntries.filter((e) => e.type === 'stay').length;
    return { km: km.toFixed(1), min, stays };
  }, [visibleEntries]);

  const selectEntry = (idx: number) => {
    setActiveIndex(idx);
    setPlaying(false);
    setReplayProgress(0);
  };

  const handleMomentumEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const x = e.nativeEvent.contentOffset.x;
    const idx = Math.max(0, Math.min(visibleEntries.length - 1, Math.round(x / SNAP_INTERVAL)));
    if (idx !== activeIndex) selectEntry(idx);
  };

  const togglePlay = () => {
    if (!arcData) return;
    if (replayProgress >= 0.99) setReplayProgress(0);
    setPlaying((p) => !p);
  };

  const cycleSpeed = () => {
    setReplaySpeed((s) => (s === 1 ? 2 : s === 2 ? 4 : 1));
  };

  const renderHistoryCard = (item: TimelineEntry, index: number, isSwipeCard = false) => {
    const active = index === activeIndex;
    const isTrip = item.type === 'trip';
    return (
      <SnappyPressable
        key={item.id}
        onPress={() => {
          selectEntry(index);
          if (isSwipeCard && isTrip) {
            router.push(`/journey/${item.id}`);
          }
        }}
        style={[
          isSwipeCard ? styles.swipeCard : styles.listCard,
          {
            width: isSwipeCard ? CARD_WIDTH : undefined,
            backgroundColor: theme.colors.surface,
            borderColor: active ? theme.colors.primaryAccent : theme.colors.border,
          },
        ]}
      >
        <View style={[styles.cardTop, isFa && { flexDirection: 'row-reverse' }]}>
          <View
            style={[
              styles.cardBadge,
              {
                backgroundColor: isTrip
                  ? theme.colors.accentSubtle
                  : theme.colors.secondaryAccentSubtle,
              },
            ]}
          >
            {isTrip ? (
              <Route size={15} color={theme.colors.primaryAccent} />
            ) : (
              <PlaceIllustration category="custom" size={18} />
            )}
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text
              numberOfLines={1}
              style={{
                color: theme.colors.primaryText,
                fontSize: 14.5,
                fontFamily: fontForLang(language, active ? 'bold' : 'semibold'),
                textAlign: isFa ? 'right' : 'left',
              }}
            >
              {item.title}
            </Text>
            <Text
              style={{
                color: theme.colors.secondaryText,
                fontSize: 12,
                textAlign: isFa ? 'right' : 'left',
              }}
            >
              {formatHm(item.startTime)} → {formatHm(item.endTime)} •{' '}
              {formatDurationMinutes(item.durationMinutes, language)}
            </Text>
          </View>
          {isTrip ? (
            <Pressable
              onPress={() => router.push(`/journey/${item.id}`)}
              hitSlop={8}
              style={[styles.detailIconBtn, { backgroundColor: theme.colors.elevatedSurface }]}
              accessibilityLabel={isFa ? 'مشاهده جزئیات مسیر' : 'Open route replay'}
            >
              <ArrowRight size={15} color={theme.colors.primaryAccent} />
            </Pressable>
          ) : null}
        </View>

        <View style={[styles.cardMetrics, isFa && { flexDirection: 'row-reverse' }]}>
          {isTrip ? (
            <>
              <View style={[styles.metricPill, { backgroundColor: theme.colors.elevatedSurface }]}>
                <MapPin size={11} color={theme.colors.secondaryAccent} />
                <Text style={{ color: theme.colors.primaryText, fontSize: 11, fontWeight: '600' }}>
                  {(item.distanceKm ?? 0).toFixed(1)} km
                </Text>
              </View>
              <View style={[styles.metricPill, { backgroundColor: theme.colors.elevatedSurface }]}>
                <Clock size={11} color={theme.colors.champagne} />
                <Text style={{ color: theme.colors.primaryText, fontSize: 11, fontWeight: '600' }}>
                  {formatDurationMinutes(item.durationMinutes, language)}
                </Text>
              </View>
              <View style={[styles.metricPill, { backgroundColor: theme.colors.elevatedSurface }]}>
                <Text style={{ color: theme.colors.primaryAccent, fontSize: 11, fontWeight: '700' }}>
                  {translateMovementStatus(item.transportMode ?? 'unknown', language)}
                </Text>
              </View>
            </>
          ) : (
            <View style={[styles.metricPill, { backgroundColor: theme.colors.elevatedSurface }]}>
              <Clock size={11} color={theme.colors.secondaryAccent} />
              <Text style={{ color: theme.colors.primaryText, fontSize: 11, fontWeight: '600' }}>
                {isFa
                  ? `توقف به مدت ${formatDurationMinutes(item.durationMinutes, language)}`
                  : `Stayed ${formatDurationMinutes(item.durationMinutes, language)}`}
              </Text>
            </View>
          )}
        </View>
      </SnappyPressable>
    );
  };

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: theme.colors.background, paddingTop: insets.top + 8 },
      ]}
    >
      {/* Header + Summary + View Toggle */}
      <View style={[styles.header, isFa && { flexDirection: 'row-reverse' }]}>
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
            {t.history.title}
          </Text>
          <Text
            style={{
              color: theme.colors.secondaryText,
              fontSize: 12,
              textAlign: isFa ? 'right' : 'left',
            }}
          >
            {summary.km} km • {formatDurationMinutes(summary.min, language)} • {summary.stays}{' '}
            {isFa ? 'توقف' : 'stays'}
          </Text>
        </View>

        <View
          style={[
            styles.modeToggle,
            { backgroundColor: theme.colors.surface, borderColor: theme.colors.border },
          ]}
        >
          <Pressable
            onPress={() => setViewMode('list')}
            accessibilityLabel={isFa ? 'نمای لیست' : 'List view'}
            style={[
              styles.modeBtn,
              viewMode === 'list' && { backgroundColor: theme.colors.accentSubtle },
            ]}
          >
            <List
              size={15}
              color={viewMode === 'list' ? theme.colors.primaryAccent : theme.colors.muted}
            />
          </Pressable>
          <Pressable
            onPress={() => setViewMode('swipe')}
            accessibilityLabel={isFa ? 'نمای کارتی' : 'Swipe cards view'}
            style={[
              styles.modeBtn,
              viewMode === 'swipe' && { backgroundColor: theme.colors.accentSubtle },
            ]}
          >
            <Layers
              size={15}
              color={viewMode === 'swipe' ? theme.colors.primaryAccent : theme.colors.muted}
            />
          </Pressable>
        </View>
      </View>

      {/* Filters Row (horizontally scrollable so nothing wraps awkwardly) */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0 }}
        contentContainerStyle={[styles.filterRow, isFa && { flexDirection: 'row-reverse' }]}
      >
        {(
          [
            { key: 'all', label: t.history.allFilter },
            { key: 'trip', label: t.history.tripsFilter },
            { key: 'stay', label: t.history.staysFilter },
          ] as const
        ).map((f) => {
          const active = kindFilter === f.key;
          return (
            <Pressable
              key={f.key}
              onPress={() => setKindFilter(f.key)}
              style={[
                styles.chip,
                {
                  backgroundColor: active ? theme.colors.primaryAccent : theme.colors.surface,
                  borderColor: active ? theme.colors.primaryAccent : theme.colors.border,
                },
              ]}
            >
              <Text
                style={{
                  color: active ? '#13111C' : theme.colors.secondaryText,
                  fontSize: 12,
                  fontWeight: '700',
                }}
              >
                {f.label}
              </Text>
            </Pressable>
          );
        })}
        {dateTabs.map((dt) => {
          const active = selectedDateKey === dt.key;
          return (
            <Pressable
              key={dt.key}
              onPress={() => setSelectedDateKey(dt.key)}
              style={[
                styles.chip,
                {
                  backgroundColor: active ? theme.colors.secondaryAccentSubtle : theme.colors.surface,
                  borderColor: active ? theme.colors.secondaryAccent : theme.colors.border,
                },
              ]}
            >
              <Text
                style={{
                  color: active ? theme.colors.secondaryAccent : theme.colors.muted,
                  fontSize: 11.5,
                  fontWeight: '600',
                }}
              >
                {dt.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {visibleEntries.length === 0 ? (
        <View style={styles.emptyWrap}>
          <View
            style={[
              styles.emptyCard,
              { backgroundColor: theme.colors.surface, borderColor: theme.colors.border },
            ]}
          >
            <Route size={28} color={theme.colors.primaryAccent} />
            <Text
              style={{
                color: theme.colors.primaryText,
                fontSize: 16,
                fontFamily: fontForLang(language, 'bold'),
              }}
            >
              {isFa ? 'هنوز مسیری ثبت نشده' : 'No journeys recorded yet'}
            </Text>
            <Text
              style={{
                color: theme.colors.secondaryText,
                fontSize: 13,
                textAlign: 'center',
                lineHeight: 20,
              }}
            >
              {isFa
                ? 'پس از ثبت حرکت همسفر، تمام مسیرها و توقف‌ها همراه با نقشه و بازپخش در اینجا نمایش داده می‌شوند.'
                : `Once ${partner.name || 'your partner'} moves between places, all journeys and stays will appear here with route arcs and replay.`}
            </Text>
          </View>
        </View>
      ) : (
        <>
          {/* Hero Map with Elevated Air Arc + Ground Shadow */}
          <View
            style={[
              styles.mapCard,
              viewMode === 'list' ? styles.mapCardCompact : styles.mapCardExpanded,
              {
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.surface,
              },
            ]}
          >
            <Map
              style={StyleSheet.absoluteFill}
              mapStyle={mapStyleUrl}
              logo={false}
              attribution={false}
            >
              <Camera
                ref={cameraRef}
                initialViewState={
                  activeEntry?.coordinates
                    ? {
                        center: [
                          activeEntry.coordinates.longitude,
                          activeEntry.coordinates.latitude,
                        ],
                        zoom: 14,
                      }
                    : arcData
                      ? {
                          center: [arcData.origin.longitude, arcData.origin.latitude],
                          zoom: 13,
                        }
                      : { center: [0, 20], zoom: 1.5 }
                }
              />

              {shadowArcGeoJson ? (
                <GeoJSONSource id="hist-shadow-arc" data={shadowArcGeoJson}>
                  <Layer
                    id="hist-shadow-blur"
                    type="line"
                    paint={{
                      'line-color': '#000000',
                      'line-opacity': 0.36,
                      'line-width': 10,
                      'line-blur': 4,
                    }}
                  />
                  <Layer
                    id="hist-shadow-core"
                    type="line"
                    paint={{
                      'line-color': '#000000',
                      'line-opacity': 0.25,
                      'line-width': 4,
                      'line-dasharray': [2, 2],
                    }}
                  />
                </GeoJSONSource>
              ) : null}

              {groundTrailGeoJson ? (
                <GeoJSONSource id="hist-ground-trail" data={groundTrailGeoJson}>
                  <Layer
                    id="hist-ground-trail-line"
                    type="line"
                    paint={{
                      'line-color': theme.colors.secondaryAccent,
                      'line-opacity': 0.45,
                      'line-width': 3,
                    }}
                  />
                </GeoJSONSource>
              ) : null}

              {airArcGeoJson ? (
                <GeoJSONSource id="hist-air-arc" data={airArcGeoJson}>
                  <Layer
                    id="hist-air-glow"
                    type="line"
                    paint={{
                      'line-color': theme.colors.primaryAccent,
                      'line-opacity': 0.32,
                      'line-width': 11,
                      'line-blur': 4,
                    }}
                  />
                  <Layer
                    id="hist-air-core"
                    type="line"
                    paint={{
                      'line-color': theme.colors.primaryAccent,
                      'line-opacity': 1,
                      'line-width': 3.5,
                    }}
                  />
                </GeoJSONSource>
              ) : null}

              {arcData ? (
                <>
                  <Marker
                    id="hist-origin"
                    lngLat={[arcData.origin.longitude, arcData.origin.latitude]}
                  >
                    <View
                      style={[
                        styles.originDot,
                        { backgroundColor: theme.colors.secondaryAccent },
                      ]}
                    />
                  </Marker>
                  <Marker
                    id="hist-dest"
                    lngLat={[arcData.destination.longitude, arcData.destination.latitude]}
                  >
                    <View
                      style={[
                        styles.destDot,
                        { backgroundColor: theme.colors.primaryAccent },
                      ]}
                    />
                  </Marker>
                </>
              ) : activeEntry?.coordinates ? (
                <Marker
                  id="hist-stay-pin"
                  lngLat={[
                    activeEntry.coordinates.longitude,
                    activeEntry.coordinates.latitude,
                  ]}
                >
                  <View
                    style={[
                      styles.destDot,
                      { backgroundColor: theme.colors.champagne },
                    ]}
                  />
                </Marker>
              ) : null}

              {replayGroundPos ? (
                <Marker
                  id="hist-replay-shadow"
                  lngLat={[replayGroundPos.longitude, replayGroundPos.latitude]}
                >
                  <View style={styles.replayShadowDot} />
                </Marker>
              ) : null}
              {replayAirPos ? (
                <Marker
                  id="hist-replay-air"
                  lngLat={[replayAirPos.longitude, replayAirPos.latitude]}
                >
                  <View
                    style={[
                      styles.replayAirOrb,
                      {
                        backgroundColor: theme.colors.champagne,
                        borderColor: '#FFFFFF',
                      },
                    ]}
                  />
                </Marker>
              ) : null}
            </Map>

            {/* Count indicator pill */}
            <View
              style={[
                styles.mapBadge,
                { backgroundColor: 'rgba(19, 17, 28, 0.82)', borderColor: 'rgba(255,255,255,0.14)' },
              ]}
            >
              <Text style={{ color: '#F6F2F4', fontSize: 11, fontWeight: '700' }}>
                {activeIndex + 1} / {visibleEntries.length}
              </Text>
            </View>

            {arcData ? (
              <View style={[styles.replayBar, { backgroundColor: 'rgba(19, 17, 28, 0.88)', borderColor: 'rgba(255,255,255,0.12)' }]}>
                <SnappyPressable
                  onPress={togglePlay}
                  style={[styles.playBtn, { backgroundColor: theme.colors.primaryAccent }]}
                >
                  {playing ? (
                    <Pause size={15} color="#13111C" />
                  ) : (
                    <Play size={15} color="#13111C" />
                  )}
                </SnappyPressable>
                <View style={styles.progressTrack}>
                  <View
                    style={[
                      styles.progressFill,
                      {
                        width: `${Math.round(replayProgress * 100)}%`,
                        backgroundColor: theme.colors.primaryAccent,
                      },
                    ]}
                  />
                </View>
                <Pressable onPress={cycleSpeed} style={styles.speedPill}>
                  <Text style={{ color: '#F6F2F4', fontSize: 11, fontWeight: '700' }}>
                    {replaySpeed}×
                  </Text>
                </Pressable>
              </View>
            ) : null}
          </View>

          {viewMode === 'list' ? (
            /* Default Full Scrollable Timeline — shows ALL history entries at once */
            <FlatList
              data={visibleEntries}
              keyExtractor={(item) => item.id}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.listContent}
              renderItem={({ item, index }) => renderHistoryCard(item, index, false)}
            />
          ) : (
            /* Optional Horizontal Swipe Card Pager */
            <>
              <FlatList
                data={visibleEntries}
                horizontal
                showsHorizontalScrollIndicator={false}
                keyExtractor={(item) => item.id}
                snapToInterval={SNAP_INTERVAL}
                decelerationRate="fast"
                contentContainerStyle={{ paddingHorizontal: 16, gap: CARD_GAP }}
                onMomentumScrollEnd={handleMomentumEnd}
                style={{ flexGrow: 0, marginTop: 12 }}
                renderItem={({ item, index }) => renderHistoryCard(item, index, true)}
              />
              <View style={styles.dotsRow}>
                {visibleEntries.slice(0, 14).map((e, idx) => (
                  <View
                    key={e.id}
                    style={{
                      width: idx === activeIndex ? 18 : 6,
                      height: 6,
                      borderRadius: 3,
                      backgroundColor:
                        idx === activeIndex ? theme.colors.primaryAccent : theme.colors.border,
                    }}
                  />
                ))}
              </View>
            </>
          )}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
  title: { fontSize: 23, lineHeight: 29 },
  modeToggle: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: 12,
    borderWidth: 1,
    gap: 2,
  },
  modeBtn: {
    width: 32,
    height: 30,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterRow: {
    flexDirection: 'row',
    gap: 7,
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  emptyWrap: { flex: 1, padding: 16, justifyContent: 'center' },
  emptyCard: {
    alignItems: 'center',
    paddingVertical: 34,
    paddingHorizontal: 24,
    borderRadius: 22,
    borderWidth: 1,
    gap: 10,
  },
  mapCard: {
    marginHorizontal: 16,
    borderRadius: 22,
    overflow: 'hidden',
    borderWidth: 1,
    position: 'relative',
  },
  mapCardCompact: {
    height: 235,
  },
  mapCardExpanded: {
    flex: 1,
  },
  mapBadge: {
    position: 'absolute',
    right: 10,
    top: 10,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  originDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2.5,
    borderColor: '#FFFFFF',
  },
  destDot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 2.5,
    borderColor: '#FFFFFF',
  },
  replayShadowDot: {
    width: 14,
    height: 8,
    borderRadius: 7,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
  },
  replayAirOrb: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 2.5,
    elevation: 6,
  },
  replayBar: {
    position: 'absolute',
    left: 10,
    right: 10,
    bottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  playBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressTrack: {
    flex: 1,
    height: 5,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.18)',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 3,
  },
  speedPill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  listContent: {
    padding: 16,
    gap: 10,
    paddingBottom: 118,
  },
  listCard: {
    borderRadius: 18,
    borderWidth: 1.4,
    padding: 13,
    gap: 9,
  },
  swipeCard: {
    borderRadius: 20,
    borderWidth: 1.5,
    padding: 14,
    gap: 10,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  cardBadge: {
    width: 38,
    height: 38,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailIconBtn: {
    width: 32,
    height: 32,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardMetrics: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  metricPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingTop: 10,
    paddingBottom: 14,
  },
});

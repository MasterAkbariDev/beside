import React, { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Camera, Map, Marker } from '@maplibre/maplibre-react-native';
import {
  Activity,
  Bike,
  Calendar,
  Car,
  ChevronRight,
  Clock,
  Footprints,
  MapPin,
  Play,
  Route,
  X,
} from 'lucide-react-native';
import { useThemedMapStyle } from '../../src/features/map/themedMapStyle';
import { TimelineEntry } from '../../src/types/domain';
import { useTheme } from '../../src/theme/ThemeProvider';
import { useAppStore } from '../../src/stores/useAppStore';
import { SurfaceCard } from '../../src/components/SurfaceCard';
import { formatDurationMinutes } from '../../src/utils/format';
import { StatusIllustration, MovementStatusKind } from '../../src/components/StatusIllustration';
import { PlaceIllustration } from '../../src/components/PlaceIllustration';
import { fontForLang, getTranslations } from '../../src/i18n/translations';

const DATES = ['Today', 'Yesterday', 'Dec 15', 'Dec 14'] as const;
type HistoryKindFilter = 'all' | 'trip' | 'stay';

export default function HistoryScreen() {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const partner = useAppStore((s) => s.partner);
  const timelineEntries = useAppStore((s) => s.timelineEntries);
  const language = useAppStore((s) => s.language);
  const t = getTranslations(language);

  const [selectedDate, setSelectedDate] = useState('Today');
  const [kindFilter, setKindFilter] = useState<HistoryKindFilter>('all');
  const [previewStay, setPreviewStay] = useState<TimelineEntry | null>(null);
  const mapStyleUrl = useThemedMapStyle(theme.mode);

  const formatEntryTime = (val: string) => {
    if (!val || val.length <= 5) return val;
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return val;
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };
  const isRtl = language === 'fa';

  const visibleEntries = useMemo(() => {
    const base =
      selectedDate === 'Today'
        ? timelineEntries
        : selectedDate === 'Yesterday'
          ? timelineEntries.slice(0, 2)
          : timelineEntries.filter((e) => e.type === 'stay');
    if (kindFilter === 'all') return base;
    return base.filter((e) => e.type === kindFilter);
  }, [timelineEntries, selectedDate, kindFilter]);

  const summary = useMemo(() => {
    const trips = visibleEntries.filter((e) => e.type === 'trip');
    const totalKm = trips.reduce((acc, tItem) => acc + (tItem.distanceKm ?? 0), 0);
    const totalTravelMin = trips.reduce(
      (acc, tItem) => acc + tItem.durationMinutes,
      0,
    );
    const placesCount = visibleEntries.filter((e) => e.type === 'stay').length;
    return {
      totalKm: totalKm.toFixed(1),
      totalTravelMin,
      placesCount,
    };
  }, [visibleEntries]);

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: theme.colors.background, paddingTop: insets.top + 8 },
      ]}
    >
      <View style={styles.header}>
        <View>
          <Text
            style={[
              styles.title,
              {
                color: theme.colors.primaryText,
                fontFamily: fontForLang(language, 'bold'),
              },
            ]}
          >
            {t.history.title}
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
            {partner.name} • {t.history.subtitle}
          </Text>
        </View>
        <Calendar size={20} color={theme.colors.primaryAccent} />
      </View>

      {/* Date Row */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.dateRow}
        style={styles.dateScroll}
      >
        {DATES.map((d) => {
          const active = selectedDate === d;
          const label =
            d === 'Today'
              ? t.history.today
              : d === 'Yesterday'
                ? t.history.yesterday
                : d;
          return (
            <Pressable
              key={d}
              onPress={() => setSelectedDate(d)}
              style={[
                styles.dateChip,
                {
                  backgroundColor: active
                    ? theme.colors.primaryAccent
                    : theme.colors.surface,
                  borderColor: active
                    ? theme.colors.primaryAccent
                    : theme.colors.border,
                  borderRadius: theme.radii.pill,
                },
              ]}
            >
              <Text
                style={[
                  styles.dateText,
                  {
                    color: active ? '#121016' : theme.colors.primaryText,
                    fontFamily: fontForLang(language, 'semibold'),
                  },
                ]}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* Type Filter Row (All / Trips / Stays) */}
      <View
        style={{
          flexDirection: isRtl ? 'row-reverse' : 'row',
          gap: 8,
          paddingHorizontal: 16,
          marginBottom: 8,
        }}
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
                styles.dateChip,
                {
                  backgroundColor: active
                    ? theme.colors.secondaryAccent
                    : theme.colors.surface,
                  borderColor: active
                    ? theme.colors.secondaryAccent
                    : theme.colors.border,
                  borderRadius: theme.radii.pill,
                },
              ]}
            >
              <Text
                style={[
                  styles.dateText,
                  {
                    color: active ? '#121016' : theme.colors.secondaryText,
                    fontFamily: fontForLang(language, 'semibold'),
                  },
                ]}
              >
                {f.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Daily Summary */}
        <SurfaceCard elevated>
          <View style={styles.summaryRow}>
            <View style={styles.summaryMetric}>
              <Route size={16} color={theme.colors.primaryAccent} />
              <Text style={[styles.metricVal, { color: theme.colors.primaryText }]}>
                {summary.totalKm} {language === 'fa' ? 'کیلومتر' : 'km'}
              </Text>
              <Text style={[styles.metricLbl, { color: theme.colors.secondaryText }]}>
                {t.history.distance}
              </Text>
            </View>
            <View style={styles.summaryMetric}>
              <Clock size={16} color={theme.colors.secondaryAccent} />
              <Text style={[styles.metricVal, { color: theme.colors.primaryText }]}>
                {formatDurationMinutes(summary.totalTravelMin, language)}
              </Text>
              <Text style={[styles.metricLbl, { color: theme.colors.secondaryText }]}>
                {t.history.travelTime}
              </Text>
            </View>
            <View style={styles.summaryMetric}>
              <MapPin size={16} color={theme.colors.primaryAccent} />
              <Text style={[styles.metricVal, { color: theme.colors.primaryText }]}>
                {summary.placesCount}
              </Text>
              <Text style={[styles.metricLbl, { color: theme.colors.secondaryText }]}>
                {t.history.places}
              </Text>
            </View>
          </View>
        </SurfaceCard>

        {/* Clean Timeline with matching illustrated status & place icons */}
        {visibleEntries.map((entry) => {
          const isTrip = entry.type === 'trip';
          const statusKind: MovementStatusKind =
            entry.transportMode === 'walking' ||
            entry.transportMode === 'running' ||
            entry.transportMode === 'cycling' ||
            entry.transportMode === 'driving'
              ? entry.transportMode
              : 'driving';
          return (
            <Pressable
              key={entry.id}
              onPress={() => {
                if (isTrip) {
                  router.push(`/journey/${entry.id}`);
                } else if (entry.coordinates) {
                  setPreviewStay(entry);
                }
              }}
            >
              <SurfaceCard>
                <Text
                  style={[
                    styles.timeRange,
                    {
                      color: theme.colors.primaryAccent,
                      fontFamily: fontForLang(language, 'semibold'),
                      textAlign: isRtl ? 'right' : 'left',
                    },
                  ]}
                >
                  {formatEntryTime(entry.startTime)} – {formatEntryTime(entry.endTime)}
                </Text>

                <View
                  style={[
                    styles.entryBody,
                    { flexDirection: isRtl ? 'row-reverse' : 'row' },
                  ]}
                >
                  <View style={styles.entryIconWrap}>
                    {isTrip ? (
                      <StatusIllustration status={statusKind} size={22} />
                    ) : (
                      <PlaceIllustration category="home" size={22} />
                    )}
                  </View>
                  <View style={styles.entryTextCol}>
                    <Text
                      style={[
                        styles.entryTitle,
                        {
                          color: theme.colors.primaryText,
                          fontFamily: theme.typography.fontFamily.semibold,
                        },
                      ]}
                    >
                      {entry.title}
                    </Text>
                    <Text
                      style={[
                        styles.entrySub,
                        { color: theme.colors.secondaryText },
                      ]}
                    >
                      {entry.subtitle}
                    </Text>
                    {entry.hasMissingDataGap ? (
                      <Text
                        style={[
                          styles.gapNote,
                          { color: theme.colors.warning },
                        ]}
                      >
                        Missing-data gap detected during tunnel transit
                      </Text>
                    ) : null}
                  </View>

                  {isTrip ? (
                    <View
                      style={[
                        styles.replayBadge,
                        {
                          backgroundColor: theme.colors.accentSubtle,
                          borderRadius: theme.radii.pill,
                        },
                      ]}
                    >
                      <Play size={12} color={theme.colors.primaryAccent} />
                      <Text
                        style={[
                          styles.replayText,
                          { color: theme.colors.primaryAccent },
                        ]}
                      >
                        {t.history.replay}
                      </Text>
                      <ChevronRight
                        size={13}
                        color={theme.colors.primaryAccent}
                      />
                    </View>
                  ) : null}
                </View>
              </SurfaceCard>
            </Pressable>
          );
        })}
      </ScrollView>

      <Modal
        visible={Boolean(previewStay?.coordinates)}
        animationType="slide"
        onRequestClose={() => setPreviewStay(null)}
      >
        <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
          {previewStay?.coordinates ? (
            <Map
              style={StyleSheet.absoluteFill}
              mapStyle={mapStyleUrl}
              logo={false}
              attribution={false}
            >
              <Camera
                initialViewState={{
                  center: [
                    previewStay.coordinates.longitude,
                    previewStay.coordinates.latitude,
                  ],
                  zoom: 16,
                }}
              />
              <Marker
                id="stay-preview-pin"
                anchor="center"
                lngLat={[
                  previewStay.coordinates.longitude,
                  previewStay.coordinates.latitude,
                ]}
              >
                <View
                  style={{
                    width: 18,
                    height: 18,
                    borderRadius: 9,
                    backgroundColor: theme.colors.primaryAccent,
                    borderWidth: 3,
                    borderColor: '#FFFFFF',
                  }}
                />
              </Marker>
            </Map>
          ) : null}
          <View
            style={{
              position: 'absolute',
              top: insets.top + 12,
              left: 16,
              right: 16,
              padding: 14,
              borderRadius: 16,
              backgroundColor: theme.colors.surface,
              borderWidth: 1,
              borderColor: theme.colors.border,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
            }}
          >
            <MapPin size={18} color={theme.colors.primaryAccent} />
            <View style={{ flex: 1 }}>
              <Text
                style={{
                  color: theme.colors.primaryText,
                  fontSize: 15,
                  fontWeight: '700',
                  fontFamily: fontForLang(language, 'bold'),
                }}
              >
                {previewStay?.title}
              </Text>
              <Text
                style={{
                  color: theme.colors.secondaryText,
                  fontSize: 12,
                  fontFamily: fontForLang(language, 'regular'),
                }}
              >
                {previewStay?.subtitle}
              </Text>
            </View>
            <Pressable onPress={() => setPreviewStay(null)} hitSlop={8}>
              <X size={18} color={theme.colors.primaryText} />
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
  title: { fontSize: 22, lineHeight: 28 },
  subtitle: { fontSize: 13, lineHeight: 18 },
  dateScroll: { flexGrow: 0, flexShrink: 0, marginBottom: 8 },
  dateRow: { paddingHorizontal: 16, gap: 8, alignItems: 'center', paddingVertical: 2 },
  dateChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    minHeight: 36,
    justifyContent: 'center',
    borderWidth: 1,
  },
  dateText: { fontSize: 13, lineHeight: 18 },
  scrollContent: { padding: 16, gap: 12, paddingBottom: 110 },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  summaryMetric: { alignItems: 'center', flex: 1, gap: 4 },
  metricVal: { fontSize: 16, fontWeight: '700' },
  metricLbl: { fontSize: 12 },
  timeRange: { fontSize: 13, marginBottom: 8 },
  entryBody: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  entryIconWrap: { width: 28, alignItems: 'center' },
  entryTextCol: { flex: 1, gap: 2 },
  entryTitle: { fontSize: 15 },
  entrySub: { fontSize: 13 },
  gapNote: { fontSize: 11, marginTop: 2 },
  replayBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  replayText: { fontSize: 12, fontWeight: '600' },
});

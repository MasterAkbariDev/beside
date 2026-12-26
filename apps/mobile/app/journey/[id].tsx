import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Camera,
  GeoJSONSource,
  Layer,
  Map,
  Marker,
} from '@maplibre/maplibre-react-native';
import { ArrowLeft, Pause, Play, RotateCcw } from 'lucide-react-native';
import { useTheme } from '../../src/theme/ThemeProvider';
import { useAppStore } from '../../src/stores/useAppStore';
import { useThemedMapStyle } from '../../src/features/map/themedMapStyle';
import { SurfaceCard } from '../../src/components/SurfaceCard';
import { StatusPill } from '../../src/components/StatusPill';

const SPEEDS = [1, 2, 4] as const;

function formatRegularTime(val: string | undefined): string {
  if (!val) return '—';
  if (val.length <= 5 && val.includes(':')) return val;
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return val;
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export default function JourneyReplayScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { theme } = useTheme();
  const timelineEntries = useAppStore((s) => s.timelineEntries);

  const trip = useMemo(
    () =>
      timelineEntries.find((e) => e.id === id && e.type === 'trip') ??
      timelineEntries.find((e) => e.type === 'trip'),
    [timelineEntries, id],
  );

  const points = trip?.routePoints ?? [];
  const [pointIndex, setPointIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speedIndex, setSpeedIndex] = useState(0);

  const playbackSpeed = SPEEDS[speedIndex];

  useEffect(() => {
    if (!isPlaying || points.length <= 1) return;
    const interval = setInterval(() => {
      setPointIndex((prev) => {
        if (prev >= points.length - 1) {
          setIsPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 900 / playbackSpeed);
    return () => clearInterval(interval);
  }, [isPlaying, playbackSpeed, points.length]);

  const routeGeoJson = useMemo(
    () => ({
      type: 'Feature' as const,
      properties: {},
      geometry: {
        type: 'LineString' as const,
        coordinates: points.map((p) => [
          p.coordinates.longitude,
          p.coordinates.latitude,
        ]),
      },
    }),
    [points],
  );

  const currentPoint = points[pointIndex] ?? points[0];
  const styleUrl = useThemedMapStyle(theme.mode);

  if (!trip || points.length === 0) {
    return (
      <View
        style={[
          styles.container,
          {
            backgroundColor: theme.colors.background,
            paddingTop: insets.top + 16,
            paddingHorizontal: 16,
          },
        ]}
      >
        <Pressable onPress={() => router.back()} style={styles.backRow}>
          <ArrowLeft size={20} color={theme.colors.primaryText} />
          <Text style={{ color: theme.colors.primaryText, fontSize: 16 }}>
            Back
          </Text>
        </Pressable>
        <Text style={{ color: theme.colors.secondaryText, marginTop: 24 }}>
          No route points recorded for this journey.
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Map style={styles.map} mapStyle={styleUrl} logo={false}>
        <Camera
          initialViewState={{
            center: [
              points[0].coordinates.longitude,
              points[0].coordinates.latitude,
            ],
            zoom: 12.8,
          }}
        />

        <GeoJSONSource id="replay-route" data={routeGeoJson}>
          <Layer
            id="replay-route-line"
            type="line"
            layout={{
              'line-cap': 'round',
              'line-join': 'round',
            }}
            paint={{
              'line-color': theme.colors.primaryAccent,
              'line-width': 4,
            }}
          />
        </GeoJSONSource>

        {/* Start Marker */}
        <Marker
          id="replay-start"
          lngLat={[
            points[0].coordinates.longitude,
            points[0].coordinates.latitude,
          ]}
        >
          <View
            style={[
              styles.endpointPin,
              { backgroundColor: theme.colors.secondaryAccent },
            ]}
          />
        </Marker>

        {/* End Marker */}
        <Marker
          id="replay-end"
          lngLat={[
            points[points.length - 1].coordinates.longitude,
            points[points.length - 1].coordinates.latitude,
          ]}
        >
          <View
            style={[
              styles.endpointPin,
              { backgroundColor: theme.colors.primaryAccent },
            ]}
          />
        </Marker>

        {/* Intermediate Stops */}
        {(trip.stops ?? []).map((stop) => (
          <Marker
            key={stop.id}
            id={`stop-${stop.id}`}
            lngLat={[stop.coordinates.longitude, stop.coordinates.latitude]}
          >
            <View
              style={[
                styles.stopPin,
                {
                  backgroundColor: theme.colors.warning,
                  borderColor: theme.colors.surface,
                },
              ]}
            />
          </Marker>
        ))}

        {/* Moving Playback Marker */}
        {currentPoint ? (
          <Marker
            id="replay-moving"
            lngLat={[
              currentPoint.coordinates.longitude,
              currentPoint.coordinates.latitude,
            ]}
          >
            <View
              style={[
                styles.movingMarker,
                {
                  backgroundColor: theme.colors.primaryAccent,
                  borderColor: theme.colors.surface,
                },
              ]}
            />
          </Marker>
        ) : null}
      </Map>

      {/* Top Bar */}
      <View
        style={[
          styles.topBar,
          { top: insets.top + 8, backgroundColor: theme.colors.surface, borderColor: theme.colors.border },
        ]}
      >
        <Pressable onPress={() => router.back()} hitSlop={8}>
          <ArrowLeft size={20} color={theme.colors.primaryText} />
        </Pressable>
        <View style={{ flex: 1, gap: 2 }}>
          <Text
            style={[styles.tripTitle, { color: theme.colors.primaryText }]}
          >
            {trip.originName && trip.destinationName
              ? `${trip.originName} → ${trip.destinationName}`
              : trip.title}
          </Text>
          <Text style={[styles.tripSub, { color: theme.colors.secondaryText }]}>
            {formatRegularTime(trip.startTime)} – {formatRegularTime(trip.endTime)} • {trip.distanceKm} km
          </Text>
        </View>
        <StatusPill label={trip.transportMode ?? 'unknown'} tone="secondary" />
      </View>

      {/* Playback Controls Card */}
      <View style={[styles.controlsWrap, { bottom: Math.max(insets.bottom, 16) }]}>
        <SurfaceCard elevated>
          <View style={styles.telemetryRow}>
            <Text style={[styles.timeText, { color: theme.colors.primaryAccent }]}>
              {formatRegularTime(currentPoint.timestamp)}
            </Text>
            <Text style={[styles.speedMeta, { color: theme.colors.secondaryText }]}>
              {typeof currentPoint.speedMps === 'number' && Number.isFinite(currentPoint.speedMps)
                ? `${Math.round(currentPoint.speedMps * 3.6)} km/h • `
                : ''}
              ±{Math.round(currentPoint.accuracyMeters)}m
            </Text>
          </View>

          {/* Scrubber Bar */}
          <View style={styles.scrubberRow}>
            {points.map((pt, idx) => (
              <Pressable
                key={`${pt.timestamp}-${idx}`}
                onPress={() => {
                  setIsPlaying(false);
                  setPointIndex(idx);
                }}
                style={[
                  styles.scrubberSeg,
                  {
                    backgroundColor:
                      idx <= pointIndex
                        ? theme.colors.primaryAccent
                        : theme.colors.border,
                  },
                ]}
              />
            ))}
          </View>

          <View style={styles.actionRow}>
            <Pressable
              onPress={() => {
                setIsPlaying(false);
                setPointIndex(0);
              }}
              style={[
                styles.iconBtn,
                { backgroundColor: theme.colors.surface },
              ]}
            >
              <RotateCcw size={18} color={theme.colors.primaryText} />
            </Pressable>

            <Pressable
              onPress={() => {
                if (pointIndex >= points.length - 1) setPointIndex(0);
                setIsPlaying((p) => !p);
              }}
              style={[
                styles.playBtn,
                { backgroundColor: theme.colors.primaryAccent },
              ]}
            >
              {isPlaying ? (
                <Pause size={18} color="#101418" />
              ) : (
                <Play size={18} color="#101418" />
              )}
              <Text style={styles.playText}>
                {isPlaying ? 'Pause' : 'Play Route'}
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setSpeedIndex((i) => (i + 1) % SPEEDS.length)}
              style={[
                styles.speedBtn,
                { backgroundColor: theme.colors.surface },
              ]}
            >
              <Text
                style={{
                  color: theme.colors.primaryText,
                  fontWeight: '700',
                  fontSize: 13,
                }}
              >
                {playbackSpeed}x
              </Text>
            </Pressable>
          </View>
        </SurfaceCard>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  map: { flex: 1 },
  backRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  topBar: {
    position: 'absolute',
    left: 14,
    right: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 16,
    borderWidth: 1,
  },
  tripTitle: { fontSize: 15, fontWeight: '700' },
  tripSub: { fontSize: 12 },
  controlsWrap: {
    position: 'absolute',
    left: 14,
    right: 14,
  },
  telemetryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  timeText: { fontSize: 15, fontWeight: '700' },
  speedMeta: { fontSize: 13 },
  scrubberRow: {
    flexDirection: 'row',
    gap: 4,
    marginBottom: 14,
  },
  scrubberSeg: {
    flex: 1,
    height: 6,
    borderRadius: 3,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  iconBtn: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playBtn: {
    flex: 1,
    height: 42,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  playText: { color: '#101418', fontWeight: '700', fontSize: 14 },
  speedBtn: {
    width: 48,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  endpointPin: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  stopPin: {
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
  },
  movingMarker: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 3,
  },
});

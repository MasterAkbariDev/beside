import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  Camera,
  GeoJSONSource,
  Layer,
  Map,
  Marker,
} from '@maplibre/maplibre-react-native';
import { Coordinates } from '../types/domain';
import { isValidCoordinates } from '../features/location-intelligence/quality';
import { useThemedMapStyle } from '../features/map/themedMapStyle';
import { createGeoJsonCircle } from '../utils/format';
import { useTheme } from '../theme/ThemeProvider';

/**
 * Non-interactive preview rendered with the exact same themed MapLibre vector map
 * used on the main Beside screen (zero external tile API keys or watermarks).
 */
export function StaticPlaceMapPreview({
  coordinates,
  radiusMeters,
  color,
  height = 132,
}: {
  coordinates: Coordinates;
  radiusMeters: number;
  color: string;
  height?: number;
}) {
  const { theme } = useTheme();
  const valid = isValidCoordinates(coordinates);
  const styleUrl = useThemedMapStyle(theme.mode, false, theme.preset);
  const zoom =
    radiusMeters >= 700
      ? 13.0
      : radiusMeters >= 400
        ? 13.8
        : radiusMeters >= 220
          ? 14.4
          : 15.0;

  const circleGeoJson = useMemo(
    () => (valid ? createGeoJsonCircle(coordinates, radiusMeters, 32) : null),
    [valid, coordinates.latitude, coordinates.longitude, radiusMeters],
  );

  const safeId = `${Math.round(coordinates.latitude * 10000)}-${Math.round(coordinates.longitude * 10000)}`;

  return (
    <View
      pointerEvents="none"
      style={[
        styles.wrap,
        {
          height,
          backgroundColor: theme.colors.elevatedSurface,
        },
      ]}
    >
      {valid ? (
        <Map
          style={StyleSheet.absoluteFill}
          mapStyle={styleUrl}
          logo={false}
          attribution={false}
          compass={false}
          dragPan={false}
          touchZoom={false}
          doubleTapZoom={false}
          doubleTapHoldZoom={false}
        >
          <Camera
            initialViewState={{
              center: [coordinates.longitude, coordinates.latitude],
              zoom,
            }}
          />
          {circleGeoJson ? (
            <GeoJSONSource id={`place-prev-src-${safeId}`} data={circleGeoJson}>
              <Layer
                id={`place-prev-fill-${safeId}`}
                type="fill"
                paint={{
                  'fill-color': color,
                  'fill-opacity': 0.22,
                }}
              />
              <Layer
                id={`place-prev-line-${safeId}`}
                type="line"
                paint={{
                  'line-color': color,
                  'line-width': 2,
                  'line-dasharray': [3, 2],
                }}
              />
            </GeoJSONSource>
          ) : null}
          <Marker
            id={`place-prev-pin-${safeId}`}
            lngLat={[coordinates.longitude, coordinates.latitude]}
          >
            <View
              style={[
                styles.pinDot,
                { backgroundColor: color },
              ]}
            />
          </Marker>
        </Map>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: '100%',
    overflow: 'hidden',
    position: 'relative',
  },
  pinDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2.5,
    borderColor: '#FFFFFF',
  },
});

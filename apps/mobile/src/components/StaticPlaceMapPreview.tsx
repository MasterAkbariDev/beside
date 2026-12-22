import React, { useMemo, useState } from 'react';
import { Image, LayoutChangeEvent, StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { Coordinates } from '../types/domain';
import { isValidCoordinates } from '../features/location-intelligence/quality';
import { useTheme } from '../theme/ThemeProvider';

const TILE_SIZE = 256;

function latLonToWorldPx(lat: number, lon: number, zoom: number) {
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat));
  const x = ((lon + 180) / 360) * scale;
  const sinLat = Math.sin((clampedLat * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

function metersPerPixel(lat: number, zoom: number): number {
  return (156543.03392 * Math.cos((lat * Math.PI) / 180)) / Math.pow(2, zoom);
}

/**
 * Lightweight raster street-map preview for saved place cards.
 * Uses standard Carto Web Mercator tiles + accurate SVG geofence overlay so lists
 * of many saved places scroll smoothly at 60fps without exhausting Android GL contexts.
 */
export function StaticPlaceMapPreview({
  coordinates,
  radiusMeters,
  color,
  height = 128,
}: {
  coordinates: Coordinates;
  radiusMeters: number;
  color: string;
  height?: number;
}) {
  const { theme } = useTheme();
  const [width, setWidth] = useState(320);
  const [tileFailed, setTileFailed] = useState(false);

  const valid = isValidCoordinates(coordinates);
  const zoom = radiusMeters >= 450 ? 14 : radiusMeters >= 200 ? 15 : 15;

  const tileData = useMemo(() => {
    if (!valid) return null;
    const center = latLonToWorldPx(coordinates.latitude, coordinates.longitude, zoom);
    const leftWorld = center.x - width / 2;
    const topWorld = center.y - height / 2;
    const minTileX = Math.floor(leftWorld / TILE_SIZE);
    const maxTileX = Math.floor((leftWorld + width) / TILE_SIZE);
    const minTileY = Math.floor(topWorld / TILE_SIZE);
    const maxTileY = Math.floor((topWorld + height) / TILE_SIZE);
    const stylePath = theme.mode === 'dark' ? 'dark_all' : 'rastertiles/voyager';
    const maxIdx = Math.pow(2, zoom);

    const tiles: { key: string; url: string; left: number; top: number }[] = [];
    for (let tx = minTileX; tx <= maxTileX; tx++) {
      for (let ty = minTileY; ty <= maxTileY; ty++) {
        if (ty < 0 || ty >= maxIdx) continue;
        const wrappedX = ((tx % maxIdx) + maxIdx) % maxIdx;
        tiles.push({
          key: `${zoom}-${tx}-${ty}`,
          url: `https://basemaps.cartocdn.com/${stylePath}/${zoom}/${wrappedX}/${ty}.png`,
          left: tx * TILE_SIZE - leftWorld,
          top: ty * TILE_SIZE - topWorld,
        });
      }
    }
    const pxRadius = Math.max(
      14,
      Math.min(height * 0.44, radiusMeters / Math.max(0.2, metersPerPixel(coordinates.latitude, zoom))),
    );
    return { tiles, pxRadius };
  }, [valid, coordinates.latitude, coordinates.longitude, zoom, width, height, radiusMeters, theme.mode]);

  const onLayout = (e: LayoutChangeEvent) => {
    const w = Math.round(e.nativeEvent.layout.width);
    if (w > 20 && Math.abs(w - width) > 4) setWidth(w);
  };

  return (
    <View
      onLayout={onLayout}
      style={[
        styles.wrap,
        {
          height,
          backgroundColor: theme.colors.elevatedSurface,
        },
      ]}
    >
      {tileData && !tileFailed
        ? tileData.tiles.map((t) => (
            <Image
              key={t.key}
              source={{ uri: t.url }}
              onError={() => setTileFailed(true)}
              style={{
                position: 'absolute',
                left: t.left,
                top: t.top,
                width: TILE_SIZE,
                height: TILE_SIZE,
              }}
              resizeMode="cover"
            />
          ))
        : null}

      {/* Soft edge vignette for polished card depth */}
      <View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          {
            backgroundColor:
              theme.mode === 'dark'
                ? 'rgba(19, 17, 28, 0.16)'
                : 'rgba(255, 255, 255, 0.08)',
          },
        ]}
      />

      {tileData ? (
        <Svg
          pointerEvents="none"
          width={width}
          height={height}
          style={StyleSheet.absoluteFill}
        >
          <Circle
            cx={width / 2}
            cy={height / 2}
            r={tileData.pxRadius}
            fill={color}
            fillOpacity={0.2}
            stroke={color}
            strokeWidth={2}
            strokeDasharray="5 4"
          />
          <Circle
            cx={width / 2}
            cy={height / 2}
            r={7}
            fill={color}
            stroke="#FFFFFF"
            strokeWidth={2.4}
          />
        </Svg>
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
});

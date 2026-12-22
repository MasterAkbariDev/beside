import React, { useMemo, useRef, useState } from 'react';
import {
  Modal,
  Pressable,
  KeyboardAvoidingView,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Camera,
  type CameraRef,
  GeoJSONSource,
  Layer,
  Map,
  Marker,
} from '@maplibre/maplibre-react-native';
import {
  ArrowLeft,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  Trash2,
} from 'lucide-react-native';
import { useTheme } from '../../src/theme/ThemeProvider';
import { useAppStore } from '../../src/stores/useAppStore';
import { createGeoJsonCircle } from '../../src/utils/format';
import { useThemedMapStyle } from '../../src/features/map/themedMapStyle';
import { Coordinates, PlaceCategory } from '../../src/types/domain';
import { SurfaceCard } from '../../src/components/SurfaceCard';
import { SnappyPressable } from '../../src/components/SnappyPressable';
import { PlaceIconPicker } from '../../src/components/PlaceOptions';
import { PlaceMapSearchBar } from '../../src/components/PlaceMapSearchBar';
import {
  resolveCategoryOnNameType,
  resolvePlaceIconTap,
} from '../../src/features/places/placeFormHelpers';
import { fontForLang } from '../../src/i18n/translations';

const PLACE_COLORS = ['#F08A9D', '#8DBAE8', '#6CD4B0', '#F0C987', '#C1A6F5'];

export default function EditPlaceScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { theme } = useTheme();

  const savedPlaces = useAppStore((s) => s.savedPlaces);
  const updateSavedPlace = useAppStore((s) => s.updateSavedPlace);
  const deleteSavedPlace = useAppStore((s) => s.deleteSavedPlace);
  const language = useAppStore((s) => s.language);
  const isRtl = language === 'fa';

  const place = savedPlaces.find((p) => p.id === id);

  const [name, setName] = useState(place?.name ?? '');
  const [category, setCategory] = useState<PlaceCategory>(
    place?.category ?? 'custom',
  );
  const [color, setColor] = useState(place?.color ?? PLACE_COLORS[0]);
  const [radiusMeters, setRadiusMeters] = useState(place?.radiusMeters ?? 150);
  const [notifyArrival, setNotifyArrival] = useState(
    place?.notifyArrival ?? true,
  );
  const [notifyDeparture, setNotifyDeparture] = useState(
    place?.notifyDeparture ?? true,
  );
  const [mapMaximized, setMapMaximized] = useState(false);
  const [mapInteracting, setMapInteracting] = useState(false);
  const [iconManuallyPicked, setIconManuallyPicked] = useState(
    Boolean(place && place.category !== 'custom'),
  );
  const cameraRef = useRef<CameraRef>(null);
  const fullCameraRef = useRef<CameraRef>(null);
  const [coordinates, setCoordinates] = useState(
    place?.coordinates ?? null,
  );

  const styleUrl = useThemedMapStyle(theme.mode, false, theme.preset);

  const geofenceCircle = useMemo(() => {
    if (!place || !coordinates) return null;
    return createGeoJsonCircle(coordinates, radiusMeters);
  }, [place, coordinates, radiusMeters]);

  if (!place || !coordinates || !geofenceCircle) {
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
        <Pressable onPress={() => router.back()}>
          <ArrowLeft size={20} color={theme.colors.primaryText} />
        </Pressable>
        <Text style={{ color: theme.colors.secondaryText, marginTop: 20 }}>
          Place not found.
        </Text>
      </View>
    );
  }

  const handleMapPress = (e: { nativeEvent: { lngLat?: [number, number] } }) => {
    const lngLat = e.nativeEvent?.lngLat;
    if (Array.isArray(lngLat) && lngLat.length === 2) {
      setCoordinates({ longitude: lngLat[0], latitude: lngLat[1] });
    }
  };

  const handleSearchSelect = (coords: Coordinates) => {
    setCoordinates(coords);
    cameraRef.current?.easeTo({
      center: [coords.longitude, coords.latitude],
      zoom: 15.5,
      duration: 500,
    });
    fullCameraRef.current?.easeTo({
      center: [coords.longitude, coords.latitude],
      zoom: 15.5,
      duration: 500,
    });
  };

  const onSave = () => {
    updateSavedPlace({
      ...place,
      name: name.trim() || place.name,
      category,
      color,
      coordinates,
      radiusMeters,
      notifyArrival,
      notifyDeparture,
    });
    router.back();
  };

  const onDelete = () => {
    deleteSavedPlace(place.id);
    router.back();
  };

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: theme.colors.background, paddingTop: insets.top + 8 },
      ]}
    >
      <View style={[styles.header, isRtl && { flexDirection: 'row-reverse' }]}>
        <Pressable onPress={() => router.back()} hitSlop={8}>
          <ArrowLeft size={20} color={theme.colors.primaryText} />
        </Pressable>
        <Text
          style={[
            styles.title,
            {
              color: theme.colors.primaryText,
              flex: 1,
              fontFamily: fontForLang(language, 'bold'),
              textAlign: isRtl ? 'right' : 'left',
            },
          ]}
        >
          {isRtl ? 'ویرایش مکان همسفر' : 'Edit Partner Place'}
        </Text>
        <Pressable onPress={onDelete} hitSlop={8}>
          <Trash2 size={19} color={theme.colors.danger} />
        </Pressable>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
      <ScrollView
        scrollEnabled={!mapInteracting}
        contentContainerStyle={[styles.content, { paddingBottom: 120 }]}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        {/* Dedicated Full-Width Search Bar (results float cleanly above the map) */}
        <View style={{ zIndex: 40 }}>
          <PlaceMapSearchBar
            language={language}
            biasCoords={coordinates}
            onSelectLocation={handleSearchSelect}
            onFocusChange={() => setMapInteracting(false)}
          />
        </View>

        <View style={{ position: 'relative', zIndex: 10 }}>
          <View
            onStartShouldSetResponderCapture={() => {
              setMapInteracting(true);
              return false;
            }}
            onTouchEnd={() => setMapInteracting(false)}
            onTouchCancel={() => setMapInteracting(false)}
            style={[
              styles.mapPreview,
              {
                height: 230,
                borderColor: theme.colors.border,
                borderRadius: theme.radii.card,
              },
            ]}
          >
          <Map
            style={StyleSheet.absoluteFill}
            mapStyle={styleUrl}
            logo={false}
            attribution={false}
            onPress={handleMapPress}
            onRegionWillChange={() => setMapInteracting(true)}
            onRegionDidChange={() => setMapInteracting(false)}
          >
            <Camera
              ref={cameraRef}
              initialViewState={{
                center: [
                  coordinates.longitude,
                  coordinates.latitude,
                ],
                zoom: 14.8,
              }}
            />
            <GeoJSONSource id="edit-geofence" data={geofenceCircle}>
              <Layer
                id="edit-fill"
                type="fill"
                paint={{ 'fill-color': color, 'fill-opacity': 0.2 }}
              />
              <Layer
                id="edit-line"
                type="line"
                paint={{ 'line-color': color, 'line-width': 2 }}
              />
            </GeoJSONSource>
            <Marker
              id="edit-center"
              lngLat={[coordinates.longitude, coordinates.latitude]}
            >
              <View style={[styles.centerDot, { backgroundColor: color }]} />
            </Marker>
          </Map>
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: 10,
              bottom: 10,
              paddingHorizontal: 10,
              paddingVertical: 5,
              borderRadius: 999,
              backgroundColor: 'rgba(18, 16, 22, 0.78)',
            }}
          >
            <Text
              style={{
                color: '#F6F2F4',
                fontSize: 11,
                fontWeight: '600',
                fontFamily: fontForLang(language, 'semibold'),
              }}
            >
              {isRtl ? 'برای جابه‌جایی پین روی نقشه ضربه بزنید' : 'Tap map to move pin'}
            </Text>
          </View>
          </View>
          <Pressable
            onPress={() => setMapMaximized((m) => !m)}
            style={[
              styles.maxBtn,
              {
                width: 36,
                height: 36,
                borderRadius: 11,
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
                zIndex: 31,
              },
            ]}
          >
            {mapMaximized ? (
              <Minimize2 size={16} color={theme.colors.primaryText} />
            ) : (
              <Maximize2 size={16} color={theme.colors.primaryText} />
            )}
          </Pressable>
        </View>

        <SurfaceCard>
          <Text
            style={[
              styles.label,
              {
                color: theme.colors.secondaryText,
                fontFamily: fontForLang(language, 'semibold'),
                textAlign: isRtl ? 'right' : 'left',
              },
            ]}
          >
            {isRtl ? 'نام مکان' : 'Place Name'}
          </Text>
          <TextInput
            value={name}
            onChangeText={(text) => {
              setName(text);
              const nextCat = resolveCategoryOnNameType({
                currentCategory: category,
                iconManuallyPicked,
              });
              if (nextCat !== category) setCategory(nextCat);
            }}
            autoCapitalize="words"
            style={[
              styles.input,
              {
                color: theme.colors.primaryText,
                backgroundColor: theme.colors.elevatedSurface,
                borderColor: theme.colors.border,
                borderRadius: theme.radii.sm,
                textAlign: isRtl ? 'right' : 'left',
                fontFamily: fontForLang(language, 'regular'),
              },
            ]}
          />

          <Text
            style={[
              styles.label,
              {
                color: theme.colors.secondaryText,
                marginTop: 14,
                fontFamily: fontForLang(language, 'semibold'),
                textAlign: isRtl ? 'right' : 'left',
              },
            ]}
          >
            {isRtl ? 'آیکون مکان' : 'Place Icon'}
          </Text>
          <PlaceIconPicker
            language={language}
            value={category}
            onSelect={(selectedCategory) => {
              setIconManuallyPicked(true);
              const resolved = resolvePlaceIconTap({
                selectedCategory,
                currentName: name,
                language,
              });
              setCategory(resolved.category);
              if (resolved.nextName !== null) {
                setName(resolved.nextName);
              }
            }}
          />

          <Text
            style={[
              styles.label,
              {
                color: theme.colors.secondaryText,
                marginTop: 14,
                fontFamily: fontForLang(language, 'semibold'),
                textAlign: isRtl ? 'right' : 'left',
              },
            ]}
          >
            {isRtl ? 'رنگ محدوده و حلقه' : 'Geofence & Ring Color'}
          </Text>
          <View style={[styles.colorRow, isRtl && { flexDirection: 'row-reverse' }]}>
            {PLACE_COLORS.map((c) => (
              <Pressable
                key={c}
                onPress={() => setColor(c)}
                style={[
                  styles.colorDot,
                  {
                    backgroundColor: c,
                    borderWidth: color === c ? 3 : 0,
                    borderColor: theme.colors.primaryText,
                  },
                ]}
              />
            ))}
          </View>

          <Text
            style={[
              styles.label,
              {
                color: theme.colors.secondaryText,
                marginTop: 14,
                fontFamily: fontForLang(language, 'semibold'),
                textAlign: isRtl ? 'right' : 'left',
              },
            ]}
          >
            {isRtl
              ? `شعاع محدوده زنده: ${radiusMeters} متر`
              : `Live Geofence Radius: ${radiusMeters}m`}
          </Text>
          <View style={styles.radiusRow}>
            <SnappyPressable
              onPress={() => setRadiusMeters((r) => Math.max(75, r - 25))}
              style={[
                styles.radBtn,
                { backgroundColor: theme.colors.elevatedSurface },
              ]}
            >
              <Minus size={16} color={theme.colors.primaryText} />
            </SnappyPressable>
            <Text
              style={[
                styles.radVal,
                {
                  color: theme.colors.primaryText,
                  fontFamily: fontForLang(language, 'semibold'),
                },
              ]}
            >
              {isRtl ? `${radiusMeters} متر` : `${radiusMeters} meters`}
            </Text>
            <SnappyPressable
              onPress={() => setRadiusMeters((r) => Math.min(1000, r + 25))}
              style={[
                styles.radBtn,
                { backgroundColor: theme.colors.elevatedSurface },
              ]}
            >
              <Plus size={16} color={theme.colors.primaryText} />
            </SnappyPressable>
          </View>
        </SurfaceCard>

        <SurfaceCard>
          <View style={[styles.switchRow, isRtl && { flexDirection: 'row-reverse' }]}>
            <Text
              style={{
                color: theme.colors.primaryText,
                fontSize: 14,
                fontFamily: fontForLang(language, 'medium'),
              }}
            >
              {isRtl ? 'اعلان هنگام ورود' : 'Notify on Arrival'}
            </Text>
            <Switch value={notifyArrival} onValueChange={setNotifyArrival} />
          </View>
          <View
            style={[
              styles.switchRow,
              { marginTop: 12 },
              isRtl && { flexDirection: 'row-reverse' },
            ]}
          >
            <Text
              style={{
                color: theme.colors.primaryText,
                fontSize: 14,
                fontFamily: fontForLang(language, 'medium'),
              }}
            >
              {isRtl ? 'اعلان هنگام خروج' : 'Notify when leaving'}
            </Text>
            <Switch value={notifyDeparture} onValueChange={setNotifyDeparture} />
          </View>
        </SurfaceCard>

        <SnappyPressable
          onPress={onSave}
          style={[
            styles.saveBtn,
            {
              backgroundColor: theme.colors.primaryAccent,
              borderRadius: theme.radii.card,
            },
          ]}
        >
          <Text
            style={[
              styles.saveBtnText,
              { fontFamily: fontForLang(language, 'bold') },
            ]}
          >
            {isRtl ? 'ذخیره تغییرات' : 'Save Changes'}
          </Text>
        </SnappyPressable>
      </ScrollView>
      </KeyboardAvoidingView>

      <Modal
        visible={mapMaximized}
        animationType="fade"
        onRequestClose={() => setMapMaximized(false)}
      >
        <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
          <Map
            style={StyleSheet.absoluteFill}
            mapStyle={styleUrl}
            logo={false}
            attribution={false}
            onPress={handleMapPress}
          >
            <Camera
              ref={fullCameraRef}
              initialViewState={{
                center: [
                  coordinates.longitude,
                  coordinates.latitude,
                ],
                zoom: 15.2,
              }}
            />
            <GeoJSONSource id="edit-geofence-full" data={geofenceCircle}>
              <Layer
                id="edit-fill-full"
                type="fill"
                paint={{ 'fill-color': color, 'fill-opacity': 0.22 }}
              />
              <Layer
                id="edit-line-full"
                type="line"
                paint={{ 'line-color': color, 'line-width': 2.2 }}
              />
            </GeoJSONSource>
            <Marker
              id="edit-center-full"
              lngLat={[coordinates.longitude, coordinates.latitude]}
            >
              <View style={[styles.centerDot, { backgroundColor: color }]} />
            </Marker>
          </Map>
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: 14,
              bottom: 24,
              paddingHorizontal: 12,
              paddingVertical: 7,
              borderRadius: 999,
              backgroundColor: 'rgba(18, 16, 22, 0.82)',
            }}
          >
            <Text
              style={{
                color: '#F6F2F4',
                fontSize: 12,
                fontWeight: '600',
                fontFamily: fontForLang(language, 'semibold'),
              }}
            >
              {isRtl
                ? 'روی هر نقطه از نقشه ضربه بزنید تا موقعیت ثبت شود'
                : 'Tap anywhere on the map to set location'}
            </Text>
          </View>
          <View
            style={{
              position: 'absolute',
              left: 14,
              right: 62,
              top: insets.top + 12,
              zIndex: 30,
            }}
          >
            <PlaceMapSearchBar
              language={language}
              biasCoords={coordinates}
              onSelectLocation={handleSearchSelect}
            />
          </View>
          <Pressable
            onPress={() => setMapMaximized(false)}
            style={[
              styles.maxBtn,
              {
                top: insets.top + 12,
                right: 14,
                width: 40,
                height: 40,
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
                zIndex: 31,
              },
            ]}
          >
            <Minimize2 size={18} color={theme.colors.primaryText} />
          </Pressable>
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
    gap: 12,
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  title: { fontSize: 19, fontWeight: '700' },
  content: { padding: 16, gap: 14, paddingBottom: 40 },
  mapPreview: { overflow: 'hidden', borderWidth: 1, position: 'relative' },
  maxBtn: {
    position: 'absolute',
    right: 10,
    top: 10,
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  label: { fontSize: 12, fontWeight: '600', marginBottom: 6 },
  input: { borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
  colorRow: { flexDirection: 'row', gap: 12 },
  colorDot: { width: 28, height: 28, borderRadius: 14 },
  radiusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  radBtn: {
    width: 40,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radVal: { fontSize: 14, fontWeight: '600' },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  saveBtn: { alignItems: 'center', paddingVertical: 14 },
  saveBtnText: { color: '#121016', fontWeight: '700', fontSize: 15 },
});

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
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Camera,
  type CameraRef,
  GeoJSONSource,
  Layer,
  Map,
  Marker,
} from '@maplibre/maplibre-react-native';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowLeft, Maximize2, Minimize2, Minus, Plus } from 'lucide-react-native';
import { useTheme } from '../../src/theme/ThemeProvider';
import { useAppStore } from '../../src/stores/useAppStore';
import { createGeoJsonCircle } from '../../src/utils/format';
import { hasUsableLocation } from '../../src/features/location-intelligence/quality';
import { useThemedMapStyle } from '../../src/features/map/themedMapStyle';
import { SurfaceCard } from '../../src/components/SurfaceCard';
import { PlaceIconPicker } from '../../src/components/PlaceOptions';
import { PlaceMapSearchBar } from '../../src/components/PlaceMapSearchBar';
import {
  resolveCategoryOnNameType,
  resolvePlaceIconTap,
} from '../../src/features/places/placeFormHelpers';
import { Coordinates } from '../../src/types/domain';
import { fontForLang } from '../../src/i18n/translations';

const placeSchema = z.object({
  name: z.string().min(2, 'Enter a place name (min 2 chars)').max(32),
  category: z.enum([
    'home',
    'work',
    'university',
    'gym',
    'cafe',
    'park',
    'heart',
    'custom',
  ]),
  radiusMeters: z.number().min(75).max(1000),
  notifyArrival: z.boolean(),
  notifyDeparture: z.boolean(),
});

type PlaceFormValues = z.infer<typeof placeSchema>;

export default function NewPlaceScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { theme } = useTheme();
  const selfLocation = useAppStore((s) => s.selfLocation);
  const isPaired = useAppStore((s) => s.isPaired);
  const partner = useAppStore((s) => s.partner);
  const addSavedPlace = useAppStore((s) => s.addSavedPlace);
  const language = useAppStore((s) => s.language);
  const isRtl = language === 'fa';
  const [mapMaximized, setMapMaximized] = useState(false);
  const [mapInteracting, setMapInteracting] = useState(false);
  const [iconManuallyPicked, setIconManuallyPicked] = useState(false);
  const cameraRef = useRef<CameraRef>(null);
  const fullCameraRef = useRef<CameraRef>(null);
  const hasPartnerLoc = isPaired && hasUsableLocation(partner.location);
  const hasSelfLoc = hasUsableLocation(selfLocation);
  const [selectedCoords, setSelectedCoords] = useState(
    hasPartnerLoc
      ? partner.location.coordinates
      : hasSelfLoc
        ? selfLocation.coordinates
        : null,
  );

  const {
    control,
    handleSubmit,
    watch,
    setValue,
    formState: { errors },
  } = useForm<PlaceFormValues>({
    resolver: zodResolver(placeSchema),
    defaultValues: {
      name: '',
      category: 'custom',
      radiusMeters: 150,
      notifyArrival: true,
      notifyDeparture: true,
    },
  });

  const radius = watch('radiusMeters');
  const styleUrl = useThemedMapStyle(theme.mode, false, theme.preset);
  const previewCircle = useMemo(
    () => (selectedCoords ? createGeoJsonCircle(selectedCoords, radius) : null),
    [selectedCoords, radius],
  );

  const handleMapPress = (e: { nativeEvent: { lngLat?: [number, number] } }) => {
    const lngLat = e.nativeEvent?.lngLat;
    if (Array.isArray(lngLat) && lngLat.length === 2) {
      setSelectedCoords({ longitude: lngLat[0], latitude: lngLat[1] });
    }
  };

  const handleSearchSelect = (coords: Coordinates) => {
    setSelectedCoords(coords);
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

  const onSubmit = (data: PlaceFormValues) => {
    if (!selectedCoords) return;
    addSavedPlace({
      name: data.name.trim(),
      category: data.category,
      coordinates: selectedCoords,
      radiusMeters: data.radiusMeters,
      color: '#2DD4BF',
      notifyArrival: data.notifyArrival,
      notifyDeparture: data.notifyDeparture,
      monitoredPartnerId: partner.id,
    });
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
              fontFamily: fontForLang(language, 'bold'),
              textAlign: isRtl ? 'right' : 'left',
            },
          ]}
        >
          {isRtl ? 'مکان ذخیره جدید' : 'New Saved Place'}
        </Text>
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
            biasCoords={selectedCoords ?? (hasSelfLoc ? selfLocation.coordinates : null)}
            onSelectLocation={handleSearchSelect}
            onFocusChange={() => setMapInteracting(false)}
          />
        </View>

        {/* Visual Geofence Radius Preview */}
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
          {styleUrl ? (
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
                center: selectedCoords
                  ? [selectedCoords.longitude, selectedCoords.latitude]
                  : [0, 20],
                zoom: selectedCoords ? 14.5 : 1.5,
              }}
            />
            {previewCircle ? (
              <GeoJSONSource id="preview-geofence" data={previewCircle}>
                <Layer
                  id="preview-fill"
                  type="fill"
                  paint={{
                    'fill-color': theme.colors.primaryAccent,
                    'fill-opacity': 0.18,
                  }}
                />
                <Layer
                  id="preview-line"
                  type="line"
                  paint={{
                    'line-color': theme.colors.primaryAccent,
                    'line-width': 2,
                  }}
                />
              </GeoJSONSource>
            ) : null}
            {selectedCoords ? (
              <Marker
                id="new-place-pin"
                lngLat={[selectedCoords.longitude, selectedCoords.latitude]}
              >
                <View
                  style={{
                    width: 14,
                    height: 14,
                    borderRadius: 7,
                    borderWidth: 2,
                    borderColor: '#FFFFFF',
                    backgroundColor: theme.colors.primaryAccent,
                  }}
                />
              </Marker>
            ) : null}
          </Map>
          ) : null}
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
              {isRtl ? 'برای انتخاب موقعیت روی نقشه ضربه بزنید' : 'Tap map to select location'}
            </Text>
          </View>
          </View>
          <Pressable
            onPress={() => setMapMaximized((m) => !m)}
            style={{
              position: 'absolute',
              right: 10,
              top: 10,
              width: 36,
              height: 36,
              borderRadius: 11,
              borderWidth: 1,
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 31,
            }}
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
          <Controller
            control={control}
            name="name"
            render={({ field: { onChange, value } }) => (
              <TextInput
                value={value}
                onChangeText={(text) => {
                  onChange(text);
                  const nextCat = resolveCategoryOnNameType({
                    currentCategory: watch('category'),
                    iconManuallyPicked,
                  });
                  if (nextCat !== watch('category')) {
                    setValue('category', nextCat);
                  }
                }}
                autoCapitalize="words"
                placeholder={isRtl ? 'مثلاً: خانه، محل کار، دانشگاه' : 'e.g., Home, Studio, Library'}
                placeholderTextColor={theme.colors.muted}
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
            )}
          />
          {errors.name ? (
            <Text
              style={{
                color: theme.colors.danger,
                fontSize: 12,
                marginTop: 4,
                textAlign: isRtl ? 'right' : 'left',
                fontFamily: fontForLang(language, 'regular'),
              }}
            >
              {isRtl ? 'نام مکان را وارد کنید (حداقل ۲ حرف)' : errors.name.message}
            </Text>
          ) : null}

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
          <Controller
            control={control}
            name="category"
            render={({ field: { onChange, value } }) => (
              <PlaceIconPicker
                language={language}
                value={value}
                onSelect={(selectedCategory) => {
                  setIconManuallyPicked(true);
                  const resolved = resolvePlaceIconTap({
                    selectedCategory,
                    currentName: watch('name'),
                    language,
                  });
                  onChange(resolved.category);
                  if (resolved.nextName !== null) {
                    setValue('name', resolved.nextName, { shouldValidate: true });
                  }
                }}
              />
            )}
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
            {isRtl ? `شعاع محدوده: ${radius} متر` : `Geofence Radius: ${radius}m`}
          </Text>
          <View style={styles.radiusRow}>
            <Pressable
              onPress={() => setValue('radiusMeters', Math.max(75, radius - 25))}
              style={[
                styles.radBtn,
                { backgroundColor: theme.colors.elevatedSurface },
              ]}
            >
              <Minus size={16} color={theme.colors.primaryText} />
            </Pressable>
            <Text
              style={[
                styles.radVal,
                {
                  color: theme.colors.primaryText,
                  fontFamily: fontForLang(language, 'semibold'),
                },
              ]}
            >
              {isRtl ? `${radius} متر` : `${radius} meters`}
            </Text>
            <Pressable
              onPress={() => setValue('radiusMeters', Math.min(1000, radius + 25))}
              style={[
                styles.radBtn,
                { backgroundColor: theme.colors.elevatedSurface },
              ]}
            >
              <Plus size={16} color={theme.colors.primaryText} />
            </Pressable>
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
            <Controller
              control={control}
              name="notifyArrival"
              render={({ field: { onChange, value } }) => (
                <Switch value={value} onValueChange={onChange} />
              )}
            />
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
            <Controller
              control={control}
              name="notifyDeparture"
              render={({ field: { onChange, value } }) => (
                <Switch value={value} onValueChange={onChange} />
              )}
            />
          </View>
        </SurfaceCard>

        <Pressable
          onPress={() => handleSubmit(onSubmit)()}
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
            {isRtl ? 'ذخیره مکان' : 'Save Place'}
          </Text>
        </Pressable>
      </ScrollView>
      </KeyboardAvoidingView>

      <Modal
        visible={mapMaximized}
        animationType="fade"
        onRequestClose={() => setMapMaximized(false)}
      >
        <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
          {styleUrl ? (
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
                center: selectedCoords
                  ? [selectedCoords.longitude, selectedCoords.latitude]
                  : [0, 20],
                zoom: selectedCoords ? 15 : 1.5,
              }}
            />
            {previewCircle ? (
              <GeoJSONSource id="preview-geofence-full" data={previewCircle}>
                <Layer
                  id="preview-fill-full"
                  type="fill"
                  paint={{
                    'fill-color': theme.colors.primaryAccent,
                    'fill-opacity': 0.2,
                  }}
                />
                <Layer
                  id="preview-line-full"
                  type="line"
                  paint={{
                    'line-color': theme.colors.primaryAccent,
                    'line-width': 2.2,
                  }}
                />
              </GeoJSONSource>
            ) : null}
            {selectedCoords ? (
              <Marker
                id="new-place-pin-full"
                lngLat={[selectedCoords.longitude, selectedCoords.latitude]}
              >
                <View
                  style={{
                    width: 16,
                    height: 16,
                    borderRadius: 8,
                    borderWidth: 2,
                    borderColor: '#FFFFFF',
                    backgroundColor: theme.colors.primaryAccent,
                  }}
                />
              </Marker>
            ) : null}
          </Map>
          ) : null}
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
              biasCoords={selectedCoords ?? (hasSelfLoc ? selfLocation.coordinates : null)}
              onSelectLocation={handleSearchSelect}
            />
          </View>
          <Pressable
            onPress={() => setMapMaximized(false)}
            style={{
              position: 'absolute',
              right: 14,
              top: insets.top + 12,
              width: 40,
              height: 40,
              borderRadius: 12,
              borderWidth: 1,
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 31,
            }}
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
  mapPreview: { height: 180, overflow: 'hidden', borderWidth: 1 },
  label: { fontSize: 12, fontWeight: '600', marginBottom: 6 },
  input: { borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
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
  saveBtnText: { color: '#101418', fontWeight: '700', fontSize: 15 },
});

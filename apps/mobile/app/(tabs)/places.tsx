import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Bell, BellOff, ChevronRight, Lock, MapPin, Plus } from 'lucide-react-native';
import { useTheme } from '../../src/theme/ThemeProvider';
import { useAppStore } from '../../src/stores/useAppStore';
import { SnappyPressable } from '../../src/components/SnappyPressable';
import { PlaceIllustration } from '../../src/components/PlaceIllustration';
import { StaticPlaceMapPreview } from '../../src/components/StaticPlaceMapPreview';
import { formatDistance } from '../../src/utils/format';
import { hasUsableLocation, haversineDistanceMeters } from '../../src/features/location-intelligence/quality';
import {
  fontForLang,
  getTranslations,
  translatePlaceCategory,
} from '../../src/i18n/translations';

export default function PlacesScreen() {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const savedPlaces = useAppStore((s) => s.savedPlaces);
  const partner = useAppStore((s) => s.partner);
  const isPaired = useAppStore((s) => s.isPaired);
  const language = useAppStore((s) => s.language);
  const t = getTranslations(language);
  const isFa = language === 'fa';
  const hasPartnerLoc = isPaired && hasUsableLocation(partner.location);

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: theme.colors.background, paddingTop: insets.top + 8 },
      ]}
    >
      {/* Header */}
      <View style={[styles.header, isFa && { flexDirection: 'row-reverse' }]}>
        <View style={{ flex: 1 }}>
          <View style={[styles.titleRow, isFa && { flexDirection: 'row-reverse' }]}>
            <Text
              style={[
                styles.title,
                {
                  color: theme.colors.primaryText,
                  fontFamily: fontForLang(language, 'bold'),
                },
              ]}
            >
              {t.places.title}
            </Text>
            <View
              style={[
                styles.countBadge,
                { backgroundColor: theme.colors.elevatedSurface },
              ]}
            >
              <Text style={{ color: theme.colors.secondaryText, fontSize: 12, fontWeight: '700' }}>
                {savedPlaces.length}
              </Text>
            </View>
          </View>
          <Text
            style={[
              styles.subtitle,
              {
                color: theme.colors.secondaryText,
                fontFamily: fontForLang(language, 'regular'),
                textAlign: isFa ? 'right' : 'left',
              },
            ]}
          >
            {isFa ? 'مکان‌های ذخیره و محدوده‌های خصوصی روی نقشه' : 'Saved spots with live arrival & departure alerts'}
          </Text>
        </View>
        <SnappyPressable
          onPress={() => router.push('/place/new')}
          style={[
            styles.addBtn,
            {
              backgroundColor: theme.colors.primaryAccent,
              borderRadius: theme.radii.pill,
            },
          ]}
        >
          <Plus size={16} color="#13111C" />
          <Text style={styles.addBtnText}>{t.places.add}</Text>
        </SnappyPressable>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Privacy Strip */}
        <View
          style={[
            styles.privacyBanner,
            isFa && { flexDirection: 'row-reverse' },
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
              borderRadius: theme.radii.card,
            },
          ]}
        >
          <Lock size={14} color={theme.colors.champagne} />
          <Text
            style={{
              color: theme.colors.secondaryText,
              fontSize: 12,
              flex: 1,
              textAlign: isFa ? 'right' : 'left',
              fontFamily: fontForLang(language, 'regular'),
            }}
          >
            {t.places.privacyNote}
          </Text>
        </View>

        {savedPlaces.length === 0 ? (
          <View
            style={[
              styles.emptyCard,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
                borderRadius: theme.radii.cardLg,
              },
            ]}
          >
            <View style={[styles.emptyIconWrap, { backgroundColor: theme.colors.accentSubtle }]}>
              <MapPin size={26} color={theme.colors.primaryAccent} />
            </View>
            <Text
              style={{
                color: theme.colors.primaryText,
                fontSize: 16,
                fontFamily: fontForLang(language, 'bold'),
                textAlign: 'center',
              }}
            >
              {isFa ? 'هنوز مکانی ذخیره نشده' : 'No saved places yet'}
            </Text>
            <Text
              style={{
                color: theme.colors.secondaryText,
                fontSize: 13,
                lineHeight: 20,
                textAlign: 'center',
                maxWidth: 260,
                fontFamily: fontForLang(language, 'regular'),
              }}
            >
              {isFa
                ? 'خانه، محل کار یا کافه محبوب را اضافه کنید تا هنگام ورود یا خروج همسفر مطلع شوید.'
                : 'Add home, work, or favorite spots to get instant arrival and departure alerts.'}
            </Text>
            <SnappyPressable
              onPress={() => router.push('/place/new')}
              style={[
                styles.emptyCta,
                { backgroundColor: theme.colors.primaryAccent, borderRadius: theme.radii.pill },
              ]}
            >
              <Plus size={16} color="#13111C" />
              <Text style={styles.addBtnText}>
                {isFa ? 'افزودن اولین مکان' : 'Add your first place'}
              </Text>
            </SnappyPressable>
          </View>
        ) : (
          savedPlaces.map((place) => {
            const alertsActive = place.notifyArrival || place.notifyDeparture;
            const distM = hasPartnerLoc
              ? haversineDistanceMeters(partner.location.coordinates, place.coordinates)
              : null;
            const insideNow = distM !== null && distM <= place.radiusMeters;
            return (
              <SnappyPressable
                key={place.id}
                onPress={() => router.push(`/place/${place.id}`)}
                style={[
                  styles.placeCard,
                  {
                    backgroundColor: theme.colors.surface,
                    borderColor: theme.colors.border,
                    borderRadius: theme.radii.cardLg,
                  },
                ]}
              >
                {/* Live Raster Map Preview with accurate geofence circle */}
                <View style={styles.previewWrap}>
                  <StaticPlaceMapPreview
                    coordinates={place.coordinates}
                    radiusMeters={place.radiusMeters}
                    color={place.color || theme.colors.primaryAccent}
                    height={132}
                  />
                  {/* Floating category & distance badges */}
                  <View
                    style={[
                      styles.previewBadgeLeft,
                      { backgroundColor: 'rgba(19, 17, 28, 0.84)', borderColor: 'rgba(255,255,255,0.14)' },
                    ]}
                  >
                    <PlaceIllustration category={place.category} size={18} />
                    <Text style={{ color: '#F6F2F4', fontSize: 11.5, fontWeight: '600' }}>
                      {translatePlaceCategory(place.category, language)}
                    </Text>
                  </View>

                  {distM !== null ? (
                    <View
                      style={[
                        styles.previewBadgeRight,
                        {
                          backgroundColor: insideNow
                            ? 'rgba(114, 214, 176, 0.9)'
                            : 'rgba(19, 17, 28, 0.84)',
                        },
                      ]}
                    >
                      <Text
                        style={{
                          color: insideNow ? '#13111C' : '#F6F2F4',
                          fontSize: 11,
                          fontWeight: '700',
                        }}
                      >
                        {insideNow
                          ? isFa
                            ? `${partner.name} اینجاست`
                            : `${partner.name} is here`
                          : isFa
                            ? `${formatDistance(distM, language)}`
                            : `${formatDistance(distM, language)} away`}
                      </Text>
                    </View>
                  ) : null}
                </View>

                {/* Card Footer */}
                <View style={[styles.cardBody, isFa && { flexDirection: 'row-reverse' }]}>
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.placeName,
                        {
                          color: theme.colors.primaryText,
                          fontFamily: fontForLang(language, 'bold'),
                          textAlign: isFa ? 'right' : 'left',
                        },
                      ]}
                    >
                      {place.name}
                    </Text>
                    <View style={[styles.metaRow, isFa && { flexDirection: 'row-reverse' }]}>
                      {alertsActive ? (
                        <Bell size={12} color={theme.colors.success} />
                      ) : (
                        <BellOff size={12} color={theme.colors.muted} />
                      )}
                      <Text style={{ color: theme.colors.secondaryText, fontSize: 12 }}>
                        {isFa
                          ? `شعاع ${place.radiusMeters} متر • ${alertsActive ? `${place.notifyArrival ? 'ورود' : ''}${place.notifyArrival && place.notifyDeparture ? ' و ' : ''}${place.notifyDeparture ? 'خروج' : ''}` : 'بی‌صدا'}`
                          : `${place.radiusMeters}m zone • ${
                              alertsActive
                                ? [
                                    place.notifyArrival ? 'Arrival' : '',
                                    place.notifyDeparture ? 'Departure' : '',
                                  ]
                                    .filter(Boolean)
                                    .join(' & ')
                                : 'Silent'
                            }`}
                      </Text>
                    </View>
                  </View>
                  <View
                    style={[
                      styles.editChevron,
                      { backgroundColor: theme.colors.elevatedSurface },
                    ]}
                  >
                    <ChevronRight size={16} color={theme.colors.primaryText} />
                  </View>
                </View>
              </SnappyPressable>
            );
          })
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontSize: 23, lineHeight: 29 },
  countBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  subtitle: { fontSize: 12.5, marginTop: 2 },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  addBtnText: { color: '#13111C', fontWeight: '700', fontSize: 13 },
  scrollContent: { padding: 16, gap: 14, paddingBottom: 120 },
  privacyBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderWidth: 1,
  },
  emptyCard: {
    alignItems: 'center',
    paddingVertical: 32,
    paddingHorizontal: 20,
    borderWidth: 1,
    gap: 10,
  },
  emptyIconWrap: {
    width: 60,
    height: 60,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyCta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 18,
    paddingVertical: 11,
    marginTop: 6,
  },
  placeCard: {
    overflow: 'hidden',
    borderWidth: 1,
  },
  previewWrap: {
    position: 'relative',
  },
  previewBadgeLeft: {
    position: 'absolute',
    left: 10,
    top: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  previewBadgeRight: {
    position: 'absolute',
    right: 10,
    top: 10,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  cardBody: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  placeName: { fontSize: 16.5 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  editChevron: {
    width: 32,
    height: 32,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

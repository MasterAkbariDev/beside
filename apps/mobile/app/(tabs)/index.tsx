import React from 'react';
import { StyleSheet, View } from 'react-native';
import { PairMapView } from '../../src/features/map/PairMapView';
import { PartnerInfoSheet } from '../../src/features/map/PartnerInfoSheet';
import { usePartnerActivityViewing } from '../../src/features/tracking/usePartnerActivityViewing';

export default function MapScreen() {
  usePartnerActivityViewing();
  return (
    <View style={styles.container}>
      <PairMapView />
      <PartnerInfoSheet />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
});

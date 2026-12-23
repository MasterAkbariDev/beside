import React from 'react';
import { Tabs } from 'expo-router';
import { CustomTabBar } from '../../src/components/CustomTabBar';

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{ headerShown: false }}
      tabBar={(props) => <CustomTabBar {...props} />}
    >
      <Tabs.Screen name="index" options={{ title: 'Map' }} />
      <Tabs.Screen name="chat" options={{ title: 'Chat' }} />
      <Tabs.Screen name="history" options={{ title: 'History' }} />
      <Tabs.Screen name="places" options={{ title: 'Places' }} />
      <Tabs.Screen name="hub" options={{ title: 'Hub' }} />
      {/* Kept as a full route, reached cleanly from History & Hub so the tab bar stays roomy (5 tabs) */}
      <Tabs.Screen name="sleep" options={{ title: 'Sleep', href: null }} />
    </Tabs>
  );
}

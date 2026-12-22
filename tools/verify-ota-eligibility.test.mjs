import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyFile, evaluateChanges } from './verify-ota-eligibility.mjs';

test('pure JS/TS screen and store edits are OTA eligible', () => {
  const report = evaluateChanges([
    'apps/mobile/app/(tabs)/chat.tsx',
    'apps/mobile/src/stores/useAppStore.ts',
    'apps/mobile/src/components/PlaceOptions.tsx',
  ]);
  assert.equal(report.recommendation, 'OTA_ELIGIBLE');
  assert.equal(report.requiresApk, false);
  assert.equal(report.counts.otaEligible, 3);
  assert.equal(report.counts.apkRequired, 0);
});

test('Android Kotlin/XML/Gradle changes require a clean APK', () => {
  const report = evaluateChanges([
    'apps/mobile/app/(tabs)/index.tsx',
    'apps/mobile/android/app/src/main/java/com/beside/app/tracking/BesideLocationService.kt',
  ]);
  assert.equal(report.recommendation, 'APK_REQUIRED');
  assert.equal(report.requiresApk, true);
  assert.equal(report.counts.apkRequired, 1);
  assert.equal(report.counts.otaEligible, 1);
});

test('app icon and splash changes require a clean APK', () => {
  assert.equal(classifyFile('apps/mobile/assets/icon.png').verdict, 'APK_REQUIRED');
  assert.equal(classifyFile('apps/mobile/assets/splash-icon.png').verdict, 'APK_REQUIRED');
  assert.equal(classifyFile('apps/mobile/assets/adaptive-icon.png').verdict, 'APK_REQUIRED');
});

test('Expo config and plugin changes require a clean APK', () => {
  const report = evaluateChanges([
    'apps/mobile/app.json',
    'apps/mobile/plugins/withBesideBackgroundFixes.js',
  ]);
  assert.equal(report.recommendation, 'APK_REQUIRED');
  assert.equal(report.requiresApk, true);
  assert.equal(report.counts.apkRequired, 2);
});

test('package.json runtime dependency change requires APK, dev/script change warns', () => {
  const depChange = evaluateChanges(['apps/mobile/package.json'], { packageDepsChanged: true });
  assert.equal(depChange.recommendation, 'APK_REQUIRED');
  assert.equal(depChange.requiresApk, true);

  const scriptChange = evaluateChanges(['apps/mobile/package.json'], { packageDepsChanged: false });
  assert.equal(scriptChange.recommendation, 'OTA_WITH_CAUTION');
  assert.equal(scriptChange.requiresApk, false);
});

test('nativeBridge.ts change triggers OTA_WITH_CAUTION warning', () => {
  const report = evaluateChanges(['apps/mobile/src/features/tracking/providers/nativeBridge.ts']);
  assert.equal(report.recommendation, 'OTA_WITH_CAUTION');
  assert.equal(report.requiresApk, false);
  assert.equal(report.counts.caution, 1);
});

test('server, admin, web, docs, and tests require no mobile release', () => {
  const report = evaluateChanges([
    'apps/server/internal/transport/router.go',
    'apps/admin/src/pages/VersionsPage.tsx',
    'apps/web/index.html',
    'docs/deployment.md',
    'apps/mobile/__tests__/store.test.ts',
  ]);
  assert.equal(report.recommendation, 'NO_MOBILE_CHANGES');
  assert.equal(report.requiresApk, false);
  assert.equal(report.counts.nonMobile, 5);
});

test('mixed server + mobile JS changes are OTA_ELIGIBLE', () => {
  const report = evaluateChanges([
    'apps/server/internal/transport/admin_api.go',
    'apps/mobile/app/place/new.tsx',
  ]);
  assert.equal(report.recommendation, 'OTA_ELIGIBLE');
  assert.equal(report.requiresApk, false);
});

test('Windows backslash paths are normalized properly', () => {
  const res = classifyFile('apps\\mobile\\android\\app\\build.gradle');
  assert.equal(res.verdict, 'APK_REQUIRED');
});

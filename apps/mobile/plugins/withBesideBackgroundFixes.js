const fs = require('fs');
const path = require('path');
const { withDangerousMod } = require('expo/config-plugins');
const { applyRealtimeTracking } = require('./withRealtimeTrackingChanges');

const snippets = path.join(__dirname, 'android');

function replaceSection(source, start, end, replacement) {
  const first = source.indexOf(start);
  const last = source.indexOf(end, first + start.length);
  if (first < 0 || last < 0) throw new Error(`Cannot find native section ${start}`);
  return source.slice(0, first) + replacement + source.slice(last);
}

function applyNativeUpdates(androidRoot) {
  const tracking = path.join(androidRoot, 'app/src/main/java/com/beside/app/tracking');
  const serviceFile = path.join(tracking, 'BesideLocationService.kt');
  const prefsFile = path.join(tracking, 'BesideBackgroundPrefs.kt');
  if (!fs.existsSync(serviceFile) || !fs.existsSync(prefsFile)) {
    throw new Error('Beside background fixes require the customized Beside Android project.');
  }
  const read = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const otaFile = path.join(tracking, 'BesideOtaManager.kt');
  let ota = read(otaFile);
  if (ota.includes('  fun getRuntimeVersion(): String {')) ota = replaceSection(ota, '  fun getRuntimeVersion(): String {', '  /** Returns ONLY',
    `  fun getRuntimeVersion(): String =
    "\${BuildConfig.VERSION_NAME}-native.\${BuildConfig.VERSION_CODE}"

`);
  ota = ota.replace('private var loadedVersion: String = getRuntimeVersion()', 'private var loadedVersion: String = BuildConfig.VERSION_NAME')
    .replaceAll('loadedVersion = currentRuntime', 'loadedVersion = BuildConfig.VERSION_NAME')
    .replace('prefs.getString(KEY_STORED_VERSION, currentRuntime) ?: currentRuntime',
      'prefs.getString(KEY_STORED_VERSION, BuildConfig.VERSION_NAME) ?: BuildConfig.VERSION_NAME');
  fs.writeFileSync(otaFile, ota);
  let service = read(serviceFile);
  const oldCall = 'context, pName, pLat, pLon, isFa\n';
  const newCall = 'context, pName, pLat, pLon, isFa, item\n';
  if (service.includes(oldCall)) service = service.replace(oldCall, newCall);
  else if (!service.includes(newCall)) throw new Error('Cannot locate partner place evaluation call.');
  service = replaceSection(service, '    private fun evaluateAndNotifyPartnerPlace(',
    '    private fun uploadSleepSession(', read(path.join(snippets, 'partner-place-evaluation.kt.txt')));
  service = replaceSection(service, '    @SuppressLint("MissingPermission")\n    private fun getBestLastKnownLocation(',
    '    private fun refreshAccessToken(', read(path.join(snippets, 'background-location.kt.txt')));
  service = applyRealtimeTracking(tracking, service);
  fs.writeFileSync(serviceFile, service);

  let prefs = read(prefsFile);
  const foregroundStart = prefs.includes('  private var lastForegroundQueryMs = 0L')
    ? '  private var lastForegroundQueryMs = 0L'
    : '  fun readForegroundAppName(context: Context): String {';
  prefs = replaceSection(prefs, foregroundStart,
    '\n}', read(path.join(snippets, 'foreground-app.kt.txt')));
  fs.writeFileSync(prefsFile, prefs);

  const stringsFile = path.join(androidRoot, 'app/src/main/res/values/strings.xml');
  let strings = read(stringsFile);
  const style = /<string name="expo_system_ui_user_interface_style"[^>]*>[^<]*<\/string>/;
  const entry = '<string name="expo_system_ui_user_interface_style" translatable="false">automatic</string>';
  strings = style.test(strings) ? strings.replace(style, entry) : strings.replace('</resources>', `  ${entry}\n</resources>`);
  fs.writeFileSync(stringsFile, strings);

  // Keep build.gradle version/code aligned only when explicitly requested via BESIDE_SYNC_NATIVE_VERSION=1
  // so OTA bumps in app.json do not accidentally break native runtimeVersion matching.
  const config = require('../app.json').expo;
  if (process.env.BESIDE_SYNC_NATIVE_VERSION === '1') {
    const gradleFile = path.join(androidRoot, 'app/build.gradle');
    const gradle = read(gradleFile)
      .replace(/(versionCode\s+)\d+/, (_, prefix) => `${prefix}${config.android.versionCode}`)
      .replace(/(versionName\s+)"[^"]+"/, (_, prefix) => `${prefix}"${config.version}"`);
    fs.writeFileSync(gradleFile, gradle);
  }
}

function withBesideBackgroundFixes(config) {
  return withDangerousMod(config, ['android', async (mod) => {
    applyNativeUpdates(mod.modRequest.platformProjectRoot);
    return mod;
  }]);
}

module.exports = withBesideBackgroundFixes;
module.exports.applyNativeUpdates = applyNativeUpdates;

#!/usr/bin/env node
/**
 * Beside — OTA vs Clean APK Eligibility Verifier
 *
 * Inspects changed files and reports whether your changes can safely ship as
 * a JavaScript OTA bundle or require a clean native Android APK build.
 *
 * Usage:
 *   node tools/verify-ota-eligibility.mjs                 # Check working tree vs HEAD
 *   node tools/verify-ota-eligibility.mjs --since 7eb71c5 # Check changes since commit/tag
 *   node tools/verify-ota-eligibility.mjs --files path1 path2
 *   node tools/verify-ota-eligibility.mjs --json
 *
 * Exit codes:
 *   0 = OTA_ELIGIBLE or NON_MOBILE (no clean APK required)
 *   2 = APK_REQUIRED (native shell/runtime/resource/dependency change detected)
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PURE_JS_ASSET_EXTS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json', '.css']);
const BUNDLED_IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.ttf', '.otf']);

/**
 * Normalizes a repository-relative path to POSIX forward slashes.
 */
function norm(filePath) {
  return String(filePath || '').replace(/\\/g, '/').replace(/^\.\//, '');
}

/**
 * Inspects a single file path and classifies its OTA impact.
 * Returns { file, verdict: 'APK_REQUIRED' | 'OTA_CAUTION' | 'OTA_ELIGIBLE' | 'NON_MOBILE', reason }.
 */
export function classifyFile(rawFile, options = {}) {
  const file = norm(rawFile);
  if (!file) {
    return { file, verdict: 'NON_MOBILE', reason: 'Empty path ignored' };
  }

  // Non-mobile areas (never require an Android APK)
  if (
    file.startsWith('apps/server/') ||
    file.startsWith('apps/admin/') ||
    file.startsWith('apps/web/') ||
    file.startsWith('docs/') ||
    file.startsWith('deploy/') ||
    file.startsWith('tools/') ||
    file.startsWith('.agents/') ||
    file === 'AGENTS.md' ||
    file === 'README.md' ||
    file === '.gitignore' ||
    /\.(rar|zip|7z|log|db|apk)$/i.test(file)
  ) {
    return { file, verdict: 'NON_MOBILE', reason: 'Server, web, admin, tool, archive, or documentation file' };
  }

  // Definitely require a clean APK
  if (file.startsWith('apps/mobile/android/')) {
    return { file, verdict: 'APK_REQUIRED', reason: 'Native Android Kotlin/Java/Gradle/manifest/resource change' };
  }
  if (file.startsWith('apps/mobile/ios/')) {
    return { file, verdict: 'APK_REQUIRED', reason: 'Native iOS project change' };
  }
  if (file.startsWith('apps/mobile/plugins/')) {
    return { file, verdict: 'APK_REQUIRED', reason: 'Expo config plugin or native template change' };
  }
  if (/^apps\/mobile\/app\.(json|config\.(js|ts|mjs|cjs))$/.test(file)) {
    return { file, verdict: 'APK_REQUIRED', reason: 'App config (permissions, version, icons, splash, or plugins) changed' };
  }
  if (file === 'apps/mobile/babel.config.js' || file === 'apps/mobile/metro.config.js') {
    return { file, verdict: 'APK_REQUIRED', reason: 'Bundler/compiler config changed; verify clean rebuild' };
  }

  // Mobile package dependencies
  if (file === 'apps/mobile/package.json') {
    if (options.packageDepsChanged === true) {
      return { file, verdict: 'APK_REQUIRED', reason: 'Runtime dependency added, removed, or changed in package.json' };
    }
    if (options.packageDepsChanged === false) {
      return { file, verdict: 'OTA_CAUTION', reason: 'Only scripts/devDependencies/metadata changed in package.json' };
    }
    return { file, verdict: 'APK_REQUIRED', reason: 'package.json changed (may alter native modules)' };
  }
  if (file === 'apps/mobile/package-lock.json') {
    if (options.packageDepsChanged === true) {
      return { file, verdict: 'APK_REQUIRED', reason: 'Lockfile changed alongside runtime dependencies' };
    }
    return { file, verdict: 'OTA_CAUTION', reason: 'Lockfile changed; verify no native package version shifted' };
  }

  // Native bridge contract files — JS-only edits can OTA, but signature changes break older APKs
  if (
    file === 'apps/mobile/src/features/tracking/providers/nativeBridge.ts' ||
    file === 'apps/mobile/src/features/tracking/providers/iosNativeContract.ts' ||
    file === 'apps/mobile/src/features/geofencing/nativeGeofencing.ts'
  ) {
    return {
      file,
      verdict: 'OTA_CAUTION',
      reason: 'Touches JS↔Native bridge contract; safe for OTA only if Kotlin method signatures did not change',
    };
  }

  // Mobile assets (app icons, splash screens, fonts require APK)
  if (file.startsWith('apps/mobile/assets/')) {
    const ext = path.extname(file).toLowerCase();
    if (/icon|splash|adaptive|favicon/.test(file.toLowerCase())) {
      return { file, verdict: 'APK_REQUIRED', reason: 'App icon or splash asset changed (compiled into APK resources)' };
    }
    if (BUNDLED_IMAGE_EXTS.has(ext)) {
      return { file, verdict: 'OTA_CAUTION', reason: 'Bundled asset changed; verify it is loaded via JS require() rather than native res/' };
    }
    return { file, verdict: 'OTA_CAUTION', reason: 'Mobile asset changed; confirm native packaging is not required' };
  }

  // Standard JS/TS/screen/component changes inside apps/mobile
  if (file.startsWith('apps/mobile/app/') || file.startsWith('apps/mobile/src/')) {
    const ext = path.extname(file).toLowerCase();
    if (PURE_JS_ASSET_EXTS.has(ext)) {
      return { file, verdict: 'OTA_ELIGIBLE', reason: 'Pure JS/TS/UI/logic change compatible with OTA' };
    }
    return { file, verdict: 'OTA_CAUTION', reason: `Unexpected file extension (${ext || 'none'}) inside mobile source` };
  }

  if (file.startsWith('apps/mobile/__tests__/')) {
    return { file, verdict: 'NON_MOBILE', reason: 'Mobile test file (not shipped in bundle)' };
  }

  return { file, verdict: 'OTA_CAUTION', reason: 'Unclassified path; review manually before publishing OTA' };
}

/**
 * Checks whether runtime `dependencies` inside apps/mobile/package.json changed relative to `baseRef`.
 * Returns true/false when readable, or null when comparison is unavailable.
 */
function detectPackageDepsChanged(repoRoot, baseRef) {
  const pkgRel = 'apps/mobile/package.json';
  try {
    const prevRaw = execFileSync('git', ['show', `${baseRef}:${pkgRel}`], {
      cwd: repoRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const currPath = path.join(repoRoot, pkgRel);
    if (!fs.existsSync(currPath)) return true;
    const currRaw = fs.readFileSync(currPath, 'utf8');
    const prevDeps = JSON.stringify(JSON.parse(prevRaw).dependencies || {});
    const currDeps = JSON.stringify(JSON.parse(currRaw).dependencies || {});
    return prevDeps !== currDeps;
  } catch {
    return null;
  }
}

/**
 * Evaluates a list of changed file paths and produces an overall report.
 */
export function evaluateChanges(files, options = {}) {
  const results = files
    .map((f) => classifyFile(f, options))
    .filter((r) => r.file);

  const apkFiles = results.filter((r) => r.verdict === 'APK_REQUIRED');
  const cautionFiles = results.filter((r) => r.verdict === 'OTA_CAUTION');
  const otaFiles = results.filter((r) => r.verdict === 'OTA_ELIGIBLE');
  const nonMobileFiles = results.filter((r) => r.verdict === 'NON_MOBILE');

  let recommendation = 'NO_MOBILE_CHANGES';
  let summary = 'No mobile app changes detected — no OTA or APK release needed.';
  let requiresApk = false;

  if (apkFiles.length > 0) {
    recommendation = 'APK_REQUIRED';
    requiresApk = true;
    summary = `Clean APK REQUIRED: ${apkFiles.length} change(s) affect native code, config, assets, or runtime dependencies.`;
  } else if (otaFiles.length > 0 || cautionFiles.length > 0) {
    recommendation = cautionFiles.length > 0 ? 'OTA_WITH_CAUTION' : 'OTA_ELIGIBLE';
    summary =
      cautionFiles.length > 0
        ? `OTA likely possible, but review ${cautionFiles.length} caution file(s) before publishing.`
        : `Safe for OTA: all ${otaFiles.length} mobile change(s) are pure JS/TS/UI.`;
  }

  return {
    recommendation,
    requiresApk,
    summary,
    counts: {
      total: results.length,
      apkRequired: apkFiles.length,
      caution: cautionFiles.length,
      otaEligible: otaFiles.length,
      nonMobile: nonMobileFiles.length,
    },
    files: results,
  };
}

function getChangedFilesFromGit(repoRoot, sinceRef) {
  const files = new Set();
  const addLines = (out) => {
    for (const line of out.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed) files.add(trimmed);
    }
  };

  if (sinceRef) {
    addLines(
      execFileSync('git', ['diff', '--name-only', `${sinceRef}...HEAD`], {
        cwd: repoRoot,
        encoding: 'utf8',
      }),
    );
  }
  addLines(
    execFileSync('git', ['diff', '--name-only', 'HEAD'], {
      cwd: repoRoot,
      encoding: 'utf8',
    }),
  );
  addLines(
    execFileSync('git', ['ls-files', '--others', '--exclude-standard'], {
      cwd: repoRoot,
      encoding: 'utf8',
    }),
  );
  return [...files].sort();
}

function readNextVersionHints(repoRoot) {
  try {
    const appJson = JSON.parse(fs.readFileSync(path.join(repoRoot, 'apps/mobile/app.json'), 'utf8'));
    const version = appJson?.expo?.version || '1.0.0';
    const versionCode = appJson?.expo?.android?.versionCode || 0;
    const runtimeVersion = versionCode > 0 ? `${version}-native.${versionCode}` : version;
    return { version, versionCode, runtimeVersion };
  } catch {
    return null;
  }
}

function parseArgs(argv) {
  const args = { since: null, files: null, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') {
      args.json = true;
    } else if (a === '--since' && argv[i + 1]) {
      args.since = argv[++i];
    } else if (a === '--files') {
      args.files = argv.slice(i + 1).filter((x) => !x.startsWith('--'));
      break;
    }
  }
  return args;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const repoRoot = path.resolve(scriptDir, '..');

  const baseRef = args.since || 'HEAD';
  const files = args.files ?? getChangedFilesFromGit(repoRoot, args.since);
  const packageDepsChanged = files.some((f) => norm(f) === 'apps/mobile/package.json' || norm(f) === 'apps/mobile/package-lock.json')
    ? detectPackageDepsChanged(repoRoot, baseRef)
    : null;

  const report = evaluateChanges(files, { packageDepsChanged });
  const hints = readNextVersionHints(repoRoot);

  if (args.json) {
    console.log(JSON.stringify({ ...report, currentApp: hints }, null, 2));
  } else {
    const icon =
      report.recommendation === 'APK_REQUIRED'
        ? '[APK REQUIRED]'
        : report.recommendation === 'OTA_WITH_CAUTION'
          ? '[OTA CAUTION]'
          : report.recommendation === 'OTA_ELIGIBLE'
            ? '[OTA SAFE]'
            : '[NO MOBILE CHANGES]';
    console.log(`\n${icon} ${report.summary}`);
    if (hints) {
      console.log(`Current APK config: v${hints.version} (code ${hints.versionCode}, runtime ${hints.runtimeVersion})`);
      if (report.requiresApk) {
        const parts = hints.version.split('.').map((n) => parseInt(n, 10) || 0);
        const nextVer = `${parts[0]}.${parts[1]}.${(parts[2] ?? 0) + 1}`;
        console.log(`Suggested next APK: v${nextVer} (code ${hints.versionCode + 1}, runtime ${nextVer}-native.${hints.versionCode + 1})`);
      } else if (report.recommendation !== 'NO_MOBILE_CHANGES') {
        console.log(`Suggested OTA version: ${hints.version}-ota.1 (auto-matched to runtime ${hints.runtimeVersion})`);
      }
    }
    if (report.files.length > 0) {
      console.log('');
      for (const r of report.files) {
        console.log(`  ${r.verdict.padEnd(13)} ${r.file} — ${r.reason}`);
      }
    }
    console.log('');
  }

  process.exit(report.requiresApk ? 2 : 0);
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isDirectRun) {
  main();
}

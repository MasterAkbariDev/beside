import { describe, expect, it } from 'vitest';
import {
  compareSemVer,
  formatBytes,
  formatEtaSeconds,
  formatSpeed,
} from '../src/utils/semver';

describe('In-app APK Updater Helpers', () => {
  it('compares semantic versions accurately', () => {
    expect(compareSemVer('1.0.3', '1.0.2')).toBeGreaterThan(0);
    expect(compareSemVer('1.1.0', '1.0.9')).toBeGreaterThan(0);
    expect(compareSemVer('1.0.2', '1.0.2')).toBe(0);
    expect(compareSemVer('1.0.1', '1.0.2')).toBeLessThan(0);
    expect(compareSemVer('2.0', '1.9.9')).toBeGreaterThan(0);
  });

  it('formats byte amounts, speeds, and ETAs cleanly', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe('2 KB');
    expect(formatBytes(14.2 * 1024 * 1024)).toBe('14.2 MB');
    expect(formatSpeed(2.5 * 1024 * 1024)).toBe('2.5 MB/s');
    expect(formatSpeed(0)).toBe('—');
    expect(formatEtaSeconds(-1)).toBe('Calculating…');
    expect(formatEtaSeconds(1)).toBe('Almost done');
    expect(formatEtaSeconds(12)).toBe('~12s left');
    expect(formatEtaSeconds(125)).toBe('~2m 5s left');
  });
});

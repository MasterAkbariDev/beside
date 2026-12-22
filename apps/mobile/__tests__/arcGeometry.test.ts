import { describe, expect, it } from 'vitest';
import {
  buildElevatedArc,
  samplePointAt,
} from '../src/features/journey-history/arcGeometry';

describe('arcGeometry', () => {
  it('builds an elevated air arc above the ground shadow line', () => {
    const origin = { latitude: 35.7, longitude: 51.3 };
    const dest = { latitude: 35.74, longitude: 51.4 };
    const arc = buildElevatedArc(origin, dest, 20);
    expect(arc).not.toBeNull();
    expect(arc!.airArc).toHaveLength(21);
    expect(arc!.groundShadow).toHaveLength(21);

    const midAir = arc!.airArc[10];
    const midGround = arc!.groundShadow[10];
    expect(midAir[1]).toBeGreaterThan(midGround[1]);
  });

  it('returns null for invalid coordinates', () => {
    expect(
      buildElevatedArc({ latitude: NaN, longitude: 0 }, { latitude: 10, longitude: 10 }),
    ).toBeNull();
  });

  it('samples endpoints accurately during replay', () => {
    const pts: [number, number][] = [
      [10, 20],
      [14, 28],
    ];
    expect(samplePointAt(pts, 0)).toEqual({ longitude: 10, latitude: 20 });
    expect(samplePointAt(pts, 0.5)).toEqual({ longitude: 12, latitude: 24 });
    expect(samplePointAt(pts, 1)).toEqual({ longitude: 14, latitude: 28 });
  });
});

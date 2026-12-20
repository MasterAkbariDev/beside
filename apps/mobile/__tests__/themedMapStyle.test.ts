import { describe, expect, it } from 'vitest';
import {
  harmonizeMapStyle,
  MapLibreStyleDoc,
} from '../src/features/map/themedMapStyle';

const SAMPLE_STYLE: MapLibreStyleDoc = {
  version: 8,
  layers: [
    { id: 'background', type: 'background', paint: { 'background-color': '#eee' } },
    { id: 'water', type: 'fill', paint: { 'fill-color': '#00f' } },
    { id: 'park', type: 'fill', paint: { 'fill-color': '#0f0' } },
    { id: 'road_primary', type: 'line', paint: { 'line-color': '#ff0' } },
    { id: 'road_minor', type: 'line', paint: { 'line-color': '#fff' } },
  ],
};

describe('Themed MapLibre Style Harmonizer', () => {
  it('harmonizes dark map layers to Twilight Indigo & Rose', () => {
    const dark = harmonizeMapStyle(SAMPLE_STYLE, 'dark');
    expect(dark.layers[0].paint?.['background-color']).toBe('#1F1B2C');
    expect(dark.layers[1].paint?.['fill-color']).toBe('#243B55');
    expect(dark.layers[2].paint?.['fill-color']).toBe('#233633');
    expect(dark.layers[3].paint?.['line-color']).toBe('#6B485A');
  });

  it('harmonizes light map layers to Ivory Rose', () => {
    const light = harmonizeMapStyle(SAMPLE_STYLE, 'light');
    expect(light.layers[0].paint?.['background-color']).toBe('#FAF7F8');
    expect(light.layers[1].paint?.['fill-color']).toBe('#A9CEE8');
    expect(light.layers[3].paint?.['line-color']).toBe('#F2B5C1');
  });
});

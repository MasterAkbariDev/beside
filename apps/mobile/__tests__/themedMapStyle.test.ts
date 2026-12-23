import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/database/client', () => ({
  getDatabase: vi.fn(async () => null),
}));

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
  it('harmonizes dark map layers to active preset palette', () => {
    const midnight = harmonizeMapStyle(SAMPLE_STYLE, 'dark', false, 'midnight');
    const love = harmonizeMapStyle(SAMPLE_STYLE, 'dark', false, 'love');
    const friends = harmonizeMapStyle(SAMPLE_STYLE, 'dark', false, 'friends');

    expect(midnight.layers[0].paint?.['background-color']).toMatch(/^#[0-9a-f]{6}$/i);
    expect(midnight.layers[3].paint?.['line-color']).not.toBe('#ff0');
    expect(love.layers[3].paint?.['line-color']).not.toBe(friends.layers[3].paint?.['line-color']);
  });

  it('harmonizes light map layers to soft preset tones', () => {
    const light = harmonizeMapStyle(SAMPLE_STYLE, 'light', false, 'midnight');
    expect(light.layers[0].paint?.['background-color']).toBe('#F7F3F6');
    expect(light.layers[1].paint?.['fill-color']).toMatch(/^#[0-9a-f]{6}$/i);
    expect(light.layers[3].paint?.['line-color']).not.toBe('#ff0');
  });
});

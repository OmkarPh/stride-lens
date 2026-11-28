import { describe, expect, it } from 'vitest';
import { DEFAULT_LAYOUT, Layout } from '../schema';
import { placeWidgets } from '../render';

describe('overlay placement', () => {
  it('defaults to 3 stats: pace, elevation, distance', () => {
    expect(DEFAULT_LAYOUT.stats).toEqual(['pace', 'elevation', 'distance']);
  });

  it('places <= 3 cards at top below title, with profile at bottom in 9:16 portrait', () => {
    const layout: Layout = {
      ...DEFAULT_LAYOUT,
      aspect: '9:16',
      title: { show: true, text: 'Morning Run' },
      stats: ['pace', 'elevation', 'distance'],
      profile: true,
    };
    const placed = placeWidgets(layout, layout.stats);
    const title = placed.find(p => p.kind === 'title');
    const stats = placed.filter(p => p.kind === 'stat');
    const profile = placed.find(p => p.kind === 'profile');
    const attribution = placed.find(p => p.kind === 'attribution');

    expect(title).toBeDefined();
    expect(profile).toBeDefined();
    expect(attribution).toBeDefined();
    expect(stats).toHaveLength(3);

    // Cards are horizontally in 1 row (same y)
    expect(stats[0].box.y).toBeCloseTo(stats[1].box.y, 4);
    expect(stats[1].box.y).toBeCloseTo(stats[2].box.y, 4);

    // Cards are at the top, directly below title
    expect(stats[0].box.y).toBeGreaterThan(title!.box.y);
    expect(stats[0].box.y).toBeLessThan(0.3); // within upper 30% of frame

    // Profile is near the bottom, above attribution
    expect(profile!.box.y).toBeGreaterThan(0.7);
    expect(profile!.box.y).toBeLessThan(attribution!.box.y);
  });

  it('places > 3 cards in multiple rows at bottom above elevation profile', () => {
    const layout: Layout = {
      ...DEFAULT_LAYOUT,
      aspect: '9:16',
      title: { show: true, text: 'Morning Run' },
      stats: ['pace', 'elevation', 'distance', 'elapsed', 'gain'],
      profile: true,
    };
    const placed = placeWidgets(layout, layout.stats);
    const title = placed.find(p => p.kind === 'title');
    const stats = placed.filter(p => p.kind === 'stat');
    const profile = placed.find(p => p.kind === 'profile');
    const attribution = placed.find(p => p.kind === 'attribution');

    expect(title).toBeDefined();
    expect(profile).toBeDefined();
    expect(attribution).toBeDefined();
    expect(stats).toHaveLength(5);

    // Title stays at top
    expect(title!.box.y).toBeLessThan(0.1);

    // Stats are placed at the bottom, stacked above the profile
    for (const stat of stats) {
      expect(stat.box.y).toBeGreaterThan(0.5);
      expect(stat.box.y + stat.box.h).toBeLessThanOrEqual(profile!.box.y + 0.001);
    }
  });

  it('drops cards down to take profile place when profile is disabled with > 3 cards', () => {
    const layoutWithProf: Layout = {
      ...DEFAULT_LAYOUT,
      aspect: '9:16',
      stats: ['pace', 'elevation', 'distance', 'elapsed', 'gain', 'grade'],
      profile: true,
    };
    const layoutNoProf: Layout = {
      ...DEFAULT_LAYOUT,
      aspect: '9:16',
      stats: ['pace', 'elevation', 'distance', 'elapsed', 'gain', 'grade'],
      profile: false,
    };

    const placedWithProf = placeWidgets(layoutWithProf, layoutWithProf.stats);
    const placedNoProf = placeWidgets(layoutNoProf, layoutNoProf.stats);

    const lowestStatWithProf = Math.max(...placedWithProf.filter(p => p.kind === 'stat').map(p => p.box.y));
    const lowestStatNoProf = Math.max(...placedNoProf.filter(p => p.kind === 'stat').map(p => p.box.y));

    // When profile is disabled, bottom cards drop lower into the space where profile was
    expect(lowestStatNoProf).toBeGreaterThan(lowestStatWithProf);
  });
});

import { z } from 'zod';

export const STAT_TYPES = ['pace', 'speed', 'distance', 'elapsed', 'movingTime', 'clock',
  'elevation', 'gain', 'grade', 'heartRate'] as const;
export type StatType = typeof STAT_TYPES[number];

export const ASPECTS = ['9:16', '16:9', '1:1', '4:5'] as const;
export type Aspect = typeof ASPECTS[number];

export const FONTS = ['Archivo', 'Inter', 'Oswald'] as const;

export const Layout = z.object({
  version: z.literal(1),
  aspect: z.enum(ASPECTS),
  units: z.enum(['metric', 'imperial']),
  accent: z.string(),
  font: z.enum(FONTS),
  title: z.object({ show: z.boolean(), text: z.string().max(80) }),
  stats: z.array(z.enum(STAT_TYPES)).max(6),
  profile: z.boolean(),
  profileUserOverride: z.boolean().optional(),
  cardOpacity: z.number().min(0).max(1),
});
export type Layout = z.infer<typeof Layout>;

export const DEFAULT_LAYOUT: Layout = {
  version: 1,
  aspect: '9:16',
  units: 'metric',
  accent: '#FF5A1F',
  font: 'Archivo',
  title: { show: true, text: '' },
  stats: ['pace', 'elevation', 'distance'],
  profile: true,
  cardOpacity: 0.42,
};

export const aspectRatio = (a: Aspect) => { const [w, h] = a.split(':').map(Number); return w / h; };

export const OUTPUT_SIZES: Record<Aspect, { w: number; h: number }> = {
  '9:16': { w: 1080, h: 1920 },
  '16:9': { w: 1920, h: 1080 },
  '1:1': { w: 1080, h: 1080 },
  '4:5': { w: 1080, h: 1350 },
};

/** The map renders at half the output size in CSS pixels with pixelRatio 2 (export) — one zoom level
 *  lower means ~4x fewer tiles to load per frame, and map labels stay legible on a phone screen. See D7. */
export const MAP_CSS_SCALE = 0.5;

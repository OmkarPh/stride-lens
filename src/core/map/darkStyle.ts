import type { StyleSpecification } from 'maplibre-gl';
import { STYLE_URL } from './createMap';

let cachedDarkStyle: StyleSpecification | null = null;

/**
 * Transform OpenFreeMap Liberty style into a high-contrast Google Maps / Strava Dark palette:
 * slate-charcoal land, distinct green parks, navy water, clear road hierarchy, and crisp white labels.
 */
export async function getGoogleDarkStyle(): Promise<StyleSpecification | string> {
  if (cachedDarkStyle) return cachedDarkStyle;

  try {
    const res = await fetch(STYLE_URL, { cache: 'force-cache' });
    if (!res.ok) return STYLE_URL;
    const style = (await res.json()) as StyleSpecification;

    const layers = (style.layers || []).map(layer => {
      const id = layer.id.toLowerCase();
      const paint = { ...(layer.paint as Record<string, unknown> | undefined) };

      if (layer.type === 'background') {
        paint['background-color'] = '#1f2630';
      } else if (layer.type === 'fill') {
        if (id.includes('water')) {
          paint['fill-color'] = '#15293e';
        } else if (id.includes('park') || id.includes('wood') || id.includes('grass') || id.includes('pitch') || id.includes('wetland')) {
          paint['fill-color'] = '#1d342b';
        } else if (id.includes('building')) {
          paint['fill-color'] = '#28313f';
          if ('fill-outline-color' in paint) paint['fill-outline-color'] = '#344052';
        } else if (id.includes('aeroway')) {
          paint['fill-color'] = '#293241';
        } else {
          paint['fill-color'] = '#232b37';
        }
      } else if (layer.type === 'fill-extrusion') {
        paint['fill-extrusion-color'] = '#2a3342';
      } else if (layer.type === 'line') {
        if (id.includes('waterway')) {
          paint['line-color'] = '#19324c';
        } else if (id.includes('casing')) {
          paint['line-color'] = '#151a22';
        } else if (id.includes('motorway') || id.includes('trunk') || id.includes('primary')) {
          paint['line-color'] = '#5d6e87';
        } else if (id.includes('secondary') || id.includes('tertiary')) {
          paint['line-color'] = '#49576d';
        } else if (id.includes('road') || id.includes('street') || id.includes('link') || id.includes('service') || id.includes('path') || id.includes('track') || id.includes('pedestrian')) {
          paint['line-color'] = '#394557';
        } else if (id.includes('boundary') || id.includes('border')) {
          paint['line-color'] = '#475569';
        } else if (id.includes('rail')) {
          paint['line-color'] = '#334155';
        } else if (id.includes('park')) {
          paint['line-color'] = '#27473a';
        }
      } else if (layer.type === 'symbol') {
        if ('text-color' in paint || layer.layout) {
          paint['text-color'] = '#e2e8f0';
          paint['text-halo-color'] = '#171d26';
          paint['text-halo-width'] = 1.5;
        }
      }

      return { ...layer, paint } as typeof layer;
    });

    cachedDarkStyle = { ...style, layers };
    return cachedDarkStyle;
  } catch {
    return STYLE_URL;
  }
}

import type { Map } from 'maplibre-gl';

/** The single live map instance. Export reuses it so its warm tile cache is not thrown away (D9). */
let current: Map | null = null;
export const setPreviewMap = (m: Map | null) => { current = m; };
export const getPreviewMap = () => current;

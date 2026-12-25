/**
 * Toggle to temporarily hide Strava & Health Connect / Samsung Health UI
 * during initial Garmin-focused release builds without deleting any code.
 */
export const SHOW_EXTRA_PROVIDERS = false;
export const SHOW_SAMSUNG_HEALTH = import.meta.env.VITE_DISABLE_SAMSUNG_HEALTH !== 'true';

export type Units = 'metric' | 'imperial';

const KM_TO_MI = 0.621371;
const M_TO_FT = 3.28084;

export function distUnit(units: Units): string {
  return units === 'imperial' ? 'mi' : 'km';
}

export function paceUnit(units: Units): string {
  return units === 'imperial' ? '/mi' : '/km';
}

export function eleUnit(units: Units): string {
  return units === 'imperial' ? 'ft' : 'm';
}

export function speedUnit(units: Units): string {
  return units === 'imperial' ? 'mph' : 'km/h';
}

export function convertDistance(meters: number, units: Units): number {
  const km = meters / 1000;
  return units === 'imperial' ? km * KM_TO_MI : km;
}

export function formatDistanceValue(meters: number, units: Units, decimals = 2): string {
  return convertDistance(meters, units).toFixed(decimals);
}

export function formatElevationValue(meters: number, units: Units): number {
  return Math.round(units === 'imperial' ? meters * M_TO_FT : meters);
}

export function formatPaceFromSecPerKm(secPerKm: number, units: Units): string {
  if (!Number.isFinite(secPerKm) || secPerKm <= 0) return '—';
  const secPerUnit = units === 'imperial' ? secPerKm / KM_TO_MI : secPerKm;
  const total = Math.round(secPerUnit);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

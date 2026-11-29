import type { FrameState } from '../types';
import type { StatType } from './schema';

type Units = 'metric' | 'imperial';
const KM_PER_MI = 1.609344;
const FT_PER_M = 3.28084;

export const STAT_LABELS: Record<StatType, string> = {
  pace: 'Pace', speed: 'Speed', distance: 'Distance', elapsed: 'Elapsed time', movingTime: 'Moving',
  clock: 'Clock', elevation: 'Elevation', gain: 'Climb', grade: 'Grade', heartRate: 'Heart rate',
};

export function hms(s: number): string {
  if (!Number.isFinite(s)) return '--:--';
  s = Math.max(0, Math.floor(s));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const mm = String(m).padStart(h ? 2 : 1, '0'), ss = String(sec).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** Returns [value, unit]. */
export function formatStat(type: StatType, st: FrameState['stats'], units: Units): [string, string] {
  const imp = units === 'imperial';
  switch (type) {
    case 'pace': {
      if (st.speed < 0.3) return ['--:--', imp ? '/mi' : '/km'];
      const secPer = (imp ? 1609.344 : 1000) / st.speed;
      return [secPer > 5999 ? '--:--' : hms(secPer), imp ? '/mi' : '/km'];
    }
    case 'speed': {
      const kmh = st.speed * 3.6;
      return [(imp ? kmh / KM_PER_MI : kmh).toFixed(1), imp ? 'mph' : 'km/h'];
    }
    case 'distance': {
      const km = st.dist / 1000;
      return [(imp ? km / KM_PER_MI : km).toFixed(2), imp ? 'mi' : 'km'];
    }
    case 'elapsed': return [hms(st.elapsed), ''];
    case 'movingTime': return [hms(st.moving), ''];
    case 'clock': {
      if (!Number.isFinite(st.clock)) return ['--:--', ''];
      const d = new Date(st.clock);
      return [`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`, ''];
    }
    case 'elevation': return [String(Math.round(imp ? st.ele * FT_PER_M : st.ele)), imp ? 'ft' : 'm'];
    case 'gain': return [String(Math.round(imp ? st.gain * FT_PER_M : st.gain)), imp ? 'ft' : 'm'];
    case 'grade': { const g = Math.abs(st.grade) < 0.05 ? 0 : st.grade; return [`${g < 0 ? '−' : ''}${Math.abs(g).toFixed(1)}`, '%']; }
    case 'heartRate': return [st.hr != null && Number.isFinite(st.hr) ? String(Math.round(st.hr)) : '--', 'bpm'];
  }
}

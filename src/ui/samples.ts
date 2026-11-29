export interface Sample { file: string; title: string; place: string; detail: string; group: 'Personal' | 'Trail & coast'; skipDem?: boolean }

/** Bundled sample tracks (public/samples), WTFPL-licensed fixtures by Jonathan Bell. */
export const SAMPLES: Sample[] = [
  // Personal recordings (public/samples/personal is git-ignored)
  { group: 'Personal', file: 'personal/marines.gpx', title: 'Marine Drive run', place: 'Mumbai',
    detail: '8.1 km · coastal · timed · heart rate' },
  { group: 'Personal', file: 'personal/nishant.gpx', title: 'Karjat trail', place: 'Karjat, Maharashtra',
    detail: '21.7 km · 49–697 m · timed · heart rate' },
  { group: 'Personal', file: 'personal/lonavla.gpx', title: 'Lonavla walk', place: 'Lonavla, Maharashtra',
    detail: '3.2 km · 1 h 30 · timed · heart rate' },
  { group: 'Personal', file: 'personal/omkar.gpx', title: 'Chennai run', place: 'Chennai',
    detail: '10.3 km · timed · heart rate' },
  { group: 'Trail & coast', file: 'squamish-chief-loop-dense.gpx', title: 'Stawamus Chief loop', place: 'Squamish, BC',
    detail: '12.7 km trail loop · 16–689 m' },
  { group: 'Trail & coast', file: 'finlayson-arm-50k-route-only.gpx', title: 'Finlayson Arm 50K', place: 'Vancouver Island, BC',
    detail: '50 km race course · planned route' },
  { group: 'Trail & coast', file: 'diamond-head-oahu-sea-level.gpx', title: 'Diamond Head', place: 'Oʻahu, Hawaiʻi',
    detail: '15 km coastal run · 0–217 m' },
  { group: 'Trail & coast', file: 'marines-no-ele-no-hr.gpx', title: 'Marine Drive (no ele / HR)', place: 'Mumbai',
    detail: '8.1 km · flat · timed · no elevation or HR', skipDem: true },
];

export async function fetchSample(s: Sample): Promise<string> {
  const res = await fetch(`${import.meta.env.BASE_URL}samples/${s.file}`);
  if (!res.ok) throw new Error(`Could not load sample (${res.status})`);
  return res.text();
}

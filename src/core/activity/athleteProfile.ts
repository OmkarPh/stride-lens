export interface AthleteProfile {
  heightCm?: number;
  weightKg?: number;
  birthDate?: string; // YYYY-MM-DD
  birthYear?: number;
  source?: string;
  updatedAt?: number;
}

/** Validate and sanitize raw provider or cloud profile fields. */
export function normalizeAthleteProfile(raw: Partial<AthleteProfile> | null | undefined): AthleteProfile | null {
  if (!raw || typeof raw !== 'object') return null;
  const out: AthleteProfile = {};

  if (typeof raw.heightCm === 'number' && Number.isFinite(raw.heightCm)) {
    const cm = raw.heightCm <= 3 ? raw.heightCm * 100 : raw.heightCm;
    if (cm >= 50 && cm <= 260) out.heightCm = Math.round(cm * 10) / 10;
  }

  if (typeof raw.weightKg === 'number' && Number.isFinite(raw.weightKg)) {
    const kg = raw.weightKg > 500 ? raw.weightKg / 1000 : raw.weightKg;
    if (kg >= 20 && kg <= 350) out.weightKg = Math.round(kg * 10) / 10;
  }

  if (typeof raw.birthDate === 'string') {
    const trimmed = raw.birthDate.trim();
    const match = trimmed.match(/^(\d{4})[-/]?(\d{2})[-/]?(\d{2})/);
    if (match) {
      const yr = Number(match[1]);
      if (yr >= 1900 && yr <= new Date().getFullYear()) {
        out.birthDate = `${match[1]}-${match[2]}-${match[3]}`;
        out.birthYear = yr;
      }
    }
  }

  if (!out.birthYear && typeof raw.birthYear === 'number' && Number.isFinite(raw.birthYear)) {
    const yr = Math.round(raw.birthYear);
    if (yr >= 1900 && yr <= new Date().getFullYear()) {
      out.birthYear = yr;
    }
  }

  if (typeof raw.source === 'string' && raw.source.trim()) {
    out.source = raw.source.trim();
  }
  if (typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt)) {
    out.updatedAt = raw.updatedAt;
  }

  if (out.heightCm == null && out.weightKg == null && !out.birthDate && out.birthYear == null) {
    return null;
  }
  return out;
}

/** Merge incoming provider/cloud profile fields onto an existing profile. */
export function mergeAthleteProfile(
  existing: AthleteProfile | null,
  incoming: Partial<AthleteProfile> | null | undefined
): AthleteProfile | null {
  const norm = normalizeAthleteProfile(incoming);
  if (!norm) return existing;
  return {
    ...(existing ?? {}),
    ...norm,
    updatedAt: norm.updatedAt ?? Date.now(),
  };
}

/** Compute whole-year age from birthDate or birthYear, if available. */
export function computeAgeFromProfile(profile: AthleteProfile | null | undefined): number | null {
  if (!profile) return null;
  const now = new Date();
  if (profile.birthDate) {
    const m = profile.birthDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (m) {
      const y = Number(m[1]);
      const mo = Number(m[2]);
      const d = Number(m[3]);
      let age = now.getFullYear() - y;
      if (now.getMonth() + 1 < mo || (now.getMonth() + 1 === mo && now.getDate() < d)) {
        age -= 1;
      }
      return age > 0 && age < 120 ? age : null;
    }
  }
  if (profile.birthYear) {
    const age = now.getFullYear() - profile.birthYear;
    return age > 0 && age < 120 ? age : null;
  }
  return null;
}

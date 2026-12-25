import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface DebloatEntry {
  packageName: string;
  tier: 'safe' | 'moderate';
  labelAr: string;
  labelEn: string;
  warningAr?: string;
  warningEn?: string;
}

export interface DebloatProfile {
  id: string;
  name: string;
  matchesManufacturers: string[];
  packages: DebloatEntry[];
}

const DEFAULT_PROFILES_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../presets/debloat-profiles',
);

export async function loadProfilesForDevice(
  manufacturer: string,
  hasLauncherX: boolean,
  profilesDir = DEFAULT_PROFILES_DIR,
): Promise<{ profileIds: string[]; entries: DebloatEntry[] }> {
  const files = (await fs.readdir(profilesDir)).filter((f) => f.endsWith('.json')).sort();
  const normalizedMfg = manufacturer.trim().toLowerCase();

  const profileIds: string[] = [];
  const seen = new Map<string, DebloatEntry>();

  for (const file of files) {
    const raw = await fs.readFile(path.join(profilesDir, file), 'utf8');
    const profile = JSON.parse(raw) as DebloatProfile;

    if (profile.id === 'google_tv' && !hasLauncherX && normalizedMfg !== 'google') {
      // Still include generic google bloat if google packages exist, handled via package intersection
    }

    const matchesWildcard = profile.matchesManufacturers.includes('*');
    const matchesMfg = profile.matchesManufacturers.some(
      (m) => m !== '*' && normalizedMfg.includes(m.toLowerCase()),
    );

    if (matchesWildcard || matchesMfg) {
      profileIds.push(profile.id);
      for (const entry of profile.packages) {
        if (!seen.has(entry.packageName)) {
          seen.set(entry.packageName, entry);
        }
      }
    }
  }

  return { profileIds, entries: [...seen.values()] };
}

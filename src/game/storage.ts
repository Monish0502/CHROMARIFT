import { HeroSkin, SaveProfile, SkinId, StyleRank } from './types';

const STORAGE_KEY = 'chromarift_profile_v1';

export const HERO_SKINS: HeroSkin[] = [
  {
    id: 'CYBER_VIOLET',
    name: 'KAI-VEX // ZERO',
    tagline: 'Standard Prism Interceptor',
    unlockCost: 0,
    armorColor: '#1b1d36',
    secondaryColor: '#22d3ee',
    visorColor: '#00f6ff',
    scarfColor: '#ff2e88',
    bladeColor: '#00f6ff',
    auraColor: '#7c3aed',
  },
  {
    id: 'SOLARIS_GOLD',
    name: 'SOLARIS PRIME',
    tagline: 'Supernova Hyper-Frame',
    unlockCost: 120,
    armorColor: '#1e1b24',
    secondaryColor: '#fbbf24',
    visorColor: '#fef08a',
    scarfColor: '#f97316',
    bladeColor: '#fde047',
    auraColor: '#f59e0b',
  },
  {
    id: 'CRIMSON_ONI',
    name: 'CRIMSON ONI',
    tagline: 'Blood-Moon Ronin Core',
    unlockCost: 260,
    armorColor: '#180d14',
    secondaryColor: '#f43f5e',
    visorColor: '#ff1f5a',
    scarfColor: '#e11d48',
    bladeColor: '#fb7185',
    auraColor: '#be123c',
  },
  {
    id: 'GLITCH_MINT',
    name: 'PARADOX MINT',
    tagline: 'Unstable Rift Phantom',
    unlockCost: 420,
    armorColor: '#0d1f22',
    secondaryColor: '#34d399',
    visorColor: '#5eead4',
    scarfColor: '#a855f7',
    bladeColor: '#2dd4bf',
    auraColor: '#10b981',
  },
];

export const BADGE_DEFS: Record<string, { name: string; desc: string }> = {
  FIRST_PARRY: { name: 'BLADE DEFLECTOR', desc: 'Parry an enemy attack' },
  BOSS_SLAYER: { name: 'WARDEN BREAKER', desc: 'Defeat a Rift Warden' },
  STYLE_S: { name: 'S-RANK STYLER', desc: 'Reach Style Rank S or higher' },
  STYLE_HYPER: { name: 'HYPER LEGEND', desc: 'Achieve HYPER Style Rank' },
  GRAZE_DANCER: { name: 'UNTOUCHABLE', desc: 'Perform 10 Grazes in one run' },
  DIMENSION_HOPPER: { name: 'RIFT SURVIVOR', desc: 'Survive 4 Reality Shifts in one run' },
};

const RANK_ORDER: StyleRank[] = ['D', 'C', 'B', 'A', 'S', 'SS', 'HYPER'];

export function rankWeight(rank: StyleRank): number {
  return RANK_ORDER.indexOf(rank);
}

export function getTodaySeedDate(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-${String(
    now.getUTCDate()
  ).padStart(2, '0')}`;
}

export function getSkinById(id: SkinId): HeroSkin {
  return HERO_SKINS.find((s) => s.id === id) ?? HERO_SKINS[0];
}

export function loadProfile(): SaveProfile {
  const today = getTodaySeedDate();
  const defaults: SaveProfile = {
    bestScore: 0,
    bestDistance: 0,
    totalShards: 0,
    totalRuns: 0,
    bestRank: 'D',
    bossesSlain: 0,
    unlockedSkins: ['CYBER_VIOLET'],
    selectedSkin: 'CYBER_VIOLET',
    badges: [],
    soundEnabled: true,
    musicVolume: 0.55,
    sfxVolume: 0.75,
    dailyBestScore: 0,
    dailySeedDate: today,
  };

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<SaveProfile>;
    const merged: SaveProfile = {
      ...defaults,
      ...parsed,
      unlockedSkins:
        Array.isArray(parsed.unlockedSkins) && parsed.unlockedSkins.length > 0
          ? parsed.unlockedSkins
          : ['CYBER_VIOLET'],
      badges: Array.isArray(parsed.badges) ? parsed.badges : [],
    };
    if (merged.dailySeedDate !== today) {
      merged.dailySeedDate = today;
      merged.dailyBestScore = 0;
    }
    return merged;
  } catch {
    return defaults;
  }
}

export function saveProfile(profile: SaveProfile): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

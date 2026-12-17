export type GamePhase =
  | 'TITLE'
  | 'PLAYING'
  | 'MUTATION_DRAFT'
  | 'PAUSED'
  | 'GAME_OVER';

export type RealityModeId =
  | 'NEON_OVERDRIVE'
  | 'ZERO_G_FLUX'
  | 'INK_NOIR'
  | 'PRISM_INVERT'
  | 'GLITCH_FRACTURE';

export interface RealityModeConfig {
  id: RealityModeId;
  name: string;
  subtitle: string;
  skyTop: string;
  skyBottom: string;
  fogColor: string;
  accentPrimary: string;
  accentSecondary: string;
  dangerColor: string;
  gridColor: string;
  gravityScale: number;
  speedMultiplier: number;
  isNoir: boolean;
  isInvertedControls: boolean;
}

export type SkinId = 'CYBER_VIOLET' | 'SOLARIS_GOLD' | 'CRIMSON_ONI' | 'GLITCH_MINT';

export interface HeroSkin {
  id: SkinId;
  name: string;
  tagline: string;
  unlockCost: number;
  armorColor: string;
  secondaryColor: string;
  visorColor: string;
  scarfColor: string;
  bladeColor: string;
  auraColor: string;
}

export type StyleRank = 'D' | 'C' | 'B' | 'A' | 'S' | 'SS' | 'HYPER';

export interface MutationDef {
  id: string;
  title: string;
  category: 'OFFENSE' | 'MOBILITY' | 'CHAOS' | 'SURVIVAL';
  description: string;
  accent: string;
  maxStacks: number;
}

export interface TelemetryAlert {
  id: number;
  tag: string;
  message: string;
  tone: 'info' | 'warn' | 'shift' | 'boss' | 'hype';
  timestamp: number;
}

export interface PopupEvent {
  text: string;
  subtext?: string;
  color: string;
  scale?: number;
  x: number; // normalized screen 0..1
  y: number; // normalized screen 0..1
}

export interface RunStats {
  distance: number;
  score: number;
  shardsCollected: number;
  parries: number;
  grazes: number;
  enemiesDefeated: number;
  bossesDefeated: number;
  shiftsSurvived: number;
  maxCombo: number;
  maxRank: StyleRank;
  durationSeconds: number;
}

export interface SaveProfile {
  bestScore: number;
  bestDistance: number;
  totalShards: number;
  totalRuns: number;
  bestRank: StyleRank;
  bossesSlain: number;
  unlockedSkins: SkinId[];
  selectedSkin: SkinId;
  badges: string[];
  soundEnabled: boolean;
  musicVolume: number;
  sfxVolume: number;
  dailyBestScore: number;
  dailySeedDate: string;
}

export interface PlayerTelemetryProfile {
  laneLeftWeight: number;
  laneCenterWeight: number;
  laneRightWeight: number;
  airTimeRatio: number;
  dashFrequency: number;
  aggressionRatio: number;
  recentHitsTaken: number;
}

export interface HudSnapshot {
  phase: GamePhase;
  hp: number;
  maxHp: number;
  shieldCharges: number;
  dashEnergy: number; // 0..100
  overdrive: number; // 0..100
  overdriveActive: boolean;
  score: number;
  distance: number;
  shards: number;
  combo: number;
  comboTimer: number; // 0..1
  styleRank: StyleRank;
  stylePoints: number;
  speedKmh: number;
  realityMode: RealityModeConfig;
  nextShiftProgress: number; // 0..1
  bossActive: boolean;
  bossName: string;
  bossHpRatio: number;
  bossPhase: number;
  activeMutations: Record<string, number>;
  isDailyChaos: boolean;
}

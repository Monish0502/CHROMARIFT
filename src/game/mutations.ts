import { MutationDef } from './types';

export const MUTATION_POOL: MutationDef[] = [
  {
    id: 'CHAIN_LIGHTNING_DASH',
    title: 'VOLT BLINK',
    category: 'OFFENSE',
    description: 'Phase Dash unleashes arcing lightning that zaps nearby drones and barriers.',
    accent: '#22d3ee',
    maxStacks: 3,
  },
  {
    id: 'PARRY_NOVA',
    title: 'PRISM PARRY NOVA',
    category: 'OFFENSE',
    description: 'Parrying projectiles triggers a shockwave ring and restores +15% Overdrive.',
    accent: '#f43f5e',
    maxStacks: 2,
  },
  {
    id: 'TRIPLE_FLIP',
    title: 'ZERO-G TRIPLE FLIP',
    category: 'MOBILITY',
    description: 'Grants an extra mid-air jump (+3 Total) and stronger air-carve control.',
    accent: '#a855f7',
    maxStacks: 2,
  },
  {
    id: 'PRISM_GLIDE',
    title: 'AERO WING HARNESS',
    category: 'MOBILITY',
    description: 'Hold Jump in mid-air to deploy energy wings and glide across huge rifts.',
    accent: '#38bdf8',
    maxStacks: 1,
  },
  {
    id: 'CHRONO_GRAZE',
    title: 'TIME-SLIP GRAZE',
    category: 'CHAOS',
    description: 'Near-misses dilate time briefly, double combo gain, and recharge Dash faster.',
    accent: '#facc15',
    maxStacks: 3,
  },
  {
    id: 'ECHO_BLADE',
    title: 'PHANTOM CRESCENT',
    category: 'OFFENSE',
    description: 'Your Rift Slash fires a forward energy wave that slices distant targets.',
    accent: '#fb7185',
    maxStacks: 2,
  },
  {
    id: 'MAGNET_SURGE',
    title: 'SINGULARITY MAGNET',
    category: 'CHAOS',
    description: 'Pulls Prism Shards from across the sky-track and converts surplus into score.',
    accent: '#34d399',
    maxStacks: 3,
  },
  {
    id: 'AEGIS_MATRIX',
    title: 'REACTIVE AEGIS',
    category: 'SURVIVAL',
    description: 'Gain +1 regenerating Prism Shield charge and heal +25 Core HP immediately.',
    accent: '#60a5fa',
    maxStacks: 3,
  },
  {
    id: 'METEOR_SLAM',
    title: 'METEOR DIVE',
    category: 'OFFENSE',
    description: 'Air-Slams erupt in giant shockwaves that shatter all hazards within radius.',
    accent: '#f97316',
    maxStacks: 2,
  },
  {
    id: 'OVERDRIVE_ENGINE',
    title: 'HYPER REACTOR',
    category: 'CHAOS',
    description: 'Overdrive charges 45% faster and extends HYPER surge duration.',
    accent: '#e879f9',
    maxStacks: 2,
  },
];

export function rollMutationChoices(
  currentStacks: Record<string, number>,
  rng: () => number,
  count = 3
): MutationDef[] {
  const available = MUTATION_POOL.filter(
    (m) => (currentStacks[m.id] ?? 0) < m.maxStacks
  );
  const pool = [...available];
  const picked: MutationDef[] = [];

  while (picked.length < count && pool.length > 0) {
    const idx = Math.floor(rng() * pool.length);
    picked.push(pool.splice(idx, 1)[0]);
  }
  return picked;
}

export function getMutationDef(id: string): MutationDef | undefined {
  return MUTATION_POOL.find((m) => m.id === id);
}

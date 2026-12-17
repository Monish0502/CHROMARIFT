import {
  PlayerTelemetryProfile,
  RealityModeConfig,
  RealityModeId,
  TelemetryAlert,
} from './types';

export const REALITY_MODES: Record<RealityModeId, RealityModeConfig> = {
  NEON_OVERDRIVE: {
    id: 'NEON_OVERDRIVE',
    name: 'NEON OVERDRIVE',
    subtitle: 'STANDARD GRAVITY • PRISM VELOCITY',
    skyTop: '#070422',
    skyBottom: '#2d0c48',
    fogColor: '#1b0933',
    accentPrimary: '#00f6ff',
    accentSecondary: '#ff2e88',
    dangerColor: '#ff2e88',
    gridColor: '#00f6ff',
    gravityScale: 1.0,
    speedMultiplier: 1.0,
    isNoir: false,
    isInvertedControls: false,
  },
  ZERO_G_FLUX: {
    id: 'ZERO_G_FLUX',
    name: 'ZERO-G FLUX',
    subtitle: 'LOW GRAVITY • MASSIVE AIR-TIME • +25% SCORE',
    skyTop: '#03081c',
    skyBottom: '#132a5e',
    fogColor: '#0c1c42',
    accentPrimary: '#38bdf8',
    accentSecondary: '#a855f7',
    dangerColor: '#fb7185',
    gridColor: '#60a5fa',
    gravityScale: 0.56,
    speedMultiplier: 1.04,
    isNoir: false,
    isInvertedControls: false,
  },
  INK_NOIR: {
    id: 'INK_NOIR',
    name: 'SPIDER-NOIR INK',
    subtitle: 'MONOCHROME DIMENSION • CRIMSON HAZARDS POP',
    skyTop: '#070709',
    skyBottom: '#1c1d24',
    fogColor: '#111218',
    accentPrimary: '#f8fafc',
    accentSecondary: '#ef4444',
    dangerColor: '#ff1f5a',
    gridColor: '#e2e8f0',
    gravityScale: 1.08,
    speedMultiplier: 1.08,
    isNoir: true,
    isInvertedControls: false,
  },
  PRISM_INVERT: {
    id: 'PRISM_INVERT',
    name: 'SOLAR MIRAGE',
    subtitle: 'LANE DECOY SURGE • HIGH SPEED • +35% SCORE',
    skyTop: '#1c0617',
    skyBottom: '#4a152b',
    fogColor: '#2d0b1f',
    accentPrimary: '#fbbf24',
    accentSecondary: '#22d3ee',
    dangerColor: '#f97316',
    gridColor: '#fbbf24',
    gravityScale: 0.96,
    speedMultiplier: 1.14,
    isNoir: false,
    isInvertedControls: false,
  },
  GLITCH_FRACTURE: {
    id: 'GLITCH_FRACTURE',
    name: 'GLITCH FRACTURE',
    subtitle: 'CRUMBLING REALITY TILES • UNPREDICTABLE DROPS',
    skyTop: '#031c18',
    skyBottom: '#1b0b3b',
    fogColor: '#0e1329',
    accentPrimary: '#34d399',
    accentSecondary: '#e879f9',
    dangerColor: '#ff2e88',
    gridColor: '#34d399',
    gravityScale: 1.04,
    speedMultiplier: 1.1,
    isNoir: false,
    isInvertedControls: false,
  },
};

export function createSeededRng(seedStr: string): () => number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h += 0x6d2b79f5;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class ChaosDirector {
  public mode: RealityModeConfig = REALITY_MODES.NEON_OVERDRIVE;
  public shiftCount = 0;
  public shiftTimer = 0;
  public shiftDuration = 20;

  public telemetry: PlayerTelemetryProfile = {
    laneLeftWeight: 0.33,
    laneCenterWeight: 0.34,
    laneRightWeight: 0.33,
    airTimeRatio: 0.2,
    dashFrequency: 0.15,
    aggressionRatio: 0.25,
    recentHitsTaken: 0,
  };

  private alertSeq = 1;
  private calloutCooldown = 0;
  private rng: () => number = Math.random;
  public onAlert: ((alert: TelemetryAlert) => void) | null = null;
  public onRealityShift: ((mode: RealityModeConfig) => void) | null = null;

  public reset(rng: () => number): void {
    this.rng = rng;
    this.mode = REALITY_MODES.NEON_OVERDRIVE;
    this.shiftCount = 0;
    this.shiftTimer = 0;
    this.shiftDuration = 19;
    this.calloutCooldown = 5;
    this.telemetry = {
      laneLeftWeight: 0.33,
      laneCenterWeight: 0.34,
      laneRightWeight: 0.33,
      airTimeRatio: 0.2,
      dashFrequency: 0.15,
      aggressionRatio: 0.2,
      recentHitsTaken: 0,
    };
  }

  public observePlayer(
    dt: number,
    playerX: number,
    isAirborne: boolean,
    didDash: boolean,
    didSlash: boolean,
    bossActive: boolean
  ): void {
    const rate = Math.min(1, dt * 0.45);
    const left = playerX < -2.2 ? 1 : 0;
    const right = playerX > 2.2 ? 1 : 0;
    const center = !left && !right ? 1 : 0;

    this.telemetry.laneLeftWeight =
      this.telemetry.laneLeftWeight * (1 - rate) + left * rate;
    this.telemetry.laneCenterWeight =
      this.telemetry.laneCenterWeight * (1 - rate) + center * rate;
    this.telemetry.laneRightWeight =
      this.telemetry.laneRightWeight * (1 - rate) + right * rate;

    this.telemetry.airTimeRatio =
      this.telemetry.airTimeRatio * (1 - rate) + (isAirborne ? 1 : 0) * rate;

    this.telemetry.dashFrequency = Math.max(
      0,
      this.telemetry.dashFrequency * (1 - dt * 0.3) + (didDash ? 0.35 : 0)
    );
    this.telemetry.aggressionRatio = Math.max(
      0,
      this.telemetry.aggressionRatio * (1 - dt * 0.28) + (didSlash ? 0.35 : 0)
    );

    // Reality Shift progression (paused during Boss arenas so combat shines cleanly)
    if (!bossActive) {
      this.shiftTimer += dt;
      if (this.shiftTimer >= this.shiftDuration) {
        this.triggerNextRealityShift();
      }
    }

    // Periodic adaptive telemetry callouts
    this.calloutCooldown -= dt;
    if (this.calloutCooldown <= 0 && !bossActive) {
      this.emitAdaptiveCallout();
      this.calloutCooldown = 11 + this.rng() * 6;
    }
  }

  public triggerNextRealityShift(): void {
    this.shiftTimer = 0;
    this.shiftCount += 1;
    this.shiftDuration = Math.max(15, 21 - Math.min(5, this.shiftCount * 0.6));

    const allModes = Object.values(REALITY_MODES).filter(
      (m) => m.id !== this.mode.id
    );

    // Bias selection based on player style so shifts feel reactive!
    let next: RealityModeConfig;
    if (this.telemetry.airTimeRatio < 0.14 && this.rng() < 0.45) {
      next = REALITY_MODES.ZERO_G_FLUX;
    } else if (this.telemetry.aggressionRatio > 0.42 && this.rng() < 0.45) {
      next = REALITY_MODES.INK_NOIR;
    } else {
      next = allModes[Math.floor(this.rng() * allModes.length)];
    }

    this.mode = next;
    this.onRealityShift?.(next);
    this.pushAlert('REALITY SHIFT', `${next.name} ENGAGED`, 'shift');
  }

  /**
   * Returns a smart X coordinate biased slightly toward where the player hangs out,
   * creating non-predictable interception traps while keeping escape lines fair.
   */
  public pickTargetedX(spread = 5.5): number {
    const r = this.rng();
    if (r < 0.45) {
      // Target player's dominant zone
      if (this.telemetry.laneLeftWeight > 0.42) return -spread * (0.4 + this.rng() * 0.55);
      if (this.telemetry.laneRightWeight > 0.42) return spread * (0.4 + this.rng() * 0.55);
      if (this.telemetry.laneCenterWeight > 0.45) return (this.rng() - 0.5) * 2.4;
    }
    return (this.rng() * 2 - 1) * spread;
  }

  private emitAdaptiveCallout(): void {
    if (this.telemetry.airTimeRatio > 0.48) {
      this.pushAlert(
        'CHROMA-MIND',
        'High altitude detected — escalating sky drones!',
        'warn'
      );
    } else if (this.telemetry.laneCenterWeight > 0.52) {
      this.pushAlert(
        'CHROMA-MIND',
        'Center-lane comfort logged — shifting barriers inward!',
        'warn'
      );
    } else if (this.telemetry.aggressionRatio > 0.48) {
      this.pushAlert(
        'CHROMA-MIND',
        'Blade aggression peak — unleashing parry-orb volleys!',
        'hype'
      );
    } else if (this.telemetry.dashFrequency > 0.45) {
      this.pushAlert(
        'CHROMA-MIND',
        'Frequent phase-blinks — deploying staggered traps!',
        'info'
      );
    } else {
      this.pushAlert(
        'CHROMA-MIND',
        'Scanning movement signature... unpredictable waves armed.',
        'info'
      );
    }
  }

  public pushAlert(
    tag: string,
    message: string,
    tone: TelemetryAlert['tone'] = 'info'
  ): void {
    this.onAlert?.({
      id: this.alertSeq++,
      tag,
      message,
      tone,
      timestamp: performance.now(),
    });
  }

  public getShiftProgress(): number {
    return Math.min(1, this.shiftTimer / this.shiftDuration);
  }
}

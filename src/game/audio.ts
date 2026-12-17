import { RealityModeId, StyleRank } from './types';
import { rankWeight } from './storage';

const BASS_SCALES: Record<RealityModeId, number[]> = {
  NEON_OVERDRIVE: [55, 55, 65.41, 73.42, 55, 82.41, 73.42, 65.41],
  ZERO_G_FLUX: [61.74, 73.42, 82.41, 92.5, 61.74, 110, 92.5, 82.41],
  INK_NOIR: [49, 49, 58.27, 65.41, 49, 49, 73.42, 58.27],
  PRISM_INVERT: [65.41, 77.78, 87.31, 98, 65.41, 116.54, 98, 87.31],
  GLITCH_FRACTURE: [55, 69.3, 58.27, 82.41, 51.91, 92.5, 61.74, 77.78],
};

const ARP_OFFSETS = [2, 3, 4, 6, 4, 3, 5, 4];

export class AdaptiveAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private musicFilter: BiquadFilterNode | null = null;

  private enabled = true;
  private musicPlaying = false;
  private step = 0;
  private nextNoteTime = 0;
  private schedulerId: number | null = null;

  private rank: StyleRank = 'D';
  private mode: RealityModeId = 'NEON_OVERDRIVE';
  private inCombatOrBoss = false;
  private isTitle = true;

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(enabled ? 0.85 : 0, this.ctx.currentTime, 0.04);
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.enabled ? 0.85 : 0;
      this.masterGain.connect(this.ctx.destination);

      this.musicFilter = this.ctx.createBiquadFilter();
      this.musicFilter.type = 'lowpass';
      this.musicFilter.frequency.value = 1800;
      this.musicFilter.Q.value = 2.2;

      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = 0.34;
      this.musicFilter.connect(this.musicGain);
      this.musicGain.connect(this.masterGain);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = 0.58;
      this.sfxGain.connect(this.masterGain);
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    this.startGroove();
  }

  public updateState(
    rank: StyleRank,
    mode: RealityModeId,
    isTitle: boolean,
    bossActive: boolean
  ): void {
    this.rank = rank;
    this.mode = mode;
    this.isTitle = isTitle;
    this.inCombatOrBoss = bossActive;

    if (this.musicFilter && this.ctx) {
      let targetFreq = isTitle ? 950 : 1900 + rankWeight(rank) * 580;
      if (mode === 'INK_NOIR') targetFreq *= 0.62;
      if (bossActive) targetFreq = Math.max(targetFreq, 4200);
      this.musicFilter.frequency.setTargetAtTime(targetFreq, this.ctx.currentTime, 0.18);
    }
  }

  private startGroove(): void {
    if (this.musicPlaying || !this.ctx) return;
    this.musicPlaying = true;
    this.nextNoteTime = this.ctx.currentTime + 0.05;

    this.schedulerId = window.setInterval(() => {
      if (!this.ctx || !this.enabled || this.ctx.state !== 'running') return;
      while (this.nextNoteTime < this.ctx.currentTime + 0.14) {
        this.scheduleStep(this.step, this.nextNoteTime);
        const bpm = this.isTitle
          ? 112
          : 128 + rankWeight(this.rank) * 3 + (this.inCombatOrBoss ? 8 : 0);
        const sixteenth = 60 / bpm / 4;
        this.nextNoteTime += sixteenth;
        this.step = (this.step + 1) % 16;
      }
    }, 40);
  }

  private scheduleStep(step: number, time: number): void {
    if (!this.ctx || !this.musicFilter) return;
    const scale = BASS_SCALES[this.mode];
    const intensity = this.isTitle ? 0 : rankWeight(this.rank) + (this.inCombatOrBoss ? 2 : 0);

    // Kick on 0, 4, 8, 12 (and syncopated at high rank)
    if (step % 4 === 0 || (intensity >= 4 && step === 14)) {
      this.triggerKick(time, this.isTitle ? 0.25 : 0.48);
    }

    // Snare on 4, 12
    if (!this.isTitle && (step === 4 || step === 12)) {
      this.triggerSnare(time, intensity >= 2 ? 0.24 : 0.16);
    }

    // Crisp hi-hat on offbeats
    if (!this.isTitle && step % 2 === 1 && intensity >= 1) {
      this.triggerHat(time, intensity >= 4 ? 0.09 : 0.05);
    }

    // Rolling cyber bass
    if (step % 2 === 0 || intensity >= 3) {
      const note = scale[Math.floor(step / 2) % scale.length];
      this.triggerSynthNote(
        note,
        time,
        0.13,
        'sawtooth',
        this.isTitle ? 0.12 : 0.22,
        this.musicFilter
      );
    }

    // Shimmer arpeggio at B rank or higher (or dreamy on Zero-G)
    if ((!this.isTitle && intensity >= 2) || this.mode === 'ZERO_G_FLUX') {
      if (step % 2 === 0) {
        const base = scale[(step >> 1) % scale.length];
        const mul = ARP_OFFSETS[(step >> 1) % ARP_OFFSETS.length];
        this.triggerSynthNote(
          base * mul,
          time,
          0.09,
          this.mode === 'GLITCH_FRACTURE' ? 'square' : 'triangle',
          this.isTitle ? 0.04 : 0.09,
          this.musicFilter
        );
      }
    }
  }

  private triggerKick(time: number, amp: number): void {
    if (!this.ctx || !this.musicGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145, time);
    osc.frequency.exponentialRampToValueAtTime(42, time + 0.12);
    gain.gain.setValueAtTime(amp, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.15);
    osc.connect(gain);
    gain.connect(this.musicGain);
    osc.start(time);
    osc.stop(time + 0.16);
  }

  private triggerSnare(time: number, amp: number): void {
    if (!this.ctx || !this.musicGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220, time);
    osc.frequency.exponentialRampToValueAtTime(90, time + 0.08);
    gain.gain.setValueAtTime(amp, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.1);
    osc.connect(gain);
    gain.connect(this.musicGain);
    osc.start(time);
    osc.stop(time + 0.11);
  }

  private triggerHat(time: number, amp: number): void {
    if (!this.ctx || !this.musicGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(6400, time);
    gain.gain.setValueAtTime(amp, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.035);
    osc.connect(gain);
    gain.connect(this.musicGain);
    osc.start(time);
    osc.stop(time + 0.04);
  }

  private triggerSynthNote(
    freq: number,
    time: number,
    dur: number,
    type: OscillatorType,
    amp: number,
    dest: AudioNode
  ): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, time);
    gain.gain.setValueAtTime(amp, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + dur);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(time);
    osc.stop(time + dur + 0.01);
  }

  // ---- SFX ----

  private quickTone(
    fStart: number,
    fEnd: number,
    dur: number,
    type: OscillatorType,
    amp = 0.28
  ): void {
    if (!this.ctx || !this.sfxGain || !this.enabled) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(fStart, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, fEnd), t + dur);
    g.gain.setValueAtTime(amp, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + dur + 0.01);
  }

  public playJump(doubleJump = false): void {
    if (doubleJump) {
      this.quickTone(380, 920, 0.14, 'triangle', 0.26);
      this.quickTone(620, 1280, 0.12, 'sine', 0.18);
    } else {
      this.quickTone(240, 590, 0.12, 'triangle', 0.24);
    }
  }

  public playDash(): void {
    this.quickTone(760, 140, 0.16, 'sawtooth', 0.22);
    this.quickTone(1100, 320, 0.12, 'sine', 0.16);
  }

  public playSlash(): void {
    this.quickTone(980, 210, 0.11, 'sawtooth', 0.25);
  }

  public playParry(): void {
    this.quickTone(1040, 1760, 0.22, 'triangle', 0.34);
    this.quickTone(1560, 2340, 0.28, 'sine', 0.28);
  }

  public playShard(combo: number): void {
    const pitch = Math.min(1600, 580 + combo * 24);
    this.quickTone(pitch, pitch * 1.45, 0.09, 'sine', 0.18);
  }

  public playGraze(): void {
    this.quickTone(880, 1420, 0.09, 'triangle', 0.2);
  }

  public playSlam(): void {
    this.quickTone(180, 38, 0.28, 'sawtooth', 0.38);
    this.quickTone(95, 28, 0.34, 'sine', 0.42);
  }

  public playHit(): void {
    this.quickTone(160, 42, 0.24, 'square', 0.36);
  }

  public playShift(): void {
    this.quickTone(220, 1180, 0.35, 'sawtooth', 0.26);
    this.quickTone(880, 320, 0.35, 'triangle', 0.22);
  }

  public playBossHit(): void {
    this.quickTone(340, 88, 0.22, 'sawtooth', 0.32);
  }

  public playOverdrive(): void {
    this.quickTone(330, 1320, 0.45, 'sawtooth', 0.3);
    this.quickTone(660, 1760, 0.42, 'triangle', 0.25);
  }

  public playUiClick(): void {
    this.quickTone(640, 880, 0.06, 'triangle', 0.14);
  }

  public playMutationPick(): void {
    this.quickTone(440, 880, 0.18, 'triangle', 0.24);
    setTimeout(() => this.quickTone(660, 1320, 0.22, 'sine', 0.24), 70);
  }

  public dispose(): void {
    if (this.schedulerId !== null) {
      clearInterval(this.schedulerId);
      this.schedulerId = null;
    }
  }
}

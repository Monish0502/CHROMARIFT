import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

import {
  GamePhase,
  HudSnapshot,
  MutationDef,
  RealityModeConfig,
  RunStats,
  SaveProfile,
  SkinId,
  StyleRank,
  TelemetryAlert,
} from './types';
import {
  BADGE_DEFS,
  getSkinById,
  getTodaySeedDate,
  HERO_SKINS,
  loadProfile,
  rankWeight,
  saveProfile,
} from './storage';
import { AdaptiveAudioEngine } from './audio';
import { createSeededRng, ChaosDirector } from './director';
import { HeroAnimState, HeroRig } from './hero';
import { UnifiedInput } from './input';
import { getMutationDef, rollMutationChoices } from './mutations';
import { WorldManager } from './world';
import { CombatManager } from './combat';
import { VfxManager } from './vfx';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export class ChromaRiftEngine {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private composer: EffectComposer;
  private bloomPass: UnrealBloomPass;

  private audio = new AdaptiveAudioEngine();
  private director = new ChaosDirector();
  private input: UnifiedInput;
  private world: WorldManager;
  private combat: CombatManager;
  private vfx: VfxManager;
  private hero: HeroRig;
  private hangarPad: THREE.Mesh;

  private profile: SaveProfile;
  private phase: GamePhase = 'TITLE';
  private rng: () => number = Math.random;
  private isDailyChaos = false;

  // Player Physics & Combat State
  private playerPos = new THREE.Vector3(0, 0, 0);
  private playerVel = new THREE.Vector3(0, 0, 0);
  private grounded = true;
  private coyoteTimer = 0;
  private jumpsUsed = 0;
  private dashTimer = 0;
  private dashEnergy = 100;
  private slashActiveTimer = 0;
  private slashCooldown = 0;
  private invulnTimer = 0;
  private slamming = false;
  private wallRunSide: -1 | 0 | 1 = 0;
  private grinding = false;
  private timeSlowTimer = 0;

  // Run Progression & Style
  private hp = 100;
  private maxHp = 100;
  private shields = 1;
  private maxShields = 1;
  private shieldRegenTimer = 0;
  private overdrive = 0;
  private overdriveActive = false;
  private overdriveTimer = 0;

  private score = 0;
  private distance = 0;
  private shards = 0;
  private combo = 0;
  private comboTimer = 0;
  private stylePoints = 0;
  private styleRank: StyleRank = 'D';
  private activeMutations: Record<string, number> = {};
  private draftChoices: MutationDef[] = [];
  private runStats: RunStats = this.createEmptyStats();

  private elapsed = 0;
  private lastTime = 0;
  private rafId = 0;
  private touchForced = false;
  private draftOpenDelay = 0;
  private alerts: TelemetryAlert[] = [];
  private hangarYaw = 0;
  private hangarDragging = false;
  private hangarLastX = 0;
  private deferredInstallPrompt: BeforeInstallPromptEvent | null = null;
  private portraitAllowed = false;
  private isTouchDevice = false;

  // DOM References
  private elTitle = document.getElementById('screen-title')!;
  private elHud = document.getElementById('hud-gameplay')!;
  private elDraft = document.getElementById('screen-draft')!;
  private elPause = document.getElementById('screen-pause')!;
  private elGameOver = document.getElementById('screen-gameover')!;
  private elInstallModal = document.getElementById('screen-install')!;
  private elRotateOverlay = document.getElementById('rotate-overlay')!;
  private elTouch = document.getElementById('touch-controls')!;
  private elBtnPause = document.getElementById('btn-pause')!;
  private elBtnSound = document.getElementById('btn-sound')!;
  private elBtnTouch = document.getElementById('btn-touch-toggle')!;

  constructor(canvas: HTMLCanvasElement) {
    this.profile = loadProfile();

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2('#1b0933', 0.0068);

    this.camera = new THREE.PerspectiveCamera(
      68,
      window.innerWidth / window.innerHeight,
      0.1,
      420
    );

    // Lights tuned for crisp cel-shading
    const hemi = new THREE.HemisphereLight('#a5f3fc', '#3b0764', 1.15);
    const dir = new THREE.DirectionalLight('#ffffff', 2.2);
    dir.position.set(14, 28, 16);
    const rim = new THREE.DirectionalLight('#ff2e88', 1.1);
    rim.position.set(-18, 10, -24);
    this.scene.add(hemi, dir, rim);

    // Post-processing Composer with Bloom
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      0.52,
      0.45,
      0.72
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    // Systems
    this.input = new UnifiedInput(canvas);
    this.vfx = new VfxManager(this.scene);
    this.world = new WorldManager(this.scene, this.director);
    this.combat = new CombatManager(this.scene);
    this.hero = new HeroRig(getSkinById(this.profile.selectedSkin));
    this.scene.add(this.hero.root, this.hero.scarfMesh);

    // Hangar Pedestal
    this.hangarPad = new THREE.Mesh(
      new THREE.CylinderGeometry(2.6, 3.0, 0.35, 8),
      new THREE.MeshBasicMaterial({ color: '#00f6ff', wireframe: true })
    );
    this.hangarPad.position.set(0, -0.2, 0);
    this.scene.add(this.hangarPad);

    this.audio.setEnabled(this.profile.soundEnabled);
    this.wireCallbacks(canvas);
    this.setupResponsiveEvents();
    this.enterTitleHangar();
  }

  private createEmptyStats(): RunStats {
    return {
      distance: 0,
      score: 0,
      shardsCollected: 0,
      parries: 0,
      grazes: 0,
      enemiesDefeated: 0,
      bossesDefeated: 0,
      shiftsSurvived: 0,
      maxCombo: 0,
      maxRank: 'D',
      durationSeconds: 0,
    };
  }

  private wireCallbacks(canvas: HTMLCanvasElement): void {
    this.director.onAlert = (alert) => this.pushDirectorAlert(alert);
    this.director.onRealityShift = (mode) => this.handleRealityShift(mode);

    this.input.onPauseToggle = () => {
      if (this.phase === 'PLAYING') this.pauseRun();
      else if (this.phase === 'PAUSED') this.resumeRun();
    };
    this.input.onDraftPick = (idx) => {
      if (this.phase === 'MUTATION_DRAFT' && this.draftOpenDelay <= 0) {
        this.pickMutation(idx);
      }
    };
    this.input.onRetry = () => {
      if (this.phase === 'GAME_OVER' || this.phase === 'PAUSED') {
        this.startRun(this.isDailyChaos);
      }
    };
    this.input.onMuteToggle = () => this.toggleSound();

    document
      .getElementById('btn-play-infinite')
      ?.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playUiClick();
        this.tryLockMobileLandscape();
        this.startRun(false);
      });

    document.getElementById('btn-play-daily')?.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playUiClick();
      this.tryLockMobileLandscape();
      this.startRun(true);
    });

    document.getElementById('btn-install-app')?.addEventListener('click', () => {
      this.audio.playUiClick();
      void this.handleInstallAppClick();
    });

    document.getElementById('btn-close-install')?.addEventListener('click', () => {
      this.audio.playUiClick();
      this.elInstallModal.classList.add('hidden');
    });

    document.getElementById('btn-lock-landscape')?.addEventListener('click', () => {
      this.audio.playUiClick();
      this.tryLockMobileLandscape(true);
    });

    document.getElementById('btn-allow-portrait')?.addEventListener('click', () => {
      this.audio.playUiClick();
      this.portraitAllowed = true;
      this.syncOrientationPrompt();
    });

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.deferredInstallPrompt = e as BeforeInstallPromptEvent;
      const btn = document.getElementById('btn-install-app');
      if (btn) btn.classList.add('ready');
    });

    this.elBtnSound.addEventListener('click', () => {
      this.audio.unlock();
      this.toggleSound();
    });

    this.elBtnTouch.addEventListener('click', () => {
      this.touchForced = !this.touchForced;
      this.elBtnTouch.classList.toggle('active', this.touchForced);
      this.syncTouchVisibility();
    });

    this.elBtnPause.addEventListener('click', () => {
      if (this.phase === 'PLAYING') this.pauseRun();
      else if (this.phase === 'PAUSED') this.resumeRun();
    });

    document.getElementById('btn-resume')?.addEventListener('click', () => {
      this.audio.playUiClick();
      this.resumeRun();
    });
    document
      .getElementById('btn-restart-pause')
      ?.addEventListener('click', () => {
        this.audio.playUiClick();
        this.startRun(this.isDailyChaos);
      });
    document.getElementById('btn-quit-title')?.addEventListener('click', () => {
      this.audio.playUiClick();
      this.enterTitleHangar();
    });

    document.getElementById('btn-retry')?.addEventListener('click', () => {
      this.audio.playUiClick();
      this.startRun(this.isDailyChaos);
    });
    document.getElementById('btn-hangar')?.addEventListener('click', () => {
      this.audio.playUiClick();
      this.enterTitleHangar();
    });

    // Unlock audio on any pointer press & allow drag-to-spin Hero in Hangar
    canvas.addEventListener('pointerdown', (e) => {
      this.audio.unlock();
      if (this.phase === 'TITLE') {
        this.hangarDragging = true;
        this.hangarLastX = e.clientX;
      }
    });
    window.addEventListener('pointermove', (e) => {
      if (this.hangarDragging && this.phase === 'TITLE') {
        const dx = e.clientX - this.hangarLastX;
        this.hangarLastX = e.clientX;
        this.hangarYaw += dx * 0.012;
      }
    });
    window.addEventListener('pointerup', () => {
      this.hangarDragging = false;
    });
  }

  private setupResponsiveEvents(): void {
    const handleResize = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
      this.composer.setSize(w, h);
      this.bloomPass.setSize(w, h);
      this.syncOrientationPrompt();
    };

    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', () => {
      setTimeout(handleResize, 120);
    });

    const coarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    const isApk = window.location.search.includes('apk=1');
    const isOfflineFile = window.location.protocol === 'file:';

    if ('ontouchstart' in window || navigator.maxTouchPoints > 0 || coarsePointer || isApk) {
      this.isTouchDevice = true;
      this.touchForced = true;
      this.elBtnTouch.classList.add('active');
    }

    if (isApk || isOfflineFile) {
      document.getElementById('btn-install-app')?.classList.add('hidden');
      document.getElementById('btn-download-offline')?.classList.add('hidden');
      if (isApk) {
        document.getElementById('btn-download-apk')?.classList.add('hidden');
        this.portraitAllowed = true;
      }
    }
    this.syncOrientationPrompt();
  }

  private syncOrientationPrompt(): void {
    const isPortrait = window.innerHeight > window.innerWidth;
    const shouldPrompt =
      this.isTouchDevice && isPortrait && !this.portraitAllowed;
    this.elRotateOverlay.classList.toggle('hidden', !shouldPrompt);
  }

  private tryLockMobileLandscape(forceAttempt = false): void {
    if (!this.isTouchDevice && !forceAttempt) return;
    const docEl = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void>;
    };
    const reqFs = docEl.requestFullscreen || docEl.webkitRequestFullscreen;
    if (reqFs) {
      Promise.resolve(reqFs.call(docEl))
        .then(() => {
          const orientation = screen.orientation as ScreenOrientation & {
            lock?: (mode: string) => Promise<void>;
          };
          return orientation?.lock?.('landscape');
        })
        .catch(() => {
          // Ignore browsers (e.g. iOS Safari) that disallow programmatic orientation lock
        });
    } else {
      const orientation = screen.orientation as ScreenOrientation & {
        lock?: (mode: string) => Promise<void>;
      };
      orientation?.lock?.('landscape')?.catch(() => {});
    }
  }

  private async handleInstallAppClick(): Promise<void> {
    if (this.deferredInstallPrompt) {
      try {
        await this.deferredInstallPrompt.prompt();
        await this.deferredInstallPrompt.userChoice;
        this.deferredInstallPrompt = null;
        return;
      } catch {
        // Fallback to modal instructions below
      }
    }
    this.elInstallModal.classList.remove('hidden');
  }

  private syncTouchVisibility(): void {
    const show = this.phase === 'PLAYING' && this.touchForced;
    this.elTouch.classList.toggle('hidden', !show);
  }

  private toggleSound(): void {
    this.profile.soundEnabled = !this.profile.soundEnabled;
    this.audio.setEnabled(this.profile.soundEnabled);
    saveProfile(this.profile);
    this.updateSoundPill();
  }

  private updateSoundPill(): void {
    const icon = document.getElementById('sound-icon');
    if (icon) icon.textContent = this.profile.soundEnabled ? '🔊' : '🔇';
  }

  public enterTitleHangar(): void {
    this.phase = 'TITLE';
    this.world.reset(Math.random);
    this.combat.reset(Math.random);
    this.vfx.clearParticles();
    this.vfx.setSpeedLines(0);
    this.hangarPad.visible = true;

    this.playerPos.set(0, 0, 0);
    this.hero.root.position.copy(this.playerPos);
    this.hero.root.rotation.set(0, 0, 0);
    this.hero.resetScarf(this.playerPos);
    this.hero.applySkin(getSkinById(this.profile.selectedSkin));

    this.elTitle.classList.remove('hidden');
    this.elHud.classList.add('hidden');
    this.elDraft.classList.add('hidden');
    this.elPause.classList.add('hidden');
    this.elGameOver.classList.add('hidden');
    this.elBtnPause.classList.add('hidden');
    this.syncTouchVisibility();

    this.renderTitleUi();
    this.updateSoundPill();
  }

  private renderTitleUi(): void {
    const setText = (id: string, val: string) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };
    setText('title-best-score', this.profile.bestScore.toLocaleString());
    setText('title-best-dist', `${Math.floor(this.profile.bestDistance)}m`);
    setText('title-shards', String(this.profile.totalShards));
    setText('title-best-rank', this.profile.bestRank);
    setText(
      'daily-best-label',
      this.profile.dailyBestScore > 0
        ? `TODAY BEST: ${this.profile.dailyBestScore.toLocaleString()}`
        : `SEED: ${getTodaySeedDate()}`
    );

    const suitList = document.getElementById('suit-list');
    if (suitList) {
      suitList.innerHTML = '';
      for (const skin of HERO_SKINS) {
        const unlocked = this.profile.unlockedSkins.includes(skin.id);
        const selected = this.profile.selectedSkin === skin.id;
        const row = document.createElement('div');
        row.className = `suit-item${selected ? ' selected' : ''}`;

        let statusHtml = `<span class="suit-status">SELECT</span>`;
        if (selected) {
          statusHtml = `<span class="suit-status equipped">EQUIPPED</span>`;
        } else if (!unlocked) {
          statusHtml = `<span class="suit-status buy">◆ ${skin.unlockCost}</span>`;
        }

        row.innerHTML = `
          <div class="suit-swatch" style="background: linear-gradient(135deg, ${skin.secondaryColor}, ${skin.scarfColor})"></div>
          <div class="suit-meta">
            <div class="suit-name">${skin.name}</div>
            <div class="suit-tag">${skin.tagline}</div>
          </div>
          ${statusHtml}
        `;
        row.addEventListener('click', () => this.onSelectSkin(skin.id));
        suitList.appendChild(row);
      }
    }

    const badgeStrip = document.getElementById('badge-strip');
    if (badgeStrip) {
      badgeStrip.innerHTML = '';
      for (const [id, def] of Object.entries(BADGE_DEFS)) {
        const has = this.profile.badges.includes(id);
        const pill = document.createElement('span');
        pill.className = `badge-pill${has ? '' : ' locked'}`;
        pill.title = def.desc;
        pill.textContent = has ? `★ ${def.name}` : def.name;
        badgeStrip.appendChild(pill);
      }
    }
  }

  private onSelectSkin(skinId: SkinId): void {
    this.audio.unlock();
    const skin = getSkinById(skinId);
    const unlocked = this.profile.unlockedSkins.includes(skinId);
    if (!unlocked) {
      if (this.profile.totalShards < skin.unlockCost) {
        this.audio.playHit();
        this.vfx.spawnComicPopup({
          text: `NEED ${skin.unlockCost} SHARDS`,
          color: '#fbbf24',
          x: 0.72,
          y: 0.5,
          scale: 0.85,
        });
        return;
      }
      this.profile.totalShards -= skin.unlockCost;
      this.profile.unlockedSkins.push(skinId);
      this.audio.playMutationPick();
      this.vfx.spawnBurst(new THREE.Vector3(0, 1.2, 0), skin.secondaryColor, 20, 9);
    } else {
      this.audio.playUiClick();
    }

    this.profile.selectedSkin = skinId;
    this.hero.applySkin(skin);
    saveProfile(this.profile);
    this.renderTitleUi();
  }

  public startRun(dailyChaos: boolean): void {
    this.isDailyChaos = dailyChaos;
    this.rng = dailyChaos
      ? createSeededRng(`CHROMARIFT-${getTodaySeedDate()}`)
      : Math.random;

    this.phase = 'PLAYING';
    this.hangarPad.visible = false;
    this.director.reset(this.rng);
    this.world.reset(this.rng);
    this.combat.reset(this.rng);
    this.vfx.clearParticles();

    this.playerPos.set(0, 0, 0);
    this.playerVel.set(0, 0, -28);
    this.hero.root.position.copy(this.playerPos);
    this.hero.root.rotation.set(0, 0, 0);
    this.hero.resetScarf(this.playerPos);
    this.hero.applySkin(getSkinById(this.profile.selectedSkin));

    this.grounded = true;
    this.coyoteTimer = 0.12;
    this.jumpsUsed = 0;
    this.dashTimer = 0;
    this.dashEnergy = 100;
    this.slashActiveTimer = 0;
    this.slashCooldown = 0;
    this.invulnTimer = 1.2;
    this.slamming = false;
    this.wallRunSide = 0;
    this.grinding = false;
    this.timeSlowTimer = 0;

    this.hp = 100;
    this.maxHp = 100;
    this.maxShields = 1;
    this.shields = 1;
    this.shieldRegenTimer = 0;
    this.overdrive = 20;
    this.overdriveActive = false;
    this.overdriveTimer = 0;

    this.score = 0;
    this.distance = 0;
    this.shards = 0;
    this.combo = 0;
    this.comboTimer = 0;
    this.stylePoints = 0;
    this.styleRank = 'D';
    this.activeMutations = {};
    this.runStats = this.createEmptyStats();
    this.alerts = [];
    this.renderAlerts();

    this.elTitle.classList.add('hidden');
    this.elPause.classList.add('hidden');
    this.elDraft.classList.add('hidden');
    this.elGameOver.classList.add('hidden');
    this.elHud.classList.remove('hidden');
    this.elBtnPause.classList.remove('hidden');
    this.syncTouchVisibility();

    this.director.pushAlert(
      dailyChaos ? 'DAILY SEED' : 'CHROMA-MIND',
      dailyChaos
        ? `Locked to ${getTodaySeedDate()} chaos matrix.`
        : 'Adaptive AI active. Move unpredictably!',
      'info'
    );
    this.vfx.spawnComicPopup({
      text: 'RIFT ENGAGED!',
      subtext: dailyChaos ? 'DAILY CHAOS' : 'INFINITE MODE',
      color: '#00f6ff',
      x: 0.5,
      y: 0.38,
      scale: 1.1,
    });
  }

  private pauseRun(): void {
    this.phase = 'PAUSED';
    this.elPause.classList.remove('hidden');
    this.syncTouchVisibility();
  }

  private resumeRun(): void {
    this.phase = 'PLAYING';
    this.elPause.classList.add('hidden');
    this.syncTouchVisibility();
  }

  private handleRealityShift(mode: RealityModeConfig): void {
    this.runStats.shiftsSurvived += 1;
    this.audio.playShift();
    this.vfx.triggerGlitchPulse();
    this.vfx.triggerShake(0.32);

    const banner = document.getElementById('shift-announce');
    const title = document.getElementById('shift-announce-title');
    const sub = document.getElementById('shift-announce-sub');
    if (banner && title && sub) {
      title.textContent = mode.name;
      sub.textContent = mode.subtitle;
      banner.classList.remove('hidden');
      setTimeout(() => banner.classList.add('hidden'), 2400);
    }

    if (this.runStats.shiftsSurvived >= 4) {
      this.unlockBadge('DIMENSION_HOPPER');
    }
  }

  private openMutationDraft(): void {
    const choices = rollMutationChoices(this.activeMutations, this.rng, 3);
    if (choices.length === 0) {
      // Maxed mutations -> massive shard & overdrive reward!
      this.shards += 25;
      this.overdrive = 100;
      this.hp = Math.min(this.maxHp, this.hp + 25);
      this.vfx.spawnComicPopup({
        text: 'MAX EVOLUTION +25 ◆',
        color: '#fbbf24',
        x: 0.5,
        y: 0.4,
      });
      return;
    }

    this.phase = 'MUTATION_DRAFT';
    this.draftChoices = choices;
    this.draftOpenDelay = 0.25;
    this.syncTouchVisibility();

    const cardsRoot = document.getElementById('draft-cards');
    if (cardsRoot) {
      cardsRoot.innerHTML = '';
      choices.forEach((m, idx) => {
        const stacks = this.activeMutations[m.id] ?? 0;
        const card = document.createElement('button');
        card.className = 'draft-card';
        card.style.borderColor = m.accent;
        card.innerHTML = `
          <div class="draft-cat" style="color:${m.accent}">
            <span>${m.category}</span>
            <span>LVL ${stacks + 1}/${m.maxStacks}</span>
          </div>
          <div class="draft-name">${m.title}</div>
          <div class="draft-desc">${m.description}</div>
          <div class="draft-key">[PRESS ${idx + 1} OR TAP]</div>
        `;
        card.addEventListener('click', () => this.pickMutation(idx));
        cardsRoot.appendChild(card);
      });
    }
    this.elDraft.classList.remove('hidden');
  }

  private pickMutation(index: number): void {
    const chosen = this.draftChoices[index];
    if (!chosen) return;
    this.activeMutations[chosen.id] = (this.activeMutations[chosen.id] ?? 0) + 1;

    if (chosen.id === 'AEGIS_MATRIX') {
      this.maxShields += 1;
      this.shields = this.maxShields;
      this.hp = Math.min(this.maxHp, this.hp + 25);
    }

    this.audio.playMutationPick();
    this.elDraft.classList.add('hidden');
    this.phase = 'PLAYING';
    this.invulnTimer = Math.max(this.invulnTimer, 1.0);
    this.syncTouchVisibility();

    this.vfx.spawnComicPopup({
      text: chosen.title,
      subtext: 'MUTATION INSTALLED',
      color: chosen.accent,
      x: 0.5,
      y: 0.36,
      scale: 1.15,
    });
  }

  public start(): void {
    this.lastTime = performance.now();
    const loop = (now: number) => {
      const rawDt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
      this.lastTime = now;
      this.tick(rawDt);
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  public stop(): void {
    cancelAnimationFrame(this.rafId);
    this.audio.dispose();
  }

  private tick(rawDt: number): void {
    if (this.phase === 'TITLE') {
      this.elapsed += rawDt;
      this.hangarPad.rotation.y += rawDt * 0.6;
      if (!this.hangarDragging) {
        this.hangarYaw = Math.sin(this.elapsed * 0.35) * 0.55;
      }
      this.hero.root.rotation.y = this.hangarYaw;
      this.hero.update(
        rawDt,
        this.elapsed,
        'IDLE_HANGAR',
        0,
        0,
        false,
        false,
        0
      );
      this.vfx.syncSkyToPlayer(this.playerPos, this.director.mode, rawDt, this.elapsed);
      this.vfx.update(rawDt);

      // Showcase camera framed cleanly around Hero
      this.camera.position.set(1.2, 2.05, 5.4);
      this.camera.lookAt(0.35, 1.2, 0);
      this.audio.updateState('D', 'NEON_OVERDRIVE', true, false);
      this.composer.render();
      return;
    }

    if (this.phase === 'MUTATION_DRAFT') {
      this.draftOpenDelay = Math.max(0, this.draftOpenDelay - rawDt);
      this.composer.render();
      return;
    }

    if (this.phase === 'PAUSED' || this.phase === 'GAME_OVER') {
      this.composer.render();
      return;
    }

    // Hit-stop freeze frame juice!
    if (this.vfx.hitStopTimer > 0) {
      this.vfx.hitStopTimer -= rawDt;
      this.vfx.update(rawDt * 0.15);
      this.composer.render();
      return;
    }

    const timeScale = this.timeSlowTimer > 0 ? 0.52 : 1.0;
    if (this.timeSlowTimer > 0) this.timeSlowTimer -= rawDt;
    const dt = rawDt * timeScale;
    this.elapsed += dt;
    this.runStats.durationSeconds += rawDt;

    this.stepGameplay(dt);
    this.vfx.syncSkyToPlayer(this.playerPos, this.director.mode, dt, this.elapsed);
    this.vfx.update(dt);
    this.audio.updateState(
      this.styleRank,
      this.director.mode.id,
      false,
      this.combat.bossActive
    );
    this.updateCamera(dt);
    this.updateGameplayHud();

    this.composer.render();
  }

  private stepGameplay(dt: number): void {
    const mode = this.director.mode;
    const inp = this.input.tick(dt, mode.isInvertedControls);

    // Shield regen & timers
    this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    this.slashCooldown = Math.max(0, this.slashCooldown - dt);
    this.slashActiveTimer = Math.max(0, this.slashActiveTimer - dt);
    this.dashEnergy = Math.min(100, this.dashEnergy + dt * (28 + (this.activeMutations.CHRONO_GRAZE ?? 0) * 6));

    if (this.shields < this.maxShields) {
      this.shieldRegenTimer += dt;
      if (this.shieldRegenTimer >= 16) {
        this.shieldRegenTimer = 0;
        this.shields += 1;
        this.vfx.spawnComicPopup({
          text: 'AEGIS RECHARGED',
          color: '#38bdf8',
          x: 0.25,
          y: 0.28,
          scale: 0.85,
        });
      }
    }

    if (this.overdriveActive) {
      this.overdriveTimer -= dt;
      this.overdrive = Math.max(0, (this.overdriveTimer / 6.5) * 100);
      if (this.overdriveTimer <= 0) {
        this.overdriveActive = false;
        this.overdrive = 0;
      }
    }

    if (this.combo > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) {
        this.combo = 0;
      }
    }
    // Style points slowly decay
    this.stylePoints = Math.max(0, this.stylePoints - dt * 16);
    this.recalcStyleRank();

    // Activate Overdrive
    if (inp.overdriveBuffered && !this.overdriveActive && this.overdrive >= 99) {
      this.input.consumeOverdrive();
      this.overdriveActive = true;
      const bonusDur = (this.activeMutations.OVERDRIVE_ENGINE ?? 0) * 2.0;
      this.overdriveTimer = 6.5 + bonusDur;
      this.invulnTimer = Math.max(this.invulnTimer, 1.5);
      this.audio.playOverdrive();
      this.vfx.triggerGlitchPulse();
      this.vfx.triggerFlash('rgba(250, 204, 21, 0.35)');
      this.vfx.spawnComicPopup({
        text: 'HYPER OVERDRIVE!!',
        subtext: 'INVULNERABLE SURGE',
        color: '#fbbf24',
        x: 0.5,
        y: 0.34,
        scale: 1.3,
      });
    }

    // Base Cruise Speed + Scaling
    const baseSpeed =
      (27 + Math.min(20, this.distance * 0.0085)) *
      mode.speedMultiplier *
      (1 + inp.moveZ * 0.22) *
      (this.overdriveActive ? 1.35 : 1) *
      (this.grinding ? 1.24 : 1);

    let didDashThisFrame = false;
    let didSlashThisFrame = false;

    // Phase Dash
    if (inp.dashBuffered && this.dashEnergy >= 42 && this.dashTimer <= 0) {
      this.input.consumeDash();
      this.dashEnergy -= 42;
      this.dashTimer = 0.26;
      this.invulnTimer = Math.max(this.invulnTimer, 0.28);
      this.slamming = false;
      didDashThisFrame = true;
      this.audio.playDash();
      this.vfx.spawnBurst(
        this.playerPos.clone().add(new THREE.Vector3(0, 1, 0)),
        this.hero.getSkin().visorColor,
        10,
        9
      );

      // Chain-Lightning Dash Mutation!
      const voltLvl = this.activeMutations.CHAIN_LIGHTNING_DASH ?? 0;
      if (voltLvl > 0) {
        this.triggerVoltDash(5.5 + voltLvl * 1.8);
      }
    }

    if (this.dashTimer > 0) {
      this.dashTimer -= dt;
      this.playerVel.z = -(baseSpeed + 22);
    } else {
      this.playerVel.z = THREE.MathUtils.lerp(this.playerVel.z, -baseSpeed, dt * 10);
    }

    // Lateral Carving
    const airCtrl = this.grounded ? 1 : 0.85 + (this.activeMutations.TRIPLE_FLIP ?? 0) * 0.15;
    const targetVx = inp.moveX * (this.dashTimer > 0 ? 22 : 16.5) * airCtrl;
    this.playerVel.x = THREE.MathUtils.lerp(this.playerVel.x, targetVx, dt * 14);

    // Rift Slash / Parry / Meteor Slam
    if (inp.slashBuffered && this.slashCooldown <= 0) {
      this.input.consumeSlash();
      this.slashCooldown = 0.26;
      this.slashActiveTimer = 0.24;
      didSlashThisFrame = true;
      this.hero.triggerSlash();
      this.audio.playSlash();

      if ((this.activeMutations.ECHO_BLADE ?? 0) > 0) {
        this.combat.spawnSlashWave(this.playerPos, this.hero.getSkin().bladeColor);
      }

      // Trigger Meteor Slam if holding Back/Down while airborne!
      if (!this.grounded && !this.grinding && this.wallRunSide === 0 && inp.moveZ < -0.35) {
        this.slamming = true;
        this.playerVel.y = -38;
      }
    }

    // Jump / Double Jump / Wall-Jump
    const maxJumps = 2 + (this.activeMutations.TRIPLE_FLIP ?? 0);
    if (this.grounded || this.grinding || this.wallRunSide !== 0) {
      this.coyoteTimer = 0.13;
      this.jumpsUsed = 0;
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
    }

    if (inp.jumpBuffered) {
      if (this.wallRunSide !== 0) {
        this.input.consumeJump();
        this.playerVel.y = 14.5;
        this.playerVel.x = -this.wallRunSide * 14;
        this.wallRunSide = 0;
        this.jumpsUsed = 1;
        this.audio.playJump(false);
        this.addStyle(35, 'WALL KICK!', '#a855f7');
      } else if (this.coyoteTimer > 0) {
        this.input.consumeJump();
        this.grounded = false;
        this.grinding = false;
        this.coyoteTimer = 0;
        this.jumpsUsed = 1;
        this.playerVel.y = 14.2;
        this.audio.playJump(false);
      } else if (this.jumpsUsed < maxJumps) {
        this.input.consumeJump();
        this.jumpsUsed += 1;
        this.slamming = false;
        this.playerVel.y = 13.6;
        this.hero.triggerDoubleJumpSpin();
        this.audio.playJump(true);
        this.vfx.spawnBurst(this.playerPos, this.hero.getSkin().secondaryColor, 8, 7);
      }
    }

    // Gravity & Aero Glide
    const gravity = 34 * mode.gravityScale;
    if (!this.grounded && !this.grinding && this.wallRunSide === 0) {
      if (this.dashTimer > 0) {
        this.playerVel.y = Math.max(this.playerVel.y, 0);
      } else {
        this.playerVel.y -= gravity * dt;
        if (
          (this.activeMutations.PRISM_GLIDE ?? 0) > 0 &&
          inp.jumpHeld &&
          this.playerVel.y < -3.4
        ) {
          this.playerVel.y = -3.4;
        }
      }
    }

    // Integrate Position
    const prevY = this.playerPos.y;
    this.playerPos.addScaledVector(this.playerVel, dt);
    this.playerPos.x = THREE.MathUtils.clamp(this.playerPos.x, -10.5, 10.5);

    // Distance & Passive Score
    const forwardDelta = Math.max(0, -this.playerVel.z * dt);
    this.distance += forwardDelta;
    this.runStats.distance = this.distance;
    const modeScoreMult =
      mode.id === 'PRISM_INVERT' ? 1.35 : mode.id === 'ZERO_G_FLUX' ? 1.25 : 1;
    const rankMult = 1 + rankWeight(this.styleRank) * 0.45;
    this.score += forwardDelta * 4 * rankMult * modeScoreMult * (this.overdriveActive ? 2 : 1);

    // Check Grind Rails
    this.grinding = false;
    if (this.playerVel.y <= 3.5) {
      for (const r of this.world.rails) {
        if (
          this.playerPos.z <= r.zStart + 0.6 &&
          this.playerPos.z >= r.zEnd - 0.6 &&
          Math.abs(this.playerPos.x - r.x) < 1.35 &&
          Math.abs(this.playerPos.y - r.y) < 1.35
        ) {
          this.grinding = true;
          this.grounded = false;
          this.slamming = false;
          this.playerPos.x = THREE.MathUtils.lerp(this.playerPos.x, r.x, dt * 18);
          this.playerPos.y = r.y + 0.16;
          this.playerVel.y = 0;
          this.score += dt * 220;
          this.stylePoints = Math.min(1000, this.stylePoints + dt * 55);
          if (Math.random() < 0.35) {
            this.vfx.spawnBurst(this.playerPos, '#00f6ff', 1, 5);
          }
          break;
        }
      }
    }

    // Check Wall-Run Plates
    const prevWall = this.wallRunSide;
    this.wallRunSide = 0;
    if (!this.grounded && !this.grinding) {
      for (const w of this.world.walls) {
        if (
          this.playerPos.z <= w.zStart + 0.5 &&
          this.playerPos.z >= w.zEnd - 0.5 &&
          Math.abs(this.playerPos.x - w.x) < 1.45 &&
          this.playerPos.y >= w.y - w.height * 0.55 &&
          this.playerPos.y <= w.y + w.height * 0.55
        ) {
          this.wallRunSide = w.side;
          this.playerPos.x = w.x - w.side * 0.72;
          this.playerVel.y = Math.max(this.playerVel.y, 0.4);
          this.dashEnergy = Math.min(100, this.dashEnergy + dt * 45);
          if (prevWall === 0) {
            this.addStyle(45, 'WALL RUN!', '#a855f7');
          }
          break;
        }
      }
    }

    // Check Ground Platform Landing
    let landedOnPlatform = false;
    if (!this.grinding && this.wallRunSide === 0 && this.playerVel.y <= 0.5) {
      for (const p of this.world.platforms) {
        if (p.dropped) continue;
        if (
          this.playerPos.z <= p.zStart + 0.5 &&
          this.playerPos.z >= p.zEnd - 0.5 &&
          Math.abs(this.playerPos.x - p.x) <= p.width * 0.5 + 0.38
        ) {
          if (prevY >= p.y - 0.65 && this.playerPos.y <= p.y + 0.32) {
            this.playerPos.y = p.y;
            this.playerVel.y = 0;
            landedOnPlatform = true;
            if (p.isGlitch && p.crackTimer === 0) {
              p.crackTimer = 0.01;
            }
            if (this.slamming) {
              this.slamming = false;
              this.triggerMeteorSlamImpact();
            }
            break;
          }
        }
      }
    }
    this.grounded = landedOnPlatform;

    // Jump Pads
    for (const j of this.world.jumpPads) {
      if (
        !j.used &&
        Math.abs(this.playerPos.x - j.x) < 1.65 &&
        Math.abs(this.playerPos.z - j.z) < 1.65 &&
        Math.abs(this.playerPos.y - j.y) < 1.4
      ) {
        j.used = true;
        this.grounded = false;
        this.playerVel.y = 22.5;
        this.jumpsUsed = 0;
        this.audio.playJump(true);
        this.vfx.spawnShockwaveRing(this.playerPos, '#22d3ee', 3.5);
        this.addStyle(45, 'SKY LAUNCH!', '#22d3ee');
      }
    }

    // Void Rescue if falling off into abyss
    if (this.playerPos.y < -11) {
      this.handleVoidFall();
    }

    // Boss Spawn Check
    if (!this.combat.bossActive && this.world.shouldSpawnBoss(this.distance)) {
      this.world.spawnBossArena(this.playerPos.z);
      this.combat.spawnBoss(this.playerPos.z, this.runStats.bossesDefeated + 1);
      this.director.pushAlert(
        'BOSS INBOUND',
        `${this.combat.bossName} materialized! Slash orbs to PARRY!`,
        'boss'
      );
      this.vfx.triggerGlitchPulse();
    }

    // Update Chaos Director, World, and Combat
    this.director.observePlayer(
      dt,
      this.playerPos.x,
      !this.grounded && !this.grinding && this.wallRunSide === 0,
      didDashThisFrame,
      didSlashThisFrame,
      this.combat.bossActive
    );

    this.world.update(
      dt,
      this.playerPos.z,
      this.distance,
      mode,
      this.combat.bossActive
    );

    this.combat.update(
      dt,
      this.elapsed,
      this.playerPos,
      -this.playerVel.z,
      this.distance,
      this.director.telemetry.airTimeRatio,
      this.director.pickTargetedX(5.2),
      {
        onBossFireOrb: () => {},
        onBossHit: (pos) => {
          this.audio.playBossHit();
          this.vfx.spawnBurst(pos, '#00f6ff', 16, 14);
          this.vfx.triggerShake(0.32);
          this.score += 400;
        },
        onBossDefeated: (pos) => this.handleBossDefeated(pos),
        onDroneShatter: (pos) => this.handleDroneShatter(pos),
      }
    );

    // Collisions: Pickups, Portals, Slash/Parry, Hazards, Orbs, Boss Beams
    this.resolvePickupsAndPortals(dt);
    this.resolveCombatAndHazards();

    // Update Hero Visual Rig
    let anim: HeroAnimState = 'RUN';
    if (this.dashTimer > 0) anim = 'DASH';
    else if (this.slamming) anim = 'SLAM';
    else if (this.grinding) anim = 'GRIND';
    else if (this.wallRunSide !== 0) anim = 'WALL_RUN';
    else if (!this.grounded) {
      if ((this.activeMutations.PRISM_GLIDE ?? 0) > 0 && inp.jumpHeld && this.playerVel.y < -1) {
        anim = 'GLIDE';
      } else {
        anim = this.jumpsUsed >= 2 ? 'DOUBLE_JUMP' : 'JUMP';
      }
    }

    this.hero.root.position.copy(this.playerPos);
    this.hero.update(
      dt,
      this.elapsed,
      anim,
      this.playerVel.x,
      -this.playerVel.z,
      this.shields > 0,
      this.overdriveActive,
      this.wallRunSide
    );

    // Speed lines scale with velocity + style rank
    const speedFactor = THREE.MathUtils.clamp((-this.playerVel.z - 28) / 28, 0, 1);
    const rankFactor = rankWeight(this.styleRank) >= 4 ? 0.45 : 0;
    this.vfx.setSpeedLines(
      this.overdriveActive || this.dashTimer > 0
        ? 0.9
        : Math.max(speedFactor * 0.65, rankFactor)
    );
  }

  private triggerVoltDash(radius: number): void {
    for (const h of this.world.hazards) {
      if (!h.broken && h.breakable && Math.hypot(h.x - this.playerPos.x, h.z - this.playerPos.z) < radius) {
        h.broken = true;
        h.mesh.visible = false;
        this.vfx.spawnBurst(h.mesh.position, '#22d3ee', 12, 10);
        this.addStyle(65, 'VOLT SHATTER!', '#22d3ee');
      }
    }
    for (const d of this.combat.drones) {
      if (!d.dead && Math.hypot(d.x - this.playerPos.x, d.z - this.playerPos.z) < radius + 2) {
        d.dead = true;
        this.handleDroneShatter(d.mesh.position.clone());
      }
    }
  }

  private triggerMeteorSlamImpact(): void {
    this.audio.playSlam();
    this.vfx.triggerShake(0.45);
    const radius = 6.5 + (this.activeMutations.METEOR_SLAM ?? 0) * 3.0;
    this.vfx.spawnShockwaveRing(this.playerPos, '#f97316', radius);

    for (const h of this.world.hazards) {
      if (!h.broken && Math.hypot(h.x - this.playerPos.x, h.z - this.playerPos.z) < radius) {
        h.broken = true;
        h.mesh.visible = false;
        this.vfx.spawnBurst(h.mesh.position, '#f97316', 10, 10);
      }
    }
    for (const d of this.combat.drones) {
      if (!d.dead && Math.hypot(d.x - this.playerPos.x, d.z - this.playerPos.z) < radius + 2) {
        d.dead = true;
        this.handleDroneShatter(d.mesh.position.clone());
      }
    }
    if (this.combat.bossActive && Math.abs(this.playerPos.z - this.combat.getBossWorldPos().z) < 35) {
      // Shockwave deals bonus damage if close enough
      const defeated = this.combat.damageBoss(8);
      if (defeated) this.handleBossDefeated(this.combat.getBossWorldPos().clone());
    }
    this.addStyle(80, 'METEOR SLAM!', '#f97316');
  }

  private resolvePickupsAndPortals(dt: number): void {
    const magnetRange = 2.6 + (this.activeMutations.MAGNET_SURGE ?? 0) * 4.2 + (this.overdriveActive ? 5 : 0);

    for (const pk of this.world.pickups) {
      if (pk.collected) continue;
      const dx = this.playerPos.x - pk.x;
      const dy = this.playerPos.y + 1.0 - pk.y;
      const dz = this.playerPos.z - pk.z;
      const dist = Math.hypot(dx, dy, dz);

      if (dist < magnetRange) {
        pk.x = THREE.MathUtils.lerp(pk.x, this.playerPos.x, dt * 16);
        pk.y = THREE.MathUtils.lerp(pk.y, this.playerPos.y + 1.0, dt * 16);
        pk.z = THREE.MathUtils.lerp(pk.z, this.playerPos.z, dt * 16);
        pk.mesh.position.set(pk.x, pk.y, pk.z);
      }

      if (dist < 1.55) {
        pk.collected = true;
        pk.mesh.visible = false;
        if (pk.kind === 'SHARD') {
          this.shards += 1;
          this.runStats.shardsCollected += 1;
          this.combo += 1;
          this.comboTimer = 3.2;
          this.runStats.maxCombo = Math.max(this.runStats.maxCombo, this.combo);
          this.score += 50 + this.combo * 10;
          this.gainOverdrive(2.4);
          this.audio.playShard(this.combo);
        } else if (pk.kind === 'HEAL') {
          this.hp = Math.min(this.maxHp, this.hp + 25);
          this.audio.playMutationPick();
          this.vfx.spawnComicPopup({ text: '+25 CORE HP', color: '#34d399', x: 0.5, y: 0.45 });
        } else if (pk.kind === 'OVERDRIVE') {
          this.gainOverdrive(35);
          this.score += 250;
          this.audio.playMutationPick();
          this.vfx.spawnComicPopup({ text: '+35% OVERDRIVE', color: '#fbbf24', x: 0.5, y: 0.45 });
        }
      }
    }

    for (const pt of this.world.portals) {
      if (!pt.triggered && Math.abs(this.playerPos.z - pt.z) < 2.2) {
        pt.triggered = true;
        this.openMutationDraft();
      }
    }
  }

  private resolveCombatAndHazards(): void {
    const pCenter = new THREE.Vector3(this.playerPos.x, this.playerPos.y + 1.0, this.playerPos.z);

    // 1. Slash / Dash Offense against Drones & Parryable Orbs
    if (this.slashActiveTimer > 0) {
      for (const o of this.combat.orbs) {
        if (o.dead || o.parried) continue;
        const dz = pCenter.z - o.pos.z;
        const dx = Math.abs(pCenter.x - o.pos.x);
        const dy = Math.abs(pCenter.y - o.pos.y);
        if (dz > -1.8 && dz < 5.6 && dx < 3.2 && dy < 2.8) {
          o.parried = true;
          (o.mesh.material as THREE.MeshBasicMaterial).color.set('#00f6ff');
          o.mesh.scale.setScalar(1.65);
          o.vel.set(0, 0, -82);
          o.life = 2.8;

          this.runStats.parries += 1;
          this.unlockBadge('FIRST_PARRY');
          this.audio.playParry();
          this.vfx.triggerHitStop(0.055);
          this.vfx.triggerShake(0.28);
          this.vfx.triggerFlash('rgba(0, 246, 255, 0.25)');
          this.vfx.spawnShockwaveRing(o.pos, '#00f6ff', 3.4);

          const nova = this.activeMutations.PARRY_NOVA ?? 0;
          this.gainOverdrive(14 + nova * 12);
          this.addStyle(140, 'PARRY!! +500', '#00f6ff');
          this.score += 500;
        }
      }

      for (const d of this.combat.drones) {
        if (d.dead) continue;
        const dz = pCenter.z - d.z;
        if (dz > -1.5 && dz < 5.0 && Math.abs(pCenter.x - d.x) < 2.6 && Math.abs(pCenter.y - d.y) < 2.6) {
          d.dead = true;
          this.handleDroneShatter(d.mesh.position.clone());
        }
      }

      for (const h of this.world.hazards) {
        if (h.broken || !h.breakable) continue;
        const dz = pCenter.z - h.z;
        if (dz > -1.2 && dz < 4.5 && Math.abs(pCenter.x - h.x) < h.halfW + 1.6 && Math.abs(pCenter.y - h.y) < h.halfH + 1.5) {
          h.broken = true;
          h.mesh.visible = false;
          this.vfx.spawnBurst(h.mesh.position, '#ff2e88', 12, 11);
          this.vfx.triggerHitStop(0.032);
          this.audio.playBossHit();
          this.addStyle(75, 'SHATTER!', '#ff2e88');
          this.score += 200;
        }
      }
    }

    // 2. Hazards Collisions & Graze Detection
    for (const h of this.world.hazards) {
      if (h.broken) continue;
      const dx = Math.abs(pCenter.x - h.x);
      const dy = Math.abs(pCenter.y - h.y);
      const dz = Math.abs(pCenter.z - h.z);

      const hit = dx < h.halfW + 0.42 && dy < h.halfH + 0.72 && dz < h.halfD + 0.55;
      if (hit) {
        if (this.overdriveActive || (this.dashTimer > 0 && h.breakable)) {
          h.broken = true;
          h.mesh.visible = false;
          this.vfx.spawnBurst(h.mesh.position, '#fbbf24', 14, 12);
          this.addStyle(70, 'SMASH THROUGH!', '#fbbf24');
          this.score += 220;
        } else {
          this.takeDamage(22);
          if (h.breakable) {
            h.broken = true;
            h.mesh.visible = false;
          }
        }
      } else if (!h.grazed && dz < 1.3 && dx < h.halfW + 1.7 && dy < h.halfH + 1.6) {
        h.grazed = true;
        this.triggerGraze();
      }
    }

    // 3. Enemy Orbs & Boss Beams
    for (const o of this.combat.orbs) {
      if (o.dead || o.parried) continue;
      const dist = pCenter.distanceTo(o.pos);
      if (dist < 0.95) {
        o.dead = true;
        if (!this.overdriveActive && this.dashTimer <= 0) {
          this.takeDamage(18);
        }
      } else if (!o.grazed && dist < 2.2) {
        o.grazed = true;
        this.triggerGraze();
      }
    }

    for (const b of this.combat.beams) {
      if (!b.active) continue;
      if (
        Math.abs(pCenter.x - b.x) < 1.15 &&
        this.playerPos.y < 1.8 &&
        pCenter.z <= b.zStart &&
        pCenter.z >= b.zEnd
      ) {
        if (!this.overdriveActive && this.dashTimer <= 0) {
          this.takeDamage(24);
        }
      }
    }
  }

  private handleDroneShatter(pos: THREE.Vector3): void {
    this.runStats.enemiesDefeated += 1;
    this.score += 320;
    this.shards += 3;
    this.runStats.shardsCollected += 3;
    this.gainOverdrive(9);
    this.audio.playBossHit();
    this.vfx.triggerHitStop(0.035);
    this.vfx.spawnBurst(pos, '#ff2e88', 14, 12);
    this.addStyle(90, 'DRONE SLICE!', '#fb7185');
  }

  private handleBossDefeated(pos: THREE.Vector3): void {
    this.runStats.bossesDefeated += 1;
    this.unlockBadge('BOSS_SLAYER');
    this.score += 2500;
    this.shards += 40;
    this.runStats.shardsCollected += 40;
    this.hp = Math.min(this.maxHp, this.hp + 30);

    this.audio.playOverdrive();
    this.vfx.triggerHitStop(0.09);
    this.vfx.triggerShake(0.6);
    this.vfx.triggerFlash('rgba(0, 246, 255, 0.5)');
    this.vfx.spawnBurst(pos, '#fbbf24', 36, 18);
    this.addStyle(280, 'WARDEN SHATTERED!! +2500', '#fbbf24');

    this.director.pushAlert(
      'WARDEN DEFEATED',
      'Rift Core stabilized! Mutation Portal incoming!',
      'hype'
    );
    setTimeout(() => {
      if (this.phase === 'PLAYING') this.openMutationDraft();
    }, 1100);
  }

  private triggerGraze(): void {
    this.runStats.grazes += 1;
    if (this.runStats.grazes >= 10) this.unlockBadge('GRAZE_DANCER');
    const chronoLvl = this.activeMutations.CHRONO_GRAZE ?? 0;
    if (chronoLvl > 0) {
      this.timeSlowTimer = Math.max(this.timeSlowTimer, 0.35 + chronoLvl * 0.12);
      this.dashEnergy = Math.min(100, this.dashEnergy + 16);
    }
    this.audio.playGraze();
    this.gainOverdrive(5);
    this.score += 180;
    this.addStyle(48, 'GRAZE +180', '#facc15');
  }

  private handleVoidFall(): void {
    this.takeDamage(25, true);
    if (this.phase !== 'PLAYING') return;

    // Warp hero cleanly back onto track ahead
    this.playerPos.set(0, 4.5, this.playerPos.z - 4);
    this.playerVel.set(0, 2, -28);
    this.jumpsUsed = 0;
    this.invulnTimer = 1.4;
    this.vfx.triggerGlitchPulse();
    this.vfx.spawnComicPopup({
      text: 'RIFT RESCUE',
      subtext: '-25 CORE HP',
      color: '#ff2e88',
      x: 0.5,
      y: 0.4,
    });
  }

  private takeDamage(amount: number, ignoreShield = false): void {
    if (this.invulnTimer > 0) return;

    if (!ignoreShield && this.shields > 0) {
      this.shields -= 1;
      this.invulnTimer = 1.25;
      this.hero.triggerHitFlash();
      this.audio.playHit();
      this.vfx.triggerShake(0.35);
      this.vfx.spawnShockwaveRing(this.playerPos, '#38bdf8', 3.5);
      this.vfx.spawnComicPopup({
        text: 'AEGIS BLOCK!',
        color: '#38bdf8',
        x: 0.5,
        y: 0.44,
      });
      return;
    }

    this.hp = Math.max(0, this.hp - amount);
    this.invulnTimer = 1.15;
    this.combo = 0;
    this.stylePoints = Math.max(0, this.stylePoints * 0.65);
    this.hero.triggerHitFlash();
    this.audio.playHit();
    this.vfx.triggerShake(0.45);
    this.vfx.triggerGlitchPulse();
    this.vfx.triggerFlash('rgba(255, 31, 90, 0.35)');

    if (this.hp <= 0) {
      this.endRun();
    }
  }

  private gainOverdrive(amount: number): void {
    if (this.overdriveActive) return;
    const mult = 1 + (this.activeMutations.OVERDRIVE_ENGINE ?? 0) * 0.45;
    this.overdrive = Math.min(100, this.overdrive + amount * mult);
  }

  private addStyle(points: number, popupText: string, color: string): void {
    this.stylePoints = Math.min(1000, this.stylePoints + points);
    this.combo += 1;
    this.comboTimer = 3.5;
    this.runStats.maxCombo = Math.max(this.runStats.maxCombo, this.combo);
    this.recalcStyleRank();
    this.vfx.spawnComicPopup({
      text: popupText,
      color,
      x: 0.46 + (Math.random() - 0.5) * 0.14,
      y: 0.38 + (Math.random() - 0.5) * 0.1,
    });
  }

  private recalcStyleRank(): void {
    let r: StyleRank = 'D';
    if (this.stylePoints >= 840) r = 'HYPER';
    else if (this.stylePoints >= 660) r = 'SS';
    else if (this.stylePoints >= 480) r = 'S';
    else if (this.stylePoints >= 320) r = 'A';
    else if (this.stylePoints >= 190) r = 'B';
    else if (this.stylePoints >= 85) r = 'C';

    this.styleRank = r;
    if (rankWeight(r) > rankWeight(this.runStats.maxRank)) {
      this.runStats.maxRank = r;
    }
    if (rankWeight(r) >= rankWeight('S')) this.unlockBadge('STYLE_S');
    if (r === 'HYPER') this.unlockBadge('STYLE_HYPER');
  }

  private unlockBadge(badgeId: string): void {
    if (!this.profile.badges.includes(badgeId)) {
      this.profile.badges.push(badgeId);
    }
  }

  private endRun(): void {
    this.phase = 'GAME_OVER';
    this.syncTouchVisibility();
    this.vfx.setSpeedLines(0);
    this.elBtnPause.classList.add('hidden');

    const finalScore = Math.floor(this.score);
    this.runStats.score = finalScore;
    const isNewRecord = finalScore > this.profile.bestScore;

    this.profile.bestScore = Math.max(this.profile.bestScore, finalScore);
    this.profile.bestDistance = Math.max(
      this.profile.bestDistance,
      Math.floor(this.distance)
    );
    this.profile.totalShards += this.shards;
    this.profile.totalRuns += 1;
    this.profile.bossesSlain += this.runStats.bossesDefeated;
    if (rankWeight(this.runStats.maxRank) > rankWeight(this.profile.bestRank)) {
      this.profile.bestRank = this.runStats.maxRank;
    }
    if (this.isDailyChaos) {
      this.profile.dailyBestScore = Math.max(
        this.profile.dailyBestScore,
        finalScore
      );
    }
    saveProfile(this.profile);

    // Populate Game Over modal
    const set = (id: string, text: string) => {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    };
    set('go-score', finalScore.toLocaleString());
    set('go-dist', `${Math.floor(this.distance)}m`);
    set('go-shards', `+${this.shards}`);
    set('go-combo', `${this.runStats.maxCombo}x`);
    set('go-skills', `${this.runStats.parries} / ${this.runStats.grazes}`);
    set('go-bosses', String(this.runStats.bossesDefeated));
    set('go-rank-stamp', this.runStats.maxRank);

    document
      .getElementById('go-new-record')
      ?.classList.toggle('hidden', !isNewRecord);
    this.elGameOver.classList.remove('hidden');
  }

  private updateCamera(dt: number): void {
    const speedRatio = THREE.MathUtils.clamp((-this.playerVel.z - 26) / 30, 0, 1);
    const targetFov = 68 + speedRatio * 14 + (this.dashTimer > 0 ? 7 : 0);
    this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, dt * 8);
    this.camera.updateProjectionMatrix();

    const shake = this.vfx.shakeIntensity;
    const sx = (Math.random() - 0.5) * shake;
    const sy = (Math.random() - 0.5) * shake;

    const targetCamX = this.playerPos.x * 0.65 + sx;
    const targetCamY = this.playerPos.y + 4.35 + sy;
    const targetCamZ = this.playerPos.z + 9.4;

    this.camera.position.x = THREE.MathUtils.lerp(this.camera.position.x, targetCamX, dt * 9);
    this.camera.position.y = THREE.MathUtils.lerp(this.camera.position.y, targetCamY, dt * 8);
    this.camera.position.z = targetCamZ;

    this.camera.lookAt(
      this.playerPos.x * 0.42,
      this.playerPos.y + 1.85,
      this.playerPos.z - 16
    );
  }

  private pushDirectorAlert(alert: TelemetryAlert): void {
    this.alerts.unshift(alert);
    if (this.alerts.length > 3) this.alerts.length = 3;
    this.renderAlerts();
  }

  private renderAlerts(): void {
    const feed = document.getElementById('director-feed');
    if (!feed) return;
    feed.innerHTML = '';
    for (const a of this.alerts) {
      const div = document.createElement('div');
      div.className = `dir-toast ${a.tone}`;
      div.innerHTML = `<span class="dir-tag">[${a.tag}]</span>${a.message}`;
      feed.appendChild(div);
    }
  }

  private updateGameplayHud(): void {
    const snap: HudSnapshot = {
      phase: this.phase,
      hp: this.hp,
      maxHp: this.maxHp,
      shieldCharges: this.shields,
      dashEnergy: this.dashEnergy,
      overdrive: this.overdrive,
      overdriveActive: this.overdriveActive,
      score: Math.floor(this.score),
      distance: Math.floor(this.distance),
      shards: this.shards,
      combo: this.combo,
      comboTimer: Math.max(0, Math.min(1, this.comboTimer / 3.5)),
      styleRank: this.styleRank,
      stylePoints: this.stylePoints,
      speedKmh: Math.round(-this.playerVel.z * 4.2),
      realityMode: this.director.mode,
      nextShiftProgress: this.director.getShiftProgress(),
      bossActive: this.combat.bossActive,
      bossName: this.combat.bossName,
      bossHpRatio: this.combat.bossMaxHp > 0 ? this.combat.bossHp / this.combat.bossMaxHp : 0,
      bossPhase: this.combat.bossPhase,
      activeMutations: this.activeMutations,
      isDailyChaos: this.isDailyChaos,
    };

    const hpFill = document.getElementById('hud-hp-fill');
    if (hpFill) hpFill.style.width = `${(snap.hp / snap.maxHp) * 100}%`;

    const dashFill = document.getElementById('hud-dash-fill');
    if (dashFill) dashFill.style.width = `${snap.dashEnergy}%`;

    const odFill = document.getElementById('hud-overdrive-fill');
    if (odFill) {
      odFill.style.width = `${snap.overdrive}%`;
      odFill.classList.toggle('ready', snap.overdrive >= 99 || snap.overdriveActive);
    }

    const touchOdBtn = document.getElementById('touch-btn-od');
    if (touchOdBtn) {
      touchOdBtn.classList.toggle('hidden', snap.overdrive < 99 && !snap.overdriveActive);
    }

    const shieldWrap = document.getElementById('hud-shields');
    if (shieldWrap) {
      shieldWrap.innerHTML = '';
      for (let i = 0; i < this.maxShields; i++) {
        const pip = document.createElement('span');
        pip.className = `shield-pip${i < snap.shieldCharges ? '' : ' empty'}`;
        shieldWrap.appendChild(pip);
      }
    }

    const mutBar = document.getElementById('hud-mutations-bar');
    if (mutBar) {
      mutBar.innerHTML = '';
      for (const [id, lvl] of Object.entries(snap.activeMutations)) {
        const def = getMutationDef(id);
        if (!def) continue;
        const pill = document.createElement('span');
        pill.className = 'mut-pill';
        pill.style.color = def.accent;
        pill.textContent = lvl > 1 ? `${def.title} x${lvl}` : def.title;
        mutBar.appendChild(pill);
      }
    }

    const set = (id: string, txt: string) => {
      const el = document.getElementById(id);
      if (el) el.textContent = txt;
    };

    set('hud-mode-tag', `DIMENSION // ${String(this.director.shiftCount + 1).padStart(2, '0')}`);
    set('hud-mode-name', snap.realityMode.name);
    set('hud-mode-sub', snap.realityMode.subtitle);
    const shiftFill = document.getElementById('hud-shift-fill');
    if (shiftFill) shiftFill.style.width = `${snap.nextShiftProgress * 100}%`;

    const bossBanner = document.getElementById('boss-banner');
    if (bossBanner) {
      bossBanner.classList.toggle('hidden', !snap.bossActive);
      if (snap.bossActive) {
        set('boss-name', snap.bossName);
        const bossFill = document.getElementById('boss-hp-fill');
        if (bossFill) bossFill.style.width = `${snap.bossHpRatio * 100}%`;
      }
    }

    const rankEl = document.getElementById('hud-rank-badge');
    if (rankEl) {
      rankEl.textContent = snap.styleRank;
      rankEl.className = `rank-letter rank-${snap.styleRank}`;
    }

    set('hud-score', snap.score.toLocaleString().padStart(6, '0'));
    set('hud-distance', `${snap.distance}m`);
    set('hud-speed', `${snap.speedKmh} KM/H`);
    set('hud-shards', `◆ ${snap.shards}`);

    const comboWrap = document.getElementById('hud-combo-wrap');
    if (comboWrap) {
      comboWrap.classList.toggle('hidden', snap.combo < 2);
      set('hud-combo', `x${snap.combo}`);
      const cFill = document.getElementById('hud-combo-fill');
      if (cFill) cFill.style.width = `${snap.comboTimer * 100}%`;
    }
  }
}

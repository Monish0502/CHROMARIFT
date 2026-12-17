import * as THREE from 'three';
import { addInkOutline, createCelMaterial } from './shaders';
import { HeroSkin } from './types';

export type HeroAnimState =
  | 'IDLE_HANGAR'
  | 'RUN'
  | 'JUMP'
  | 'DOUBLE_JUMP'
  | 'GLIDE'
  | 'DASH'
  | 'WALL_RUN'
  | 'GRIND'
  | 'SLAM';

interface TrailNode {
  pos: THREE.Vector3;
  up: THREE.Vector3;
}

export class HeroRig {
  public readonly root = new THREE.Group();
  private readonly bodyPivot = new THREE.Group();
  private readonly torso = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly armL = new THREE.Group();
  private readonly armR = new THREE.Group();
  private readonly legL = new THREE.Group();
  private readonly legR = new THREE.Group();
  private readonly wingL = new THREE.Mesh();
  private readonly wingR = new THREE.Mesh();
  private readonly bladeMesh: THREE.Mesh;
  private readonly slashArcMesh: THREE.Mesh;
  private readonly shieldBubble: THREE.Mesh;
  private readonly auraRing: THREE.Mesh;

  // Materials updated when switching skins or Overdrive
  private armorMat: THREE.MeshToonMaterial;
  private trimMat: THREE.MeshToonMaterial;
  private visorMat: THREE.MeshBasicMaterial;
  private bladeMat: THREE.MeshBasicMaterial;
  private scarfMat: THREE.MeshBasicMaterial;
  private wingMat: THREE.MeshBasicMaterial;
  private slashMat: THREE.MeshBasicMaterial;

  // Dynamic Scarf Ribbon
  private readonly scarfSegments = 14;
  private readonly scarfNodes: TrailNode[] = [];
  private readonly scarfGeo: THREE.BufferGeometry;
  public readonly scarfMesh: THREE.Mesh;

  // Animation timers
  private runPhase = 0;
  private flipAngle = 0;
  private slashTimer = 0;
  private slashComboStep = 0;
  private hitFlashTimer = 0;
  private skin: HeroSkin;

  constructor(initialSkin: HeroSkin) {
    this.skin = initialSkin;

    this.armorMat = createCelMaterial(initialSkin.armorColor);
    this.trimMat = createCelMaterial(
      initialSkin.secondaryColor,
      initialSkin.secondaryColor,
      0.28
    );
    this.visorMat = new THREE.MeshBasicMaterial({ color: initialSkin.visorColor });
    this.bladeMat = new THREE.MeshBasicMaterial({ color: initialSkin.bladeColor });
    this.scarfMat = new THREE.MeshBasicMaterial({
      color: initialSkin.scarfColor,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
    });
    this.wingMat = new THREE.MeshBasicMaterial({
      color: initialSkin.secondaryColor,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.72,
    });
    this.slashMat = new THREE.MeshBasicMaterial({
      color: initialSkin.bladeColor,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0,
    });

    this.root.add(this.bodyPivot);

    // ---- TORSO & CORE ----
    this.torso.position.set(0, 1.08, 0);
    this.bodyPivot.add(this.torso);

    const chest = new THREE.Mesh(
      new THREE.BoxGeometry(0.62, 0.7, 0.38),
      this.armorMat
    );
    addInkOutline(chest, 1.06);
    this.torso.add(chest);

    // Waist taper
    const waist = new THREE.Mesh(
      new THREE.BoxGeometry(0.44, 0.25, 0.3),
      this.trimMat
    );
    waist.position.y = -0.38;
    addInkOutline(waist, 1.07);
    this.torso.add(waist);

    // Chest Core Prism Reactor
    const core = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.14, 0),
      this.visorMat
    );
    core.position.set(0, 0.08, -0.21);
    core.scale.set(1, 1.3, 0.5);
    this.torso.add(core);

    // Shoulder Pauldrons
    const pauldronGeo = new THREE.BoxGeometry(0.28, 0.22, 0.42);
    const pL = new THREE.Mesh(pauldronGeo, this.trimMat);
    pL.position.set(-0.42, 0.28, 0);
    pL.rotation.z = 0.25;
    addInkOutline(pL, 1.08);
    this.torso.add(pL);

    const pR = new THREE.Mesh(pauldronGeo, this.trimMat);
    pR.position.set(0.42, 0.28, 0);
    pR.rotation.z = -0.25;
    addInkOutline(pR, 1.08);
    this.torso.add(pR);

    // Retractable Holographic Energy Wings
    const wingShape = new THREE.BufferGeometry();
    wingShape.setAttribute(
      'position',
      new THREE.BufferAttribute(
        new Float32Array([
          0, 0.2, 0,
          1.35, 0.75, 0.35,
          0.95, -0.45, 0.2,
        ]),
        3
      )
    );
    wingShape.computeVertexNormals();
    this.wingL.geometry = wingShape;
    this.wingL.material = this.wingMat;
    this.wingL.position.set(-0.18, 0.2, 0.22);
    this.wingL.scale.set(-1, 1, 1);
    this.torso.add(this.wingL);

    this.wingR.geometry = wingShape;
    this.wingR.material = this.wingMat;
    this.wingR.position.set(0.18, 0.2, 0.22);
    this.torso.add(this.wingR);

    // ---- HEAD & CYBER HELMET ----
    this.head.position.set(0, 0.56, 0);
    this.torso.add(this.head);

    const helm = new THREE.Mesh(
      new THREE.BoxGeometry(0.44, 0.42, 0.46),
      this.armorMat
    );
    addInkOutline(helm, 1.07);
    this.head.add(helm);

    // Glowing Visor Band
    const visor = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.13, 0.2),
      this.visorMat
    );
    visor.position.set(0, 0.02, -0.17);
    this.head.add(visor);

    // Stylized Cyber Horns / Fins
    const finGeo = new THREE.ConeGeometry(0.08, 0.42, 4);
    const finL = new THREE.Mesh(finGeo, this.trimMat);
    finL.position.set(-0.22, 0.26, 0.05);
    finL.rotation.set(0.35, 0, 0.42);
    addInkOutline(finL, 1.1);
    this.head.add(finL);

    const finR = new THREE.Mesh(finGeo, this.trimMat);
    finR.position.set(0.22, 0.26, 0.05);
    finR.rotation.set(0.35, 0, -0.42);
    addInkOutline(finR, 1.1);
    this.head.add(finR);

    // ---- ARMS & PHASE BLADE ----
    this.armL.position.set(-0.44, 0.24, 0);
    this.torso.add(this.armL);
    const armMeshL = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.62, 0.2),
      this.armorMat
    );
    armMeshL.position.y = -0.26;
    addInkOutline(armMeshL, 1.08);
    this.armL.add(armMeshL);
    const gauntL = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.24, 0.24),
      this.trimMat
    );
    gauntL.position.y = -0.46;
    addInkOutline(gauntL, 1.08);
    this.armL.add(gauntL);

    this.armR.position.set(0.44, 0.24, 0);
    this.torso.add(this.armR);
    const armMeshR = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.62, 0.2),
      this.armorMat
    );
    armMeshR.position.y = -0.26;
    addInkOutline(armMeshR, 1.08);
    this.armR.add(armMeshR);
    const gauntR = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.24, 0.24),
      this.trimMat
    );
    gauntR.position.y = -0.46;
    addInkOutline(gauntR, 1.08);
    this.armR.add(gauntR);

    // Stylized Katana Phase Blade on Right Gauntlet
    const bladeGeo = new THREE.BoxGeometry(0.06, 0.08, 1.45);
    this.bladeMesh = new THREE.Mesh(bladeGeo, this.bladeMat);
    this.bladeMesh.position.set(0, -0.54, -0.66);
    addInkOutline(this.bladeMesh, 1.15, '#ffffff');
    this.armR.add(this.bladeMesh);

    // ---- LEGS & HOVER-JET BOOTS ----
    this.legL.position.set(-0.18, 0.64, 0);
    this.bodyPivot.add(this.legL);
    const shinL = new THREE.Mesh(
      new THREE.BoxGeometry(0.21, 0.6, 0.24),
      this.armorMat
    );
    shinL.position.y = -0.3;
    addInkOutline(shinL, 1.08);
    this.legL.add(shinL);
    const bootL = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.2, 0.36),
      this.trimMat
    );
    bootL.position.set(0, -0.56, -0.06);
    addInkOutline(bootL, 1.08);
    this.legL.add(bootL);

    this.legR.position.set(0.18, 0.64, 0);
    this.bodyPivot.add(this.legR);
    const shinR = new THREE.Mesh(
      new THREE.BoxGeometry(0.21, 0.6, 0.24),
      this.armorMat
    );
    shinR.position.y = -0.3;
    addInkOutline(shinR, 1.08);
    this.legR.add(shinR);
    const bootR = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.2, 0.36),
      this.trimMat
    );
    bootR.position.set(0, -0.56, -0.06);
    addInkOutline(bootR, 1.08);
    this.legR.add(bootR);

    // ---- SLASH ARC VFX ----
    const slashGeo = new THREE.RingGeometry(1.05, 2.35, 24, 1, Math.PI * 0.45, Math.PI * 1.15);
    slashGeo.rotateX(-Math.PI / 2);
    this.slashArcMesh = new THREE.Mesh(slashGeo, this.slashMat);
    this.slashArcMesh.position.set(0, 1.1, -0.65);
    this.root.add(this.slashArcMesh);

    // ---- SHIELD BUBBLE & OVERDRIVE AURA ----
    this.shieldBubble = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1.22, 1),
      new THREE.MeshBasicMaterial({
        color: '#38bdf8',
        wireframe: true,
        transparent: true,
        opacity: 0.24,
      })
    );
    this.shieldBubble.position.y = 1.05;
    this.root.add(this.shieldBubble);

    this.auraRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.0, 0.055, 8, 32),
      new THREE.MeshBasicMaterial({
        color: initialSkin.auraColor,
        transparent: true,
        opacity: 0.75,
      })
    );
    this.auraRing.rotation.x = Math.PI / 2;
    this.auraRing.position.y = 0.12;
    this.root.add(this.auraRing);

    // ---- DYNAMIC FLOWING SCARF RIBBON ----
    this.scarfGeo = new THREE.BufferGeometry();
    const posArr = new Float32Array(this.scarfSegments * 2 * 3);
    const indices: number[] = [];
    for (let i = 0; i < this.scarfSegments - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
    this.scarfGeo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    this.scarfGeo.setIndex(indices);
    this.scarfMesh = new THREE.Mesh(this.scarfGeo, this.scarfMat);
    this.scarfMesh.frustumCulled = false;

    for (let i = 0; i < this.scarfSegments; i++) {
      this.scarfNodes.push({
        pos: new THREE.Vector3(0, 1.4, i * 0.22),
        up: new THREE.Vector3(0, 1, 0),
      });
    }
  }

  public applySkin(skin: HeroSkin): void {
    this.skin = skin;
    this.armorMat.color.set(skin.armorColor);
    this.trimMat.color.set(skin.secondaryColor);
    this.trimMat.emissive.set(skin.secondaryColor);
    this.visorMat.color.set(skin.visorColor);
    this.bladeMat.color.set(skin.bladeColor);
    this.scarfMat.color.set(skin.scarfColor);
    this.wingMat.color.set(skin.secondaryColor);
    this.slashMat.color.set(skin.bladeColor);
    (this.auraRing.material as THREE.MeshBasicMaterial).color.set(skin.auraColor);
  }

  public triggerSlash(): void {
    this.slashTimer = 0.24;
    this.slashComboStep = (this.slashComboStep + 1) % 2;
  }

  public triggerHitFlash(): void {
    this.hitFlashTimer = 0.3;
  }

  public triggerDoubleJumpSpin(): void {
    this.flipAngle = 0.01;
  }

  public resetScarf(origin: THREE.Vector3): void {
    for (let i = 0; i < this.scarfSegments; i++) {
      this.scarfNodes[i].pos.set(origin.x, origin.y + 1.42, origin.z + i * 0.22);
    }
  }

  public update(
    dt: number,
    elapsed: number,
    state: HeroAnimState,
    lateralVel: number,
    forwardSpeed: number,
    hasShield: boolean,
    overdriveActive: boolean,
    wallSide: number // -1 left wall, 1 right wall, 0 none
  ): void {
    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
      this.root.visible = Math.floor(this.hitFlashTimer * 30) % 2 === 0;
    } else {
      this.root.visible = true;
    }

    // Shield & Overdrive visuals
    this.shieldBubble.visible = hasShield || overdriveActive;
    if (this.shieldBubble.visible) {
      this.shieldBubble.rotation.y += dt * 1.4;
      const mat = this.shieldBubble.material as THREE.MeshBasicMaterial;
      mat.color.set(overdriveActive ? '#fbbf24' : '#38bdf8');
      mat.opacity = overdriveActive ? 0.38 : 0.16;
    }

    this.auraRing.visible = overdriveActive || state === 'DASH';
    if (this.auraRing.visible) {
      this.auraRing.rotation.z += dt * 6;
      const pulse = 1 + Math.sin(elapsed * 18) * 0.14;
      this.auraRing.scale.setScalar(overdriveActive ? pulse * 1.25 : pulse);
    }

    // Wings unfurl on Glide, Double Jump, or Overdrive
    const wingsOpen =
      state === 'GLIDE' || state === 'DOUBLE_JUMP' || overdriveActive || state === 'DASH';
    const targetWingScale = wingsOpen ? 1.15 : 0.18;
    const flap = Math.sin(elapsed * 14) * (state === 'GLIDE' ? 0.14 : 0.05);
    this.wingL.scale.x = THREE.MathUtils.lerp(this.wingL.scale.x, -targetWingScale, dt * 12);
    this.wingL.scale.y = THREE.MathUtils.lerp(this.wingL.scale.y, targetWingScale, dt * 12);
    this.wingR.scale.x = THREE.MathUtils.lerp(this.wingR.scale.x, targetWingScale, dt * 12);
    this.wingR.scale.y = THREE.MathUtils.lerp(this.wingR.scale.y, targetWingScale, dt * 12);
    this.wingL.rotation.z = flap;
    this.wingR.rotation.z = -flap;

    // Slash Arc animation
    if (this.slashTimer > 0) {
      this.slashTimer = Math.max(0, this.slashTimer - dt);
      const t = 1 - this.slashTimer / 0.24;
      this.slashArcMesh.visible = true;
      this.slashArcMesh.rotation.z = this.slashComboStep === 0 ? 0.32 : -0.32;
      this.slashArcMesh.rotation.y = (this.slashComboStep === 0 ? -1 : 1) * (-1.3 + t * 2.8);
      this.slashArcMesh.scale.setScalar(overdriveActive ? 1.55 : 1.15);
      this.slashMat.opacity = Math.sin(t * Math.PI) * 0.95;
      this.bladeMesh.scale.set(1.5, 1.5, overdriveActive ? 1.7 : 1.35);
    } else {
      this.slashArcMesh.visible = false;
      this.bladeMesh.scale.set(1, 1, overdriveActive ? 1.4 : 1);
    }

    // Core body procedural animation
    const bankAngle = THREE.MathUtils.clamp(-lateralVel * 0.025, -0.45, 0.45);

    if (state === 'IDLE_HANGAR') {
      this.bodyPivot.rotation.set(0, Math.sin(elapsed * 0.8) * 0.25, 0);
      this.bodyPivot.position.y = Math.sin(elapsed * 2.2) * 0.08;
      this.torso.rotation.set(-0.06, 0, 0);
      this.legL.rotation.set(0.08, 0, 0.08);
      this.legR.rotation.set(-0.12, 0, -0.08);
      this.armL.rotation.set(-0.15, 0, 0.24);
      this.armR.rotation.set(0.45 + Math.sin(elapsed * 2) * 0.06, 0.2, -0.2);
      this.flipAngle = 0;
    } else if (state === 'RUN') {
      this.runPhase += dt * (9.5 + forwardSpeed * 0.26);
      const s = Math.sin(this.runPhase);
      this.bodyPivot.position.y = Math.abs(Math.cos(this.runPhase)) * 0.11;
      this.bodyPivot.rotation.set(-0.22, 0, bankAngle);
      this.torso.rotation.set(-0.14, s * 0.16, 0);
      this.legL.rotation.set(s * 0.92, 0, 0);
      this.legR.rotation.set(-s * 0.92, 0, 0);
      this.armL.rotation.set(-s * 0.85, 0, 0.18);
      this.armR.rotation.set(
        this.slashTimer > 0 ? 1.4 : s * 0.6 + 0.35,
        0,
        -0.2
      );
      this.flipAngle = 0;
    } else if (state === 'JUMP' || state === 'DOUBLE_JUMP' || state === 'GLIDE') {
      if (state === 'DOUBLE_JUMP' && this.flipAngle > 0 && this.flipAngle < Math.PI * 2) {
        this.flipAngle += dt * 16;
        this.bodyPivot.rotation.set(-this.flipAngle, 0, bankAngle);
      } else {
        this.flipAngle = 0;
        this.bodyPivot.rotation.set(state === 'GLIDE' ? -0.36 : -0.12, 0, bankAngle);
      }
      this.bodyPivot.position.y = 0;
      this.legL.rotation.set(0.45, 0, 0.1);
      this.legR.rotation.set(-0.35, 0, -0.1);
      this.armL.rotation.set(0.6, 0, 0.55);
      this.armR.rotation.set(this.slashTimer > 0 ? 1.5 : 0.6, 0, -0.55);
    } else if (state === 'DASH') {
      this.bodyPivot.position.y = 0.08;
      this.bodyPivot.rotation.set(-0.68, 0, bankAngle * 1.4);
      this.legL.rotation.set(0.25, 0, 0);
      this.legR.rotation.set(0.45, 0, 0);
      this.armL.rotation.set(-0.8, 0, 0.2);
      this.armR.rotation.set(1.35, 0, -0.1);
    } else if (state === 'WALL_RUN') {
      this.runPhase += dt * 16;
      const s = Math.sin(this.runPhase);
      this.bodyPivot.position.y = 0.05;
      this.bodyPivot.rotation.set(-0.18, 0, -wallSide * 0.62);
      this.legL.rotation.set(s * 0.8, 0, 0);
      this.legR.rotation.set(-s * 0.8, 0, 0);
      this.armL.rotation.set(-s * 0.6, 0, 0.4);
      this.armR.rotation.set(s * 0.6, 0, -0.4);
    } else if (state === 'GRIND') {
      this.bodyPivot.position.y = Math.sin(elapsed * 22) * 0.03;
      this.bodyPivot.rotation.set(-0.15, 0.58, bankAngle * 0.8);
      this.legL.rotation.set(0.42, 0, 0.16);
      this.legR.rotation.set(-0.32, 0, -0.16);
      this.armL.rotation.set(-0.2, 0, 0.72);
      this.armR.rotation.set(0.4, 0, -0.68);
    } else if (state === 'SLAM') {
      this.bodyPivot.rotation.set(-1.25, 0, 0);
      this.legL.rotation.set(-0.1, 0, 0);
      this.legR.rotation.set(-0.2, 0, 0);
      this.armL.rotation.set(1.4, 0, 0.3);
      this.armR.rotation.set(1.4, 0, -0.3);
    }

    // Update flowing world-space scarf ribbon
    this.updateScarf(dt, elapsed, state === 'IDLE_HANGAR', forwardSpeed);
  }

  private updateScarf(
    dt: number,
    elapsed: number,
    isHangar: boolean,
    forwardSpeed: number
  ): void {
    const anchorWorld = new THREE.Vector3(0, 1.44, 0.18);
    this.torso.localToWorld(anchorWorld.set(0, 0.36, 0.22));
    this.scarfNodes[0].pos.copy(anchorWorld);

    const windPull = isHangar ? 4.5 : Math.max(12, forwardSpeed * 0.8);
    const segLen = 0.24;

    for (let i = 1; i < this.scarfSegments; i++) {
      const prev = this.scarfNodes[i - 1].pos;
      const cur = this.scarfNodes[i].pos;

      // Wind backward (+Z) + sinusoidal cloth whip
      const waveX = Math.sin(elapsed * 14 - i * 0.75) * (isHangar ? 0.45 : 1.15);
      const waveY = Math.cos(elapsed * 11 - i * 0.65) * 0.65;
      cur.z += windPull * dt;
      cur.x += waveX * dt * 2.4;
      cur.y += (waveY - 1.1) * dt;

      // Distance constraint to previous node
      const diff = cur.clone().sub(prev);
      const dist = diff.length() || 0.001;
      diff.multiplyScalar(segLen / dist);
      cur.copy(prev).add(diff);
    }

    const posAttr = this.scarfGeo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < this.scarfSegments; i++) {
      const n = this.scarfNodes[i].pos;
      const taper = (1 - i / (this.scarfSegments - 1)) * 0.22 + 0.04;
      posAttr.setXYZ(i * 2, n.x - taper, n.y, n.z);
      posAttr.setXYZ(i * 2 + 1, n.x + taper, n.y, n.z);
    }
    posAttr.needsUpdate = true;
    this.scarfGeo.computeVertexNormals();
  }

  public getSwordTipWorld(out: THREE.Vector3): THREE.Vector3 {
    out.set(0, -0.54, -1.3);
    this.armR.localToWorld(out);
    return out;
  }

  public getSkin(): HeroSkin {
    return this.skin;
  }
}

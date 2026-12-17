import * as THREE from 'three';
import { addInkOutline, createCelMaterial } from './shaders';

export interface DroneEnemy {
  id: number;
  kind: 'SENTINEL' | 'HUNTER';
  mesh: THREE.Group;
  x: number;
  y: number;
  z: number;
  hp: number;
  fireTimer: number;
  hoverPhase: number;
  dead: boolean;
}

export interface ProjectileOrb {
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  parried: boolean;
  fromBoss: boolean;
  life: number;
  grazed: boolean;
  dead: boolean;
}

export interface SlashWave {
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  speed: number;
  life: number;
  dead: boolean;
}

export interface BossBeamTelegraph {
  mesh: THREE.Mesh;
  x: number;
  zStart: number;
  zEnd: number;
  timer: number; // <0.75 telegraph, >=0.75 active laser
  active: boolean;
  dead: boolean;
}

export class CombatManager {
  public drones: DroneEnemy[] = [];
  public orbs: ProjectileOrb[] = [];
  public waves: SlashWave[] = [];
  public beams: BossBeamTelegraph[] = [];

  // Boss state
  public bossActive = false;
  public bossName = 'AEGIS-ZERO';
  public bossTier = 1;
  public bossHp = 0;
  public bossMaxHp = 100;
  public bossPhase = 1;
  private bossGroup: THREE.Group;
  private bossCoreMat: THREE.MeshBasicMaterial;
  private bossRings: THREE.Mesh[] = [];
  private bossPos = new THREE.Vector3(0, 4.4, -100);
  private bossAttackTimer = 1.6;
  private bossAttackIndex = 0;
  private bossHitFlash = 0;

  private enemySeq = 1;
  private nextDroneDist = 140;
  private rng: () => number = Math.random;

  private sharedOrbGeo = new THREE.SphereGeometry(0.46, 12, 12);
  private sharedWaveGeo = new THREE.RingGeometry(0.6, 1.4, 16, 1, Math.PI * 0.15, Math.PI * 0.7);

  constructor(private scene: THREE.Scene) {
    this.sharedWaveGeo.rotateX(-Math.PI / 2);

    // Build stylized RIFT WARDEN Boss Group
    this.bossGroup = new THREE.Group();
    this.bossCoreMat = new THREE.MeshBasicMaterial({ color: '#ff2e88' });

    const core = new THREE.Mesh(new THREE.OctahedronGeometry(2.1, 0), this.bossCoreMat);
    addInkOutline(core, 1.07, '#05060d');
    this.bossGroup.add(core);

    const armorShell = new THREE.Mesh(
      new THREE.BoxGeometry(4.6, 2.2, 2.2),
      createCelMaterial('#141329', '#7c3aed', 0.35)
    );
    addInkOutline(armorShell, 1.05);
    this.bossGroup.add(armorShell);

    const ringColors = ['#00f6ff', '#fbbf24', '#ff2e88'];
    for (let i = 0; i < 3; i++) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(3.2 + i * 0.85, 0.18, 8, 24),
        new THREE.MeshBasicMaterial({ color: ringColors[i] })
      );
      this.bossRings.push(ring);
      this.bossGroup.add(ring);
    }

    this.bossGroup.visible = false;
    this.scene.add(this.bossGroup);
  }

  public reset(rng: () => number): void {
    this.rng = rng;
    this.clearAll();
    this.nextDroneDist = 135;
    this.bossActive = false;
    this.bossTier = 1;
    this.bossGroup.visible = false;
  }

  public clearAll(): void {
    for (const d of this.drones) this.scene.remove(d.mesh);
    for (const o of this.orbs) {
      this.scene.remove(o.mesh);
      (o.mesh.material as THREE.Material).dispose();
    }
    for (const w of this.waves) {
      this.scene.remove(w.mesh);
      (w.mesh.material as THREE.Material).dispose();
    }
    for (const b of this.beams) {
      this.scene.remove(b.mesh);
      (b.mesh.material as THREE.Material).dispose();
    }
    this.drones = [];
    this.orbs = [];
    this.waves = [];
    this.beams = [];
  }

  public spawnBoss(playerZ: number, tier: number): void {
    const names = ['AEGIS-ZERO', 'CHRONO-SERAPH', 'NULL-ARCHON', 'OMEGA-PRISM'];
    this.bossActive = true;
    this.bossTier = tier;
    this.bossName = `${names[(tier - 1) % names.length]} MK-${tier}`;
    this.bossMaxHp = 100 + (tier - 1) * 45;
    this.bossHp = this.bossMaxHp;
    this.bossPhase = 1;
    this.bossAttackTimer = 1.4;
    this.bossAttackIndex = 0;
    this.bossPos.set(0, 4.4, playerZ - 30);
    this.bossGroup.position.copy(this.bossPos);
    this.bossGroup.visible = true;
  }

  public spawnSlashWave(origin: THREE.Vector3, color: string): void {
    const mat = new THREE.MeshBasicMaterial({
      color,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.95,
    });
    const mesh = new THREE.Mesh(this.sharedWaveGeo, mat);
    mesh.position.copy(origin);
    mesh.position.y += 1.05;
    mesh.scale.setScalar(1.3);
    this.scene.add(mesh);

    this.waves.push({
      mesh,
      pos: mesh.position,
      speed: 58,
      life: 0.95,
      dead: false,
    });
  }

  public spawnDrone(x: number, y: number, z: number, kind: 'SENTINEL' | 'HUNTER'): void {
    const group = new THREE.Group();
    const hull = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.92, 0),
      createCelMaterial(kind === 'HUNTER' ? '#311042' : '#1e293b', '#ff2e88', 0.4)
    );
    addInkOutline(hull, 1.08);
    group.add(hull);

    const eye = new THREE.Mesh(
      new THREE.SphereGeometry(0.32, 8, 8),
      new THREE.MeshBasicMaterial({ color: kind === 'HUNTER' ? '#fbbf24' : '#ff1f5a' })
    );
    eye.position.z = 0.65;
    group.add(eye);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(1.18, 0.08, 6, 16),
      new THREE.MeshBasicMaterial({ color: kind === 'HUNTER' ? '#e879f9' : '#fb7185' })
    );
    ring.rotation.x = Math.PI / 2;
    group.add(ring);

    group.position.set(x, y, z);
    this.scene.add(group);

    this.drones.push({
      id: this.enemySeq++,
      kind,
      mesh: group,
      x,
      y,
      z,
      hp: 1,
      fireTimer: 0.55 + this.rng() * 0.5,
      hoverPhase: this.rng() * Math.PI * 2,
      dead: false,
    });
  }

  public spawnOrb(
    from: THREE.Vector3,
    target: THREE.Vector3,
    speed: number,
    fromBoss: boolean
  ): void {
    const dir = target.clone().sub(from).normalize();
    const mat = new THREE.MeshBasicMaterial({
      color: fromBoss ? '#ff1f5a' : '#fb7185',
    });
    const mesh = new THREE.Mesh(this.sharedOrbGeo, mat);
    mesh.position.copy(from);
    if (fromBoss) mesh.scale.setScalar(1.35);
    this.scene.add(mesh);

    this.orbs.push({
      mesh,
      pos: mesh.position,
      vel: dir.multiplyScalar(speed),
      parried: false,
      fromBoss,
      life: 4.5,
      grazed: false,
      dead: false,
    });
  }

  private spawnBossBeam(x: number, playerZ: number): void {
    const zStart = playerZ + 4;
    const zEnd = playerZ - 42;
    const len = zStart - zEnd;
    const mat = new THREE.MeshBasicMaterial({
      color: '#fbbf24',
      transparent: true,
      opacity: 0.45,
    });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.25, len), mat);
    mesh.position.set(x, 0.65, (zStart + zEnd) * 0.5);
    this.scene.add(mesh);

    this.beams.push({
      mesh,
      x,
      zStart,
      zEnd,
      timer: 0,
      active: false,
      dead: false,
    });
  }

  public getBossWorldPos(): THREE.Vector3 {
    return this.bossPos;
  }

  public damageBoss(amount: number): boolean {
    if (!this.bossActive) return false;
    this.bossHp = Math.max(0, this.bossHp - amount);
    this.bossHitFlash = 0.14;
    if (this.bossHp <= this.bossMaxHp * 0.5) {
      this.bossPhase = 2;
    }
    if (this.bossHp <= 0) {
      this.bossActive = false;
      this.bossGroup.visible = false;
      // Clean remaining boss beams
      for (const b of this.beams) {
        this.scene.remove(b.mesh);
        (b.mesh.material as THREE.Material).dispose();
      }
      this.beams = [];
      return true;
    }
    return false;
  }

  public update(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    playerForwardSpeed: number,
    distance: number,
    airTimeBias: number,
    targetedX: number,
    callbacks: {
      onBossFireOrb: () => void;
      onBossDefeated: (pos: THREE.Vector3) => void;
      onBossHit: (pos: THREE.Vector3) => void;
      onDroneShatter: (pos: THREE.Vector3) => void;
    }
  ): void {
    // Periodic Drone wave spawning when not in boss fight
    if (!this.bossActive && distance >= this.nextDroneDist) {
      this.nextDroneDist += 95 + Math.floor(this.rng() * 65);
      const count = distance > 800 && this.rng() < 0.55 ? 2 : 1;
      for (let i = 0; i < count; i++) {
        const y = airTimeBias > 0.45 ? 3.5 + this.rng() * 1.4 : 1.7 + this.rng() * 1.2;
        const x = i === 0 ? targetedX : -targetedX * 0.85;
        const kind = distance > 500 && this.rng() < 0.45 ? 'HUNTER' : 'SENTINEL';
        this.spawnDrone(x, y, playerPos.z - 36 - i * 8, kind);
      }
    }

    // Update Drones
    for (const d of this.drones) {
      if (d.dead) continue;
      d.hoverPhase += dt * 3.2;
      // Match portion of player's forward cruise so player catches up smoothly
      d.z -= playerForwardSpeed * 0.48 * dt;
      if (d.kind === 'HUNTER') {
        d.x = THREE.MathUtils.lerp(d.x, playerPos.x, dt * 1.5);
      } else {
        d.x += Math.sin(d.hoverPhase) * dt * 2.2;
      }
      d.mesh.position.set(d.x, d.y + Math.sin(d.hoverPhase * 1.4) * 0.35, d.z);
      d.mesh.rotation.y += dt * 2.6;

      d.fireTimer -= dt;
      const dz = playerPos.z - d.z;
      if (d.fireTimer <= 0 && dz > 10 && dz < 42) {
        d.fireTimer = 1.65;
        const target = new THREE.Vector3(playerPos.x, playerPos.y + 1.0, playerPos.z - 3.5);
        this.spawnOrb(d.mesh.position.clone(), target, playerForwardSpeed + 14, false);
      }

      if (d.z > playerPos.z + 12) {
        d.dead = true;
      }
    }

    // Update Rift Warden Boss
    if (this.bossActive) {
      const targetZ = playerPos.z - 28;
      this.bossPos.z = THREE.MathUtils.lerp(this.bossPos.z, targetZ, dt * 6);
      this.bossPos.x = Math.sin(elapsed * (this.bossPhase === 2 ? 1.8 : 1.1)) * 7.2;
      this.bossPos.y = 4.3 + Math.sin(elapsed * 2.3) * 0.55;
      this.bossGroup.position.copy(this.bossPos);

      this.bossRings[0].rotation.x += dt * 1.9;
      this.bossRings[0].rotation.y += dt * 1.1;
      this.bossRings[1].rotation.y -= dt * 2.4;
      this.bossRings[2].rotation.z += dt * 1.6;

      if (this.bossHitFlash > 0) {
        this.bossHitFlash -= dt;
        this.bossCoreMat.color.set('#ffffff');
      } else {
        this.bossCoreMat.color.set(this.bossPhase === 2 ? '#fbbf24' : '#ff2e88');
      }

      this.bossAttackTimer -= dt;
      if (this.bossAttackTimer <= 0) {
        const cadence = this.bossPhase === 2 ? 1.35 : 1.85;
        this.bossAttackTimer = cadence;
        const pattern = this.bossAttackIndex % 3;
        this.bossAttackIndex++;

        if (pattern === 0 || pattern === 2) {
          // Parry Orb Barrage!
          const count = this.bossPhase === 2 ? 3 : 2;
          for (let i = 0; i < count; i++) {
            const spread = (i - (count - 1) / 2) * 3.4;
            const aim = new THREE.Vector3(
              THREE.MathUtils.clamp(playerPos.x + spread, -7, 7),
              playerPos.y + 1.1,
              playerPos.z - 2
            );
            this.spawnOrb(
              this.bossPos.clone().add(new THREE.Vector3(spread * 0.4, -0.5, 1.5)),
              aim,
              playerForwardSpeed + 16,
              true
            );
          }
          callbacks.onBossFireOrb();
        } else {
          // Lane Laser Telegraphs!
          this.spawnBossBeam(playerPos.x, playerPos.z);
          if (this.bossPhase === 2) {
            this.spawnBossBeam(playerPos.x > 0 ? -4.5 : 4.5, playerPos.z);
          }
        }
      }
    }

    // Update Projectiles
    for (const o of this.orbs) {
      if (o.dead) continue;
      o.life -= dt;
      if (o.life <= 0) {
        o.dead = true;
        continue;
      }

      if (o.parried && this.bossActive) {
        // Home reflected orb straight back into Rift Warden!
        const toBoss = this.bossPos.clone().sub(o.pos);
        const dist = toBoss.length();
        if (dist < 3.4) {
          o.dead = true;
          const defeated = this.damageBoss(20);
          callbacks.onBossHit(this.bossPos.clone());
          if (defeated) {
            callbacks.onBossDefeated(this.bossPos.clone());
          }
          continue;
        }
        o.vel.copy(toBoss.normalize().multiplyScalar(78));
      } else if (o.parried) {
        // Check hitting drones when reflected!
        for (const d of this.drones) {
          if (!d.dead && o.pos.distanceTo(d.mesh.position) < 2.2) {
            d.dead = true;
            o.dead = true;
            callbacks.onDroneShatter(d.mesh.position.clone());
            break;
          }
        }
      }

      o.pos.addScaledVector(o.vel, dt);
      if (o.pos.z > playerPos.z + 14 && !o.parried) {
        o.dead = true;
      }
    }

    // Update Player Echo Waves
    for (const w of this.waves) {
      if (w.dead) continue;
      w.life -= dt;
      w.pos.z -= (playerForwardSpeed + w.speed) * dt;
      if (w.life <= 0) {
        w.dead = true;
        continue;
      }
      for (const d of this.drones) {
        if (!d.dead && w.pos.distanceTo(d.mesh.position) < 2.6) {
          d.dead = true;
          callbacks.onDroneShatter(d.mesh.position.clone());
        }
      }
      if (this.bossActive && w.pos.distanceTo(this.bossPos) < 4.2) {
        w.dead = true;
        const defeated = this.damageBoss(11);
        callbacks.onBossHit(this.bossPos.clone());
        if (defeated) callbacks.onBossDefeated(this.bossPos.clone());
      }
    }

    // Update Boss Beams
    for (const b of this.beams) {
      if (b.dead) continue;
      b.timer += dt;
      const mat = b.mesh.material as THREE.MeshBasicMaterial;
      if (b.timer < 0.78) {
        // Flashing telegraph
        mat.color.set('#fbbf24');
        mat.opacity = 0.25 + 0.25 * Math.sin(b.timer * 24);
      } else if (b.timer < 1.32) {
        b.active = true;
        mat.color.set('#ff1f5a');
        mat.opacity = 0.92;
        b.mesh.scale.y = 4.2;
      } else {
        b.dead = true;
      }
      // Track forward slightly with player Z so beam spans arena cleanly
      const centerZ = playerPos.z - 18;
      b.zStart = centerZ + 22;
      b.zEnd = centerZ - 22;
      b.mesh.position.z = centerZ;
    }

    // Cleanup dead entities
    this.drones = this.drones.filter((d) => {
      if (d.dead) {
        this.scene.remove(d.mesh);
        return false;
      }
      return true;
    });
    this.orbs = this.orbs.filter((o) => {
      if (o.dead) {
        this.scene.remove(o.mesh);
        (o.mesh.material as THREE.Material).dispose();
        return false;
      }
      return true;
    });
    this.waves = this.waves.filter((w) => {
      if (w.dead) {
        this.scene.remove(w.mesh);
        (w.mesh.material as THREE.Material).dispose();
        return false;
      }
      return true;
    });
    this.beams = this.beams.filter((b) => {
      if (b.dead) {
        this.scene.remove(b.mesh);
        (b.mesh.material as THREE.Material).dispose();
        return false;
      }
      return true;
    });
  }
}

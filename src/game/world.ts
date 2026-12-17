import * as THREE from 'three';
import { addInkOutline, createCelMaterial, createNeonTrackMaterial } from './shaders';
import { ChaosDirector } from './director';
import { RealityModeConfig } from './types';

export interface PlatformBox {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  x: number;
  y: number; // top surface Y
  zStart: number; // closer to 0 (higher Z)
  zEnd: number; // further ahead (more negative Z)
  width: number;
  isGlitch: boolean;
  crackTimer: number; // >0 once stepped on
  dropped: boolean;
}

export interface WallPlate {
  mesh: THREE.Mesh;
  x: number;
  y: number;
  height: number;
  zStart: number;
  zEnd: number;
  side: -1 | 1; // -1 = wall on left side of player, +1 = wall on right side
}

export interface GrindRail {
  mesh: THREE.Mesh;
  x: number;
  y: number;
  zStart: number;
  zEnd: number;
}

export interface JumpPad {
  mesh: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  used: boolean;
}

export interface RiftPortal {
  group: THREE.Group;
  z: number;
  triggered: boolean;
}

export interface HazardObj {
  id: number;
  kind: 'BARRIER' | 'LASER_LOW' | 'LASER_HIGH' | 'SWEEPER' | 'MIRAGE_WALL';
  mesh: THREE.Group;
  x: number;
  y: number;
  z: number;
  halfW: number;
  halfH: number;
  halfD: number;
  breakable: boolean;
  broken: boolean;
  grazed: boolean;
  sweepBaseX: number;
  sweepPhase: number;
  mirageResolved: boolean;
  mirageTurnsIntoBoost: boolean;
}

export interface PickupObj {
  kind: 'SHARD' | 'HEAL' | 'OVERDRIVE';
  mesh: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  collected: boolean;
}

export interface SceneryProp {
  mesh: THREE.Object3D;
  z: number;
  rotSpeed: number;
}

export class WorldManager {
  public platforms: PlatformBox[] = [];
  public walls: WallPlate[] = [];
  public rails: GrindRail[] = [];
  public jumpPads: JumpPad[] = [];
  public portals: RiftPortal[] = [];
  public hazards: HazardObj[] = [];
  public pickups: PickupObj[] = [];
  public scenery: SceneryProp[] = [];

  private nextSpawnZ = -18;
  private nextPortalDist = 560;
  private nextBossDist = 1150;
  private hazardSeq = 1;
  private rng: () => number = Math.random;

  private sharedShardGeo = new THREE.OctahedronGeometry(0.42, 0);
  private sharedHealGeo = new THREE.OctahedronGeometry(0.55, 1);
  private shardMat = new THREE.MeshBasicMaterial({ color: '#00f6ff' });
  private healMat = new THREE.MeshBasicMaterial({ color: '#34d399' });
  private odOrbMat = new THREE.MeshBasicMaterial({ color: '#fbbf24' });

  constructor(
    private scene: THREE.Scene,
    private director: ChaosDirector
  ) {}

  public reset(rng: () => number): void {
    this.rng = rng;
    this.clearAll();
    this.nextSpawnZ = 10;
    this.nextPortalDist = 540;
    this.nextBossDist = 1050;

    // Opening safe runway
    this.spawnPlatform(0, 0, 12, -55, 13, false);
    this.spawnShardArc(0, 1.3, -15, -42, 5, 0);
    this.nextSpawnZ = -55;

    for (let i = 0; i < 6; i++) {
      this.spawnNextSegment(0, false);
    }
  }

  public clearAll(): void {
    for (const p of this.platforms) this.scene.remove(p.mesh);
    for (const w of this.walls) this.scene.remove(w.mesh);
    for (const r of this.rails) this.scene.remove(r.mesh);
    for (const j of this.jumpPads) this.scene.remove(j.mesh);
    for (const pt of this.portals) this.scene.remove(pt.group);
    for (const h of this.hazards) this.scene.remove(h.mesh);
    for (const pk of this.pickups) this.scene.remove(pk.mesh);
    for (const s of this.scenery) this.scene.remove(s.mesh);

    this.platforms = [];
    this.walls = [];
    this.rails = [];
    this.jumpPads = [];
    this.portals = [];
    this.hazards = [];
    this.pickups = [];
    this.scenery = [];
  }

  public shouldSpawnBoss(distance: number): boolean {
    if (distance >= this.nextBossDist) {
      this.nextBossDist += 1250;
      return true;
    }
    return false;
  }

  public spawnBossArena(playerZ: number): number {
    // Bridge gap cleanly and lay down a wide 96m boss combat platform
    const startZ = Math.min(this.nextSpawnZ, playerZ - 14);
    if (startZ < this.nextSpawnZ) {
      this.spawnPlatform(0, 0, this.nextSpawnZ, startZ, 12, false);
    }
    const arenaEnd = startZ - 108;
    this.spawnPlatform(0, 0, startZ, arenaEnd, 22, false);
    this.spawnSceneryGate((startZ + arenaEnd) * 0.5, 22);
    this.nextSpawnZ = arenaEnd;
    return startZ - 38; // Boss hover Z target offset
  }

  public update(
    dt: number,
    playerZ: number,
    distance: number,
    mode: RealityModeConfig,
    bossActive: boolean
  ): void {
    // Keep world populated 175m ahead of player
    while (this.nextSpawnZ > playerZ - 185) {
      if (bossActive) {
        // During boss fight, keep spawning clean wide arena segments so player never runs off world
        const endZ = this.nextSpawnZ - 42;
        this.spawnPlatform(0, 0, this.nextSpawnZ, endZ, 22, false);
        this.spawnSceneryRing(endZ + 20);
        this.nextSpawnZ = endZ;
      } else {
        this.spawnNextSegment(distance, true);
      }
    }

    // Update platform shaders & glitch-tile drops
    for (const p of this.platforms) {
      p.mat.uniforms.uGridColor.value.set(mode.gridColor);
      p.mat.uniforms.uDangerColor.value.set(mode.dangerColor);
      p.mat.uniforms.uNoir.value = mode.isNoir ? 1 : 0;
      p.mat.uniforms.uScroll.value += dt * 1.6;

      if (p.crackTimer > 0 && !p.dropped) {
        p.crackTimer += dt;
        p.mat.uniforms.uCrack.value = Math.min(1, p.crackTimer / 0.65);
        if (p.crackTimer >= 0.65) {
          p.dropped = true;
        }
      }
      if (p.dropped) {
        p.y -= dt * 22;
        p.mesh.position.y -= dt * 22;
      }
    }

    // Animate Mirage Walls, Sweepers, Pickups, Portals, Scenery
    for (const h of this.hazards) {
      if (h.broken) continue;
      if (h.kind === 'SWEEPER') {
        h.sweepPhase += dt * 2.5;
        h.x = h.sweepBaseX + Math.sin(h.sweepPhase) * 3.8;
        h.mesh.position.x = h.x;
      } else if (h.kind === 'MIRAGE_WALL' && !h.mirageResolved) {
        // Resolve unpredictable action when player gets within 24m!
        if (h.z - playerZ > -24 && h.z > playerZ - 26) {
          h.mirageResolved = true;
          if (h.mirageTurnsIntoBoost) {
            // Morphs into glowing boost / heal crystal!
            h.broken = true;
            h.mesh.visible = false;
            this.spawnPickup('OVERDRIVE', h.x, h.y + 1.4, h.z);
          } else {
            // Sidesteps to a targeted position!
            const targetX = this.director.pickTargetedX(4.2);
            h.x = targetX;
            h.mesh.position.x = targetX;
          }
        }
      }
    }

    for (const pk of this.pickups) {
      if (!pk.collected) {
        pk.mesh.rotation.y += dt * 3.4;
        pk.mesh.position.y = pk.y + Math.sin(performance.now() * 0.005 + pk.z) * 0.16;
      }
    }

    for (const pt of this.portals) {
      pt.group.children[0].rotation.z += dt * 2.2;
      pt.group.children[1].rotation.z -= dt * 3.1;
    }

    for (const sc of this.scenery) {
      sc.mesh.rotation.z += dt * sc.rotSpeed;
    }

    // Cull objects far behind player (+24m)
    const cullZ = playerZ + 26;
    this.platforms = this.platforms.filter((p) => {
      if (p.zEnd > cullZ) {
        this.scene.remove(p.mesh);
        return false;
      }
      return true;
    });
    this.walls = this.walls.filter((w) => {
      if (w.zEnd > cullZ) {
        this.scene.remove(w.mesh);
        return false;
      }
      return true;
    });
    this.rails = this.rails.filter((r) => {
      if (r.zEnd > cullZ) {
        this.scene.remove(r.mesh);
        return false;
      }
      return true;
    });
    this.jumpPads = this.jumpPads.filter((j) => {
      if (j.z > cullZ) {
        this.scene.remove(j.mesh);
        return false;
      }
      return true;
    });
    this.portals = this.portals.filter((pt) => {
      if (pt.z > cullZ) {
        this.scene.remove(pt.group);
        return false;
      }
      return true;
    });
    this.hazards = this.hazards.filter((h) => {
      if (h.z > cullZ || h.broken) {
        if (h.z > cullZ) this.scene.remove(h.mesh);
        return false;
      }
      return true;
    });
    this.pickups = this.pickups.filter((pk) => {
      if (pk.z > cullZ || pk.collected) {
        this.scene.remove(pk.mesh);
        return false;
      }
      return true;
    });
    this.scenery = this.scenery.filter((sc) => {
      if (sc.z > cullZ + 20) {
        this.scene.remove(sc.mesh);
        return false;
      }
      return true;
    });
  }

  private spawnNextSegment(distance: number, allowHazards: boolean): void {
    const mode = this.director.mode;
    const roll = this.rng();

    // Check if Rift Portal should spawn
    if (distance >= this.nextPortalDist) {
      this.nextPortalDist += 560 + Math.floor(this.rng() * 140);
      const endZ = this.nextSpawnZ - 32;
      this.spawnPlatform(0, 0, this.nextSpawnZ, endZ, 13, false);
      this.spawnPortal(endZ + 12);
      this.nextSpawnZ = endZ;
      return;
    }

    // Distant Scenery
    if (this.rng() < 0.7) {
      this.spawnSceneryGate(this.nextSpawnZ - 16, 16 + this.rng() * 10);
    }

    if (roll < 0.24) {
      // PARKOUR GAP + WALL-RUN PLATE + CENTER GRIND RAIL!
      const preEnd = this.nextSpawnZ - 14;
      this.spawnPlatform(0, 0, this.nextSpawnZ, preEnd, 12, false);
      this.spawnJumpPad(0, 0, preEnd + 2.5);

      const gapStart = preEnd - 2;
      const gapEnd = gapStart - 26;
      const side: -1 | 1 = this.rng() < 0.5 ? -1 : 1;

      // Wall-run billboard on one side + optional Grind Rail down the middle!
      this.spawnWallPlate(side * 6.4, 2.2, gapStart, gapEnd, side);
      this.spawnShardArc(side * 5.3, 3.6, gapStart - 3, gapEnd + 3, 5, 0);

      this.spawnGrindRail(0, 1.5, gapStart + 1, gapEnd - 1);
      this.spawnShardArc(0, 2.4, gapStart - 2, gapEnd + 2, 5, 0);

      const postEnd = gapEnd - 18;
      this.spawnPlatform(0, 0, gapEnd, postEnd, 13, false);
      if (allowHazards) this.populateHazards(gapEnd - 5, postEnd + 3, 0, 12);
      this.nextSpawnZ = postEnd;
    } else if (roll < 0.48) {
      // SPLIT DUAL SKY-BRIDGES WITH HIGH ELEVATED ROUTE!
      const len = 36;
      const endZ = this.nextSpawnZ - len;
      const isGlitch = mode.id === 'GLITCH_FRACTURE';
      this.spawnPlatform(-4.6, 0, this.nextSpawnZ, endZ, 4.6, isGlitch && this.rng() < 0.4);
      this.spawnPlatform(4.6, 0, this.nextSpawnZ, endZ, 4.6, isGlitch && this.rng() < 0.4);

      // Center grind rail bridging high above
      this.spawnGrindRail(0, 2.4, this.nextSpawnZ - 3, endZ + 3);
      this.spawnShardArc(0, 3.2, this.nextSpawnZ - 5, endZ + 5, 6, 0);

      if (allowHazards) {
        this.spawnHazard('BARRIER', -4.6, 0, this.nextSpawnZ - 16);
        this.spawnHazard('LASER_LOW', 4.6, 0, this.nextSpawnZ - 24);
      }
      this.nextSpawnZ = endZ;
    } else if (roll < 0.72) {
      // MULTI-TIER LAUNCH PAD + FLOATING SKY STEPPING DECKS!
      const baseEnd = this.nextSpawnZ - 42;
      this.spawnPlatform(0, 0, this.nextSpawnZ, baseEnd, 12, false);
      this.spawnJumpPad(-3.2, 0, this.nextSpawnZ - 7);
      this.spawnJumpPad(3.2, 0, this.nextSpawnZ - 7);

      // Elevated sky deck above main bridge
      const deckX = this.rng() < 0.5 ? -2.8 : 2.8;
      this.spawnPlatform(deckX, 3.6, this.nextSpawnZ - 13, baseEnd + 6, 5.2, false);
      this.spawnShardArc(deckX, 4.8, this.nextSpawnZ - 15, baseEnd + 8, 5, 0);
      if (this.rng() < 0.35) {
        this.spawnPickup('HEAL', deckX, 4.8, (this.nextSpawnZ - 15 + baseEnd + 8) * 0.5);
      }

      if (allowHazards) {
        this.populateHazards(this.nextSpawnZ - 14, baseEnd + 5, 0, 12);
      }
      this.nextSpawnZ = baseEnd;
    } else {
      // WIDE ACTION BOULEVARD WITH CHROMA-MIND ADAPTIVE TRAPS
      const len = 38;
      const endZ = this.nextSpawnZ - len;
      const isGlitch =
        mode.id === 'GLITCH_FRACTURE' || (distance > 900 && this.rng() < 0.25);

      if (isGlitch) {
        // Split into 2 segments where the middle one can be a glitch tile!
        const midZ = this.nextSpawnZ - 19;
        this.spawnPlatform(0, 0, this.nextSpawnZ, midZ, 13, false);
        this.spawnPlatform(-3.3, 0, midZ, endZ, 6.2, true);
        this.spawnPlatform(3.3, 0, midZ, endZ, 6.2, false);
      } else {
        this.spawnPlatform(0, 0, this.nextSpawnZ, endZ, 13, false);
      }

      this.spawnShardArc(
        (this.rng() - 0.5) * 6,
        1.2,
        this.nextSpawnZ - 6,
        endZ + 6,
        5,
        0
      );

      if (allowHazards) {
        this.populateHazards(this.nextSpawnZ - 9, endZ + 6, 0, 12);
      }
      this.nextSpawnZ = endZ;
    }
  }

  private populateHazards(zFrom: number, zTo: number, y: number, trackW: number): void {
    const mode = this.director.mode;
    const step = 13;
    for (let z = zFrom; z > zTo; z -= step) {
      const r = this.rng();
      const targetX = this.director.pickTargetedX(trackW * 0.36);

      if ((mode.id === 'PRISM_INVERT' || mode.id === 'GLITCH_FRACTURE') && r < 0.34) {
        this.spawnHazard('MIRAGE_WALL', targetX, y, z, this.rng() < 0.42);
      } else if (r < 0.3) {
        this.spawnHazard('BARRIER', targetX, y, z);
      } else if (r < 0.56) {
        this.spawnHazard('LASER_LOW', 0, y, z);
      } else if (r < 0.78) {
        this.spawnHazard('LASER_HIGH', 0, y, z);
      } else {
        this.spawnHazard('SWEEPER', 0, y, z);
      }
    }
  }

  private spawnPlatform(
    x: number,
    y: number,
    zStart: number,
    zEnd: number,
    width: number,
    isGlitch: boolean
  ): void {
    const len = Math.max(2, zStart - zEnd);
    const thickness = 0.8;
    const geo = new THREE.BoxGeometry(width, thickness, len);
    const mat = createNeonTrackMaterial();
    mat.uniforms.uGridColor.value.set(this.director.mode.gridColor);
    if (isGlitch) {
      mat.uniforms.uCrack.value = 0.25;
    }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y - thickness * 0.5, (zStart + zEnd) * 0.5);
    this.scene.add(mesh);

    this.platforms.push({
      mesh,
      mat,
      x,
      y,
      zStart,
      zEnd,
      width,
      isGlitch,
      crackTimer: 0,
      dropped: false,
    });
  }

  private spawnWallPlate(
    x: number,
    y: number,
    zStart: number,
    zEnd: number,
    side: -1 | 1
  ): void {
    const len = zStart - zEnd;
    const height = 4.2;
    const geo = new THREE.BoxGeometry(0.45, height, len);
    const mat = createCelMaterial('#1e1b4b', '#a855f7', 0.45);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, (zStart + zEnd) * 0.5);
    addInkOutline(mesh, 1.04, '#00f6ff');
    this.scene.add(mesh);

    this.walls.push({ mesh, x, y, height, zStart, zEnd, side });
  }

  private spawnGrindRail(x: number, y: number, zStart: number, zEnd: number): void {
    const len = zStart - zEnd;
    const geo = new THREE.CylinderGeometry(0.16, 0.16, len, 10);
    geo.rotateX(Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ color: '#00f6ff' });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, (zStart + zEnd) * 0.5);
    this.scene.add(mesh);

    this.rails.push({ mesh, x, y, zStart, zEnd });
  }

  private spawnJumpPad(x: number, y: number, z: number): void {
    const geo = new THREE.CylinderGeometry(1.15, 1.35, 0.24, 16);
    const mat = new THREE.MeshBasicMaterial({ color: '#22d3ee' });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y + 0.12, z);
    this.scene.add(mesh);

    this.jumpPads.push({ mesh, x, y, z, used: false });
  }

  private spawnPortal(z: number): void {
    const group = new THREE.Group();
    group.position.set(0, 3.2, z);

    const outer = new THREE.Mesh(
      new THREE.TorusGeometry(4.2, 0.26, 8, 8),
      new THREE.MeshBasicMaterial({ color: '#00f6ff' })
    );
    const inner = new THREE.Mesh(
      new THREE.TorusGeometry(3.2, 0.16, 6, 8),
      new THREE.MeshBasicMaterial({ color: '#ff2e88' })
    );
    group.add(outer, inner);
    this.scene.add(group);

    this.portals.push({ group, z, triggered: false });
  }

  private spawnHazard(
    kind: HazardObj['kind'],
    x: number,
    y: number,
    z: number,
    mirageTurnsIntoBoost = false
  ): void {
    const group = new THREE.Group();
    let halfW = 1.1;
    let halfH = 1.1;
    const halfD = 0.45;
    let breakable = false;

    if (kind === 'BARRIER') {
      halfW = 1.35;
      halfH = 1.25;
      breakable = true;
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(halfW * 2, halfH * 2, 0.7),
        createCelMaterial('#f43f5e', '#ff2e88', 0.45)
      );
      addInkOutline(box, 1.07);
      group.add(box);
      group.position.set(x, y + halfH, z);
    } else if (kind === 'LASER_LOW') {
      halfW = 5.8;
      halfH = 0.45;
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.18, halfW * 2, 10),
        new THREE.MeshBasicMaterial({ color: '#ff1f5a' })
      );
      beam.rotation.z = Math.PI / 2;
      group.add(beam);
      group.position.set(0, y + 0.65, z);
    } else if (kind === 'LASER_HIGH') {
      halfW = 5.8;
      halfH = 0.55;
      const beam = new THREE.Mesh(
        new THREE.BoxGeometry(halfW * 2, 0.7, 0.55),
        new THREE.MeshBasicMaterial({ color: '#f97316' })
      );
      group.add(beam);
      group.position.set(0, y + 2.45, z);
    } else if (kind === 'SWEEPER') {
      halfW = 0.95;
      halfH = 1.3;
      breakable = true;
      const spire = new THREE.Mesh(
        new THREE.ConeGeometry(0.95, 2.6, 5),
        createCelMaterial('#fb7185', '#ff2e88', 0.55)
      );
      addInkOutline(spire, 1.08);
      group.add(spire);
      group.position.set(x, y + 1.3, z);
    } else if (kind === 'MIRAGE_WALL') {
      halfW = 1.45;
      halfH = 1.4;
      breakable = true;
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(halfW * 2, halfH * 2, 0.75),
        new THREE.MeshBasicMaterial({
          color: '#e879f9',
          wireframe: false,
          transparent: true,
          opacity: 0.85,
        })
      );
      addInkOutline(box, 1.08, '#00f6ff');
      group.add(box);
      group.position.set(x, y + halfH, z);
    }

    this.scene.add(group);
    this.hazards.push({
      id: this.hazardSeq++,
      kind,
      mesh: group,
      x,
      y: group.position.y,
      z,
      halfW,
      halfH,
      halfD,
      breakable,
      broken: false,
      grazed: false,
      sweepBaseX: x,
      sweepPhase: this.rng() * Math.PI * 2,
      mirageResolved: false,
      mirageTurnsIntoBoost,
    });
  }

  private spawnShardArc(
    x: number,
    y: number,
    zStart: number,
    zEnd: number,
    count: number,
    arcHeight: number
  ): void {
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0.5 : i / (count - 1);
      const z = THREE.MathUtils.lerp(zStart, zEnd, t);
      const py = y + Math.sin(t * Math.PI) * arcHeight;
      this.spawnPickup('SHARD', x, py, z);
    }
  }

  public spawnPickup(kind: PickupObj['kind'], x: number, y: number, z: number): void {
    const geo = kind === 'SHARD' ? this.sharedShardGeo : this.sharedHealGeo;
    const mat =
      kind === 'SHARD'
        ? this.shardMat
        : kind === 'HEAL'
        ? this.healMat
        : this.odOrbMat;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    this.scene.add(mesh);
    this.pickups.push({ kind, mesh, x, y, z, collected: false });
  }

  private spawnSceneryGate(z: number, spread: number): void {
    const group = new THREE.Group();
    const mat = createCelMaterial('#151332', '#7c3aed', 0.25);
    const pillarGeo = new THREE.BoxGeometry(2.2, 34, 2.2);
    const pL = new THREE.Mesh(pillarGeo, mat);
    pL.position.set(-spread, 8, 0);
    const pR = new THREE.Mesh(pillarGeo, mat);
    pR.position.set(spread, 8, 0);
    const beam = new THREE.Mesh(
      new THREE.BoxGeometry(spread * 2 + 8, 2.1, 2.4),
      createCelMaterial('#1e1b4b', '#00f6ff', 0.35)
    );
    beam.position.set(0, 24, 0);
    group.add(pL, pR, beam);
    group.position.z = z;
    this.scene.add(group);
    this.scenery.push({ mesh: group, z, rotSpeed: 0 });
  }

  private spawnSceneryRing(z: number): void {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(28, 0.55, 6, 32),
      new THREE.MeshBasicMaterial({ color: '#4c1d95', transparent: true, opacity: 0.45 })
    );
    ring.position.set(0, 6, z);
    this.scene.add(ring);
    this.scenery.push({ mesh: ring, z, rotSpeed: 0.35 });
  }
}

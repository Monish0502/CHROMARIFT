import * as THREE from 'three';
import { PopupEvent, RealityModeConfig } from './types';
import { createSkyDomeMaterial } from './shaders';

interface ParticleBurst {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  spin: THREE.Vector3;
}

export class VfxManager {
  private skyDome: THREE.Mesh;
  private skyMat: THREE.ShaderMaterial;
  private particles: ParticleBurst[] = [];
  private sharedDebrisGeo = new THREE.OctahedronGeometry(0.24, 0);

  public hitStopTimer = 0;
  public shakeIntensity = 0;

  private popupLayer: HTMLElement | null;
  private speedLinesEl: HTMLElement | null;
  private glitchEl: HTMLElement | null;
  private flashEl: HTMLElement | null;

  constructor(private scene: THREE.Scene) {
    this.skyMat = createSkyDomeMaterial();
    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(280, 24, 16), this.skyMat);
    this.scene.add(this.skyDome);

    this.popupLayer = document.getElementById('popup-layer');
    this.speedLinesEl = document.getElementById('fx-speedlines');
    this.glitchEl = document.getElementById('fx-glitch');
    this.flashEl = document.getElementById('fx-flash');
  }

  public syncSkyToPlayer(playerPos: THREE.Vector3, mode: RealityModeConfig, dt: number, elapsed: number): void {
    this.skyDome.position.copy(playerPos);
    this.skyMat.uniforms.uTime.value = elapsed;
    this.skyMat.uniforms.uTopColor.value.lerp(new THREE.Color(mode.skyTop), dt * 3.5);
    this.skyMat.uniforms.uBottomColor.value.lerp(new THREE.Color(mode.skyBottom), dt * 3.5);
    this.skyMat.uniforms.uAccentColor.value.lerp(new THREE.Color(mode.accentPrimary), dt * 3.5);

    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.lerp(new THREE.Color(mode.fogColor), dt * 3.5);
    }
  }

  public triggerHitStop(seconds: number): void {
    this.hitStopTimer = Math.max(this.hitStopTimer, seconds);
  }

  public triggerShake(amount: number): void {
    this.shakeIntensity = Math.max(this.shakeIntensity, amount);
  }

  public triggerGlitchPulse(): void {
    if (!this.glitchEl) return;
    this.glitchEl.classList.remove('pulse');
    void this.glitchEl.offsetWidth;
    this.glitchEl.classList.add('pulse');
  }

  public triggerFlash(color = 'rgba(255,255,255,0.45)'): void {
    if (!this.flashEl) return;
    this.flashEl.style.background = color;
    this.flashEl.style.opacity = '0.85';
    setTimeout(() => {
      if (this.flashEl) this.flashEl.style.opacity = '0';
    }, 60);
  }

  public setSpeedLines(intensity01: number): void {
    if (!this.speedLinesEl) return;
    if (intensity01 > 0.15) {
      this.speedLinesEl.classList.add('active');
      this.speedLinesEl.style.opacity = String(Math.min(0.95, intensity01));
    } else {
      this.speedLinesEl.classList.remove('active');
      this.speedLinesEl.style.opacity = '0';
    }
  }

  public spawnBurst(
    pos: THREE.Vector3,
    color: THREE.ColorRepresentation,
    count = 14,
    speed = 11
  ): void {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1 });
      const mesh = new THREE.Mesh(this.sharedDebrisGeo, mat);
      mesh.position.copy(pos);
      const scale = 0.6 + Math.random() * 1.1;
      mesh.scale.setScalar(scale);
      this.scene.add(mesh);

      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * speed * 2,
        Math.random() * speed * 1.2 + 2,
        (Math.random() - 0.5) * speed * 2
      );
      this.particles.push({
        mesh,
        vel,
        life: 0.45 + Math.random() * 0.35,
        maxLife: 0.75,
        spin: new THREE.Vector3(
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 14
        ),
      });
    }
  }

  public spawnShockwaveRing(pos: THREE.Vector3, color: THREE.ColorRepresentation, size = 4.5): void {
    const geo = new THREE.RingGeometry(0.4, 1.0, 24);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(pos);
    mesh.position.y += 0.2;
    this.scene.add(mesh);

    this.particles.push({
      mesh,
      vel: new THREE.Vector3(0, size * 4, 0), // encodes expansion rate in Y
      life: 0.36,
      maxLife: 0.36,
      spin: new THREE.Vector3(0, 999, 0), // flag as ring
    });
  }

  public spawnComicPopup(ev: PopupEvent): void {
    if (!this.popupLayer) return;
    const el = document.createElement('div');
    el.className = 'comic-popup';
    el.style.left = `${(ev.x * 100).toFixed(1)}%`;
    el.style.top = `${(ev.y * 100).toFixed(1)}%`;
    el.style.color = ev.color;
    el.style.fontSize = `${Math.round(28 * (ev.scale ?? 1))}px`;
    el.innerHTML = ev.subtext
      ? `${ev.text}<span class="sub">${ev.subtext}</span>`
      : ev.text;

    this.popupLayer.appendChild(el);
    setTimeout(() => el.remove(), 920);
  }

  public update(dt: number): void {
    this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 2.8);

    this.particles = this.particles.filter((p) => {
      p.life -= dt;
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        return false;
      }
      const ratio = p.life / p.maxLife;
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, ratio);

      if (p.spin.y === 999) {
        const s = 1 + (1 - ratio) * p.vel.y * 0.4;
        p.mesh.scale.set(s, 1, s);
      } else {
        p.vel.y -= 24 * dt;
        p.mesh.position.addScaledVector(p.vel, dt);
        p.mesh.rotation.x += p.spin.x * dt;
        p.mesh.rotation.y += p.spin.y * dt;
      }
      return true;
    });
  }

  public clearParticles(): void {
    for (const p of this.particles) {
      this.scene.remove(p.mesh);
      (p.mesh.material as THREE.Material).dispose();
    }
    this.particles = [];
  }
}

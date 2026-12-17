import * as THREE from 'three';

let sharedToonGradient: THREE.DataTexture | null = null;
const outlineMaterialCache = new Map<string, THREE.MeshBasicMaterial>();

/**
 * 4-step Spider-Verse cel-shading gradient map for MeshToonMaterial.
 */
export function getToonGradient(): THREE.DataTexture {
  if (sharedToonGradient) return sharedToonGradient;
  const colors = new Uint8Array([
    68, 68, 84, 255,
    132, 132, 152, 255,
    208, 208, 224, 255,
    255, 255, 255, 255,
  ]);
  const tex = new THREE.DataTexture(colors, 4, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  sharedToonGradient = tex;
  return tex;
}

export function createCelMaterial(
  color: THREE.ColorRepresentation,
  emissive: THREE.ColorRepresentation = '#000000',
  emissiveIntensity = 0
): THREE.MeshToonMaterial {
  return new THREE.MeshToonMaterial({
    color,
    gradientMap: getToonGradient(),
    emissive,
    emissiveIntensity,
  });
}

export function getOutlineMaterial(color = '#05060d'): THREE.MeshBasicMaterial {
  const existing = outlineMaterialCache.get(color);
  if (existing) return existing;
  const mat = new THREE.MeshBasicMaterial({
    color,
    side: THREE.BackSide,
  });
  outlineMaterialCache.set(color, mat);
  return mat;
}

/**
 * Adds an inverted-hull comic ink outline mesh as a child of the target mesh.
 */
export function addInkOutline(
  mesh: THREE.Mesh,
  scale = 1.06,
  color = '#05060d'
): THREE.Mesh {
  const outline = new THREE.Mesh(mesh.geometry, getOutlineMaterial(color));
  outline.scale.setScalar(scale);
  outline.renderOrder = -1;
  mesh.add(outline);
  return outline;
}

/**
 * Creates a stylized Spider-Verse halftone + gradient sky dome shader material.
 */
export function createSkyDomeMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTopColor: { value: new THREE.Color('#090426') },
      uBottomColor: { value: new THREE.Color('#2d0f4a') },
      uAccentColor: { value: new THREE.Color('#00f6ff') },
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uTopColor;
      uniform vec3 uBottomColor;
      uniform vec3 uAccentColor;
      uniform float uTime;
      varying vec3 vWorldPos;

      void main() {
        float h = clamp(vWorldPos.y * 0.5 + 0.5, 0.0, 1.0);
        vec3 base = mix(uBottomColor, uTopColor, smoothstep(0.35, 0.85, h));

        // Stylized horizon glow band
        float horizon = exp(-abs(vWorldPos.y) * 9.0);
        base += uAccentColor * horizon * 0.38;

        // Spider-Verse comic halftone dot grid in the upper hemisphere
        vec2 uv = vWorldPos.xz / (abs(vWorldPos.y) + 0.45);
        vec2 cell = fract(uv * 28.0) - 0.5;
        float dotMask = 1.0 - smoothstep(0.14, 0.22, length(cell));
        float upperMask = smoothstep(0.15, 0.7, vWorldPos.y);
        base += uAccentColor * dotMask * upperMask * 0.07;

        // Subtle horizon scanline pulse
        float pulse = 0.5 + 0.5 * sin(vWorldPos.y * 70.0 - uTime * 3.0);
        base += uAccentColor * horizon * pulse * 0.07;

        gl_FragColor = vec4(base, 1.0);
      }
    `,
  });
}

/**
 * Creates a dynamic glowing cyber-grid material for sky-platforms.
 */
export function createNeonTrackMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uBaseColor: { value: new THREE.Color('#0c1026') },
      uGridColor: { value: new THREE.Color('#00f6ff') },
      uDangerColor: { value: new THREE.Color('#ff2e88') },
      uScroll: { value: 0 },
      uNoir: { value: 0 },
      uCrack: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      void main() {
        vUv = uv;
        vNormal = normalize(normal);
        vLocalPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uBaseColor;
      uniform vec3 uGridColor;
      uniform vec3 uDangerColor;
      uniform float uScroll;
      uniform float uNoir;
      uniform float uCrack;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vLocalPos;

      void main() {
        vec3 base = mix(uBaseColor, vec3(0.05, 0.05, 0.07), uNoir);
        vec3 gridCol = mix(uGridColor, vec3(0.85), uNoir * 0.7);

        // Edge trim highlight
        float edgeX = smoothstep(0.45, 0.495, abs(vUv.x - 0.5));
        float edgeY = smoothstep(0.46, 0.498, abs(vUv.y - 0.5));
        float border = max(edgeX, edgeY);

        // Grid lines along top surface
        float isTop = step(0.5, vNormal.y);
        float gx = abs(fract(vUv.x * 6.0) - 0.5);
        float gz = abs(fract(vUv.y * 8.0 + uScroll) - 0.5);
        float lineX = 1.0 - smoothstep(0.02, 0.06, gx);
        float lineZ = 1.0 - smoothstep(0.02, 0.06, gz);
        float grid = max(lineX, lineZ) * isTop * 0.45;

        vec3 col = base + gridCol * (grid + border * 1.15);

        // Collapsing reality warning cracks
        if (uCrack > 0.01) {
          float warning = 0.5 + 0.5 * sin((vUv.x + vUv.y) * 28.0 + uScroll * 12.0);
          col = mix(col, uDangerColor * (0.8 + warning * 0.8), uCrack * 0.85);
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

import * as THREE from 'three';

export type ThemeMode = 'light' | 'dark';

export interface ThemePalette {
  sky: number;
  fog: number;
  fogDensity: number;
  ambientColor: number;
  ambientIntensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  dirColor: number;
  dirIntensity: number;
  fillColor: number;
  fillIntensity: number;
  floorColor: number;
  wallColor: number;
  trimColor: number;
  trimEmissive: number;
  trimEmissiveIntensity: number;
  voxelOrange: number;
  voxelCharcoal: number;
  voxelCyan: number;
  voxelWhite: number;
  coreEmissiveCyan: number;
  coreEmissiveOrange: number;
  railBeamColor: number;
  rocketColor: number;
  bloomEnabled: boolean;
  bloomStrength: number;
  bloomRadius: number;
  bloomThreshold: number;
}

export const LIGHT_THEME: ThemePalette = {
  sky: 0xeef2f6,
  fog: 0xeef2f6,
  fogDensity: 0.0095,
  ambientColor: 0xffffff,
  ambientIntensity: 0.62,
  hemiSky: 0xffffff,
  hemiGround: 0xd0d7e2,
  hemiIntensity: 0.85,
  dirColor: 0xfffaf2,
  dirIntensity: 1.55,
  fillColor: 0xcde8ff,
  fillIntensity: 0.45,
  floorColor: 0xf4f6f8,
  wallColor: 0xe8ecf1,
  trimColor: 0xff5a1f,
  trimEmissive: 0xff5a1f,
  trimEmissiveIntensity: 0.15,
  voxelOrange: 0xff5518,
  voxelCharcoal: 0x262d38,
  voxelCyan: 0x00b8f4,
  voxelWhite: 0xdbe2ea,
  coreEmissiveCyan: 0x00e5ff,
  coreEmissiveOrange: 0xff621a,
  railBeamColor: 0xff5a1f,
  rocketColor: 0x00d4ff,
  bloomEnabled: false,
  bloomStrength: 0.0,
  bloomRadius: 0.35,
  bloomThreshold: 0.9,
};

export const DARK_THEME: ThemePalette = {
  sky: 0x050812,
  fog: 0x060b18,
  fogDensity: 0.0115,
  ambientColor: 0x263a62,
  ambientIntensity: 0.95,
  hemiSky: 0x2a4d82,
  hemiGround: 0x0e1324,
  hemiIntensity: 0.85,
  dirColor: 0xaad6ff,
  dirIntensity: 1.35,
  fillColor: 0xff6299,
  fillIntensity: 0.65,
  floorColor: 0x0b101d,
  wallColor: 0x0d1324,
  trimColor: 0x00e5ff,
  trimEmissive: 0x00e5ff,
  trimEmissiveIntensity: 1.35,
  voxelOrange: 0xff6322,
  voxelCharcoal: 0x253048,
  voxelCyan: 0x00eaff,
  voxelWhite: 0x526588,
  coreEmissiveCyan: 0x00f6ff,
  coreEmissiveOrange: 0xff6b24,
  railBeamColor: 0x00f6ff,
  rocketColor: 0xff5c28,
  bloomEnabled: true,
  bloomStrength: 0.48,
  bloomRadius: 0.3,
  bloomThreshold: 0.78,
};

/**
 * Generates a crisp procedural architectural grid texture (zero external image files).
 */
export function createArenaFloorTexture(mode: ThemeMode): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  if (mode === 'light') {
    ctx.fillStyle = '#f3f5f8';
    ctx.fillRect(0, 0, size, size);

    // Subtle concrete tile tonal variation
    ctx.fillStyle = '#eceff4';
    ctx.fillRect(0, 0, size / 2, size / 2);
    ctx.fillRect(size / 2, size / 2, size / 2, size / 2);

    // Fine architectural sub-grid
    ctx.strokeStyle = 'rgba(26, 36, 52, 0.08)';
    ctx.lineWidth = 2;
    const step = size / 4;
    for (let i = 0; i <= 4; i++) {
      ctx.beginPath();
      ctx.moveTo(i * step, 0);
      ctx.lineTo(i * step, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i * step);
      ctx.lineTo(size, i * step);
      ctx.stroke();
    }

    // Major architectural seam
    ctx.strokeStyle = 'rgba(26, 36, 52, 0.16)';
    ctx.lineWidth = 3;
    ctx.strokeRect(1.5, 1.5, size - 3, size - 3);
  } else {
    ctx.fillStyle = '#090d19';
    ctx.fillRect(0, 0, size, size);

    ctx.fillStyle = '#0c1222';
    ctx.fillRect(0, 0, size / 2, size / 2);
    ctx.fillRect(size / 2, size / 2, size / 2, size / 2);

    // Subtle cyber grid
    ctx.strokeStyle = 'rgba(0, 224, 255, 0.14)';
    ctx.lineWidth = 2;
    const step = size / 4;
    for (let i = 0; i <= 4; i++) {
      ctx.beginPath();
      ctx.moveTo(i * step, 0);
      ctx.lineTo(i * step, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i * step);
      ctx.lineTo(size, i * step);
      ctx.stroke();
    }

    // Glowing major grid border
    ctx.strokeStyle = 'rgba(0, 238, 255, 0.34)';
    ctx.lineWidth = 3;
    ctx.strokeRect(1.5, 1.5, size - 3, size - 3);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 16);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates a crisp architectural panel texture for arena perimeter walls.
 */
export function createWallTexture(mode: ThemeMode): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  if (mode === 'light') {
    ctx.fillStyle = '#e7ebf0';
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = 'rgba(20, 30, 44, 0.12)';
    ctx.lineWidth = 3;
    ctx.strokeRect(2, 2, size - 4, size - 4);
    ctx.beginPath();
    ctx.moveTo(0, size / 2);
    ctx.lineTo(size, size / 2);
    ctx.stroke();
  } else {
    ctx.fillStyle = '#0c1221';
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = 'rgba(0, 220, 255, 0.22)';
    ctx.lineWidth = 3;
    ctx.strokeRect(2, 2, size - 4, size - 4);
    ctx.beginPath();
    ctx.moveTo(0, size / 2);
    ctx.lineTo(size, size / 2);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(14, 3);
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates a subtle beveled/creased cube face texture so adjacent voxels
 * always look like crisp individual architectural blocks.
 */
export function createVoxelFaceTexture(mode: ThemeMode): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  if (mode === 'light') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, size, size);

    // Subtle inner highlight bevel
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = 6;
    ctx.strokeRect(7, 7, size - 14, size - 14);

    // Crisp matte architectural seam on outer edge
    ctx.strokeStyle = 'rgba(15, 20, 30, 0.22)';
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, size - 6, size - 6);
  } else {
    ctx.fillStyle = '#e8eef8';
    ctx.fillRect(0, 0, size, size);

    // Sharp cyber outline edge
    ctx.strokeStyle = 'rgba(10, 14, 24, 0.55)';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, size - 8, size - 8);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = 2;
    ctx.strokeRect(10, 10, size - 20, size - 20);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

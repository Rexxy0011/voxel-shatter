import * as THREE from 'three';
import {
  DARK_THEME,
  LIGHT_THEME,
  ThemeMode,
  createArenaFloorTexture,
  createVoxelFaceTexture,
  createWallTexture,
} from './theme';

export const VOXEL_SIZE = 0.65;
export const ARENA_HALF = 28;
export const WALL_HEIGHT = 12;

export type VoxelKind = 'orange' | 'charcoal' | 'cyan' | 'white' | 'coreCyan' | 'coreOrange';

interface IntactVoxel {
  ix: number;
  iy: number;
  iz: number;
  kind: VoxelKind;
  isGlow: boolean;
  meshIndex: number;
  alive: boolean;
}

export interface VoxelRaycastHit {
  point: THREE.Vector3;
  normal: THREE.Vector3;
  distance: number;
  voxelIndex: number; // -1 if hit floor or arena wall
  hitCore: boolean;
}

export interface ShatterResult {
  count: number;
  coreHits: number;
  corePositions: THREE.Vector3[];
}

const MAX_STD_INTACT = 2800;
const MAX_GLOW_INTACT = 500;
const MAX_STD_DEBRIS = 2300;
const MAX_GLOW_DEBRIS = 450;

const ZERO_MATRIX = new THREE.Matrix4().makeScale(0, 0, 0);

// Pack integer grid coords (-128..127, 0..63, -128..127) into a single integer key
function packKey(ix: number, iy: number, iz: number): number {
  return ((ix + 128) << 16) | ((iy & 0xff) << 8) | (iz + 128);
}

interface DebrisPool {
  capacity: number;
  mesh: THREE.InstancedMesh;
  cursor: number;
  liveCount: number;
  state: Uint8Array; // 0 = empty, 1 = moving, 2 = sleeping on floor
  px: Float32Array;
  py: Float32Array;
  pz: Float32Array;
  vx: Float32Array;
  vy: Float32Array;
  vz: Float32Array;
  rx: Float32Array;
  ry: Float32Array;
  rz: Float32Array;
  avx: Float32Array;
  avy: Float32Array;
  avz: Float32Array;
  scale: Float32Array;
  kind: Uint8Array; // encoded VoxelKind index for theme recoloring
  dirtyMatrix: boolean;
}

const KIND_LIST: VoxelKind[] = ['orange', 'charcoal', 'cyan', 'white', 'coreCyan', 'coreOrange'];

function kindToByte(k: VoxelKind): number {
  return KIND_LIST.indexOf(k);
}

export class VoxelWorld {
  public readonly group = new THREE.Group();

  // Static arena shell
  private floorMesh!: THREE.Mesh;
  private floorMat!: THREE.MeshStandardMaterial;
  private wallMat!: THREE.MeshStandardMaterial;
  private trimMat!: THREE.MeshStandardMaterial;
  private floorTexLight: THREE.CanvasTexture;
  private floorTexDark: THREE.CanvasTexture;
  private wallTexLight: THREE.CanvasTexture;
  private wallTexDark: THREE.CanvasTexture;
  private voxelTexLight: THREE.CanvasTexture;
  private voxelTexDark: THREE.CanvasTexture;

  // Intact voxel instanced meshes
  private stdIntactMesh!: THREE.InstancedMesh;
  private stdIntactMat!: THREE.MeshStandardMaterial;
  private glowIntactMesh!: THREE.InstancedMesh;
  private glowIntactMat!: THREE.MeshBasicMaterial;

  // Dynamic shattered debris pools
  private stdDebris!: DebrisPool;
  private glowDebris!: DebrisPool;
  private stdDebrisMat!: THREE.MeshStandardMaterial;
  private glowDebrisMat!: THREE.MeshBasicMaterial;

  // Voxel registry & spatial lookup
  private voxels: IntactVoxel[] = [];
  private gridMap = new Map<number, number>();
  private stdIntactCount = 0;
  private glowIntactCount = 0;

  // Telemetry
  public shatteredCount = 0;
  public totalInitialVoxels = 0;

  // Theme
  private theme: ThemeMode = 'light';

  // Reusable scratch math objects (zero allocations in hot loops)
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpEuler = new THREE.Euler();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpColor = new THREE.Color();

  constructor() {
    this.floorTexLight = createArenaFloorTexture('light');
    this.floorTexDark = createArenaFloorTexture('dark');
    this.wallTexLight = createWallTexture('light');
    this.wallTexDark = createWallTexture('dark');
    this.voxelTexLight = createVoxelFaceTexture('light');
    this.voxelTexDark = createVoxelFaceTexture('dark');

    this.buildArenaShell();
    this.initVoxelMeshes();
    this.rebuild();
  }

  private buildArenaShell(): void {
    const size = ARENA_HALF * 2;

    // Floor
    const floorGeo = new THREE.PlaneGeometry(size, size);
    this.floorMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.floorTexLight,
      roughness: 0.72,
      metalness: 0.06,
    });
    this.floorMesh = new THREE.Mesh(floorGeo, this.floorMat);
    this.floorMesh.rotation.x = -Math.PI / 2;
    this.floorMesh.receiveShadow = true;
    this.group.add(this.floorMesh);

    // Architectural perimeter walls
    this.wallMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.wallTexLight,
      roughness: 0.78,
      metalness: 0.05,
    });

    const wallGeoNS = new THREE.BoxGeometry(size + 2, WALL_HEIGHT, 1.5);
    const wallGeoEW = new THREE.BoxGeometry(1.5, WALL_HEIGHT, size + 2);

    const northWall = new THREE.Mesh(wallGeoNS, this.wallMat);
    northWall.position.set(0, WALL_HEIGHT / 2, -ARENA_HALF - 0.75);
    northWall.receiveShadow = true;

    const southWall = new THREE.Mesh(wallGeoNS, this.wallMat);
    southWall.position.set(0, WALL_HEIGHT / 2, ARENA_HALF + 0.75);
    southWall.receiveShadow = true;

    const westWall = new THREE.Mesh(wallGeoEW, this.wallMat);
    westWall.position.set(-ARENA_HALF - 0.75, WALL_HEIGHT / 2, 0);
    westWall.receiveShadow = true;

    const eastWall = new THREE.Mesh(wallGeoEW, this.wallMat);
    eastWall.position.set(ARENA_HALF + 0.75, WALL_HEIGHT / 2, 0);
    eastWall.receiveShadow = true;

    this.group.add(northWall, southWall, westWall, eastWall);

    // Architectural accent strips along walls + perimeter floor border
    this.trimMat = new THREE.MeshStandardMaterial({
      color: LIGHT_THEME.trimColor,
      emissive: LIGHT_THEME.trimEmissive,
      emissiveIntensity: LIGHT_THEME.trimEmissiveIntensity,
      roughness: 0.35,
      metalness: 0.2,
    });

    const stripNS = new THREE.BoxGeometry(size, 0.24, 0.14);
    const stripEW = new THREE.BoxGeometry(0.14, 0.24, size);

    const stripHeights = [0.4, 5.2, WALL_HEIGHT - 0.45];
    for (const h of stripHeights) {
      const sN = new THREE.Mesh(stripNS, this.trimMat);
      sN.position.set(0, h, -ARENA_HALF + 0.05);
      const sS = new THREE.Mesh(stripNS, this.trimMat);
      sS.position.set(0, h, ARENA_HALF - 0.05);
      const sW = new THREE.Mesh(stripEW, this.trimMat);
      sW.position.set(-ARENA_HALF + 0.05, h, 0);
      const sE = new THREE.Mesh(stripEW, this.trimMat);
      sE.position.set(ARENA_HALF - 0.05, h, 0);
      this.group.add(sN, sS, sW, sE);
    }

    // Subtle recessed lane strips on the floor guiding eye toward central monolith
    const laneMat = this.trimMat;
    const laneLeft = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.02, 18), laneMat);
    laneLeft.position.set(-3.2, 0.01, 16);
    const laneRight = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.02, 18), laneMat);
    laneRight.position.set(3.2, 0.01, 16);
    this.group.add(laneLeft, laneRight);

    // Overhead architectural skylight ribs (adds strong Mirror's Edge depth)
    const beamGeo = new THREE.BoxGeometry(size, 0.55, 0.75);
    for (let z = -18; z <= 18; z += 12) {
      const beam = new THREE.Mesh(beamGeo, this.wallMat);
      beam.position.set(0, WALL_HEIGHT + 0.2, z);
      this.group.add(beam);
    }
  }

  private initVoxelMeshes(): void {
    const boxGeo = new THREE.BoxGeometry(VOXEL_SIZE, VOXEL_SIZE, VOXEL_SIZE);

    // Intact standard voxels
    this.stdIntactMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.voxelTexLight,
      roughness: 0.48,
      metalness: 0.08,
    });
    this.stdIntactMesh = new THREE.InstancedMesh(boxGeo, this.stdIntactMat, MAX_STD_INTACT);
    this.stdIntactMesh.castShadow = true;
    this.stdIntactMesh.receiveShadow = true;
    this.stdIntactMesh.frustumCulled = false;
    this.group.add(this.stdIntactMesh);

    // Intact glowing target core voxels (MeshBasicMaterial supports per-instance HDR bloom)
    this.glowIntactMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      map: this.voxelTexLight,
      toneMapped: false,
    });
    this.glowIntactMesh = new THREE.InstancedMesh(boxGeo, this.glowIntactMat, MAX_GLOW_INTACT);
    this.glowIntactMesh.frustumCulled = false;
    this.group.add(this.glowIntactMesh);

    // Dynamic shattered debris - standard
    this.stdDebrisMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.voxelTexLight,
      roughness: 0.52,
      metalness: 0.1,
    });
    this.stdDebris = this.createDebrisPool(boxGeo, this.stdDebrisMat, MAX_STD_DEBRIS, true);
    this.group.add(this.stdDebris.mesh);

    // Dynamic shattered debris - glowing cores
    this.glowDebrisMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      map: this.voxelTexLight,
      toneMapped: false,
    });
    this.glowDebris = this.createDebrisPool(boxGeo, this.glowDebrisMat, MAX_GLOW_DEBRIS, false);
    this.group.add(this.glowDebris.mesh);
  }

  private createDebrisPool(
    geo: THREE.BoxGeometry,
    mat: THREE.Material,
    capacity: number,
    shadows: boolean
  ): DebrisPool {
    const mesh = new THREE.InstancedMesh(geo, mat, capacity);
    mesh.castShadow = shadows;
    mesh.receiveShadow = shadows;
    mesh.frustumCulled = false;

    for (let i = 0; i < capacity; i++) {
      mesh.setMatrixAt(i, ZERO_MATRIX);
      mesh.setColorAt(i, this.tmpColor.setHex(0xffffff));
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

    return {
      capacity,
      mesh,
      cursor: 0,
      liveCount: 0,
      state: new Uint8Array(capacity),
      px: new Float32Array(capacity),
      py: new Float32Array(capacity),
      pz: new Float32Array(capacity),
      vx: new Float32Array(capacity),
      vy: new Float32Array(capacity),
      vz: new Float32Array(capacity),
      rx: new Float32Array(capacity),
      ry: new Float32Array(capacity),
      rz: new Float32Array(capacity),
      avx: new Float32Array(capacity),
      avy: new Float32Array(capacity),
      avz: new Float32Array(capacity),
      scale: new Float32Array(capacity),
      kind: new Uint8Array(capacity),
      dirtyMatrix: false,
    };
  }

  private getColorForKind(kind: VoxelKind, out: THREE.Color): THREE.Color {
    const pal = this.theme === 'dark' ? DARK_THEME : LIGHT_THEME;
    switch (kind) {
      case 'orange':
        out.setHex(pal.voxelOrange);
        break;
      case 'charcoal':
        out.setHex(pal.voxelCharcoal);
        break;
      case 'cyan':
        out.setHex(pal.voxelCyan);
        break;
      case 'white':
        out.setHex(pal.voxelWhite);
        break;
      case 'coreCyan':
        out.setHex(pal.coreEmissiveCyan);
        if (this.theme === 'dark') out.multiplyScalar(2.4);
        break;
      case 'coreOrange':
        out.setHex(pal.coreEmissiveOrange);
        if (this.theme === 'dark') out.multiplyScalar(2.35);
        break;
    }
    return out;
  }

  public setTheme(mode: ThemeMode): void {
    this.theme = mode;
    const pal = mode === 'dark' ? DARK_THEME : LIGHT_THEME;

    this.floorMat.map = mode === 'dark' ? this.floorTexDark : this.floorTexLight;
    this.floorMat.roughness = mode === 'dark' ? 0.42 : 0.72;
    this.floorMat.metalness = mode === 'dark' ? 0.25 : 0.06;
    this.floorMat.needsUpdate = true;

    this.wallMat.map = mode === 'dark' ? this.wallTexDark : this.wallTexLight;
    this.wallMat.roughness = mode === 'dark' ? 0.52 : 0.78;
    this.wallMat.needsUpdate = true;

    this.trimMat.color.setHex(pal.trimColor);
    this.trimMat.emissive.setHex(pal.trimEmissive);
    this.trimMat.emissiveIntensity = pal.trimEmissiveIntensity;

    const vTex = mode === 'dark' ? this.voxelTexDark : this.voxelTexLight;
    this.stdIntactMat.map = vTex;
    this.stdIntactMat.roughness = mode === 'dark' ? 0.36 : 0.48;
    this.stdIntactMat.metalness = mode === 'dark' ? 0.28 : 0.08;
    this.stdIntactMat.needsUpdate = true;

    this.stdDebrisMat.map = vTex;
    this.stdDebrisMat.roughness = mode === 'dark' ? 0.36 : 0.52;
    this.stdDebrisMat.metalness = mode === 'dark' ? 0.28 : 0.1;
    this.stdDebrisMat.needsUpdate = true;

    this.glowIntactMat.map = vTex;
    this.glowIntactMat.needsUpdate = true;
    this.glowDebrisMat.map = vTex;
    this.glowDebrisMat.needsUpdate = true;

    this.recolorAllInstances();
  }

  private recolorAllInstances(): void {
    for (let i = 0; i < this.voxels.length; i++) {
      const v = this.voxels[i];
      if (!v.alive) continue;
      this.getColorForKind(v.kind, this.tmpColor);
      if (v.isGlow) {
        this.glowIntactMesh.setColorAt(v.meshIndex, this.tmpColor);
      } else {
        this.stdIntactMesh.setColorAt(v.meshIndex, this.tmpColor);
      }
    }
    if (this.stdIntactMesh.instanceColor) this.stdIntactMesh.instanceColor.needsUpdate = true;
    if (this.glowIntactMesh.instanceColor) this.glowIntactMesh.instanceColor.needsUpdate = true;

    this.recolorDebrisPool(this.stdDebris);
    this.recolorDebrisPool(this.glowDebris);
  }

  private recolorDebrisPool(pool: DebrisPool): void {
    for (let i = 0; i < pool.capacity; i++) {
      if (pool.state[i] === 0) continue;
      const k = KIND_LIST[pool.kind[i]] ?? 'orange';
      this.getColorForKind(k, this.tmpColor);
      pool.mesh.setColorAt(i, this.tmpColor);
    }
    if (pool.mesh.instanceColor) pool.mesh.instanceColor.needsUpdate = true;
  }

  public gridToWorld(ix: number, iy: number, iz: number, out: THREE.Vector3): THREE.Vector3 {
    return out.set(ix * VOXEL_SIZE, (iy + 0.5) * VOXEL_SIZE, iz * VOXEL_SIZE);
  }

  private addVoxel(ix: number, iy: number, iz: number, kind: VoxelKind): void {
    if (iy < 0) return;
    const key = packKey(ix, iy, iz);
    if (this.gridMap.has(key)) return;

    const isGlow = kind === 'coreCyan' || kind === 'coreOrange';
    if (isGlow && this.glowIntactCount >= MAX_GLOW_INTACT) return;
    if (!isGlow && this.stdIntactCount >= MAX_STD_INTACT) return;

    const meshIndex = isGlow ? this.glowIntactCount++ : this.stdIntactCount++;
    const voxelIndex = this.voxels.length;

    this.voxels.push({
      ix,
      iy,
      iz,
      kind,
      isGlow,
      meshIndex,
      alive: true,
    });
    this.gridMap.set(key, voxelIndex);

    this.gridToWorld(ix, iy, iz, this.tmpPos);
    this.tmpMat.makeTranslation(this.tmpPos.x, this.tmpPos.y, this.tmpPos.z);
    this.getColorForKind(kind, this.tmpColor);

    if (isGlow) {
      this.glowIntactMesh.setMatrixAt(meshIndex, this.tmpMat);
      this.glowIntactMesh.setColorAt(meshIndex, this.tmpColor);
    } else {
      this.stdIntactMesh.setMatrixAt(meshIndex, this.tmpMat);
      this.stdIntactMesh.setColorAt(meshIndex, this.tmpColor);
    }
  }

  private clearDebrisPool(pool: DebrisPool): void {
    pool.cursor = 0;
    pool.liveCount = 0;
    pool.state.fill(0);
    for (let i = 0; i < pool.capacity; i++) {
      pool.mesh.setMatrixAt(i, ZERO_MATRIX);
    }
    pool.mesh.instanceMatrix.needsUpdate = true;
    pool.dirtyMatrix = false;
  }

  /**
   * Rebuilds all 9 destructible architectural voxel structures (~2,050 voxels) cleanly.
   */
  public rebuild(): void {
    this.voxels.length = 0;
    this.gridMap.clear();
    this.stdIntactCount = 0;
    this.glowIntactCount = 0;
    this.shatteredCount = 0;

    this.clearDebrisPool(this.stdDebris);
    this.clearDebrisPool(this.glowDebris);

    // ------------------------------------------------------------------
    // 1. FRONT BREACH COVER WALL (z_grid = +17, world z ~ +11.05m)
    //    Wide multi-layered tactical wall right in front of player spawn.
    // ------------------------------------------------------------------
    for (let x = -6; x <= 6; x++) {
      for (let y = 0; y <= 5; y++) {
        for (let z = 16; z <= 17; z++) {
          const isEndPillar = Math.abs(x) >= 5;
          if (y === 5 && !isEndPillar && Math.abs(x) <= 2) continue; // architectural parapet notch
          let kind: VoxelKind = 'orange';
          if (isEndPillar || y === 0) kind = 'charcoal';
          else if (y === 3 && Math.abs(x) <= 3 && z === 17) kind = 'coreCyan';
          else if (y === 4) kind = 'white';
          this.addVoxel(x, y, z, kind);
        }
      }
    }

    // ------------------------------------------------------------------
    // 2. CENTRAL MONOLITH TOWER (x = 0, z = 0)
    //    Iconic stepped skyscraper obelisk with hollow glowing energy core.
    // ------------------------------------------------------------------
    // Plinth base (y = 0..1)
    for (let x = -4; x <= 4; x++) {
      for (let z = -4; z <= 4; z++) {
        for (let y = 0; y <= 1; y++) {
          if (Math.abs(x) === 4 && Math.abs(z) === 4 && y === 1) continue;
          const isEdge = Math.abs(x) === 4 || Math.abs(z) === 4;
          const kind: VoxelKind = isEdge ? 'charcoal' : y === 1 ? 'orange' : 'charcoal';
          this.addVoxel(x, y, z, kind);
        }
      }
    }

    // Main Monolith Shaft (y = 2..11) — multi-layered shell + hollow glowing core
    for (let y = 2; y <= 11; y++) {
      for (let x = -3; x <= 3; x++) {
        for (let z = -3; z <= 3; z++) {
          const ax = Math.abs(x);
          const az = Math.abs(z);
          const onShell = ax === 3 || az === 3;
          const isCorner = ax >= 2 && az >= 2;

          // Inner glowing energy core column
          if (ax <= 1 && az <= 1 && y >= 3 && y <= 9) {
            const isCenter = ax === 0 && az === 0;
            if (isCenter || (ax + az === 1 && y % 2 === 1)) {
              this.addVoxel(x, y, z, y % 3 === 0 ? 'coreOrange' : 'coreCyan');
            }
            continue;
          }

          // Vertical viewing slits on cardinal faces exposing the glowing core!
          if ((ax === 0 && az === 3 && y >= 4 && y <= 8) || (az === 0 && ax === 3 && y >= 4 && y <= 8)) {
            continue;
          }

          if (onShell) {
            let kind: VoxelKind = 'orange';
            if (isCorner) kind = 'charcoal';
            else if (y === 2 || y === 6 || y === 10) kind = 'white';
            else if (y === 11) kind = 'cyan';
            this.addVoxel(x, y, z, kind);
          } else if (ax === 2 && az === 2) {
            // Inner structural ribs
            this.addVoxel(x, y, z, 'charcoal');
          }
        }
      }
    }

    // Stepped Crown & Spire (y = 12..15)
    for (let x = -2; x <= 2; x++) {
      for (let z = -2; z <= 2; z++) {
        const isEdge = Math.abs(x) === 2 || Math.abs(z) === 2;
        this.addVoxel(x, 12, z, isEdge ? 'charcoal' : 'orange');
      }
    }
    for (let x = -1; x <= 1; x++) {
      for (let z = -1; z <= 1; z++) {
        this.addVoxel(x, 13, z, x === 0 && z === 0 ? 'coreCyan' : 'orange');
      }
    }
    this.addVoxel(0, 14, 0, 'coreCyan');
    this.addVoxel(0, 15, 0, 'coreCyan');

    // ------------------------------------------------------------------
    // 3. NORTH BRIDGE ARCH (z_grid = -19..-17, world z ~ -11.7m)
    //    Grand architectural span with twin towers and glowing keystone.
    // ------------------------------------------------------------------
    // Twin Arch Pillars
    for (const side of [-1, 1]) {
      const cx = side * 9;
      for (let x = cx - 1; x <= cx + 1; x++) {
        for (let z = -19; z <= -17; z++) {
          for (let y = 0; y <= 8; y++) {
            const kind: VoxelKind =
              y === 0 || y === 8
                ? 'charcoal'
                : x === cx && z === -17 && (y === 3 || y === 5)
                ? 'coreCyan'
                : Math.abs(x - cx) === 1
                ? 'charcoal'
                : 'white';
            this.addVoxel(x, y, z, kind);
          }
        }
      }
    }
    // Bridge Span Deck (y = 7..9)
    for (let x = -8; x <= 8; x++) {
      for (let z = -19; z <= -17; z++) {
        for (let y = 7; y <= 9; y++) {
          if (y === 7 && Math.abs(x) <= 5 && z === -18) continue; // arch curve recess
          let kind: VoxelKind = 'orange';
          if (y === 9) kind = Math.abs(x) % 2 === 0 ? 'charcoal' : 'white';
          else if (y === 7 && Math.abs(x) <= 4) kind = 'coreCyan';
          else if (Math.abs(x) <= 1 && y === 8 && z === -17) kind = 'coreOrange';
          this.addVoxel(x, y, z, kind);
        }
      }
    }

    // ------------------------------------------------------------------
    // 4. WEST BASTION COVER WALL & TARGET CORE (x ~ -11m, z ~ +2m)
    // ------------------------------------------------------------------
    for (let z = -1; z <= 8; z++) {
      for (let y = 0; y <= 6; y++) {
        for (let x = -18; x <= -17; x++) {
          if (y === 6 && z >= 2 && z <= 5) continue;
          if (y >= 3 && y <= 4 && z >= 3 && z <= 4 && x === -17) {
            this.addVoxel(x, y, z, 'coreOrange');
            continue;
          }
          let kind: VoxelKind = 'orange';
          if (y === 0 || z === -1 || z === 8) kind = 'charcoal';
          else if (y === 5) kind = 'cyan';
          else if (x === -18) kind = 'charcoal';
          this.addVoxel(x, y, z, kind);
        }
      }
    }

    // ------------------------------------------------------------------
    // 5. EAST BASTION COVER WALL & TARGET CORE (x ~ +11m, z ~ +2m)
    // ------------------------------------------------------------------
    for (let z = -1; z <= 8; z++) {
      for (let y = 0; y <= 6; y++) {
        for (let x = 17; x <= 18; x++) {
          if (y === 6 && z >= 2 && z <= 5) continue;
          if (y >= 3 && y <= 4 && z >= 3 && z <= 4 && x === 17) {
            this.addVoxel(x, y, z, 'coreCyan');
            continue;
          }
          let kind: VoxelKind = 'orange';
          if (y === 0 || z === -1 || z === 8) kind = 'charcoal';
          else if (y === 5) kind = 'white';
          else if (x === 18) kind = 'charcoal';
          this.addVoxel(x, y, z, kind);
        }
      }
    }

    // ------------------------------------------------------------------
    // 6. NORTHWEST SKY-BRIDGE CANTILEVER PILLAR (x ~ -12m, z ~ -9m)
    // ------------------------------------------------------------------
    for (let x = -20; x <= -17; x++) {
      for (let z = -15; z <= -12; z++) {
        for (let y = 0; y <= 9; y++) {
          const isEdge = x === -20 || x === -17 || z === -15 || z === -12;
          if (!isEdge && y >= 2 && y <= 7) {
            if (y % 2 === 0) this.addVoxel(x, y, z, 'coreCyan');
            continue;
          }
          const kind: VoxelKind = y % 3 === 0 ? 'charcoal' : y >= 8 ? 'cyan' : 'orange';
          this.addVoxel(x, y, z, kind);
        }
      }
    }
    // Cantilevered Overhang Arm pointing inward
    for (let x = -16; x <= -12; x++) {
      for (let z = -14; z <= -13; z++) {
        for (let y = 7; y <= 8; y++) {
          this.addVoxel(x, y, z, y === 8 ? 'orange' : 'charcoal');
        }
      }
    }

    // ------------------------------------------------------------------
    // 7. NORTHEAST RESONANCE PYLON (x ~ +12m, z ~ -9m)
    // ------------------------------------------------------------------
    for (let x = 17; x <= 20; x++) {
      for (let z = -15; z <= -12; z++) {
        for (let y = 0; y <= 10; y++) {
          const isInner = (x === 18 || x === 19) && (z === -14 || z === -13);
          if (isInner && y >= 2 && y <= 8) {
            this.addVoxel(x, y, z, y % 2 === 0 ? 'coreOrange' : 'coreCyan');
            continue;
          }
          if ((x === 18 || x === 19) && z === -12 && y >= 3 && y <= 7) continue; // open slit facing player
          const kind: VoxelKind = y === 0 || y === 10 ? 'charcoal' : y % 4 === 0 ? 'white' : 'orange';
          this.addVoxel(x, y, z, kind);
        }
      }
    }

    // ------------------------------------------------------------------
    // 8. SOUTHWEST & SOUTHEAST FLANK CHEVRON BARRICADES (x ~ ±10m, z ~ +12m)
    // ------------------------------------------------------------------
    for (const side of [-1, 1]) {
      for (let i = 0; i <= 5; i++) {
        const bx = side * (12 + i);
        const bz = 20 - Math.floor(i * 0.5);
        for (let y = 0; y <= 3; y++) {
          for (let dz = 0; dz <= 1; dz++) {
            const kind: VoxelKind =
              y === 0 ? 'charcoal' : y === 2 && i === 2 && dz === 1 ? 'coreCyan' : y === 3 ? 'white' : 'orange';
            this.addVoxel(bx, y, bz + dz, kind);
          }
        }
      }
    }

    // ------------------------------------------------------------------
    // 9. TWIN MID-ARENA GLOWING TARGET CORE PEDESTALS (x ~ ±5.8m, z ~ +5.2m)
    // ------------------------------------------------------------------
    for (const side of [-1, 1]) {
      const cx = side * 9;
      const cz = 8;
      for (let x = cx - 1; x <= cx + 1; x++) {
        for (let z = cz - 1; z <= cz + 1; z++) {
          this.addVoxel(x, 0, z, 'charcoal');
          if (x === cx || z === cz) this.addVoxel(x, 1, z, 'white');
        }
      }
      this.addVoxel(cx, 2, cz, 'charcoal');
      this.addVoxel(cx, 3, cz, side < 0 ? 'coreCyan' : 'coreOrange');
      this.addVoxel(cx, 4, cz, side < 0 ? 'coreCyan' : 'coreOrange');
      this.addVoxel(cx, 5, cz, 'charcoal');
    }

    // Zero out unused intact slots
    for (let i = this.stdIntactCount; i < MAX_STD_INTACT; i++) {
      this.stdIntactMesh.setMatrixAt(i, ZERO_MATRIX);
    }
    for (let i = this.glowIntactCount; i < MAX_GLOW_INTACT; i++) {
      this.glowIntactMesh.setMatrixAt(i, ZERO_MATRIX);
    }

    this.stdIntactMesh.count = this.stdIntactCount;
    this.glowIntactMesh.count = this.glowIntactCount;
    this.stdIntactMesh.instanceMatrix.needsUpdate = true;
    this.glowIntactMesh.instanceMatrix.needsUpdate = true;
    if (this.stdIntactMesh.instanceColor) this.stdIntactMesh.instanceColor.needsUpdate = true;
    if (this.glowIntactMesh.instanceColor) this.glowIntactMesh.instanceColor.needsUpdate = true;

    this.totalInitialVoxels = this.voxels.length;
  }

  public getActiveDebrisCount(): number {
    return this.stdDebris.liveCount + this.glowDebris.liveCount;
  }

  /**
   * Fast 3D DDA voxel raycast + floor/perimeter wall fallback.
   */
  public raycast(origin: THREE.Vector3, dir: THREE.Vector3, maxDist = 90): VoxelRaycastHit | null {
    const invSize = 1 / VOXEL_SIZE;

    // Starting grid cell
    let ix = Math.round(origin.x * invSize);
    let iy = Math.floor(origin.y * invSize);
    let iz = Math.round(origin.z * invSize);

    const stepX = dir.x >= 0 ? 1 : -1;
    const stepY = dir.y >= 0 ? 1 : -1;
    const stepZ = dir.z >= 0 ? 1 : -1;

    // World boundary of current cell along step direction
    const nextBoundaryX = (ix + 0.5 * stepX) * VOXEL_SIZE;
    const nextBoundaryY = (iy + (stepY > 0 ? 1 : 0)) * VOXEL_SIZE;
    const nextBoundaryZ = (iz + 0.5 * stepZ) * VOXEL_SIZE;

    let tMaxX = Math.abs(dir.x) > 1e-6 ? (nextBoundaryX - origin.x) / dir.x : Infinity;
    let tMaxY = Math.abs(dir.y) > 1e-6 ? (nextBoundaryY - origin.y) / dir.y : Infinity;
    let tMaxZ = Math.abs(dir.z) > 1e-6 ? (nextBoundaryZ - origin.z) / dir.z : Infinity;

    const tDeltaX = Math.abs(dir.x) > 1e-6 ? VOXEL_SIZE / Math.abs(dir.x) : Infinity;
    const tDeltaY = Math.abs(dir.y) > 1e-6 ? VOXEL_SIZE / Math.abs(dir.y) : Infinity;
    const tDeltaZ = Math.abs(dir.z) > 1e-6 ? VOXEL_SIZE / Math.abs(dir.z) : Infinity;

    let t = 0;
    let nx = 0;
    let ny = 1;
    let nz = 0;

    // Check up to 220 grid steps
    for (let step = 0; step < 220 && t <= maxDist; step++) {
      if (iy >= 0 && iy <= 40 && Math.abs(ix) <= 60 && Math.abs(iz) <= 60) {
        const idx = this.gridMap.get(packKey(ix, iy, iz));
        if (idx !== undefined) {
          const v = this.voxels[idx];
          if (v.alive) {
            const hitPoint = origin.clone().addScaledVector(dir, Math.max(0, t));
            return {
              point: hitPoint,
              normal: new THREE.Vector3(nx, ny, nz),
              distance: Math.max(0, t),
              voxelIndex: idx,
              hitCore: v.isGlow,
            };
          }
        }
      }

      if (tMaxX < tMaxY) {
        if (tMaxX < tMaxZ) {
          t = tMaxX;
          tMaxX += tDeltaX;
          ix += stepX;
          nx = -stepX;
          ny = 0;
          nz = 0;
        } else {
          t = tMaxZ;
          tMaxZ += tDeltaZ;
          iz += stepZ;
          nx = 0;
          ny = 0;
          nz = -stepZ;
        }
      } else {
        if (tMaxY < tMaxZ) {
          t = tMaxY;
          tMaxY += tDeltaY;
          iy += stepY;
          nx = 0;
          ny = -stepY;
          nz = 0;
        } else {
          t = tMaxZ;
          tMaxZ += tDeltaZ;
          iz += stepZ;
          nx = 0;
          ny = 0;
          nz = -stepZ;
        }
      }
    }

    // Fallback: Floor or Arena Perimeter Walls
    let bestT = maxDist + 1;
    const bestNormal = new THREE.Vector3(0, 1, 0);

    if (dir.y < -1e-5 && origin.y > 0) {
      const tf = -origin.y / dir.y;
      if (tf > 0 && tf < bestT) {
        bestT = tf;
        bestNormal.set(0, 1, 0);
      }
    }
    if (Math.abs(dir.x) > 1e-5) {
      const tx = (dir.x > 0 ? ARENA_HALF - origin.x : -ARENA_HALF - origin.x) / dir.x;
      if (tx > 0 && tx < bestT) {
        bestT = tx;
        bestNormal.set(dir.x > 0 ? -1 : 1, 0, 0);
      }
    }
    if (Math.abs(dir.z) > 1e-5) {
      const tz = (dir.z > 0 ? ARENA_HALF - origin.z : -ARENA_HALF - origin.z) / dir.z;
      if (tz > 0 && tz < bestT) {
        bestT = tz;
        bestNormal.set(0, 0, dir.z > 0 ? -1 : 1);
      }
    }

    if (bestT <= maxDist) {
      return {
        point: origin.clone().addScaledVector(dir, bestT),
        normal: bestNormal,
        distance: bestT,
        voxelIndex: -1,
        hitCore: false,
      };
    }

    return null;
  }

  /**
   * Shatters voxels within a sphere (or railgun punch tunnel) and spawns dynamic debris cubes.
   */
  public shatterSphere(
    center: THREE.Vector3,
    radius: number,
    impulseStrength: number,
    upwardLift: number,
    forwardDir?: THREE.Vector3,
    forwardStretch = 0
  ): ShatterResult {
    const invSize = 1 / VOXEL_SIZE;
    const searchR = radius + forwardStretch + VOXEL_SIZE;

    const minX = Math.floor((center.x - searchR) * invSize);
    const maxX = Math.ceil((center.x + searchR) * invSize);
    const minY = Math.max(0, Math.floor((center.y - searchR) * invSize));
    const maxY = Math.ceil((center.y + searchR) * invSize);
    const minZ = Math.floor((center.z - searchR) * invSize);
    const maxZ = Math.ceil((center.z + searchR) * invSize);

    let stdDirty = false;
    let glowDirty = false;
    let count = 0;
    let coreHits = 0;
    const corePositions: THREE.Vector3[] = [];

    const radiusSq = radius * radius;
    const vPos = new THREE.Vector3();
    const diff = new THREE.Vector3();

    for (let ix = minX; ix <= maxX; ix++) {
      for (let iy = minY; iy <= maxY; iy++) {
        for (let iz = minZ; iz <= maxZ; iz++) {
          const key = packKey(ix, iy, iz);
          const idx = this.gridMap.get(key);
          if (idx === undefined) continue;

          const v = this.voxels[idx];
          if (!v.alive) continue;

          this.gridToWorld(ix, iy, iz, vPos);
          diff.subVectors(vPos, center);

          let distSq = diff.lengthSq();

          // Optional forward punch-through tunnel for railgun
          if (forwardDir && forwardStretch > 0) {
            const proj = diff.dot(forwardDir);
            if (proj >= -0.5 && proj <= forwardStretch) {
              const perpX = diff.x - forwardDir.x * proj;
              const perpY = diff.y - forwardDir.y * proj;
              const perpZ = diff.z - forwardDir.z * proj;
              const perpSq = perpX * perpX + perpY * perpY + perpZ * perpZ;
              if (perpSq < distSq) distSq = perpSq;
            }
          }

          if (distSq > radiusSq) continue;

          // Destroy intact voxel
          v.alive = false;
          this.gridMap.delete(key);
          count++;
          this.shatteredCount++;

          if (v.isGlow) {
            this.glowIntactMesh.setMatrixAt(v.meshIndex, ZERO_MATRIX);
            glowDirty = true;
            coreHits++;
            corePositions.push(vPos.clone());
          } else {
            this.stdIntactMesh.setMatrixAt(v.meshIndex, ZERO_MATRIX);
            stdDirty = true;
          }

          // Compute explosive impulse vector
          const dist = Math.sqrt(distSq);
          const falloff = Math.max(0.25, 1 - dist / (radius * 1.15));
          const dirX = dist > 0.01 ? diff.x / dist : (Math.random() - 0.5) * 2;
          const dirY = dist > 0.01 ? diff.y / dist : 0.6;
          const dirZ = dist > 0.01 ? diff.z / dist : (Math.random() - 0.5) * 2;

          const speed = impulseStrength * falloff * (0.7 + Math.random() * 0.65);
          let vx = dirX * speed + (Math.random() - 0.5) * 3.8;
          let vy = dirY * speed + upwardLift * falloff * (0.7 + Math.random() * 0.6);
          let vz = dirZ * speed + (Math.random() - 0.5) * 3.8;

          if (forwardDir) {
            const push = impulseStrength * 0.85 * (0.75 + Math.random() * 0.5);
            vx += forwardDir.x * push;
            vy += forwardDir.y * push * 0.6 + 1.5;
            vz += forwardDir.z * push;
          }

          this.spawnDebris(vPos.x, vPos.y, vPos.z, vx, vy, vz, v.kind, v.isGlow);
        }
      }
    }

    if (stdDirty) this.stdIntactMesh.instanceMatrix.needsUpdate = true;
    if (glowDirty) this.glowIntactMesh.instanceMatrix.needsUpdate = true;

    // Also wake up & blast any settled debris within shockwave radius!
    this.applyImpulseToDebris(this.stdDebris, center, radius * 1.35, impulseStrength * 0.85, upwardLift);
    this.applyImpulseToDebris(this.glowDebris, center, radius * 1.35, impulseStrength * 0.9, upwardLift);

    return { count, coreHits, corePositions };
  }

  private spawnDebris(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    kind: VoxelKind,
    isGlow: boolean
  ): void {
    const pool = isGlow ? this.glowDebris : this.stdDebris;

    // Allocate slot (ring buffer)
    const slot = pool.cursor;
    pool.cursor = (pool.cursor + 1) % pool.capacity;

    if (pool.state[slot] === 0) {
      pool.liveCount++;
    }

    pool.state[slot] = 1; // active moving
    pool.px[slot] = x;
    pool.py[slot] = y;
    pool.pz[slot] = z;
    pool.vx[slot] = vx;
    pool.vy[slot] = vy;
    pool.vz[slot] = vz;
    pool.rx[slot] = Math.random() * 0.3;
    pool.ry[slot] = Math.random() * 0.3;
    pool.rz[slot] = Math.random() * 0.3;
    pool.avx[slot] = (Math.random() - 0.5) * 14;
    pool.avy[slot] = (Math.random() - 0.5) * 14;
    pool.avz[slot] = (Math.random() - 0.5) * 14;
    pool.scale[slot] = 0.86 + Math.random() * 0.14;
    pool.kind[slot] = kindToByte(kind);

    this.getColorForKind(kind, this.tmpColor);
    pool.mesh.setColorAt(slot, this.tmpColor);
    if (pool.mesh.instanceColor) pool.mesh.instanceColor.needsUpdate = true;
    pool.dirtyMatrix = true;
  }

  private applyImpulseToDebris(
    pool: DebrisPool,
    center: THREE.Vector3,
    radius: number,
    strength: number,
    upwardLift: number
  ): void {
    const rSq = radius * radius;
    for (let i = 0; i < pool.capacity; i++) {
      if (pool.state[i] === 0) continue;
      const dx = pool.px[i] - center.x;
      const dy = pool.py[i] - center.y;
      const dz = pool.pz[i] - center.z;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq > rSq) continue;

      const dist = Math.sqrt(dSq) + 0.001;
      const falloff = 1 - dist / radius;
      const boost = strength * falloff * (0.75 + Math.random() * 0.5);

      pool.state[i] = 1; // wake up!
      pool.vx[i] += (dx / dist) * boost;
      pool.vy[i] += Math.max(0.25, dy / dist) * boost + upwardLift * falloff;
      pool.vz[i] += (dz / dist) * boost;
      pool.avx[i] += (Math.random() - 0.5) * 12 * falloff;
      pool.avy[i] += (Math.random() - 0.5) * 12 * falloff;
      pool.avz[i] += (Math.random() - 0.5) * 12 * falloff;
    }
  }

  /**
   * Advances dynamic debris rigid-body physics at 60fps with gravity, floor bounce restitution,
   * arena wall bounce, and automatic settling sleep.
   */
  public updatePhysics(dt: number): void {
    if (dt <= 0) return;
    this.stepDebrisPool(this.stdDebris, dt);
    this.stepDebrisPool(this.glowDebris, dt);
  }

  private stepDebrisPool(pool: DebrisPool, dt: number): void {
    const gravity = -24.5;
    const halfCube = VOXEL_SIZE * 0.5;
    const wallLimit = ARENA_HALF - halfCube - 0.1;
    const restitution = 0.46;
    const floorFriction = 0.78;
    const airDrag = Math.pow(0.992, dt * 60);

    let updatedAny = pool.dirtyMatrix;
    pool.dirtyMatrix = false;

    for (let i = 0; i < pool.capacity; i++) {
      if (pool.state[i] !== 1) continue;

      updatedAny = true;

      // Integrate velocity
      let vx = pool.vx[i] * airDrag;
      let vy = pool.vy[i] + gravity * dt;
      let vz = pool.vz[i] * airDrag;

      // Integrate position
      let px = pool.px[i] + vx * dt;
      let py = pool.py[i] + vy * dt;
      let pz = pool.pz[i] + vz * dt;

      // Integrate rotation
      let rx = pool.rx[i] + pool.avx[i] * dt;
      let ry = pool.ry[i] + pool.avy[i] * dt;
      let rz = pool.rz[i] + pool.avz[i] * dt;

      const s = pool.scale[i];
      const floorY = halfCube * s;

      // Floor collision with restitution & friction
      if (py < floorY) {
        py = floorY;
        if (vy < -1.1) {
          vy = -vy * restitution;
          vx *= floorFriction;
          vz *= floorFriction;
          pool.avx[i] *= 0.72;
          pool.avy[i] *= 0.72;
          pool.avz[i] *= 0.72;
        } else {
          vy = 0;
          vx *= Math.pow(0.75, dt * 60);
          vz *= Math.pow(0.75, dt * 60);
          pool.avx[i] *= 0.65;
          pool.avy[i] *= 0.65;
          pool.avz[i] *= 0.65;

          // Gently flatten onto a resting face & put to sleep when nearly still
          const speedSq = vx * vx + vz * vz;
          if (speedSq < 0.045) {
            vx = 0;
            vy = 0;
            vz = 0;
            pool.avx[i] = 0;
            pool.avy[i] = 0;
            pool.avz[i] = 0;
            rx = Math.round(rx / (Math.PI * 0.5)) * (Math.PI * 0.5);
            rz = Math.round(rz / (Math.PI * 0.5)) * (Math.PI * 0.5);
            pool.state[i] = 2; // sleep on floor
          }
        }
      }

      // Arena boundary wall collisions
      if (px < -wallLimit) {
        px = -wallLimit;
        vx = Math.abs(vx) * 0.55;
      } else if (px > wallLimit) {
        px = wallLimit;
        vx = -Math.abs(vx) * 0.55;
      }

      if (pz < -wallLimit) {
        pz = -wallLimit;
        vz = Math.abs(vz) * 0.55;
      } else if (pz > wallLimit) {
        pz = wallLimit;
        vz = -Math.abs(vz) * 0.55;
      }

      pool.px[i] = px;
      pool.py[i] = py;
      pool.pz[i] = pz;
      pool.vx[i] = vx;
      pool.vy[i] = vy;
      pool.vz[i] = vz;
      pool.rx[i] = rx;
      pool.ry[i] = ry;
      pool.rz[i] = rz;

      // Compose instance matrix
      this.tmpPos.set(px, py, pz);
      this.tmpEuler.set(rx, ry, rz);
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.tmpScale.set(s, s, s);
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      pool.mesh.setMatrixAt(i, this.tmpMat);
    }

    if (updatedAny) {
      pool.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /**
   * Resolves player capsule/AABB collisions cleanly against intact voxels & arena walls.
   * Allows walking right through holes blasted into walls!
   */
  public resolvePlayerCollision(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    playerRadius: number,
    eyeHeight: number
  ): boolean {
    let grounded = false;
    const feetY = pos.y - eyeHeight;

    // Arena floor
    if (feetY <= 0) {
      pos.y = eyeHeight;
      if (vel.y < 0) vel.y = 0;
      grounded = true;
    }

    // Arena perimeter walls
    const maxCoord = ARENA_HALF - playerRadius - 0.15;
    if (pos.x < -maxCoord) {
      pos.x = -maxCoord;
      if (vel.x < 0) vel.x = 0;
    } else if (pos.x > maxCoord) {
      pos.x = maxCoord;
      if (vel.x > 0) vel.x = 0;
    }
    if (pos.z < -maxCoord) {
      pos.z = -maxCoord;
      if (vel.z < 0) vel.z = 0;
    } else if (pos.z > maxCoord) {
      pos.z = maxCoord;
      if (vel.z > 0) vel.z = 0;
    }

    // Check overlapping intact voxels around player body
    const invSize = 1 / VOXEL_SIZE;
    const minX = Math.floor((pos.x - playerRadius - VOXEL_SIZE * 0.5) * invSize);
    const maxX = Math.ceil((pos.x + playerRadius + VOXEL_SIZE * 0.5) * invSize);
    const minZ = Math.floor((pos.z - playerRadius - VOXEL_SIZE * 0.5) * invSize);
    const maxZ = Math.ceil((pos.z + playerRadius + VOXEL_SIZE * 0.5) * invSize);
    const minY = Math.max(0, Math.floor((pos.y - eyeHeight) * invSize));
    const maxY = Math.floor((pos.y + 0.18) * invSize);

    const halfV = VOXEL_SIZE * 0.5;

    for (let ix = minX; ix <= maxX; ix++) {
      for (let iz = minZ; iz <= maxZ; iz++) {
        for (let iy = minY; iy <= maxY; iy++) {
          const idx = this.gridMap.get(packKey(ix, iy, iz));
          if (idx === undefined || !this.voxels[idx].alive) continue;

          const vx = ix * VOXEL_SIZE;
          const vz = iz * VOXEL_SIZE;
          const vTop = (iy + 1) * VOXEL_SIZE;
          const vBot = iy * VOXEL_SIZE;

          const curFeet = pos.y - eyeHeight;
          const curHead = pos.y + 0.15;
          if (curHead <= vBot + 0.02 || curFeet >= vTop - 0.02) continue;

          const dx = pos.x - vx;
          const dz = pos.z - vz;
          const overlapX = halfV + playerRadius - Math.abs(dx);
          const overlapZ = halfV + playerRadius - Math.abs(dz);

          if (overlapX > 0 && overlapZ > 0) {
            // Allow stepping up / landing on top of voxel
            if (vTop - curFeet <= 0.45 && vel.y <= 0.5) {
              pos.y = vTop + eyeHeight;
              vel.y = 0;
              grounded = true;
            } else if (overlapX < overlapZ) {
              pos.x += dx >= 0 ? overlapX : -overlapX;
              vel.x = 0;
            } else {
              pos.z += dz >= 0 ? overlapZ : -overlapZ;
              vel.z = 0;
            }
          }
        }
      }
    }

    return grounded;
  }
}

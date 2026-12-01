import * as THREE from 'three';
import { DARK_THEME, LIGHT_THEME, ThemeMode } from './theme';
import { VoxelWorld } from './voxelWorld';

interface BeamEffect {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  maxAge: number;
}

interface ShockwaveEffect {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  ringMesh: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  age: number;
  maxAge: number;
  maxRadius: number;
}

interface RocketProjectile {
  mesh: THREE.Group;
  pos: THREE.Vector3;
  dir: THREE.Vector3;
  speed: number;
  age: number;
  maxAge: number;
  onImpact?: (pos: THREE.Vector3) => void;
}

const MAX_SPARKS = 420;
const ZERO_MATRIX = new THREE.Matrix4().makeScale(0, 0, 0);

/**
 * High-speed VFX manager: railgun beams, concussion rockets, radial shockwaves,
 * dynamic impact lights, and an instanced spark particle system.
 */
export class VFXManager {
  public readonly group = new THREE.Group();

  private theme: ThemeMode = 'light';
  private beams: BeamEffect[] = [];
  private shockwaves: ShockwaveEffect[] = [];
  private rockets: RocketProjectile[] = [];

  // Shared geometries
  private readonly beamGeo = new THREE.CylinderGeometry(0.055, 0.055, 1, 8, 1, true);
  private readonly shockGeo = new THREE.SphereGeometry(1, 24, 16);
  private readonly ringGeo = new THREE.RingGeometry(0.75, 1.0, 32);
  private readonly rocketCoreGeo = new THREE.OctahedronGeometry(0.22, 1);
  private readonly rocketHaloGeo = new THREE.SphereGeometry(0.38, 12, 10);

  // Reusable dynamic flash light for impacts
  private impactLight: THREE.PointLight;
  private impactLightAge = 1;

  // Instanced spark system
  private sparkMesh: THREE.InstancedMesh;
  private sparkCursor = 0;
  private sparkAge = new Float32Array(MAX_SPARKS);
  private sparkMaxAge = new Float32Array(MAX_SPARKS);
  private sparkPx = new Float32Array(MAX_SPARKS);
  private sparkPy = new Float32Array(MAX_SPARKS);
  private sparkPz = new Float32Array(MAX_SPARKS);
  private sparkVx = new Float32Array(MAX_SPARKS);
  private sparkVy = new Float32Array(MAX_SPARKS);
  private sparkVz = new Float32Array(MAX_SPARKS);

  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpColor = new THREE.Color();
  private readonly upVec = new THREE.Vector3(0, 1, 0);

  constructor() {
    this.impactLight = new THREE.PointLight(0xff7a2e, 0, 26, 1.5);
    this.group.add(this.impactLight);

    const sparkGeo = new THREE.BoxGeometry(0.11, 0.11, 0.28);
    const sparkMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      toneMapped: false,
    });
    this.sparkMesh = new THREE.InstancedMesh(sparkGeo, sparkMat, MAX_SPARKS);
    this.sparkMesh.frustumCulled = false;
    for (let i = 0; i < MAX_SPARKS; i++) {
      this.sparkMesh.setMatrixAt(i, ZERO_MATRIX);
      this.sparkMesh.setColorAt(i, this.tmpColor.setHex(0xffffff));
    }
    this.sparkMesh.instanceMatrix.needsUpdate = true;
    if (this.sparkMesh.instanceColor) this.sparkMesh.instanceColor.needsUpdate = true;
    this.group.add(this.sparkMesh);
  }

  public setTheme(mode: ThemeMode): void {
    this.theme = mode;
  }

  public clear(): void {
    for (const b of this.beams) {
      this.group.remove(b.mesh);
      b.mat.dispose();
    }
    this.beams.length = 0;

    for (const s of this.shockwaves) {
      this.group.remove(s.mesh);
      this.group.remove(s.ringMesh);
      s.mat.dispose();
      s.ringMat.dispose();
    }
    this.shockwaves.length = 0;

    for (const r of this.rockets) {
      this.group.remove(r.mesh);
    }
    this.rockets.length = 0;

    this.sparkMaxAge.fill(0);
    for (let i = 0; i < MAX_SPARKS; i++) {
      this.sparkMesh.setMatrixAt(i, ZERO_MATRIX);
    }
    this.sparkMesh.instanceMatrix.needsUpdate = true;
    this.impactLight.intensity = 0;
  }

  /**
   * Spawns a crisp high-velocity railgun energy beam from start to end.
   */
  public spawnRailgunBeam(start: THREE.Vector3, end: THREE.Vector3): void {
    const pal = this.theme === 'dark' ? DARK_THEME : LIGHT_THEME;
    const diff = new THREE.Vector3().subVectors(end, start);
    const length = Math.max(0.2, diff.length());
    const mid = new THREE.Vector3().addVectors(start, end).multiplyScalar(0.5);

    const col = new THREE.Color(pal.railBeamColor);
    if (this.theme === 'dark') col.multiplyScalar(2.8);

    const mat = new THREE.MeshBasicMaterial({
      color: col,
      transparent: true,
      opacity: 0.95,
      blending: this.theme === 'dark' ? THREE.AdditiveBlending : THREE.NormalBlending,
      depthWrite: false,
      toneMapped: false,
    });

    const mesh = new THREE.Mesh(this.beamGeo, mat);
    mesh.position.copy(mid);
    mesh.scale.set(1.1, length, 1.1);
    mesh.quaternion.setFromUnitVectors(this.upVec, diff.normalize());
    this.group.add(mesh);

    this.beams.push({ mesh, mat, age: 0, maxAge: 0.19 });

    // Flash light at impact point
    this.impactLight.color.setHex(pal.railBeamColor);
    this.impactLight.position.copy(end);
    this.impactLight.intensity = this.theme === 'dark' ? 28 : 12;
    this.impactLightAge = 0;
  }

  /**
   * Launches a visible glowing Concussion Rocket projectile.
   */
  public spawnRocket(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    onImpact?: (pos: THREE.Vector3) => void
  ): void {
    const pal = this.theme === 'dark' ? DARK_THEME : LIGHT_THEME;
    const rocketGroup = new THREE.Group();

    const coreCol = new THREE.Color(pal.rocketColor);
    if (this.theme === 'dark') coreCol.multiplyScalar(3.0);

    const core = new THREE.Mesh(
      this.rocketCoreGeo,
      new THREE.MeshBasicMaterial({ color: coreCol, toneMapped: false })
    );
    const halo = new THREE.Mesh(
      this.rocketHaloGeo,
      new THREE.MeshBasicMaterial({
        color: coreCol,
        transparent: true,
        opacity: 0.38,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      })
    );
    rocketGroup.add(core, halo);
    rocketGroup.position.copy(origin);
    this.group.add(rocketGroup);

    this.rockets.push({
      mesh: rocketGroup,
      pos: origin.clone(),
      dir: dir.clone().normalize(),
      speed: 38,
      age: 0,
      maxAge: 3.5,
      onImpact,
    });
  }

  /**
   * Spawns a massive expanding radial shockwave dome + floor ring.
   */
  public spawnShockwave(center: THREE.Vector3, maxRadius: number, colorHex?: number): void {
    const pal = this.theme === 'dark' ? DARK_THEME : LIGHT_THEME;
    const col = new THREE.Color(colorHex ?? pal.rocketColor);
    if (this.theme === 'dark') col.multiplyScalar(2.6);

    const mat = new THREE.MeshBasicMaterial({
      color: col,
      transparent: true,
      opacity: 0.42,
      wireframe: false,
      blending: this.theme === 'dark' ? THREE.AdditiveBlending : THREE.NormalBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(this.shockGeo, mat);
    mesh.position.copy(center);
    mesh.scale.setScalar(0.3);
    this.group.add(mesh);

    const ringMat = new THREE.MeshBasicMaterial({
      color: col,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      blending: this.theme === 'dark' ? THREE.AdditiveBlending : THREE.NormalBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const ringMesh = new THREE.Mesh(this.ringGeo, ringMat);
    ringMesh.position.set(center.x, Math.max(0.08, center.y * 0.15), center.z);
    ringMesh.rotation.x = -Math.PI / 2;
    ringMesh.scale.setScalar(0.4);
    this.group.add(ringMesh);

    this.shockwaves.push({
      mesh,
      mat,
      ringMesh,
      ringMat,
      age: 0,
      maxAge: 0.48,
      maxRadius,
    });

    this.impactLight.color.setHex(colorHex ?? pal.rocketColor);
    this.impactLight.position.copy(center);
    this.impactLight.intensity = this.theme === 'dark' ? 55 : 24;
    this.impactLightAge = 0;
  }

  /**
   * Spawns a burst of bright directional sparks at an impact point.
   */
  public spawnSparks(center: THREE.Vector3, count: number, speed: number, colorHex: number): void {
    const col = new THREE.Color(colorHex);
    if (this.theme === 'dark') col.multiplyScalar(2.8);

    for (let i = 0; i < count; i++) {
      const slot = this.sparkCursor;
      this.sparkCursor = (this.sparkCursor + 1) % MAX_SPARKS;

      this.sparkAge[slot] = 0;
      this.sparkMaxAge[slot] = 0.25 + Math.random() * 0.45;
      this.sparkPx[slot] = center.x + (Math.random() - 0.5) * 0.3;
      this.sparkPy[slot] = center.y + (Math.random() - 0.5) * 0.3;
      this.sparkPz[slot] = center.z + (Math.random() - 0.5) * 0.3;

      // Random spherical direction biased slightly upward
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const spd = speed * (0.4 + Math.random() * 0.9);
      this.sparkVx[slot] = Math.sin(phi) * Math.cos(theta) * spd;
      this.sparkVy[slot] = Math.abs(Math.cos(phi)) * spd * 0.9 + 2.0;
      this.sparkVz[slot] = Math.sin(phi) * Math.sin(theta) * spd;

      this.sparkMesh.setColorAt(slot, col);
    }
    if (this.sparkMesh.instanceColor) this.sparkMesh.instanceColor.needsUpdate = true;
  }

  /**
   * Updates beams, rockets (with voxel hit detection), shockwaves, lights, and sparks.
   */
  public update(
    dt: number,
    world: VoxelWorld,
    onRocketDetonate: (pos: THREE.Vector3, customCb?: (pos: THREE.Vector3) => void) => void
  ): void {
    // 1. Update railgun beams
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      b.age += dt;
      if (b.age >= b.maxAge) {
        this.group.remove(b.mesh);
        b.mat.dispose();
        this.beams.splice(i, 1);
      } else {
        const t = 1 - b.age / b.maxAge;
        b.mat.opacity = t * t * 0.95;
        b.mesh.scale.x = 0.25 + t * 1.1;
        b.mesh.scale.z = 0.25 + t * 1.1;
      }
    }

    // 2. Update shockwaves
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const s = this.shockwaves[i];
      s.age += dt;
      if (s.age >= s.maxAge) {
        this.group.remove(s.mesh);
        this.group.remove(s.ringMesh);
        s.mat.dispose();
        s.ringMat.dispose();
        this.shockwaves.splice(i, 1);
      } else {
        const p = s.age / s.maxAge;
        const eased = 1 - Math.pow(1 - p, 3);
        const rad = 0.35 + eased * s.maxRadius;
        s.mesh.scale.setScalar(rad);
        s.mat.opacity = (1 - p) * (1 - p) * 0.42;

        s.ringMesh.scale.setScalar(rad * 1.15);
        s.ringMat.opacity = (1 - p) * 0.65;
      }
    }

    // 3. Update concussion rockets
    const pal = this.theme === 'dark' ? DARK_THEME : LIGHT_THEME;
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      r.age += dt;
      const stepDist = r.speed * dt;

      const hit = world.raycast(r.pos, r.dir, stepDist + 0.35);
      if (hit || r.age >= r.maxAge) {
        const detPos = hit ? hit.point : r.pos.clone();
        this.group.remove(r.mesh);
        this.rockets.splice(i, 1);
        onRocketDetonate(detPos, r.onImpact);
        continue;
      }

      r.pos.addScaledVector(r.dir, stepDist);
      r.mesh.position.copy(r.pos);
      r.mesh.rotation.x += dt * 9;
      r.mesh.rotation.y += dt * 12;

      // Trailing spark
      if (Math.random() < 0.75) {
        this.spawnSparks(r.pos, 1, 3.2, pal.rocketColor);
      }
    }

    // 4. Update impact light fade
    if (this.impactLight.intensity > 0.01) {
      this.impactLightAge += dt;
      const fade = Math.max(0, 1 - this.impactLightAge / 0.24);
      this.impactLight.intensity *= Math.pow(fade, 0.35);
      if (this.impactLightAge >= 0.24) this.impactLight.intensity = 0;
    }

    // 5. Update sparks
    let sparkDirty = false;
    for (let i = 0; i < MAX_SPARKS; i++) {
      const maxA = this.sparkMaxAge[i];
      if (maxA <= 0) continue;

      sparkDirty = true;
      this.sparkAge[i] += dt;
      if (this.sparkAge[i] >= maxA) {
        this.sparkMaxAge[i] = 0;
        this.sparkMesh.setMatrixAt(i, ZERO_MATRIX);
        continue;
      }

      this.sparkVy[i] -= 19.5 * dt;
      this.sparkPx[i] += this.sparkVx[i] * dt;
      this.sparkPy[i] += this.sparkVy[i] * dt;
      this.sparkPz[i] += this.sparkVz[i] * dt;

      if (this.sparkPy[i] < 0.05) {
        this.sparkPy[i] = 0.05;
        this.sparkVy[i] = Math.abs(this.sparkVy[i]) * 0.45;
      }

      const life = 1 - this.sparkAge[i] / maxA;
      this.tmpPos.set(this.sparkPx[i], this.sparkPy[i], this.sparkPz[i]);
      this.tmpScale.set(life, life, life * 1.6);
      this.tmpQuat.setFromAxisAngle(this.upVec, this.sparkAge[i] * 10);
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.sparkMesh.setMatrixAt(i, this.tmpMat);
    }

    if (sparkDirty) {
      this.sparkMesh.instanceMatrix.needsUpdate = true;
    }
  }
}

import * as THREE from 'three';
import { DARK_THEME, LIGHT_THEME, ThemeMode } from './theme';

/**
 * Sleek procedural architectural first-person Rail-Carbine viewmodel.
 * Mounted directly to the FPS camera with dynamic recoil kick, walk bob,
 * mouse sway, and muzzle flash.
 */
export class WeaponViewModel {
  public readonly root = new THREE.Group();
  private readonly gunPivot = new THREE.Group();
  private readonly muzzlePoint = new THREE.Object3D();

  private bodyMat: THREE.MeshStandardMaterial;
  private darkMat: THREE.MeshStandardMaterial;
  private railGlowMat: THREE.MeshBasicMaterial;
  private flashMesh: THREE.Mesh;
  private flashMat: THREE.MeshBasicMaterial;
  private muzzleLight: THREE.PointLight;

  private recoilZ = 0;
  private recoilPitch = 0;
  private flashTimer = 0;
  private bobPhase = 0;
  private swayX = 0;
  private swayY = 0;
  private theme: ThemeMode = 'light';

  // Base resting offset in camera local space
  private readonly baseX = 0.3;
  private readonly baseY = -0.27;
  private readonly baseZ = -0.56;

  constructor() {
    this.bodyMat = new THREE.MeshStandardMaterial({
      color: 0xf4f6fa,
      roughness: 0.34,
      metalness: 0.16,
    });
    this.darkMat = new THREE.MeshStandardMaterial({
      color: 0x222834,
      roughness: 0.45,
      metalness: 0.35,
    });
    this.railGlowMat = new THREE.MeshBasicMaterial({
      color: LIGHT_THEME.railBeamColor,
      toneMapped: false,
    });

    // Main receiver chassis
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.125, 0.54), this.bodyMat);
    chassis.position.set(0, 0, -0.06);
    this.gunPivot.add(chassis);

    // Upper matte charcoal shroud
    const shroud = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.055, 0.58), this.darkMat);
    shroud.position.set(0, 0.068, -0.1);
    this.gunPivot.add(shroud);

    // Twin magnetic rail prongs extending forward
    const railGeo = new THREE.BoxGeometry(0.022, 0.04, 0.42);
    const leftProng = new THREE.Mesh(railGeo, this.bodyMat);
    leftProng.position.set(-0.044, 0.018, -0.44);
    const rightProng = new THREE.Mesh(railGeo, this.bodyMat);
    rightProng.position.set(0.044, 0.018, -0.44);
    this.gunPivot.add(leftProng, rightProng);

    // Glowing plasma rails tucked between prongs
    const glowStripGeo = new THREE.BoxGeometry(0.012, 0.018, 0.46);
    const leftGlow = new THREE.Mesh(glowStripGeo, this.railGlowMat);
    leftGlow.position.set(-0.028, 0.02, -0.4);
    const rightGlow = new THREE.Mesh(glowStripGeo, this.railGlowMat);
    rightGlow.position.set(0.028, 0.02, -0.4);
    const coreCell = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.026, 0.16), this.railGlowMat);
    coreCell.position.set(0, 0.042, -0.18);
    this.gunPivot.add(leftGlow, rightGlow, coreCell);

    // Angled under-barrel concussion launcher tube
    const launcher = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 0.34, 10), this.darkMat);
    launcher.rotation.x = Math.PI / 2;
    launcher.position.set(0, -0.058, -0.3);
    this.gunPivot.add(launcher);

    // Muzzle anchor
    this.muzzlePoint.position.set(0, 0.02, -0.68);
    this.gunPivot.add(this.muzzlePoint);

    // Muzzle flash mesh
    this.flashMat = new THREE.MeshBasicMaterial({
      color: 0xff8a3d,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.flashMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), this.flashMat);
    this.flashMesh.position.copy(this.muzzlePoint.position);
    this.flashMesh.scale.set(1.2, 1.2, 2.4);
    this.gunPivot.add(this.flashMesh);

    this.muzzleLight = new THREE.PointLight(0xff7733, 0, 8, 2);
    this.muzzleLight.position.set(0, 0.04, -0.75);
    this.gunPivot.add(this.muzzleLight);

    this.gunPivot.position.set(this.baseX, this.baseY, this.baseZ);
    this.root.add(this.gunPivot);
  }

  public setTheme(mode: ThemeMode): void {
    this.theme = mode;
    const pal = mode === 'dark' ? DARK_THEME : LIGHT_THEME;
    this.bodyMat.color.setHex(mode === 'dark' ? 0x526486 : 0xf4f6fa);
    this.bodyMat.emissive.setHex(mode === 'dark' ? 0x0c1a30 : 0x000000);
    this.bodyMat.emissiveIntensity = mode === 'dark' ? 0.55 : 0;
    this.darkMat.color.setHex(mode === 'dark' ? 0x1c273d : 0x222834);

    const railCol = new THREE.Color(pal.railBeamColor);
    if (mode === 'dark') railCol.multiplyScalar(1.9);
    this.railGlowMat.color.copy(railCol);
  }

  public setVisible(visible: boolean): void {
    this.root.visible = visible;
  }

  public getMuzzleWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    this.root.updateMatrixWorld(true);
    return this.muzzlePoint.getWorldPosition(out);
  }

  public triggerRecoil(heavy: boolean): void {
    const pal = this.theme === 'dark' ? DARK_THEME : LIGHT_THEME;
    this.recoilZ = Math.min(0.24, this.recoilZ + (heavy ? 0.18 : 0.11));
    this.recoilPitch = Math.min(0.32, this.recoilPitch + (heavy ? 0.22 : 0.12));
    this.flashTimer = heavy ? 0.085 : 0.055;

    const hex = heavy ? pal.rocketColor : pal.railBeamColor;
    const col = new THREE.Color(hex);
    if (this.theme === 'dark') col.multiplyScalar(3.0);
    this.flashMat.color.copy(col);
    this.flashMat.opacity = 0.95;
    this.flashMesh.rotation.z = Math.random() * Math.PI;
    this.muzzleLight.color.setHex(hex);
    this.muzzleLight.intensity = heavy ? 14 : 8;
  }

  public addLookSway(dx: number, dy: number): void {
    this.swayX = THREE.MathUtils.clamp(this.swayX - dx * 0.00018, -0.045, 0.045);
    this.swayY = THREE.MathUtils.clamp(this.swayY + dy * 0.00018, -0.035, 0.035);
  }

  public update(dt: number, moveSpeed: number, grounded: boolean): void {
    // Spring return recoil
    const recoilDecay = Math.exp(-18 * dt);
    this.recoilZ *= recoilDecay;
    this.recoilPitch *= recoilDecay;

    const swayDecay = Math.exp(-12 * dt);
    this.swayX *= swayDecay;
    this.swayY *= swayDecay;

    // Walk bob
    const bobAmount = grounded ? Math.min(1, moveSpeed / 10) : 0.12;
    this.bobPhase += dt * (2.5 + bobAmount * 9.5);
    const bobX = Math.cos(this.bobPhase) * 0.011 * bobAmount;
    const bobY = Math.abs(Math.sin(this.bobPhase)) * 0.013 * bobAmount;

    this.gunPivot.position.set(
      this.baseX + this.swayX + bobX,
      this.baseY + this.swayY - bobY,
      this.baseZ + this.recoilZ
    );
    this.gunPivot.rotation.set(this.recoilPitch, this.swayX * 1.4, -this.swayX * 0.9);

    // Muzzle flash decay
    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      if (this.flashTimer <= 0) {
        this.flashMat.opacity = 0;
        this.muzzleLight.intensity = 0;
      } else {
        this.flashMat.opacity = Math.min(1, this.flashTimer * 18);
        this.muzzleLight.intensity *= 0.82;
      }
    }
  }
}

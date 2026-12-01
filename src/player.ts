import * as THREE from 'three';
import { VoxelWorld } from './voxelWorld';

export const EYE_HEIGHT = 1.75;
export const PLAYER_RADIUS = 0.48;
export const BASE_FOV = 78;

export interface PlayerInputState {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  jump: boolean;
}

/**
 * Boomer-shooter FPS controller with crisp movement, jumping,
 * directional dash + subtle FOV kick, recoil pitch kick, and screen shake.
 */
export class PlayerController {
  public readonly pos = new THREE.Vector3(0, EYE_HEIGHT, 21.5);
  public readonly vel = new THREE.Vector3();
  public yaw = 0; // looking toward -Z (0 radians)
  public pitch = 0;
  public grounded = true;

  public readonly input: PlayerInputState = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    jump: false,
  };

  private dashCooldown = 0;
  private dashTimer = 0;
  private fovOffset = 0;
  private targetFovOffset = 0;

  // Camera juice
  private recoilPitch = 0;
  private shakeIntensity = 0;
  private shakeTime = 0;

  private readonly tmpForward = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpWish = new THREE.Vector3();
  private readonly tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');

  public resetSpawn(): void {
    this.pos.set(0, EYE_HEIGHT, 21.5);
    this.vel.set(0, 0, 0);
    this.yaw = 0;
    this.pitch = -0.02;
    this.grounded = true;
    this.dashCooldown = 0;
    this.dashTimer = 0;
    this.fovOffset = 0;
    this.targetFovOffset = 0;
    this.recoilPitch = 0;
    this.shakeIntensity = 0;
  }

  public addLookDelta(dx: number, dy: number): void {
    const sensitivity = 0.0021;
    this.yaw -= dx * sensitivity;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy * sensitivity, -1.46, 1.46);
  }

  public addRecoil(pitchKick: number): void {
    this.recoilPitch = Math.min(0.14, this.recoilPitch + pitchKick);
  }

  public addScreenShake(amount: number): void {
    this.shakeIntensity = Math.min(0.32, Math.max(this.shakeIntensity, amount));
  }

  public triggerFovKick(degrees: number): void {
    this.targetFovOffset = Math.max(this.targetFovOffset, degrees);
  }

  /**
   * Triggers a snappy directional dash with subtle FOV kick.
   * Returns true if dash fired.
   */
  public triggerDash(): boolean {
    if (this.dashCooldown > 0) return false;

    this.tmpForward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this.tmpRight.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    this.tmpWish.set(0, 0, 0);

    if (this.input.forward) this.tmpWish.add(this.tmpForward);
    if (this.input.backward) this.tmpWish.sub(this.tmpForward);
    if (this.input.right) this.tmpWish.add(this.tmpRight);
    if (this.input.left) this.tmpWish.sub(this.tmpRight);

    if (this.tmpWish.lengthSq() < 0.01) {
      this.tmpWish.copy(this.tmpForward);
    } else {
      this.tmpWish.normalize();
    }

    const dashSpeed = 24.5;
    this.vel.x = this.tmpWish.x * dashSpeed;
    this.vel.z = this.tmpWish.z * dashSpeed;
    if (this.grounded) {
      this.vel.y = Math.max(this.vel.y, 2.2);
    }

    this.dashTimer = 0.17;
    this.dashCooldown = 0.62;
    this.targetFovOffset = 11.5;
    return true;
  }

  public getHorizontalSpeed(): number {
    return Math.hypot(this.vel.x, this.vel.z);
  }

  /**
   * Updates player movement and applies transform + FOV kick to camera.
   * Player locomotion stays responsive even in Slow-Mo (blended realDt & simDt).
   */
  public update(realDt: number, world: VoxelWorld, camera: THREE.PerspectiveCamera): void {
    const dt = Math.min(realDt, 0.05);

    this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    this.dashTimer = Math.max(0, this.dashTimer - dt);

    // Compute wish direction
    this.tmpForward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this.tmpRight.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    this.tmpWish.set(0, 0, 0);

    if (this.input.forward) this.tmpWish.add(this.tmpForward);
    if (this.input.backward) this.tmpWish.sub(this.tmpForward);
    if (this.input.right) this.tmpWish.add(this.tmpRight);
    if (this.input.left) this.tmpWish.sub(this.tmpRight);
    if (this.tmpWish.lengthSq() > 0.001) this.tmpWish.normalize();

    const maxSpeed = 11.8;
    const accel = this.grounded ? 72 : 28;
    const friction = this.grounded ? 11.5 : 1.6;

    if (this.dashTimer <= 0) {
      if (this.tmpWish.lengthSq() > 0.001) {
        this.vel.x += this.tmpWish.x * accel * dt;
        this.vel.z += this.tmpWish.z * accel * dt;
        const speed = Math.hypot(this.vel.x, this.vel.z);
        if (speed > maxSpeed) {
          const damp = Math.exp(-8 * dt);
          const targetSpd = THREE.MathUtils.lerp(maxSpeed, speed, damp);
          const ratio = targetSpd / speed;
          this.vel.x *= ratio;
          this.vel.z *= ratio;
        }
      } else {
        const drop = Math.exp(-friction * dt);
        this.vel.x *= drop;
        this.vel.z *= drop;
      }
    }

    // Jump
    if (this.input.jump && this.grounded) {
      this.vel.y = 10.6;
      this.grounded = false;
    }

    // Gravity
    this.vel.y -= 25.5 * dt;

    // Integrate position
    this.pos.x += this.vel.x * dt;
    this.pos.y += this.vel.y * dt;
    this.pos.z += this.vel.z * dt;

    // Collide against arena & intact voxels
    this.grounded = world.resolvePlayerCollision(this.pos, this.vel, PLAYER_RADIUS, EYE_HEIGHT);

    // Apply camera orientation, recoil, shake, and FOV kick
    this.applyCameraJuice(dt, camera, this.pos, this.yaw, this.pitch);
  }

  /**
   * Shared camera juice updater (also usable during Demo autopilot for recoil/shake/FOV kick).
   */
  public applyCameraJuice(
    dt: number,
    camera: THREE.PerspectiveCamera,
    camPos: THREE.Vector3,
    yaw: number,
    pitch: number,
    overrideLookAt?: THREE.Vector3
  ): void {
    // Decay recoil & shake
    this.recoilPitch *= Math.exp(-15 * dt);
    this.shakeIntensity *= Math.exp(-10 * dt);
    if (this.shakeIntensity < 0.002) this.shakeIntensity = 0;
    this.shakeTime += dt * 48;

    const shakeX = Math.sin(this.shakeTime * 1.13) * this.shakeIntensity;
    const shakeY = Math.cos(this.shakeTime * 1.47) * this.shakeIntensity;

    camera.position.set(camPos.x + shakeX * 0.35, camPos.y + shakeY * 0.35, camPos.z);

    if (overrideLookAt) {
      camera.lookAt(overrideLookAt);
      camera.rotateX(this.recoilPitch + shakeY * 0.14);
      camera.rotateZ(shakeX * 0.12);
    } else {
      this.tmpEuler.set(
        THREE.MathUtils.clamp(pitch + this.recoilPitch + shakeY * 0.14, -1.5, 1.5),
        yaw + shakeX * 0.14,
        shakeX * 0.08,
        'YXZ'
      );
      camera.quaternion.setFromEuler(this.tmpEuler);
    }

    // Smooth FOV spring kick
    this.targetFovOffset *= Math.exp(-7.5 * dt);
    this.fovOffset = THREE.MathUtils.lerp(this.fovOffset, this.targetFovOffset, 1 - Math.exp(-16 * dt));
    const desiredFov = BASE_FOV + this.fovOffset;
    if (Math.abs(camera.fov - desiredFov) > 0.02) {
      camera.fov = desiredFov;
      camera.updateProjectionMatrix();
    }
  }
}

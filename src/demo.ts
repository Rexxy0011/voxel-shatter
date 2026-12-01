import * as THREE from 'three';
import { ThemeMode } from './theme';

export interface DemoCallbacks {
  resetArena: () => void;
  setTheme: (mode: ThemeMode) => void;
  setSlowMo: (enabled: boolean) => void;
  fireRailgunAt: (targetWorld: THREE.Vector3) => void;
  fireRocketAt: (targetWorld: THREE.Vector3, onImpact?: () => void) => void;
  triggerDashFx: () => void;
  setDroneView: (isDrone: boolean) => void;
  onPhaseChange: (phaseLabel: string, elapsed: number, duration: number) => void;
  onFinish: (finalPos: THREE.Vector3, finalLookAt: THREE.Vector3) => void;
}

interface ScheduledEvent {
  time: number;
  fired: boolean;
  action: () => void;
}

export const DEMO_DURATION = 20.0;

/**
 * Choreographed 20-second hands-free autopilot showcase ("20s DEMO" / key P).
 * Designed for smooth 16:9 video capture with zero pointer lock required.
 */
export class DemoDirector {
  public active = false;
  public elapsed = 0;

  private events: ScheduledEvent[] = [];
  private cb: DemoCallbacks;

  private readonly posCurveLight: THREE.CatmullRomCurve3;
  private readonly posCurveSlowOrbit: THREE.CatmullRomCurve3;
  private readonly posCurveDarkCombo: THREE.CatmullRomCurve3;
  private readonly posCurveDrone: THREE.CatmullRomCurve3;

  private readonly currentPos = new THREE.Vector3();
  private readonly currentLook = new THREE.Vector3();
  private readonly targetLook = new THREE.Vector3();
  private readonly smoothLook = new THREE.Vector3(0, 2.2, 10.5);

  constructor(cb: DemoCallbacks) {
    this.cb = cb;

    // 0s - 7s: Dash into arena -> breach cover wall -> strafe-jump around central monolith
    this.posCurveLight = new THREE.CatmullRomCurve3(
      [
        new THREE.Vector3(0.0, 1.85, 22.8), // 0.0s spawn
        new THREE.Vector3(0.1, 1.9, 18.2), // 1.0s dash approach to cover wall
        new THREE.Vector3(0.8, 1.95, 14.8), // 2.2s breach wall shots
        new THREE.Vector3(4.6, 2.15, 12.2), // 3.0s swing right past breached wall
        new THREE.Vector3(9.4, 4.15, 6.8), // 4.2s strafe-jump arc #1 peak
        new THREE.Vector3(10.6, 2.05, 0.4), // 5.2s touch down east flank
        new THREE.Vector3(9.0, 4.1, -5.6), // 6.2s strafe-jump arc #2 peak
        new THREE.Vector3(6.8, 2.85, -8.8), // 7.0s rocket firing vantage
      ],
      false,
      'centripetal'
    );

    // 7s - 12s: Smooth cinematic orbit curving directly through the suspended slow-mo voxel cloud
    this.posCurveSlowOrbit = new THREE.CatmullRomCurve3(
      [
        new THREE.Vector3(6.8, 2.85, -8.8),
        new THREE.Vector3(5.2, 3.85, -5.8),
        new THREE.Vector3(1.6, 4.55, -3.6),
        new THREE.Vector3(-3.0, 4.35, -2.0),
        new THREE.Vector3(-6.4, 3.7, 2.2),
        new THREE.Vector3(-8.2, 3.1, 7.0),
      ],
      false,
      'centripetal'
    );

    // 12s - 16s: Dark mode 1.0x snap-back + aggressive rapid-fire railgun & shockwave combo
    this.posCurveDarkCombo = new THREE.CatmullRomCurve3(
      [
        new THREE.Vector3(-8.2, 3.1, 7.0),
        new THREE.Vector3(-9.6, 2.45, 2.4),
        new THREE.Vector3(-8.8, 3.65, -3.2),
        new THREE.Vector3(-5.2, 2.85, -6.2),
        new THREE.Vector3(-2.6, 3.4, -7.2),
      ],
      false,
      'centripetal'
    );

    // 16s - 20s: High-altitude cinematic drone pullback over the glowing shattered rubble field
    this.posCurveDrone = new THREE.CatmullRomCurve3(
      [
        new THREE.Vector3(-2.6, 3.4, -7.2),
        new THREE.Vector3(-5.2, 6.8, -1.5),
        new THREE.Vector3(-9.8, 11.2, 8.2),
        new THREE.Vector3(-14.2, 14.8, 17.8),
      ],
      false,
      'centripetal'
    );
  }

  public start(): void {
    this.active = true;
    this.elapsed = 0;

    // Clean deterministic reset for crisp 16:9 capture
    this.cb.resetArena();
    this.cb.setTheme('light');
    this.cb.setSlowMo(false);
    this.cb.setDroneView(false);

    this.currentPos.set(0, 1.85, 22.8);
    this.smoothLook.set(0, 2.2, 10.8);

    this.events = [
      // 0s - 3s: Light mode rapid dash + 2 clean railgun breach shots through front cover wall
      {
        time: 0.25,
        fired: false,
        action: () => this.cb.triggerDashFx(),
      },
      {
        time: 1.05,
        fired: false,
        action: () => this.cb.fireRailgunAt(new THREE.Vector3(-1.3, 2.15, 10.8)),
      },
      {
        time: 2.05,
        fired: false,
        action: () => this.cb.fireRailgunAt(new THREE.Vector3(1.4, 2.2, 10.8)),
      },

      // 3s - 7s: Strafe-jump around monolith + rapid shots with hit-markers & flying debris
      {
        time: 3.15,
        fired: false,
        action: () => this.cb.triggerDashFx(),
      },
      {
        time: 3.5,
        fired: false,
        action: () => this.cb.fireRailgunAt(new THREE.Vector3(5.85, 2.55, 5.2)), // East target core
      },
      {
        time: 4.15,
        fired: false,
        action: () => this.cb.fireRailgunAt(new THREE.Vector3(1.9, 3.2, 0.9)), // Monolith east armor
      },
      {
        time: 4.8,
        fired: false,
        action: () => this.cb.fireRailgunAt(new THREE.Vector3(1.9, 5.3, -0.5)), // Monolith mid-upper
      },
      {
        time: 5.45,
        fired: false,
        action: () => this.cb.fireRailgunAt(new THREE.Vector3(11.6, 3.8, -8.5)), // NE Resonance Pylon
      },
      {
        time: 6.15,
        fired: false,
        action: () => this.cb.fireRailgunAt(new THREE.Vector3(1.5, 4.3, -1.6)), // Monolith NE corner
      },

      // 7s - 12s: Shockwave rocket into Central Monolith -> INSTANT SLOW-MO (0.2x) right on impact!
      {
        time: 7.08,
        fired: false,
        action: () =>
          this.cb.fireRocketAt(new THREE.Vector3(0.0, 3.85, 0.0), () => {
            if (this.active && this.elapsed < 11.8) {
              this.cb.setSlowMo(true);
            }
          }),
      },
      // Fallback guarantee in case rocket impacts slightly later
      {
        time: 7.55,
        fired: false,
        action: () => {
          if (this.active && this.elapsed < 11.8) {
            this.cb.setSlowMo(true);
          }
        },
      },

      // 12s - 16s: Switch to DARK MODE + snap back to 1.0x + rapid-fire railgun & shockwave combo
      {
        time: 12.0,
        fired: false,
        action: () => {
          this.cb.setTheme('dark');
          this.cb.setSlowMo(false);
          this.cb.triggerDashFx();
        },
      },
      {
        time: 12.32,
        fired: false,
        action: () => this.cb.fireRailgunAt(new THREE.Vector3(-5.85, 2.55, 5.2)), // West core neon burst
      },
      {
        time: 12.82,
        fired: false,
        action: () => this.cb.fireRocketAt(new THREE.Vector3(-11.0, 2.6, 2.2)), // West bastion shockwave
      },
      {
        time: 13.42,
        fired: false,
        action: () => this.cb.fireRailgunAt(new THREE.Vector3(0.0, 7.6, 0.0)), // Monolith crown shatter
      },
      {
        time: 13.95,
        fired: false,
        action: () => this.cb.fireRailgunAt(new THREE.Vector3(-11.8, 4.2, -8.8)), // NW Cantilever
      },
      {
        time: 14.48,
        fired: false,
        action: () => this.cb.fireRocketAt(new THREE.Vector3(0.0, 5.3, -11.7)), // North Bridge Arch blast!
      },
      {
        time: 15.28,
        fired: false,
        action: () => this.cb.fireRailgunAt(new THREE.Vector3(11.6, 4.6, -8.5)), // NE Pylon neon bloom
      },

      // 16s - 20s: Smooth cinematic drone pullback
      {
        time: 16.0,
        fired: false,
        action: () => this.cb.setDroneView(true),
      },
    ];
  }

  public stop(): void {
    if (!this.active) return;
    this.active = false;
    this.cb.setDroneView(false);
  }

  private getTargetLookAt(t: number, out: THREE.Vector3): THREE.Vector3 {
    if (t < 1.55) {
      return out.set(-1.1, 2.15, 10.8);
    } else if (t < 2.65) {
      return out.set(1.35, 2.2, 10.8);
    } else if (t < 3.85) {
      return out.set(5.4, 2.6, 5.0);
    } else if (t < 5.15) {
      return out.set(1.4, 4.2, 0.1);
    } else if (t < 5.85) {
      return out.set(8.2, 3.8, -5.5);
    } else if (t < 7.2) {
      return out.set(0.0, 3.9, 0.0);
    } else if (t < 12.0) {
      // Orbit smoothly framing the suspended central monolith explosion
      const p = (t - 7.2) / 4.8;
      return out.set(Math.sin(p * Math.PI) * 0.6, 3.9 - p * 0.35, 0.0);
    } else if (t < 12.6) {
      return out.set(-5.85, 2.55, 5.2);
    } else if (t < 13.2) {
      return out.set(-10.8, 2.7, 2.2);
    } else if (t < 13.75) {
      return out.set(0.0, 7.2, 0.0);
    } else if (t < 14.25) {
      return out.set(-10.5, 4.2, -8.8);
    } else if (t < 15.05) {
      return out.set(0.0, 5.3, -11.7);
    } else if (t < 16.0) {
      return out.set(8.0, 4.4, -7.5);
    } else {
      // Drone overview sweeping across the destroyed dark-neon rubble field
      const p = Math.min(1, (t - 16.0) / 4.0);
      return out.set(0.0, THREE.MathUtils.lerp(3.2, 1.5, p), THREE.MathUtils.lerp(-4.5, -1.0, p));
    }
  }

  private getPhaseLabel(t: number): string {
    if (t < 3.0) return '01 // BREACH & DASH';
    if (t < 7.0) return '02 // MONOLITH STRAFE';
    if (t < 12.0) return '03 // 0.2x SLOW-MO BLAST';
    if (t < 16.0) return '04 // DARK NEON COMBO';
    return '05 // CINEMATIC DRONE';
  }

  /**
   * Advances the 20s showcase in real wall-clock time so slow-mo affects
   * the voxel physics while the camera glides smoothly at 60fps.
   */
  public update(realDt: number): { pos: THREE.Vector3; lookAt: THREE.Vector3; isDrone: boolean } | null {
    if (!this.active) return null;

    this.elapsed += realDt;

    // Trigger any scheduled events
    for (const ev of this.events) {
      if (!ev.fired && this.elapsed >= ev.time) {
        ev.fired = true;
        ev.action();
      }
    }

    const t = Math.min(this.elapsed, DEMO_DURATION);

    // Sample position curve for current phase
    if (t < 7.0) {
      const u = THREE.MathUtils.clamp(t / 7.0, 0, 1);
      this.posCurveLight.getPointAt(u, this.currentPos);
    } else if (t < 12.0) {
      const u = THREE.MathUtils.clamp((t - 7.0) / 5.0, 0, 1);
      // Gentle ease in-out for cinematic slow-mo float
      const smoothU = u * u * (3 - 2 * u);
      this.posCurveSlowOrbit.getPointAt(smoothU, this.currentPos);
    } else if (t < 16.0) {
      const u = THREE.MathUtils.clamp((t - 12.0) / 4.0, 0, 1);
      this.posCurveDarkCombo.getPointAt(u, this.currentPos);
    } else {
      const u = THREE.MathUtils.clamp((t - 16.0) / 4.0, 0, 1);
      // Smooth ease-out drone deceleration
      const eased = 1 - Math.pow(1 - u, 2.2);
      this.posCurveDrone.getPointAt(eased, this.currentPos);
    }

    // Smooth look-at tracking
    this.getTargetLookAt(t, this.targetLook);
    const lookLerp = t >= 16.0 ? 1 - Math.exp(-3.5 * realDt) : 1 - Math.exp(-8.5 * realDt);
    this.smoothLook.lerp(this.targetLook, lookLerp);
    this.currentLook.copy(this.smoothLook);

    this.cb.onPhaseChange(this.getPhaseLabel(t), t, DEMO_DURATION);

    if (this.elapsed >= DEMO_DURATION) {
      this.active = false;
      this.cb.setDroneView(false);
      this.cb.onFinish(this.currentPos.clone(), this.currentLook.clone());
      return null;
    }

    return {
      pos: this.currentPos,
      lookAt: this.currentLook,
      isDrone: t >= 16.0,
    };
  }
}

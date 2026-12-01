import './style.css';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

import { SoundEngine } from './audio';
import { DARK_THEME, LIGHT_THEME, ThemeMode } from './theme';
import { VoxelWorld } from './voxelWorld';
import { VFXManager } from './vfx';
import { WeaponViewModel } from './viewmodel';
import { BASE_FOV, EYE_HEIGHT, PlayerController } from './player';
import { DEMO_DURATION, DemoDirector } from './demo';

// ---------------------------------------------------------------------------
// DOM Elements
// ---------------------------------------------------------------------------
const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const hudEl = document.getElementById('hud') as HTMLDivElement;
const crosshairEl = document.getElementById('crosshair') as HTMLDivElement;
const promptPill = document.getElementById('prompt-pill') as HTMLDivElement;
const demoBanner = document.getElementById('demo-banner') as HTMLDivElement;
const demoPhaseEl = document.getElementById('demo-phase') as HTMLSpanElement;
const demoTimerEl = document.getElementById('demo-timer') as HTMLSpanElement;
const demoFillEl = document.getElementById('demo-fill') as HTMLDivElement;

const btnPlay = document.getElementById('btn-play') as HTMLButtonElement;
const btnDemo = document.getElementById('btn-demo') as HTMLButtonElement;
const btnSlowMo = document.getElementById('btn-slowmo') as HTMLButtonElement;
const btnRebuild = document.getElementById('btn-rebuild') as HTMLButtonElement;
const btnTheme = document.getElementById('btn-theme') as HTMLButtonElement;
const btnSound = document.getElementById('btn-sound') as HTMLButtonElement;
const btnHide = document.getElementById('btn-hide') as HTMLButtonElement;
const btnUnhidePill = document.getElementById('btn-unhide-pill') as HTMLButtonElement;

const statFps = document.getElementById('stat-fps') as HTMLSpanElement;
const statDebris = document.getElementById('stat-debris') as HTMLSpanElement;
const statShattered = document.getElementById('stat-shattered') as HTMLSpanElement;
const statTimeScale = document.getElementById('stat-timescale') as HTMLSpanElement;

// ---------------------------------------------------------------------------
// Renderer, Scene, Camera, Lighting, Post-Processing (UnrealBloomPass)
// ---------------------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.06;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(BASE_FOV, window.innerWidth / window.innerHeight, 0.1, 160);
scene.add(camera);

// Lighting Rig
const ambientLight = new THREE.AmbientLight(LIGHT_THEME.ambientColor, LIGHT_THEME.ambientIntensity);
const hemiLight = new THREE.HemisphereLight(
  LIGHT_THEME.hemiSky,
  LIGHT_THEME.hemiGround,
  LIGHT_THEME.hemiIntensity
);
const dirLight = new THREE.DirectionalLight(LIGHT_THEME.dirColor, LIGHT_THEME.dirIntensity);
dirLight.position.set(18, 34, 22);
dirLight.castShadow = true;
dirLight.shadow.mapSize.set(2048, 2048);
dirLight.shadow.camera.near = 2;
dirLight.shadow.camera.far = 95;
const shadowBound = 32;
dirLight.shadow.camera.left = -shadowBound;
dirLight.shadow.camera.right = shadowBound;
dirLight.shadow.camera.top = shadowBound;
dirLight.shadow.camera.bottom = -shadowBound;
dirLight.shadow.bias = -0.0005;

const fillLight = new THREE.DirectionalLight(LIGHT_THEME.fillColor, LIGHT_THEME.fillIntensity);
fillLight.position.set(-22, 18, -18);

scene.add(ambientLight, hemiLight, dirLight, fillLight);

// Post-processing composer for Dark Mode UnrealBloomPass (half-res bloom for locked 60fps)
const composer = new EffectComposer(renderer);
composer.setPixelRatio(1);
const renderPass = new RenderPass(scene, camera);
const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(Math.floor(window.innerWidth / 2), Math.floor(window.innerHeight / 2)),
  DARK_THEME.bloomStrength,
  DARK_THEME.bloomRadius,
  DARK_THEME.bloomThreshold
);
const outputPass = new OutputPass();
composer.addPass(renderPass);
composer.addPass(bloomPass);
composer.addPass(outputPass);

// ---------------------------------------------------------------------------
// Core Game Subsystems
// ---------------------------------------------------------------------------
const sound = new SoundEngine();
const world = new VoxelWorld();
const vfx = new VFXManager();
const viewModel = new WeaponViewModel();
const player = new PlayerController();

scene.add(world.group);
scene.add(vfx.group);
camera.add(viewModel.root);

// Game State
let theme: ThemeMode = 'light';
let slowMoEnabled = false;
let currentTimeScale = 1.0;
let hudHidden = false;
let isPointerLocked = false;
let railCooldown = 0;
let rocketCooldown = 0;
let hitMarkerTimer = 0;
let crosshairSpread = 5;

const tmpMuzzle = new THREE.Vector3();
const tmpDir = new THREE.Vector3();

// ---------------------------------------------------------------------------
// Theme, Slow-Mo, HUD & Arena Actions
// ---------------------------------------------------------------------------
function applyTheme(mode: ThemeMode): void {
  theme = mode;
  const pal = mode === 'dark' ? DARK_THEME : LIGHT_THEME;
  document.documentElement.setAttribute('data-theme', mode);

  scene.background = new THREE.Color(pal.sky);
  scene.fog = new THREE.FogExp2(pal.fog, pal.fogDensity);

  ambientLight.color.setHex(pal.ambientColor);
  ambientLight.intensity = pal.ambientIntensity;
  hemiLight.color.setHex(pal.hemiSky);
  hemiLight.groundColor.setHex(pal.hemiGround);
  hemiLight.intensity = pal.hemiIntensity;
  dirLight.color.setHex(pal.dirColor);
  dirLight.intensity = pal.dirIntensity;
  fillLight.color.setHex(pal.fillColor);
  fillLight.intensity = pal.fillIntensity;

  renderer.toneMappingExposure = mode === 'dark' ? 1.12 : 1.06;
  bloomPass.strength = pal.bloomStrength;
  bloomPass.radius = pal.bloomRadius;
  bloomPass.threshold = pal.bloomThreshold;

  world.setTheme(mode);
  vfx.setTheme(mode);
  viewModel.setTheme(mode);

  btnTheme.textContent = mode === 'dark' ? 'LIGHT MODE (D)' : 'DARK MODE (D)';
  btnTheme.classList.toggle('active', mode === 'dark');
}

function setSlowMo(enabled: boolean): void {
  slowMoEnabled = enabled;
  document.body.classList.toggle('slowmo-active', enabled);
  btnSlowMo.classList.toggle('active', enabled);
  sound.setTimeScale(enabled ? 0.2 : 1.0);
  statTimeScale.textContent = enabled ? '0.2x' : '1.0x';
  statTimeScale.classList.toggle('slowmo-highlight', enabled);
}

function setHudHidden(hidden: boolean): void {
  hudHidden = hidden;
  hudEl.classList.toggle('hud-hidden', hidden);
  btnUnhidePill.classList.toggle('hidden', !hidden);
}

function triggerHitMarker(): void {
  hitMarkerTimer = 0.14;
  crosshairEl.classList.add('hit-active');
  sound.playHitMarker();
}

function rebuildArena(resetPlayer = false): void {
  world.rebuild();
  vfx.clear();
  if (resetPlayer) {
    player.resetSpawn();
  }
  statShattered.textContent = '0';
  statDebris.textContent = '0';
}

// ---------------------------------------------------------------------------
// Weapons: Railgun (LMB) & Concussion Rocket (RMB / E)
// ---------------------------------------------------------------------------
function fireRailgun(overrideDir?: THREE.Vector3): void {
  const origin = camera.position.clone();
  const dir = overrideDir
    ? overrideDir.clone().normalize()
    : tmpDir.set(0, 0, -1).applyQuaternion(camera.quaternion).normalize().clone();

  viewModel.getMuzzleWorldPosition(tmpMuzzle);
  const hit = world.raycast(origin, dir, 95);
  const endPoint = hit ? hit.point : origin.clone().addScaledVector(dir, 90);

  vfx.spawnRailgunBeam(tmpMuzzle, endPoint);
  viewModel.triggerRecoil(false);
  player.addRecoil(0.032);
  player.addScreenShake(0.055);
  crosshairSpread = Math.min(18, crosshairSpread + 7.5);
  sound.playRailgun();

  if (hit) {
    const pal = theme === 'dark' ? DARK_THEME : LIGHT_THEME;
    vfx.spawnSparks(hit.point, 20, 12, pal.railBeamColor);

    if (hit.voxelIndex >= 0) {
      // Punches a clean blast hole right through voxel walls
      const res = world.shatterSphere(hit.point, 1.48, 12.5, 4.2, dir, 2.35);
      if (res.count > 0) {
        triggerHitMarker();
        sound.playVoxelShatter(Math.min(1.2, res.count / 16));
      }

      // Secondary chain burst when shattering glowing target cores!
      if (res.coreHits > 0 && res.corePositions.length > 0) {
        const coreCenter = res.corePositions[0];
        vfx.spawnShockwave(coreCenter, 3.4, pal.coreEmissiveCyan);
        vfx.spawnSparks(coreCenter, 32, 16, pal.coreEmissiveCyan);
        world.shatterSphere(coreCenter, 2.45, 14.5, 6.5);
      }
    }
  }
}

function handleRocketDetonation(detPos: THREE.Vector3, customCb?: (pos: THREE.Vector3) => void): void {
  const pal = theme === 'dark' ? DARK_THEME : LIGHT_THEME;

  // Massive radial shockwave explosion launching hundreds of voxels
  const res = world.shatterSphere(detPos, 6.1, 21.5, 11.5);
  vfx.spawnShockwave(detPos, 7.6, pal.rocketColor);
  vfx.spawnSparks(detPos, 72, 22, pal.rocketColor);
  vfx.spawnSparks(detPos, 40, 18, pal.coreEmissiveCyan);

  player.addScreenShake(0.24);
  sound.playShockwaveBoom();

  if (res.count > 0) {
    triggerHitMarker();
    sound.playVoxelShatter(1.4);
  }

  // Secondary chain detonation if glowing cores were caught in the blast
  if (res.coreHits > 0) {
    world.shatterSphere(detPos, 7.1, 23.0, 13.0);
  }

  if (customCb) {
    customCb(detPos);
  }
}

function fireConcussionRocket(overrideDir?: THREE.Vector3, onImpact?: () => void): void {
  const origin = camera.position.clone();
  const dir = overrideDir
    ? overrideDir.clone().normalize()
    : tmpDir.set(0, 0, -1).applyQuaternion(camera.quaternion).normalize().clone();

  viewModel.getMuzzleWorldPosition(tmpMuzzle);
  // Spawn slightly ahead of camera along aim line so projectile travels right down crosshair
  const spawnOrigin = origin.clone().addScaledVector(dir, 0.85);
  spawnOrigin.lerp(tmpMuzzle, 0.25);

  vfx.spawnRocket(spawnOrigin, dir, onImpact ? () => onImpact() : undefined);
  viewModel.triggerRecoil(true);
  player.addRecoil(0.068);
  player.addScreenShake(0.11);
  crosshairSpread = Math.min(22, crosshairSpread + 12);
  sound.playRocketLaunch();
}

// ---------------------------------------------------------------------------
// 20-Second Choreographed Demo Director
// ---------------------------------------------------------------------------
const demo = new DemoDirector({
  resetArena: () => rebuildArena(false),
  setTheme: (mode) => applyTheme(mode),
  setSlowMo: (on) => setSlowMo(on),
  fireRailgunAt: (target) => {
    const dir = target.clone().sub(camera.position).normalize();
    fireRailgun(dir);
  },
  fireRocketAt: (target, onImpact) => {
    const dir = target.clone().sub(camera.position).normalize();
    fireConcussionRocket(dir, onImpact);
  },
  triggerDashFx: () => {
    player.triggerFovKick(11.0);
    sound.playDash();
  },
  setDroneView: (isDrone) => {
    viewModel.setVisible(!isDrone);
    crosshairEl.classList.toggle('hidden-drone', isDrone);
  },
  onPhaseChange: (label, elapsed, duration) => {
    demoPhaseEl.textContent = label;
    demoTimerEl.textContent = `${elapsed.toFixed(1).padStart(4, '0')} / ${duration.toFixed(1)}s`;
    demoFillEl.style.width = `${Math.min(100, (elapsed / duration) * 100)}%`;
  },
  onFinish: () => {
    btnDemo.classList.remove('active');
    btnDemo.textContent = '20s DEMO';
    demoBanner.classList.add('hidden');
    promptPill.classList.remove('hidden');
    // Reset player cleanly at spawn facing the destroyed rubble arena!
    player.resetSpawn();
    player.pos.set(0, EYE_HEIGHT, 21.5);
    player.yaw = 0;
    player.pitch = -0.04;
  },
});

function toggleDemo(): void {
  if (demo.active) {
    demo.stop();
    btnDemo.classList.remove('active');
    btnDemo.textContent = '20s DEMO';
    demoBanner.classList.add('hidden');
    promptPill.classList.remove('hidden');
    return;
  }

  if (document.pointerLockElement) {
    document.exitPointerLock();
  }
  demo.start();
  btnDemo.classList.add('active');
  btnDemo.textContent = 'STOP DEMO';
  demoBanner.classList.remove('hidden');
  promptPill.classList.add('hidden');
}

function enterFpsMode(): void {
  if (demo.active) {
    toggleDemo();
  }
  if (canvas.requestPointerLock) {
    canvas.requestPointerLock();
  }
}

// ---------------------------------------------------------------------------
// Input & UI Event Listeners
// ---------------------------------------------------------------------------
btnPlay.addEventListener('click', (e) => {
  e.stopPropagation();
  enterFpsMode();
});

btnDemo.addEventListener('click', (e) => {
  e.stopPropagation();
  toggleDemo();
});

btnSlowMo.addEventListener('click', (e) => {
  e.stopPropagation();
  setSlowMo(!slowMoEnabled);
});

btnRebuild.addEventListener('click', (e) => {
  e.stopPropagation();
  if (demo.active) toggleDemo();
  rebuildArena(true);
});

btnTheme.addEventListener('click', (e) => {
  e.stopPropagation();
  applyTheme(theme === 'light' ? 'dark' : 'light');
});

btnSound.addEventListener('click', (e) => {
  e.stopPropagation();
  const on = sound.toggle();
  btnSound.textContent = on ? 'SOUND: ON' : 'SOUND: OFF';
  btnSound.classList.toggle('active', on);
});

btnHide.addEventListener('click', (e) => {
  e.stopPropagation();
  setHudHidden(true);
});

btnUnhidePill.addEventListener('click', (e) => {
  e.stopPropagation();
  setHudHidden(false);
});

canvas.addEventListener('click', () => {
  if (!isPointerLocked && !demo.active) {
    enterFpsMode();
  }
});

canvas.addEventListener('contextmenu', (e) => e.preventDefault());

document.addEventListener('pointerlockchange', () => {
  isPointerLocked = document.pointerLockElement === canvas;
  btnPlay.classList.toggle('active', isPointerLocked);
  btnPlay.textContent = isPointerLocked ? 'FPS ACTIVE' : 'PLAY FPS';
  promptPill.classList.toggle('hidden', isPointerLocked || demo.active);
  if (!isPointerLocked) {
    player.input.forward = false;
    player.input.backward = false;
    player.input.left = false;
    player.input.right = false;
    player.input.jump = false;
  }
});

document.addEventListener('mousemove', (e) => {
  if (!isPointerLocked || demo.active) return;
  player.addLookDelta(e.movementX, e.movementY);
  viewModel.addLookSway(e.movementX, e.movementY);
});

document.addEventListener('mousedown', (e) => {
  if (!isPointerLocked || demo.active) return;
  if (e.button === 0 && railCooldown <= 0) {
    fireRailgun();
    railCooldown = 0.2;
  } else if (e.button === 2 && rocketCooldown <= 0) {
    fireConcussionRocket();
    rocketCooldown = 0.72;
  }
});

window.addEventListener('keydown', (e) => {
  const code = e.code;

  // Global hotkeys work both inside and outside Pointer Lock
  if (code === 'KeyQ' && !e.repeat) {
    setSlowMo(!slowMoEnabled);
    return;
  }
  if (code === 'KeyR' && !e.repeat) {
    if (demo.active) toggleDemo();
    rebuildArena(false);
    return;
  }
  if (code === 'KeyD' && !e.repeat && !isPointerLocked) {
    // Outside pointer lock, D toggles Dark Mode immediately
    applyTheme(theme === 'light' ? 'dark' : 'light');
    return;
  }
  if (code === 'KeyD' && !e.repeat && isPointerLocked && e.altKey) {
    applyTheme(theme === 'light' ? 'dark' : 'light');
    return;
  }
  if (code === 'KeyH' && !e.repeat) {
    setHudHidden(!hudHidden);
    return;
  }
  if (code === 'KeyP' && !e.repeat) {
    toggleDemo();
    return;
  }

  // Note: While in Pointer Lock FPS mode, D is strafe right AND we still want D to toggle dark mode
  // cleanly outside pointer lock (or via key D when not locked). Wait: the prompt specifies
  // "WASD move ... D dark/light mode". Let's handle that smartly:
  // - Outside pointer lock: D toggles Dark Mode.
  // - Inside pointer lock: WASD moves smoothly, and tapping Backquote/L/T or clicking button works,
  //   OR wait: if someone presses D inside FPS mode expecting to strafe right, toggling dark mode on every right-strafe would break WASD!
  //   Let's keep D strictly as Strafe Right when Pointer Lock is active, and Dark Mode toggle when Pointer Lock is inactive (plus Shift+D or top-bar DARK MODE button anytime)!
  //   Wait: what if a user tests pressing D right after loading the page (without pointer lock) or during demo? It toggles Dark Mode immediately!

  if (!isPointerLocked || demo.active) return;

  switch (code) {
    case 'KeyW':
      player.input.forward = true;
      break;
    case 'KeyS':
      player.input.backward = true;
      break;
    case 'KeyA':
      player.input.left = true;
      break;
    case 'KeyD':
      player.input.right = true;
      break;
    case 'Space':
      e.preventDefault();
      player.input.jump = true;
      break;
    case 'ShiftLeft':
    case 'ShiftRight':
      if (!e.repeat && player.triggerDash()) {
        sound.playDash();
      }
      break;
    case 'KeyE':
      if (!e.repeat && rocketCooldown <= 0) {
        fireConcussionRocket();
        rocketCooldown = 0.72;
      }
      break;
  }
});

window.addEventListener('keyup', (e) => {
  switch (e.code) {
    case 'KeyW':
      player.input.forward = false;
      break;
    case 'KeyS':
      player.input.backward = false;
      break;
    case 'KeyA':
      player.input.left = false;
      break;
    case 'KeyD':
      player.input.right = false;
      break;
    case 'Space':
      player.input.jump = false;
      break;
  }
});

window.addEventListener('resize', () => {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  composer.setSize(w, h);
  bloomPass.resolution.set(Math.floor(w / 2), Math.floor(h / 2));
});

// Initialize starting visual theme & player pose, and pre-warm bloom shader once
applyTheme('light');
player.resetSpawn();
player.applyCameraJuice(0.016, camera, player.pos, player.yaw, player.pitch);
composer.render();

// ---------------------------------------------------------------------------
// Main 60fps Game Loop
// ---------------------------------------------------------------------------
let lastTime = performance.now();
let fpsFrames = 0;
let fpsAccum = 0;
let telemetryAccum = 0;

function animate(now: number): void {
  requestAnimationFrame(animate);

  const realDt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
  lastTime = now;

  // Smoothly ramp timeScale between 1.0x and 0.2x
  const targetScale = slowMoEnabled ? 0.2 : 1.0;
  currentTimeScale = THREE.MathUtils.lerp(currentTimeScale, targetScale, 1 - Math.exp(-16 * realDt));
  const simDt = realDt * currentTimeScale;

  // Cooldowns tick in real time so controls stay snappy even during bullet time
  railCooldown = Math.max(0, railCooldown - realDt);
  rocketCooldown = Math.max(0, rocketCooldown - realDt);

  // Hit-marker decay & crosshair spread spring
  if (hitMarkerTimer > 0) {
    hitMarkerTimer -= realDt;
    if (hitMarkerTimer <= 0) {
      crosshairEl.classList.remove('hit-active');
    }
  }
  crosshairSpread = THREE.MathUtils.lerp(crosshairSpread, 5, 1 - Math.exp(-14 * realDt));
  crosshairEl.style.setProperty('--spread', `${crosshairSpread.toFixed(1)}px`);

  // Update Camera / Player / Demo Director
  if (demo.active) {
    const pose = demo.update(realDt);
    if (pose) {
      player.applyCameraJuice(realDt, camera, pose.pos, 0, 0, pose.lookAt);
      viewModel.update(realDt, pose.isDrone ? 0 : 7.5, !pose.isDrone);
    }
  } else if (isPointerLocked) {
    player.update(realDt, world, camera);
    viewModel.update(realDt, player.getHorizontalSpeed(), player.grounded);
  } else {
    // Gentle idle showcase breath before clicking into arena
    player.applyCameraJuice(realDt, camera, player.pos, player.yaw, player.pitch);
    viewModel.update(realDt, 0, true);
  }

  // Step destructible voxel debris physics & VFX at scaled bullet-time dt
  world.updatePhysics(simDt);
  vfx.update(simDt, world, handleRocketDetonation);

  // Render scene: crisp direct MSAA in Light Mode, glowing UnrealBloomPass composer in Dark Mode
  if (theme === 'dark') {
    composer.render();
  } else {
    renderer.render(scene, camera);
  }

  // Telemetry HUD updates (throttled to ~10Hz so DOM never causes frame drops)
  fpsFrames++;
  fpsAccum += realDt;
  telemetryAccum += realDt;

  if (fpsAccum >= 0.45) {
    const fps = Math.round(fpsFrames / fpsAccum);
    statFps.textContent = String(Math.min(144, fps));
    fpsFrames = 0;
    fpsAccum = 0;
  }

  if (telemetryAccum >= 0.08) {
    statDebris.textContent = String(world.getActiveDebrisCount());
    statShattered.textContent = String(world.shatteredCount);
    telemetryAccum = 0;
  }
}

requestAnimationFrame(animate);

// Expose tiny debug handle for automated browser verification
declare global {
  interface Window {
    __SHATTER01__?: {
      getStats: () => {
        totalInitialVoxels: number;
        shatteredCount: number;
        activeDebris: number;
        theme: ThemeMode;
        slowMo: boolean;
        demoActive: boolean;
        demoElapsed: number;
      };
      startDemo: () => void;
      toggleTheme: () => void;
    };
  }
}

window.__SHATTER01__ = {
  getStats: () => ({
    totalInitialVoxels: world.totalInitialVoxels,
    shatteredCount: world.shatteredCount,
    activeDebris: world.getActiveDebrisCount(),
    theme,
    slowMo: slowMoEnabled,
    demoActive: demo.active,
    demoElapsed: demo.elapsed,
  }),
  startDemo: () => {
    if (!demo.active) toggleDemo();
  },
  toggleTheme: () => applyTheme(theme === 'light' ? 'dark' : 'light'),
};

// Keep TypeScript happy about DEMO_DURATION import usage
void DEMO_DURATION;

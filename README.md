# SHATTER-01

SHATTER-01 is a playable 3D destructible voxel FPS and boomer shooter arena built with Vite, TypeScript, and Three.js. It runs at 60fps in the browser using instanced rendering, procedural textures, and Web Audio synthesis with zero external 3D models or audio files.

## Features

- **Architectural Light and Dark Modes**: Starts in a bright, matte architectural arena inspired by SUPERHOT and Mirror's Edge, with crisp white surfaces and vibrant orange, charcoal, and cyan voxel structures. Press `D` (or click **DARK MODE**) to switch to a dark neon cyber-arena with glowing `UnrealBloomPass` accents.
- **High-Performance Voxel Destruction**: Built from 9 multi-layered destructible structures (over 1,900 individual voxels) including a central monolith tower, front breach wall, north bridge arch, flank bastions, cantilevered pylons, and glowing target cores. Uses `THREE.InstancedMesh` for both intact voxels and shattered dynamic debris so 1,500+ cubes can blast apart, spin, bounce off the floor with gravity and restitution, and settle smoothly.
- **Two Destructive Weapons**:
  - **Railgun (Left-Click)**: High-velocity hitscan beam that punches clean blast holes straight through voxel walls with muzzle flash, beam trail, recoil kick, and crosshair hit-markers. Shooting glowing target cores triggers a chain-reaction burst.
  - **Concussion Rocket (Right-Click or E)**: Launches a glowing energy rocket that detonates with a radial shockwave, blasting hundreds of voxels into the air and waking up settled rubble.
- **Slow-Mo Bullet Time (Q)**: Smoothly drops simulation speed to `0.2x` so you can watch shattered voxel clouds hang and rotate in mid-air, paired with a procedural low-pass audio pitch drop.
- **Procedural Web Audio**: Synthesized railgun crack, rocket launch whoosh, bassy shockwave boom, cascading voxel shatter clicks, dash whoosh, and slow-mo pitch sweep. Muted by default and controlled with the top-bar **SOUND** button.
- **20-Second Hands-Free Showcase (P or 20s DEMO)**: Runs a choreographed 20-second autopilot sequence without needing pointer lock, ideal for clean 16:9 video capture:
  - `0s to 3s`: Light Mode first-person dash into the arena and 2 railgun shots punching clean holes through the front cover wall.
  - `3s to 7s`: Strafe-jump around the central monolith firing rapid railgun shots with hit-markers and flying debris.
  - `7s to 12s`: Concussion rocket impact on the central monolith triggering instant `0.2x` Slow-Mo and a smooth orbit through the suspended mid-air explosion.
  - `12s to 16s`: Switch to Dark Mode at `1.0x` speed with a rapid-fire railgun and shockwave combo and neon bloom sparks.
  - `16s to 20s`: Smooth cinematic drone pullback over the destroyed rubble field.

## Controls

| Input | Action |
| --- | --- |
| Click Arena / **PLAY FPS** | Lock mouse and enter FPS mode |
| `W` `A` `S` `D` | Move (while in FPS mode) |
| `Mouse` | Look around |
| `Space` | Jump |
| `Shift` | Directional dash with FOV kick |
| `Left-Click` | Fire Railgun |
| `Right-Click` or `E` | Fire Concussion Rocket |
| `Q` | Toggle Slow-Mo Bullet Time (`1.0x` / `0.2x`) |
| `R` | Rebuild arena |
| `D` (`Alt+D` in FPS mode) | Toggle Dark / Light Mode |
| `H` | Hide / show HUD |
| `P` | Start / stop 20s Demo |

## Running Locally

```bash
npm install
npm run dev
```

Then open the local URL printed by Vite (default: `http://127.0.0.1:5173`).

## Production Build

```bash
npm run build
npm run preview
```

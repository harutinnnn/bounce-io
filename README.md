# Survival Game (Web)

Simple top‑down canvas game made with **Excalibur.js**.

## Run

### Option A: Vite (recommended)

1. Install deps:
   - `npm install`
2. Start dev server:
   - `npm run dev`

Open the URL Vite prints (usually `http://localhost:5173`).

### Option B: Standalone (no npm)

Serve the `standalone/` folder with any static server, for example:

- Python: `python -m http.server 8000`

Then open `http://localhost:8000/standalone/`.

## Controls

- Move: hold Left Mouse Button to follow cursor + `WASD`
- Shoot: `Space` (auto-shoots if enemies are close)
- Restart after death: `R`

### Mobile

- Touch & drag anywhere: joystick move
- Shooting is automatic when enemies are close

## World

- Play area: `5000 x 5000` pixels (top‑down)
- Camera follows the player and stays inside the world

## Loot

- Enemies drop crystals on death
- Pick up crystals to gain points + upgrade points for your weapon
- Different enemy types drop different crystal colors/values

## Difficulty

- As your weapon level increases, new enemy types start spawning (different colors + stats)
- Each weapon level also spawns a boss; bosses drop a bonus crystal that upgrades your weapon further

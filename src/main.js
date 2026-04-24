import * as ex from 'excalibur';
import './style.css';
import crystalGreenUrl from './assets/crystal-1.png';
import crystalOrangeUrl from './assets/crystal-2.png';
import crystalRedUrl from './assets/crystal-3.png';
import bossDropUrl from './assets/boss-drop.png';
import axe1Url from './assets/axe-1.png';
import axe2Url from './assets/axe-2.png';
import fireBonusUrl from './assets/fire-bonus.png';
import shieldBonusUrl from './assets/shield-bonus.png';
import magnetBonusUrl from './assets/magnet-bonus.png';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

const WORLD_SIZE = 5000;
const WALL_THICKNESS = 60;
const SAFE_GRAPHIC_TILE_SIZE = 1000;

const GAME_PACE = 0.8; // < 1 = slower overall feel
const PLAYER_SPEED = Math.round(320 * GAME_PACE);
const PLAYER_RADIUS = 18;
// Collision hitbox tuning (+ expands, - shrinks)
const COLLIDER_PAD = -3;
const MIN_COLLIDER_RADIUS = 6;
const PLAYER_COLLIDER_RADIUS = clamp(PLAYER_RADIUS + COLLIDER_PAD, MIN_COLLIDER_RADIUS, 999);
const PLAYER_MAX_HP = 100;

const ENEMY_HIT_INTERVAL_MS = 2500;

const BULLET_SPEED = Math.round(950 * GAME_PACE);
const BULLET_LIFETIME_MS = 950;
const BASE_BULLET_DAMAGE = 12;
const BASE_FIRE_COOLDOWN_MS = 210;
const BULLET_HIT_PAD = 6; // bigger hit radius for bullets

const AUTO_SHOOT_RANGE = 520;

const BASE_MAX_ENEMIES = 50;
const BASE_SPAWN_INTERVAL_MS = 950;

// Difficulty (3 types)
const DIFFICULTY_STORAGE_KEY = 'survival_game_difficulty';
const DIFFICULTY_PRESETS = {
  easy: { label: 'Easy', mult: 0.7 },
  normal: { label: 'Normal', mult: 1 },
  hard: { label: 'Hard', mult: 5 }
};

function loadDifficultyKey() {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(DIFFICULTY_STORAGE_KEY) : null;
    const key = raw && DIFFICULTY_PRESETS[raw] ? raw : 'normal';
    return key;
  } catch {
    return 'normal';
  }
}

let difficultyKey = loadDifficultyKey();
let difficultyMult = DIFFICULTY_PRESETS[difficultyKey]?.mult ?? 1;

function maxSpawnsPerUpdate() {
  const mult = Math.max(0.1, Number(difficultyMult) || 1);
  return Math.max(1, Math.min(999, Math.floor(6 * mult)));
}

// Runtime tuning (can be changed in the browser console)
// - `setMaxEnemies(500)` forces a fixed max enemy count
// - `clearMaxEnemies()` restores level-based scaling
// - `setMaxEnemiesCap(500)` changes the hard cap used by scaling
const TUNING = {
  maxEnemiesCap: 500,
  fixedMaxEnemies: null
};

const rng = new ex.Random();
const IS_TOUCH_DEVICE = typeof navigator !== 'undefined' && (navigator.maxTouchPoints ?? 0) > 0;

const HUD_MARGIN = 14;
const HUD_GAP = 10;
const HUD_BAR_HEIGHT = Math.round((IS_TOUCH_DEVICE ? 22 : 24) * 1);
const HUD_SCORE_BAR_HEIGHT = Math.max(3, Math.round(((IS_TOUCH_DEVICE ? 26 : 28) * 1) / 8));

function setupDifficultyUi() {
  if (typeof document === 'undefined') return;
  const root = document.getElementById('difficulty-ui');
  if (!root) return;

  const buttons = Array.from(root.querySelectorAll('button[data-difficulty]'));
  root.classList.add('is-collapsed');
  const sync = () => {
    for (const btn of buttons) {
      const key = btn.getAttribute('data-difficulty');
      const active = key === difficultyKey;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
  };

  for (const btn of buttons) {
    btn.addEventListener('click', () => {
      const key = btn.getAttribute('data-difficulty');
      if (!key || !DIFFICULTY_PRESETS[key]) return;

      const isActive = key === difficultyKey;
      if (isActive) {
        root.classList.toggle('is-collapsed');
        sync();
        return;
      }
      try {
        localStorage.setItem(DIFFICULTY_STORAGE_KEY, key);
      } catch {
        // ignore
      }
      if (key !== difficultyKey) window.location.reload();
    });
  }

  sync();
}

const ENEMY_TYPES = {
  grunt: { key: 'grunt', name: 'Grunt', color: '#55d17d', speed: Math.round(180 * GAME_PACE), maxHp: 100, contactDamage: 8, radius: 16 },
  runner: { key: 'runner', name: 'Runner', color: '#f4d35e', speed: Math.round(270 * GAME_PACE), maxHp: 75, contactDamage: 6, radius: 14 },
  brute: { key: 'brute', name: 'Brute', color: '#ff6b6b', speed: Math.round(135 * GAME_PACE), maxHp: 190, contactDamage: 14, radius: 20 }
};

// Boss bonus effects (visual + gameplay)
const BONUS_KEYS = ['shield', 'axes', 'fire', 'magnet'];
const SHIELD_CHARGES_PER_BONUS = 2;

const MAX_AXES = 4;
const AXE_ORBIT_RADIUS = 56;
const AXE_ANGULAR_SPEED = 3.2; // rad/sec
const AXE_DAMAGE = 18;
const AXE_HIT_RADIUS = 18;
const AXE_HIT_COOLDOWN_MS = 320;

const FIRE_TICK_MS = 420;
const FIRE_BASE_RADIUS = 88;
const FIRE_RADIUS_PER_LEVEL = 10;
const FIRE_BASE_DAMAGE = 8;
const FIRE_DAMAGE_PER_LEVEL = 3;

const CRYSTAL_MAGNET_PULL_RADIUS = 110;
const CRYSTAL_MAGNET_PULL_SPEED_MIN = 260;
const CRYSTAL_MAGNET_PULL_SPEED_MAX = 490;
const MAGNET_RADIUS_PER_BONUS = 36;
const WORLD_MAGNET_SPAWN_MIN_MS = 18000;
const WORLD_MAGNET_SPAWN_MAX_MS = 32000;
const WORLD_MAGNET_MIN_PLAYER_DISTANCE = 520;

function bossConfigForLevel(level) {
  const bossSpeed = clamp(Math.round((160 - (level - 1) * 18) * GAME_PACE), 55, Math.round(160 * GAME_PACE)); // slower each level
  return {
    key: `boss_${level}`,
    name: `Boss ${level}`,
    color: '#00d9ff',
    speed: bossSpeed,
    maxHp: 420 + (level - 1) * 160,
    contactDamage: 22 + (level - 1) * 4,
    radius: 30
  };
}

function maxEnemiesForLevel(level) {
  const hardCap = clamp(Math.floor(Number(TUNING.maxEnemiesCap) || 110), 10, 1000);
  const forced = TUNING.fixedMaxEnemies;
  if (typeof forced === 'number' && Number.isFinite(forced)) return clamp(Math.floor(forced), 0, hardCap);
  const mult = Math.max(0.1, Number(difficultyMult) || 1);
  const base = BASE_MAX_ENEMIES * mult;
  const perLevel = 7 * mult;
  return clamp(base + (level - 1) * perLevel, base, hardCap);
}

function spawnIntervalForLevel(level) {
  const mult = Math.max(0.1, Number(difficultyMult) || 1);
  const base = BASE_SPAWN_INTERVAL_MS / mult;
  const dec = 55 / mult;
  return clamp(base - (level - 1) * dec, 120, base);
}

function pickEnemyTypeForLevel(level) {
  if (level <= 1) return ENEMY_TYPES.grunt;
  if (level === 2) return rng.floating(0, 1) < 0.2 ? ENEMY_TYPES.runner : ENEMY_TYPES.grunt;
  if (level === 3) {
    const r = rng.floating(0, 1);
    if (r < 0.55) return ENEMY_TYPES.grunt;
    if (r < 0.9) return ENEMY_TYPES.runner;
    return ENEMY_TYPES.brute;
  }
  const r = rng.floating(0, 1);
  if (r < 0.45) return ENEMY_TYPES.grunt;
  if (r < 0.8) return ENEMY_TYPES.runner;
  return ENEMY_TYPES.brute;
}

function enginePixelRatio() {
  if (typeof window === 'undefined') return undefined;
  const dpr = clamp(Number(window.devicePixelRatio) || 1, 1, 10);
  if (!IS_TOUCH_DEVICE) return dpr;

  const maxDimCssPx = Math.max(Number(window.innerWidth) || 0, Number(window.innerHeight) || 0, 1);
  const maxAllowed = 4096 / maxDimCssPx;
  return clamp(Math.min(dpr, maxAllowed), 1, dpr);
}

const game = new ex.Engine({
  canvasElementId: 'game',
  backgroundColor: ex.Color.fromHex('#0c0f14'),
  displayMode: ex.DisplayMode.FillScreen,
  pixelArt: false,
  antialiasing: true,
  pixelRatio: enginePixelRatio(),
  suppressPlayButton: true
});

setupDifficultyUi();

if (typeof window !== 'undefined') {
  window.__TUNING__ = TUNING;
  window.setMaxEnemies = (value) => {
    const n = Number(value);
    TUNING.fixedMaxEnemies = Number.isFinite(n) ? n : null;
  };
  window.clearMaxEnemies = () => {
    TUNING.fixedMaxEnemies = null;
  };
  window.setMaxEnemiesCap = (value) => {
    const n = Number(value);
    if (!Number.isFinite(n)) return;
    TUNING.maxEnemiesCap = n;
  };
  window.getDifficulty = () => ({ key: difficultyKey, ...DIFFICULTY_PRESETS[difficultyKey] });
  window.setDifficulty = (key) => {
    if (!DIFFICULTY_PRESETS[key]) return;
    try {
      localStorage.setItem(DIFFICULTY_STORAGE_KEY, key);
    } catch {
      // ignore
    }
    window.location.reload();
  };
}

const crystalImages = {
  green: new ex.ImageSource(crystalGreenUrl),
  orange: new ex.ImageSource(crystalOrangeUrl),
  red: new ex.ImageSource(crystalRedUrl),
  boss: new ex.ImageSource(bossDropUrl),
  axe1: new ex.ImageSource(axe1Url),
  axe2: new ex.ImageSource(axe2Url),
  firebonus: new ex.ImageSource(fireBonusUrl),
  shieldbonus: new ex.ImageSource(shieldBonusUrl),
  magnetbonus: new ex.ImageSource(magnetBonusUrl)
};

const CRYSTAL_KINDS = {
  green: { kind: 'green', colorHex: '#2ecc71' },
  orange: { kind: 'orange', colorHex: '#f4a261' },
  red: { kind: 'red', colorHex: '#ff6b6b' },
  boss: { kind: 'boss', colorHex: '#ffd166' },
  axe1: { kind: 'axe1', colorHex: '#ffd166' },
  axe2: { kind: 'axe2', colorHex: '#ff9f43' },
  firebonus: { kind: 'firebonus', colorHex: '#ff8c42' },
  shieldbonus: { kind: 'shieldbonus', colorHex: '#5aa9ff' },
  magnetbonus: { kind: 'magnetbonus', colorHex: '#69c5ff' }
};

const loader = new ex.Loader([...Object.values(crystalImages)]);
loader.suppressPlayButton = true;
loader.backgroundColor = '#0c0f14';
loader.logo = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
loader.logoWidth = 1;
loader.logoHeight = 1;
loader.loadingBarColor = ex.Color.fromHex('#6ecbff');

const zombieRegistry = new Set();
const crystalRegistry = new Set();

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function forEachLiveActor(registry, callback) {
  for (const actor of registry) {
    if (!actor || actor.isKilled()) {
      registry.delete(actor);
      continue;
    }
    callback(actor);
  }
}

function clampVecToRect(point, rect) {
  return ex.vec(
    clamp(point.x, rect.left, rect.right),
    clamp(point.y, rect.top, rect.bottom)
  );
}

function actorContactRadius(actor, fallback = 0) {
  const radius = Number(actor?.colliderRadius ?? actor?.radius ?? fallback);
  return Number.isFinite(radius) ? radius : fallback;
}

function isPlayerTouchingZombie(playerActor, zombieActor) {
  if (!playerActor || !zombieActor || zombieActor.isKilled?.()) return false;
  const playerRadius = actorContactRadius(playerActor, PLAYER_COLLIDER_RADIUS);
  const zombieRadius = actorContactRadius(zombieActor, 16);
  return zombieActor.pos.distance(playerActor.pos) <= playerRadius + zombieRadius;
}

function worldRect() {
  return new ex.BoundingBox(0, 0, WORLD_SIZE, WORLD_SIZE);
}

function randomWorldPos(margin = 150) {
  return ex.vec(
    rng.integer(margin, WORLD_SIZE - margin),
    rng.integer(margin, WORLD_SIZE - margin)
  );
}

function closestPointOnSegment(a, b, p) {
  const ab = b.sub(a);
  const abLen2 = ab.x * ab.x + ab.y * ab.y;
  if (abLen2 === 0) return a.clone();
  const ap = p.sub(a);
  const t = clamp((ap.x * ab.x + ap.y * ab.y) / abLen2, 0, 1);
  return a.add(ab.scale(t));
}

function segmentCircleHit(a, b, center, radius) {
  const closest = closestPointOnSegment(a, b, center);
  return closest.distance(center) <= radius;
}

function pointerWorldPos(engine) {
  const p = engine.input?.pointers?.primary;
  if (!p) return null;
  if (p.lastWorldPos) return p.lastWorldPos.clone();
  if (p.worldPos) return p.worldPos.clone();
  if (p.lastScreenPos && engine.currentScene?.camera?.screenToWorldCoordinates) {
    return engine.currentScene.camera.screenToWorldCoordinates(p.lastScreenPos).clone();
  }
  return null;
}

function pointerScreenPos(engine) {
  const p = engine.input?.pointers?.primary;
  if (!p) return null;
  if (p.lastScreenPos) return p.lastScreenPos.clone();
  if (p.screenPos) return p.screenPos.clone();
  return null;
}

function pointerIsDown(engine) {
  const pointers = engine.input?.pointers;
  if (!pointers) return false;
  if (typeof pointers.isDown === 'function') return pointers.isDown(0);
  const primary = pointers.primary;
  if (typeof primary?.isDown === 'boolean') return primary.isDown;
  return false;
}

function pointerAt(engine, pointerId) {
  const pointers = engine.input?.pointers;
  if (!pointers) return null;
  if (typeof pointers.at === 'function') return pointers.at(pointerId);
  if (pointerId === 0) return pointers.primary ?? null;
  return null;
}

function pointerScreenPosId(engine, pointerId) {
  const p = pointerAt(engine, pointerId);
  if (!p) return null;
  if (p.lastPagePos && engine?.screen && typeof engine.screen.pageToScreenCoordinates === 'function') {
    const sp = engine.screen.pageToScreenCoordinates(p.lastPagePos);
    return sp?.clone?.() ?? sp ?? null;
  }
  if (p.lastScreenPos) return p.lastScreenPos.clone();
  return null;
}

function pointerWorldPosId(engine, pointerId) {
  const p = pointerAt(engine, pointerId);
  if (!p) return null;
  if (p.lastWorldPos) return p.lastWorldPos.clone();
  return null;
}

function pointerIsDownId(engine, pointerId) {
  const pointers = engine.input?.pointers;
  if (!pointers) return false;
  if (typeof pointers.isDown === 'function') return pointers.isDown(pointerId);
  return pointerId === 0 ? pointerIsDown(engine) : false;
}

function pointerWasDownId(engine, pointerId) {
  const pointers = engine.input?.pointers;
  if (!pointers) return false;
  if (typeof pointers.wasDown === 'function') return pointers.wasDown(pointerId);
  return false;
}

function screenSize(engine) {
  const w =
    typeof engine?.screen?.contentArea?.width === 'number'
      ? engine.screen.contentArea.width
      : typeof engine?.drawWidth === 'number'
        ? engine.drawWidth
        : 0;
  const h =
    typeof engine?.screen?.contentArea?.height === 'number'
      ? engine.screen.contentArea.height
      : typeof engine?.drawHeight === 'number'
        ? engine.drawHeight
        : 0;
  return { w, h };
}

function screenSplitX(engine) {
  const w =
    typeof engine?.screen?.contentArea?.width === 'number'
      ? engine.screen.contentArea.width
      : typeof engine?.drawWidth === 'number'
        ? engine.drawWidth
        : 0;
  return w * 0.5;
}

function makeVirtualJoystick(scene) {
  const scale = 0.7;
  const baseRadius = Math.round(52 * scale);
  const knobRadius = Math.round(24 * scale);

  const base = new ex.Actor({
    coordPlane: ex.CoordPlane.Screen,
    collisionType: ex.CollisionType.PreventCollision,
    z: 4000
  });
  base.graphics.use(
    new ex.Circle({
      radius: baseRadius,
      color: new ex.Color(0, 0, 0, 0.25),
      strokeColor: new ex.Color(255, 255, 255, 0.25),
      lineWidth: 2
    })
  );

  const knob = new ex.Actor({
    coordPlane: ex.CoordPlane.Screen,
    collisionType: ex.CollisionType.PreventCollision,
    z: 4001
  });
  knob.graphics.use(
    new ex.Circle({
      radius: knobRadius,
      color: new ex.Color(255, 255, 255, 0.25),
      strokeColor: new ex.Color(255, 255, 255, 0.35),
      lineWidth: 2
    })
  );

  base.graphics.opacity = 0;
  knob.graphics.opacity = 0;
  scene.add(base);
  scene.add(knob);

  return {
    active: false,
    pointerId: null,
    center: ex.vec(0, 0),
    radius: Math.round(70 * scale),
    deadzone: Math.round(10 * scale),
    dir: ex.vec(0, 0),
    base,
    knob,
    _screenSize(engine) {
      const w =
        typeof engine?.screen?.contentArea?.width === 'number'
          ? engine.screen.contentArea.width
          : typeof engine?.drawWidth === 'number'
            ? engine.drawWidth
            : 0;
      const h =
        typeof engine?.screen?.contentArea?.height === 'number'
          ? engine.screen.contentArea.height
          : typeof engine?.drawHeight === 'number'
            ? engine.drawHeight
            : 0;
      return { w, h };
    },
    _clampToScreen(engine, pos) {
      const { w, h } = this._screenSize(engine);
      if (!pos) return null;
      if (w <= 0 || h <= 0) return pos.clone();
      const x = clamp(pos.x, baseRadius, w - baseRadius);
      const y = clamp(pos.y, baseRadius, h - baseRadius);
      return ex.vec(x, y);
    },
    _show(show) {
      this.base.graphics.opacity = show ? 1 : 0;
      this.knob.graphics.opacity = show ? 1 : 0;
    },
    handleDown(engine, ev) {
      if (!IS_TOUCH_DEVICE || this.active) return;
      if (!ev?.screenPos) return;
      const startPos = this._clampToScreen(engine, ev.screenPos);
      if (startPos) this.start(ev.pointerId ?? 0, startPos);
    },
    handleUp(ev) {
      if (!this.active) return;
      if ((ev?.pointerId ?? -1) === this.pointerId) this.stop();
    },
    start(pointerId, screenPos) {
      this.active = true;
      this.pointerId = pointerId;
      this.center = screenPos.clone();
      this.base.pos = this.center.clone();
      this.knob.pos = this.center.clone();
      this.dir = ex.vec(0, 0);
      this._show(true);
    },
    stop() {
      this.active = false;
      this.pointerId = null;
      this.dir = ex.vec(0, 0);
      this._show(false);
    },
    update(engine) {
      if (!IS_TOUCH_DEVICE) {
        this.stop();
        return;
      }

      if (!this.active) {
        this.dir = ex.vec(0, 0);
        return;
      }
      if (!pointerIsDownId(engine, this.pointerId)) {
        this.stop();
        return;
      }

      const raw = pointerScreenPosId(engine, this.pointerId);
      const sp = this._clampToScreen(engine, raw);
      if (!sp) {
        this.dir = ex.vec(0, 0);
        return;
      }

      const delta = sp.sub(this.center);
      const len = delta.size;
      const clamped = len > this.radius && len > 0 ? delta.scale(this.radius / len) : delta;
      this.knob.pos = this.center.add(clamped);

      if (len < this.deadzone) {
        this.dir = ex.vec(0, 0);
      } else {
        this.dir = clamped.scale(1 / this.radius);
      }
    }
  };
}

class DamageNumber extends ex.Actor {
  constructor(text, worldPos, color) {
    super({
      pos: worldPos,
      z: 1000,
      collisionType: ex.CollisionType.PreventCollision
    });
    this._ttl = 550;
    this._vel = ex.vec(rng.floating(-25, 25), -70);
    this._label = new ex.Text({
      text,
      color,
      font: new ex.Font({
        family: 'system-ui',
        size: 18,
        unit: ex.FontUnit.Px,
        bold: true
      })
    });
    this.graphics.use(this._label);
  }
  onPreUpdate(_engine, delta) {
    this._ttl -= delta;
    this.pos = this.pos.add(this._vel.scale(delta / 1000));
    this.graphics.opacity = clamp(this._ttl / 550, 0, 1);
    if (this._ttl <= 0) this.kill();
  }
}

class MiniMapOverlay extends ex.Actor {
  constructor() {
    super({
      pos: ex.vec(0, 0),
      coordPlane: ex.CoordPlane.Screen,
      collisionType: ex.CollisionType.PreventCollision,
      z: 5000
    });
    this.anchor = ex.vec(0, 0);
    const mapScale = IS_TOUCH_DEVICE ? 0.7 : 1;
    this.mapSize = Math.round(150 * mapScale);
    this.padding = Math.round(8 * mapScale);
    const panelSize = this.mapSize + this.padding * 2;
    this.panelSize = panelSize;
    this._lastLayoutKey = '';

    const panel = new ex.Actor({
      pos: ex.vec(panelSize / 2, panelSize / 2),
      coordPlane: ex.CoordPlane.Screen,
      collisionType: ex.CollisionType.PreventCollision,
      z: 0
    });
    panel.graphics.use(
      new ex.Rectangle({
        width: panelSize,
        height: panelSize,
        color: new ex.Color(0, 0, 0, 0.35),
        strokeColor: new ex.Color(255, 255, 255, 0.22),
        lineWidth: 2
      })
    );
    this.addChild(panel);

    const mapBg = new ex.Actor({
      pos: ex.vec(this.padding + this.mapSize / 2, this.padding + this.mapSize / 2),
      coordPlane: ex.CoordPlane.Screen,
      collisionType: ex.CollisionType.PreventCollision,
      z: 1
    });
    mapBg.graphics.use(
      new ex.Rectangle({
        width: this.mapSize,
        height: this.mapSize,
        color: new ex.Color(12, 15, 20, 0.6),
        strokeColor: new ex.Color(255, 255, 255, 0.12),
        lineWidth: 1
      })
    );
    this.addChild(mapBg);

    this.playerDot = new ex.Actor({
      pos: ex.vec(this.padding + this.mapSize / 2, this.padding + this.mapSize / 2),
      coordPlane: ex.CoordPlane.Screen,
      collisionType: ex.CollisionType.PreventCollision,
      z: 2
    });
    this.playerDot.graphics.use(new ex.Circle({ radius: 3.2, color: ex.Color.fromHex('#5aa9ff') }));
    this.addChild(this.playerDot);

    this.bossDot = new ex.Actor({
      pos: ex.vec(this.padding + this.mapSize / 2, this.padding + this.mapSize / 2),
      coordPlane: ex.CoordPlane.Screen,
      collisionType: ex.CollisionType.PreventCollision,
      z: 3
    });
    this.bossDot.graphics.use(new ex.Circle({ radius: 4.4, color: ex.Color.fromHex('#00d9ff') }));
    this.addChild(this.bossDot);

    this.bossRing = new ex.Actor({
      pos: ex.vec(this.padding + this.mapSize / 2, this.padding + this.mapSize / 2),
      coordPlane: ex.CoordPlane.Screen,
      collisionType: ex.CollisionType.PreventCollision,
      z: 4
    });
    this.bossRing.graphics.use(
      new ex.Circle({
        radius: 7.5,
        color: ex.Color.Transparent,
        strokeColor: new ex.Color(0, 217, 255, 0.35),
        lineWidth: 2
      })
    );
    this.addChild(this.bossRing);

    this.bossDot.graphics.visible = false;
    this.bossRing.graphics.visible = false;

    const dotRadius = 1.7;
    const makeDot = (hex, z) => {
      const a = new ex.Actor({
        pos: ex.vec(this.padding + this.mapSize / 2, this.padding + this.mapSize / 2),
        coordPlane: ex.CoordPlane.Screen,
        collisionType: ex.CollisionType.PreventCollision,
        z
      });
      a.graphics.use(new ex.Circle({ radius: dotRadius, color: ex.Color.fromHex(hex) }));
      a.graphics.visible = false;
      this.addChild(a);
      return a;
    };

    // Enemy dots by type color
    this.enemyDots = {
      grunt: Array.from({ length: 40 }, () => makeDot(ENEMY_TYPES.grunt.color, 2)),
      runner: Array.from({ length: 30 }, () => makeDot(ENEMY_TYPES.runner.color, 2)),
      brute: Array.from({ length: 20 }, () => makeDot(ENEMY_TYPES.brute.color, 2))
    };
  }

  onPreUpdate(engine) {
    const { w, h } = screenSize(engine);
    if (w > 0 && h > 0) {
      const layoutKey = `${w}x${h}`;
      if (layoutKey !== this._lastLayoutKey) {
        this._lastLayoutKey = layoutKey;
        const bottomInset = HUD_SCORE_BAR_HEIGHT + HUD_MARGIN;
        const x = HUD_MARGIN;
        const y = Math.max(HUD_MARGIN, h - this.panelSize - bottomInset);
        this.pos = ex.vec(x, y);
      }
    }

    const scale = this.mapSize / WORLD_SIZE;
    const ox = this.padding;
    const oy = this.padding;

    if (player?.pos) {
      const px = clamp(ox + player.pos.x * scale, ox, ox + this.mapSize);
      const py = clamp(oy + player.pos.y * scale, oy, oy + this.mapSize);
      this.playerDot.pos = ex.vec(px, py);
    }

    const counts = { grunt: 0, runner: 0, brute: 0 };
    let bossVisible = false;

    forEachLiveActor(zombieRegistry, (enemy) => {
      if (enemy.isBoss) {
        const bx = clamp(ox + enemy.pos.x * scale, ox, ox + this.mapSize);
        const by = clamp(oy + enemy.pos.y * scale, oy, oy + this.mapSize);
        this.bossDot.pos = ex.vec(bx, by);
        this.bossRing.pos = ex.vec(bx, by);
        bossVisible = true;
        return;
      }

      const type = enemy?.config?.key === 'runner' || enemy?.config?.key === 'brute' ? enemy.config.key : 'grunt';
      const pool = this.enemyDots[type];
      const index = counts[type];
      counts[type] += 1;
      if (index >= pool.length) return;

      pool[index].pos = ex.vec(
        clamp(ox + enemy.pos.x * scale, ox, ox + this.mapSize),
        clamp(oy + enemy.pos.y * scale, oy, oy + this.mapSize)
      );
      pool[index].graphics.visible = true;
    });

    this.bossDot.graphics.visible = bossVisible;
    this.bossRing.graphics.visible = bossVisible;

    for (const type of ['grunt', 'runner', 'brute']) {
      const pool = this.enemyDots[type];
      for (let i = counts[type]; i < pool.length; i++) {
        pool[i].graphics.visible = false;
      }
    }
  }
}

class ProgressBar extends ex.Actor {
  constructor({
    pos,
    width,
    height,
    fillColor,
    textColor = ex.Color.White,
    z = 6000,
    padding = 3,
    showBar = true,
    showPanel = true
  }) {
    super({
      pos: pos ?? ex.vec(0, 0),
      coordPlane: ex.CoordPlane.Screen,
      collisionType: ex.CollisionType.PreventCollision,
      z
    });
    this.anchor = ex.vec(0, 0);
    this._padding = padding;
    this._fillColor = fillColor ?? ex.Color.fromHex('#2ecc71');
    this._textColor = textColor;
    this._showBar = Boolean(showBar);
    this._showPanel = Boolean(showPanel);

    this._panel = new ex.Actor({
      pos: ex.vec(0, 0),
      coordPlane: ex.CoordPlane.Screen,
      collisionType: ex.CollisionType.PreventCollision,
      z: 0
    });
    this._panel.anchor = ex.vec(0, 0);
    this.addChild(this._panel);

    this._fill = new ex.Actor({
      pos: ex.vec(0, 0),
      coordPlane: ex.CoordPlane.Screen,
      collisionType: ex.CollisionType.PreventCollision,
      z: 1
    });
    this._fill.anchor = ex.vec(0, 0.5);
    this.addChild(this._fill);

    this._label = new ex.Label({
      text: '',
      pos: ex.vec(0, 0),
      coordPlane: ex.CoordPlane.Screen,
      z: 2,
      color: this._textColor,
      font: new ex.Font({
        family: 'system-ui',
        size: 14,
        unit: ex.FontUnit.Px,
        bold: true
      })
    });
    this._label.anchor = ex.vec(0.5, 0.5);
    this.addChild(this._label);

    this.setSize(width ?? 260, height ?? HUD_BAR_HEIGHT);
    this.setProgress(1);
  }

  setSize(width, height) {
    this._width = Math.max(1, Math.round(width));
    this._height = Math.max(1, Math.round(height));

    const panelStroke = new ex.Color(255, 255, 255, 0.22);
    const panelFill = new ex.Color(0, 0, 0, 0.35);
    this._panel.graphics.use(
      new ex.Rectangle({
        width: this._width,
        height: this._height,
        color: panelFill,
        strokeColor: panelStroke,
        lineWidth: 2
      })
    );

    const innerW = Math.max(1, this._width - this._padding * 2);
    const innerH = Math.max(1, this._height - this._padding * 2);
    this._fill.pos = ex.vec(this._padding, Math.round(this._height / 2));
    this._fill.graphics.use(new ex.Rectangle({ width: innerW, height: innerH, color: this._fillColor }));

    this._label.pos = ex.vec(Math.round(this._width / 2), Math.round(this._height / 2));
  }

  setProgress(fraction) {
    const f = clamp(Number(fraction) || 0, 0, 1);
    this._fill.scale = ex.vec(f, 1);
  }

  setText(text) {
    this._label.text = String(text ?? '');
  }

  setVisible(visible) {
    const v = Boolean(visible);
    this._panel.graphics.visible = v && this._showBar && this._showPanel;
    this._fill.graphics.visible = v && this._showBar;
    this._label.graphics.visible = v;
  }
}

class HudOverlay extends ex.Actor {
  constructor() {
    super({
      pos: ex.vec(0, 0),
      coordPlane: ex.CoordPlane.Screen,
      collisionType: ex.CollisionType.PreventCollision,
      z: 6000
    });
    this.anchor = ex.vec(0, 0);
    this._lastLayoutKey = '';

    this.hpBar = new ProgressBar({
      pos: ex.vec(HUD_MARGIN, HUD_MARGIN),
      width: 260,
      height: HUD_BAR_HEIGHT,
      fillColor: ex.Color.fromHex('#ff6b6b'),
      z: 6000
    });

    this.weaponBar = new ProgressBar({
      pos: ex.vec(HUD_MARGIN, HUD_MARGIN + HUD_BAR_HEIGHT + HUD_GAP),
      width: 260,
      height: HUD_BAR_HEIGHT,
      fillColor: ex.Color.fromHex('#ffd166'),
      z: 6000,
      showBar: false
    });

    this.scoreBar = new ProgressBar({
      pos: ex.vec(0, 0),
      width: 400,
      height: HUD_SCORE_BAR_HEIGHT,
      fillColor: ex.Color.fromHex('#2ecc71'),
      z: 6000,
      padding: 0,
      showPanel: false
    });

    this.addChild(this.hpBar);
    this.addChild(this.weaponBar);
    this.addChild(this.scoreBar);
  }

  onPreUpdate(engine) {
    const { w, h } = screenSize(engine);
    if (w > 0 && h > 0) {
      const layoutKey = `${w}x${h}`;
      if (layoutKey !== this._lastLayoutKey) {
        this._lastLayoutKey = layoutKey;

        const topW = Math.min(Math.max(Math.round(w * 0.35), 220), 380);
        const barW = Math.max(140, Math.min(topW, w - HUD_MARGIN * 2));

        this.hpBar.pos = ex.vec(HUD_MARGIN, HUD_MARGIN);
        this.hpBar.setSize(barW, HUD_BAR_HEIGHT);

        this.weaponBar.pos = ex.vec(HUD_MARGIN, HUD_MARGIN + HUD_BAR_HEIGHT + HUD_GAP);
        this.weaponBar.setSize(barW, HUD_BAR_HEIGHT);

        this.scoreBar.pos = ex.vec(0, h - HUD_SCORE_BAR_HEIGHT);
        this.scoreBar.setSize(w, HUD_SCORE_BAR_HEIGHT);
      }
    }

    if (!player) return;

    const isAlive = player.hp > 0 && !gameOver;
    this.hpBar.setVisible(isAlive);
    this.weaponBar.setVisible(isAlive);
    this.scoreBar.setVisible(true);

    // HP
    this.hpBar.setProgress(player.hp / PLAYER_MAX_HP);
    this.hpBar.setText(`HP ${player.hp}/${PLAYER_MAX_HP}`);

    // Weapon (cooldown)
    const cdMax = Math.max(1, player.fireCooldownMs());
    const cd = clamp(Number(player._fireCooldown) || 0, 0, cdMax);
    this.weaponBar.setText(`Weapon Lv ${player.weaponLevel}`);

    // Score (upgrade progress) - bottom full width, green
    const upgradeFrac = player.nextUpgradeAt > 0 ? player.weaponPoints / player.nextUpgradeAt : 0;
    this.scoreBar.setProgress(upgradeFrac);
    this.scoreBar.setText('');
  }
}

class Bullet extends ex.Actor {
  constructor({ pos, vel, damage }) {
    super({
      pos,
      vel,
      radius: 4,
      collisionType: ex.CollisionType.Active
    });
    this.collider?.useCircleCollider?.(4);
    this.graphics.use(new ex.Circle({ radius: 4, color: ex.Color.fromHex('#ffd166') }));
    this._ttl = BULLET_LIFETIME_MS;
    this.damage = damage ?? BASE_BULLET_DAMAGE;
    this._prevPos = pos.clone();
  }
  onPreUpdate(_engine, delta) {
    this._ttl -= delta;
    if (this._ttl <= 0) this.kill();

    if (this.pos.x < -100 || this.pos.y < -100 || this.pos.x > WORLD_SIZE + 100 || this.pos.y > WORLD_SIZE + 100) {
      this.kill();
      return;
    }

    // Manual sweep test to avoid tunneling at high bullet speeds
    const currentPos = this.pos.clone();
    for (const z of zombieRegistry) {
      if (!z || z.isKilled() || !z._alive) continue;
      const hitRadius = BULLET_HIT_PAD + (z.radius ?? 16);
      if (segmentCircleHit(this._prevPos, currentPos, z.pos, hitRadius)) {
        z.takeDamage(this.damage);
        this.kill();
        break;
      }
    }
    this._prevPos = currentPos;
  }
}

class Zombie extends ex.Actor {
  constructor(player, { onKilled, config, isBoss }) {
    const cfg = config ?? ENEMY_TYPES.grunt;
    const visualRadius = cfg.radius ?? 16;
    const colliderRadius = clamp(visualRadius + COLLIDER_PAD, MIN_COLLIDER_RADIUS, 999);
    super({
      pos: randomWorldPos(),
      radius: colliderRadius,
      collisionType: ex.CollisionType.Active
    });
    this.colliderRadius = colliderRadius;
    this.collider?.useCircleCollider?.(colliderRadius);
    this.player = player;
    this.onKilled = onKilled;
    this.config = cfg;
    this.isBoss = Boolean(isBoss);
    this.radius = visualRadius;
    this.maxHp = cfg.maxHp;
    this.hp = cfg.maxHp;
    this._nextDamageTime = 0;
    this._wanderDir = ex.vec(1, 0);
    this._nextWanderTime = 0;
    this._alive = true;
    this._touchingPlayer = false;

    this.graphics.use(new ex.Circle({ radius: this.radius, color: ex.Color.fromHex(cfg.color) }));
    this._hpBarW = Math.max(36, this.radius * 2 + 14);
    this._hpBarH = 6;
    const hpY = -(this.radius + 18);
    this._hpBg = new ex.Actor({
      pos: ex.vec(0, hpY),
      width: this._hpBarW,
      height: this._hpBarH,
      anchor: ex.vec(0.5, 0.5),
      collisionType: ex.CollisionType.PreventCollision
    });
    this._hpBg.graphics.use(new ex.Rectangle({ width: this._hpBarW, height: this._hpBarH, color: ex.Color.fromHex('#0b1320') }));
    this.addChild(this._hpBg);

    this._hpFill = new ex.Actor({
      pos: ex.vec(-this._hpBarW / 2, hpY),
      width: this._hpBarW,
      height: this._hpBarH,
      anchor: ex.vec(0, 0.5),
      collisionType: ex.CollisionType.PreventCollision
    });
    this._hpFill.graphics.use(new ex.Rectangle({ width: this._hpBarW, height: this._hpBarH, color: ex.Color.fromHex('#2ecc71') }));
    this.addChild(this._hpFill);
    this.refreshHpBar();

    this.on('collisionstart', (evt) => {
      if (evt.other instanceof Player) this._touchingPlayer = true;
    });
    this.on('collisionend', (evt) => {
      if (evt.other instanceof Player) this._touchingPlayer = false;
    });
  }

  onInitialize() {
    zombieRegistry.add(this);
  }

  onPostKill() {
    zombieRegistry.delete(this);
  }

  refreshHpBar() {
    const hpFrac = clamp(this.hp / this.maxHp, 0, 1);
    this._hpFill.scale = ex.vec(hpFrac, 1);
    this._hpBg.graphics.opacity = this.hp < this.maxHp ? 1 : 0;
    this._hpFill.graphics.opacity = this.hp < this.maxHp ? 1 : 0;
  }

  takeDamage(amount) {
    if (!this._alive) return;
    this.hp -= amount;
    this.refreshHpBar();

    game.add(new DamageNumber(`-${amount}`, this.pos.clone(), ex.Color.fromHex('#ffd166')));

    if (this.hp <= 0) {
      this._alive = false;
      this.kill();
      this.onKilled?.(this);
    }
  }

  onPreUpdate(engine, delta) {
    if (!this._alive) return;

    const toPlayer = this.player.pos.sub(this.pos);
    const distance = toPlayer.size;

    let desiredVel;
    if (this.isBoss || distance < 1000) {
      desiredVel = toPlayer.normalize().scale(this.config.speed);
    } else {
      this._nextWanderTime -= delta;
      if (this._nextWanderTime <= 0) {
        this._nextWanderTime = rng.integer(500, 1400);
        this._wanderDir = ex.vec(rng.floating(-1, 1), rng.floating(-1, 1)).normalize();
        if (this._wanderDir.size === 0) this._wanderDir = ex.vec(1, 0);
      }
      desiredVel = this._wanderDir.scale(this.config.speed * 0.55);
    }

    this.vel = desiredVel;
  }
}

class Crystal extends ex.Actor {
  constructor({ pos, value, kind, onCollect, pickupType = null }) {
    super({
      pos,
      radius: 10,
      collisionType: ex.CollisionType.Passive,
      z: 50
    });
    this.collider?.useCircleCollider?.(10);
    this.value = value ?? 1;
    this.kind = kind ?? 'green';
    this.colorHex = CRYSTAL_KINDS[this.kind]?.colorHex ?? '#c77dff';
    this.onCollect = onCollect ?? null;
    this.pickupType = pickupType;
    this._base = pos.clone();
    this._t = rng.floating(0, 1000);

    this.pickupRadius = 18 + Math.min(14, (this.value - 1) * 3);
    const sprite = crystalImages[this.kind]?.toSprite?.() ?? null;
    if (sprite) {
      if (this.kind === 'boss') {
        // Fit the wide boss icon nicely without making it huge
        const targetPx = (IS_TOUCH_DEVICE ? 60 : 54) * 1.3;
        const s = Math.min(targetPx / Math.max(1, sprite.width), targetPx / Math.max(1, sprite.height));
        this.scale = ex.vec(s, s);
      } else if (this.kind === 'shieldbonus') {
        const targetPx = IS_TOUCH_DEVICE ? 74 : 66;
        const s = Math.min(targetPx / Math.max(1, sprite.width), targetPx / Math.max(1, sprite.height));
        this.scale = ex.vec(s, s);
      } else if (this.kind === 'firebonus') {
        const targetPx = IS_TOUCH_DEVICE ? 72 : 64;
        const s = Math.min(targetPx / Math.max(1, sprite.width), targetPx / Math.max(1, sprite.height));
        this.scale = ex.vec(s, s);
      } else if (this.kind === 'magnetbonus') {
        const targetPx = IS_TOUCH_DEVICE ? 74 : 66;
        const s = Math.min(targetPx / Math.max(1, sprite.width), targetPx / Math.max(1, sprite.height));
        this.scale = ex.vec(s, s);
      } else if (this.kind === 'axe1' || this.kind === 'axe2') {
        const targetPx = this.kind === 'axe2' ? (IS_TOUCH_DEVICE ? 66 : 60) : (IS_TOUCH_DEVICE ? 60 : 54);
        const s = Math.min(targetPx / Math.max(1, sprite.width), targetPx / Math.max(1, sprite.height));
        this.scale = ex.vec(s, s);
      } else if (this.kind === 'green' || this.kind === 'orange' || this.kind === 'red') {
        const baseScale = 0.178;
        const growthByKind = {
          green: 1.5,  // +50%
          orange: 2.0, // +100%
          red: 2.5     // +150%
        };
        const scaleMul = growthByKind[this.kind] ?? 1;
        const s = baseScale * scaleMul;
        this.scale = ex.vec(s, s);
      } else {
        // 30% bigger than current (again)
        this.scale = ex.vec(0.178, 0.178);
      }
      this.graphics.use(sprite);
    } else {
      this.graphics.use(new ex.Circle({ radius: this.pickupRadius, color: ex.Color.fromHex(this.colorHex) }));
    }
  }

  onInitialize() {
    crystalRegistry.add(this);
  }

  onPostKill() {
    crystalRegistry.delete(this);
  }

  onPreUpdate(_engine, delta) {
    this._t += delta;
    const bob = Math.sin(this._t / 220) * 2.5;
    const idlePos = ex.vec(this._base.x, this._base.y + bob);

    const target = player?.pos && player.hp > 0 ? player.pos.clone() : null;
    const pullRadius = typeof player?.getMagnetPullRadius === 'function' ? player.getMagnetPullRadius() : CRYSTAL_MAGNET_PULL_RADIUS;
    if (!target) {
      this.pos = idlePos;
      return;
    }

    const toPlayer = target.sub(this.pos);
    const distance = toPlayer.size;
    if (distance <= pullRadius && distance > 0) {
      const pullFactor = 1 - clamp(distance / pullRadius, 0, 1);
      const pullSpeed = CRYSTAL_MAGNET_PULL_SPEED_MIN + (CRYSTAL_MAGNET_PULL_SPEED_MAX - CRYSTAL_MAGNET_PULL_SPEED_MIN) * pullFactor;
      const step = pullSpeed * (delta / 1000);
      const nextPos = step >= distance ? target : this.pos.add(toPlayer.scale(step / distance));
      this.pos = nextPos;

      // Keep bob continuity after being pulled so the crystal does not snap back.
      this._base = ex.vec(nextPos.x, nextPos.y - bob);
      return;
    }

    this.pos = idlePos;
  }
}

class OrbitingAxe extends ex.Actor {
  constructor(player, { index, count, variant = 'axe1' }) {
    super({
      pos: ex.vec(0, 0),
      radius: AXE_HIT_RADIUS,
      collisionType: ex.CollisionType.PreventCollision,
      z: 40
    });
    this.player = player;
    this.index = index ?? 0;
    this.count = Math.max(1, count ?? 1);
    this.variant = variant;
    this._hitCooldownById = new Map();
    this._updateGraphic();
  }

  setSlot(index, count) {
    this.index = index ?? 0;
    this.count = Math.max(1, count ?? 1);
  }

  setVariant(variant) {
    const next = variant === 'axe2' ? 'axe2' : 'axe1';
    if (this.variant === next) return;
    this.variant = next;
    this._updateGraphic();
  }

  _updateGraphic() {
    const sprite = crystalImages[this.variant]?.toSprite?.() ?? null;
    if (sprite) {
      const targetPx = this.variant === 'axe2' ? 40 : 34;
      const s = Math.min(targetPx / Math.max(1, sprite.width), targetPx / Math.max(1, sprite.height));
      this.scale = ex.vec(s, s);
      this.graphics.use(sprite);
      return;
    }

    const blade = ex.Color.fromHex('#ffd166');
    const handle = ex.Color.fromHex('#8d6b3f');
    this.scale = ex.vec(1, 1);
    this.graphics.use(
      new ex.GraphicsGroup({
        members: [
          { graphic: new ex.Circle({ radius: 8, color: blade }), offset: ex.vec(0, 0) },
          { graphic: new ex.Rectangle({ width: 4, height: 14, color: handle }), offset: ex.vec(0, 0) },
          { graphic: new ex.Line({ start: ex.vec(-10, 0), end: ex.vec(10, 0), color: blade, thickness: 2 }), offset: ex.vec(0, -2) }
        ]
      })
    );
  }

  onPreUpdate(engine, delta) {
    if (!this.player || this.player.hp <= 0) {
      this.kill();
      return;
    }

    const baseAngle = Number(this.player?._axesSpin) || 0;
    const slotAngle = baseAngle + (this.index / this.count) * Math.PI * 2;
    const dir = ex.vec(Math.cos(slotAngle), Math.sin(slotAngle));
    this.pos = dir.scale(AXE_ORBIT_RADIUS);
    this.rotation = slotAngle;

    for (const [id, t] of this._hitCooldownById.entries()) {
      const next = t - delta;
      if (next <= 0) this._hitCooldownById.delete(id);
      else this._hitCooldownById.set(id, next);
    }

    const worldPos = this.player.pos.add(dir.scale(AXE_ORBIT_RADIUS));
    forEachLiveActor(zombieRegistry, (z) => {
      if (!z?._alive) return;
      const zr = z.colliderRadius ?? z.radius ?? 16;
      if (z.pos.distance(worldPos) > AXE_HIT_RADIUS + zr) return;
      const nextIn = this._hitCooldownById.get(z.id) ?? 0;
      if (nextIn > 0) return;
      z.takeDamage(AXE_DAMAGE);
      this._hitCooldownById.set(z.id, AXE_HIT_COOLDOWN_MS);
    });
  }
}

class FireAura extends ex.Actor {
  constructor(player, level = 1) {
    super({
      pos: ex.vec(0, 0),
      collisionType: ex.CollisionType.PreventCollision,
      z: -1
    });
    this.player = player;
    this.level = Math.max(1, level);
    this._t = rng.floating(0, 1000);
    this._spin = rng.floating(0, Math.PI * 2);
    this._tick = FIRE_TICK_MS;
    this._lineActor = new ex.Actor({
      pos: ex.vec(0, 0),
      collisionType: ex.CollisionType.PreventCollision,
      z: 0
    });
    this.addChild(this._lineActor);
    this.refresh();
  }

  refresh() {
    this.radius = FIRE_BASE_RADIUS + (this.level - 1) * FIRE_RADIUS_PER_LEVEL;
    this._damage = FIRE_BASE_DAMAGE + (this.level - 1) * FIRE_DAMAGE_PER_LEVEL;
    this._lineActor.graphics.use(this._buildWavyRingGraphic(this.radius));
  }

  _buildWavyRingGraphic(radius) {
    const r = Math.max(1, Math.round(radius));
    const center = ex.vec(r, r);

    const members = [
      {
        graphic: new ex.Circle({
          radius: r,
          color: new ex.Color(0, 0, 0, 0),
          strokeColor: new ex.Color(0, 0, 0, 0),
          lineWidth: 0
        }),
        offset: ex.vec(0, 0)
      },
    ];

    const segmentCount = 64;
    const ringBase = r * 0.82;
    const amplitude = Math.max(2, r * 0.045);
    const cycles = 24;
    const thickness = 1.8 + Math.min(1.2, this.level * 0.24);
    const color = new ex.Color(255, 128, 52, 0.55);
    let prev = null;
    for (let i = 0; i <= segmentCount; i++) {
      const t = i / segmentCount;
      const angle = t * Math.PI * 2;
      const localR = ringBase + Math.sin(angle * cycles) * amplitude;
      const p = ex.vec(center.x + Math.cos(angle) * localR, center.y + Math.sin(angle) * localR);
      if (prev) {
        members.push({
          graphic: new ex.Line({ start: prev, end: p, color, thickness }),
          offset: ex.vec(0, 0)
        });
      }
      prev = p;
    }

    return new ex.GraphicsGroup({ members });
  }

  setLevel(level) {
    this.level = Math.max(1, level);
    this.refresh();
  }

  onPreUpdate(engine, delta) {
    if (!this.player || this.player.hp <= 0) {
      this.kill();
      return;
    }

    this.pos = ex.vec(0, 0);
    this._t += delta;
    const dt = delta / 1000;
    this._spin = (this._spin + dt * (0.95 + this.level * 0.04)) % (Math.PI * 2);
    const pulse = 1 + Math.sin(this._t / 180) * 0.035;
    this._lineActor.rotation = this._spin;
    this._lineActor.scale = ex.vec(pulse, pulse);
    this._lineActor.graphics.opacity = 0.9 + Math.sin(this._t / 170) * 0.08;

    this._tick -= delta;
    if (this._tick > 0) return;
    this._tick += FIRE_TICK_MS;

    const center = this.player.pos;
    forEachLiveActor(zombieRegistry, (z) => {
      if (!z?._alive) return;
      if (z.pos.distance(center) <= this.radius + (z.colliderRadius ?? z.radius ?? 16)) {
        z.takeDamage(this._damage);
      }
    });
  }
}

class MagnetAura extends ex.Actor {
  constructor(player) {
    super({
      pos: ex.vec(0, 0),
      collisionType: ex.CollisionType.PreventCollision,
      z: -3
    });
    this.player = player;
    this._t = rng.floating(0, 1000);
    this._wavePhase = rng.floating(0, 1);
    this.radius = typeof player?.getMagnetPullRadius === 'function' ? player.getMagnetPullRadius() : CRYSTAL_MAGNET_PULL_RADIUS;
    this._waveA = new ex.Actor({
      pos: ex.vec(0, 0),
      collisionType: ex.CollisionType.PreventCollision,
      z: 0
    });
    this._waveB = new ex.Actor({
      pos: ex.vec(0, 0),
      collisionType: ex.CollisionType.PreventCollision,
      z: 0
    });
    this.addChild(this._waveA);
    this.addChild(this._waveB);
    this._rebuildWaveGraphics();
  }

  _rebuildWaveGraphics() {
    const ringGraphic = new ex.Circle({
      radius: this.radius,
      color: new ex.Color(0, 0, 0, 0),
      strokeColor: new ex.Color(120, 220, 255, 0.7),
      lineWidth: 2
    });
    this._waveA.graphics.use(ringGraphic);
    this._waveB.graphics.use(ringGraphic.clone());
  }

  _setWaveState(actor, phase) {
    const t = ((phase % 1) + 1) % 1;
    const scale = 0.28 + t * 0.72;
    actor.scale = ex.vec(scale, scale);
    actor.graphics.opacity = 0.38 * (1 - t) + 0.03;
  }

  setRadius(radius) {
    const next = Math.max(1, Math.round(radius));
    if (this.radius === next) return;
    this.radius = next;
    this._rebuildWaveGraphics();
  }

  onPreUpdate(_engine, delta) {
    if (!this.player) return;
    this.pos = ex.vec(0, 0);
    this._t += delta;
    this._wavePhase = (this._wavePhase + (delta / 1000) * 0.58) % 1;
    const alive = this.player.hp > 0;
    this.graphics.visible = alive;
    if (!alive) return;
    this._setWaveState(this._waveA, this._wavePhase);
    this._setWaveState(this._waveB, this._wavePhase + 0.5);
    this.graphics.opacity = 0.92 + Math.sin(this._t / 260) * 0.04;
  }
}

class Player extends ex.Actor {
  constructor() {
    super({
      pos: ex.vec(WORLD_SIZE / 2, WORLD_SIZE / 2),
      radius: PLAYER_COLLIDER_RADIUS,
      collisionType: ex.CollisionType.Active
    });
    this.collider?.useCircleCollider?.(PLAYER_COLLIDER_RADIUS);
    this.hp = PLAYER_MAX_HP;
    this._fireCooldown = 0;
    this._invuln = 0;
    this.weaponLevel = 1;
    this.weaponPoints = 0;
    this.nextUpgradeAt = 6;
    this.bossBonusLevel = 0;
    this.axeBonusCount = 0;
    this.magnetBonusLevel = 0;

    this.shieldCharges = 0;
    this._shieldT = rng.floating(0, 1000);
    this._axes = [];
    this._axesSpin = rng.floating(0, Math.PI * 2);
    this._fireAura = null;
    this._magnetAura = null;
    this._touchingZombies = new Set();
    this._contactCooldownById = new Map();

    this.graphics.use(new ex.Circle({ radius: PLAYER_RADIUS, color: ex.Color.fromHex('#5aa9ff') }));

    this._magnetAura = new MagnetAura(this);
    this.addChild(this._magnetAura);

    this._shieldRing = new ex.Actor({
      pos: ex.vec(0, 0),
      collisionType: ex.CollisionType.PreventCollision,
      z: 5
    });
    this._shieldRing.graphics.use(
      new ex.Circle({
        radius: PLAYER_RADIUS + 14,
        color: ex.Color.Transparent,
        strokeColor: new ex.Color(0, 217, 255, 0.65),
        lineWidth: 3
      })
    );
    this._shieldRing.graphics.visible = false;
    this.addChild(this._shieldRing);

    this.on('collisionstart', (evt) => {
      const other = evt.other;
      if (other instanceof Crystal) {
        this.collectCrystal(other);
      }
      if (other instanceof Zombie) {
        this._touchingZombies.add(other);
      }
    });

    this.on('collisionend', (evt) => {
      const other = evt.other;
      if (other instanceof Zombie) {
        this._touchingZombies.delete(other);
      }
    });
  }

  weaponDamage() {
    return BASE_BULLET_DAMAGE + (this.weaponLevel - 1) * 4;
  }

  fireCooldownMs() {
    return Math.max(55, BASE_FIRE_COOLDOWN_MS - (this.weaponLevel - 1) * 10);
  }

  addWeaponPoints(points) {
    this.weaponPoints += points;
    while (this.weaponPoints >= this.nextUpgradeAt) {
      this.weaponPoints -= this.nextUpgradeAt;
      this.weaponLevel += 1;
      this.nextUpgradeAt = Math.floor(this.nextUpgradeAt * 1.35 + 2);
      game.add(new DamageNumber(`UPGRADE! Lv ${this.weaponLevel}`, this.pos.clone(), ex.Color.fromHex('#9bffb0')));
    }
  }

  collectCrystal(crystal) {
    if (!crystal || crystal.isKilled()) return;

    const rawValue = Number(crystal?.value ?? 1);
    const value = Number.isFinite(rawValue) ? rawValue : 0;
    const colorHex = crystal?.colorHex ?? '#c77dff';
    const collectPos = crystal.pos.clone();
    const onCollect = typeof crystal?.onCollect === 'function' ? crystal.onCollect : null;

    // Mark consumed before callbacks to avoid recursive self-collection (e.g. magnet bonus).
    crystal.kill();

    if (value > 0) {
      score += value;
      this.addWeaponPoints(value);
    }
    if (onCollect) onCollect(this, crystal);
    if (value > 0) game.add(new DamageNumber(`+${value}`, collectPos, ex.Color.fromHex(colorHex)));
  }

  getMagnetPullRadius() {
    return CRYSTAL_MAGNET_PULL_RADIUS + this.magnetBonusLevel * MAGNET_RADIUS_PER_BONUS;
  }

  collectAllCrystals() {
    const crystals = Array.from(crystalRegistry);
    for (const c of crystals) {
      if (!c || c.isKilled()) continue;
      this.collectCrystal(c);
    }
  }

  axeDropKindForNextBonus() {
    const next = (this.axeBonusCount ?? 0) + 1;
    return next >= 3 ? 'axe2' : 'axe1';
  }

  currentAxeVisualKind() {
    return (this.axeBonusCount ?? 0) >= 3 ? 'axe2' : 'axe1';
  }

  applyBossBonus(level, forcedKey = null) {
    this.bossBonusLevel += 1;
    const key = BONUS_KEYS.includes(forcedKey) ? forcedKey : BONUS_KEYS[rng.integer(0, BONUS_KEYS.length - 1)];

    if (key === 'shield') {
      this.shieldCharges += SHIELD_CHARGES_PER_BONUS;
      game.add(new DamageNumber(`BONUS: SHIELD`, this.pos.clone(), ex.Color.fromHex('#00d9ff')));
    } else if (key === 'axes') {
      this.axeBonusCount += 1;
      const variant = this.currentAxeVisualKind();

      if (this._axes.length < MAX_AXES) {
        const axe = new OrbitingAxe(this, { index: this._axes.length, count: this._axes.length + 1, variant });
        this._axes.push(axe);
        this.addChild(axe);
      }

      for (let i = 0; i < this._axes.length; i++) {
        this._axes[i].setSlot(i, this._axes.length);
        this._axes[i].setVariant(variant);
      }

      game.add(new DamageNumber(`BONUS: AXES`, this.pos.clone(), ex.Color.fromHex('#00d9ff')));
    } else if (key === 'fire') {
      if (!this._fireAura || this._fireAura.isKilled()) {
        this._fireAura = new FireAura(this, 1);
        this.addChild(this._fireAura);
      } else {
        this._fireAura.setLevel((this._fireAura.level ?? 1) + 1);
      }
      game.add(new DamageNumber(`BONUS: FIRE`, this.pos.clone(), ex.Color.fromHex('#00d9ff')));
    } else if (key === 'magnet') {
      this.magnetBonusLevel += 1;
      this._magnetAura?.setRadius(this.getMagnetPullRadius());
      game.add(new DamageNumber(`BONUS: MAGNET +R`, this.pos.clone(), ex.Color.fromHex('#69c5ff')));
      this.collectAllCrystals();
    }

    game.add(new DamageNumber(`Lv ${level} cleared`, this.pos.clone().add(ex.vec(0, -18)), ex.Color.fromHex('#00d9ff')));
  }

  onPreUpdate(engine, delta) {
    if (this.hp <= 0) {
      this.vel = ex.vec(0, 0);
      return;
    }

    this._shieldT += delta;
    this._axesSpin = (this._axesSpin + (AXE_ANGULAR_SPEED * delta) / 1000) % (Math.PI * 2);
    const hasShield = this.shieldCharges > 0;
    if (this._shieldRing) {
      this._shieldRing.graphics.visible = hasShield;
      if (hasShield) this._shieldRing.graphics.opacity = 0.5 + Math.sin(this._shieldT / 140) * 0.18;
    }

    // Reliable pickup (works even if collision events don't fire on some platforms)
    forEachLiveActor(crystalRegistry, (c) => {
      const pr = c.pickupRadius ?? 10;
      if (c.pos.distance(this.pos) <= PLAYER_COLLIDER_RADIUS + pr + 2) {
        this.collectCrystal(c);
      }
    });

    const keyboard = engine.input.keyboard;
    const pointerDown = pointerIsDown(engine);
    joystick?.update(engine);

    // Contact damage (reliable + per-enemy cooldown)
    const touching = new Set();
    for (const z of this._touchingZombies) {
      if (!z?._alive || !isPlayerTouchingZombie(this, z)) {
        this._touchingZombies.delete(z);
        continue;
      }
      touching.add(z);
    }
    forEachLiveActor(zombieRegistry, (z) => {
      if (!z?._alive) return;
      if (isPlayerTouchingZombie(this, z)) touching.add(z);
    });

    const touchingIds = new Set();
    for (const z of touching) {
      if (!z?._alive) continue;
      touchingIds.add(z.id);
    }

    const toDelete = [];
    for (const id of this._contactCooldownById.keys()) {
      if (!touchingIds.has(id)) toDelete.push(id);
    }
    for (const id of toDelete) this._contactCooldownById.delete(id);

    for (const z of touching) {
      if (!z?._alive) continue;
      const dmg = Number(z?.config?.contactDamage ?? 0);
      if (!Number.isFinite(dmg) || dmg <= 0) continue;
      const nextIn = (this._contactCooldownById.get(z.id) ?? 0) - delta;
      if (nextIn <= 0) {
        this.takeContactDamage(dmg, z.pos.clone());
        this._contactCooldownById.set(z.id, ENEMY_HIT_INTERVAL_MS);
      } else {
        this._contactCooldownById.set(z.id, nextIn);
      }
    }

    const wasd = ex.vec(
      (keyboard.isHeld(ex.Keys.D) ? 1 : 0) - (keyboard.isHeld(ex.Keys.A) ? 1 : 0),
      (keyboard.isHeld(ex.Keys.S) ? 1 : 0) - (keyboard.isHeld(ex.Keys.W) ? 1 : 0)
    );
    const wasdDir = wasd.size > 0 ? wasd.normalize() : ex.vec(0, 0);

    const mouseTarget = pointerWorldPos(engine);
    const radius = PLAYER_COLLIDER_RADIUS;
    const clampedTarget = mouseTarget
      ? ex.vec(
          clamp(mouseTarget.x, radius, WORLD_SIZE - radius),
          clamp(mouseTarget.y, radius, WORLD_SIZE - radius)
        )
      : null;

    let mouseDir = ex.vec(0, 0);
    if (!IS_TOUCH_DEVICE && pointerDown && clampedTarget) {
      const toTarget = clampedTarget.sub(this.pos);
      mouseDir = toTarget.size > 14 ? toTarget.normalize() : ex.vec(0, 0);
    }

    const joyDir = IS_TOUCH_DEVICE && joystick ? joystick.dir : ex.vec(0, 0);
    const moveDir = wasdDir.add(mouseDir).add(joyDir);
    this.vel = moveDir.size > 0 ? moveDir.normalize().scale(PLAYER_SPEED) : ex.vec(0, 0);

    this._fireCooldown = Math.max(0, this._fireCooldown - delta);
    this._invuln = Math.max(0, this._invuln - delta);

    if (this._invuln > 0) {
      const t = Math.floor(this._invuln / 60) % 2;
      this.graphics.opacity = t ? 0.35 : 1;
    } else {
      this.graphics.opacity = 1;
    }

    const manualShoot = keyboard.wasPressed(ex.Keys.Space) || keyboard.wasPressed(ex.Keys.Enter);
    const canShoot = this._fireCooldown === 0;

    // Auto-shoot: if no manual input, shoot nearest zombie within range
    let autoTarget = null;
    let bestDist = Infinity;
    if (!manualShoot) {
      forEachLiveActor(zombieRegistry, (z) => {
        if (!z?._alive) return;
        const d = z.pos.distance(this.pos);
        if (d < bestDist) {
          bestDist = d;
          autoTarget = z;
        }
      });
      if (bestDist > AUTO_SHOOT_RANGE) autoTarget = null;
    }

    if ((manualShoot || autoTarget) && canShoot) {
      this._fireCooldown = this.fireCooldownMs();

      const target = manualShoot
        ? (pointerWorldPos(engine) ?? this.pos.add(ex.vec(1, 0)))
        : autoTarget.pos.clone();
      const aim = target.sub(this.pos);
      const aimDir = aim.size > 0 ? aim.normalize() : ex.vec(1, 0);

      const bulletPos = this.pos.add(aimDir.scale(26));
      const bulletVel = aimDir.scale(BULLET_SPEED);
      engine.currentScene.add(new Bullet({ pos: bulletPos, vel: bulletVel, damage: this.weaponDamage() }));
    }
  }

  onPostUpdate() {
    const radius = PLAYER_COLLIDER_RADIUS;
    const clampedX = clamp(this.pos.x, radius, WORLD_SIZE - radius);
    const clampedY = clamp(this.pos.y, radius, WORLD_SIZE - radius);
    if (clampedX !== this.pos.x) this.vel = ex.vec(0, this.vel.y);
    if (clampedY !== this.pos.y) this.vel = ex.vec(this.vel.x, 0);
    this.pos = ex.vec(clampedX, clampedY);
  }

  takeDamage(amount, fromWorldPos) {
    if (this._invuln > 0) return;
    if (this.shieldCharges > 0) {
      this.shieldCharges -= 1;
      this._invuln = 180;
      game.add(new DamageNumber(`SHIELD`, this.pos.clone(), ex.Color.fromHex('#00d9ff')));
      return;
    }
    this._invuln = 750;
    this.hp = Math.max(0, this.hp - amount);

    game.add(new DamageNumber(`-${amount}`, this.pos.clone(), ex.Color.fromHex('#ff6b6b')));

    if (fromWorldPos) {
      const knockDir = this.pos.sub(fromWorldPos);
      if (knockDir.size > 0) this.vel = this.vel.add(knockDir.normalize().scale(220));
    }

    if (this.hp <= 0) {
      // handled by scene loop
    }
  }

  // Enemy contact damage: ticks are already rate-limited per-enemy, so do not use invulnerability here
  takeContactDamage(amount, fromWorldPos) {
    if (this.shieldCharges > 0) {
      this.shieldCharges -= 1;
      game.add(new DamageNumber(`SHIELD`, this.pos.clone(), ex.Color.fromHex('#00d9ff')));
      return;
    }
    this.hp = Math.max(0, this.hp - amount);
    game.add(new DamageNumber(`-${amount}`, this.pos.clone(), ex.Color.fromHex('#ff6b6b')));

    if (fromWorldPos) {
      const knockDir = this.pos.sub(fromWorldPos);
      if (knockDir.size > 0) this.vel = this.vel.add(knockDir.normalize().scale(160));
    }
  }
}

function spawnCrystal(scene, worldPos, { value = 1, kind = 'green', onCollect = null, pickupType = null } = {}) {
  const margin = 18;
  const p = ex.vec(
    clamp(worldPos.x, margin, WORLD_SIZE - margin),
    clamp(worldPos.y, margin, WORLD_SIZE - margin)
  );
  scene.add(new Crystal({ pos: p, value, kind, onCollect, pickupType }));
}

function crystalDropForEnemy(cfg) {
  switch (cfg?.key) {
    case 'runner':
      return { value: 2, kind: 'orange' };
    case 'brute':
      return { value: 4, kind: 'red' };
    case 'grunt':
    default:
      return { value: 1, kind: 'green' };
  }
}

function bossCrystalDropForLevel(level, player, bonusKey) {
  const value = 8 + level * 2;
  if (bonusKey === 'axes') {
    const kind = typeof player?.axeDropKindForNextBonus === 'function' ? player.axeDropKindForNextBonus() : 'axe1';
    return { value, kind };
  }
  if (bonusKey === 'shield') {
    return { value, kind: 'shieldbonus' };
  }
  if (bonusKey === 'fire') {
    return { value, kind: 'firebonus' };
  }
  if (bonusKey === 'magnet') {
    return { value, kind: 'magnetbonus' };
  }
  return { value, kind: 'boss' };
}

function hasWorldMagnetPickup(scene) {
  for (const crystal of crystalRegistry) {
    if (!crystal || crystal.isKilled()) continue;
    if (crystal.pickupType === 'world-magnet') return true;
  }
  return false;
}

function spawnWorldMagnetPickup(scene, player) {
  let p = randomWorldPos();
  let attempts = 0;
  while (p.distance(player.pos) < WORLD_MAGNET_MIN_PLAYER_DISTANCE && attempts < 20) {
    p = randomWorldPos();
    attempts++;
  }

  spawnCrystal(scene, p, {
    value: 0,
    kind: 'magnetbonus',
    pickupType: 'world-magnet',
    onCollect: (collector) => {
      collector.collectAllCrystals();
      game.add(new DamageNumber('MAGNET WAVE', collector.pos.clone(), ex.Color.fromHex('#69c5ff')));
    }
  });
}

function createZombie(scene, player) {
  const cfg = pickEnemyTypeForLevel(player.weaponLevel);
  return new Zombie(player, {
    config: cfg,
    onKilled: (z) => {
      const drop = crystalDropForEnemy(cfg);
      spawnCrystal(scene, z.pos.clone(), drop);
    }
  });
}

function spawnBoss(scene, player, level) {
  const cfg = bossConfigForLevel(level);
  const bonusKey = BONUS_KEYS[rng.integer(0, BONUS_KEYS.length - 1)];
  const drop = bossCrystalDropForLevel(level, player, bonusKey);
  const boss = new Zombie(player, {
    config: cfg,
    isBoss: true,
    onKilled: (z) => {
      spawnCrystal(scene, z.pos.clone(), { ...drop, onCollect: (p) => p.applyBossBonus(level, bonusKey) });
    }
  });

  // Spawn away from player
  let p = randomWorldPos();
  let attempts = 0;
  while (p.distance(player.pos) < 900 && attempts < 16) {
    p = randomWorldPos();
    attempts++;
  }
  boss.pos = p;
  scene.add(boss);
  game.add(new DamageNumber(`BOSS LV ${level}`, boss.pos.clone(), ex.Color.fromHex('#00d9ff')));
  return boss;
}

function despawnOneNonBossZombie(scene, player) {
  let chosen = null;
  let best = -1;
  forEachLiveActor(zombieRegistry, (z) => {
    if (z.isBoss) return;
    const d = z.pos.distance(player.pos);
    if (d > best) {
      best = d;
      chosen = z;
    }
  });

  if (!chosen) return false;

  chosen.kill();
  return true;
}

function addWorldBounds(scene) {
  const thickness = WALL_THICKNESS;
  const makeWall = (x, y, w, h) => {
    const wall = new ex.Actor({
      pos: ex.vec(x, y),
      width: w,
      height: h,
      anchor: ex.vec(0, 0),
      collisionType: ex.CollisionType.Fixed
    });
    wall.addTag('worldwall');
    wall.graphics.visible = false;
    return wall;
  };

  // Surround the world (0..WORLD_SIZE) with fixed walls outside the playable area
  scene.add(makeWall(-thickness, -thickness, WORLD_SIZE + thickness * 2, thickness)); // top
  scene.add(makeWall(-thickness, WORLD_SIZE, WORLD_SIZE + thickness * 2, thickness)); // bottom
  scene.add(makeWall(-thickness, -thickness, thickness, WORLD_SIZE + thickness * 2)); // left
  scene.add(makeWall(WORLD_SIZE, -thickness, thickness, WORLD_SIZE + thickness * 2)); // right
}

function addGround(scene) {
  // Build the ground in safe tiles to avoid huge internal canvases on mobile GPUs.
  const tileSize = SAFE_GRAPHIC_TILE_SIZE;
  const step = 100;
  const fillColor = ex.Color.fromHex('#0c0f14');
  const gridColor = ex.Color.fromHex('#1a6f93');

  for (let tileY = 0; tileY < WORLD_SIZE; tileY += tileSize) {
    const tileH = Math.min(tileSize, WORLD_SIZE - tileY);
    for (let tileX = 0; tileX < WORLD_SIZE; tileX += tileSize) {
      const tileW = Math.min(tileSize, WORLD_SIZE - tileX);
      const tile = new ex.Actor({
        pos: ex.vec(tileX, tileY),
        width: tileW,
        height: tileH,
        anchor: ex.vec(0, 0),
        collisionType: ex.CollisionType.PreventCollision,
        z: -100
      });

      const tileRight = tileX + tileW;
      const tileBottom = tileY + tileH;
      const members = [
        {
          graphic: new ex.Rectangle({ width: tileW, height: tileH, color: fillColor }),
          offset: ex.vec(tileW / 2, tileH / 2)
        }
      ];

      const firstGridX = Math.ceil(tileX / step) * step;
      for (let worldX = firstGridX; worldX <= tileRight; worldX += step) {
        if (worldX === tileX && tileX > 0) continue;
        if (worldX === tileRight && tileRight < WORLD_SIZE) continue;
        members.push({
          graphic: new ex.Line({ start: ex.vec(0, 0), end: ex.vec(0, tileH), color: gridColor, thickness: 1 }),
          offset: ex.vec(worldX - tileX, 0)
        });
      }

      const firstGridY = Math.ceil(tileY / step) * step;
      for (let worldY = firstGridY; worldY <= tileBottom; worldY += step) {
        if (worldY === tileY && tileY > 0) continue;
        if (worldY === tileBottom && tileBottom < WORLD_SIZE) continue;
        members.push({
          graphic: new ex.Line({ start: ex.vec(0, 0), end: ex.vec(tileW, 0), color: gridColor, thickness: 1 }),
          offset: ex.vec(0, worldY - tileY)
        });
      }

      tile.graphics.use(new ex.GraphicsGroup({ members }));
      scene.add(tile);
    }
  }
}

function addWorldBorderVisual(scene) {
  const color = ex.Color.fromHex('#063b4f');
  const thickness = 10;
  const tileSize = SAFE_GRAPHIC_TILE_SIZE;
  const addRect = (x, y, w, h) => {
    const part = new ex.Actor({
      pos: ex.vec(x, y),
      width: w,
      height: h,
      anchor: ex.vec(0, 0),
      collisionType: ex.CollisionType.PreventCollision,
      z: -90
    });
    part.graphics.use(new ex.Rectangle({ width: w, height: h, color }));
    scene.add(part);
  };

  for (let x = 0; x < WORLD_SIZE; x += tileSize) {
    const w = Math.min(tileSize, WORLD_SIZE - x);
    addRect(x, 0, w, thickness);
    addRect(x, WORLD_SIZE - thickness, w, thickness);
  }

  for (let y = 0; y < WORLD_SIZE; y += tileSize) {
    const h = Math.min(tileSize, WORLD_SIZE - y);
    addRect(0, y, thickness, h);
    addRect(WORLD_SIZE - thickness, y, thickness, h);
  }
}

function clampCameraToWorld(scene) {
  const cam = scene.camera;
  const bounds = worldRect();
  const halfW = cam.viewport.width / 2;
  const halfH = cam.viewport.height / 2;
  const clamped = clampVecToRect(cam.pos, {
    left: bounds.left + halfW,
    right: bounds.right - halfW,
    top: bounds.top + halfH,
    bottom: bounds.bottom - halfH
  });
  cam.pos = clamped;
}

const scene = new ex.Scene();
game.add('main', scene);
game.goToScene('main');

let player;
let hud;
let gameOverLabel;
let score = 0;
let spawnTimer = 0;
let worldMagnetTimer = 0;
let nextWorldMagnetAt = WORLD_MAGNET_SPAWN_MIN_MS;
let gameOver = false;
let joystick;
let bossQueue = [];
let bossAlive = false;
let lastWeaponLevel = 1;

function showGameOverUi(show) {
  if (typeof document === 'undefined') return;
  const root = document.getElementById('game-over-ui');
  if (!root) return;
  root.classList.toggle('is-visible', Boolean(show));
  root.setAttribute('aria-hidden', show ? 'false' : 'true');
}

function setupGameOverUi() {
  if (typeof document === 'undefined') return;
  const btn = document.getElementById('restart-game-btn');
  if (!btn || btn.dataset.bound === 'true') return;
  btn.dataset.bound = 'true';
  btn.addEventListener('click', () => window.location.reload());
}

scene.onInitialize = (engine) => {
  addGround(scene);
  addWorldBounds(scene);
  joystick = makeVirtualJoystick(scene);
  if (IS_TOUCH_DEVICE) {
    for (const id of [0, 1]) {
      const p = pointerAt(engine, id);
      p?.on?.('down', (ev) => joystick.handleDown(engine, ev));
      p?.on?.('up', (ev) => joystick.handleUp(ev));
      p?.on?.('cancel', (ev) => joystick.handleUp(ev));
    }
  }

  player = new Player();
  scene.add(player);
  worldMagnetTimer = 0;
  nextWorldMagnetAt = rng.integer(WORLD_MAGNET_SPAWN_MIN_MS, WORLD_MAGNET_SPAWN_MAX_MS);

  // Camera follow
  scene.camera.strategy.lockToActor(player);
  scene.camera.zoom = IS_TOUCH_DEVICE ? 0.5 : 1;

  hud = new HudOverlay();
  scene.add(hud);
  scene.add(new MiniMapOverlay());

  gameOverLabel = new ex.Label({
    text: '',
    pos: ex.vec(0, 0),
    coordPlane: ex.CoordPlane.Screen,
    z: 7000,
    color: ex.Color.White,
    font: new ex.Font({
      family: 'system-ui',
      size: 22,
      unit: ex.FontUnit.Px,
      bold: true
    })
  });
  gameOverLabel.anchor = ex.vec(0.5, 0.5);
  gameOverLabel.graphics.visible = false;
  scene.add(gameOverLabel);

  setupGameOverUi();
  showGameOverUi(false);

  for (let i = 0; i < 20; i++) {
    scene.add(createZombie(scene, player));
  }
};

scene.onPreUpdate = (engine, delta) => {
  clampCameraToWorld(scene);

  // Queue bosses when player levels up
  if (player.weaponLevel > lastWeaponLevel) {
    for (let lvl = lastWeaponLevel + 1; lvl <= player.weaponLevel; lvl++) {
      bossQueue.push(lvl);
    }
    lastWeaponLevel = player.weaponLevel;
  }

  const maxEnemies = maxEnemiesForLevel(player.weaponLevel);
  let zombiesAlive = 0;
  bossAlive = false;
  forEachLiveActor(zombieRegistry, (z) => {
    zombiesAlive += 1;
    if (z.isBoss) bossAlive = true;
  });

  // If no boss alive, spawn next boss for queued level
  if (!gameOver && !bossAlive && bossQueue.length > 0) {
    if (zombiesAlive >= maxEnemies) {
      const removed = despawnOneNonBossZombie(scene, player);
      if (removed) zombiesAlive--;
    }
    if (zombiesAlive < maxEnemies) {
      const lvl = bossQueue.shift();
      spawnBoss(scene, player, lvl);
      zombiesAlive++;
      bossAlive = true;
    }
  }

  spawnTimer += delta;
  const spawnEvery = spawnIntervalForLevel(player.weaponLevel);
  if (!gameOver && zombiesAlive < maxEnemies && spawnTimer >= spawnEvery) {
    const spawnsWanted = Math.floor(spawnTimer / spawnEvery);
    const spawnsAllowed = Math.min(spawnsWanted, maxEnemies - zombiesAlive, maxSpawnsPerUpdate());
    spawnTimer -= spawnsAllowed * spawnEvery;

    for (let i = 0; i < spawnsAllowed; i++) {
      const z = createZombie(scene, player);

      // Spawn away from player
      let p = randomWorldPos();
      let attempts = 0;
      while (p.distance(player.pos) < 600 && attempts < 12) {
        p = randomWorldPos();
        attempts++;
      }
      z.pos = p;
      scene.add(z);
      zombiesAlive++;
    }
  }

  if (!gameOver && player.hp > 0) {
    worldMagnetTimer += delta;
    if (worldMagnetTimer >= nextWorldMagnetAt) {
      worldMagnetTimer = 0;
      nextWorldMagnetAt = rng.integer(WORLD_MAGNET_SPAWN_MIN_MS, WORLD_MAGNET_SPAWN_MAX_MS);
      if (!hasWorldMagnetPickup(scene)) {
        spawnWorldMagnetPickup(scene, player);
      }
    }
  }

  if (!gameOver && player.hp > 0) {
    if (gameOverLabel) gameOverLabel.graphics.visible = false;
    showGameOverUi(false);
  } else {
    if (!gameOver) {
      gameOver = true;
      const cameraStrategy = engine.currentScene.camera.strategy;
      if (typeof cameraStrategy?.clearAllStrategies === 'function') {
        cameraStrategy.clearAllStrategies();
      } else if (typeof cameraStrategy?.clearAll === 'function') {
        cameraStrategy.clearAll();
      }
      player.vel = ex.vec(0, 0);
      player.graphics.opacity = 0.25;
    }
    const { w, h } = screenSize(engine);
    if (gameOverLabel) {
      gameOverLabel.pos = ex.vec(Math.round(w / 2), Math.round(h / 2) - 28);
      gameOverLabel.text = `YOU DIED | Score: ${score}`;
      gameOverLabel.graphics.visible = true;
    }
    showGameOverUi(true);
  }
};

function waitForStartButton() {
  if (typeof document === 'undefined') return Promise.resolve();
  const screen = document.getElementById('start-screen');
  const btn = document.getElementById('start-game-btn');
  if (!screen || !btn) return Promise.resolve();

  return new Promise((resolve) => {
    let started = false;
    const start = () => {
      if (started) return;
      started = true;
      btn.setAttribute('disabled', 'true');
      btn.textContent = 'Loading...';
      window.removeEventListener('keydown', onKeyDown);
      resolve();
    };
    const onKeyDown = (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        start();
      }
    };

    btn.addEventListener('click', start, { once: true });
    window.addEventListener('keydown', onKeyDown);
  });
}

function hideStartScreen() {
  if (typeof document === 'undefined') return;
  const screen = document.getElementById('start-screen');
  if (!screen) return;
  screen.classList.add('is-hidden');
}

(async () => {
  await waitForStartButton();
  await game.start(loader);
  hideStartScreen();
})();


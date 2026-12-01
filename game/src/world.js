// The fen: a square of marsh with a stone beacon at its centre. Every tile knows how deep into the
// basin it sits, 0 at the beacon and 1 at the original shoreline, so the water can rise smoothly
// across the map by raising the land fraction rather than rebuilding anything. Resource nodes are
// placed on the dry ground at the start of a run; the renderer gives each kind its own silhouette.

import { RESOURCE, WORLD } from './config.js';
import { createNoise, createRandom, range } from './random.js';

/** Tile kinds, in drawing order from the deepest water out. */
export const TILE_WATER = 0;
export const TILE_MUD = 1;
export const TILE_MIRE = 2;
export const TILE_MOSS = 3;

export const NODE_KINDS = ['reed', 'resin', 'flint', 'berry'];

export function createWorld(seed) {
  const random = createRandom(seed);
  const shoreNoise = createNoise(seed ^ 0x51ed270b);
  const detailNoise = createNoise(seed ^ 0x1b873593);
  const cols = WORLD.cols;
  const rows = WORLD.rows;
  const tile = WORLD.tile;
  const width = WORLD.width;
  const height = WORLD.height;
  const centreX = width / 2;
  const centreY = height / 2;
  const depth = new Float32Array(cols * rows);
  const tiles = new Uint8Array(cols * rows);
  const shore = new Float32Array(360);

  // A wobbled shoreline: six slow lobes around the basin, so the water line is never a circle.
  function shorelineAt(angle) {
    const lobes = shoreNoise(angle * 2.4 + 40) - 0.5;
    const fine = detailNoise(angle * 9.1 + 7) - 0.5;
    return WORLD.landRadius * (1 + lobes * 0.16 + fine * 0.05);
  }

  for (let i = 0; i < 360; i += 1) shore[i] = shorelineAt((i / 360) * Math.PI * 2);

  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const x = col * tile + tile / 2;
      const y = row * tile + tile / 2;
      const dx = x - centreX;
      const dy = y - centreY;
      const distance = Math.hypot(dx, dy);
      const shore = shorelineAt(Math.atan2(dy, dx));
      const d = Math.min(1.4, distance / Math.max(1, shore));
      const index = row * cols + col;
      depth[index] = d;
      tiles[index] = d > 1.02 ? TILE_WATER : d > 0.9 ? TILE_MUD : d > 0.55 ? TILE_MIRE : TILE_MOSS;
    }
  }

  const world = {
    seed,
    cols,
    rows,
    tile,
    width,
    height,
    centreX,
    centreY,
    depth,
    tiles,
    shore,
    /** 1 is the original shoreline; the water takes a ring off this each night. */
    landFrac: 1,
    waterTime: 0,
    resources: [],
    decorations: [],
    beacon: { x: centreX, y: centreY, lit: false, glow: 0 },
  };

  // Scenery draws from its own streams. Resource placement keeps the original sequence, so the
  // seeding of the map (and every route tuned to it) does not move when the scenery changes.
  buildDecorations(world, createRandom(seed ^ 0x2f9a3c11));
  buildDeadTrees(world, createRandom(seed ^ 0x9e3779b9));
  scatterResources(world, random);
  return world;
}

/** Tufts, stumps, stones and lilies: the small silhouettes that make the marsh read as a place. */
function buildDecorations(world, random) {
  const kinds = ['tuft', 'tuft', 'tuft', 'grass', 'stump', 'stone', 'lily', 'reedbed', 'pebble', 'pebble', 'crack'];
  for (let i = 0; i < 980; i += 1) {
    const angle = random() * Math.PI * 2;
    const distance = Math.sqrt(random()) * WORLD.landRadius * 1.06;
    const x = world.centreX + Math.cos(angle) * distance;
    const y = world.centreY + Math.sin(angle) * distance;
    const kind = kinds[Math.floor(random() * kinds.length) % kinds.length];
    world.decorations.push({
      kind,
      x,
      y,
      size: range(random, 11, 26),
      rot: range(random, -0.5, 0.5),
      tone: random(),
    });
  }
}

/** Drowned trees: the fen's landmarks, tall enough to read at a glance and to break the horizon. */
function buildDeadTrees(world, random) {
  for (let i = 0; i < 34; i += 1) {
    const angle = random() * Math.PI * 2;
    const distance = 150 + Math.sqrt(random()) * (WORLD.landRadius * 0.98 - 150);
    world.decorations.push({
      kind: 'deadTree',
      x: world.centreX + Math.cos(angle) * distance,
      y: world.centreY + Math.sin(angle) * distance,
      size: range(random, 46, 82),
      rot: range(random, -0.14, 0.14),
      tone: random(),
    });
  }
}

/** The four gathered things, spread over the dry part of the basin and kept off the beacon. */
function scatterResources(world, random) {
  world.resources = [];
  for (const kind of NODE_KINDS) {
    const spec = RESOURCE[kind];
    let placed = 0;
    let guard = 0;
    while (placed < spec.count && guard < 4000) {
      guard += 1;
      const angle = random() * Math.PI * 2;
      const distance = 130 + Math.sqrt(random()) * (WORLD.landRadius - 190);
      const x = world.centreX + Math.cos(angle) * distance;
      const y = world.centreY + Math.sin(angle) * distance;
      if (depthAt(world, x, y) > 0.86) continue;
      let crowded = false;
      for (let i = 0; i < world.resources.length; i += 1) {
        const other = world.resources[i];
        if (Math.hypot(other.x - x, other.y - y) < 54) {
          crowded = true;
          break;
        }
      }
      if (crowded) continue;
      world.resources.push({
        kind,
        x,
        y,
        amount: spec.yield,
        sway: random() * Math.PI * 2,
        spent: false,
      });
      placed += 1;
    }
  }
}

/** The shoreline's original radius at a bearing, interpolated around the 360-step ring. */
export function shoreRadiusAt(world, angle) {
  const turns = ((angle / (Math.PI * 2)) % 1 + 1) % 1;
  const scaled = turns * 360;
  const a = Math.floor(scaled) % 360;
  const b = (a + 1) % 360;
  const f = scaled - Math.floor(scaled);
  return world.shore[a] * (1 - f) + world.shore[b] * f;
}

/** The basin's depth under a point, 0 at the beacon and 1 at the first shoreline. */
export function depthAt(world, x, y) {
  const col = Math.floor(x / world.tile);
  const row = Math.floor(y / world.tile);
  if (col < 0 || row < 0 || col >= world.cols || row >= world.rows) return 1.4;
  return world.depth[row * world.cols + col];
}

/** True where the ground is still above the water. */
export function isLandAt(world, x, y) {
  return depthAt(world, x, y) <= world.landFrac;
}

/** Walkable land in pixels: what the Hollows spawn beyond and the player is safe on. */
export function landRadiusNow(world) {
  return WORLD.landRadius * world.landFrac;
}

/**
 * The water's target this frame: during a night it rises across the whole ring the night takes, so
 * the shoreline visibly creeps in while the player is running from the dark.
 */
export function updateWater(world, dt, clock) {
  world.waterTime += dt;
  const rise = WORLD.risePerNight / WORLD.landRadius;
  let target;
  if (clock.phase === 'night') target = 1 - (clock.night - 1 + clock.progress) * rise;
  // Dawn keeps the ring the night took; the day keeps every ring taken so far; the first light
  // after the third night keeps all three, because the fen never gives the ground back.
  else target = 1 - (clock.phase === 'day' ? clock.night - 1 : clock.night) * rise;
  target = Math.max(WORLD.minLandRadius / WORLD.landRadius, target);
  // The water keeps its own slow pace, so a stalled loop cannot teleport the shoreline.
  const step = 0.004 * dt + Math.abs(target - world.landFrac) * 0.3 * dt;
  if (world.landFrac > target) world.landFrac = Math.max(target, world.landFrac - step);
  else if (world.landFrac < target) world.landFrac = Math.min(target, world.landFrac + step);
}

/** Is a node still out of the water? */
export function nodeAboveWater(world, node) {
  return depthAt(world, node.x, node.y) <= world.landFrac + 0.02 && !node.spent;
}

/** The nearest unspent node within reach of a point, or null. */
export function nearestNode(world, x, y, reach) {
  let best = null;
  let bestDistance = reach;
  for (let i = 0; i < world.resources.length; i += 1) {
    const node = world.resources[i];
    if (node.spent) continue;
    if (depthAt(world, node.x, node.y) > world.landFrac + 0.06) continue;
    const distance = Math.hypot(node.x - x, node.y - y);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = node;
    }
  }
  return best;
}

/** Take one handful from a node; the world marks it spent when the last is gone. */
export function takeFromNode(node) {
  if (node.spent || node.amount <= 0) return 0;
  node.amount -= 1;
  if (node.amount <= 0) {
    node.amount = 0;
    node.spent = true;
  }
  return 1;
}

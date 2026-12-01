// Crafting and building. Four recipes, each a real trade of one gathered thing for another kind of
// safety; the costs are read straight from the inventory, and a building is placed on the ground in
// front of the lamplighter so it can be seen standing there.

import { CYCLE, WORLD } from './config.js';
import { PHASE_AFTER, PHASE_DAWN } from './daynight.js';
import { isLandAt } from './world.js';
import { addBurst, addFloater } from './player.js';

export const RECIPES = [
  {
    id: 'torch',
    name: 'Torch',
    key: '1',
    cost: { reed: 2, resin: 1 },
    line: 'Wider lantern light',
    repeatable: true,
    max: 3,
  },
  {
    id: 'spear',
    name: 'Spear',
    key: '2',
    cost: { reed: 2, flint: 1 },
    line: 'Fight the Hollows',
    repeatable: false,
    max: 1,
  },
  {
    id: 'leanTo',
    name: 'Lean-to',
    key: '3',
    cost: { reed: 6, resin: 2 },
    line: 'Heal at each dawn',
    repeatable: false,
    max: 1,
  },
  {
    id: 'rack',
    name: 'Drying rack',
    key: '4',
    cost: { reed: 4, flint: 2 },
    line: 'Berries feed you better',
    repeatable: false,
    max: 1,
  },
  {
    id: 'trap',
    name: 'Fish trap',
    key: '5',
    cost: { reed: 4, flint: 2 },
    line: '2 fish at every dawn',
    repeatable: false,
    max: 1,
    /** Set in the water, not on the bank. */
    inWater: true,
  },
];

export function createCrafted() {
  return { torch: 0, spear: false, leanTo: false, rack: false, trap: false };
}

/** How many of this recipe the run already has. */
export function builtCount(state, recipe) {
  if (recipe.id === 'torch') return state.crafted.torch;
  return state.crafted[recipe.id] ? 1 : 0;
}

export function canAfford(state, recipe) {
  for (const kind of Object.keys(recipe.cost)) {
    if (state.inventory[kind] < recipe.cost[kind]) return false;
  }
  return true;
}

export function craftable(state, recipe) {
  return canAfford(state, recipe) && builtCount(state, recipe) < recipe.max;
}

/** The line the HUD shows under a recipe: what it costs, and why it is unavailable. */
export function recipeCost(recipe) {
  const parts = [];
  for (const kind of Object.keys(recipe.cost)) parts.push(`${recipe.cost[kind]} ${kind}`);
  return parts.join('  ');
}

export function craft(state, recipe) {
  const player = state.player;
  if (builtCount(state, recipe) >= recipe.max) {
    addFloater(state, player.x, player.y - 34, `already have ${recipe.name.toLowerCase()}`, '#b5ae9c');
    return null;
  }
  if (!canAfford(state, recipe)) {
    addFloater(state, player.x, player.y - 34, 'not enough gathered', '#b5ae9c');
    return null;
  }
  const trap = recipe.id === 'trap' ? trapSpot(state) : null;
  if (recipe.id === 'trap' && !trap) {
    addFloater(state, player.x, player.y - 34, 'stand at the water’s edge', '#b5ae9c');
    return null;
  }
  for (const kind of Object.keys(recipe.cost)) state.inventory[kind] -= recipe.cost[kind];

  if (recipe.id === 'torch') {
    state.crafted.torch += 1;
    addFloater(state, player.x, player.y - 34, `torch ${state.crafted.torch} raised`, '#5fd6c4');
  } else if (recipe.id === 'spear') {
    state.crafted.spear = true;
    addFloater(state, player.x, player.y - 34, 'spear in hand', '#e9e2d1');
  } else if (recipe.id === 'trap' && trap) {
    state.buildings.push({ id: 'trap', x: trap.x, y: trap.y, angle: player.angle, built: 1, night: state.clock.night });
    state.crafted.trap = true;
    addFloater(state, trap.x, trap.y - 24, 'fish trap set', '#e8a13a');
  } else {
    placeBuilding(state, recipe.id);
    state.crafted[recipe.id] = true;
    addFloater(state, player.x, player.y - 34, `${recipe.name.toLowerCase()} built`, '#e8a13a');
  }
  addBurst(state, player.x, player.y, '#e8a13a', 10, 90);
  return 'craft';
}

/** A patch of open water within reach of the player's aim, for a trap; null if they are on dry land. */
function trapSpot(state) {
  const player = state.player;
  const world = state.world;
  for (let i = 0; i < 14; i += 1) {
    const angle = player.angle + (i % 2 === 0 ? 1 : -1) * (0.3 + i * 0.3);
    const distance = 70 + (i % 3) * 26;
    const x = player.x + Math.cos(angle) * distance;
    const y = player.y + Math.sin(angle) * distance;
    if (x < 40 || y < 40 || x > world.width - 40 || y > world.height - 40) continue;
    if (isLandAt(world, x, y)) continue;
    if (Math.hypot(x - world.centreX, y - world.centreY) < WORLD.beaconRadius + 50) continue;
    return { x, y };
  }
  return null;
}

/** Put a building on dry ground in front of the player, or at their feet if the front is water. */
function placeBuilding(state, id) {
  const player = state.player;
  let x = player.x + Math.cos(player.angle) * 78;
  let y = player.y + Math.sin(player.angle) * 78;
  if (!isLandAt(state.world, x, y) || Math.hypot(x - state.world.centreX, y - state.world.centreY) < WORLD.beaconRadius + 60) {
    x = player.x - Math.cos(player.angle) * 40;
    y = player.y - Math.sin(player.angle) * 40;
  }
  state.buildings.push({ id, x, y, angle: player.angle + Math.PI, built: 0, night: state.clock.night });
}

/** Is there a finished building of this kind within `reach` of the player? */
export function nearBuilding(state, id, reach = 210) {
  const player = state.player;
  for (const building of state.buildings) {
    if (building.id !== id) continue;
    if (Math.hypot(building.x - player.x, building.y - player.y) <= reach) return building;
  }
  return null;
}

export const BEACON_COST = { resin: 3, flint: 2 };

export function nearBeacon(state) {
  const player = state.player;
  const world = state.world;
  return Math.hypot(player.x - world.centreX, player.y - world.centreY) <= WORLD.beaconRadius + 74;
}

/** Lighting the beacon is the run's win: only after the third night, and only with resin and flint. */
export function tryLightBeacon(state) {
  const player = state.player;
  if (state.world.beacon.lit) return null;
  if (!nearBeacon(state)) return null;
  if (player.health <= 0) return null;
  const lastNightDone = state.clock.night >= CYCLE.nights && (state.clock.phase === PHASE_DAWN || state.clock.phase === PHASE_AFTER);
  if (!lastNightDone) {
    addFloater(state, player.x, player.y - 34, 'the beacon waits for the third night', '#b5ae9c');
    return null;
  }
  if (state.inventory.resin < BEACON_COST.resin || state.inventory.flint < BEACON_COST.flint) {
    addFloater(state, player.x, player.y - 34, `need ${BEACON_COST.resin} resin and ${BEACON_COST.flint} flint`, '#e8a13a');
    return null;
  }
  state.inventory.resin -= BEACON_COST.resin;
  state.inventory.flint -= BEACON_COST.flint;
  state.world.beacon.lit = true;
  addBurst(state, worldCentre(state).x, worldCentre(state).y, '#e8a13a', 40, 200);
  return 'win';
}

function worldCentre(state) {
  return { x: state.world.centreX, y: state.world.centreY };
}

/** The cost string for the beacon, used by the HUD's objective line. */
export function beaconReady(state) {
  return state.inventory.resin >= BEACON_COST.resin && state.inventory.flint >= BEACON_COST.flint;
}

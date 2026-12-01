// The lamplighter: movement with a little inertia, aim toward the pointer, the spear thrust, the
// one-handed gather, and the body's books (health, hunger, lantern fuel). Everything the body does
// writes to the shared state, so the renderer and the HUD read one truth.

import { HUNGER, LANTERN, PLAYER, RESOURCE } from './config.js';
import { ACTION_ATTACK, ACTION_EAT, ACTION_STOKE } from './input.js';
import { isLandAt, nearestNode, takeFromNode } from './world.js';
import { lanternShare } from './weather.js';

export function createPlayer(world) {
  return {
    x: world.centreX,
    y: world.centreY + 180,
    vx: 0,
    vy: 0,
    angle: -Math.PI / 2,
    health: PLAYER.startHealth,
    hunger: PLAYER.startHunger,
    fuel: PLAYER.startFuel,
    invuln: 0,
    attackT: 0,
    attackCd: 0,
    gatherCd: 0,
    step: 0,
    moving: 0,
    hurtFlash: 0,
    gatherPulse: 0,
  };
}

export function resetPlayer(player, world) {
  player.x = world.centreX;
  player.y = world.centreY + 180;
  player.vx = 0;
  player.vy = 0;
  player.angle = -Math.PI / 2;
  player.health = PLAYER.startHealth;
  player.hunger = PLAYER.startHunger;
  player.fuel = PLAYER.startFuel;
  player.invuln = 0;
  player.attackT = 0;
  player.attackCd = 0;
  player.gatherCd = 0;
  player.step = 0;
  player.moving = 0;
  player.hurtFlash = 0;
  player.gatherPulse = 0;
}

/** The lantern's reach this frame: the base circle plus one ring for each torch raised. */
export function lanternRadius(state) {
  const torches = Math.min(LANTERN.maxTorches, state.crafted.torch);
  let radius = LANTERN.baseRadius + torches * LANTERN.torchBonus;
  if (state.player.fuel <= 0) radius *= 0.22;
  else if (state.player.fuel < LANTERN.lowFuel) radius *= 0.62 + 0.38 * (state.player.fuel / LANTERN.lowFuel);
  // Rain and storm cut the reach; the fuel still burns at the same rate, which is the trade.
  return radius * lanternShare(state.weather ?? 'clear');
}

/** Push a line of feedback up over a point in the world (the HUD-free kind of message). */
export function addFloater(state, x, y, text, colour) {
  state.floaters.push({ x, y, text, colour, t: 0, life: 1.4 });
}

/** A handful of particles, for a gather or a hit. */
export function addBurst(state, x, y, colour, count, speed) {
  for (let i = 0; i < count; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const pace = speed * (0.3 + Math.random() * 0.7);
    state.particles.push({
      x,
      y,
      vx: Math.cos(angle) * pace,
      vy: Math.sin(angle) * pace - 12,
      life: 0.45 + Math.random() * 0.35,
      t: 0,
      colour,
      size: 1.5 + Math.random() * 2,
    });
  }
}

/** The presses that act on the player's hands, applied once. GATHERING is handled by the caller,
 * because at the cairn the same key lights the beacon instead. Returns a cue name or null. */
export function applyActions(state, actions) {
  let cue = null;
  if (actions & ACTION_ATTACK) cue = attack(state) ?? cue;
  if (actions & ACTION_EAT) cue = eat(state) ?? cue;
  if (actions & ACTION_STOKE) cue = stoke(state) ?? cue;
  return cue;
}

/** Take one from the nearest node in reach. Returns the audio cue, or null. */
export function gatherNearest(state) {
  return gather(state);
}

export function updatePlayer(state, dt, input, clock) {
  const player = state.player;
  const move = input.move();
  const length = Math.hypot(move.x, move.y) || 1;
  const wantX = (move.x / length) * PLAYER.speed;
  const wantY = (move.y / length) * PLAYER.speed;
  const inWater = !isLandAt(state.world, player.x, player.y);
  const pace = inWater ? 0.42 : 1;
  player.vx += (wantX * pace - player.vx) * Math.min(1, PLAYER.accel * dt / PLAYER.speed);
  player.vy += (wantY * pace - player.vy) * Math.min(1, PLAYER.accel * dt / PLAYER.speed);
  if (move.x === 0 && move.y === 0) {
    const drag = Math.max(0, 1 - PLAYER.friction * dt / PLAYER.speed);
    player.vx *= drag;
    player.vy *= drag;
  }

  player.x += player.vx * dt;
  player.y += player.vy * dt;
  player.x = Math.max(24, Math.min(state.world.width - 24, player.x));
  player.y = Math.max(24, Math.min(state.world.height - 24, player.y));

  const speed = Math.hypot(player.vx, player.vy);
  player.moving = Math.min(1, speed / PLAYER.speed);
  player.step += speed * dt * 0.09;
  if (player.inWater !== inWater) player.inWater = inWater;

  const pointer = input.pointer();
  if (pointer.inside) {
    player.angle = Math.atan2(pointer.y - 360, pointer.x - 640);
  } else if (speed > 8) {
    player.angle = Math.atan2(player.vy, player.vx);
  }

  // The cold of the fen if the water has taken the ground underfoot.
  if (inWater) {
    damagePlayer(state, 3.2 * dt, player.x, player.y, true);
    state.chill = 0.6;
  } else {
    state.chill = Math.max(0, (state.chill ?? 0) - dt * 2);
  }

  // The lantern: more resin spent at night, and nothing but dark when it is out.
  const burn = clock.phase === 'night' ? LANTERN.burnNight : LANTERN.burnDay;
  player.fuel = Math.max(0, player.fuel - burn * dt);
  if (player.fuel <= 0) {
    state.dark = Math.min(1, (state.dark ?? 0) + dt);
    if (clock.phase === 'night') damagePlayer(state, LANTERN.darkDamage * dt, player.x, player.y, true);
  } else {
    state.dark = Math.max(0, (state.dark ?? 0) - dt * 3);
  }

  // Hunger, and what an empty belly does to a body.
  const drain = (clock.phase === 'night' ? HUNGER.drainNight : HUNGER.drainDay) * (state.crafted.rack ? HUNGER.rackDrain : 1);
  player.hunger = Math.max(0, player.hunger - drain * dt);
  if (player.hunger <= 0) damagePlayer(state, 2.4 * dt, player.x, player.y, true);

  player.invuln = Math.max(0, player.invuln - dt);
  player.attackT = Math.max(0, player.attackT - dt);
  player.attackCd = Math.max(0, player.attackCd - dt);
  player.gatherCd = Math.max(0, player.gatherCd - dt);
  player.hurtFlash = Math.max(0, player.hurtFlash - dt * 3);
  player.gatherPulse = Math.max(0, player.gatherPulse - dt * 4);
}

export function damagePlayer(state, amount, fromX, fromY, silent = false) {
  const player = state.player;
  if (player.invuln > 0 && !silent) return false;
  if (player.health <= 0) return false;
  player.health = Math.max(0, player.health - amount);
  if (!silent) {
    player.invuln = PLAYER.invuln;
    player.hurtFlash = 1;
    state.shake = Math.max(state.shake, 7);
    const angle = Math.atan2(player.y - fromY, player.x - fromX);
    player.vx += Math.cos(angle) * 230;
    player.vy += Math.sin(angle) * 230;
    addFloater(state, player.x, player.y - 26, `-${Math.round(amount)}`, '#a33a30');
    state.cue = 'hurt';
  }
  if (player.health <= 0) state.cue = 'die';
  return true;
}

function gather(state) {
  const player = state.player;
  if (player.gatherCd > 0) return null;
  const node = nearestNode(state.world, player.x, player.y, PLAYER.gatherReach);
  if (!node) return null;
  const amount = takeFromNode(node);
  if (amount <= 0) return null;
  state.inventory[node.kind] += 1;
  state.stats.gathered += 1;
  player.gatherCd = PLAYER.gatherCooldown;
  player.gatherPulse = 1;
  addBurst(state, node.x, node.y - 8, colourOf(node.kind), 7, 90);
  addFloater(state, node.x, node.y - 20, `+1 ${node.kind}`, colourOf(node.kind));
  return 'gather';
}

function attack(state) {
  const player = state.player;
  if (!state.crafted.spear) return null;
  if (player.attackCd > 0) return null;
  player.attackCd = PLAYER.attackCooldown;
  player.attackT = 0.22;
  let hit = false;
  for (const hollow of state.creatures) {
    if (hollow.dead) continue;
    const dx = hollow.x - player.x;
    const dy = hollow.y - player.y;
    const distance = Math.hypot(dx, dy);
    if (distance > PLAYER.attackReach + hollow.radius) continue;
    let delta = Math.atan2(dy, dx) - player.angle;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;
    if (Math.abs(delta) > PLAYER.attackArc / 2) continue;
    hollow.health -= PLAYER.attackDamage;
    hollow.flash = 1;
    hollow.vx += Math.cos(player.angle) * 210;
    hollow.vy += Math.sin(player.angle) * 210;
    hit = true;
    addBurst(state, hollow.x, hollow.y, '#a33a30', 6, 120);
    if (hollow.health <= 0) {
      hollow.dead = true;
      hollow.deadT = 0;
      state.stats.killed += 1;
      addFloater(state, hollow.x, hollow.y - 20, 'released', '#5fd6c4');
    }
  }
  // The heron is not a Hollow: the spear still reaches it, and it folds the same way.
  for (const heron of state.herons ?? []) {
    if (heron.dead) continue;
    const dx = heron.x - player.x;
    const dy = heron.y - player.y;
    const distance = Math.hypot(dx, dy);
    if (distance > PLAYER.attackReach + heron.radius) continue;
    let delta = Math.atan2(dy, dx) - player.angle;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;
    if (Math.abs(delta) > PLAYER.attackArc / 2) continue;
    heron.health -= PLAYER.attackDamage;
    heron.flash = 1;
    hit = true;
    addBurst(state, heron.x, heron.y, '#cfd8cf', 6, 110);
    if (heron.health <= 0) {
      heron.dead = true;
      heron.deadT = 0;
      addFloater(state, heron.x, heron.y - 30, 'the heron sinks', '#5fd6c4');
    }
  }

  if (hit) {
    state.shake = Math.max(state.shake, 5);
    return 'hit';
  }
  return 'swing';
}

function eat(state) {
  const player = state.player;
  const berries = state.inventory.berry ?? 0;
  const fish = state.inventory.fish ?? 0;
  if (berries <= 0 && fish <= 0) {
    addFloater(state, player.x, player.y - 30, 'no food', '#b5ae9c');
    return null;
  }
  if (player.hunger >= PLAYER.hungerMax - 0.5 && player.health >= PLAYER.healthMax) {
    addFloater(state, player.x, player.y - 30, 'not hungry', '#b5ae9c');
    return null;
  }
  // Fish first when the body is hurt; berries otherwise, so the better meal is saved for the wound.
  const useFish = fish > 0 && (player.health < 70 || berries <= 0);
  const value = useFish ? HUNGER.fish : state.crafted.rack ? HUNGER.driedBerry : HUNGER.berry;
  const heal = useFish ? HUNGER.fishHeal : state.crafted.rack ? HUNGER.driedHeal : HUNGER.berryHeal;
  if (useFish) state.inventory.fish -= 1;
  else state.inventory.berry -= 1;
  const beforeHunger = player.hunger;
  const beforeHealth = player.health;
  player.hunger = Math.min(PLAYER.hungerMax, player.hunger + value);
  player.health = Math.min(PLAYER.healthMax, player.health + heal);
  const fed = Math.round(player.hunger - beforeHunger);
  const healed = Math.round(player.health - beforeHealth);
  const parts = [];
  if (fed > 0) parts.push(`+${fed} hunger`);
  if (healed > 0) parts.push(`+${healed} body`);
  addFloater(state, player.x, player.y - 30, parts.join('  ') || 'a little warmth', '#e8a13a');
  return 'eat';
}

function stoke(state) {
  const player = state.player;
  if (player.fuel >= PLAYER.fuelMax - 0.5) {
    addFloater(state, player.x, player.y - 30, 'lantern full', '#b5ae9c');
    return null;
  }
  if (state.inventory.resin <= 0) {
    addFloater(state, player.x, player.y - 30, 'no resin', '#b5ae9c');
    return null;
  }
  state.inventory.resin -= 1;
  player.fuel = Math.min(PLAYER.fuelMax, player.fuel + LANTERN.stokeFuel);
  addFloater(state, player.x, player.y - 30, '+fuel', '#5fd6c4');
  addBurst(state, player.x, player.y, '#e8a13a', 8, 70);
  return 'stoke';
}

export function colourOf(kind) {
  return RESOURCE[kind] ? colourFor(kind) : '#e9e2d1';
}

function colourFor(kind) {
  if (kind === 'reed') return '#8fa25a';
  if (kind === 'resin') return '#c58b3c';
  if (kind === 'flint') return '#8d9aa0';
  if (kind === 'berry') return '#b8495a';
  return '#e9e2d1';
}

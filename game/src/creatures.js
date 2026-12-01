// The Hollows: what the fen makes of the drowned. At night they rise outside the lantern's light
// and wade in toward it; inside the light they slow and burn, which is what makes resin worth
// spending. A spear buys room, but never more than a few seconds of it.

import { HOLLOW, LANTERN, PLAYER } from './config.js';
import { PHASE_NIGHT } from './daynight.js';
import { addBurst, addFloater, damagePlayer, lanternRadius } from './player.js';

export function createHollow(x, y, night) {
  return {
    x,
    y,
    vx: 0,
    vy: 0,
    radius: HOLLOW.radius,
    health: HOLLOW.health + night * 6,
    speed: HOLLOW.speed + night * HOLLOW.speedPerNight,
    dead: false,
    deadT: 0,
    flash: 0,
    phase: Math.random() * Math.PI * 2,
    stride: Math.random() * Math.PI * 2,
    born: 0,
  };
}

/** Spawn one Hollow just beyond the light, at a random bearing, if the spot is inside the world. */
export function spawnHollow(state, clock) {
  const player = state.player;
  const light = lanternRadius(state);
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const angle = Math.random() * Math.PI * 2;
    const distance = light + 170 + Math.random() * 220;
    const x = player.x + Math.cos(angle) * distance;
    const y = player.y + Math.sin(angle) * distance;
    if (x < 40 || y < 40 || x > state.world.width - 40 || y > state.world.height - 40) continue;
    state.creatures.push(createHollow(x, y, clock.night));
    return true;
  }
  return false;
}

export function resetCreatures(state) {
  state.creatures.length = 0;
  state.spawnTimer = 0;
}

export function updateCreatures(state, dt, clock) {
  const player = state.player;
  const light = lanternRadius(state);

  if (clock.phase === PHASE_NIGHT) {
    state.spawnTimer -= dt;
    // The fen holds its breath just before dawn: no new Hollows in the last five seconds, so the
    // last stretch is a fight against the pack already there rather than an endless stream.
    const lastBreath = clock.length - clock.time < 5;
    // Night 1 carries the base pack; each later night adds two more. Nine at once made the third
    // night a wall rather than a climax.
    const cap = HOLLOW.maxBase + (clock.night - 1) * HOLLOW.maxPerNight;
    if (!lastBreath && state.spawnTimer <= 0 && state.creatures.length < cap) {
      spawnHollow(state, clock);
      state.spawnTimer = Math.max(0.7, HOLLOW.spawnEvery - clock.night * 0.15);
    }
  }

  for (const hollow of state.creatures) {
    if (hollow.dead) {
      hollow.deadT += dt;
      continue;
    }
    hollow.born = Math.min(1, hollow.born + dt * 1.6);
    hollow.flash = Math.max(0, hollow.flash - dt * 3);
    const dx = player.x - hollow.x;
    const dy = player.y - hollow.y;
    const distance = Math.hypot(dx, dy) || 1;
    const inside = distance < light;
    const pace = hollow.speed * (inside ? HOLLOW.lightSlow : 1);
    hollow.vx += ((dx / distance) * pace - hollow.vx) * Math.min(1, dt * 2.2);
    hollow.vy += ((dy / distance) * pace - hollow.vy) * Math.min(1, dt * 2.2);

    // A little separation, so a pack reads as several bodies rather than one blob.
    for (const other of state.creatures) {
      if (other === hollow || other.dead) continue;
      const ox = hollow.x - other.x;
      const oy = hollow.y - other.y;
      const od = Math.hypot(ox, oy);
      if (od > 0.01 && od < hollow.radius * 2) {
        hollow.vx += (ox / od) * 40 * dt * 60;
        hollow.vy += (oy / od) * 40 * dt * 60;
      }
    }

    hollow.x += hollow.vx * dt;
    hollow.y += hollow.vy * dt;
    hollow.stride += Math.hypot(hollow.vx, hollow.vy) * dt * 0.08;

    if (inside && player.fuel > 0) {
      hollow.health -= LANTERN.hollowBurn * dt;
      if (Math.random() < dt * 6) addBurst(state, hollow.x, hollow.y, '#5fd6c4', 1, 30);
      if (hollow.health <= 0) {
        hollow.dead = true;
        hollow.deadT = 0;
        state.stats.killed += 1;
        addFloater(state, hollow.x, hollow.y - 20, 'burned away', '#5fd6c4');
      }
    }

    const touching = distance < hollow.radius + PLAYER.radius + 2;
    if (touching && !hollow.dead) {
      damagePlayer(state, HOLLOW.damage, hollow.x, hollow.y);
      const angle = Math.atan2(hollow.y - player.y, hollow.x - player.x);
      hollow.vx += Math.cos(angle) * 120;
      hollow.vy += Math.sin(angle) * 120;
    }
  }

  // Bodies fade out and leave, so the pool never grows without bound.
  for (let i = state.creatures.length - 1; i >= 0; i -= 1) {
    const hollow = state.creatures[i];
    if (hollow.dead && hollow.deadT > 0.9) state.creatures.splice(i, 1);
    else if (!hollow.dead && clock.phase !== PHASE_NIGHT && Math.hypot(hollow.x - player.x, hollow.y - player.y) > 1400) {
      state.creatures.splice(i, 1);
    }
  }
}

/** At dawn the ones still standing lose their hold on the world. */
export function disperseCreatures(state) {
  for (const hollow of state.creatures) {
    if (!hollow.dead) {
      hollow.dead = true;
      hollow.deadT = 0;
    }
  }
}

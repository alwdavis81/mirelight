// The heron: what the water keeps for itself. From the second night one rises out of the shallows
// and wades at the lamplighter, tall and pale where the Hollows are low and dark. It will not leave
// the water, so dry ground is the answer; a spear is the other answer, and costs the night's time.

import { HERON, PLAYER } from './config.js';
import { PHASE_NIGHT } from './daynight.js';
import { addBurst, addFloater, damagePlayer } from './player.js';
import { isLandAt } from './world.js';

export function createHeron(x, y, night) {
  return {
    kind: 'heron',
    x,
    y,
    radius: HERON.radius,
    health: HERON.health + Math.max(0, night - HERON.firstNight) * HERON.healthPerNight,
    speed: HERON.speed + Math.max(0, night - HERON.firstNight) * HERON.speedPerNight,
    dead: false,
    deadT: 0,
    flash: 0,
    born: 0,
    stride: Math.random() * Math.PI * 2,
    cry: 2 + Math.random() * 4,
    atEdge: false,
  };
}

export function resetHerons(state) {
  state.herons.length = 0;
  state.heronTimer = 5;
}

/** Night 2 carries one; the last night carries two. */
export function capFor(night) {
  if (night < HERON.firstNight) return 0;
  return night >= 3 ? HERON.max : 1;
}

/**
 * Raise one in open water, out of spear reach but close enough to be seen coming. It only rises for
 * a lamplighter already standing in the fen: dry ground is never ambushed, the water is.
 */
export function spawnHeron(state, clock) {
  const player = state.player;
  const world = state.world;
  if (isLandAt(world, player.x, player.y)) return false;
  for (let attempt = 0; attempt < 16; attempt += 1) {
    const angle = Math.random() * Math.PI * 2;
    const distance = 300 + Math.random() * 230;
    const x = player.x + Math.cos(angle) * distance;
    const y = player.y + Math.sin(angle) * distance;
    if (x < 60 || y < 60 || x > world.width - 60 || y > world.height - 60) continue;
    if (isLandAt(world, x, y)) continue;
    state.herons.push(createHeron(x, y, clock.night));
    return true;
  }
  return false;
}

export function updateHerons(state, dt, clock) {
  const player = state.player;
  const herons = state.herons ?? [];

  if (clock.phase === PHASE_NIGHT) {
    state.heronTimer = (state.heronTimer ?? 0) - dt;
    const alive = herons.filter((heron) => !heron.dead).length;
    // Like the Hollows, it gives the last seconds of the night back to the player.
    const lastBreath = clock.length - clock.time < 8;
    if (!lastBreath && state.heronTimer <= 0 && alive < capFor(clock.night)) {
      spawnHeron(state, clock);
      state.heronTimer = HERON.spawnEvery;
    }
  }

  for (const heron of herons) {
    if (heron.dead) {
      heron.deadT += dt;
      continue;
    }
    heron.born = Math.min(1, heron.born + dt * 0.9);
    heron.flash = Math.max(0, heron.flash - dt * 3);
    heron.cry = Math.max(0, heron.cry - dt);

    const dx = player.x - heron.x;
    const dy = player.y - heron.y;
    const distance = Math.hypot(dx, dy) || 1;
    const pace = heron.speed * heron.born;
    const ux = dx / distance;
    const uy = dy / distance;
    // It cannot walk out of the water. When the straight line hits a headland it slides along the
    // shoreline instead of pressing into it, so a heron on the far side of a lobe still arrives.
    let moved = false;
    for (const turn of [0, 0.5, -0.5, 1.0, -1.0, 1.5, -1.5]) {
      const cos = Math.cos(turn);
      const sin = Math.sin(turn);
      const stepX = (ux * cos - uy * sin) * pace * dt;
      const stepY = (ux * sin + uy * cos) * pace * dt;
      if (!isLandAt(state.world, heron.x + stepX, heron.y + stepY)) {
        heron.x += stepX;
        heron.y += stepY;
        moved = true;
        break;
      }
    }
    heron.atEdge = !moved;
    heron.stride += pace * dt * 0.07;

    if (heron.cry <= 0 && distance < 340) {
      heron.cry = 7 + Math.random() * 4;
      state.cue = 'heron';
    }

    // It only strikes what is standing in the water with it.
    const wading = !isLandAt(state.world, player.x, player.y);
    const reach = heron.radius + PLAYER.radius + HERON.reach;
    if (wading && distance < reach) {
      if (damagePlayer(state, HERON.damage, heron.x, heron.y)) {
        addBurst(state, player.x, player.y, '#cfd8cf', 6, 80);
        addFloater(state, player.x, player.y - 34, 'the heron strikes', '#cfd8cf');
      }
    }
  }

  for (let i = herons.length - 1; i >= 0; i -= 1) {
    const heron = herons[i];
    if (heron.dead && heron.deadT > 1.4) herons.splice(i, 1);
  }
}

/** At dawn the herons sink back into the water they came from. */
export function disperseHerons(state) {
  for (const heron of state.herons) {
    if (!heron.dead) {
      heron.dead = true;
      heron.deadT = 0;
    }
  }
}

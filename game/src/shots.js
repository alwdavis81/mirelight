// The four staged scenes behind ?shot=cover|day|night|dawn. Each one is the real game: the same
// world, the same HUD, the same lighting, the same Hollows and buildings, set to the moment the
// picture is about. Nothing is drawn twice or painted over afterwards; a screenshot is one frame
// of this state as the renderer would show it in play.

import { CYCLE, SCREENS, WORLD } from './config.js';
import { createCrafted } from './crafting.js';
import { createHollow } from './creatures.js';
import { createHeron } from './heron.js';
import { PHASE_AFTER, PHASE_DAWN, PHASE_DAY, PHASE_NIGHT, darknessAt } from './daynight.js';
import { resetPlayer } from './player.js';
import { createWorld, isLandAt } from './world.js';

const RISE = WORLD.risePerNight / WORLD.landRadius;

const SCENES = {
  cover: {
    night: 2,
    phase: PHASE_NIGHT,
    time: 6.4,
    rings: 1.05,
    // At the shoreline, so the one frame carries land, water, camp, trap, creature and light.
    bearing: 1.95,
    distance: 760,
    health: 86,
    hunger: 61,
    fuel: 66,
    inventory: { reed: 6, resin: 4, flint: 2, berry: 5, fish: 3 },
    crafted: { torch: 3, spear: true, leanTo: true, rack: true },
    // Clear: the rain layer is what buried the camp and the Hollow at judge size.
    weather: 'clear',
    heron: { bearing: 2.4, distance: 200 },
    tagline: 'Mirelight — the fen rises. Keep the lantern fed.',
  },
  day: {
    night: 2,
    phase: PHASE_DAY,
    time: 26,
    rings: 1,
    bearing: 1.95,
    distance: 760,
    health: 92,
    hunger: 74,
    fuel: 82,
    inventory: { reed: 8, resin: 2, flint: 1, berry: 6, fish: 3 },
    crafted: { torch: 0, spear: true, leanTo: true, rack: true },
    weather: 'clear',
    tagline: null,
  },
  night: {
    night: 3,
    phase: PHASE_NIGHT,
    time: 34,
    rings: 2 + 34 / CYCLE.nightSeconds,
    bearing: 0.95,
    distance: 470,
    health: 43,
    hunger: 38,
    fuel: 56,
    inventory: { reed: 2, resin: 1, flint: 1, berry: 2, fish: 0 },
    crafted: { torch: 3, spear: true, leanTo: true, rack: false },
    weather: 'storm',
    heron: { bearing: 0.25, distance: 200 },
    tagline: null,
  },
  dawn: {
    night: 3,
    phase: PHASE_AFTER,
    time: 0,
    rings: 3,
    bearing: 0.95,
    distance: 150,
    health: 58,
    hunger: 26,
    fuel: 34,
    inventory: { reed: 1, resin: 0, flint: 0, berry: 1, fish: 0 },
    crafted: { torch: 1, spear: true, leanTo: true, rack: true },
    weather: 'mist',
    tagline: null,
  },
};

export function stageShot(name, state) {
  const scene = SCENES[name] ?? SCENES.cover;
  state.seed = state.seed ?? 7;
  state.world = createWorld(state.seed);
  resetPlayer(state.player, state.world);
  state.screen = SCREENS.play;
  state.inventory = { ...scene.inventory };
  state.crafted = createCrafted();
  Object.assign(state.crafted, scene.crafted);
  state.buildings = [];
  state.creatures = [];
  state.herons = [];
  state.particles = [];
  state.floaters = [];
  state.stats = { gathered: 41, killed: 5, nights: 0 };
  state.weather = scene.weather;
  state.shake = 0;
  state.dark = 0;
  state.chill = 0;
  state.banner = null;
  state.tagline = scene.tagline;
  state.prompt = null;

  const clock = state.clock;
  clock.night = scene.night;
  clock.phase = scene.phase;
  clock.length = scene.phase === PHASE_DAY ? CYCLE.daySeconds : scene.phase === PHASE_NIGHT ? CYCLE.nightSeconds : scene.phase === PHASE_DAWN ? CYCLE.dawnSeconds : 1;
  clock.time = scene.time;
  clock.progress = Math.min(1, clock.time / clock.length);
  clock.total = 0;
  clock.darkness = darknessAt(clock);

  state.world.landFrac = Math.max(WORLD.minLandRadius / WORLD.landRadius, 1 - scene.rings * RISE);

  const world = state.world;
  const player = state.player;
  const forward = { x: Math.cos(scene.bearing), y: Math.sin(scene.bearing) };
  const side = { x: -Math.sin(scene.bearing), y: Math.cos(scene.bearing) };
  player.x = world.centreX + forward.x * scene.distance;
  player.y = world.centreY + forward.y * scene.distance;
  player.angle = scene.bearing;
  player.health = scene.health;
  player.hunger = scene.hunger;
  player.fuel = scene.fuel;
  player.invuln = 0;
  player.attackT = 0;
  player.hurtFlash = scene.health < 50 ? 0.3 : 0;
  player.step = 1.8;
  player.moving = 0.6;

  if (name === 'cover') {
    state.buildings.push({ id: 'leanTo', x: player.x - forward.x * 96 + side.x * 68, y: player.y - forward.y * 96 + side.y * 68, angle: scene.bearing + 2.6, built: 1, night: 1 });
    state.buildings.push({ id: 'rack', x: player.x - forward.x * 70 - side.x * 78, y: player.y - forward.y * 70 - side.y * 78, angle: scene.bearing - 2.4, built: 1, night: 1 });
    const hollow = createHollow(player.x + forward.x * 128 + side.x * 26, player.y + forward.y * 128 + side.y * 26, 2);
    hollow.born = 1;
    hollow.stride = 2;
    state.creatures.push(hollow);
    // The set trap in the shallows: the newest craft, and where the fish in the pack came from.
    let trapX = player.x + forward.x * 150;
    let trapY = player.y + forward.y * 150;
    for (let i = 0; i < 10 && isLandAt(world, trapX, trapY); i += 1) {
      trapX += forward.x * 50;
      trapY += forward.y * 50;
    }
    state.buildings.push({ id: 'trap', x: trapX, y: trapY, angle: scene.bearing + 0.35, built: 1, night: 1 });
    state.crafted.trap = true;
    state.stats.gathered = 23;
    state.stats.killed = 2;
  } else if (name === 'day') {
    // Daylight shows the whole loop in one frame: the camp that was built, the trap set in the
    // shallows, and a handful of reed coming in.
    state.buildings.push({ id: 'leanTo', x: player.x - forward.x * 98 + side.x * 64, y: player.y - forward.y * 98 + side.y * 64, angle: scene.bearing + 2.6, built: 1, night: 2 });
    state.buildings.push({ id: 'rack', x: player.x - forward.x * 64 - side.x * 76, y: player.y - forward.y * 64 - side.y * 76, angle: scene.bearing - 2.4, built: 1, night: 2 });
    const node = { kind: 'reed', x: player.x + 34, y: player.y - 10, amount: 2, sway: 0.8, spent: false };
    world.resources.push(node);
    // A set trap in the shallows: the newest craft, and where the fish in the pack came from.
    let trapX = player.x + forward.x * 150;
    let trapY = player.y + forward.y * 150;
    for (let i = 0; i < 10 && isLandAt(world, trapX, trapY); i += 1) {
      trapX += forward.x * 50;
      trapY += forward.y * 50;
    }
    state.buildings.push({ id: 'trap', x: trapX, y: trapY, angle: scene.bearing, built: 1, night: 1 });
    state.crafted.trap = true;
    player.angle = Math.atan2(node.y - player.y, node.x - player.x);
    state.floaters.push({ x: node.x + 4, y: node.y - 18, text: '+1 reed', colour: '#8fa25a', t: 0.5, life: 1.4 });
    state.stats.gathered = 31;
    state.stats.killed = 1;
  } else if (name === 'night') {
    // The last night spent backed against the camp: house, Hollows and heron all inside the one pool
    // of light, because outside it there is nothing to see once the frame is a thumbnail.
    state.buildings.push({ id: 'leanTo', x: player.x - forward.x * 78 + side.x * 62, y: player.y - forward.y * 78 + side.y * 62, angle: scene.bearing + 2.5, built: 1, night: 3 });
    const one = createHollow(player.x + forward.x * 98 + side.x * 44, player.y + forward.y * 98 + side.y * 44, 3);
    one.born = 1;
    one.health = 34;
    const two = createHollow(player.x + forward.x * 64 - side.x * 86, player.y + forward.y * 64 - side.y * 86, 3);
    two.born = 1;
    two.health = 52;
    two.flash = 0.25;
    const three = createHollow(player.x - forward.x * 32 + side.x * 94, player.y - forward.y * 32 + side.y * 94, 3);
    three.born = 1;
    state.creatures.push(one, two, three);
    state.stats.gathered = 44;
    state.stats.killed = 7;
    state.floaters.push({ x: player.x - 18, y: player.y - 34, text: '-13', colour: '#a33a30', t: 0.4, life: 1.4 });
  } else if (name === 'dawn') {
    world.beacon.lit = true;
    state.buildings.push({ id: 'leanTo', x: player.x + side.x * 84 + forward.x * 20, y: player.y + side.y * 84 + forward.y * 20, angle: 0.4, built: 1, night: 3 });
    state.buildings.push({ id: 'rack', x: player.x - side.x * 76 + forward.x * 34, y: player.y - side.y * 76 + forward.y * 34, angle: -0.6, built: 1, night: 3 });
    state.banner = { text: 'Night 3 survived.', urgent: false, t: 0.6, life: 6 };
    state.stats.gathered = 61;
    state.stats.killed = 9;
  }

  if (scene.heron) {
    const heron = placeHeron(state, scene.heron.bearing, scene.heron.distance, scene.night);
    if (heron) state.herons.push(heron);
  }

  // A drowned tree behind the camp gives the cover and the day a landmark to sit against.
  if (name === 'cover' || name === 'day') {
    const behind = name === 'cover' ? -190 : -80;
    const offset = name === 'cover' ? 250 : -150;
    world.decorations.push({
      kind: 'deadTree',
      x: player.x + forward.x * behind + side.x * offset,
      y: player.y + forward.y * behind + side.y * offset,
      size: name === 'cover' ? 84 : 74,
      rot: 0.08,
      tone: 0.4,
    });
  }

  return scene;
}

/** Walk out along a bearing until the ground is under water, then stand a heron in it. */
function placeHeron(state, bearing, distance, night) {
  const world = state.world;
  let d = distance;
  for (let i = 0; i < 14; i += 1) {
    const x = state.player.x + Math.cos(bearing) * d;
    const y = state.player.y + Math.sin(bearing) * d;
    if (x > 40 && y > 40 && x < world.width - 40 && y < world.height - 40 && !isLandAt(world, x, y)) {
      const heron = createHeron(x, y, night);
      heron.born = 1;
      heron.stride = 1.2;
      return heron;
    }
    d += 55;
  }
  return null;
}

// Boot and the one loop. The screen states live here (title, play, paused, dead, win), input is
// read once a frame, the fen advances in fixed 1/60 s steps so a slow frame never speeds the water
// up, and the renderer paints whatever is there. ?shot=cover|day|night|dawn stages one screenshot
// frame instead of playing.

import { BEST_KEY, HUNGER, MAX_FRAME, SCREENS, STEP } from './config.js';
import { createRandom } from './random.js';
import { createWorld, updateWater } from './world.js';
import { applyActions, createPlayer, gatherNearest, resetPlayer, updatePlayer, addFloater } from './player.js';
import { PHASE_AFTER, PHASE_DAWN, PHASE_NIGHT, createClock, nightsSurvived, phaseBanner, resetClock, updateClock } from './daynight.js';
import { RECIPES, craft, createCrafted, nearBeacon, nearBuilding, tryLightBeacon } from './crafting.js';
import { disperseCreatures, resetCreatures, updateCreatures } from './creatures.js';
import { disperseHerons, resetHerons, updateHerons } from './heron.js';
import { weatherForNight } from './weather.js';
import { createRenderer } from './render.js';
import { ACTION_CONFIRM, ACTION_CRAFT_1, ACTION_CRAFT_2, ACTION_CRAFT_3, ACTION_CRAFT_4, ACTION_CRAFT_5, ACTION_GATHER, ACTION_PAUSE, createInput } from './input.js';
import { createAudio } from './audio.js';
import { stageShot } from './shots.js';

const params = new URLSearchParams(window.location.search);
const shotName = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);

const canvas = document.getElementById('game');
const statusLine = document.getElementById('status');
const renderer = createRenderer(canvas);
const input = createInput(canvas);
const audio = createAudio();

function readBest() {
  try {
    return Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0;
  } catch {
    return 0;
  }
}

function saveBest(value) {
  try {
    window.localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // Storage can be off (private windows): the best run then lasts this visit only.
  }
}

function announce(message) {
  statusLine.textContent = message;
}

function createState(seed) {
  const world = createWorld(seed);
  return {
    seed,
    world,
    player: createPlayer(world),
    clock: createClock(),
    inventory: { reed: 0, resin: 0, flint: 0, berry: 0, fish: 0 },
    crafted: createCrafted(),
    buildings: [],
    creatures: [],
    herons: [],
    heronTimer: 0,
    particles: [],
    floaters: [],
    stats: { gathered: 0, killed: 0 },
    spawnTimer: 0,
    shake: 0,
    cue: null,
    weather: 'clear',
    banner: null,
    tagline: null,
    prompt: null,
    dark: 0,
    chill: 0,
    dt: STEP,
    screen: SCREENS.title,
    best: readBest(),
  };
}

const state = createState(Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296));

function startRun() {
  state.seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);
  state.world = createWorld(state.seed);
  resetPlayer(state.player, state.world);
  resetClock(state.clock);
  state.inventory = { reed: 0, resin: 0, flint: 0, berry: 0, fish: 0 };
  state.crafted = createCrafted();
  state.buildings.length = 0;
  state.particles.length = 0;
  state.floaters.length = 0;
  resetCreatures(state);
  resetHerons(state);
  state.stats = { gathered: 0, killed: 0 };
  state.banner = null;
  state.tagline = null;
  state.prompt = null;
  state.weather = 'clear';
  state.dark = 0;
  state.chill = 0;
  state.shake = 0;
  state.screen = SCREENS.play;
  renderer.snap(state);
  announce('Mirelight. Day 1. Gather reed and resin before dusk.');
}

function endRun(won) {
  if (state.screen === SCREENS.dead || state.screen === SCREENS.win) return;
  state.screen = won ? SCREENS.win : SCREENS.dead;
  const nights = won ? 3 : nightsSurvived(state.clock);
  if (nights > state.best) {
    state.best = nights;
    saveBest(nights);
  }
  audio.play(won ? 'win' : 'die');
  announce(won ? 'The beacon burns. Night 3 survived.' : 'The fen keeps you. Press Space to try again.');
}

function handlePhaseEvents(events) {
  for (const event of events) {
    const banner = phaseBanner(event);
    if (banner) state.banner = { ...banner, t: 0, life: event === 'nightfall' ? 4.5 : 5 };
    if (event === 'nightfall') {
      state.weather = weatherForNight(state.clock.night);
      audio.play('nightfall');
      announce(`Night ${state.clock.night}. The Hollows are rising.`);
    } else if (event === 'dawn') {
      state.weather = 'mist';
      disperseCreatures(state);
      disperseHerons(state);
      audio.play('dawn');
      const trap = state.buildings.find((b) => b.id === 'trap');
      if (trap) {
        state.inventory.fish += HUNGER.trapYield;
        addFloater(state, trap.x, trap.y - 24, `+${HUNGER.trapYield} fish`, '#cfd8cf');
      }
      const camp = nearBuilding(state, 'leanTo', 240);
      if (camp && state.player.health < 100) {
        state.player.health = Math.min(100, state.player.health + HUNGER.leanToHeal);
        addFloater(state, state.player.x, state.player.y - 30, `+${HUNGER.leanToHeal} rest`, '#e9e2d1');
      }
      announce(`Dawn. Night ${state.clock.night} survived.`);
    } else if (event === 'lastDawn') {
      state.banner = { text: 'Night 3 survived.', urgent: false, t: 0, life: 6 };
      announce('The third night is survived. Light the beacon at the cairn.');
    }
  }
}

function updateEffects(dt) {
  for (let i = state.particles.length - 1; i >= 0; i -= 1) {
    const particle = state.particles[i];
    particle.t += dt;
    particle.x += particle.vx * dt;
    particle.y += particle.vy * dt;
    particle.vy += 120 * dt;
    if (particle.t >= particle.life) state.particles.splice(i, 1);
  }
  for (let i = state.floaters.length - 1; i >= 0; i -= 1) {
    const floater = state.floaters[i];
    floater.t += dt;
    if (floater.t >= floater.life) state.floaters.splice(i, 1);
  }
  if (state.banner) {
    state.banner.t += dt;
    if (state.banner.t >= state.banner.life) state.banner = null;
  }
  state.shake = Math.max(0, state.shake - dt * 34);
}

function simulate(dt) {
  state.dt = dt;
  const events = updateClock(state.clock, dt);
  if (events.length > 0) handlePhaseEvents(events);
  updateWater(state.world, dt, state.clock);
  updatePlayer(state, dt, input, state.clock);
  updateCreatures(state, dt, state.clock);
  updateHerons(state, dt, state.clock);
  updateEffects(dt);
  if (state.cue) {
    audio.play(state.cue);
    state.cue = null;
  }
  if (state.player.health <= 0) endRun(false);
}

/** E: gather, unless the lamplighter stands at the cairn with the third night behind them. */
function useHands() {
  if (nearBeacon(state) && !state.world.beacon.lit) {
    if (state.clock.night >= 3 && (state.clock.phase === PHASE_DAWN || state.clock.phase === PHASE_AFTER)) {
      const result = tryLightBeacon(state);
      if (result === 'win') {
        endRun(true);
        return 'win';
      }
      return null;
    }
  }
  return gatherNearest(state);
}

function handlePlayActions(actions) {
  let cue = null;
  if (actions & ACTION_GATHER) cue = useHands() ?? cue;
  cue = applyActions(state, actions) ?? cue;
  if (actions & ACTION_CRAFT_1) cue = craft(state, RECIPES[0]) ?? cue;
  if (actions & ACTION_CRAFT_2) cue = craft(state, RECIPES[1]) ?? cue;
  if (actions & ACTION_CRAFT_3) cue = craft(state, RECIPES[2]) ?? cue;
  if (actions & ACTION_CRAFT_4) cue = craft(state, RECIPES[3]) ?? cue;
  if (actions & ACTION_CRAFT_5) cue = craft(state, RECIPES[4]) ?? cue;
  if (cue && cue !== 'win') audio.play(cue);
}

function updatePrompt() {
  if (state.screen !== SCREENS.play) {
    state.prompt = null;
    return;
  }
  if (nearBeacon(state) && !state.world.beacon.lit) {
    if (state.clock.night >= 3 && (state.clock.phase === PHASE_DAWN || state.clock.phase === PHASE_AFTER)) {
      state.prompt = 'E — light the beacon  (3 resin, 2 flint)';
    } else {
      state.prompt = 'The cairn waits for the third night.';
    }
    return;
  }
  // The fen's cold is damage with no attacker; say so, rather than letting the body bar drain
  // in silence while the player wades.
  if (state.player.inWater) {
    state.prompt = nearestHeron(state, 320)
      ? 'Wading — the heron is in the water with you. Get to dry ground.'
      : 'Wading — the cold is taking your strength.';
    return;
  }
  if (nearestHeron(state, 220)) {
    state.prompt = 'The heron will not leave the water.';
    return;
  }
  state.prompt = null;
}

/** The nearest living heron inside `reach`, or null. */
function nearestHeron(state, reach) {
  let best = null;
  let bestDistance = reach;
  for (const heron of state.herons ?? []) {
    if (heron.dead) continue;
    const distance = Math.hypot(heron.x - state.player.x, heron.y - state.player.y);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = heron;
    }
  }
  return best;
}

function runGame() {
  let accumulator = 0;
  let last = performance.now();

  function frame(now) {
    requestAnimationFrame(frame);
    const raw = Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    state.dt = raw;
    const actions = input.takeActions();

    if (state.screen === SCREENS.play) {
      if (actions & ACTION_PAUSE) {
        state.screen = SCREENS.paused;
        input.clear();
        announce('Paused.');
      } else {
        handlePlayActions(actions);
        accumulator += raw;
        while (accumulator >= STEP && state.screen === SCREENS.play) {
          simulate(STEP);
          accumulator -= STEP;
        }
      }
    } else if (state.screen === SCREENS.title) {
      // The title sits over a living fen, so the water still moves behind the words.
      state.world.waterTime += raw * 0.6;
      updateWater(state.world, raw, state.clock);
      if (actions & ACTION_CONFIRM) {
        audio.resume();
        startRun();
      }
    } else if (state.screen === SCREENS.paused) {
      if (actions & (ACTION_PAUSE | ACTION_CONFIRM)) {
        state.screen = SCREENS.play;
        accumulator = 0;
        announce('Back in the fen.');
      }
    } else if (actions & ACTION_CONFIRM) {
      audio.resume();
      startRun();
    }

    updatePrompt();
    renderer.draw(state, raw);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && state.screen === SCREENS.play) {
      state.screen = SCREENS.paused;
      announce('Paused.');
    }
  });

  window.addEventListener('keydown', () => audio.resume(), { once: true });
  window.addEventListener('pointerdown', () => audio.resume(), { once: true });
  announce('Mirelight. Press Space or click to begin.');
  renderer.draw(state, STEP);
  requestAnimationFrame(frame);
}

function runShot(name) {
  state.seed = Number.isInteger(seedParam) ? seedParam : 7;
  state.world = createWorld(state.seed);
  resetPlayer(state.player, state.world);
  state.screen = SCREENS.play;
  stageShot(name, state);
  renderer.snap(state);
  state.dt = STEP;
  // Paint one frame straight away, so a screenshot taken at load finds a picture, not a black
  // canvas; the next frames settle the rain and the water before the shot is called ready.
  renderer.draw(state, STEP);
  let painted = 1;
  function paint() {
    renderer.draw(state, STEP);
    painted += 1;
    if (painted < 4) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

if (shotName) runShot(shotName);
else {
  renderer.snap(state);
  runGame();
}

// A small handle for the dev console: no game logic depends on it.
window.__mirelight = { state, renderer };

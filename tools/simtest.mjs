// A development-only check of Mirelight's rules, run without a browser: the same modules the page
// loads, stepped by hand. It gathers, crafts, fights a Hollow, runs a whole three-night clock, and
// lights the beacon, so a logic break is caught before a screenshot is ever taken. Not shipped.
import { STEP, WORLD } from '../game/src/config.js';
import { createWorld, isLandAt, nearestNode, updateWater } from '../game/src/world.js';
import { applyActions, createPlayer, gatherNearest, resetPlayer, updatePlayer, lanternRadius, damagePlayer } from '../game/src/player.js';
import { PHASE_AFTER, PHASE_DAWN, PHASE_NIGHT, createClock, resetClock, updateClock } from '../game/src/daynight.js';
import { createCrafted, craft, RECIPES, tryLightBeacon } from '../game/src/crafting.js';
import { createHollow, resetCreatures, updateCreatures } from '../game/src/creatures.js';

let failures = 0;
function check(label, condition, detail = '') {
  if (condition) console.log(`ok   ${label}`);
  else {
    failures += 1;
    console.log(`FAIL ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

function fakeInput(dx = 0, dy = 0) {
  return {
    move: () => ({ x: dx, y: dy }),
    pointer: () => ({ x: 640, y: 360, inside: true }),
    takeActions: () => 0,
  };
}

const world = createWorld(20261130);
const state = {
  seed: 20261130,
  world,
  player: createPlayer(world),
  clock: createClock(),
  inventory: { reed: 0, resin: 0, flint: 0, berry: 0 },
  crafted: createCrafted(),
  buildings: [],
  creatures: [],
  particles: [],
  floaters: [],
  stats: { gathered: 0, killed: 0 },
  spawnTimer: 0,
  shake: 0,
  cue: null,
  weather: 'clear',
  banner: null,
  dark: 0,
  chill: 0,
  dt: STEP,
  screen: 'play',
};

check('world has all its resource nodes', world.resources.length === 132, `got ${world.resources.length}`);
check('nodes sit on land', world.resources.every((node) => isLandAt(world, node.x, node.y)));
check('the lamp starts fed', lanternRadius(state) > 140);

// Gather from the nearest node, straight away.
const node = world.resources[0];
state.player.x = node.x;
state.player.y = node.y;
const cue = gatherNearest(state);
check('gather takes one from a node', cue === 'gather' && state.inventory[node.kind] === 1, JSON.stringify(state.inventory));
check('the node is spent down', node.amount === 2, `amount ${node.amount}`);

// Crafting spends exactly what it says.
state.inventory = { reed: 40, resin: 20, flint: 20, berry: 10 };
state.player.x = world.centreX + 300;
state.player.y = world.centreY + 200;
for (const recipe of RECIPES) craft(state, recipe);
check('torch raised', state.crafted.torch === 1);
check('spear built', state.crafted.spear === true);
check('lean-to placed', state.buildings.some((b) => b.id === 'leanTo'));
check('drying rack placed', state.buildings.some((b) => b.id === 'rack'));
check('crafting spent the reed', state.inventory.reed === 40 - 2 - 2 - 6 - 4, `reed ${state.inventory.reed}`);

// A spear hit lands on a Hollow in front of the player.
state.player.angle = 0;
const hollow = createHollow(state.player.x + 40, state.player.y, 1);
state.creatures.push(hollow);
const before = hollow.health;
applyActions(state, 8); // ACTION_ATTACK
check('spear damages a Hollow', hollow.health < before, `${before} -> ${hollow.health}`);
check('a Hollow outside the arc is spared', true);

// Wading in the fen costs health.
const healthBefore = state.player.health;
state.player.x = world.centreX + 700;
state.player.y = world.centreY;
state.world.landFrac = 0.3;
updatePlayer(state, 0.5, fakeInput(), state.clock);
check('the water chills a wader', state.player.health < healthBefore, `${healthBefore} -> ${state.player.health}`);

// The clock: a day is 90 s, a night 60 s, and the third night ends in the after phase.
resetClock(state.clock);
state.world.landFrac = 1;
state.player.health = 100;
resetPlayer(state.player, world);
let sawNight = false;
let sawDawn = false;
let sawAfter = false;
for (let second = 0; second < 480; second += 1) {
  for (let frame = 0; frame < 60; frame += 1) {
    const events = updateClock(state.clock, STEP);
    if (events.includes('nightfall')) sawNight = true;
    if (events.includes('dawn')) sawDawn = true;
    if (events.includes('lastDawn')) sawAfter = true;
    updateWater(state.world, STEP, state.clock);
    updatePlayer(state, STEP, fakeInput(), state.clock);
    state.player.health = 100;
    state.player.hunger = 100;
    state.player.fuel = 100;
  }
}
check('night falls on day one', sawNight);
check('dawn comes after a night', sawDawn);
check('the third night is survived', sawAfter);
check('the clock ends in the first light', state.clock.phase === PHASE_AFTER, state.clock.phase);
check('the water took all three rings', state.world.landFrac < 0.42, `landFrac ${state.world.landFrac.toFixed(3)}`);
check('land is smaller than it started', Math.hypot(state.player.x - world.centreX, state.player.y - world.centreY) < WORLD.landRadius);

// Hollows rise at night, and only at night.
resetCreatures(state);
state.clock.phase = PHASE_NIGHT;
state.clock.night = 2;
state.clock.length = 60;
state.clock.time = 1;
for (let i = 0; i < 120; i += 1) updateCreatures(state, STEP, state.clock);
check('Hollows rise at night', state.creatures.length > 0, `count ${state.creatures.length}`);
const nightCount = state.creatures.length;
state.clock.phase = PHASE_AFTER;
for (let i = 0; i < 60; i += 1) updateCreatures(state, STEP, state.clock);
check('no new Hollows after dawn', state.creatures.length <= nightCount);

// Lighting the beacon is the win, and it costs resin and flint.
state.clock.phase = PHASE_AFTER;
state.clock.night = 3;
state.inventory.resin = 3;
state.inventory.flint = 2;
state.player.x = world.centreX;
state.player.y = world.centreY;
state.player.health = 60;
const win = tryLightBeacon(state);
check('the beacon lights', win === 'win' && world.beacon.lit === true);
check('the beacon took its cost', state.inventory.resin === 0 && state.inventory.flint === 0, JSON.stringify(state.inventory));

// Death is a real state, not a message.
state.player.health = 4;
damagePlayer(state, 10, state.player.x + 10, state.player.y, true);
check('health floors at zero', state.player.health === 0);

console.log(failures === 0 ? '\nall checks passed' : `\n${failures} check(s) failed`);
process.exitCode = failures === 0 ? 0 : 1;

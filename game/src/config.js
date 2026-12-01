// Mirelight: every tuning number and colour in one place. The game logic runs in a fixed
// 1280x720 view; the renderer scales that to the window, so nothing below depends on screen size.
// The world is a square fen with a beacon at its centre; land is everything inside a radius that
// the water eats into, one ring each night.

export const VIEW = { width: 1280, height: 720 };

/** The simulation's fixed step: 60 updates a second whatever the display's rate. */
export const STEP = 1 / 60;

/** The longest frame the loop catches up on; a longer stall (a hidden tab) is dropped, not replayed. */
export const MAX_FRAME = 0.25;

export const WORLD = {
  cols: 72,
  rows: 72,
  tile: 40,
  width: 2880,
  height: 2880,
  /** Walkable radius from the beacon at the start of the first day. */
  landRadius: 1240,
  /** How much of the land the water takes at the end of each night. */
  risePerNight: 250,
  /** The fen's water stops rising here, so the last night still has ground to stand on. */
  minLandRadius: 420,
  beaconRadius: 46,
};

export const PLAYER = {
  radius: 13,
  speed: 208,
  accel: 1500,
  friction: 1100,
  healthMax: 100,
  /** At or below this the HUD marks the body as low and warns to eat. */
  lowHealth: 35,
  hungerMax: 100,
  fuelMax: 100,
  /** How close a node must be to gather it. */
  gatherReach: 46,
  gatherCooldown: 0.3,
  attackCooldown: 0.42,
  attackReach: 64,
  attackArc: 1.6,
  /** Two spear thrusts release a Hollow on every night; the third night should not be a slog. */
  attackDamage: 40,
  /** Seconds of mercy after a hit. */
  invuln: 0.9,
  startFuel: 72,
  startHunger: 82,
  startHealth: 100,
};

export const LANTERN = {
  baseRadius: 150,
  torchBonus: 44,
  maxTorches: 3,
  burnNight: 1.5,
  burnDay: 0.42,
  stokeCost: 1,
  stokeFuel: 26,
  /** Below this the light gutters and the HUD warns. */
  lowFuel: 28,
  /** Damage a second in total darkness once the fuel is out. */
  darkDamage: 7,
  /** Light burns a Hollow that stands inside it. The lantern is the first line of defense. */
  hollowBurn: 14,
};

/** What the weather takes off the lantern's reach. Same resin, less ground. */
export const WEATHER = {
  rainLantern: 0.86,
  stormLantern: 0.82,
  mistLantern: 0.94,
};

export const CYCLE = {
  daySeconds: 90,
  nightSeconds: 60,
  nights: 3,
  /** The short dawn breath between a night and the next day. */
  dawnSeconds: 7,
};

export const HUNGER = {
  drainDay: 0.2,
  drainNight: 0.14,
  /** A berry eaten raw, and a berry dried on the rack. */
  berry: 24,
  driedBerry: 40,
  /** A berry also warms the body: a little raw, more when dried. */
  berryHeal: 4,
  driedHeal: 8,
  /** Health regained at dawn beside a lean-to. */
  leanToHeal: 40,
  /** A fish from the trap: the best meal in the fen, and the trap's reason to exist. */
  fish: 34,
  fishHeal: 12,
  /** What the trap holds at each dawn. */
  trapYield: 2,
  /** Hunger drain multiplier once a drying rack stands. */
  rackDrain: 0.8,
};

export const HOLLOW = {
  radius: 15,
  speed: 60,
  speedPerNight: 9,
  health: 60,
  damage: 10,
  spawnEvery: 1.9,
  /** The first night's pack, and how many more each later night adds. */
  maxBase: 3,
  maxPerNight: 2,
  /** Inside the lantern's light a Hollow wades slowly and burns. */
  lightSlow: 0.5,
  /** Hits knock a Hollow back this far, so the spear buys room. */
  knockback: 90,
};

/** The heron: a water-bound hunter that makes the rising water dangerous, not just small. */
export const HERON = {
  /** The first night with a heron in it. */
  firstNight: 2,
  /** Two at most, and only on the last night. */
  max: 2,
  radius: 14,
  speed: 48,
  speedPerNight: 5,
  health: 110,
  healthPerNight: 10,
  /** It hits as hard as a Hollow's touch, and only ever lands in the water. */
  damage: 10,
  /** How far past its body the beak reaches. */
  reach: 34,
  spawnEvery: 16,
};

export const RESOURCE = {
  /** Nodes on the fen, and how much each one holds. */
  reed: { count: 46, yield: 3 },
  resin: { count: 30, yield: 2 },
  flint: { count: 26, yield: 2 },
  berry: { count: 30, yield: 3 },
  /** How close the player must be to see a node's glow at night. */
  glow: 220,
};

export const COLOURS = {
  ink: '#08141a',
  deep: '#0a1b20',
  water: '#143840',
  waterLight: '#1f4c52',
  waterEdge: '#63a296',
  mire: '#34462f',
  moss: '#465a37',
  grass: '#58713f',
  grassLight: '#718c4f',
  mud: '#3d402d',
  bone: '#e9e2d1',
  boneDim: '#b5ae9c',
  amber: '#e8a13a',
  amberDim: '#9a6a25',
  teal: '#5fd6c4',
  tealDim: '#2c7f77',
  blood: '#a33a30',
  shadow: '#0a1214',
  reed: '#8fa25a',
  resin: '#c58b3c',
  flint: '#8d9aa0',
  berry: '#b8495a',
};

export const FONT = {
  ui: 'ui-monospace, "Cascadia Mono", "Consolas", "Menlo", monospace',
  title: 'Georgia, "Times New Roman", serif',
};

/** Where the best run (nights survived) is kept between visits, in this browser only. */
export const BEST_KEY = 'mirelight.best';

export const SCREENS = {
  title: 'title',
  play: 'play',
  paused: 'paused',
  dead: 'dead',
  win: 'win',
};

// Development-only end-to-end play: a bot plays the real game in a real browser through the same
// key and pointer events a person uses. It gathers, crafts, fights, keeps the lantern fed and walks
// all three nights to the beacon, logging the survival loop and taking a screenshot at each phase.
// A failure here is a failure of an actual play-through, not of a module test.
import { mkdirSync, writeFileSync } from 'node:fs';
import { launch, sleep } from './cdp.mjs';

const BASE = process.env.SHOT_BASE || 'http://localhost:8080';
const SEED = Number.parseInt(process.env.E2E_SEED ?? '', 10);
const MAX_MS = Number(process.env.E2E_MAX_MS || 12 * 60 * 1000);
/** Verification knob: on night 2 the bot wades out and stands in the shallows, so a heron must answer. */
const WADE = process.env.E2E_WADE === '1';
const TICK = 110;
const ZOOM = 1.16;

const KEY = {
  KeyW: { key: 'w', keyCode: 87 },
  KeyA: { key: 'a', keyCode: 65 },
  KeyS: { key: 's', keyCode: 83 },
  KeyD: { key: 'd', keyCode: 68 },
  KeyE: { key: 'e', keyCode: 69 },
  KeyF: { key: 'f', keyCode: 70 },
  KeyQ: { key: 'q', keyCode: 81 },
  Space: { key: ' ', keyCode: 32 },
  Escape: { key: 'Escape', keyCode: 27 },
  Digit1: { key: '1', keyCode: 49 },
  Digit2: { key: '2', keyCode: 50 },
  Digit3: { key: '3', keyCode: 51 },
  Digit4: { key: '4', keyCode: 52 },
};

const SNAPSHOT = `(() => {
  const s = window.__mirelight.state;
  const w = s.world;
  const cam = window.__mirelight.renderer.camera;
  const depthAt = (x, y) => {
    const col = Math.floor(x / w.tile);
    const row = Math.floor(y / w.tile);
    if (col < 0 || row < 0 || col >= w.cols || row >= w.rows) return 1.4;
    return w.depth[row * w.cols + col];
  };
  const kinds = ['reed', 'resin', 'flint', 'berry'];
  const near = {};
  for (const kind of kinds) {
    let best = null;
    for (const node of w.resources) {
      if (node.spent || node.kind !== kind) continue;
      if (depthAt(node.x, node.y) > w.landFrac + 0.02) continue;
      const d = Math.hypot(node.x - s.player.x, node.y - s.player.y);
      if (!best || d < best.d) best = { x: node.x, y: node.y, d, amount: node.amount };
    }
    near[kind] = best;
  }
  const hollows = s.creatures
    .filter((h) => !h.dead)
    .map((h) => ({ x: h.x, y: h.y, d: Math.hypot(h.x - s.player.x, h.y - s.player.y), health: h.health }))
    .sort((a, b) => a.d - b.d)
    .slice(0, 8);
  return {
    seed: s.seed,
    screen: s.screen, phase: s.clock.phase, night: s.clock.night,
    remaining: Math.max(0, s.clock.length - s.clock.time),
    total: s.clock.total,
    health: +s.player.health.toFixed(1), hunger: +s.player.hunger.toFixed(1), fuel: +s.player.fuel.toFixed(1),
    inv: { ...s.inventory }, crafted: { ...s.crafted },
    px: s.player.x, py: s.player.y, cx: w.centreX, cy: w.centreY,
    cam: { x: cam.x, y: cam.y },
    near, hollows,
    herons: (s.herons ?? [])
      .filter((h) => !h.dead)
      .map((h) => ({ x: h.x, y: h.y, d: Math.hypot(h.x - s.player.x, h.y - s.player.y), health: h.health }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 4),
    weather: s.weather,
    buildings: s.buildings.map((b) => ({ id: b.id, x: b.x, y: b.y })),
    beaconLit: w.beacon.lit, landFrac: +w.landFrac.toFixed(4),
    inWater: depthAt(s.player.x, s.player.y) > w.landFrac,
    stats: { ...s.stats }, best: s.best,
  };
})()`;

const held = new Set();
const lastPress = new Map();
const timeline = [];
let shotCount = 0;
let lastHealth = 100;

function log(message) {
  console.log(`[${new Date().toISOString().slice(11, 19)}] ${message}`);
}

function direction(fromX, fromY, toX, toY, stop = 0) {
  const dx = toX - fromX;
  const dy = toY - fromY;
  const distance = Math.hypot(dx, dy);
  if (distance <= stop) return { x: 0, y: 0 };
  return { x: dx / distance, y: dy / distance };
}

async function holdKey(page, code, down) {
  const spec = KEY[code];
  await page.socket.send('Input.dispatchKeyEvent', {
    type: down ? 'keyDown' : 'keyUp',
    code,
    key: spec.key,
    windowsVirtualKeyCode: spec.keyCode,
    nativeVirtualKeyCode: spec.keyCode,
  });
}

async function setMove(page, dir) {
  const want = new Set();
  if (dir.x > 0.3) want.add('KeyD');
  if (dir.x < -0.3) want.add('KeyA');
  if (dir.y > 0.3) want.add('KeyS');
  if (dir.y < -0.3) want.add('KeyW');
  for (const code of [...held]) {
    if (!want.has(code)) {
      await holdKey(page, code, false);
      held.delete(code);
    }
  }
  for (const code of want) {
    if (!held.has(code)) {
      await holdKey(page, code, true);
      held.add(code);
    }
  }
}

async function releaseAll(page) {
  for (const code of [...held]) {
    await holdKey(page, code, false);
    held.delete(code);
  }
}

async function aimAt(page, state, target) {
  const x = (target.x - state.cam.x) * ZOOM;
  const y = (target.y - state.cam.y) * ZOOM;
  if (x < 10 || y < 10 || x > 1270 || y > 710) return;
  await page.socket.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, buttons: 0 });
}

async function tap(page, code, minGap = 0) {
  const now = Date.now();
  const last = lastPress.get(code) ?? 0;
  if (now - last < minGap) return false;
  lastPress.set(code, now);
  const spec = KEY[code];
  if (!spec) throw new Error(`no key mapping for ${code}`);
  await page.key(code, spec.key, spec.keyCode);
  return true;
}

async function screenshot(page, name) {
  shotCount += 1;
  const { data } = await page.socket.send('Page.captureScreenshot', { format: 'jpeg', quality: 82 });
  writeFileSync(`shots-raw/e2e-${String(shotCount).padStart(2, '0')}-${name}.jpg`, Buffer.from(data, 'base64'));
  log(`shot ${name}`);
}

function beaconReserve(state) {
  return 3 + (state.crafted.leanTo ? 0 : 2);
}

function neededKinds(state) {
  const inv = state.inv;
  const list = [];
  const want = (kind) => {
    if (!list.includes(kind)) list.push(kind);
  };
  if (!state.crafted.spear) {
    if (inv.reed < 2) want('reed');
    if (inv.flint < 1) want('flint');
    if (list.length > 0) return list;
  }
  if (!state.crafted.leanTo) {
    if (inv.reed < 6) want('reed');
    if (inv.resin < 2) want('resin');
    if (list.length > 0) return list;
  }
  if (!state.crafted.rack) {
    if (inv.reed < 4) want('reed');
    if (inv.flint < 2) want('flint');
    if (list.length > 0) return list;
  }
  if (inv.resin < 3) want('resin');
  if (inv.flint < 2) want('flint');
  if (inv.resin < 6) want('resin');
  if (inv.berry < 3) want('berry');
  if (state.crafted.torch < 2 && inv.reed < 2) want('reed');
  return list;
}

function nearestNeeded(state) {
  let best = null;
  let kindOfBest = null;
  for (const kind of neededKinds(state)) {
    const node = state.near[kind];
    if (!node) continue;
    if (!best || node.d < best.d) {
      best = node;
      kindOfBest = kind;
    }
  }
  return best ? { ...best, kind: kindOfBest } : null;
}

function heading(state, target, stop = 0) {
  return direction(state.px, state.py, target.x, target.y, stop);
}

/** A way out of a pack: push away from every nearby Hollow, bend sideways so they cannot ring the
 * player, and lean home if the retreat has carried the lamplighter too far from the cairn. */
function retreatVector(state, centerDistance, homeAt = 300) {
  let x = 0;
  let y = 0;
  for (const hollow of state.hollows) {
    if (hollow.d > 240) continue;
    const away = direction(state.px, state.py, hollow.x, hollow.y);
    const weight = 1 - hollow.d / 240;
    x -= away.x * (0.7 + weight);
    y -= away.y * (0.7 + weight);
  }
  const nearest = state.hollows[0];
  if (nearest) {
    const to = direction(state.px, state.py, nearest.x, nearest.y);
    const orbit = Math.floor(state.total / 6) % 2 === 0 ? 1 : -1;
    x += -to.y * orbit * 1.2;
    y += to.x * orbit * 1.2;
  }
  if (centerDistance > homeAt) {
    const home = direction(state.px, state.py, state.cx, state.cy);
    x += home.x * 1.4;
    y += home.y * 1.4;
  }
  return { x, y };
}

function nearBuilding(state, id, reach = 260) {
  const building = state.buildings.find((b) => b.id === id);
  if (!building) return null;
  const d = Math.hypot(building.x - state.px, building.y - state.py);
  return d <= reach ? { ...building, d } : null;
}

function craftReady(state) {
  if (!state.crafted.spear && state.inv.reed >= 2 && state.inv.flint >= 1) return 'Digit2';
  if (!state.crafted.leanTo && state.inv.reed >= 6 && state.inv.resin >= 2) return 'Digit3';
  if (!state.crafted.rack && state.inv.reed >= 4 && state.inv.flint >= 2) return 'Digit4';
  if (state.crafted.rack && state.crafted.torch < 2 && state.inv.reed >= 2 && state.inv.resin >= 4) return 'Digit1';
  return null;
}

function decide(state) {
  if (state.screen !== 'play') return { move: { x: 0, y: 0 } };

  const craft = craftReady(state);
  if (craft) return { move: { x: 0, y: 0 }, press: craft, why: 'craft' };

  const centerDistance = Math.hypot(state.px - state.cx, state.py - state.cy);
  const threat = state.hollows[0];
  const evade = threat && threat.d < 170 ? retreatVector(state, centerDistance) : { x: 0, y: 0 };

  const emergency = state.phase === 'night' && state.fuel < 16 && state.inv.resin > 0;
  if (emergency || (state.fuel < 46 && state.inv.resin > beaconReserve(state))) {
    return { move: evade, press: 'KeyF', why: 'stoke' };
  }
  if ((state.hunger < 55 || state.health < 70) && state.inv.berry > 0) {
    return { move: evade, press: 'KeyQ', why: 'eat' };
  }

  if (WADE && state.phase === 'night' && state.night === 2 && state.remaining < 48 && state.remaining > 18 && state.health > 40) {
    const outward = { x: state.px - state.cx, y: state.py - state.cy };
    const len = Math.hypot(outward.x, outward.y) || 1;
    if (state.inWater && state.health < 30) return { move: heading(state, { x: state.cx, y: state.cy }), why: 'wade hurt, back to land' };
    const move = state.inWater ? { x: 0, y: 0 } : { x: outward.x / len, y: outward.y / len };
    const out = { move, why: state.inWater ? 'stand in the water' : 'wade out for the heron' };
    const nearest = state.hollows[0];
    if (nearest) out.mouse = { x: nearest.x, y: nearest.y };
    if (nearest && nearest.d < 76) out.press = 'Space';
    return out;
  }

  // The depth field is invisible: a human sees the waterline, but the bot follows the same rule.
  if (state.inWater) {
    return { move: heading(state, { x: state.cx, y: state.cy }), why: 'out of the water' };
  }

  if (state.phase === 'night') {
    // The third night ends at the cairn; the first two end at camp, where the lean-to heals.
    if (state.night === 3 && state.remaining < 12) {
      const nearest = state.hollows[0];
      const out = {
        move: retreatVector(state, centerDistance, 360),
        why: 'run out the last of the night',
      };
      if (nearest) out.mouse = { x: nearest.x, y: nearest.y };
      if (nearest && nearest.d < 76) out.press = 'Space';
      return out;
    }
    if (state.night < 3 && state.remaining < 10 && state.crafted.leanTo && state.health < 90) {
      const shelter = state.buildings.find((b) => b.id === 'leanTo');
      if (shelter) {
        const distance = Math.hypot(shelter.x - state.px, shelter.y - state.py);
        if (distance < 60) return { move: { x: 0, y: 0 }, why: 'rest at camp' };
        return { move: heading(state, shelter, 50), why: 'back to camp' };
      }
    }

    const hollow = state.hollows[0];
    if (hollow && hollow.d < 210) {
      const pack = state.hollows.filter((h) => h.d < 190).length;
      if (!state.crafted.spear || state.health < 55 || pack >= 4) {
        const out = {
          move: retreatVector(state, centerDistance),
          mouse: { x: hollow.x, y: hollow.y },
          why: 'retreat and stab',
        };
        if (hollow.d < 76) out.press = 'Space';
        return out;
      }
      const toHollow = direction(state.px, state.py, hollow.x, hollow.y);
      const orbitDir = Math.floor(state.total / 7) % 2 === 0 ? 1 : -1;
      const side = { x: -toHollow.y * orbitDir, y: toHollow.x * orbitDir };
      const home = direction(state.px, state.py, state.cx, state.cy);
      let move;
      if (hollow.d < 55) {
        move = { x: -toHollow.x * 0.8 + side.x * 0.8, y: -toHollow.y * 0.8 + side.y * 0.8 };
      } else if (hollow.d < 95) {
        move = side;
      } else {
        move = toHollow;
      }
      if (centerDistance > 300) {
        move = { x: move.x + home.x * 1.4, y: move.y + home.y * 1.4 };
      }
      const out = { move, mouse: { x: hollow.x, y: hollow.y }, why: 'circle and stab' };
      if (hollow.d < 76) out.press = 'Space';
      return out;
    }
    if (state.fuel < 26 && state.inv.resin === 0) {
      const node = state.near.resin;
      if (node && node.d < 260) {
        return { move: heading(state, node, 28), press: node.d < 42 ? 'KeyE' : null, gather: true, why: 'resin in the dark' };
      }
    }
    if (centerDistance > 150) {
      return { move: heading(state, { x: state.cx, y: state.cy }, 110), why: 'hold the cairn' };
    }
    return { move: { x: 0, y: 0 }, why: 'hold' };
  }

  if (state.phase === 'dawn' || state.phase === 'after') {
    if (state.night >= 3) {
      if (centerDistance > 105) return { move: heading(state, { x: state.cx, y: state.cy }, 70), why: 'to the beacon' };
      return { move: { x: 0, y: 0 }, press: 'KeyE', why: 'light the beacon' };
    }
    const target = nearestNeeded(state);
    if (target && state.remaining > 2) {
      return { move: heading(state, target, 30), press: target.d < 42 ? 'KeyE' : null, gather: true, why: `dawn gather ${target.kind}` };
    }
    return { move: { x: 0, y: 0 } };
  }

  // Day: the last stretch belongs to getting back to the cairn, not to another node.
  if (state.remaining < 16) {
    if (centerDistance > 115) return { move: heading(state, { x: state.cx, y: state.cy }, 95), why: 'dusk walk' };
    return { move: { x: 0, y: 0 }, why: 'wait for dusk' };
  }
  const target = nearestNeeded(state);
  if (target) {
    return { move: heading(state, target, 30), press: target.d < 42 ? 'KeyE' : null, gather: true, why: `gather ${target.kind} (${target.d.toFixed(0)}px)` };
  }
  if (centerDistance > 220) return { move: heading(state, { x: state.cx, y: state.cy }, 110), why: 'wander home' };
  return { move: { x: 0, y: 0 }, why: 'ready' };
}

function signature(state) {
  return `${state.phase}:${state.night}`;
}

function describe(state) {
  const kinds = Object.entries(state.inv).map(([kind, n]) => `${kind[0]}${n}`).join(' ');
  const built = ['spear', 'leanTo', 'rack'].filter((id) => state.crafted[id]).join(',') || 'none';
  const hollows = state.hollows.length > 0 ? state.hollows[0].d.toFixed(0) : '-';
  const heron = state.herons && state.herons.length > 0 ? state.herons[0].d.toFixed(0) : '-';
  return `${state.phase} ${state.night} t=${state.total.toFixed(1)} left=${state.remaining.toFixed(0)} hp=${state.health.toFixed(0)} hun=${state.hunger.toFixed(0)} fuel=${state.fuel.toFixed(0)} inv=${kinds} built=${built} torch=${state.crafted.torch} hollow=${hollows} heron=${heron} kills=${state.stats.killed} got=${state.stats.gathered}`;
}

async function main() {
  mkdirSync('shots-raw', { recursive: true });
  const browser = await launch();
  let outcome = null;
  try {
    const page = await browser.open(`${BASE}/${Number.isInteger(SEED) ? `?seed=${SEED}` : ''}`);
    for (let i = 0; i < 50; i += 1) {
      if (await page.evaluate('Boolean(window.__mirelight)')) break;
      await sleep(200);
    }
    await sleep(600);
    log('page up; title screen');

    let lastLog = -100;
    let lastSig = '';
    const started = Date.now();
    while (Date.now() - started < MAX_MS) {
      const state = await page.evaluate(SNAPSHOT);
      if (state.health < lastHealth - 6) {
        const nearest = state.hollows[0] ? state.hollows[0].d.toFixed(0) : '-';
        log(`hit hp ${lastHealth.toFixed(0)} -> ${state.health.toFixed(0)} nearest=${nearest}px`);
      }
      lastHealth = state.health;
      if (state.screen === 'title') {
        await tap(page, 'Space');
        await sleep(450);
        continue;
      }
      if (state.screen === 'paused') {
        await tap(page, 'Escape');
        await sleep(200);
        continue;
      }
      if (state.screen === 'dead' || state.screen === 'win') {
        outcome = state;
        timeline.push({ ...state, why: 'end' });
        await releaseAll(page);
        await screenshot(page, state.screen);
        log(`END ${state.screen.toUpperCase()} — ${describe(state)}`);
        break;
      }

      const sig = signature(state);
      if (sig !== lastSig) {
        lastSig = sig;
        await screenshot(page, `${state.phase}${state.night}`);
      }
      if (state.total - lastLog >= 8) {
        lastLog = state.total;
        timeline.push({ ...state, why: 'tick' });
        log(describe(state));
      }
      if (page.errors.length > 0) {
        log(`PAGE ERROR ${page.errors.join(' | ')}`);
        page.errors.length = 0;
      }

      const action = decide(state);
      if (action.mouse) await aimAt(page, state, action.mouse);
      await setMove(page, action.move ?? { x: 0, y: 0 });
      if (action.press) {
        const gap = action.press === 'KeyE' ? 360 : action.press === 'Space' ? 430 : 0;
        const pressed = await tap(page, action.press, gap);
        if (pressed && action.press !== 'Space') log(`${action.why ?? 'press'} ${action.press}`);
      }
      await sleep(TICK);
    }
    if (!outcome) {
      const state = await page.evaluate(SNAPSHOT);
      outcome = state;
      await screenshot(page, 'timeout');
      log(`TIMEOUT at ${describe(state)}`);
    }
    const summary = {
      seed: Number.isInteger(SEED) ? SEED : outcome?.seed ?? null,
      outcome: outcome?.screen ?? 'timeout',
      playedSeconds: Number((outcome?.total ?? 0).toFixed(1)),
      stats: outcome?.stats ?? null,
      best: outcome?.best ?? null,
      beaconLit: outcome?.beaconLit ?? null,
      errors: page.errors,
      shots: shotCount,
      timeline: timeline.map((entry) => ({
        t: Number(entry.total?.toFixed(1)),
        phase: entry.phase,
        night: entry.night,
        health: entry.health,
        hunger: entry.hunger,
        fuel: entry.fuel,
        inv: entry.inv,
        crafted: entry.crafted,
        kills: entry.stats?.killed,
        gathered: entry.stats?.gathered,
        landFrac: entry.landFrac,
        hollows: entry.hollows?.map((h) => Number(h.d.toFixed(0))),
      })),
    };
    writeFileSync('shots-raw/e2e-result.json', JSON.stringify(summary, null, 2));
    log(`summary written: ${summary.outcome}, ${summary.playedSeconds}s, ${summary.stats?.gathered} gathered, ${summary.stats?.killed} released`);
    await page.close();
  } finally {
    await browser.stop();
  }
  process.exitCode = outcome?.screen === 'win' ? 0 : 1;
}

main().catch((error) => {
  console.error(`e2e failed: ${error.stack ?? error.message}`);
  process.exitCode = 1;
});

// Development-only: a deliberately hostile night, played through the same real key events a person
// uses. The lamplighter gathers berries by day, then walks into the first night's pack and lets it
// land hits until the body warning appears, then keeps going until the warning escalates, then eats
// back out of danger. No state is edited: every hit and berry is the game's own.
import { mkdirSync, writeFileSync } from 'node:fs';
import { launch, sleep } from './cdp.mjs';

const BASE = process.env.SHOT_BASE || 'http://localhost:8080';
const SEED = Number.parseInt(process.env.LOW_SEED ?? '20261202', 10);
const MAX_MS = 5 * 60 * 1000;
const TICK = 90;

const KEY = {
  KeyW: { key: 'w', keyCode: 87 },
  KeyA: { key: 'a', keyCode: 65 },
  KeyS: { key: 's', keyCode: 83 },
  KeyD: { key: 'd', keyCode: 68 },
  KeyE: { key: 'e', keyCode: 69 },
  KeyQ: { key: 'q', keyCode: 81 },
  Space: { key: ' ', keyCode: 32 },
  Escape: { key: 'Escape', keyCode: 27 },
};

const SNAPSHOT = `(() => {
  const s = window.__mirelight.state;
  const w = s.world;
  const depthAt = (x, y) => {
    const col = Math.floor(x / w.tile);
    const row = Math.floor(y / w.tile);
    if (col < 0 || row < 0 || col >= w.cols || row >= w.rows) return 1.4;
    return w.depth[row * w.cols + col];
  };
  let berry = null;
  for (const node of w.resources) {
    if (node.spent || node.kind !== 'berry') continue;
    if (depthAt(node.x, node.y) > w.landFrac + 0.02) continue;
    const d = Math.hypot(node.x - s.player.x, node.y - s.player.y);
    if (!berry || d < berry.d) berry = { x: node.x, y: node.y, d };
  }
  const hollows = s.creatures
    .filter((h) => !h.dead)
    .map((h) => ({ x: h.x, y: h.y, d: Math.hypot(h.x - s.player.x, h.y - s.player.y) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, 8);
  return {
    seed: s.seed, screen: s.screen, phase: s.clock.phase, night: s.clock.night,
    total: s.clock.total, remaining: Math.max(0, s.clock.length - s.clock.time),
    health: s.player.health, hunger: s.player.hunger, fuel: s.player.fuel,
    inv: { ...s.inventory },
    px: s.player.x, py: s.player.y, cx: w.centreX, cy: w.centreY,
    inWater: depthAt(s.player.x, s.player.y) > w.landFrac,
    berry, hollows,
  };
})()`;

const held = new Set();
const captures = [];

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

async function setMove(page, vec) {
  const want = new Set();
  if (vec.x > 0.3) want.add('KeyD');
  if (vec.x < -0.3) want.add('KeyA');
  if (vec.y > 0.3) want.add('KeyS');
  if (vec.y < -0.3) want.add('KeyW');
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

async function tap(page, code) {
  const spec = KEY[code];
  await page.key(code, spec.key, spec.keyCode);
}

async function shot(page, name, state) {
  const { data } = await page.socket.send('Page.captureScreenshot', { format: 'jpeg', quality: 88 });
  const file = `shots-raw/lowhealth-${name}.jpg`;
  writeFileSync(file, Buffer.from(data, 'base64'));
  const entry = {
    file,
    health: state ? Number(state.health.toFixed(1)) : null,
    hunger: state ? Number(state.hunger.toFixed(1)) : null,
    fuel: state ? Number(state.fuel.toFixed(1)) : null,
    phase: state?.phase ?? null,
    night: state?.night ?? null,
    remaining: state ? Number(state.remaining.toFixed(1)) : null,
  };
  captures.push(entry);
  log(`shot ${file} hp=${entry.health} fuel=${entry.fuel} left=${entry.remaining}`);
  return entry;
}

/** Run away from everything nearby, then capture a few frames so the pulsing band is visible. */
async function fleeAndBurst(page, label, count, gap) {
  const state = await page.evaluate(SNAPSHOT);
  let x = 0;
  let y = 0;
  for (const hollow of state.hollows) {
    if (hollow.d > 260) continue;
    const away = direction(state.px, state.py, hollow.x, hollow.y);
    const weight = 1 - hollow.d / 260;
    x -= away.x * (1 + weight);
    y -= away.y * (1 + weight);
  }
  if (Math.hypot(x, y) < 0.1) {
    x = state.px - state.cx;
    y = state.py - state.cy;
  }
  await setMove(page, { x, y });
  await sleep(260);
  for (let i = 0; i < count; i += 1) {
    const now = await page.evaluate(SNAPSHOT);
    await shot(page, `${label}-${i + 1}`, now);
    if (gap > 0 && i < count - 1) await sleep(gap);
  }
  await releaseAll(page);
}

async function main() {
  mkdirSync('shots-raw', { recursive: true });
  const browser = await launch();
  let summary = null;
  try {
    const page = await browser.open(`${BASE}/?seed=${SEED}`);
    for (let i = 0; i < 50; i += 1) {
      if (await page.evaluate('Boolean(window.__mirelight)')) break;
      await sleep(200);
    }
    await sleep(500);
    let state = await page.evaluate(SNAPSHOT);
    if (state.screen === 'title') {
      await tap(page, 'Space');
      await sleep(600);
      state = await page.evaluate(SNAPSHOT);
    }
    log(`run started seed=${state.seed} screen=${state.screen} hp=${state.health} fuel=${state.fuel}`);

    let stage = 'gather';
    let lastHealth = state.health;
    let lastGather = 0;
    let topped = false;
    let lowAt = null;
    let failAt = null;
    let healedAt = null;
    const started = Date.now();

    while (Date.now() - started < MAX_MS) {
      const s = await page.evaluate(SNAPSHOT);
      if (s.health < lastHealth - 0.5) {
        const nearest = s.hollows[0] ? `${s.hollows[0].d.toFixed(0)}px` : '-';
        log(`hit hp ${lastHealth.toFixed(1)} -> ${s.health.toFixed(1)} nearest=${nearest}`);
      }
      lastHealth = s.health;

      if (s.screen === 'dead') {
        await releaseAll(page);
        await shot(page, 'dead', s);
        summary = { outcome: 'dead', stage, lowAt, failAt, healedAt };
        log(`died at hp=${s.health.toFixed(1)} stage=${stage}`);
        break;
      }
      if (s.screen === 'title') {
        await tap(page, 'Space');
        await sleep(500);
        continue;
      }
      if (s.screen === 'paused') {
        await tap(page, 'Escape');
        await sleep(200);
        continue;
      }

      if (s.phase === 'day' && stage === 'gather') {
        if (s.night !== 1 || s.remaining < 7) {
          await releaseAll(page);
          stage = 'wait';
          continue;
        }
        if (s.inv.berry >= 9) {
          await releaseAll(page);
          stage = 'wait';
          log(`gathered ${s.inv.berry} berries; waiting for nightfall`);
          continue;
        }
        const berry = s.berry;
        if (!berry) {
          await setMove(page, { x: 0, y: 0 });
          await sleep(TICK);
          continue;
        }
        if (s.inWater) {
          await setMove(page, direction(s.px, s.py, s.cx, s.cy));
          await sleep(TICK);
          continue;
        }
        if (berry.d > 34) {
          await setMove(page, direction(s.px, s.py, berry.x, berry.y));
          await sleep(TICK);
          continue;
        }
        await releaseAll(page);
        if (Date.now() - lastGather > 430) {
          await tap(page, 'KeyE');
          lastGather = Date.now();
          log(`gather at berry node (inv=${s.inv.berry})`);
        }
        await sleep(TICK);
        continue;
      }

      if (s.phase === 'night' && stage === 'gather') {
        await releaseAll(page);
        stage = 'tank';
        log(`nightfall; tanking the pack at hp=${s.health.toFixed(1)} inv=${s.inv.berry}`);
      }
      if (s.phase === 'night' && stage === 'wait') {
        stage = 'tank';
        log(`nightfall; tanking the pack at hp=${s.health.toFixed(1)} inv=${s.inv.berry}`);
      }

      if (stage === 'tank') {
        if (s.health <= 38) {
          lowAt = s.health;
          log(`LOW at hp=${s.health.toFixed(1)} — backing off to read the band`);
          await fleeAndBurst(page, 'low', 4, 220);
          stage = 'tank2';
          continue;
        }
        const hollow = s.hollows[0];
        if (hollow) await setMove(page, direction(s.px, s.py, hollow.x, hollow.y));
        else await setMove(page, direction(s.px, s.py, s.cx, s.cy, 80));
        await sleep(TICK);
        continue;
      }

      if (stage === 'tank2') {
        if (s.health <= 17.5) {
          failAt = s.health;
          log(`FAILING at hp=${s.health.toFixed(1)} — backing off to read the band`);
          await fleeAndBurst(page, 'failing', 4, 220);
          stage = 'heal';
          continue;
        }
        // One berry before the last hit keeps the failing frame off the floor.
        if (!topped && s.health > 17.5 && s.health <= 22.5 && s.inv.berry >= 7) {
          await releaseAll(page);
          await tap(page, 'KeyQ');
          topped = true;
          log(`top-up berry at hp=${s.health.toFixed(1)} -> ${(s.health + 4).toFixed(1)}`);
          await sleep(160);
          continue;
        }
        const hollow = s.hollows[0];
        if (hollow) await setMove(page, direction(s.px, s.py, hollow.x, hollow.y));
        else await setMove(page, direction(s.px, s.py, s.cx, s.cy, 80));
        await sleep(TICK);
        continue;
      }

      if (stage === 'heal' || stage === 'done') {
        await releaseAll(page);
        if (stage === 'heal') {
          const berries = Math.min(s.inv.berry, 9);
          for (let i = 0; i < berries; i += 1) await tap(page, 'KeyQ');
          await sleep(700);
          const after = await page.evaluate(SNAPSHOT);
          healedAt = after.health;
          await shot(page, 'healed', after);
          log(`ate ${berries} berries: hp=${after.health.toFixed(1)} inv=${after.inv.berry}`);
          stage = 'done';
          summary = { outcome: 'exercised', lowAt, failAt, healedAt, berriesLeft: after.inv.berry };
          break;
        }
      }

      await sleep(TICK);
    }

    if (!summary) {
      const s = await page.evaluate(SNAPSHOT);
      await shot(page, 'timeout', s);
      summary = { outcome: 'timeout', stage, lowAt, failAt, healedAt, hp: s.health };
      log(`TIMEOUT at stage=${stage} hp=${s.health.toFixed(1)} phase=${s.phase}`);
    }

    const result = {
      seed: SEED,
      ...summary,
      errors: page.errors,
      captures,
    };
    writeFileSync('shots-raw/lowhealth-result.json', JSON.stringify(result, null, 2));
    log(`summary: ${result.outcome} lowAt=${lowAt} failAt=${failAt} healedAt=${healedAt} errors=${page.errors.length}`);
    await page.close();
  } finally {
    await browser.stop();
  }
  process.exitCode = summary?.outcome === 'exercised' ? 0 : 1;
}

main().catch((error) => {
  console.error(`low-health run failed: ${error.stack ?? error.message}`);
  process.exitCode = 1;
});

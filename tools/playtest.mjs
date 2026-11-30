// Development-only browser play test: loads the game with no shot parameter, starts it with a real
// Space key event, then drives the gather, craft, eat and stoke keys and reads the state back
// through the page. A check here means the input wiring works, not just the simulation modules.
import { launch, sleep } from './cdp.mjs';

const BASE = process.env.SHOT_BASE || 'http://localhost:8080';
let failures = 0;

function check(label, condition, detail = '') {
  if (condition) console.log(`ok   ${label}`);
  else {
    failures += 1;
    console.log(`FAIL ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

async function main() {
  const browser = await launch();
  try {
    const page = await browser.open(`${BASE}/`);
    await sleep(800);
    check('the title screen shows', (await page.evaluate('window.__mirelight.state.screen')) === 'title');

    await page.key('Space', ' ', 32);
    await sleep(300);
    check('Space starts a run', (await page.evaluate('window.__mirelight.state.screen')) === 'play');

    // Put the lamplighter on a node without moving the camera logic: the node is real, the reach is real.
    const kind = await page.evaluate(`(() => {
      const s = window.__mirelight.state;
      const n = s.world.resources.find((node) => !node.spent && node.kind === 'reed');
      s.player.x = n.x; s.player.y = n.y;
      return n.kind;
    })()`);
    check('a reed node was found', kind === 'reed', kind);
    const before = await page.evaluate('window.__mirelight.state.inventory.reed');
    await page.key('KeyE', 'e', 69);
    await sleep(200);
    const after = await page.evaluate('window.__mirelight.state.inventory.reed');
    check('E gathers reed', after === before + 1, `${before} -> ${after}`);

    await page.evaluate('window.__mirelight.state.inventory.reed = 10; window.__mirelight.state.inventory.flint = 4; window.__mirelight.state.inventory.resin = 4');
    await page.key('Digit2', '2', 50);
    await sleep(200);
    check('2 crafts the spear', (await page.evaluate('window.__mirelight.state.crafted.spear')) === true);

    const fuelBefore = await page.evaluate('window.__mirelight.state.player.fuel');
    await page.key('KeyF', 'f', 70);
    await sleep(200);
    const fuelAfter = await page.evaluate('window.__mirelight.state.player.fuel');
    check('F stokes the lantern with resin', fuelAfter > fuelBefore, `${fuelBefore} -> ${fuelAfter}`);

    await page.evaluate('window.__mirelight.state.inventory.berry = 3; window.__mirelight.state.player.hunger = 20');
    await page.key('KeyQ', 'q', 81);
    await sleep(200);
    check('Q eats a berry', (await page.evaluate('window.__mirelight.state.player.hunger')) > 20);

    // A few seconds of real play, then look for console errors and a moving clock.
    await sleep(2500);
    const clock = await page.evaluate('window.__mirelight.state.clock.total');
    check('the clock advances in play', clock > 2, `total ${clock}`);
    check('no page errors', page.errors.length === 0, page.errors.join(' | '));

    const hud = await page.evaluate('document.querySelector("canvas").width > 0 && document.querySelector("canvas").height > 0');
    check('the canvas is sized', hud);
    await page.close();
  } finally {
    await browser.stop();
  }
  console.log(failures === 0 ? '\nplay test passed' : `\n${failures} play check(s) failed`);
  process.exitCode = failures === 0 ? 0 : 1;
}

main().catch((error) => {
  console.error(`playtest failed: ${error.message}`);
  process.exitCode = 1;
});

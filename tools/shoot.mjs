// Development-only screenshot driver: opens one of Mirelight's staged scenes in headless Chrome,
// waits for the game to report a painted frame, and saves the page as a JPEG at 1280x720. It writes
// screenshots/; it is not part of the game and is never served.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launch, sleep } from './cdp.mjs';

const BASE = process.env.SHOT_BASE || 'http://localhost:8080';

async function main() {
  const shots = process.argv.slice(2);
  if (shots.length === 0) shots.push('cover');
  mkdirSync('screenshots', { recursive: true });
  const browser = await launch();
  try {
    for (const shot of shots) {
      const name = shot.replace(/[^a-z0-9-]/gi, '');
      const page = await browser.open(`${BASE}/?shot=${name}&seed=7`);
      const deadline = Date.now() + 15000;
      let ready = false;
      while (Date.now() < deadline) {
        await sleep(120);
        ready = await page.evaluate('window.__shotReady === true').catch(() => false);
        if (ready) break;
      }
      if (!ready) throw new Error(`${name}: the game never reported a painted frame (${page.errors.join(' | ')})`);
      const frame = await page.socket.send('Page.captureScreenshot', { format: 'jpeg', quality: 92, fromSurface: true });
      const file = path.resolve('screenshots', `${name}.jpg`);
      writeFileSync(file, Buffer.from(frame.data, 'base64'));
      console.log(`${name}: ${file} (${Buffer.byteLength(frame.data, 'base64')} bytes)`);
      if (page.errors.length > 0) console.log(`  console: ${page.errors.join(' | ')}`);
      await page.close();
    }
  } finally {
    await browser.stop();
  }
}

main().catch((error) => {
  console.error(`shoot failed: ${error.message}`);
  process.exitCode = 1;
});

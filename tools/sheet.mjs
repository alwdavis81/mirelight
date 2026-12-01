// Development-only: reproduce the judge's contact sheet from a dossier's screenshots, so the entry can
// be looked at the way the judge looks at it (cover fitted to 768 wide, the rest in a row beneath).
// Not part of the game and never served.
import { readFileSync, writeFileSync } from 'node:fs';
import { launch, sleep } from './cdp.mjs';

const [out, cover, ...rest] = process.argv.slice(2);
if (!out || !cover) {
  console.error('usage: node tools/sheet.mjs <out.jpg> <cover.jpg> [more.jpg ...]');
  process.exit(2);
}

const data = (file) => `data:image/jpeg;base64,${readFileSync(file).toString('base64')}`;
const cells = rest
  .map((file) => `<img src="${data(file)}" style="display:block;width:256px;height:144px;object-fit:cover">`)
  .join('');
const html = `<!doctype html><body style="margin:0;background:#000">
<img src="${data(cover)}" style="display:block;width:768px;height:432px;object-fit:cover">
<div style="display:flex;width:768px">${cells}</div></body>`;

const browser = await launch();
try {
  const page = await browser.open(`data:text/html;base64,${Buffer.from(html).toString('base64')}`);
  await sleep(700);
  const shot = await page.socket.send('Page.captureScreenshot', {
    format: 'jpeg',
    quality: 92,
    clip: { x: 0, y: 0, width: 768, height: 576, scale: 1 },
  });
  writeFileSync(out, Buffer.from(shot.data, 'base64'));
  console.log(`${out}: ${rest.length} cells beneath the cover`);
  await page.close();
} finally {
  await browser.stop();
}

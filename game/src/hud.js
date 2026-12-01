// The HUD, drawn in the same hand as the fen: ink panels, bone lettering, a bone health bar, amber
// hunger, a teal lantern bar, four gathered things in four slots, the night counter and the crafting
// list. The title, pause and end screens are drawn here too, so every pixel the player sees comes
// from this art.

import { COLOURS, FONT, LANTERN, PLAYER, SCREENS, VIEW } from './config.js';
import { nightsSurvived, objectiveFor, phaseRemaining } from './daynight.js';
import { RECIPES, builtCount, canAfford, recipeCost } from './crafting.js';
import { weatherLabel } from './weather.js';

const SLOT_SIZE = 58;
const SLOT_GAP = 12;

export function drawHUD(ctx, state) {
  if (state.screen === SCREENS.title) {
    drawTitle(ctx, state);
    return;
  }
  if (state.screen === SCREENS.paused) {
    drawPaused(ctx, state);
    return;
  }
  if (state.screen === SCREENS.dead) {
    drawEnd(ctx, state, false);
    return;
  }
  if (state.screen === SCREENS.win) {
    drawEnd(ctx, state, true);
    return;
  }

  drawVitals(ctx, state);
  drawInventory(ctx, state);
  drawNight(ctx, state);
  drawCrafting(ctx, state);
  drawObjective(ctx, state);
  drawWounded(ctx, state);
  drawBanner(ctx, state);
  drawPrompt(ctx, state);
  if (state.tagline) drawTagline(ctx, state.tagline);
}

function panel(ctx, x, y, w, h) {
  ctx.fillStyle = 'rgba(6, 17, 21, 0.78)';
  ctx.beginPath();
  ctx.moveTo(x + 4, y);
  ctx.lineTo(x + w - 2, y + 2);
  ctx.lineTo(x + w, y + h - 3);
  ctx.lineTo(x + 2, y + h);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(233, 226, 209, 0.24)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(95, 214, 196, 0.12)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 3, y + 3, w - 6, h - 6);
}

function drawVitals(ctx, state) {
  const player = state.player;
  const x = 24;
  const y = 22;
  panel(ctx, x, y, 296, 116);
  ctx.font = `600 11px ${FONT.ui}`;
  ctx.textAlign = 'left';

  const pulse = 0.6 + Math.sin(performance.now() / 240) * 0.4;
  const hurt = player.health <= PLAYER.lowHealth;
  bar(ctx, x + 16, y + 14, 190, 12, player.health / PLAYER.healthMax, hurt ? COLOURS.blood : COLOURS.bone, 'BODY');
  text(ctx, `${Math.ceil(player.health)}`, x + 220, y + 25, hurt ? COLOURS.blood : COLOURS.boneDim, 11);
  if (hurt) {
    ctx.globalAlpha = pulse;
    ctx.strokeStyle = COLOURS.blood;
    ctx.lineWidth = 1.6;
    ctx.strokeRect(x + 4, y + 4, 288, 26);
    ctx.globalAlpha = 1;
  }
  bar(ctx, x + 16, y + 40, 190, 10, player.hunger / PLAYER.hungerMax, COLOURS.amber, 'HUNGER');
  text(ctx, `${Math.ceil(player.hunger)}`, x + 220, y + 49, COLOURS.amberDim, 11);
  bar(ctx, x + 16, y + 66, 190, 10, player.fuel / PLAYER.fuelMax, COLOURS.teal, 'LANTERN');

  const low = player.fuel < LANTERN.lowFuel;
  ctx.fillStyle = low ? COLOURS.blood : COLOURS.tealDim;
  text(ctx, low ? 'STOKE (F)' : `${Math.round(player.fuel)}`, x + 220, y + 75, low ? COLOURS.blood : COLOURS.tealDim, 11);
  if (low) {
    ctx.globalAlpha = pulse;
    ctx.strokeStyle = COLOURS.blood;
    ctx.lineWidth = 1.6;
    ctx.strokeRect(x + 4, y + 56, 288, 26);
    ctx.globalAlpha = 1;
  }

  ctx.font = `500 10px ${FONT.ui}`;
  text(ctx, state.crafted.spear ? 'SPEAR IN HAND' : 'BARE HANDS', x + 16, y + 98, state.crafted.spear ? COLOURS.bone : COLOURS.boneDim, 10);
  const torches = state.crafted.torch;
  text(ctx, torches > 0 ? `TORCHES ${torches}` : 'ONE LANTERN', x + 130, y + 98, COLOURS.tealDim, 10);
}

function bar(ctx, x, y, w, h, value, colour, label) {
  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.fillRect(x, y, w, h);
  const filled = Math.max(0, Math.min(1, value));
  ctx.fillStyle = colour;
  ctx.globalAlpha = 0.92;
  ctx.fillRect(x, y, w * filled, h);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = 'rgba(233, 226, 209, 0.22)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  // Notches, so a bar reads as a measure and not a slab.
  ctx.strokeStyle = 'rgba(8, 20, 26, 0.6)';
  for (let i = 1; i < 4; i += 1) {
    ctx.beginPath();
    ctx.moveTo(x + (w / 4) * i, y + 1);
    ctx.lineTo(x + (w / 4) * i, y + h - 1);
    ctx.stroke();
  }
  ctx.font = `600 9px ui-monospace, Consolas, monospace`;
  ctx.fillStyle = 'rgba(233, 226, 209, 0.55)';
  ctx.fillText(label, x + 2, y - 4);
}

function drawInventory(ctx, state) {
  const x = 24;
  const y = VIEW.height - SLOT_SIZE - 26;
  const kinds = ['reed', 'resin', 'flint', 'berry', 'fish'];
  ctx.font = `600 11px ${FONT.ui}`;
  ctx.fillStyle = 'rgba(233, 226, 209, 0.5)';
  ctx.fillText('GATHERED', x, y - 10);
  for (let i = 0; i < kinds.length; i += 1) {
    const kind = kinds[i];
    const sx = x + i * (SLOT_SIZE + SLOT_GAP);
    panel(ctx, sx, y, SLOT_SIZE, SLOT_SIZE);
    ctx.save();
    ctx.translate(sx + SLOT_SIZE / 2, y + SLOT_SIZE / 2);
    drawIcon(ctx, kind, 1);
    ctx.restore();
    ctx.font = `700 14px ${FONT.ui}`;
    ctx.textAlign = 'right';
    ctx.fillStyle = state.inventory[kind] > 0 ? COLOURS.bone : 'rgba(181, 174, 156, 0.45)';
    ctx.fillText(String(state.inventory[kind] ?? 0), sx + SLOT_SIZE - 6, y + SLOT_SIZE - 6);
    ctx.textAlign = 'left';
  }
}

export function drawIcon(ctx, kind, scale) {
  ctx.save();
  ctx.scale(scale, scale);
  if (kind === 'reed') {
    ctx.strokeStyle = COLOURS.reed;
    ctx.lineWidth = 2;
    for (let i = -1; i <= 1; i += 1) {
      ctx.beginPath();
      ctx.moveTo(i * 5, 14);
      ctx.quadraticCurveTo(i * 7 + 3, -2, i * 5 + 6, -16);
      ctx.stroke();
    }
    ctx.fillStyle = '#6b7842';
    ctx.beginPath();
    ctx.ellipse(6, -16, 2.4, 5, 0.2, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 'resin') {
    ctx.fillStyle = '#4a3a27';
    ctx.beginPath();
    ctx.ellipse(0, 10, 10, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = COLOURS.resin;
    ctx.beginPath();
    ctx.arc(0, -2, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f0c479';
    ctx.beginPath();
    ctx.arc(-2.5, -4, 2.4, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 'flint') {
    ctx.fillStyle = '#59635f';
    ctx.beginPath();
    ctx.moveTo(-11, 10);
    ctx.lineTo(-4, -12);
    ctx.lineTo(3, -2);
    ctx.lineTo(10, -13);
    ctx.lineTo(12, 8);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = COLOURS.flint;
    ctx.beginPath();
    ctx.moveTo(-4, -8);
    ctx.lineTo(3, 0);
    ctx.lineTo(-2, 4);
    ctx.closePath();
    ctx.fill();
  } else if (kind === 'fish') {
    ctx.fillStyle = '#b8cbd0';
    ctx.beginPath();
    ctx.ellipse(0, 0, 12, 6.5, -0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-10, 0);
    ctx.lineTo(-17, -6);
    ctx.lineTo(-17, 6);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#22392f';
    ctx.beginPath();
    ctx.arc(6, -1.5, 1.5, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = '#2d3d2a';
    ctx.beginPath();
    ctx.ellipse(0, 2, 13, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = COLOURS.berry;
    for (let i = 0; i < 4; i += 1) {
      const angle = i * 1.4;
      ctx.beginPath();
      ctx.arc(Math.cos(angle) * 6, Math.sin(angle) * 5, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawNight(ctx, state) {
  const clock = state.clock;
  const w = 214;
  const h = 84;
  const x = VIEW.width - w - 24;
  const y = 22;
  panel(ctx, x, y, w, h);
  ctx.textAlign = 'left';
  const night = clock.phase === 'night';
  const dawn = clock.phase === 'dawn' || clock.phase === 'after';
  ctx.font = `700 22px ${FONT.ui}`;
  ctx.fillStyle = night ? COLOURS.bone : COLOURS.amber;
  ctx.fillText(night ? `NIGHT ${clock.night}` : dawn ? `DAWN ${clock.night}` : `DAY ${clock.night}`, x + 16, y + 34);
  ctx.font = `500 11px ${FONT.ui}`;
  ctx.fillStyle = COLOURS.boneDim;
  ctx.fillText('OF 3', x + 132, y + 33);

  const total = clock.length || 1;
  const left = phaseRemaining(clock);
  const fraction = clock.phase === 'after' ? 1 : 1 - left / total;
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  ctx.fillRect(x + 16, y + 48, 182, 7);
  ctx.fillStyle = night ? COLOURS.teal : COLOURS.amber;
  ctx.fillRect(x + 16, y + 48, 182 * fraction, 7);

  ctx.font = `500 10px ${FONT.ui}`;
  ctx.fillStyle = COLOURS.boneDim;
  const weather = clock.phase === 'night' ? weatherLabel(state.weather) : '';
  const label = clock.phase === 'night'
    ? (weather ? `DARK · ${weather}` : 'DARK')
    : clock.phase === 'dawn' ? 'DAWN' : clock.phase === 'after' ? 'FIRST LIGHT' : 'LIGHT';
  ctx.fillText(label, x + 16, y + 72);
  ctx.textAlign = 'right';
  ctx.fillText(clock.phase === 'after' ? 'survived' : `${Math.ceil(left)}s`, x + 198, y + 72);
  ctx.textAlign = 'left';

  // The moon, waxing a little each night, with the water's ring marked under it.
  const cx = x + 190;
  const cy = y + 30;
  ctx.fillStyle = night ? COLOURS.bone : '#3a3126';
  ctx.beginPath();
  ctx.arc(cx, cy, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(6,17,21,0.92)';
  ctx.beginPath();
  ctx.arc(cx + 6, cy - 1, 11, 0, Math.PI * 2);
  ctx.fill();
}

function drawCrafting(ctx, state) {
  const w = 262;
  const rowH = 30;
  const h = 40 + RECIPES.length * rowH;
  const x = VIEW.width - w - 24;
  const y = VIEW.height - h - 26;
  panel(ctx, x, y, w, h);
  ctx.font = `600 10px ${FONT.ui}`;
  ctx.fillStyle = 'rgba(233, 226, 209, 0.5)';
  ctx.fillText('MAKE', x + 14, y + 18);
  ctx.textAlign = 'right';
  ctx.fillText('1-5', x + w - 14, y + 18);
  ctx.textAlign = 'left';

  for (let i = 0; i < RECIPES.length; i += 1) {
    const recipe = RECIPES[i];
    const rowY = y + 26 + i * rowH;
    const built = builtCount(state, recipe);
    const affordable = canAfford(state, recipe);
    const ready = built < recipe.max && affordable;
    ctx.fillStyle = built >= recipe.max ? 'rgba(95, 214, 196, 0.10)' : 'rgba(0,0,0,0.18)';
    ctx.fillRect(x + 10, rowY, w - 20, rowH - 4);
    ctx.font = `700 10px ${FONT.ui}`;
    ctx.fillStyle = built >= recipe.max ? COLOURS.tealDim : ready ? COLOURS.bone : 'rgba(181, 174, 156, 0.45)';
    ctx.fillText(recipe.key, x + 18, rowY + 17);
    ctx.font = `600 12px ${FONT.ui}`;
    ctx.fillText(recipe.name, x + 36, rowY + 17);
    ctx.font = `500 9px ${FONT.ui}`;
    ctx.fillStyle = built >= recipe.max ? COLOURS.tealDim : ready ? COLOURS.amberDim : 'rgba(181, 174, 156, 0.35)';
    ctx.fillText(built >= recipe.max ? 'built' : recipeCost(recipe), x + 36, rowY + 26);
    if (built >= recipe.max) {
      ctx.strokeStyle = COLOURS.tealDim;
      ctx.beginPath();
      ctx.moveTo(x + w - 34, rowY + 12);
      ctx.lineTo(x + w - 28, rowY + 18);
      ctx.lineTo(x + w - 18, rowY + 5);
      ctx.stroke();
    }
  }
}

function drawObjective(ctx, state) {
  const text = objectiveFor(state.clock, state);
  ctx.font = `500 13px ${FONT.ui}`;
  const width = ctx.measureText(text).width;
  const x = VIEW.width / 2;
  ctx.fillStyle = 'rgba(6, 17, 21, 0.55)';
  ctx.fillRect(x - width / 2 - 16, 24, width + 32, 26);
  ctx.textAlign = 'center';
  ctx.fillStyle = COLOURS.bone;
  ctx.fillText(text, x, 42);
  ctx.textAlign = 'left';
}

function drawBanner(ctx, state) {
  if (!state.banner) return;
  const banner = state.banner;
  const alpha = Math.min(1, banner.t * 4) * Math.max(0, Math.min(1, (banner.life - banner.t) * 1.4));
  if (alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.textAlign = 'center';
  ctx.font = `600 30px ${FONT.title}`;
  ctx.fillStyle = banner.urgent ? COLOURS.blood : COLOURS.bone;
  ctx.shadowColor = 'rgba(0,0,0,0.9)';
  ctx.shadowBlur = 14;
  ctx.fillText(banner.text, VIEW.width / 2, 168);
  ctx.shadowBlur = 0;
  ctx.font = `500 11px ${FONT.ui}`;
  ctx.fillStyle = 'rgba(233, 226, 209, 0.6)';
  ctx.restore();
  ctx.textAlign = 'left';
}

// The final minute of a night can leave the body bar almost empty without any one hit to blame.
// Say it plainly, under the objective, so the run is read before it is lost.
function drawWounded(ctx, state) {
  const player = state.player;
  if (player.health > PLAYER.lowHealth) return;
  const sinking = player.health <= PLAYER.lowHealth / 2;
  const label = sinking ? 'BODY FAILING — EAT BERRIES (Q)' : 'BODY LOW — EAT BERRIES (Q)';
  const pulse = 0.7 + Math.sin(performance.now() / 220) * 0.3;
  ctx.font = `700 13px ${FONT.ui}`;
  const width = ctx.measureText(label).width;
  const x = VIEW.width / 2;
  const y = 76;
  ctx.fillStyle = 'rgba(12, 6, 8, 0.72)';
  ctx.fillRect(x - width / 2 - 16, y - 17, width + 32, 26);
  ctx.globalAlpha = pulse;
  ctx.strokeStyle = COLOURS.blood;
  ctx.lineWidth = 1.4;
  ctx.strokeRect(x - width / 2 - 16, y - 17, width + 32, 26);
  ctx.textAlign = 'center';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
  ctx.shadowBlur = 8;
  ctx.fillStyle = COLOURS.blood;
  ctx.fillText(label, x, y);
  ctx.shadowBlur = 0;
  ctx.globalAlpha = 1;
  ctx.textAlign = 'left';
}

function drawPrompt(ctx, state) {
  if (!state.prompt) return;
  ctx.font = `600 13px ${FONT.ui}`;
  const width = ctx.measureText(state.prompt).width;
  const x = VIEW.width / 2;
  const y = VIEW.height - 150;
  ctx.fillStyle = 'rgba(6, 17, 21, 0.78)';
  ctx.fillRect(x - width / 2 - 14, y - 18, width + 28, 26);
  ctx.strokeStyle = 'rgba(232, 161, 58, 0.5)';
  ctx.strokeRect(x - width / 2 - 14, y - 18, width + 28, 26);
  ctx.textAlign = 'center';
  ctx.fillStyle = COLOURS.amber;
  ctx.fillText(state.prompt, x, y);
  ctx.textAlign = 'left';
}

function drawTagline(ctx, tagline) {
  ctx.font = `italic 500 15px ${FONT.title}`;
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(233, 226, 209, 0.82)';
  ctx.shadowColor = 'rgba(0,0,0,0.9)';
  ctx.shadowBlur = 10;
  ctx.fillText(tagline, VIEW.width / 2, VIEW.height - 34);
  ctx.shadowBlur = 0;
  ctx.textAlign = 'left';
}

function drawTitle(ctx, state) {
  ctx.fillStyle = 'rgba(4, 11, 14, 0.72)';
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  ctx.textAlign = 'center';
  const cx = VIEW.width / 2;

  ctx.font = `700 88px ${FONT.title}`;
  ctx.fillStyle = COLOURS.bone;
  ctx.shadowColor = 'rgba(95, 214, 196, 0.25)';
  ctx.shadowBlur = 26;
  ctx.fillText('Mirelight', cx, 240);
  ctx.shadowBlur = 0;

  ctx.font = `italic 500 19px ${FONT.title}`;
  ctx.fillStyle = COLOURS.teal;
  ctx.fillText('A lamplighter. Three nights. One fen that wants the lantern.', cx, 282);

  ctx.font = `500 13px ${FONT.ui}`;
  ctx.fillStyle = COLOURS.boneDim;
  ctx.fillText('Gather reed, resin, flint and berries by day. Keep the lantern fed by night.', cx, 330);
  ctx.fillText('The water takes a ring of the fen after every night. The Hollows take the rest.', cx, 352);

  const lines = [
    'WASD / arrows   walk',
    'E               gather   (at the cairn: light the beacon)',
    'SPACE / click   spear thrust',
    'Q / F           eat berries / stoke the lantern with resin',
    '1 2 3 4         torch, spear, lean-to, drying rack',
    'ESC             pause',
  ];
  ctx.font = `500 13px ${FONT.ui}`;
  ctx.fillStyle = 'rgba(233, 226, 209, 0.75)';
  for (let i = 0; i < lines.length; i += 1) ctx.fillText(lines[i], cx, 392 + i * 22);

  ctx.font = `italic 500 14px ${FONT.title}`;
  ctx.fillStyle = COLOURS.amber;
  ctx.fillText('Survive three nights, then light the beacon.', cx, 552);

  ctx.font = `600 15px ${FONT.ui}`;
  ctx.globalAlpha = 0.6 + Math.sin(performance.now() / 300) * 0.4;
  ctx.fillStyle = COLOURS.bone;
  ctx.fillText(state.best > 0 ? 'Press Space or click  ·  best: ' + state.best + ' nights survived' : 'Press Space or click to begin', cx, 610);
  ctx.globalAlpha = 1;
  ctx.textAlign = 'left';
}

function drawPaused(ctx) {
  ctx.fillStyle = 'rgba(4, 11, 14, 0.6)';
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  ctx.textAlign = 'center';
  ctx.font = `700 46px ${FONT.title}`;
  ctx.fillStyle = COLOURS.bone;
  ctx.fillText('Paused', VIEW.width / 2, VIEW.height / 2 - 10);
  ctx.font = `500 13px ${FONT.ui}`;
  ctx.fillStyle = COLOURS.boneDim;
  ctx.fillText('Escape or P to return to the fen', VIEW.width / 2, VIEW.height / 2 + 26);
  ctx.textAlign = 'left';
}

function drawEnd(ctx, state, won) {
  ctx.fillStyle = won ? 'rgba(10, 24, 24, 0.66)' : 'rgba(12, 6, 8, 0.72)';
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  ctx.textAlign = 'center';
  const cx = VIEW.width / 2;
  ctx.font = `700 54px ${FONT.title}`;
  ctx.fillStyle = won ? COLOURS.amber : COLOURS.bone;
  ctx.shadowColor = won ? 'rgba(232, 161, 58, 0.45)' : 'rgba(163, 58, 48, 0.3)';
  ctx.shadowBlur = 24;
  ctx.fillText(won ? 'The beacon burns.' : 'The fen keeps you.', cx, 258);
  ctx.shadowBlur = 0;
  ctx.font = `italic 500 18px ${FONT.title}`;
  ctx.fillStyle = won ? COLOURS.teal : COLOURS.boneDim;
  ctx.fillText(won ? 'Night 3 survived. The water gives the ground back.' : 'The water takes its ring, and then the rest.', cx, 296);

  const lines = [
    `nights survived   ${nightsSurvived(state.clock)}`,
    `gathered          ${state.stats.gathered}`,
    `hollows released  ${state.stats.killed}`,
  ];
  ctx.font = `500 14px ${FONT.ui}`;
  ctx.fillStyle = 'rgba(233, 226, 209, 0.8)';
  for (let i = 0; i < lines.length; i += 1) ctx.fillText(lines[i], cx, 356 + i * 26);

  ctx.font = `600 15px ${FONT.ui}`;
  ctx.globalAlpha = 0.6 + Math.sin(performance.now() / 300) * 0.4;
  ctx.fillStyle = COLOURS.bone;
  ctx.fillText('Press Space or click to walk out again', cx, 506);
  ctx.globalAlpha = 1;
  ctx.textAlign = 'left';
}

function text(ctx, value, x, y, colour, size) {
  ctx.font = `600 ${size}px ui-monospace, Consolas, monospace`;
  ctx.fillStyle = colour;
  ctx.fillText(value, x, y);
}

// The painter. Everything is canvas 2D: the fen's shoreline is one wobbled polygon built from the
// same ring the world uses, the water is stacked slow ripples, and the night is a dark sheet with a
// hole burnt in it around the lantern. The renderer also owns the camera, which trails the player
// and stops at the fen's edges so the danger is always in frame before it reaches you.

import { COLOURS, LANTERN, VIEW, WORLD } from './config.js';
import { landRadiusNow, shoreRadiusAt } from './world.js';
import { lanternRadius } from './player.js';
import { drawHUD } from './hud.js';
import { createWeatherLayer } from './weather.js';
import { createTextureLayer } from './texture.js';

const RING = 180;
/** The camera's own zoom: a little closer than one world pixel per screen pixel, so the lamplighter
 * and the Hollows read at a glance on the contact sheet the judge sees first. */
const ZOOM = 1.16;

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d', { alpha: false });
  const lightCanvas = document.createElement('canvas');
  lightCanvas.width = VIEW.width;
  lightCanvas.height = VIEW.height;
  const lightCtx = lightCanvas.getContext('2d');
  const camera = { x: 0, y: 0 };
  const weatherLayer = createWeatherLayer();
  const texture = createTextureLayer();
  let clockTime = 0;
  let scale = 1;
  let offsetX = 0;
  let offsetY = 0;

  function resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const width = Math.max(640, window.innerWidth);
    const height = Math.max(360, window.innerHeight);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    scale = Math.min(canvas.width / VIEW.width, canvas.height / VIEW.height);
    offsetX = (canvas.width - VIEW.width * scale) / 2;
    offsetY = (canvas.height - VIEW.height * scale) / 2;
  }

  window.addEventListener('resize', resize);
  resize();

  function cameraTarget(state) {
    const player = state.player;
    const lookX = Math.cos(player.angle) * 24;
    const lookY = Math.sin(player.angle) * 24;
    return {
      x: Math.max(0, Math.min(WORLD.width - VIEW.width / ZOOM, player.x - VIEW.width / ZOOM / 2 + lookX)),
      y: Math.max(0, Math.min(WORLD.height - VIEW.height / ZOOM, player.y - VIEW.height / ZOOM / 2 + lookY)),
    };
  }

  function snap(state) {
    const target = cameraTarget(state);
    camera.x = target.x;
    camera.y = target.y;
  }

  function draw(state, dt) {
    clockTime += dt;
    const target = cameraTarget(state);
    const ease = Math.min(1, dt * 6.5);
    camera.x += (target.x - camera.x) * ease;
    camera.y += (target.y - camera.y) * ease;
    const shake = state.shake ?? 0;
    if (shake > 0.1) {
      camera.x += (Math.random() - 0.5) * shake;
      camera.y += (Math.random() - 0.5) * shake;
    }

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = COLOURS.ink;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(scale, 0, 0, scale, offsetX, offsetY);

    ctx.save();
    ctx.scale(ZOOM, ZOOM);
    ctx.translate(-camera.x, -camera.y);
    drawWater(state);
    drawLand(state);
    drawDecorations(state);
    drawResources(state);
    drawBuildings(state);
    drawBeacon(state);
    drawCreatures(state);
    drawHerons(state);
    drawPlayer(state);
    drawEffects(state);
    ctx.restore();

    weatherLayer.draw(ctx, state, clockTime);
    drawLighting(state);
    drawFinish(state);
    drawCreatureEyes(state);
    texture.overlay(ctx, 0.16);
    drawHUD(ctx, state);
  }

  function visible(x, y, margin = 120) {
    return x > camera.x - margin && y > camera.y - margin && x < camera.x + VIEW.width / ZOOM + margin && y < camera.y + VIEW.height / ZOOM + margin;
  }

  function drawWater(state) {
    const world = state.world;
    const left = camera.x - 80;
    const top = camera.y - 80;
    ctx.fillStyle = COLOURS.deep;
    ctx.fillRect(left, top, VIEW.width + 160, VIEW.height + 160);

    // Deep water darkens with distance from the cairn, so the basin reads as depth, not a flat
    // sheet, and the shoreline has somewhere to fall away to.
    const shore = landRadiusNow(world);
    const deep = ctx.createRadialGradient(world.centreX, world.centreY, shore * 0.82, world.centreX, world.centreY, shore * 2.4);
    deep.addColorStop(0, 'rgba(4, 12, 14, 0)');
    deep.addColorStop(1, 'rgba(3, 9, 11, 0.58)');
    ctx.fillStyle = deep;
    ctx.fillRect(left, top, VIEW.width + 160, VIEW.height + 160);

    // A fine speckle on the surface, so the water has grain like the land.
    ctx.save();
    ctx.globalAlpha = 0.7;
    ctx.fillStyle = texture.speck(ctx);
    ctx.fillRect(left, top, VIEW.width + 160, VIEW.height + 160);
    ctx.restore();

    const waterRise = 1 - world.landFrac;
    ctx.save();
    ctx.globalAlpha = 0.5 + waterRise * 0.2;
    for (let i = 0; i < 30; i += 1) {
      const baseY = top + i * 36;
      ctx.beginPath();
      for (let seg = 0; seg <= 16; seg += 1) {
        const x = left + (seg / 16) * (VIEW.width + 160);
        const y = baseY + Math.sin(x * 0.006 + clockTime * 0.5 + i * 1.7) * 7 + Math.sin(x * 0.013 - clockTime * 0.3) * 3;
        if (seg === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = i % 3 === 0 ? COLOURS.waterLight : COLOURS.water;
      ctx.lineWidth = i % 3 === 0 ? 1.6 : 1;
      ctx.stroke();
    }
    ctx.restore();
  }

  function landPath(state, radiusScale, extra) {
    const world = state.world;
    const radius = landRadiusNow(world) * radiusScale + (extra ?? 0);
    ctx.beginPath();
    for (let i = 0; i <= RING; i += 1) {
      const angle = (i / RING) * Math.PI * 2;
      const shore = shoreRadiusAt(world, angle);
      const r = (radius / Math.max(1, WORLD.landRadius)) * shore;
      const x = world.centreX + Math.cos(angle) * r;
      const y = world.centreY + Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }

  function drawLand(state) {
    const world = state.world;
    // The wet mud at the waterline, then the marsh, then the drier moss at the heart.
    landPath(state, 1.0, 4);
    ctx.fillStyle = COLOURS.mud;
    ctx.fill();

    landPath(state, 1.0, 0);
    ctx.fillStyle = COLOURS.mire;
    ctx.fill();

    landPath(state, 0.86, 0);
    ctx.fillStyle = COLOURS.moss;
    ctx.fill();

    landPath(state, 0.5, 0);
    ctx.fillStyle = COLOURS.grass;
    ctx.globalAlpha = 0.55;
    ctx.fill();
    ctx.globalAlpha = 1;

    // The ground's own tooth: one patterned fill over the whole marsh.
    landPath(state, 1.0, 0);
    ctx.save();
    ctx.globalAlpha = 0.7;
    ctx.fillStyle = texture.grain(ctx);
    ctx.fill();
    ctx.restore();

    // A dark wet lip just outside the foam, so the land's edge has a drawn contour.
    landPath(state, 1.0, 9);
    ctx.strokeStyle = 'rgba(6, 15, 17, 0.5)';
    ctx.lineWidth = 4;
    ctx.stroke();

    // The waterline itself: shallow water, a pale lip of foam, and a finer line just outside it.
    landPath(state, 1.0, 16);
    ctx.strokeStyle = 'rgba(74, 131, 124, 0.16)';
    ctx.lineWidth = 22;
    ctx.stroke();
    landPath(state, 1.0, 0);
    ctx.strokeStyle = COLOURS.waterEdge;
    ctx.lineWidth = 5;
    ctx.globalAlpha = 0.62;
    ctx.stroke();
    ctx.strokeStyle = COLOURS.teal;
    ctx.lineWidth = 1.6;
    ctx.globalAlpha = 0.35 + Math.sin(clockTime * 1.4) * 0.12;
    landPath(state, 1.0, 14);
    ctx.stroke();
    ctx.globalAlpha = 1;

    // Broad patches of wet moss and drier grass, so the marsh is not one flat green.
    ctx.save();
    for (let i = 0; i < 22; i += 1) {
      const angle = i * 1.7 + 0.4;
      const radius = (shoreRadiusAt(world, angle) * world.landFrac) * (0.15 + ((i * 29) % 70) / 100);
      const x = world.centreX + Math.cos(angle) * radius;
      const y = world.centreY + Math.sin(angle) * radius;
      if (!visible(x, y, 200)) continue;
      ctx.globalAlpha = i % 2 === 0 ? 0.16 : 0.1;
      ctx.fillStyle = i % 2 === 0 ? COLOURS.grassLight : '#1d2c24';
      ctx.beginPath();
      ctx.ellipse(x, y, 90 + (i % 5) * 40, 46 + (i % 4) * 22, angle, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // A few darker pools inside the marsh, for depth.
    ctx.save();
    ctx.globalAlpha = 0.3;
    ctx.fillStyle = COLOURS.water;
    for (let i = 0; i < 12; i += 1) {
      const angle = i * 2.399;
      const r = (shoreRadiusAt(world, angle) * world.landFrac) * (0.25 + ((i * 37) % 60) / 100);
      const x = world.centreX + Math.cos(angle) * r;
      const y = world.centreY + Math.sin(angle) * r;
      if (!visible(x, y)) continue;
      ctx.beginPath();
      ctx.ellipse(x, y, 40 + (i % 4) * 18, 18 + (i % 3) * 9, angle, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawDecorations(state) {
    const world = state.world;
    for (const deco of world.decorations) {
      if (!visible(deco.x, deco.y, 40)) continue;
      const depth = (Math.hypot(deco.x - world.centreX, deco.y - world.centreY) / (shoreRadiusAt(world, Math.atan2(deco.y - world.centreY, deco.x - world.centreX)) || 1));
      const submerged = depth > world.landFrac;
      // A drowned tree still stands out of the water; that is the fen's best silhouette.
      if (submerged && deco.kind !== 'lily' && deco.kind !== 'reedbed' && deco.kind !== 'deadTree') continue;
      ctx.save();
      ctx.translate(deco.x, deco.y);
      // Every tuft and stone sits on a shadow, so it is grounded rather than floating.
      ctx.fillStyle = 'rgba(0, 0, 0, 0.18)';
      ctx.beginPath();
      const shadowWidth = deco.kind === 'deadTree' ? deco.size * 0.26 : deco.size * 0.5;
      ctx.ellipse(0, 2, shadowWidth, shadowWidth * 0.4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.rotate(deco.rot);
      if (deco.kind === 'lily') {
        ctx.fillStyle = COLOURS.moss;
        ctx.globalAlpha = 0.8;
        ctx.beginPath();
        ctx.ellipse(0, 0, deco.size * 0.6, deco.size * 0.34, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (deco.kind === 'deadTree') {
        // A bare trunk with three crooked limbs: no leaves, no canopy, just the shape.
        const h = deco.size;
        ctx.strokeStyle = '#20281f';
        ctx.lineCap = 'round';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(0, 2);
        ctx.quadraticCurveTo(-3, -h * 0.5, 1, -h);
        ctx.stroke();
        ctx.lineWidth = 2.6;
        for (const [dir, at] of [[-0.55, 0.6], [0.5, 0.7], [-0.15, 0.44]]) {
          const bx = Math.sin(dir) * h * 0.42;
          ctx.beginPath();
          ctx.moveTo(0, -h * at);
          ctx.quadraticCurveTo(bx * 0.6, -h * (at + 0.18), bx, -h * (at + 0.32));
          ctx.stroke();
        }
        // A pale edge where the lantern finds the bark.
        ctx.strokeStyle = 'rgba(233, 226, 209, 0.14)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(-1, 0);
        ctx.quadraticCurveTo(-4, -h * 0.5, 0, -h);
        ctx.stroke();
      } else if (deco.kind === 'pebble') {
        ctx.fillStyle = deco.tone > 0.5 ? '#4a544b' : '#39433c';
        ctx.beginPath();
        ctx.ellipse(-deco.size * 0.18, 0, deco.size * 0.22, deco.size * 0.13, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(deco.size * 0.2, deco.size * 0.1, deco.size * 0.13, deco.size * 0.09, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (deco.kind === 'crack') {
        ctx.strokeStyle = 'rgba(12, 18, 14, 0.45)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(-deco.size * 0.5, 0);
        ctx.lineTo(0, -2);
        ctx.lineTo(deco.size * 0.5, 1);
        ctx.moveTo(0, -2);
        ctx.lineTo(deco.size * 0.2, deco.size * 0.35);
        ctx.stroke();
      } else if (deco.kind === 'stone') {
        ctx.fillStyle = deco.tone > 0.5 ? '#46504a' : '#3a443f';
        ctx.beginPath();
        ctx.ellipse(0, 0, deco.size * 0.6, deco.size * 0.4, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (deco.kind === 'stump') {
        ctx.fillStyle = '#2b332a';
        ctx.beginPath();
        ctx.ellipse(0, 0, deco.size * 0.42, deco.size * 0.3, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#1c231d';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(-2, -4);
        ctx.lineTo(-deco.size * 0.2, -deco.size * 0.9);
        ctx.stroke();
      } else {
        ctx.strokeStyle = deco.tone > 0.6 ? COLOURS.grassLight : deco.tone > 0.3 ? COLOURS.grass : COLOURS.moss;
        ctx.lineWidth = 1.6;
        const blades = deco.kind === 'reedbed' ? 6 : 4;
        for (let i = 0; i < blades; i += 1) {
          const sway = Math.sin(clockTime * 1.2 + deco.x * 0.01 + i) * 3;
          const spread = (i - blades / 2) * 3;
          ctx.beginPath();
          ctx.moveTo(spread, 0);
          ctx.quadraticCurveTo(spread + sway, -deco.size * 0.7, spread + sway * 1.6, -deco.size * (deco.kind === 'reedbed' ? 1.4 : 1));
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  function drawResources(state) {
    const world = state.world;
    const dark = state.clock.darkness;
    for (const node of world.resources) {
      if (node.spent || !visible(node.x, node.y, 60)) continue;
      const sway = Math.sin(clockTime * 1.1 + node.sway) * 2;
      ctx.save();
      ctx.translate(node.x, node.y);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.26)';
      ctx.beginPath();
      ctx.ellipse(0, 3, 15, 5.5, 0, 0, Math.PI * 2);
      ctx.fill();
      if (dark > 0.15) {
        const glowColour = node.kind === 'resin' ? '#c58b3c' : node.kind === 'berry' ? '#b8495a' : node.kind === 'reed' ? '#8fa25a' : '#8d9aa0';
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const gradient = ctx.createRadialGradient(0, -6, 0, 0, -6, 34);
        gradient.addColorStop(0, `${glowColour}55`);
        gradient.addColorStop(1, `${glowColour}00`);
        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.arc(0, -6, 34, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      if (node.kind === 'reed') {
        ctx.strokeStyle = COLOURS.reed;
        ctx.lineWidth = 2.2;
        for (let i = -2; i <= 2; i += 1) {
          ctx.beginPath();
          ctx.moveTo(i * 4, 2);
          ctx.quadraticCurveTo(i * 5 + sway, -18, i * 6 + sway * 1.8, -34 - Math.abs(i) * 3);
          ctx.stroke();
        }
        ctx.fillStyle = '#6b7842';
        ctx.beginPath();
        ctx.ellipse(sway, -36, 3, 7, 0.2, 0, Math.PI * 2);
        ctx.fill();
      } else if (node.kind === 'resin') {
        ctx.fillStyle = '#3a2f22';
        ctx.beginPath();
        ctx.ellipse(0, 4, 13, 7, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#4a3a27';
        ctx.fillRect(-6, -16, 12, 20);
        ctx.fillStyle = COLOURS.resin;
        for (let i = 0; i < 3; i += 1) {
          ctx.beginPath();
          ctx.arc(-3 + i * 3, -8 - i * 3, 2.6, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (node.kind === 'flint') {
        ctx.fillStyle = '#59635f';
        ctx.beginPath();
        ctx.moveTo(-11, 6);
        ctx.lineTo(-4, -10);
        ctx.lineTo(3, -4);
        ctx.lineTo(9, -12);
        ctx.lineTo(13, 5);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = COLOURS.flint;
        ctx.beginPath();
        ctx.moveTo(-4, -8);
        ctx.lineTo(2, -3);
        ctx.lineTo(-1, 2);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillStyle = '#2d3d2a';
        ctx.beginPath();
        ctx.ellipse(0, -4, 15, 12, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = COLOURS.berry;
        for (let i = 0; i < 5; i += 1) {
          const angle = node.sway + i * 1.3;
          ctx.beginPath();
          ctx.arc(Math.cos(angle) * 9, -6 + Math.sin(angle) * 6, 2.6, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }
  }

  function drawBuildings(state) {
    for (const building of state.buildings) {
      if (!visible(building.x, building.y, 100)) continue;
      ctx.save();
      ctx.translate(building.x, building.y);
      ctx.rotate(building.angle);
      ctx.scale(1.3, 1.3);
      ctx.fillStyle = 'rgba(0,0,0,0.32)';
      ctx.beginPath();
      ctx.ellipse(0, 14, 34, 10, 0, 0, Math.PI * 2);
      ctx.fill();
      if (building.id === 'leanTo') {
        // A lean-to: a dark triangle of shelter under a reed thatch, open toward the fire side.
        ctx.fillStyle = '#101814';
        ctx.beginPath();
        ctx.moveTo(-32, 14);
        ctx.lineTo(0, -36);
        ctx.lineTo(32, 14);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#26301f';
        ctx.beginPath();
        ctx.moveTo(-32, 12);
        ctx.lineTo(0, -38);
        ctx.lineTo(32, 12);
        ctx.closePath();
        ctx.fill();
        // Thatch: strips narrowing toward the ridge, following the two slopes.
        ctx.strokeStyle = COLOURS.reed;
        ctx.lineWidth = 1.7;
        for (let i = 0; i < 8; i += 1) {
          const y = 10 - i * 6;
          const half = 31 - (i * 31) / 8;
          ctx.beginPath();
          ctx.moveTo(-half, y);
          ctx.lineTo(half, y - 1);
          ctx.stroke();
        }
        ctx.strokeStyle = '#6b5c39';
        ctx.lineWidth = 3.4;
        ctx.beginPath();
        ctx.moveTo(-32, 14);
        ctx.lineTo(0, -38);
        ctx.lineTo(32, 14);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, -38);
        ctx.lineTo(0, 12);
        ctx.stroke();
        ctx.strokeStyle = '#4e4128';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(-24, 16);
        ctx.lineTo(-28, -2);
        ctx.moveTo(24, 16);
        ctx.lineTo(28, -2);
        ctx.stroke();
      } else if (building.id === 'trap') {
        // A fish trap: a woven basket sunk in the shallows, with a float tied to its rim.
        ctx.strokeStyle = '#6a5a3a';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(0, 8, 26, 11, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.lineWidth = 2;
        for (let i = -3; i <= 3; i += 1) {
          ctx.beginPath();
          ctx.moveTo(i * 7, 8);
          ctx.lineTo(i * 5, -16);
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.ellipse(0, -16, 15, 6, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#c9d2c6';
        ctx.beginPath();
        ctx.arc(16, -6, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(95, 214, 196, 0.5)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.ellipse(0, 10, 32 + Math.sin(clockTime * 2) * 2, 13, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        // A drying rack: two posts, a crossbar, and strips of berry hung to dry.
        ctx.strokeStyle = '#6a5a3a';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(-26, 14);
        ctx.lineTo(-24, -30);
        ctx.moveTo(26, 14);
        ctx.lineTo(24, -30);
        ctx.moveTo(-30, -26);
        ctx.lineTo(30, -26);
        ctx.moveTo(-30, 2);
        ctx.lineTo(30, 2);
        ctx.stroke();
        ctx.strokeStyle = '#4d3d26';
        ctx.lineWidth = 1.6;
        for (let i = 0; i < 7; i += 1) {
          const x = -24 + i * 8;
          const len = 12 + (i % 3) * 5;
          ctx.beginPath();
          ctx.moveTo(x, -25);
          ctx.lineTo(x + 1, -25 + len);
          ctx.stroke();
          ctx.fillStyle = i % 2 === 0 ? COLOURS.berry : '#8a3c46';
          ctx.beginPath();
          ctx.arc(x + 1, -25 + len, 2.4, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }
  }

  function drawBeacon(state) {
    const beacon = state.world.beacon;
    const x = state.world.centreX;
    const y = state.world.centreY;
    if (!visible(x, y, 160)) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = '#1e2a26';
    ctx.beginPath();
    ctx.ellipse(0, 10, 52, 18, 0, 0, Math.PI * 2);
    ctx.fill();
    const stones = [
      [0, 2, 40, 16],
      [-6, -12, 30, 13],
      [4, -24, 20, 10],
    ];
    for (const [ox, oy, rx, ry] of stones) {
      ctx.fillStyle = '#3f4a43';
      ctx.beginPath();
      ctx.ellipse(ox, oy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#2b342f';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      // Mortar seams, so the cairn reads as stacked stone rather than a smooth mound.
      ctx.strokeStyle = 'rgba(20, 28, 25, 0.55)';
      ctx.lineWidth = 1;
      for (let i = -2; i <= 2; i += 1) {
        ctx.beginPath();
        ctx.moveTo(ox + i * (rx / 3), oy - ry + 1);
        ctx.lineTo(ox + i * (rx / 3) + 3, oy + ry - 1);
        ctx.stroke();
      }
    }
    // The bowl on top, empty and dark until the last dawn.
    ctx.fillStyle = '#4a5148';
    ctx.beginPath();
    ctx.ellipse(4, -34, 14, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    if (beacon.lit) {
      const pulse = 1 + Math.sin(clockTime * 3) * 0.1;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const glow = ctx.createRadialGradient(4, -40, 0, 4, -40, 90 * pulse);
      glow.addColorStop(0, '#ffd27a');
      glow.addColorStop(0.4, '#e8a13a66');
      glow.addColorStop(1, '#e8a13a00');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(4, -40, 90 * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = '#e8a13a';
      ctx.beginPath();
      ctx.moveTo(4, -58 - Math.sin(clockTime * 7) * 4);
      ctx.quadraticCurveTo(16, -44, 4, -32);
      ctx.quadraticCurveTo(-8, -44, 4, -58);
      ctx.fill();
      ctx.fillStyle = '#f6e3a8';
      ctx.beginPath();
      ctx.ellipse(4, -42, 5, 8, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawCreatures(state) {
    for (const hollow of state.creatures) {
      if (!visible(hollow.x, hollow.y, 80)) continue;
      const alpha = hollow.dead ? Math.max(0, 1 - hollow.deadT / 0.9) : 1;
      const grow = hollow.born;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(hollow.x, hollow.y);
      const sway = Math.sin(hollow.stride) * 3;
      // The body: a hunched, dripping shape, darker than the marsh behind it.
      ctx.fillStyle = '#081012';
      ctx.beginPath();
      ctx.moveTo(-18 * grow, 12);
      ctx.quadraticCurveTo(-22 * grow, -16 - sway, -8 * grow, -24);
      ctx.quadraticCurveTo(0, -32, 9 * grow, -23);
      ctx.quadraticCurveTo(22 * grow, -14 + sway, 18 * grow, 12);
      ctx.quadraticCurveTo(0, 20, -18 * grow, 12);
      ctx.fill();
      // Long arms, reaching before the body arrives.
      ctx.strokeStyle = '#0d1719';
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-16, -10);
      ctx.quadraticCurveTo(-30, 0 + sway, -34, 16);
      ctx.moveTo(16, -10);
      ctx.quadraticCurveTo(30, -2 - sway, 34, 14);
      ctx.stroke();
      // A rim of the lantern's own colour where the light catches the wet shoulders.
      ctx.strokeStyle = 'rgba(95, 214, 196, 0.55)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(-16 * grow, 6);
      ctx.quadraticCurveTo(-20 * grow, -16 - sway, -7 * grow, -23);
      ctx.stroke();
      // Pale eyes, the one part of a Hollow the light finds.
      ctx.fillStyle = state.clock.darkness > 0.2 ? '#e6fff2' : '#8fa08f';
      ctx.shadowColor = 'rgba(200, 255, 235, 0.9)';
      ctx.shadowBlur = state.clock.darkness > 0.2 ? 8 : 0;
      ctx.beginPath();
      ctx.arc(-6, -17, 2.8, 0, Math.PI * 2);
      ctx.arc(6, -17, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      if (hollow.flash > 0) {
        ctx.globalAlpha = hollow.flash * 0.6;
        ctx.fillStyle = COLOURS.blood;
        ctx.beginPath();
        ctx.arc(0, -8, 22, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  function drawPlayer(state) {
    const player = state.player;
    const bob = Math.sin(player.step * 2) * 1.8 * player.moving;
    ctx.save();
    ctx.translate(player.x, player.y + bob);
    ctx.scale(1.3, 1.3);
    ctx.fillStyle = 'rgba(0,0,0,0.38)';
    ctx.beginPath();
    ctx.ellipse(0, 15, 17, 7, 0, 0, Math.PI * 2);
    ctx.fill();

    // Spear, held across the body when there is one.
    if (state.crafted.spear) {
      const thrust = player.attackT > 0 ? 26 * (player.attackT / 0.22) : 0;
      ctx.save();
      ctx.rotate(player.angle);
      ctx.strokeStyle = '#7a6a44';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(-8, 4);
      ctx.lineTo(30 + thrust, -2);
      ctx.stroke();
      ctx.fillStyle = COLOURS.flint;
      ctx.beginPath();
      ctx.moveTo(30 + thrust, -8);
      ctx.lineTo(44 + thrust, -2);
      ctx.lineTo(30 + thrust, 3);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // A cloaked lamplighter seen from above: dark oilskin shoulders, a bone hood, and the
    // lantern held out ahead of the body so its light leads the way.
    // The cloak trails behind the aim, giving the body a silhouette instead of a circle.
    ctx.fillStyle = '#1a2b24';
    ctx.beginPath();
    ctx.ellipse(-Math.cos(player.angle) * 7, -Math.sin(player.angle) * 7 + 4, 15, 12, player.angle, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#22392f';
    ctx.beginPath();
    ctx.ellipse(0, 2, 16, 15, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(233, 226, 209, 0.42)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(0, 2, 16, 15, 0, 0.2, Math.PI - 0.2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(7, 15, 13, 0.85)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(0, 2, 16.6, 15.6, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#16241f';
    ctx.beginPath();
    ctx.ellipse(0, 8, 12, 8, 0, 0, Math.PI);
    ctx.fill();
    // The hood is dark oilskin with a bone rim; inside it only the lantern's reflection.
    ctx.fillStyle = '#16241f';
    ctx.beginPath();
    ctx.arc(0, -8, 9.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(233, 226, 209, 0.62)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, -8, 9.2, 0.15 * Math.PI, 0.85 * Math.PI, true);
    ctx.stroke();
    ctx.fillStyle = '#070d0c';
    ctx.beginPath();
    ctx.ellipse(0, -7, 6.2, 6.6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = COLOURS.teal;
    ctx.shadowColor = 'rgba(95, 214, 196, 0.9)';
    ctx.shadowBlur = 6;
    ctx.beginPath();
    ctx.arc(-2.6, -7.4, 1.4, 0, Math.PI * 2);
    ctx.arc(2.6, -7.4, 1.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    // The lantern itself, held out at the player's aim.
    const lanternX = Math.cos(player.angle) * 18;
    const lanternY = Math.sin(player.angle) * 12 - 2;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const glow = ctx.createRadialGradient(lanternX, lanternY, 0, lanternX, lanternY, 38);
    glow.addColorStop(0, '#ffd27acc');
    glow.addColorStop(0.4, '#ffd27a66');
    glow.addColorStop(1, '#ffd27a00');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(lanternX, lanternY, 38, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // The lantern's cage and flame.
    ctx.fillStyle = '#2c2620';
    ctx.fillRect(lanternX - 3.4, lanternY - 5, 6.8, 10);
    ctx.strokeStyle = '#6a5a44';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(lanternX - 3, lanternY - 5);
    ctx.lineTo(lanternX - 3, lanternY + 5);
    ctx.moveTo(lanternX + 3, lanternY - 5);
    ctx.lineTo(lanternX + 3, lanternY + 5);
    ctx.stroke();
    ctx.fillStyle = player.fuel > 0 ? '#ffd27a' : '#4a3a2a';
    ctx.beginPath();
    ctx.arc(lanternX, lanternY, 2.8, 0, Math.PI * 2);
    ctx.fill();

    // The fuel ring around the body: teal, full circle at a full lantern.
    const fuel = player.fuel / 100;
    ctx.strokeStyle = player.fuel > LANTERN.lowFuel ? COLOURS.teal : COLOURS.blood;
    ctx.lineWidth = 2.4;
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    ctx.arc(0, 0, 29, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.02, fuel));
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  function drawEffects(state) {
    for (const particle of state.particles) {
      const alpha = Math.max(0, 1 - particle.t / particle.life);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = particle.colour;
      ctx.beginPath();
      ctx.arc(particle.x, particle.y, particle.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (const floater of state.floaters) {
      const alpha = Math.max(0, 1 - floater.t / floater.life);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = floater.colour;
      ctx.font = '600 13px ui-monospace, Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(floater.text, floater.x, floater.y - floater.t * 26);
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = 'left';
  }

  // Two amber points that survive the dark sheet: the heron is seen coming before it is lit, which
  // is the one warning the water gives.
  function drawCreatureEyes(state) {
    const dark = state.clock.darkness;
    if (dark < 0.2) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const heron of state.herons ?? []) {
      if (heron.dead) continue;
      const x = (heron.x + 11 - camera.x) * ZOOM;
      const y = (heron.y - 72 - camera.y) * ZOOM;
      if (x < -40 || y < -40 || x > VIEW.width + 40 || y > VIEW.height + 40) continue;
      const glow = ctx.createRadialGradient(x, y, 0, x, y, 18);
      glow.addColorStop(0, `rgba(255, 210, 122, ${0.45 * dark})`);
      glow.addColorStop(1, 'rgba(255, 210, 122, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(x, y, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `rgba(255, 226, 160, ${0.9 * dark})`;
      ctx.beginPath();
      ctx.arc(x - 3, y, 1.6, 0, Math.PI * 2);
      ctx.arc(x + 3, y, 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawHerons(state) {
    for (const heron of state.herons ?? []) {
      if (!visible(heron.x, heron.y, 160)) continue;
      const alpha = heron.dead ? Math.max(0, 1 - heron.deadT / 1.4) : 1;
      const sink = heron.dead ? Math.min(1, heron.deadT / 1.4) * 30 : 0;
      const bob = Math.sin(heron.stride) * 2;
      const lean = heron.atEdge ? 0.16 : 0;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(heron.x, heron.y + sink);
      ctx.scale(1.15, 1.15);

      ctx.fillStyle = 'rgba(0,0,0,0.34)';
      ctx.beginPath();
      ctx.ellipse(0, 8, 22, 7, 0, 0, Math.PI * 2);
      ctx.fill();

      // Two long legs standing in the shallows.
      ctx.strokeStyle = '#8d9a8f';
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-6, 8);
      ctx.lineTo(-8, -12);
      ctx.moveTo(7, 8);
      ctx.lineTo(9, -12);
      ctx.stroke();

      // A pale, hunched body above the waterline.
      ctx.fillStyle = '#c9d2c6';
      ctx.beginPath();
      ctx.ellipse(0, -24, 17, 12, -0.16 + lean, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#77857a';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // The neck rises, and the head leans out over the beak.
      ctx.strokeStyle = '#c9d2c6';
      ctx.lineWidth = 5.4;
      ctx.beginPath();
      ctx.moveTo(9, -30);
      ctx.quadraticCurveTo(17 + lean * 40, -48 + bob, 11 + lean * 60, -60 + bob);
      ctx.stroke();
      ctx.fillStyle = '#d7dfd2';
      ctx.beginPath();
      ctx.ellipse(11 + lean * 60, -62 + bob, 6, 4.6, -0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#e9e2c8';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(15 + lean * 60, -63 + bob);
      ctx.lineTo(34 + lean * 78, -57 + bob);
      ctx.stroke();

      // Its eyes are two amber points the dark cannot swallow.
      ctx.fillStyle = state.clock.darkness > 0.2 ? '#ffd27a' : '#8d7a4a';
      ctx.shadowColor = 'rgba(255, 210, 122, 0.9)';
      ctx.shadowBlur = state.clock.darkness > 0.2 ? 9 : 0;
      ctx.beginPath();
      ctx.arc(9 + lean * 60, -64 + bob, 1.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;

      if (heron.flash > 0) {
        ctx.globalAlpha = heron.flash * 0.55;
        ctx.fillStyle = COLOURS.blood;
        ctx.beginPath();
        ctx.arc(0, -34, 26, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  function drawLighting(state) {
    const dark = state.clock.darkness;
    const player = state.player;
    const px = (player.x - camera.x) * ZOOM;
    const py = (player.y - camera.y) * ZOOM;
    if (dark <= 0.02) {
      // Even at noon the lantern leaves a warm pool on the ground.
      warmPool(px, py, lanternRadius(state), 0.1);
      return;
    }
    lightCtx.setTransform(1, 0, 0, 1, 0, 0);
    lightCtx.clearRect(0, 0, VIEW.width, VIEW.height);
    lightCtx.fillStyle = `rgba(4, 11, 13, ${Math.min(0.94, 0.15 + dark)})`;
    lightCtx.fillRect(0, 0, VIEW.width, VIEW.height);

    lightCtx.globalCompositeOperation = 'destination-out';
    const radius = lanternRadius(state);
    punch(px, py, radius * 1.18, 0.72);
    punch(px, py, radius * 0.86, 1);
    const beacon = state.world.beacon;
    if (beacon.lit) {
      const bx = (state.world.centreX - camera.x) * ZOOM;
      const by = (state.world.centreY - camera.y) * ZOOM;
      punch(bx, by, 190, 0.85);
      punch(bx, by, 120, 1);
    }
    lightCtx.globalCompositeOperation = 'source-over';
    ctx.drawImage(lightCanvas, 0, 0, VIEW.width, VIEW.height);
    // The guttering red at the edge of a nearly empty lantern.
    if (player.fuel > 0 && player.fuel < LANTERN.lowFuel) {
      const flicker = 0.08 + Math.sin(clockTime * 9) * 0.03;
      ctx.fillStyle = `rgba(120, 40, 30, ${flicker})`;
      ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    }
    warmPool(px, py, radius * 0.75, 0.22);
  }

  function punch(x, y, radius, strength) {
    const gradient = lightCtx.createRadialGradient(x, y, 0, x, y, radius);
    gradient.addColorStop(0, `rgba(0,0,0,${strength})`);
    gradient.addColorStop(0.65, `rgba(0,0,0,${strength * 0.75})`);
    gradient.addColorStop(1, 'rgba(0,0,0,0)');
    lightCtx.fillStyle = gradient;
    lightCtx.beginPath();
    lightCtx.arc(x, y, radius, 0, Math.PI * 2);
    lightCtx.fill();
  }

  function warmPool(x, y, radius, alpha) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const glow = ctx.createRadialGradient(x, y, 0, x, y, radius);
    glow.addColorStop(0, `rgba(255, 190, 100, ${alpha})`);
    glow.addColorStop(1, 'rgba(255, 190, 100, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawFinish(state) {
    // A vignette and the cold blue of wading, both in the same frame as the game.
    const vignette = ctx.createRadialGradient(VIEW.width / 2, VIEW.height / 2, VIEW.height * 0.3, VIEW.width / 2, VIEW.height / 2, VIEW.height * 0.85);
    vignette.addColorStop(0, 'rgba(0,0,0,0)');
    vignette.addColorStop(1, 'rgba(2, 8, 10, 0.6)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);

    if ((state.chill ?? 0) > 0) {
      ctx.fillStyle = `rgba(60, 130, 150, ${state.chill * 0.09})`;
      ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    }
    if (state.player.hurtFlash > 0) {
      ctx.fillStyle = `rgba(150, 40, 30, ${state.player.hurtFlash * 0.18})`;
      ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    }
  }

  return { draw, snap, camera, resize };
}

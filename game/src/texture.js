// Surface texture: the grain and speckle the flat fills were missing. Everything here is drawn once
// into small offscreen tiles and repeated as a pattern, so a whole screen of texture costs one fill
// and the fen stops reading as smooth vector colour.

import { VIEW } from './config.js';

export function createTextureLayer() {
  let grainPattern = null;
  let speckPattern = null;
  let overlayPattern = null;

  function tile(size) {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    return canvas;
  }

  /** Fine dark and pale dots: the tooth of the paper under the marsh. */
  function grain(ctx) {
    if (!grainPattern) {
      const canvas = tile(128);
      const paint = canvas.getContext('2d');
      for (let i = 0; i < 1600; i += 1) {
        const dark = Math.random() > 0.45;
        paint.fillStyle = dark
          ? `rgba(0, 0, 0, ${0.10 + Math.random() * 0.16})`
          : `rgba(233, 226, 209, ${0.03 + Math.random() * 0.05})`;
        paint.fillRect(Math.random() * 128, Math.random() * 128, 1, 1);
      }
      grainPattern = ctx.createPattern(canvas, 'repeat');
    }
    return grainPattern;
  }

  /** Sparse flecks and short strokes: silt and floating matter on the water. */
  function speck(ctx) {
    if (!speckPattern) {
      const canvas = tile(160);
      const paint = canvas.getContext('2d');
      paint.strokeStyle = 'rgba(120, 170, 160, 0.16)';
      paint.fillStyle = 'rgba(120, 170, 160, 0.14)';
      paint.lineWidth = 1;
      for (let i = 0; i < 70; i += 1) {
        const x = Math.random() * 160;
        const y = Math.random() * 160;
        if (Math.random() > 0.5) paint.fillRect(x, y, 1, 1);
        else {
          paint.beginPath();
          paint.moveTo(x, y);
          paint.lineTo(x + 3 + Math.random() * 4, y);
          paint.stroke();
        }
      }
      speckPattern = ctx.createPattern(canvas, 'repeat');
    }
    return speckPattern;
  }

  /** A last, even grain over the finished frame, under the HUD. */
  function overlay(ctx, alpha) {
    if (!overlayPattern) overlayPattern = grain(ctx);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = overlayPattern;
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    ctx.restore();
  }

  return { grain, speck, overlay };
}

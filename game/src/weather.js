// Weather: the fen's own temper. Rain and storm do not stop the lantern burning, they shorten what
// it reaches, so a wet night costs the same resin for less ground. The night's weather is fixed per
// night so a run can be learned rather than guessed, and this layer owns the fog, the rain and the
// storm's flash, all in view coordinates.

import { VIEW, WEATHER } from './config.js';

export const WEATHER_CLEAR = 'clear';
export const WEATHER_RAIN = 'rain';
export const WEATHER_STORM = 'storm';
export const WEATHER_MIST = 'mist';

/** The first two nights are wet; the last one comes in as a storm. */
export function weatherForNight(night) {
  return night >= 3 ? WEATHER_STORM : WEATHER_RAIN;
}

/** What share of the lantern's reach the weather leaves. */
export function lanternShare(weather) {
  if (weather === WEATHER_STORM) return WEATHER.stormLantern;
  if (weather === WEATHER_RAIN) return WEATHER.rainLantern;
  if (weather === WEATHER_MIST) return WEATHER.mistLantern;
  return 1;
}

/** The word the HUD sets beside DARK; empty on a clear night. */
export function weatherLabel(weather) {
  if (weather === WEATHER_STORM) return 'STORM';
  if (weather === WEATHER_RAIN) return 'RAIN';
  if (weather === WEATHER_MIST) return 'MIST';
  return '';
}

/** The weather on screen: drifting fog, driven rain, and the storm's flash. */
export function createWeatherLayer() {
  const rain = [];
  const motes = [];
  const fog = [];
  for (let i = 0; i < 150; i += 1) {
    rain.push({ x: Math.random() * VIEW.width, y: Math.random() * VIEW.height, speed: 420 + Math.random() * 320, length: 10 + Math.random() * 16 });
  }
  for (let i = 0; i < 30; i += 1) {
    motes.push({ x: Math.random(), y: Math.random(), speed: 6 + Math.random() * 14, phase: Math.random() * Math.PI * 2 });
  }
  for (let i = 0; i < 4; i += 1) {
    fog.push({ x: Math.random(), y: Math.random(), r: 260 + Math.random() * 260, speed: 9 + Math.random() * 14 });
  }

  /** A storm flashes once every few seconds; the screen takes the light for a moment. */
  function stormFlash(clockTime) {
    const phase = clockTime % 8.5;
    if (phase > 0.16) return 0;
    return (1 - phase / 0.16) * 0.2;
  }

  function draw(ctx, state, clockTime) {
    const dark = state.clock.darkness;
    const storm = state.weather === WEATHER_STORM;
    const raining = storm || state.weather === WEATHER_RAIN;
    const misty = state.weather === WEATHER_MIST;

    // Drifting fog, a little duller by day and thicker in the dawn mist.
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const band of fog) {
      const x = ((band.x + clockTime * band.speed * 0.004) % 1.2 - 0.1) * VIEW.width;
      const y = band.y * VIEW.height + Math.sin(clockTime * 0.2 + band.x * 9) * 20;
      const gradient = ctx.createRadialGradient(x, y, 0, x, y, band.r);
      gradient.addColorStop(0, `rgba(120, 160, 150, ${(misty ? 0.06 : 0.035) + dark * 0.025})`);
      gradient.addColorStop(1, 'rgba(120, 160, 150, 0)');
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(x, y, band.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    if (raining) {
      const pace = storm ? 1.5 : 1;
      ctx.save();
      ctx.strokeStyle = storm ? 'rgba(168, 202, 202, 0.34)' : 'rgba(150, 190, 190, 0.28)';
      ctx.lineWidth = storm ? 1.2 : 1;
      for (const drop of rain) {
        drop.y += drop.speed * pace * state.dt;
        drop.x -= drop.speed * 0.18 * pace * state.dt;
        if (drop.y > VIEW.height + 20) {
          drop.y = -20;
          drop.x = Math.random() * VIEW.width;
        }
        if (drop.x < -20) drop.x = VIEW.width + 20;
        ctx.beginPath();
        ctx.moveTo(drop.x, drop.y);
        ctx.lineTo(drop.x + drop.length * 0.18, drop.y + drop.length);
        ctx.stroke();
      }
      ctx.restore();
    }

    if (dark > 0.18) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const mote of motes) {
        const x = ((mote.x + Math.sin(clockTime * 0.1 * mote.speed + mote.phase) * 0.02) % 1) * VIEW.width;
        const y = (mote.y + Math.cos(clockTime * 0.07 * mote.speed + mote.phase) * 0.02 % 1) * VIEW.height;
        const alpha = (0.25 + Math.sin(clockTime * 2 + mote.phase) * 0.2) * dark;
        ctx.fillStyle = `rgba(180, 230, 180, ${Math.max(0, alpha)})`;
        ctx.beginPath();
        ctx.arc(x, y, 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    if (storm) {
      const flash = stormFlash(clockTime);
      if (flash > 0) {
        ctx.fillStyle = `rgba(198, 220, 224, ${flash})`;
        ctx.fillRect(0, 0, VIEW.width, VIEW.height);
      }
    }
  }

  return { draw };
}

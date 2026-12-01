// The day-night clock: three days of ninety seconds, three nights of sixty, with a short dawn
// between. It exposes the ambient darkness and a sky tint so the renderer and the Hollow spawner
// agree on exactly how dark it is at any moment.

import { CYCLE } from './config.js';

export const PHASE_DAY = 'day';
export const PHASE_NIGHT = 'night';
export const PHASE_DAWN = 'dawn';
export const PHASE_AFTER = 'after';

export function createClock() {
  return {
    night: 1,
    phase: PHASE_DAY,
    time: 0,
    length: CYCLE.daySeconds,
    progress: 0,
    total: 0,
    /** 0 in full day, 1 at the darkest of the night. */
    darkness: 0,
  };
}

export function resetClock(clock) {
  clock.night = 1;
  clock.phase = PHASE_DAY;
  clock.time = 0;
  clock.length = CYCLE.daySeconds;
  clock.progress = 0;
  clock.total = 0;
  clock.darkness = 0;
}

/** How many nights this run has actually survived. A death during a night does not count it. */
export function nightsSurvived(clock) {
  if (clock.phase === PHASE_AFTER) return CYCLE.nights;
  if (clock.phase === PHASE_DAWN) return clock.night;
  return Math.max(0, clock.night - 1);
}

/**
 * Advance the clock by dt and return the events that fell in that step: 'nightfall', 'dawn',
 * 'lastDawn' (the third night survived) or nothing.
 */
export function updateClock(clock, dt) {
  const events = [];
  if (clock.phase === PHASE_AFTER) {
    clock.total += dt;
    return events;
  }
  clock.time += dt;
  clock.total += dt;
  clock.progress = Math.min(1, clock.time / clock.length);

  if (clock.time >= clock.length) {
    if (clock.phase === PHASE_DAY) {
      clock.phase = PHASE_NIGHT;
      clock.time = 0;
      clock.length = CYCLE.nightSeconds;
      clock.progress = 0;
      events.push('nightfall');
    } else if (clock.phase === PHASE_NIGHT) {
      clock.phase = PHASE_DAWN;
      clock.time = 0;
      clock.length = CYCLE.dawnSeconds;
      clock.progress = 0;
      events.push('dawn');
      if (clock.night >= CYCLE.nights) events.push('lastDawn');
    } else if (clock.phase === PHASE_DAWN) {
      if (clock.night >= CYCLE.nights) {
        clock.phase = PHASE_AFTER;
        clock.time = 0;
        clock.length = 1;
        clock.progress = 0;
      } else {
        clock.night += 1;
        clock.phase = PHASE_DAY;
        clock.time = 0;
        clock.length = CYCLE.daySeconds;
        clock.progress = 0;
      }
    }
  }

  clock.darkness = darknessAt(clock);
  return events;
}

export function darknessAt(clock) {
  if (clock.phase === PHASE_NIGHT) {
    // Dusk takes six seconds to fall and dawn to lift, so the change is seen, never snapped.
    const fall = Math.min(1, clock.progress / 0.1);
    const lift = Math.min(1, (1 - clock.progress) / 0.08);
    return 0.88 * Math.min(fall, lift);
  }
  if (clock.phase === PHASE_DAWN) return 0.88 * Math.max(0.12, 1 - clock.progress / 0.9);
  if (clock.phase === PHASE_AFTER) return 0.18;
  return 0;
}

/** The colour the light in the air leans to this moment, for the renderer's tint and fog. */
export function skyTint(clock) {
  const night = Math.min(1, clock.darkness);
  return {
    r: Math.round(24 + 30 * night),
    g: Math.round(46 + 6 * night),
    b: Math.round(52 + 14 * night),
    night,
  };
}

/** The one-line objective the HUD shows, and the stage of the run. */
export function objectiveFor(clock, state) {
  if (clock.phase === PHASE_AFTER || (clock.night >= 3 && clock.phase === PHASE_DAWN)) {
    if (state.world.beacon.lit) return 'The beacon burns. The fen has given you the dawn.';
    return 'Light the beacon: 3 resin, 2 flint (stand at the cairn, press E).';
  }
  if (clock.phase === PHASE_NIGHT) {
    return `Night ${clock.night} of 3: stay in the lantern light.`;
  }
  if (clock.phase === PHASE_DAWN) return `Dawn ${clock.night}. The water has taken a ring of the fen.`;
  if (clock.night === 1 && clock.total < 12) return 'Gather reed and resin before dusk.';
  return `Day ${clock.night}: gather and craft before the next night.`;
}

/** A short banner line when a phase changes, and whether it is urgent. */
export function phaseBanner(event) {
  if (event === 'nightfall') return { text: 'Nightfall. The Hollows are rising.', urgent: true };
  if (event === 'dawn') return { text: 'Dawn. The water is rising.', urgent: false };
  if (event === 'lastDawn') return { text: 'The third night is survived.', urgent: false };
  return null;
}

/** How much of the current phase is left, in seconds. */
export function phaseRemaining(clock) {
  if (clock.phase === PHASE_AFTER) return 0;
  return Math.max(0, clock.length - clock.time);
}

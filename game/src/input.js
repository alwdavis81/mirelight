// Keyboard and pointer input. Movement keys are held; everything else is a one-shot press queued
// as a bit flag and taken once by the loop, so a press between two frames is never lost and never
// counted twice. The pointer's position is kept in view coordinates for the aim line.

export const ACTION_CONFIRM = 1;
export const ACTION_PAUSE = 2;
export const ACTION_GATHER = 4;
export const ACTION_ATTACK = 8;
export const ACTION_EAT = 16;
export const ACTION_STOKE = 32;
export const ACTION_CRAFT_1 = 64;
export const ACTION_CRAFT_2 = 128;
export const ACTION_CRAFT_3 = 256;
export const ACTION_CRAFT_4 = 512;
export const ACTION_CRAFT_5 = 1024;

const UP = new Set(['ArrowUp', 'KeyW']);
const DOWN = new Set(['ArrowDown', 'KeyS']);
const LEFT = new Set(['ArrowLeft', 'KeyA']);
const RIGHT = new Set(['ArrowRight', 'KeyD']);
const CONFIRM = new Set(['Space', 'Enter', 'NumpadEnter']);
const PAUSE = new Set(['KeyP', 'Escape']);
const CRAFT = {
  Digit1: ACTION_CRAFT_1,
  Digit2: ACTION_CRAFT_2,
  Digit3: ACTION_CRAFT_3,
  Digit4: ACTION_CRAFT_4,
  Numpad1: ACTION_CRAFT_1,
  Numpad2: ACTION_CRAFT_2,
  Numpad3: ACTION_CRAFT_3,
  Numpad4: ACTION_CRAFT_4,
  Digit5: ACTION_CRAFT_5,
  Numpad5: ACTION_CRAFT_5,
};

export function createInput(target) {
  const held = new Set();
  let actions = 0;
  let pointerX = 640;
  let pointerY = 380;
  let pointerIn = false;

  function setPointer(event) {
    const rect = target.getBoundingClientRect();
    const scaleX = 1280 / Math.max(1, rect.width);
    const scaleY = 720 / Math.max(1, rect.height);
    pointerX = (event.clientX - rect.left) * scaleX;
    pointerY = (event.clientY - rect.top) * scaleY;
    pointerIn = true;
  }

  window.addEventListener('keydown', (event) => {
    if (event.repeat) {
      if (UP.has(event.code) || DOWN.has(event.code) || LEFT.has(event.code) || RIGHT.has(event.code)) event.preventDefault();
      return;
    }
    held.add(event.code);
    if (event.code === 'KeyE') actions |= ACTION_GATHER;
    else if (event.code === 'KeyQ') actions |= ACTION_EAT;
    else if (event.code === 'KeyF') actions |= ACTION_STOKE;
    else if (CONFIRM.has(event.code)) actions |= ACTION_CONFIRM;
    else if (PAUSE.has(event.code)) actions |= ACTION_PAUSE;
    else if (CRAFT[event.code]) actions |= CRAFT[event.code];
    else if (!UP.has(event.code) && !DOWN.has(event.code) && !LEFT.has(event.code) && !RIGHT.has(event.code)) return;
    event.preventDefault();
  });

  window.addEventListener('keyup', (event) => {
    held.delete(event.code);
  });

  // A key released while the tab is hidden never sends keyup: let go of everything on blur.
  window.addEventListener('blur', () => {
    held.clear();
  });

  target.addEventListener('pointermove', setPointer);
  target.addEventListener('pointerdown', (event) => {
    setPointer(event);
    if (event.button === 0) actions |= ACTION_ATTACK;
    else if (event.button === 2) actions |= ACTION_GATHER;
    event.preventDefault();
  });
  target.addEventListener('contextmenu', (event) => event.preventDefault());

  return {
    /** -1, 0 or 1 on each axis, the way the keys are held now. */
    move() {
      const x = (held.has('KeyD') || held.has('ArrowRight') ? 1 : 0) - (held.has('KeyA') || held.has('ArrowLeft') ? 1 : 0);
      const y = (held.has('KeyS') || held.has('ArrowDown') ? 1 : 0) - (held.has('KeyW') || held.has('ArrowUp') ? 1 : 0);
      return { x, y };
    },
    /** The one-shot presses since the last call, as ACTION_* flags. */
    takeActions() {
      const taken = actions;
      actions = 0;
      return taken;
    },
    pointer() {
      return { x: pointerX, y: pointerY, inside: pointerIn };
    },
    /** Forget queued presses, so a pause menu never replays them. */
    clear() {
      actions = 0;
    },
  };
}

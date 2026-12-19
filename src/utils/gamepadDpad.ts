import { isNativeAndroidPlatform } from '../services/nativeApps';

export type GamepadDpadDirection = 'up' | 'down' | 'left' | 'right';

const PRESS_THRESHOLD = 0.55;
const RELEASE_THRESHOLD = 0.35;
const AXIS_SWITCH_HYSTERESIS = 0.15;
const HAT_NEUTRAL_EPS = 0.12;
const HAT_DIGITAL_MIN = 0.88;
const HAT_STEP_TOLERANCE = 0.08;
const POLL_INTERVAL_MS = 30;
const INITIAL_REPEAT_DELAY_MS = 260;
const REPEAT_INTERVAL_MS = 135;
const EXTERNAL_DPAD_SUPPRESS_MS = 240;

interface PadAxisTracker {
  neutralSeen: Set<number>;
  analogSeen: Set<number>;
}

const isArrowKeyboardEvent = (e: KeyboardEvent): boolean =>
  e.key === 'ArrowUp' ||
  e.key === 'ArrowDown' ||
  e.key === 'ArrowLeft' ||
  e.key === 'ArrowRight' ||
  e.key === 'Up' ||
  e.key === 'Down' ||
  e.key === 'Left' ||
  e.key === 'Right' ||
  e.key === 'DPadUp' ||
  e.key === 'DPadDown' ||
  e.key === 'DPadLeft' ||
  e.key === 'DPadRight' ||
  e.code === 'ArrowUp' ||
  e.code === 'ArrowDown' ||
  e.code === 'ArrowLeft' ||
  e.code === 'ArrowRight' ||
  e.keyCode === 19 ||
  e.keyCode === 20 ||
  e.keyCode === 21 ||
  e.keyCode === 22 ||
  e.keyCode === 37 ||
  e.keyCode === 38 ||
  e.keyCode === 39 ||
  e.keyCode === 40;

const isButtonPressed = (pad: Gamepad, index: number): boolean => {
  const btn = pad.buttons[index];
  if (!btn) return false;
  return btn.pressed || btn.value >= PRESS_THRESHOLD;
};

const getFiniteAxis = (pad: Gamepad, index: number): number | null => {
  if (index >= pad.axes.length) return null;
  const v = pad.axes[index];
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
};

const resolveFourWay = (
  up: boolean,
  down: boolean,
  left: boolean,
  right: boolean,
  prevDir: GamepadDpadDirection | null
): GamepadDpadDirection | null => {
  if (up && !down && !left && !right) return 'up';
  if (down && !up && !left && !right) return 'down';
  if (left && !right && !up && !down) return 'left';
  if (right && !left && !up && !down) return 'right';
  if (up || down || left || right) {
    if (prevDir === 'up' && up) return 'up';
    if (prevDir === 'down' && down) return 'down';
    if (prevDir === 'left' && left) return 'left';
    if (prevDir === 'right' && right) return 'right';
    if (up) return 'up';
    if (down) return 'down';
    if (left) return 'left';
    return 'right';
  }
  return null;
};

const observeHatCandidateAxis = (tracker: PadAxisTracker, axisIndex: number, value: number) => {
  const absV = Math.abs(value);
  if (absV <= HAT_NEUTRAL_EPS) {
    tracker.neutralSeen.add(axisIndex);
  } else if (absV > HAT_NEUTRAL_EPS && absV < HAT_DIGITAL_MIN) {
    // Triggers and analog sticks emit continuous intermediate values;
    // digital hat switches snap directly between -1, 0, and +1.
    tracker.analogSeen.add(axisIndex);
  }
};

const readHatPairDirection = (
  pad: Gamepad,
  tracker: PadAxisTracker,
  xIndex: number,
  yIndex: number,
  prevDir: GamepadDpadDirection | null,
  requireDigital: boolean
): GamepadDpadDirection | null => {
  const hx = getFiniteAxis(pad, xIndex);
  const hy = getFiniteAxis(pad, yIndex);
  if (hx === null || hy === null) return null;

  observeHatCandidateAxis(tracker, xIndex, hx);
  observeHatCandidateAxis(tracker, yIndex, hy);

  // Guard against analog triggers (L2/R2) resting at -1.0 or analog sticks
  if (!tracker.neutralSeen.has(xIndex) || !tracker.neutralSeen.has(yIndex)) {
    return null;
  }
  if (requireDigital && (tracker.analogSeen.has(xIndex) || tracker.analogSeen.has(yIndex))) {
    return null;
  }

  const threshold = requireDigital ? HAT_DIGITAL_MIN : PRESS_THRESHOLD;
  return resolveFourWay(
    hy <= -threshold,
    hy >= threshold,
    hx <= -threshold,
    hx >= threshold,
    prevDir
  );
};

// Decodes single-axis 8-way POV hat switch used by non-standard DualShock 4 HID mappings
// Neutral is > 1.1 (commonly 1.2857 or 3.2857); 0.0 is intentionally unmatched.
const HAT9_STEPS: readonly { value: number; up: boolean; down: boolean; left: boolean; right: boolean }[] = [
  { value: -1.0, up: true, down: false, left: false, right: false },
  { value: -5 / 7, up: true, down: false, left: false, right: true },
  { value: -3 / 7, up: false, down: false, left: false, right: true },
  { value: -1 / 7, up: false, down: true, left: false, right: true },
  { value: 1 / 7, up: false, down: true, left: false, right: false },
  { value: 3 / 7, up: false, down: true, left: true, right: false },
  { value: 5 / 7, up: false, down: false, left: true, right: false },
  { value: 1.0, up: true, down: false, left: true, right: false },
];

const readPovHat9Direction = (
  pad: Gamepad,
  prevDir: GamepadDpadDirection | null
): GamepadDpadDirection | null => {
  if (pad.axes.length < 10) return null;
  const v = getFiniteAxis(pad, 9);
  if (v === null || v > 1.1 || v < -1.1) return null;
  for (let i = 0; i < HAT9_STEPS.length; i++) {
    const step = HAT9_STEPS[i];
    if (Math.abs(v - step.value) <= HAT_STEP_TOLERANCE) {
      return resolveFourWay(step.up, step.down, step.left, step.right, prevDir);
    }
  }
  return null;
};

const readPadDirection = (
  pad: Gamepad,
  tracker: PadAxisTracker,
  prevDir: GamepadDpadDirection | null
): GamepadDpadDirection | null => {
  // 1. D-pad input: handle standard buttons AND non-standard DualShock 4 hat-switch mappings
  if (pad.mapping === 'standard') {
    const stdDpad = resolveFourWay(
      isButtonPressed(pad, 12),
      isButtonPressed(pad, 13),
      isButtonPressed(pad, 14),
      isButtonPressed(pad, 15),
      prevDir
    );
    if (stdDpad) return stdDpad;
  } else {
    // Non-standard Android TV WebView / Linux / Windows DualShock 4 mappings:
    // a) Dual hat-switch pair on axes[6]/axes[7] (AXIS_HAT_X / AXIS_HAT_Y)
    const hat67 = readHatPairDirection(pad, tracker, 6, 7, prevDir, false);
    if (hat67) return hat67;

    // b) Dual hat-switch pair on axes[4]/axes[5] (strictly guarded against triggers/right stick)
    const hat45 = readHatPairDirection(pad, tracker, 4, 5, prevDir, true);
    if (hat45) return hat45;

    // c) Single 8-way POV hat-switch axis on axes[9]
    const hat9 = readPovHat9Direction(pad, prevDir);
    if (hat9) return hat9;

    // d) Fallback to buttons[12..15] only when the pad exposes 16+ buttons
    //    (avoids misreading PS/Touchpad on 14-button raw DualShock 4 layouts)
    if (pad.buttons.length >= 16) {
      const btnDpad = resolveFourWay(
        isButtonPressed(pad, 12),
        isButtonPressed(pad, 13),
        isButtonPressed(pad, 14),
        isButtonPressed(pad, 15),
        prevDir
      );
      if (btnDpad) return btnDpad;
    }
  }

  // 2. Left analog stick (axes[0] = horizontal, axes[1] = vertical)
  const ax = getFiniteAxis(pad, 0) ?? 0;
  const ay = getFiniteAxis(pad, 1) ?? 0;
  const absX = Math.abs(ax);
  const absY = Math.abs(ay);

  if (prevDir === 'left' && ax <= -RELEASE_THRESHOLD) {
    if (absY >= PRESS_THRESHOLD && absY > absX + AXIS_SWITCH_HYSTERESIS) {
      return ay < 0 ? 'up' : 'down';
    }
    return 'left';
  }
  if (prevDir === 'right' && ax >= RELEASE_THRESHOLD) {
    if (absY >= PRESS_THRESHOLD && absY > absX + AXIS_SWITCH_HYSTERESIS) {
      return ay < 0 ? 'up' : 'down';
    }
    return 'right';
  }
  if (prevDir === 'up' && ay <= -RELEASE_THRESHOLD) {
    if (absX >= PRESS_THRESHOLD && absX > absY + AXIS_SWITCH_HYSTERESIS) {
      return ax < 0 ? 'left' : 'right';
    }
    return 'up';
  }
  if (prevDir === 'down' && ay >= RELEASE_THRESHOLD) {
    if (absX >= PRESS_THRESHOLD && absX > absY + AXIS_SWITCH_HYSTERESIS) {
      return ax < 0 ? 'left' : 'right';
    }
    return 'down';
  }

  if (absX < PRESS_THRESHOLD && absY < PRESS_THRESHOLD) {
    return null;
  }

  if (absX >= absY) {
    return ax < 0 ? 'left' : 'right';
  }
  return ay < 0 ? 'up' : 'down';
};

const safeGetGamepads = (): (Gamepad | null)[] => {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
    return [];
  }
  try {
    const pads = navigator.getGamepads();
    return Array.isArray(pads) ? pads : Array.from(pads || []);
  } catch {
    return [];
  }
};

const hasConnectedGamepad = (): boolean => {
  const pads = safeGetGamepads();
  for (let i = 0; i < pads.length; i++) {
    const pad = pads[i];
    if (pad && pad.connected) return true;
  }
  return false;
};

/**
 * Listens to paired gamepads (e.g. PS4 DualShock 4) via the HTML5 Gamepad API
 * and emits the same `tv-hardware-dpad` / `tv-hardware-dpad-up` events as the
 * remote D-pad for both D-pad buttons (standard and non-standard hat-switch
 * mappings) and left analog stick directions.
 *
 * Automatically deduplicates against native Android TV D-pad and keyboard
 * arrow events so a single press never fires twice, and stops polling when no
 * gamepad is connected or the document is hidden.
 */
export function startGamepadDpadListener(): () => void {
  let rafId: number | null = null;
  let lastPollMs = 0;
  let disposed = false;
  let seq = 0;

  let activeDir: GamepadDpadDirection | null = null;
  let activePadIndex: number | null = null;
  let nextRepeatMs = 0;
  let lastExternalDpadMs = -Infinity;
  const trackers = new Map<number, PadAxisTracker>();

  const getTracker = (padIndex: number): PadAxisTracker => {
    let t = trackers.get(padIndex);
    if (!t) {
      t = { neutralSeen: new Set<number>(), analogSeen: new Set<number>() };
      trackers.set(padIndex, t);
    }
    return t;
  };

  const emitDown = (dir: GamepadDpadDirection, repeat: boolean) => {
    seq += 1;
    window.dispatchEvent(
      new CustomEvent('tv-hardware-dpad', {
        detail: { dir, repeat, seq, source: 'gamepad' },
      })
    );
  };

  const emitUp = (dir: GamepadDpadDirection) => {
    window.dispatchEvent(
      new CustomEvent('tv-hardware-dpad-up', {
        detail: { dir, source: 'gamepad' },
      })
    );
  };

  const releaseActive = (shouldEmitUp: boolean) => {
    if (activeDir !== null) {
      const prev = activeDir;
      activeDir = null;
      activePadIndex = null;
      nextRepeatMs = 0;
      if (shouldEmitUp) {
        emitUp(prev);
      }
    }
  };

  const stopLoop = () => {
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
  };

  const poll = (nowMs: number) => {
    if (disposed) {
      rafId = null;
      return;
    }
    if (document.visibilityState === 'hidden') {
      releaseActive(true);
      rafId = null;
      return;
    }

    if (nowMs - lastPollMs >= POLL_INTERVAL_MS) {
      lastPollMs = nowMs;
      const pads = safeGetGamepads();
      let connectedCount = 0;
      let nextDir: GamepadDpadDirection | null = null;
      let nextPadIndex: number | null = null;

      // Prefer the currently active pad to avoid jitter when multiple pads exist
      if (activePadIndex !== null) {
        const currentPad = pads[activePadIndex];
        if (currentPad && currentPad.connected) {
          connectedCount += 1;
          nextDir = readPadDirection(currentPad, getTracker(currentPad.index), activeDir);
          if (nextDir !== null) {
            nextPadIndex = activePadIndex;
          }
        }
      }

      for (let i = 0; i < pads.length; i++) {
        const pad = pads[i];
        if (!pad || !pad.connected) continue;
        if (i !== activePadIndex) connectedCount += 1;
        if (i !== activePadIndex) {
          const d = readPadDirection(pad, getTracker(pad.index), null);
          if (nextDir === null && d !== null) {
            nextDir = d;
            nextPadIndex = i;
          }
        }
      }

      if (connectedCount === 0) {
        releaseActive(true);
        rafId = null;
        return;
      }

      const externalSuppressed = nowMs - lastExternalDpadMs < EXTERNAL_DPAD_SUPPRESS_MS;

      if (externalSuppressed) {
        activeDir = nextDir;
        activePadIndex = nextPadIndex;
        nextRepeatMs = 0;
      } else if (nextDir !== activeDir) {
        if (activeDir !== null) {
          emitUp(activeDir);
        }
        activeDir = nextDir;
        activePadIndex = nextPadIndex;
        if (nextDir !== null) {
          nextRepeatMs = nowMs + INITIAL_REPEAT_DELAY_MS;
          emitDown(nextDir, false);
        } else {
          nextRepeatMs = 0;
        }
      } else if (nextDir !== null && nextRepeatMs > 0 && nowMs >= nextRepeatMs) {
        nextRepeatMs = nowMs + REPEAT_INTERVAL_MS;
        emitDown(nextDir, true);
      }
    }

    rafId = window.requestAnimationFrame(poll);
  };

  const ensureLoopRunning = () => {
    if (disposed || rafId !== null) return;
    if (document.visibilityState === 'hidden') return;
    if (!hasConnectedGamepad()) return;
    lastPollMs = 0;
    rafId = window.requestAnimationFrame(poll);
  };

  const isNative = isNativeAndroidPlatform();
  let lastTouchPointerMs = -Infinity;

  const syncCursorSuppression = () => {
    const shouldHide = isNative || hasConnectedGamepad();
    document.documentElement.classList.toggle('tv-hide-cursor', shouldHide);
  };

  const shouldSuppressPointer = (): boolean =>
    isNative || hasConnectedGamepad();

  const onBlockedPointerEvent = (e: Event) => {
    if (!e.isTrusted) return;
    if (e instanceof PointerEvent && e.pointerType === 'touch') {
      lastTouchPointerMs = performance.now();
      return;
    }
    if (!shouldSuppressPointer()) return;
    if (e instanceof PointerEvent && e.pointerType !== 'mouse') return;
    e.preventDefault();
    e.stopPropagation();
  };

  const onBlockedMouseEvent = (e: MouseEvent) => {
    if (!e.isTrusted || !shouldSuppressPointer()) return;
    // Allow compatibility mouse/click events generated right after real touch input
    if (performance.now() - lastTouchPointerMs < 600) return;
    e.preventDefault();
    e.stopPropagation();
  };

  const onGamepadConnected = (e: GamepadEvent) => {
    trackers.delete(e.gamepad.index);
    syncCursorSuppression();
    ensureLoopRunning();
  };

  const onGamepadDisconnected = (e: GamepadEvent) => {
    trackers.delete(e.gamepad.index);
    if (activePadIndex === e.gamepad.index) {
      releaseActive(true);
    }
    syncCursorSuppression();
    if (!hasConnectedGamepad()) {
      releaseActive(true);
      stopLoop();
    }
  };

  const onExternalHwDpad = (e: Event) => {
    const detail = (e as CustomEvent<{ source?: string } | string>).detail;
    if (typeof detail === 'object' && detail !== null && detail.source === 'gamepad') {
      return;
    }
    lastExternalDpadMs = performance.now();
  };

  const onExternalKeyDown = (e: KeyboardEvent) => {
    if (isArrowKeyboardEvent(e)) {
      lastExternalDpadMs = performance.now();
    }
  };

  const onVisibilityOrFocus = () => {
    if (document.visibilityState === 'hidden') {
      releaseActive(true);
      stopLoop();
    } else {
      ensureLoopRunning();
    }
  };

  const onBlur = () => {
    releaseActive(true);
  };

  window.addEventListener('gamepadconnected', onGamepadConnected);
  window.addEventListener('gamepaddisconnected', onGamepadDisconnected);
  window.addEventListener('tv-hardware-dpad', onExternalHwDpad);
  window.addEventListener('keydown', onExternalKeyDown, true);
  window.addEventListener('focus', onVisibilityOrFocus);
  window.addEventListener('blur', onBlur);
  document.addEventListener('visibilitychange', onVisibilityOrFocus);
  window.addEventListener('pointermove', onBlockedPointerEvent, true);
  window.addEventListener('pointerdown', onBlockedPointerEvent, true);
  window.addEventListener('pointerup', onBlockedPointerEvent, true);
  window.addEventListener('mousemove', onBlockedMouseEvent, true);
  window.addEventListener('mousedown', onBlockedMouseEvent, true);
  window.addEventListener('mouseup', onBlockedMouseEvent, true);
  window.addEventListener('click', onBlockedMouseEvent, true);
  window.addEventListener('contextmenu', onBlockedMouseEvent, true);
  window.addEventListener('wheel', onBlockedMouseEvent, { capture: true, passive: false });

  syncCursorSuppression();
  ensureLoopRunning();

  return () => {
    disposed = true;
    stopLoop();
    releaseActive(false);
    trackers.clear();
    if (!isNative) {
      document.documentElement.classList.remove('tv-hide-cursor');
    }
    window.removeEventListener('gamepadconnected', onGamepadConnected);
    window.removeEventListener('gamepaddisconnected', onGamepadDisconnected);
    window.removeEventListener('tv-hardware-dpad', onExternalHwDpad);
    window.removeEventListener('keydown', onExternalKeyDown, true);
    window.removeEventListener('focus', onVisibilityOrFocus);
    window.removeEventListener('blur', onBlur);
    document.removeEventListener('visibilitychange', onVisibilityOrFocus);
    window.removeEventListener('pointermove', onBlockedPointerEvent, true);
    window.removeEventListener('pointerdown', onBlockedPointerEvent, true);
    window.removeEventListener('pointerup', onBlockedPointerEvent, true);
    window.removeEventListener('mousemove', onBlockedMouseEvent, true);
    window.removeEventListener('mousedown', onBlockedMouseEvent, true);
    window.removeEventListener('mouseup', onBlockedMouseEvent, true);
    window.removeEventListener('click', onBlockedMouseEvent, true);
    window.removeEventListener('contextmenu', onBlockedMouseEvent, true);
    window.removeEventListener('wheel', onBlockedMouseEvent, true);
  };
}

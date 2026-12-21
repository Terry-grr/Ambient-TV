import { isNativeAndroidPlatform } from '../services/nativeApps';

export type GamepadDpadDirection = 'up' | 'down' | 'left' | 'right';

const PRESS_THRESHOLD = 0.55;
const RELEASE_THRESHOLD = 0.35;
const RIGHT_STICK_DEADZONE = 0.18;
const RIGHT_STICK_RELEASE = 0.12;
const AXIS_SWITCH_HYSTERESIS = 0.15;
const HAT_NEUTRAL_EPS = 0.12;
const HAT_DIGITAL_MIN = 0.88;
const HAT_STEP_TOLERANCE = 0.08;
const POLL_INTERVAL_MS = 30;
const INITIAL_REPEAT_DELAY_MS = 260;
const REPEAT_INTERVAL_MS = 135;
const EXTERNAL_DPAD_SUPPRESS_MS = 240;
const DEBUG_LOG_THROTTLE_MS = 250;
const DEBUG_AXIS_DELTA = 0.2;

interface PadAxisTracker {
  neutralSeen: Set<number>;
  analogSeen: Set<number>;
  lastDebugAxes: number[];
  lastDebugButtons: string;
  lastDebugLogMs: number;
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

  // Guard against analog triggers (L2/R2) resting at -1.0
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

const readStickDirection = (
  ax: number,
  ay: number,
  prevDir: GamepadDpadDirection | null,
  pressThreshold: number = PRESS_THRESHOLD,
  releaseThreshold: number = RELEASE_THRESHOLD
): GamepadDpadDirection | null => {
  const absX = Math.abs(ax);
  const absY = Math.abs(ay);

  if (prevDir === 'left' && ax <= -releaseThreshold) {
    if (absY >= pressThreshold && absY > absX + AXIS_SWITCH_HYSTERESIS) {
      return ay < 0 ? 'up' : 'down';
    }
    return 'left';
  }
  if (prevDir === 'right' && ax >= releaseThreshold) {
    if (absY >= pressThreshold && absY > absX + AXIS_SWITCH_HYSTERESIS) {
      return ay < 0 ? 'up' : 'down';
    }
    return 'right';
  }
  if (prevDir === 'up' && ay <= -releaseThreshold) {
    if (absX >= pressThreshold && absX > absY + AXIS_SWITCH_HYSTERESIS) {
      return ax < 0 ? 'left' : 'right';
    }
    return 'up';
  }
  if (prevDir === 'down' && ay >= releaseThreshold) {
    if (absX >= pressThreshold && absX > absY + AXIS_SWITCH_HYSTERESIS) {
      return ax < 0 ? 'left' : 'right';
    }
    return 'down';
  }

  if (absX < pressThreshold && absY < pressThreshold) {
    return null;
  }
  if (absX >= absY) {
    return ax < 0 ? 'left' : 'right';
  }
  return ay < 0 ? 'up' : 'down';
};

const readGuardedStickPair = (
  pad: Gamepad,
  tracker: PadAxisTracker,
  xIndex: number,
  yIndex: number,
  prevDir: GamepadDpadDirection | null,
  requireNeutralSeen: boolean,
  pressThreshold: number = PRESS_THRESHOLD,
  releaseThreshold: number = RELEASE_THRESHOLD
): GamepadDpadDirection | null => {
  const ax = getFiniteAxis(pad, xIndex);
  const ay = getFiniteAxis(pad, yIndex);
  if (ax === null || ay === null) return null;

  observeHatCandidateAxis(tracker, xIndex, ax);
  observeHatCandidateAxis(tracker, yIndex, ay);

  if (requireNeutralSeen && (!tracker.neutralSeen.has(xIndex) || !tracker.neutralSeen.has(yIndex))) {
    return null;
  }
  return readStickDirection(ax, ay, prevDir, pressThreshold, releaseThreshold);
};

// Temporary debug logger so exact DualShock 4 axes/buttons can be inspected
// in Chrome DevTools or Android TV logcat (tag: AmbientTVWebView).
const logGamepadDebugSnapshot = (
  pad: Gamepad,
  tracker: PadAxisTracker,
  nowMs: number,
  force: boolean
) => {
  const roundedAxes = pad.axes.map((v) =>
    typeof v === 'number' && Number.isFinite(v) ? Number(v.toFixed(3)) : 0
  );
  const pressedList = pad.buttons
    .map((b, i) =>
      b && (b.pressed || b.value > 0.1) ? `${i}:${Number(b.value.toFixed(2))}` : null
    )
    .filter((entry): entry is string => entry !== null);
  const buttonsKey = pressedList.join(',');

  let axesChanged = roundedAxes.length !== tracker.lastDebugAxes.length;
  if (!axesChanged) {
    for (let i = 0; i < roundedAxes.length; i++) {
      if (Math.abs(roundedAxes[i] - tracker.lastDebugAxes[i]) >= DEBUG_AXIS_DELTA) {
        axesChanged = true;
        break;
      }
    }
  }
  const buttonsChanged = buttonsKey !== tracker.lastDebugButtons;

  if (!force && !axesChanged && !buttonsChanged) {
    return;
  }
  if (!force && nowMs - tracker.lastDebugLogMs < DEBUG_LOG_THROTTLE_MS) {
    return;
  }

  tracker.lastDebugAxes = roundedAxes;
  tracker.lastDebugButtons = buttonsKey;
  tracker.lastDebugLogMs = nowMs;

  console.log(
    `[GamepadDebug] ${JSON.stringify({
      idx: pad.index,
      id: pad.id,
      mapping: pad.mapping || '(none)',
      axes: roundedAxes,
      rightStick: {
        x: roundedAxes.length > 2 ? roundedAxes[2] : null,
        y: roundedAxes.length > 3 ? roundedAxes[3] : null,
      },
      pressedButtons: pressedList,
      buttonCount: pad.buttons.length,
    })}`
  );
};

const readPadDirection = (
  pad: Gamepad,
  tracker: PadAxisTracker,
  prevDir: GamepadDpadDirection | null
): GamepadDpadDirection | null => {
  const isStandard = pad.mapping === 'standard';

  // 1. D-pad buttons (12-15) — read on standard pads, or on non-standard pads with 16+ buttons
  if (isStandard || pad.buttons.length >= 16) {
    const btnDpad = resolveFourWay(
      isButtonPressed(pad, 12),
      isButtonPressed(pad, 13),
      isButtonPressed(pad, 14),
      isButtonPressed(pad, 15),
      prevDir
    );
    if (btnDpad) return btnDpad;
  }

  // 2. D-pad HAT axes (check even on standard pads in case Chromium maps DS4 HAT separately)
  const hat67 = readHatPairDirection(pad, tracker, 6, 7, prevDir, false);
  if (hat67) return hat67;

  const hat45 = readHatPairDirection(pad, tracker, 4, 5, prevDir, true);
  if (hat45) return hat45;

  const hat9 = readPovHat9Direction(pad, prevDir);
  if (hat9) return hat9;

  // 3. Left analog stick (axes[0] / axes[1])
  const leftStick = readGuardedStickPair(pad, tracker, 0, 1, prevDir, false);
  if (leftStick) return leftStick;

  // 4. Right analog stick (axes[2] / axes[3] with 0.18 deadzone, plus guarded axes[4] / axes[5])
  //    Non-standard pads require neutral-at-0 observed first so resting -1.0 triggers never misfire.
  const rightStick23 = readGuardedStickPair(
    pad,
    tracker,
    2,
    3,
    prevDir,
    !isStandard,
    RIGHT_STICK_DEADZONE,
    RIGHT_STICK_RELEASE
  );
  if (rightStick23) return rightStick23;

  const rightStick45 = readGuardedStickPair(
    pad,
    tracker,
    4,
    5,
    prevDir,
    true,
    RIGHT_STICK_DEADZONE,
    RIGHT_STICK_RELEASE
  );
  if (rightStick45) return rightStick45;

  return null;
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
 * remote D-pad for D-pad buttons (12-15), HAT axes (axes[6/7], digital
 * axes[4/5], 8-way axes[9]), left stick (axes[0/1]), and right stick
 * (axes[2/3] and axes[4/5]).
 *
 * Also hides the mouse cursor and ignores trusted mouse/trackpad events on
 * Android TV or while a controller is connected.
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
      t = {
        neutralSeen: new Set<number>(),
        analogSeen: new Set<number>(),
        lastDebugAxes: [],
        lastDebugButtons: '',
        lastDebugLogMs: 0,
      };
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
          const tracker = getTracker(currentPad.index);
          if (currentPad.index === 0) {
            logGamepadDebugSnapshot(currentPad, tracker, nowMs, false);
          }
          nextDir = readPadDirection(currentPad, tracker, activeDir);
          if (nextDir !== null) {
            nextPadIndex = activePadIndex;
          }
        }
      }

      for (let i = 0; i < pads.length; i++) {
        const pad = pads[i];
        if (!pad || !pad.connected) continue;
        if (i !== activePadIndex) {
          connectedCount += 1;
          const tracker = getTracker(pad.index);
          if (pad.index === 0) {
            logGamepadDebugSnapshot(pad, tracker, nowMs, false);
          }
          const d = readPadDirection(pad, tracker, null);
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
    const tracker = getTracker(e.gamepad.index);
    if (e.gamepad.index === 0) {
      logGamepadDebugSnapshot(e.gamepad, tracker, performance.now(), true);
    }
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

  const onBackground = () => {
    releaseActive(true);
    stopLoop();
  };

  const onBlur = () => {
    releaseActive(true);
    stopLoop();
  };

  window.addEventListener('gamepadconnected', onGamepadConnected);
  window.addEventListener('gamepaddisconnected', onGamepadDisconnected);
  window.addEventListener('tv-hardware-dpad', onExternalHwDpad);
  window.addEventListener('keydown', onExternalKeyDown, true);
  window.addEventListener('focus', onVisibilityOrFocus);
  window.addEventListener('blur', onBlur);
  window.addEventListener('pagehide', onBackground);
  window.addEventListener('pageshow', onVisibilityOrFocus);
  window.addEventListener('tv-app-background', onBackground);
  window.addEventListener('tv-app-foreground', onVisibilityOrFocus);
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
    window.removeEventListener('pagehide', onBackground);
    window.removeEventListener('pageshow', onVisibilityOrFocus);
    window.removeEventListener('tv-app-background', onBackground);
    window.removeEventListener('tv-app-foreground', onVisibilityOrFocus);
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

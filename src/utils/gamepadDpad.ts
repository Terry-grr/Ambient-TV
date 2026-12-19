export type GamepadDpadDirection = 'up' | 'down' | 'left' | 'right';

const PRESS_THRESHOLD = 0.55;
const RELEASE_THRESHOLD = 0.35;
const AXIS_SWITCH_HYSTERESIS = 0.15;
const POLL_INTERVAL_MS = 30;
const INITIAL_REPEAT_DELAY_MS = 260;
const REPEAT_INTERVAL_MS = 135;
const EXTERNAL_DPAD_SUPPRESS_MS = 240;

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

const readPadDirection = (
  pad: Gamepad,
  prevDir: GamepadDpadDirection | null
): GamepadDpadDirection | null => {
  // 1. Standard D-pad buttons (PS4 DualShock 4 / DualSense / Xbox / W3C standard)
  const up = isButtonPressed(pad, 12);
  const down = isButtonPressed(pad, 13);
  const left = isButtonPressed(pad, 14);
  const right = isButtonPressed(pad, 15);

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

  // 2. Left analog stick (axes[0] = horizontal, axes[1] = vertical)
  const ax = typeof pad.axes[0] === 'number' && Number.isFinite(pad.axes[0]) ? pad.axes[0] : 0;
  const ay = typeof pad.axes[1] === 'number' && Number.isFinite(pad.axes[1]) ? pad.axes[1] : 0;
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
 * remote D-pad for both D-pad buttons and left analog stick directions.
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
          nextDir = readPadDirection(currentPad, activeDir);
          if (nextDir !== null) {
            nextPadIndex = activePadIndex;
          }
        }
      }

      for (let i = 0; i < pads.length; i++) {
        const pad = pads[i];
        if (!pad || !pad.connected) continue;
        if (i !== activePadIndex) connectedCount += 1;
        if (nextDir === null && i !== activePadIndex) {
          const d = readPadDirection(pad, null);
          if (d !== null) {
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
        // Native Android TV or keyboard arrows are actively driving this input.
        // Keep tracking silently without emitting duplicate events.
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

  const onGamepadConnected = () => {
    ensureLoopRunning();
  };

  const onGamepadDisconnected = () => {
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

  ensureLoopRunning();

  return () => {
    disposed = true;
    stopLoop();
    releaseActive(false);
    window.removeEventListener('gamepadconnected', onGamepadConnected);
    window.removeEventListener('gamepaddisconnected', onGamepadDisconnected);
    window.removeEventListener('tv-hardware-dpad', onExternalHwDpad);
    window.removeEventListener('keydown', onExternalKeyDown, true);
    window.removeEventListener('focus', onVisibilityOrFocus);
    window.removeEventListener('blur', onBlur);
    document.removeEventListener('visibilitychange', onVisibilityOrFocus);
  };
}

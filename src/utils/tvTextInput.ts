import { isNativeAndroidPlatform } from '../services/nativeApps';
import { showAndroidSoftKeyboardForElement } from '../services/systemSettings';

const ACTIVATING_TIMERS = new WeakMap<HTMLElement, number>();

export function isTextInputElement(
  el: EventTarget | null
): el is HTMLInputElement | HTMLTextAreaElement {
  if (el instanceof HTMLTextAreaElement) return !el.disabled;
  if (el instanceof HTMLInputElement) {
    return (
      !el.disabled &&
      ![
        'range',
        'checkbox',
        'radio',
        'file',
        'button',
        'submit',
        'reset',
        'hidden',
      ].includes(el.type)
    );
  }
  return false;
}

/**
 * Only lock idle text inputs with HTML `readOnly` on native Android TV so
 * D-pad focus highlights the input border without immediately popping up the
 * Leanback soft keyboard. In regular web browsers / preview, keep `readOnly`
 * off so tapping immediately opens touch keyboards while capture-phase key
 * handlers manage D-pad/Enter until `dataset.tvTextEditing === 'true'`.
 */
export function shouldUseReadOnlyNavigationGuard(): boolean {
  return isNativeAndroidPlatform();
}

export function isActivelyEditingTextElement(el: EventTarget | null): boolean {
  return (
    isTextInputElement(el) &&
    !el.readOnly &&
    el.dataset.tvTextEditing === 'true'
  );
}

export function syncTextInputPassthrough(active?: boolean): void {
  try {
    const guard = window.AmbientHomeGuard;
    if (!guard?.setTextInputPassthrough) return;
    if (typeof active === 'boolean') {
      guard.setTextInputPassthrough(active);
      return;
    }
    const el = document.activeElement as HTMLElement | null;
    const shouldPassthrough =
      el !== null &&
      (el.tagName === 'SELECT' || isActivelyEditingTextElement(el));
    guard.setTextInputPassthrough(shouldPassthrough);
  } catch {
    // Ignore native bridge sync errors
  }
}

function scheduleClearActivating(el: HTMLElement, delayMs = 180): void {
  const existing = ACTIVATING_TIMERS.get(el);
  if (existing !== undefined) {
    window.clearTimeout(existing);
  }
  const timer = window.setTimeout(() => {
    ACTIVATING_TIMERS.delete(el);
    delete el.dataset.tvActivating;
  }, delayMs);
  ACTIVATING_TIMERS.set(el, timer);
}

export function armTextInputBorderOnly(
  el: HTMLInputElement | HTMLTextAreaElement
): void {
  const existing = ACTIVATING_TIMERS.get(el);
  if (existing !== undefined) {
    window.clearTimeout(existing);
    ACTIVATING_TIMERS.delete(el);
  }
  delete el.dataset.tvActivating;
  delete el.dataset.tvPointerWasLocked;
  delete el.dataset.tvTextEditing;
  el.readOnly = shouldUseReadOnlyNavigationGuard();
  syncTextInputPassthrough();
}

export function unlockTextInputOnPointerDown(
  el: HTMLInputElement | HTMLTextAreaElement
): void {
  const wasLocked = el.readOnly || el.dataset.tvTextEditing !== 'true';
  el.dataset.tvPointerWasLocked = wasLocked ? 'true' : 'false';
  el.dataset.tvActivating = 'true';
  el.dataset.tvTextEditing = 'true';
  el.readOnly = false;
  syncTextInputPassthrough(true);
  scheduleClearActivating(el, 220);
}

export function activateTextInputEdit(
  el: HTMLInputElement | HTMLTextAreaElement,
  options?: { fromPointer?: boolean }
): void {
  const fromPointer = Boolean(options?.fromPointer);
  const pointerWasLocked = el.dataset.tvPointerWasLocked === 'true';
  delete el.dataset.tvPointerWasLocked;

  const wasLocked =
    pointerWasLocked || el.readOnly || el.dataset.tvTextEditing !== 'true';
  const isNative = isNativeAndroidPlatform();

  el.dataset.tvActivating = 'true';
  el.dataset.tvTextEditing = 'true';
  el.readOnly = false;
  syncTextInputPassthrough(true);
  scheduleClearActivating(el, 220);

  // On Android WebView, if an input already held focus while readOnly was true,
  // re-attaching focus helps Chromium's ImeAdapter refresh TextInputType.
  // Avoid blurring inside web browser pointer taps so mobile user activation
  // for soft keyboards is never interrupted.
  if (isNative && wasLocked && document.activeElement === el) {
    el.blur();
  }

  if (!fromPointer) {
    el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'auto' });
  }

  if (document.activeElement !== el) {
    el.focus({ preventScroll: true });
  }

  if (!fromPointer && wasLocked) {
    try {
      const len = el.value.length;
      el.setSelectionRange(len, len);
    } catch {
      // Ignore input types that disallow setSelectionRange
    }
  }

  if (isNative) {
    void showAndroidSoftKeyboardForElement(el, false);
  }
}

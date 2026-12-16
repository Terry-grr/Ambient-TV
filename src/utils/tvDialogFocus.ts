import {
  armTextInputBorderOnly,
  isTextInputElement,
} from './tvTextInput';

export function getActiveDialog(): HTMLElement | null {
  const candidates = Array.from(
    document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]')
  ).filter((el) => {
    if (el.hasAttribute('hidden')) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    if (el.getClientRects().length === 0) return false;
    return true;
  });
  if (candidates.length === 0) return null;
  let topDialog = candidates[candidates.length - 1];
  let topZ =
    Number.parseInt(window.getComputedStyle(topDialog).zIndex || '0', 10) || 0;
  for (let i = 0; i < candidates.length - 1; i++) {
    const cand = candidates[i];
    const z =
      Number.parseInt(window.getComputedStyle(cand).zIndex || '0', 10) || 0;
    if (z > topZ) {
      topZ = z;
      topDialog = cand;
    }
  }
  return topDialog;
}

export function getDialogFocusables(dialog: HTMLElement): HTMLElement[] {
  const candidates = Array.from(
    dialog.querySelectorAll<HTMLElement>(
      'button:not([disabled]), a[href], input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([type="hidden"]):not([disabled]), [data-tv-scroll-body="true"]'
    )
  );
  return candidates.filter((el) => {
    if (el.getAttribute('aria-hidden') === 'true') return false;
    if (el.closest('[hidden], [aria-hidden="true"]')) return false;
    if (el.getClientRects().length === 0) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    if (el.hasAttribute('data-tv-scroll-body')) {
      return el.scrollHeight > el.clientHeight + 2;
    }
    return true;
  });
}

export function setDialogFocusedElement(
  dialog: HTMLElement,
  el: HTMLElement | null
): void {
  dialog
    .querySelectorAll<HTMLElement>('[data-tv-focus="true"]')
    .forEach((prev) => {
      if (prev !== el) {
        delete prev.dataset.tvFocus;
      }
    });
  if (!el) return;
  el.dataset.tvFocus = 'true';
  if (isTextInputElement(el) && el.dataset.tvTextEditing !== 'true') {
    armTextInputBorderOnly(el);
  }
  el.focus({ preventScroll: true });
}

export function getDialogFocusedElement(
  dialog: HTMLElement,
  focusables: HTMLElement[]
): HTMLElement | null {
  const reactManaged = dialog.dataset.reactFocusManaged === 'true';
  if (reactManaged) {
    const tracked = dialog.querySelector<HTMLElement>('[data-tv-focus="true"]');
    if (tracked && focusables.includes(tracked)) {
      return tracked;
    }
  }
  const active = document.activeElement as HTMLElement | null;
  if (active && dialog.contains(active) && focusables.includes(active)) {
    if (!reactManaged && active.dataset.tvFocus !== 'true') {
      dialog
        .querySelectorAll<HTMLElement>('[data-tv-focus="true"]')
        .forEach((prev) => delete prev.dataset.tvFocus);
      active.dataset.tvFocus = 'true';
    }
    return active;
  }
  const tracked = dialog.querySelector<HTMLElement>('[data-tv-focus="true"]');
  if (tracked && focusables.includes(tracked)) {
    return tracked;
  }
  return null;
}

export function moveDialogFocus(
  dir: 'up' | 'down' | 'left' | 'right',
  instantScroll: boolean
): boolean {
  const dialog = getActiveDialog();
  if (!dialog) return false;
  const focusables = getDialogFocusables(dialog);
  if (focusables.length === 0) return false;

  const active = getDialogFocusedElement(dialog, focusables);
  if (!active) {
    const preferred =
      focusables.find((el) => el.dataset.autofocus === 'true') ??
      focusables.find((el) => !el.getAttribute('aria-label')?.startsWith('Close')) ??
      focusables[0];
    setDialogFocusedElement(dialog, preferred);
    preferred.scrollIntoView({
      block: 'nearest',
      inline: 'nearest',
      behavior: instantScroll ? 'auto' : 'smooth',
    });
    return true;
  }

  if (
    active instanceof HTMLInputElement &&
    active.type === 'range' &&
    (dir === 'left' || dir === 'right')
  ) {
    const min = Number(active.min || '0');
    const max = Number(active.max || '100');
    const step = Math.max(1, Number(active.step || '5'));
    const cur = Number(active.value);
    const next =
      dir === 'left' ? Math.max(min, cur - step) : Math.min(max, cur + step);
    if (next !== cur) {
      const nativeSetter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value'
      )?.set;
      nativeSetter?.call(active, String(next));
      active.dispatchEvent(new Event('input', { bubbles: true }));
      active.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }
  }

  if (active.hasAttribute('data-tv-scroll-body')) {
    if (dir === 'left' || dir === 'right') {
      return true;
    }
    const step = Math.max(72, Math.round(active.clientHeight * 0.45));
    const maxScrollTop = Math.max(0, active.scrollHeight - active.clientHeight);
    if (dir === 'down' && active.scrollTop < maxScrollTop - 2) {
      active.scrollTo({
        top: Math.min(maxScrollTop, active.scrollTop + step),
        behavior: instantScroll ? 'auto' : 'smooth',
      });
      return true;
    }
    if (dir === 'up' && active.scrollTop > 2) {
      active.scrollTo({
        top: Math.max(0, active.scrollTop - step),
        behavior: instantScroll ? 'auto' : 'smooth',
      });
      return true;
    }
  }

  const curRect = active.getBoundingClientRect();
  const cx = curRect.left + curRect.width / 2;
  const cy = curRect.top + curRect.height / 2;

  const validCandidates: Array<{
    el: HTMLElement;
    primary: number;
    cross: number;
  }> = [];

  for (const cand of focusables) {
    if (cand === active) continue;
    const r = cand.getBoundingClientRect();
    const candCx = r.left + r.width / 2;
    const candCy = r.top + r.height / 2;
    const isScrollBody = cand.hasAttribute('data-tv-scroll-body');
    const horizCross = isScrollBody
      ? cx < r.left
        ? r.left - cx
        : cx > r.right
        ? cx - r.right
        : 0
      : Math.abs(candCx - cx);

    let valid = false;
    let primary = 0;
    let cross = 0;

    if (dir === 'right') {
      valid = candCx > cx;
      primary = candCx - cx;
      cross = Math.abs(candCy - cy);
    } else if (dir === 'left') {
      valid = candCx < cx;
      primary = cx - candCx;
      cross = Math.abs(candCy - cy);
    } else if (dir === 'down') {
      valid = candCy > cy;
      primary = candCy - cy;
      cross = horizCross;
    } else {
      valid = candCy < cy;
      primary = cy - candCy;
      cross = horizCross;
    }

    if (valid) {
      validCandidates.push({ el: cand, primary, cross });
    }
  }

  let bestEl: HTMLElement | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const c of validCandidates) {
    const score = c.primary * 1.0 + c.cross * 2.2;
    if (score < bestScore) {
      bestScore = score;
      bestEl = c.el;
    }
  }

  if (bestEl) {
    setDialogFocusedElement(dialog, bestEl);
    bestEl.scrollIntoView({
      block: 'nearest',
      inline: 'nearest',
      behavior: instantScroll ? 'auto' : 'smooth',
    });
    return true;
  }

  // Fallback sequential stepping so navigation never stalls
  const curIdx = focusables.indexOf(active);
  if (curIdx !== -1) {
    let nextIdx = curIdx;
    if (dir === 'down' || dir === 'right') {
      nextIdx = (curIdx + 1) % focusables.length;
    } else {
      nextIdx = (curIdx - 1 + focusables.length) % focusables.length;
    }
    const nextEl = focusables[nextIdx];
    if (nextEl && nextEl !== active) {
      setDialogFocusedElement(dialog, nextEl);
      nextEl.scrollIntoView({
        block: 'nearest',
        inline: 'nearest',
        behavior: instantScroll ? 'auto' : 'smooth',
      });
      return true;
    }
  }

  return false;
}

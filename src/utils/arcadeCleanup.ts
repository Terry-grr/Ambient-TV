import type { MutableRefObject } from 'react';

/**
 * Synchronously releases a canvas element's GPU/Skia backing buffer and clears its ref
 * so repeated Arcade open/close cycles do not retain megabytes of WebView surface memory.
 */
export function releaseCanvasRef(
  ref: MutableRefObject<HTMLCanvasElement | null>
): void {
  const canvas = ref.current;
  if (!canvas) return;
  try {
    canvas.width = 0;
    canvas.height = 0;
  } catch {
    // Ignore detached/locked canvas errors
  }
  ref.current = null;
}

/**
 * Releases an array of offscreen sprite canvases by zeroing each backing buffer.
 */
export function releaseCanvasArrayRef(
  ref: MutableRefObject<HTMLCanvasElement[] | null>
): void {
  const list = ref.current;
  if (!list) return;
  for (let i = 0; i < list.length; i++) {
    const off = list[i];
    if (!off) continue;
    try {
      off.width = 0;
      off.height = 0;
    } catch {
      // Ignore release errors
    }
  }
  list.length = 0;
  ref.current = null;
}

/**
 * Synchronously removes all child nodes from an SVG container/defs node on unmount
 * so complex procedural scene trees release immediately.
 */
export function clearSvgSubtree(node: SVGElement | null): void {
  if (!node) return;
  try {
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  } catch {
    // Ignore detached SVG node errors
  }
}

/**
 * Closes any tracked WebAudio context cleanly without throwing.
 */
export function closeAudioContextRef(
  ref: MutableRefObject<AudioContext | null>
): void {
  const ctx = ref.current;
  if (!ctx) return;
  ref.current = null;
  try {
    if (ctx.state !== 'closed') {
      void ctx.close();
    }
  } catch {
    // Ignore audio context close errors
  }
}

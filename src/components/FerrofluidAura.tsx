import React, { useEffect, useId, useRef, useState } from 'react';
import { AnimationQuality, FerrofluidIntensity } from '../types/launcher';

interface RectBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface MeasuredRect extends RectBox {
  key: string;
}

interface PaddedBox {
  x: number;
  y: number;
  w: number;
  h: number;
  r: number;
}

type EdgeSide = 'left' | 'right' | 'top' | 'bottom';

interface Point2D {
  x: number;
  y: number;
}

interface EdgeAnchor {
  s: number;
  pt: Point2D;
}

interface FluidAnimState {
  active: boolean;
  startTime: number;
  duration: number;
  initialCovA: number;
  aBox: PaddedBox;
  bBox: PaddedBox;
  aPerimeter: number;
  bPerimeter: number;
  srcEdge: EdgeSide;
  destEdge: EdgeSide;
  edgeFrac: number;
  aExit: EdgeAnchor;
  bEntry: EdgeAnchor;
  bridgeStart: Point2D;
  liveDrop: Point2D;
  aCoverage: number;
  bCoverage: number;
}

interface FerrofluidAuraProps {
  containerRef: React.RefObject<HTMLElement | null>;
  activeKey: string | null;
  getElementByKey: (key: string) => HTMLElement | null;
  intensity: FerrofluidIntensity;
  animationQuality?: AnimationQuality;
  borderRadius?: number;
  variant?: 'tile' | 'row';
  pulseActive?: boolean;
  liteMode?: boolean;
}

const EDGE_FRACTIONS = [0.28, 0.5, 0.72] as const;
const FLUID_DURATION_MS = 248;
const FLUID_INTERRUPT_DURATION_MS = 218;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Evaluates cubic-bezier(0.82, 0, 0.18, 1) in zero allocations.
 * Gentle, unhurried start as Icon A's three closest sides gather,
 * rapid midpoint zip across the liquid bridge, and a softer organic seal on Icon B.
 */
function cubicBezier8218(t: number): number {
  const x = clamp(t, 0, 1);
  if (x <= 0) return 0;
  if (x >= 1) return 1;

  let u = x;
  for (let i = 0; i < 6; i++) {
    const inv = 1 - u;
    const xu =
      3 * inv * inv * u * 0.82 + 3 * inv * u * u * 0.18 + u * u * u;
    const dx =
      3 * inv * inv * 0.82 +
      6 * inv * u * (0.18 - 0.82) +
      3 * u * u * (1 - 0.18);
    if (Math.abs(dx) < 1e-5) break;
    u = clamp(u - (xu - x) / dx, 0, 1);
  }
  const inv = 1 - u;
  return clamp(3 * inv * u * u + u * u * u, 0, 1);
}

function toPaddedBox(
  rect: RectBox,
  pad: number,
  radius: number
): PaddedBox {
  const w = Math.max(4, rect.width + pad * 2);
  const h = Math.max(4, rect.height + pad * 2);
  const r = clamp(radius + pad, 0, Math.min(w / 2 - 0.5, h / 2 - 0.5));
  return {
    x: rect.x - pad,
    y: rect.y - pad,
    w,
    h,
    r,
  };
}

function getBoxCenter(box: PaddedBox): Point2D {
  return {
    x: box.x + box.w / 2,
    y: box.y + box.h / 2,
  };
}

function chooseTransferEdges(
  fromBox: PaddedBox,
  toBox: PaddedBox
): { srcEdge: EdgeSide; destEdge: EdgeSide } {
  const ac = getBoxCenter(fromBox);
  const bc = getBoxCenter(toBox);
  const dx = bc.x - ac.x;
  const dy = bc.y - ac.y;

  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0
      ? { srcEdge: 'right', destEdge: 'left' }
      : { srcEdge: 'left', destEdge: 'right' };
  }
  return dy >= 0
    ? { srcEdge: 'bottom', destEdge: 'top' }
    : { srcEdge: 'top', destEdge: 'bottom' };
}

function computeRoundedRectPerimeter(box: PaddedBox): number {
  const fx = Math.max(0, box.w - 2 * box.r);
  const fy = Math.max(0, box.h - 2 * box.r);
  return 2 * fx + 2 * fy + 2 * Math.PI * box.r;
}

/**
 * Returns the exact arc-length position `s` and 2D coordinate on an SVG
 * `<rect x y width height rx ry>` clockwise perimeter for a given edge.
 */
function computeRectEdgeAnchor(
  box: PaddedBox,
  edge: EdgeSide,
  edgeFraction: number
): EdgeAnchor {
  const { x, y, w, h, r } = box;
  const fx = Math.max(0, w - 2 * r);
  const fy = Math.max(0, h - 2 * r);
  const arc = (Math.PI / 2) * r;
  const f = clamp(edgeFraction, 0.15, 0.85);

  if (edge === 'top') {
    return {
      s: fx * f,
      pt: { x: x + r + fx * f, y },
    };
  }
  if (edge === 'right') {
    return {
      s: fx + arc + fy * f,
      pt: { x: x + w, y: y + r + fy * f },
    };
  }
  if (edge === 'bottom') {
    return {
      s: fx + arc + fy + arc + fx * (1 - f),
      pt: { x: x + r + fx * f, y: y + h },
    };
  }
  return {
    s: fx + arc + fy + arc + fx + arc + fy * (1 - f),
    pt: { x, y: y + r + fy * f },
  };
}

function applyCenteredRectDash(
  el: SVGRectElement | null,
  perimeter: number,
  cov: number,
  centerS: number,
  strokeWidth: number
) {
  if (!el) return;
  if (cov <= 0.004 || perimeter <= 0.5) {
    el.style.opacity = '0';
    return;
  }
  el.style.opacity = '1';
  el.setAttribute('stroke-width', `${strokeWidth.toFixed(2)}`);

  if (cov >= 0.996) {
    el.setAttribute('stroke-dasharray', 'none');
    el.setAttribute('stroke-dashoffset', '0');
    return;
  }

  const dashLen = Math.max(0.5, perimeter * cov);
  const gapLen = Math.max(0.1, perimeter - dashLen);
  const startS = (((centerS - dashLen / 2) % perimeter) + perimeter) % perimeter;
  el.setAttribute('stroke-dasharray', `${dashLen.toFixed(2)} ${gapLen.toFixed(2)}`);
  el.setAttribute('stroke-dashoffset', `${(-startS).toFixed(2)}`);
}

export const FerrofluidAura: React.FC<FerrofluidAuraProps> = ({
  containerRef,
  activeKey,
  getElementByKey,
  intensity,
  animationQuality,
  borderRadius = 12,
  variant = 'tile',
  pulseActive = false,
  liteMode = false,
}) => {
  const effectiveQuality: AnimationQuality =
    animationQuality ?? (liteMode ? 'smooth' : 'polished');

  const rawFilterId = useId();
  const gooFilterId = `ferro-goo-${rawFilterId.replace(/:/g, '')}`;

  const [rect, setRect] = useState<MeasuredRect | null>(null);
  const [measuredRadius, setMeasuredRadius] = useState<number | null>(null);
  const [wrapCycle, setWrapCycle] = useState(0);
  const [isSettledIdle, setIsSettledIdle] = useState(true);
  const prevActiveKeyRef = useRef<string | null>(activeKey);
  const idleSettleTimerRef = useRef<number | null>(null);

  // Live refs for zero-re-render 60/120fps interruptible Gooey Metaball rAF loop
  const targetRectRef = useRef<MeasuredRect | null>(null);
  const lastSettledRectRef = useRef<MeasuredRect | null>(null);
  const prevAnimatedKeyRef = useRef<string | null>(null);
  const fluidAnimRef = useRef<FluidAnimState | null>(null);
  const fluidRafRef = useRef<number>(0);

  const ringBoxRef = useRef<HTMLDivElement | null>(null);
  const svgLayerRef = useRef<SVGSVGElement | null>(null);
  const gooLayerRef = useRef<SVGGElement | null>(null);
  const aGroupGooRef = useRef<SVGGElement | null>(null);
  const bGroupGooRef = useRef<SVGGElement | null>(null);
  const rectAGooRef = useRef<SVGRectElement | null>(null);
  const rectBGooRef = useRef<SVGRectElement | null>(null);
  const bridgeGooRef = useRef<SVGPathElement | null>(null);
  const dropletGooRef = useRef<SVGEllipseElement | null>(null);

  const aGroupCrispRef = useRef<SVGGElement | null>(null);
  const bGroupCrispRef = useRef<SVGGElement | null>(null);
  const rectACrispRef = useRef<SVGRectElement | null>(null);
  const rectBCrispRef = useRef<SVGRectElement | null>(null);
  const bridgeCrispRef = useRef<SVGPathElement | null>(null);
  const dropletCrispRef = useRef<SVGEllipseElement | null>(null);

  const reducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const isBasic = effectiveQuality === 'basic' || reducedMotion;
  const isPolished = effectiveQuality === 'polished' && !reducedMotion;
  const isFluid = effectiveQuality === 'fluid' && !reducedMotion;
  const isSpotlight = effectiveQuality === 'spotlight' && !reducedMotion;

  const pad = variant === 'row' ? 2 : 3;
  const innerRadius = measuredRadius ?? borderRadius;

  const ringStrokeWidth =
    intensity === 'subtle' ? 1.5 : intensity === 'vivid' ? 2.25 : 1.85;
  const crispColor = pulseActive ? '#FCD34D' : '#F4F8FF';

  const glowRgba = pulseActive
    ? intensity === 'subtle'
      ? 'rgba(245, 158, 11, 0.34)'
      : intensity === 'vivid'
      ? 'rgba(245, 158, 11, 0.68)'
      : 'rgba(245, 158, 11, 0.50)'
    : intensity === 'subtle'
    ? 'rgba(207, 230, 255, 0.34)'
    : intensity === 'vivid'
    ? 'rgba(207, 230, 255, 0.68)'
    : 'rgba(207, 230, 255, 0.50)';

  const visualStyleRef = useRef({
    ringStrokeWidth,
    crispColor,
    glowRgba,
    pad,
    innerRadius,
  });
  visualStyleRef.current = {
    ringStrokeWidth,
    crispColor,
    glowRgba,
    pad,
    innerRadius,
  };

  useEffect(() => {
    if (
      activeKey &&
      prevActiveKeyRef.current !== null &&
      prevActiveKeyRef.current !== activeKey &&
      effectiveQuality === 'polished'
    ) {
      setWrapCycle((c) => c + 1);
    }
    prevActiveKeyRef.current = activeKey;
    if (idleSettleTimerRef.current !== null) {
      window.clearTimeout(idleSettleTimerRef.current);
      idleSettleTimerRef.current = null;
    }
    if (!activeKey) {
      setIsSettledIdle(true);
      return;
    }
    setIsSettledIdle(false);
    idleSettleTimerRef.current = window.setTimeout(() => {
      idleSettleTimerRef.current = null;
      setIsSettledIdle(true);
    }, 2500);
    return () => {
      if (idleSettleTimerRef.current !== null) {
        window.clearTimeout(idleSettleTimerRef.current);
        idleSettleTimerRef.current = null;
      }
    };
  }, [activeKey, effectiveQuality]);

  useEffect(() => {
    const measure = () => {
      const container = containerRef.current;
      if (!container || !activeKey) {
        setRect((prev) => (prev === null ? prev : null));
        targetRectRef.current = null;
        return;
      }
      const el = getElementByKey(activeKey);
      if (!el) {
        setRect((prev) => (prev === null ? prev : null));
        targetRectRef.current = null;
        return;
      }

      const cBox = container.getBoundingClientRect();
      const eBox = el.getBoundingClientRect();
      if (eBox.width <= 0 || eBox.height <= 0) return;

      const rawRadius = Number.parseFloat(
        window.getComputedStyle(el).borderTopLeftRadius || '0'
      );
      const nextRadius =
        Number.isFinite(rawRadius) && rawRadius > 0 ? rawRadius : null;
      setMeasuredRadius((prev) =>
        prev === nextRadius ||
        (prev !== null && nextRadius !== null && Math.abs(prev - nextRadius) < 0.25)
          ? prev
          : nextRadius
      );

      const next: MeasuredRect = {
        key: activeKey,
        x: Math.round((eBox.left - cBox.left + container.scrollLeft) * 2) / 2,
        y: Math.round((eBox.top - cBox.top + container.scrollTop) * 2) / 2,
        width: Math.round(eBox.width * 2) / 2,
        height: Math.round(eBox.height * 2) / 2,
      };

      targetRectRef.current = next;

      setRect((current) =>
        current &&
        current.key === activeKey &&
        Math.abs(current.x - next.x) < 1 &&
        Math.abs(current.y - next.y) < 1 &&
        Math.abs(current.width - next.width) < 1 &&
        Math.abs(current.height - next.height) < 1
          ? current
          : next
      );
    };

    measure();
    const measureRaf = requestAnimationFrame(measure);
    const container = containerRef.current;

    const ro = new ResizeObserver(() => measure());
    if (container) {
      ro.observe(container);
      container.addEventListener('scroll', measure, { passive: true });
    }
    window.addEventListener('resize', measure);

    return () => {
      cancelAnimationFrame(measureRaf);
      ro.disconnect();
      if (container) {
        container.removeEventListener('scroll', measure);
      }
      window.removeEventListener('resize', measure);
    };
  }, [activeKey, containerRef, getElementByKey]);

  // Interruptible 230ms Gooey Metaball Dual-Rect Transfer engine
  useEffect(() => {
    const cleanupFluidLayer = () => {
      if (fluidRafRef.current) {
        cancelAnimationFrame(fluidRafRef.current);
        fluidRafRef.current = 0;
      }
      fluidAnimRef.current = null;
      if (svgLayerRef.current) {
        svgLayerRef.current.style.display = 'none';
      }
      if (ringBoxRef.current) {
        ringBoxRef.current.style.opacity = '1';
      }
    };

    if (!isFluid || !activeKey) {
      prevAnimatedKeyRef.current = activeKey;
      if (rect && activeKey && rect.key === activeKey) {
        lastSettledRectRef.current = rect;
      } else {
        lastSettledRectRef.current = null;
      }
      cleanupFluidLayer();
      return;
    }

    // Wait until measure() has committed the bounding rect for the new activeKey
    if (!rect || rect.key !== activeKey) {
      return;
    }

    const prevKey = prevAnimatedKeyRef.current;
    prevAnimatedKeyRef.current = activeKey;

    if (!prevKey || prevKey === activeKey || !lastSettledRectRef.current) {
      lastSettledRectRef.current = rect;
      return;
    }

    const { pad: curPad, innerRadius: curRad } = visualStyleRef.current;
    const fromRect = lastSettledRectRef.current;
    const toBox = toPaddedBox(rect, curPad, curRad);
    const now = performance.now();

    const running = fluidAnimRef.current;
    const edgeFrac =
      EDGE_FRACTIONS[Math.floor(Math.random() * EDGE_FRACTIONS.length)];

    let anim: FluidAnimState;

    if (running && running.active) {
      // Interruptible mid-flight redirect toward newest target without queuing
      const useBAsOrigin = running.bCoverage >= 0.34;
      const originBox = useBAsOrigin ? running.bBox : running.aBox;
      const initialCovA = useBAsOrigin
        ? clamp(running.bCoverage, 0.34, 1)
        : clamp(running.aCoverage, 0.34, 1);

      const { srcEdge, destEdge } = chooseTransferEdges(originBox, toBox);
      const aExit = computeRectEdgeAnchor(originBox, srcEdge, edgeFrac);
      const bEntry = computeRectEdgeAnchor(toBox, destEdge, edgeFrac);

      anim = {
        active: true,
        startTime: now,
        duration: FLUID_INTERRUPT_DURATION_MS,
        initialCovA,
        aBox: originBox,
        bBox: toBox,
        aPerimeter: computeRoundedRectPerimeter(originBox),
        bPerimeter: computeRoundedRectPerimeter(toBox),
        srcEdge,
        destEdge,
        edgeFrac,
        aExit,
        bEntry,
        bridgeStart: { ...running.liveDrop },
        liveDrop: { ...running.liveDrop },
        aCoverage: initialCovA,
        bCoverage: 0,
      };
    } else {
      const aBox = toPaddedBox(fromRect, curPad, curRad);
      const { srcEdge, destEdge } = chooseTransferEdges(aBox, toBox);
      const aExit = computeRectEdgeAnchor(aBox, srcEdge, edgeFrac);
      const bEntry = computeRectEdgeAnchor(toBox, destEdge, edgeFrac);

      const aCenter = getBoxCenter(aBox);
      const bridgeAnchor: Point2D = {
        x: lerp(aCenter.x, aExit.pt.x, 0.65),
        y: lerp(aCenter.y, aExit.pt.y, 0.65),
      };

      anim = {
        active: true,
        startTime: now,
        duration: FLUID_DURATION_MS,
        initialCovA: 1,
        aBox,
        bBox: toBox,
        aPerimeter: computeRoundedRectPerimeter(aBox),
        bPerimeter: computeRoundedRectPerimeter(toBox),
        srcEdge,
        destEdge,
        edgeFrac,
        aExit,
        bEntry,
        bridgeStart: bridgeAnchor,
        liveDrop: { ...bridgeAnchor },
        aCoverage: 1,
        bCoverage: 0,
      };
    }

    lastSettledRectRef.current = rect;
    fluidAnimRef.current = anim;

    const configureRectEl = (
      el: SVGRectElement | null,
      box: PaddedBox,
      strokeColor: string,
      fallbackPerimeter: number
    ): number => {
      if (!el) return fallbackPerimeter;
      el.setAttribute('x', `${box.x.toFixed(2)}`);
      el.setAttribute('y', `${box.y.toFixed(2)}`);
      el.setAttribute('width', `${box.w.toFixed(2)}`);
      el.setAttribute('height', `${box.h.toFixed(2)}`);
      el.setAttribute('rx', `${box.r.toFixed(2)}`);
      el.setAttribute('ry', `${box.r.toFixed(2)}`);
      el.setAttribute('stroke', strokeColor);
      try {
        const total = el.getTotalLength();
        if (Number.isFinite(total) && total > 1) return total;
      } catch {
        // Fallback to analytical rounded-rect perimeter if not measurable yet
      }
      return fallbackPerimeter;
    };

    const syncStaticGeometry = (st: FluidAnimState) => {
      const color = visualStyleRef.current.crispColor;
      st.aPerimeter = configureRectEl(
        rectAGooRef.current,
        st.aBox,
        color,
        st.aPerimeter
      );
      configureRectEl(rectACrispRef.current, st.aBox, color, st.aPerimeter);

      st.bPerimeter = configureRectEl(
        rectBGooRef.current,
        st.bBox,
        color,
        st.bPerimeter
      );
      configureRectEl(rectBCrispRef.current, st.bBox, color, st.bPerimeter);

      if (bridgeGooRef.current) {
        bridgeGooRef.current.setAttribute('stroke', color);
      }
      if (bridgeCrispRef.current) {
        bridgeCrispRef.current.setAttribute('stroke', color);
      }
      if (dropletGooRef.current) {
        dropletGooRef.current.setAttribute('fill', color);
      }
      if (dropletCrispRef.current) {
        dropletCrispRef.current.setAttribute('fill', color);
      }
    };

    syncStaticGeometry(anim);

    if (fluidRafRef.current) {
      cancelAnimationFrame(fluidRafRef.current);
      fluidRafRef.current = 0;
    }

    const renderFrame = (frameNow: number): boolean => {
      const st = fluidAnimRef.current;
      if (!st || !st.active) return false;

      // Track live target rect if ResizeObserver / layout shifts B mid-flight
      const latestRect = targetRectRef.current;
      if (latestRect && latestRect.key === activeKey) {
        const latestB = toPaddedBox(
          latestRect,
          visualStyleRef.current.pad,
          visualStyleRef.current.innerRadius
        );
        if (
          Math.abs(latestB.x - st.bBox.x) > 0.5 ||
          Math.abs(latestB.y - st.bBox.y) > 0.5 ||
          Math.abs(latestB.w - st.bBox.w) > 0.5 ||
          Math.abs(latestB.h - st.bBox.h) > 0.5
        ) {
          st.bBox = latestB;
          st.bEntry = computeRectEdgeAnchor(latestB, st.destEdge, st.edgeFrac);
          lastSettledRectRef.current = latestRect;
          syncStaticGeometry(st);
        }
      }

      const elapsed = Math.max(0, frameNow - st.startTime);
      const u = clamp(elapsed / st.duration, 0, 1);
      // Slow gentle start & soft organic end with rapid mid-flight bridge transfer
      const master = cubicBezier8218(u);

      const strokeW = visualStyleRef.current.ringStrokeWidth;
      const gooBaseW = 8.4 + strokeW * 0.9;

      // 1. Outgoing Ring (Icon A): farthest 4th edge opens first so fluid drains from the 3 closest sides into B
      const drainNorm = clamp(master / 0.68, 0, 1);
      const covA = st.initialCovA * (1 - smoothstep(0, 1, drainNorm));
      st.aCoverage = covA;

      // 2. Incoming Ring (Icon B): wraps outward from contact edge and seals smoothly during the slow tail
      const wrapNorm = clamp((master - 0.14) / 0.86, 0, 1);
      const covB = Math.pow(wrapNorm, 0.86);
      st.bCoverage = covB;

      // Subtle inward pull on Icon A & elastic bulge/settle on Icon B
      const ac = getBoxCenter(st.aBox);
      const bc = getBoxCenter(st.bBox);
      const travelDx = bc.x - ac.x;
      const travelDy = bc.y - ac.y;
      const travelDist = Math.hypot(travelDx, travelDy) || 1;
      const dirX = travelDx / travelDist;
      const dirY = travelDy / travelDist;

      const pullShift = 4.5 * drainNorm;
      const scaleA = 1 - 0.09 * drainNorm;
      const aTransform = `translate(${(st.aExit.pt.x + dirX * pullShift).toFixed(2)} ${(st.aExit.pt.y + dirY * pullShift).toFixed(2)}) scale(${scaleA.toFixed(4)}) translate(${(-st.aExit.pt.x).toFixed(2)} ${(-st.aExit.pt.y).toFixed(2)})`;

      // Organic bulge during fusion + subtle elastic settle at seal
      const midBulge = Math.sin(Math.PI * smoothstep(0.28, 0.96, wrapNorm));
      const scaleB = 0.96 + 0.04 * smoothstep(0, 0.65, wrapNorm) + 0.024 * midBulge;
      const bTransform = `translate(${bc.x.toFixed(2)} ${bc.y.toFixed(2)}) scale(${scaleB.toFixed(4)}) translate(${(-bc.x).toFixed(2)} ${(-bc.y).toFixed(2)})`;

      if (aGroupGooRef.current) aGroupGooRef.current.setAttribute('transform', aTransform);
      if (aGroupCrispRef.current) aGroupCrispRef.current.setAttribute('transform', aTransform);
      if (bGroupGooRef.current) bGroupGooRef.current.setAttribute('transform', bTransform);
      if (bGroupCrispRef.current) bGroupCrispRef.current.setAttribute('transform', bTransform);

      // Apply dual-rect stroke-dasharray & stroke-dashoffset (3 closest sides on A -> exit anchor, contact-outward wrap on B)
      const aGooW = gooBaseW * (1 + 0.28 * Math.sin(Math.PI * drainNorm));
      const aCrispW = strokeW * (1 + 0.28 * (1 - covA));
      applyCenteredRectDash(rectAGooRef.current, st.aPerimeter, covA, st.aExit.s, aGooW);
      applyCenteredRectDash(rectACrispRef.current, st.aPerimeter, covA, st.aExit.s, aCrispW);

      const bGooW = gooBaseW * (1.16 - 0.22 * wrapNorm);
      const bCrispW = strokeW * (1 + 0.20 * (1 - wrapNorm));
      applyCenteredRectDash(rectBGooRef.current, st.bPerimeter, covB, st.bEntry.s, bGooW);
      applyCenteredRectDash(rectBCrispRef.current, st.bPerimeter, covB, st.bEntry.s, bCrispW);

      // 3. Liquid Bridge (Mid-flight): stretched connecting taffy droplet & bridge fusing A & B at ~100ms
      const pStart = st.bridgeStart;
      const pEnd: Point2D = {
        x: lerp(st.bEntry.pt.x, bc.x, 0.35),
        y: lerp(st.bEntry.pt.y, bc.y, 0.35),
      };
      const bridgeTravel = smoothstep(0.06, 0.72, master);
      const dropX = lerp(pStart.x, pEnd.x, bridgeTravel);
      const dropY = lerp(pStart.y, pEnd.y, bridgeTravel);
      st.liveDrop.x = dropX;
      st.liveDrop.y = dropY;

      // Span pulls cleanly from A's exit anchor into B's entry anchor, snapping off smoothly after midpoint
      const tailProgress = smoothstep(0.32, 0.76, master);
      const headProgress = smoothstep(0.03, 0.56, master);
      const x1 = lerp(pStart.x, pEnd.x, tailProgress);
      const y1 = lerp(pStart.y, pEnd.y, tailProgress);
      const x2 = lerp(pStart.x, pEnd.x, headProgress);
      const y2 = lerp(pStart.y, pEnd.y, headProgress);
      const spanDist = Math.hypot(x2 - x1, y2 - y1);

      const bridgeLife =
        smoothstep(0.02, 0.22, master) * (1 - smoothstep(0.56, 0.80, master));

      if (bridgeLife > 0.02 && spanDist > 1.5) {
        const mx = (x1 + x2) / 2;
        const my = (y1 + y2) / 2;
        // Slight organic waist sag/arc perpendicular to travel direction
        const sag = Math.sin(Math.PI * bridgeLife) * Math.min(8, spanDist * 0.08);
        const cx = mx - dirY * sag;
        const cy = my + dirX * sag;
        const bridgeD = `M ${x1.toFixed(2)} ${y1.toFixed(2)} Q ${cx.toFixed(2)} ${cy.toFixed(2)} ${x2.toFixed(2)} ${y2.toFixed(2)}`;

        // Neck pinches narrower right before snapping cleanly apart
        const pinch = 1 - smoothstep(0.52, 0.78, master) * 0.75;
        const gooBridgeW = Math.max(5.5, (gooBaseW + 3.2) * pinch);
        const crispBridgeW = Math.max(0.9, strokeW * (1.15 - 0.55 * tailProgress));

        if (bridgeGooRef.current) {
          bridgeGooRef.current.setAttribute('d', bridgeD);
          bridgeGooRef.current.setAttribute('stroke-width', `${gooBridgeW.toFixed(2)}`);
          bridgeGooRef.current.style.opacity = '1';
        }
        if (bridgeCrispRef.current) {
          bridgeCrispRef.current.setAttribute('d', bridgeD);
          bridgeCrispRef.current.setAttribute('stroke-width', `${crispBridgeW.toFixed(2)}`);
          bridgeCrispRef.current.style.opacity = `${(bridgeLife * 0.92).toFixed(3)}`;
        }
      } else {
        if (bridgeGooRef.current) bridgeGooRef.current.style.opacity = '0';
        if (bridgeCrispRef.current) bridgeCrispRef.current.style.opacity = '0';
      }

      // Stretched metaball droplet along the center-to-center / edge bridge axis
      const angleDeg =
        Math.atan2(pEnd.y - pStart.y, pEnd.x - pStart.x) * (180 / Math.PI);
      const velPulse = Math.sin(Math.PI * smoothstep(0.02, 0.76, master));
      const dropAlpha =
        smoothstep(0.0, 0.14, master) * (1 - smoothstep(0.62, 0.84, master));

      if (dropAlpha > 0.02) {
        const rx = 5.4 + 8.6 * velPulse;
        const ry = Math.max(3.4, 6.2 - 1.6 * velPulse);
        const dropTransform = `translate(${dropX.toFixed(2)} ${dropY.toFixed(2)}) rotate(${angleDeg.toFixed(2)})`;

        if (dropletGooRef.current) {
          dropletGooRef.current.setAttribute('transform', dropTransform);
          dropletGooRef.current.setAttribute('rx', `${rx.toFixed(2)}`);
          dropletGooRef.current.setAttribute('ry', `${ry.toFixed(2)}`);
          dropletGooRef.current.style.opacity = '1';
        }
        if (dropletCrispRef.current) {
          dropletCrispRef.current.setAttribute('transform', dropTransform);
          dropletCrispRef.current.setAttribute('rx', `${(rx * 0.48).toFixed(2)}`);
          dropletCrispRef.current.setAttribute('ry', `${(ry * 0.42).toFixed(2)}`);
          dropletCrispRef.current.style.opacity = `${(dropAlpha * 0.95).toFixed(3)}`;
        }
      } else {
        if (dropletGooRef.current) dropletGooRef.current.style.opacity = '0';
        if (dropletCrispRef.current) dropletCrispRef.current.style.opacity = '0';
      }

      // Fade filtered gooey mass smoothly from glowing blob into crisp settled ring at t -> 230ms
      if (gooLayerRef.current) {
        const gooAlpha =
          (0.68 + 0.28 * Math.sin(Math.PI * smoothstep(0.05, 0.75, u))) *
          (1 - smoothstep(0.76, 1.0, u));
        gooLayerRef.current.style.opacity = `${clamp(gooAlpha, 0, 1).toFixed(3)}`;
      }

      if (elapsed >= st.duration) {
        st.active = false;
        fluidAnimRef.current = null;
        fluidRafRef.current = 0;
        if (svgLayerRef.current) {
          svgLayerRef.current.style.display = 'none';
        }
        if (ringBoxRef.current) {
          ringBoxRef.current.style.opacity = '1';
        }
        return false;
      }

      return true;
    };

    const tick = (frameNow: number) => {
      if (renderFrame(frameNow)) {
        fluidRafRef.current = requestAnimationFrame(tick);
      }
    };

    // Paint initial t=0 frame synchronously before revealing SVG layer to prevent any 1-frame flash
    renderFrame(now);
    if (svgLayerRef.current) {
      svgLayerRef.current.style.display = 'block';
    }
    if (ringBoxRef.current) {
      ringBoxRef.current.style.opacity = '0';
    }

    fluidRafRef.current = requestAnimationFrame(tick);
  }, [activeKey, rect, isFluid]);

  useEffect(() => {
    const cancelForBackground = () => {
      if (fluidRafRef.current) {
        cancelAnimationFrame(fluidRafRef.current);
        fluidRafRef.current = 0;
      }
      fluidAnimRef.current = null;
      if (svgLayerRef.current) {
        svgLayerRef.current.style.display = 'none';
      }
      if (ringBoxRef.current) {
        ringBoxRef.current.style.opacity = '1';
      }
      if (idleSettleTimerRef.current !== null) {
        window.clearTimeout(idleSettleTimerRef.current);
        idleSettleTimerRef.current = null;
      }
      setIsSettledIdle(true);
    };
    const onVisibility = () => {
      if (document.visibilityState !== 'visible') {
        cancelForBackground();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', cancelForBackground);
    window.addEventListener('tv-app-background', cancelForBackground);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', cancelForBackground);
      window.removeEventListener('tv-app-background', cancelForBackground);
      if (fluidRafRef.current) {
        cancelAnimationFrame(fluidRafRef.current);
        fluidRafRef.current = 0;
      }
      if (idleSettleTimerRef.current !== null) {
        window.clearTimeout(idleSettleTimerRef.current);
        idleSettleTimerRef.current = null;
      }
    };
  }, []);

  if (!rect) {
    return null;
  }

  const targetX = rect.x - pad;
  const targetY = rect.y - pad;
  const targetW = rect.width + pad * 2;
  const targetH = rect.height + pad * 2;
  const targetR = Math.max(0, innerRadius + pad);

  const boxShadow =
    effectiveQuality === 'basic'
      ? 'none'
      : effectiveQuality === 'smooth'
      ? `0 0 ${intensity === 'vivid' ? 10 : 6}px ${glowRgba}`
      : `0 0 ${intensity === 'subtle' ? 10 : intensity === 'vivid' ? 20 : 14}px ${glowRgba}`;

  const moveTransition =
    isBasic || isFluid
      ? 'none'
      : isPolished || isSpotlight
      ? 'transform 360ms cubic-bezier(0.22, 1, 0.36, 1), width 360ms cubic-bezier(0.22, 1, 0.36, 1), height 360ms cubic-bezier(0.22, 1, 0.36, 1), opacity 160ms ease-out'
      : 'transform 140ms cubic-bezier(0.22, 1, 0.36, 1), width 140ms cubic-bezier(0.22, 1, 0.36, 1), height 140ms cubic-bezier(0.22, 1, 0.36, 1), opacity 120ms ease-out';

  const isRow = variant === 'row';
  const spotW = isRow ? Math.round(targetW + 28) : Math.max(220, Math.round(targetW * 1.45));
  const spotH = isRow ? Math.round(targetH + 18) : Math.max(150, Math.round(targetH * 1.45));
  const spotRadius = isRow ? `${Math.max(10, targetR + 6)}px` : '50%';
  const spotBlur = isRow ? '10px' : '16px';
  const spotlightBg = isRow
    ? pulseActive
      ? 'radial-gradient(ellipse at center, rgba(252, 211, 77, 0.11) 0%, rgba(252, 211, 77, 0.06) 45%, rgba(252, 211, 77, 0) 75%)'
      : 'radial-gradient(ellipse at center, rgba(255, 255, 255, 0.10) 0%, rgba(255, 255, 255, 0.05) 45%, rgba(255, 255, 255, 0) 75%)'
    : pulseActive
    ? 'radial-gradient(ellipse at center, rgba(252, 211, 77, 0.20) 0%, rgba(252, 211, 77, 0.14) 40%, rgba(252, 211, 77, 0) 72%)'
    : 'radial-gradient(ellipse at center, rgba(255, 255, 255, 0.18) 0%, rgba(255, 255, 255, 0.12) 40%, rgba(255, 255, 255, 0) 72%)';

  return (
    <>
      {isSpotlight && (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute top-0 left-0 z-0 ${
            isSettledIdle ? '' : 'will-change-[transform,opacity]'
          }`}
          style={{
            width: `${targetW}px`,
            height: `${targetH}px`,
            transform: `translate3d(${targetX}px, ${targetY}px, 0)`,
            transition: moveTransition,
          }}
        >
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 ${
              isSettledIdle ? '' : 'will-change-transform'
            }`}
            style={{
              width: `${spotW}px`,
              height: `${spotH}px`,
              borderRadius: spotRadius,
              background: spotlightBg,
              ...(isSettledIdle ? {} : { filter: `blur(${spotBlur})` }),
              transition:
                'width 360ms cubic-bezier(0.22, 1, 0.36, 1), height 360ms cubic-bezier(0.22, 1, 0.36, 1), border-radius 360ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
          />
        </div>
      )}

      <div
        ref={ringBoxRef}
        aria-hidden="true"
        className={`pointer-events-none absolute top-0 left-0 z-20 ${
          isSettledIdle ? '' : 'will-change-[transform,opacity]'
        }`}
        style={{
          width: `${targetW}px`,
          height: `${targetH}px`,
          transform: `translate3d(${targetX}px, ${targetY}px, 0)`,
          transition: moveTransition,
        }}
      >
        <div
          key={isPolished && !isRow ? `wrap-${wrapCycle}` : 'steady'}
          className={`relative h-full w-full overflow-hidden box-border ${
            isPolished && !isRow && wrapCycle > 0 && !isSettledIdle
              ? 'animate-ferro-wrap'
              : ''
          }`}
          style={{
            borderRadius: `${targetR}px`,
            border: `${ringStrokeWidth}px solid ${crispColor}`,
            boxShadow,
            transition: 'border-radius 360ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        >
          {isPolished && !isRow && wrapCycle > 0 && !isSettledIdle && (
            <div
              aria-hidden="true"
              className="animate-ferro-sheen pointer-events-none absolute inset-y-0 left-0 w-1/2"
              style={{
                background: pulseActive
                  ? 'linear-gradient(90deg, transparent, rgba(252, 211, 77, 0.28), transparent)'
                  : 'linear-gradient(90deg, transparent, rgba(244, 248, 255, 0.26), transparent)',
              }}
            />
          )}
        </div>
      </div>

      {isFluid && (
        <svg
          ref={svgLayerRef}
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-0 z-20 overflow-visible"
          style={{
            width: '100%',
            height: '100%',
            display: 'none',
          }}
        >
          <defs>
            <filter
              id={gooFilterId}
              x="-35%"
              y="-35%"
              width="170%"
              height="170%"
              colorInterpolationFilters="sRGB"
            >
              <feGaussianBlur
                in="SourceGraphic"
                stdDeviation="5"
                result="blur"
              />
              <feColorMatrix
                in="blur"
                mode="matrix"
                values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -9"
                result="goo"
              />
            </filter>
          </defs>

          {/* Gooey Metaball layer: dual rects + liquid bridge fuse like mercury & snap apart */}
          <g
            ref={gooLayerRef}
            filter={`url(#${gooFilterId})`}
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <g ref={aGroupGooRef}>
              <rect ref={rectAGooRef} fill="none" />
            </g>
            <g ref={bGroupGooRef}>
              <rect ref={rectBGooRef} fill="none" />
            </g>
            <path ref={bridgeGooRef} fill="none" style={{ opacity: 0 }} />
            <ellipse
              ref={dropletGooRef}
              stroke="none"
              cx="0"
              cy="0"
              rx="6"
              ry="6"
              style={{ opacity: 0 }}
            />
          </g>

          {/* Crisp dual-rect core composited on top so borders stay razor-sharp */}
          <g fill="none" strokeLinecap="round" strokeLinejoin="round">
            <g ref={aGroupCrispRef}>
              <rect ref={rectACrispRef} fill="none" />
            </g>
            <g ref={bGroupCrispRef}>
              <rect ref={rectBCrispRef} fill="none" />
            </g>
            <path ref={bridgeCrispRef} fill="none" style={{ opacity: 0 }} />
            <ellipse
              ref={dropletCrispRef}
              stroke="none"
              cx="0"
              cy="0"
              rx="3"
              ry="3"
              style={{ opacity: 0 }}
            />
          </g>
        </svg>
      )}
    </>
  );
};

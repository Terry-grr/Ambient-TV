export type DotsPlayerId = 0 | 1;
export type EdgeOrientation = 'h' | 'v';
export type DotsDirection = 'up' | 'down' | 'left' | 'right';

export interface EdgeRef {
  orientation: EdgeOrientation;
  row: number;
  col: number;
}

export interface BoxRef {
  row: number;
  col: number;
}

export interface DotsAndBoxesState {
  size: number; // Number of boxes per side (dot count = size + 1)
  horizontalEdges: (DotsPlayerId | null)[][]; // (size + 1) x size
  verticalEdges: (DotsPlayerId | null)[][]; // size x (size + 1)
  boxes: (DotsPlayerId | null)[][]; // size x size
  scores: [number, number];
  currentPlayer: DotsPlayerId;
  lastEdge: EdgeRef | null;
  totalEdges: number;
  claimedEdgesCount: number;
  isFinished: boolean;
}

export interface ClaimEdgeResult {
  state: DotsAndBoxesState;
  claimed: boolean;
  completedBoxes: BoxRef[];
  scored: number;
  switchedTurn: boolean;
}

export const MIN_GRID_SIZE = 3;
export const MAX_GRID_SIZE = 10;
export const DEFAULT_GRID_SIZE = 5;

// Keep every 1x1 box comfortably readable & tappable across TVs, tablets, and phones
const MIN_BOX_PX = 46;
const BOARD_PADDING_PX = 28;

export function clampGridSize(size: number, maxSize: number = MAX_GRID_SIZE): number {
  const safeMax = Math.max(MIN_GRID_SIZE, Math.min(MAX_GRID_SIZE, Math.floor(maxSize)));
  if (!Number.isFinite(size)) return Math.min(DEFAULT_GRID_SIZE, safeMax);
  return Math.max(MIN_GRID_SIZE, Math.min(safeMax, Math.floor(size)));
}

/**
 * Computes the largest square box count that fits comfortably inside the available
 * board viewport while keeping each box at least ~46px square (capped at 10x10).
 */
export function computeMaxGridSize(
  availableWidth: number,
  availableHeight: number
): number {
  const span = Math.min(availableWidth, availableHeight) - BOARD_PADDING_PX * 2;
  if (!Number.isFinite(span) || span <= 0) return DEFAULT_GRID_SIZE;
  const rawMax = Math.floor(span / MIN_BOX_PX);
  return Math.max(MIN_GRID_SIZE, Math.min(MAX_GRID_SIZE, rawMax));
}

export function createDotsBoard(size: number): DotsAndBoxesState {
  const n = clampGridSize(size, MAX_GRID_SIZE);
  const horizontalEdges: (DotsPlayerId | null)[][] = Array.from(
    { length: n + 1 },
    () => Array<DotsPlayerId | null>(n).fill(null)
  );
  const verticalEdges: (DotsPlayerId | null)[][] = Array.from(
    { length: n },
    () => Array<DotsPlayerId | null>(n + 1).fill(null)
  );
  const boxes: (DotsPlayerId | null)[][] = Array.from(
    { length: n },
    () => Array<DotsPlayerId | null>(n).fill(null)
  );

  return {
    size: n,
    horizontalEdges,
    verticalEdges,
    boxes,
    scores: [0, 0],
    currentPlayer: 0,
    lastEdge: null,
    totalEdges: 2 * n * (n + 1),
    claimedEdgesCount: 0,
    isFinished: false,
  };
}

export function isSameEdge(a: EdgeRef | null, b: EdgeRef | null): boolean {
  if (!a || !b) return false;
  return a.orientation === b.orientation && a.row === b.row && a.col === b.col;
}

export function isEdgeInBounds(edge: EdgeRef, size: number): boolean {
  if (edge.orientation === 'h') {
    return (
      edge.row >= 0 &&
      edge.row <= size &&
      edge.col >= 0 &&
      edge.col < size
    );
  }
  return (
    edge.row >= 0 &&
    edge.row < size &&
    edge.col >= 0 &&
    edge.col <= size
  );
}

export function getEdgeOwner(
  state: DotsAndBoxesState,
  edge: EdgeRef
): DotsPlayerId | null {
  if (!isEdgeInBounds(edge, state.size)) return null;
  return edge.orientation === 'h'
    ? state.horizontalEdges[edge.row][edge.col]
    : state.verticalEdges[edge.row][edge.col];
}

export function isEdgeClaimed(state: DotsAndBoxesState, edge: EdgeRef): boolean {
  return getEdgeOwner(state, edge) !== null;
}

function isBoxClosed(
  horizontalEdges: (DotsPlayerId | null)[][],
  verticalEdges: (DotsPlayerId | null)[][],
  row: number,
  col: number
): boolean {
  return (
    horizontalEdges[row][col] !== null &&
    horizontalEdges[row + 1][col] !== null &&
    verticalEdges[row][col] !== null &&
    verticalEdges[row][col + 1] !== null
  );
}

export function claimEdge(
  state: DotsAndBoxesState,
  edge: EdgeRef
): ClaimEdgeResult {
  if (
    state.isFinished ||
    !isEdgeInBounds(edge, state.size) ||
    isEdgeClaimed(state, edge)
  ) {
    return {
      state,
      claimed: false,
      completedBoxes: [],
      scored: 0,
      switchedTurn: false,
    };
  }

  const owner = state.currentPlayer;
  const nextH =
    edge.orientation === 'h'
      ? state.horizontalEdges.map((rowArr, r) =>
          r === edge.row
            ? rowArr.map((val, c) => (c === edge.col ? owner : val))
            : rowArr
        )
      : state.horizontalEdges;

  const nextV =
    edge.orientation === 'v'
      ? state.verticalEdges.map((rowArr, r) =>
          r === edge.row
            ? rowArr.map((val, c) => (c === edge.col ? owner : val))
            : rowArr
        )
      : state.verticalEdges;

  const candidateBoxes: BoxRef[] = [];
  if (edge.orientation === 'h') {
    if (edge.row > 0) candidateBoxes.push({ row: edge.row - 1, col: edge.col });
    if (edge.row < state.size) candidateBoxes.push({ row: edge.row, col: edge.col });
  } else {
    if (edge.col > 0) candidateBoxes.push({ row: edge.row, col: edge.col - 1 });
    if (edge.col < state.size) candidateBoxes.push({ row: edge.row, col: edge.col });
  }

  const completedBoxes: BoxRef[] = [];
  for (const box of candidateBoxes) {
    if (
      state.boxes[box.row][box.col] === null &&
      isBoxClosed(nextH, nextV, box.row, box.col)
    ) {
      completedBoxes.push(box);
    }
  }

  const nextBoxes =
    completedBoxes.length > 0
      ? state.boxes.map((rowArr, r) =>
          rowArr.map((val, c) =>
            completedBoxes.some((b) => b.row === r && b.col === c) ? owner : val
          )
        )
      : state.boxes;

  const nextScores: [number, number] = [state.scores[0], state.scores[1]];
  if (completedBoxes.length > 0) {
    nextScores[owner] += completedBoxes.length;
  }

  const nextClaimedCount = state.claimedEdgesCount + 1;
  const totalBoxes = state.size * state.size;
  const isFinished =
    nextScores[0] + nextScores[1] >= totalBoxes ||
    nextClaimedCount >= state.totalEdges;

  const switchedTurn = !isFinished && completedBoxes.length === 0;
  const nextPlayer: DotsPlayerId = switchedTurn
    ? owner === 0
      ? 1
      : 0
    : owner;

  return {
    state: {
      ...state,
      horizontalEdges: nextH,
      verticalEdges: nextV,
      boxes: nextBoxes,
      scores: nextScores,
      currentPlayer: nextPlayer,
      lastEdge: { ...edge },
      claimedEdgesCount: nextClaimedCount,
      isFinished,
    },
    claimed: true,
    completedBoxes,
    scored: completedBoxes.length,
    switchedTurn,
  };
}

/**
 * Deterministic, drift-free TV D-pad navigation across the staggered edge lattice.
 * Sliding along an edge's own axis keeps moving cleanly along that axis; pressing
 * perpendicular switches between horizontal and vertical segments around the same box.
 * Returns null when pressing 'down' off the bottom border so the UI can jump to footer controls.
 */
export function moveEdgeFocus(
  current: EdgeRef,
  dir: DotsDirection,
  size: number
): EdgeRef | null {
  const n = size;
  if (current.orientation === 'h') {
    const { row: r, col: c } = current;
    if (dir === 'left') {
      if (c > 0) return { orientation: 'h', row: r, col: c - 1 };
      return { orientation: 'v', row: Math.min(r, n - 1), col: 0 };
    }
    if (dir === 'right') {
      if (c < n - 1) return { orientation: 'h', row: r, col: c + 1 };
      return { orientation: 'v', row: Math.min(r, n - 1), col: n };
    }
    if (dir === 'up') {
      if (r > 0) return { orientation: 'v', row: r - 1, col: c };
      return current;
    }
    // down
    if (r < n) return { orientation: 'v', row: r, col: c };
    return null;
  }

  // vertical edge
  const { row: r, col: c } = current;
  if (dir === 'up') {
    if (r > 0) return { orientation: 'v', row: r - 1, col: c };
    return { orientation: 'h', row: 0, col: Math.min(c, n - 1) };
  }
  if (dir === 'down') {
    if (r < n - 1) return { orientation: 'v', row: r + 1, col: c };
    return { orientation: 'h', row: n, col: Math.min(c, n - 1) };
  }
  if (dir === 'left') {
    if (c > 0) return { orientation: 'h', row: r, col: c - 1 };
    return current;
  }
  // right
  if (c < n) return { orientation: 'h', row: r, col: c };
  return current;
}

export function edgeMidpoint(edge: EdgeRef): { x: number; y: number } {
  if (edge.orientation === 'h') {
    return { x: edge.col + 0.5, y: edge.row };
  }
  return { x: edge.col, y: edge.row + 0.5 };
}

/**
 * Finds the nearest unclaimed edge to `from` using Euclidean distance between midpoints.
 * Used after placing a line so TV remote players smoothly land on an open edge.
 */
export function findNearestOpenEdge(
  state: DotsAndBoxesState,
  from: EdgeRef
): EdgeRef | null {
  if (state.isFinished) return null;
  const origin = edgeMidpoint(from);
  let best: EdgeRef | null = null;
  let bestDist = Infinity;

  const check = (edge: EdgeRef) => {
    if (isEdgeClaimed(state, edge)) return;
    const mid = edgeMidpoint(edge);
    const dx = mid.x - origin.x;
    const dy = mid.y - origin.y;
    const dist = dx * dx + dy * dy;
    if (dist < bestDist) {
      bestDist = dist;
      best = edge;
    }
  };

  for (let r = 0; r <= state.size; r++) {
    for (let c = 0; c < state.size; c++) {
      check({ orientation: 'h', row: r, col: c });
    }
  }
  for (let r = 0; r < state.size; r++) {
    for (let c = 0; c <= state.size; c++) {
      check({ orientation: 'v', row: r, col: c });
    }
  }

  return best;
}

export type MazeSide = 'top' | 'right' | 'bottom' | 'left';
export type MazeDirection = 'up' | 'down' | 'left' | 'right';
export type TreasureKind = 'gem' | 'key' | 'crown' | 'star' | 'coin' | 'chest';

export interface GridPoint {
  x: number;
  y: number;
}

export interface TreasureHuntSaveState {
  level: number;
  size: number;
  grid: number[][]; // 0 = wall, 1 = corridor
  entranceSide: MazeSide;
  exitSide: MazeSide;
  entrancePos: GridPoint;
  exitPos: GridPoint;
  playerPos: GridPoint;
  treasurePos: GridPoint;
  treasureKind: TreasureKind;
  treasureCollected: boolean;
  inventory: Partial<Record<TreasureKind, number>>;
  camera: GridPoint;
  playerName?: string;
  updatedAt: number;
}

export const TREASURE_SAVE_STORAGE_KEY = 'ambient_tv_treasure_save';
export const TREASURE_VIEW_COLS = 12;
export const TREASURE_VIEW_ROWS = 10;
export const TREASURE_LOOK_AHEAD = 3;
export const MIN_MAZE_SIZE = 10;
export const MAX_MAZE_SIZE = 24;

export const TREASURE_CATALOG: { kind: TreasureKind; label: string }[] = [
  { kind: 'gem', label: 'Gem' },
  { kind: 'key', label: 'Key' },
  { kind: 'crown', label: 'Crown' },
  { kind: 'star', label: 'Star' },
  { kind: 'coin', label: 'Coin' },
  { kind: 'chest', label: 'Chest' },
];

const ALL_SIDES: MazeSide[] = ['top', 'right', 'bottom', 'left'];

export function mazeSizeForLevel(level: number): number {
  const safeLevel = Math.max(1, Math.floor(level));
  return Math.min(MAX_MAZE_SIZE, MIN_MAZE_SIZE + (safeLevel - 1) * 2);
}

export function pickRandomSide(exclude?: MazeSide): MazeSide {
  const options = exclude ? ALL_SIDES.filter((s) => s !== exclude) : ALL_SIDES;
  return options[Math.floor(Math.random() * options.length)];
}

export function pickTreasureKind(level: number): TreasureKind {
  return TREASURE_CATALOG[(Math.max(1, level) - 1) % TREASURE_CATALOG.length].kind;
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

function oddCoordsForSide(size: number): number[] {
  const coords: number[] = [];
  for (let c = 1; c <= size - 3; c += 2) {
    coords.push(c);
  }
  return coords.length > 0 ? coords : [1];
}

function pickSideDoor(side: MazeSide, size: number): { door: GridPoint; inner: GridPoint } {
  const options = oddCoordsForSide(size);
  const picked = options[Math.floor(Math.random() * options.length)];
  if (side === 'top') {
    return { door: { x: picked, y: 0 }, inner: { x: picked, y: 1 } };
  }
  if (side === 'bottom') {
    return { door: { x: picked, y: size - 1 }, inner: { x: picked, y: size - 2 } };
  }
  if (side === 'left') {
    return { door: { x: 0, y: picked }, inner: { x: 1, y: picked } };
  }
  return { door: { x: size - 1, y: picked }, inner: { x: size - 2, y: picked } };
}

function inBounds(x: number, y: number, size: number): boolean {
  return x >= 0 && y >= 0 && x < size && y < size;
}

function computeBfsDistances(grid: number[][], start: GridPoint): Map<string, number> {
  const size = grid.length;
  const dist = new Map<string, number>();
  const startKey = `${start.x},${start.y}`;
  if (!inBounds(start.x, start.y, size) || grid[start.y][start.x] !== 1) {
    return dist;
  }
  const queue: GridPoint[] = [start];
  dist.set(startKey, 0);
  let head = 0;
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  while (head < queue.length) {
    const cur = queue[head++];
    const curDist = dist.get(`${cur.x},${cur.y}`) ?? 0;
    for (const [dx, dy] of dirs) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      if (!inBounds(nx, ny, size) || grid[ny][nx] !== 1) continue;
      const key = `${nx},${ny}`;
      if (!dist.has(key)) {
        dist.set(key, curDist + 1);
        queue.push({ x: nx, y: ny });
      }
    }
  }
  return dist;
}

export function hasMazePath(grid: number[][], from: GridPoint, to: GridPoint): boolean {
  const dist = computeBfsDistances(grid, from);
  return dist.has(`${to.x},${to.y}`);
}

export function countDeadEnds(grid: number[][]): number {
  const size = grid.length;
  let count = 0;
  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      if (grid[y][x] !== 1) continue;
      let openNeighbors = 0;
      if (grid[y - 1][x] === 1) openNeighbors++;
      if (grid[y + 1][x] === 1) openNeighbors++;
      if (grid[y][x - 1] === 1) openNeighbors++;
      if (grid[y][x + 1] === 1) openNeighbors++;
      if (openNeighbors === 1) count++;
    }
  }
  return count;
}

export function clampCamera(cam: GridPoint, size: number, viewCols: number = TREASURE_VIEW_COLS, viewRows: number = TREASURE_VIEW_ROWS): GridPoint {
  const maxCamX = Math.max(0, size - viewCols);
  const maxCamY = Math.max(0, size - viewRows);
  return {
    x: Math.max(0, Math.min(maxCamX, Math.floor(cam.x))),
    y: Math.max(0, Math.min(maxCamY, Math.floor(cam.y))),
  };
}

export function centerCameraOn(
  pos: GridPoint,
  size: number,
  viewCols: number = TREASURE_VIEW_COLS,
  viewRows: number = TREASURE_VIEW_ROWS
): GridPoint {
  return clampCamera(
    {
      x: pos.x - Math.floor(viewCols / 2),
      y: pos.y - Math.floor(viewRows / 2),
    },
    size,
    viewCols,
    viewRows
  );
}

/**
 * Keeps at least lookAhead tiles visible toward the movement direction when possible.
 */
export function updateCameraForMove(
  cam: GridPoint,
  player: GridPoint,
  dir: MazeDirection,
  size: number,
  viewCols: number = TREASURE_VIEW_COLS,
  viewRows: number = TREASURE_VIEW_ROWS,
  lookAhead: number = TREASURE_LOOK_AHEAD
): GridPoint {
  let nextX = cam.x;
  let nextY = cam.y;
  if (dir === 'right' && size > viewCols) {
    const threshold = cam.x + viewCols - 1 - lookAhead;
    if (player.x > threshold) {
      nextX = player.x - (viewCols - 1 - lookAhead);
    }
  } else if (dir === 'left' && size > viewCols) {
    const threshold = cam.x + lookAhead;
    if (player.x < threshold) {
      nextX = player.x - lookAhead;
    }
  } else if (dir === 'down' && size > viewRows) {
    const threshold = cam.y + viewRows - 1 - lookAhead;
    if (player.y > threshold) {
      nextY = player.y - (viewRows - 1 - lookAhead);
    }
  } else if (dir === 'up' && size > viewRows) {
    const threshold = cam.y + lookAhead;
    if (player.y < threshold) {
      nextY = player.y - lookAhead;
    }
  }
  return clampCamera({ x: nextX, y: nextY }, size, viewCols, viewRows);
}

export function generateTreasureLevel(
  level: number,
  requestedEntranceSide?: MazeSide,
  previousInventory: Partial<Record<TreasureKind, number>> = {}
): TreasureHuntSaveState {
  const safeLevel = Math.max(1, Math.floor(level));
  const size = mazeSizeForLevel(safeLevel);
  const entranceSide = requestedEntranceSide ?? pickRandomSide();
  const exitSide = pickRandomSide(entranceSide);
  const treasureKind = pickTreasureKind(safeLevel);

  // Build odd-cell spanning-tree maze via iterative stack backtracking (preserves dead ends)
  const grid: number[][] = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => 0)
  );
  const oddMax = size - 3; // e.g., size=10 => odd indices 1,3,5,7
  const visited = new Set<string>();
  const startCell: GridPoint = { x: 1, y: 1 };
  grid[startCell.y][startCell.x] = 1;
  visited.add(`${startCell.x},${startCell.y}`);
  const stack: GridPoint[] = [startCell];
  const stepDirs = [
    [2, 0],
    [-2, 0],
    [0, 2],
    [0, -2],
  ];

  while (stack.length > 0) {
    const cur = stack[stack.length - 1];
    const neighbors = shuffle(stepDirs)
      .map(([dx, dy]) => ({ nx: cur.x + dx, ny: cur.y + dy, wx: cur.x + dx / 2, wy: cur.y + dy / 2 }))
      .filter(
        ({ nx, ny }) =>
          nx >= 1 &&
          ny >= 1 &&
          nx <= oddMax &&
          ny <= oddMax &&
          !visited.has(`${nx},${ny}`)
      );

    if (neighbors.length === 0) {
      stack.pop();
      continue;
    }

    const picked = neighbors[0];
    grid[picked.wy][picked.wx] = 1;
    grid[picked.ny][picked.nx] = 1;
    visited.add(`${picked.nx},${picked.ny}`);
    stack.push({ x: picked.nx, y: picked.ny });
  }

  // On larger mazes, gently open a few dead-end-friendly shortcut walls (~3-4%) without creating 2x2 rooms
  if (size >= 14) {
    const candidates: GridPoint[] = [];
    for (let y = 2; y <= oddMax - 1; y++) {
      for (let x = 2; x <= oddMax - 1; x++) {
        if (grid[y][x] !== 0) continue;
        const horizontalBridge = grid[y][x - 1] === 1 && grid[y][x + 1] === 1 && grid[y - 1][x] === 0 && grid[y + 1][x] === 0;
        const verticalBridge = grid[y - 1][x] === 1 && grid[y + 1][x] === 1 && grid[y][x - 1] === 0 && grid[y][x + 1] === 0;
        if (horizontalBridge || verticalBridge) {
          candidates.push({ x, y });
        }
      }
    }
    const openCount = Math.min(candidates.length, Math.max(1, Math.floor(candidates.length * 0.04)));
    for (const pt of shuffle(candidates).slice(0, openCount)) {
      grid[pt.y][pt.x] = 1;
    }
  }

  // Carve a few tasteful single-tile spur dead ends along the extra inner rim (row/col size-2)
  // without ever opening a 2x2 room or touching the outer border
  const rimIdx = size - 2;
  if (rimIdx > oddMax) {
    const spurs: { x: number; y: number }[] = [];
    for (let c = 1; c <= oddMax; c += 2) {
      if (grid[oddMax][c] === 1) spurs.push({ x: c, y: rimIdx });
      if (grid[c][oddMax] === 1) spurs.push({ x: rimIdx, y: c });
    }
    const chosenSpurs = shuffle(spurs).slice(0, Math.max(2, Math.floor(spurs.length * 0.45)));
    for (const sp of chosenSpurs) {
      grid[sp.y][sp.x] = 1;
    }
  }

  // Carve entrance and exit doorways on distinct outer edges
  const entrance = pickSideDoor(entranceSide, size);
  const exit = pickSideDoor(exitSide, size);
  grid[entrance.door.y][entrance.door.x] = 1;
  grid[entrance.inner.y][entrance.inner.x] = 1;
  if (entranceSide === 'bottom') grid[oddMax][entrance.door.x] = 1;
  if (entranceSide === 'right') grid[entrance.door.y][oddMax] = 1;

  grid[exit.door.y][exit.door.x] = 1;
  grid[exit.inner.y][exit.inner.x] = 1;
  if (exitSide === 'bottom') grid[oddMax][exit.door.x] = 1;
  if (exitSide === 'right') grid[exit.door.y][oddMax] = 1;

  // Choose an interior treasure tile reachable from both entrance and exit, preferring deeper spots
  const distFromEntrance = computeBfsDistances(grid, entrance.door);
  const distFromExit = computeBfsDistances(grid, exit.door);

  const scoredCandidates: { pt: GridPoint; score: number }[] = [];
  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      if (grid[y][x] !== 1) continue;
      if (x === entrance.inner.x && y === entrance.inner.y) continue;
      if (x === exit.inner.x && y === exit.inner.y) continue;
      const key = `${x},${y}`;
      const d1 = distFromEntrance.get(key);
      const d2 = distFromExit.get(key);
      if (d1 === undefined || d2 === undefined) continue;
      // Favor dead ends subtly for classic exploration feel
      let openNeighbors = 0;
      if (grid[y - 1][x] === 1) openNeighbors++;
      if (grid[y + 1][x] === 1) openNeighbors++;
      if (grid[y][x - 1] === 1) openNeighbors++;
      if (grid[y][x + 1] === 1) openNeighbors++;
      const deadEndBonus = openNeighbors === 1 ? 2.5 : 0;
      scoredCandidates.push({
        pt: { x, y },
        score: Math.min(d1, d2) + deadEndBonus,
      });
    }
  }

  scoredCandidates.sort((a, b) => b.score - a.score);
  const topPoolSize = Math.max(1, Math.min(scoredCandidates.length, Math.ceil(scoredCandidates.length * 0.3)));
  const treasurePos =
    scoredCandidates.length > 0
      ? scoredCandidates[Math.floor(Math.random() * topPoolSize)].pt
      : { x: 1, y: 1 };

  const playerPos: GridPoint = { x: entrance.door.x, y: entrance.door.y };
  const camera = centerCameraOn(playerPos, size);

  return {
    level: safeLevel,
    size,
    grid,
    entranceSide,
    exitSide,
    entrancePos: entrance.door,
    exitPos: exit.door,
    playerPos,
    treasurePos,
    treasureKind,
    treasureCollected: false,
    inventory: { ...previousInventory },
    camera,
    updatedAt: Date.now(),
  };
}

function isValidSide(val: unknown): val is MazeSide {
  return val === 'top' || val === 'right' || val === 'bottom' || val === 'left';
}

function isValidTreasureKind(val: unknown): val is TreasureKind {
  return TREASURE_CATALOG.some((t) => t.kind === val);
}

function isValidPoint(val: unknown, size: number): val is GridPoint {
  if (!val || typeof val !== 'object') return false;
  const p = val as Record<string, unknown>;
  return (
    typeof p.x === 'number' &&
    typeof p.y === 'number' &&
    Number.isInteger(p.x) &&
    Number.isInteger(p.y) &&
    p.x >= 0 &&
    p.y >= 0 &&
    p.x < size &&
    p.y < size
  );
}

export function loadTreasureHuntSave(): TreasureHuntSaveState | null {
  try {
    const raw = window.localStorage.getItem(TREASURE_SAVE_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const obj = parsed as Record<string, unknown>;
    const size = typeof obj.size === 'number' ? Math.floor(obj.size) : 0;
    const level = typeof obj.level === 'number' ? Math.floor(obj.level) : 0;
    if (size < MIN_MAZE_SIZE || size > MAX_MAZE_SIZE || level < 1) return null;
    if (!Array.isArray(obj.grid) || obj.grid.length !== size) return null;
    const grid: number[][] = [];
    for (const row of obj.grid) {
      if (!Array.isArray(row) || row.length !== size) return null;
      grid.push(row.map((cell) => (cell === 1 ? 1 : 0)));
    }
    if (!isValidSide(obj.entranceSide) || !isValidSide(obj.exitSide)) return null;
    if (obj.entranceSide === obj.exitSide) return null;
    if (
      !isValidPoint(obj.entrancePos, size) ||
      !isValidPoint(obj.exitPos, size) ||
      !isValidPoint(obj.playerPos, size) ||
      !isValidPoint(obj.treasurePos, size)
    ) {
      return null;
    }
    const treasureKind: TreasureKind = isValidTreasureKind(obj.treasureKind)
      ? obj.treasureKind
      : pickTreasureKind(level);
    const inventory: Partial<Record<TreasureKind, number>> = {};
    if (obj.inventory && typeof obj.inventory === 'object' && !Array.isArray(obj.inventory)) {
      for (const item of TREASURE_CATALOG) {
        const count = (obj.inventory as Record<string, unknown>)[item.kind];
        if (typeof count === 'number' && Number.isFinite(count) && count > 0) {
          inventory[item.kind] = Math.floor(count);
        }
      }
    }
    const rawCam = obj.camera as Record<string, unknown> | undefined;
    const camera =
      rawCam && typeof rawCam.x === 'number' && typeof rawCam.y === 'number'
        ? clampCamera({ x: rawCam.x, y: rawCam.y }, size)
        : centerCameraOn(obj.playerPos, size);

    return {
      level,
      size,
      grid,
      entranceSide: obj.entranceSide,
      exitSide: obj.exitSide,
      entrancePos: obj.entrancePos,
      exitPos: obj.exitPos,
      playerPos: obj.playerPos,
      treasurePos: obj.treasurePos,
      treasureKind,
      treasureCollected: Boolean(obj.treasureCollected),
      inventory,
      camera,
      ...(typeof obj.playerName === 'string' && obj.playerName.trim().length > 0
        ? { playerName: obj.playerName.trim().slice(0, 16) }
        : {}),
      updatedAt: typeof obj.updatedAt === 'number' ? obj.updatedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function saveTreasureHuntState(state: TreasureHuntSaveState): void {
  try {
    const payload: TreasureHuntSaveState = {
      ...state,
      updatedAt: Date.now(),
    };
    window.localStorage.setItem(TREASURE_SAVE_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota / private mode failures
  }
}

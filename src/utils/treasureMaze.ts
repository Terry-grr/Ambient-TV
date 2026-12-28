export type MazeSide = 'top' | 'right' | 'bottom' | 'left';
export type MazeDirection = 'up' | 'down' | 'left' | 'right';
export type KeyColor = 'gold' | 'ruby';
export type PortalId = 'a' | 'b';
export type MainPrizeKind = 'gem' | 'crown' | 'star' | 'coin' | 'chest';
// 'key' kept in union only for backward-compatibility when reading legacy saves.
export type TreasureKind = MainPrizeKind | 'key';

export interface GridPoint {
  x: number;
  y: number;
}

export interface LockedDoor {
  color: KeyColor;
  pos: GridPoint;
  opened: boolean;
}

export interface MazeKey {
  color: KeyColor;
  pos: GridPoint;
  collected: boolean;
}

export interface PortalPair {
  id: PortalId;
  a: GridPoint;
  b: GridPoint;
}

export interface SwitchGate {
  id: 'teal';
  switchPos: GridPoint;
  gatePos: GridPoint;
  activated: boolean;
}

export interface BonusCoin {
  x: number;
  y: number;
  collected: boolean;
}

export type BreakableWallHits = 0 | 1 | 2;

export interface BreakableWall {
  x: number;
  y: number;
  hits: BreakableWallHits;
}

export interface BrokenWallRecord {
  x: number;
  y: number;
  wasBreakable?: boolean;
}

export interface MazePickaxe {
  pos: GridPoint;
  collected: boolean;
}

export type AvatarCharacter = 'knight' | 'princess' | 'wizard';
export type AvatarColor = 'red' | 'pink' | 'blue' | 'purple' | 'green';

export interface PlayerAvatar {
  character: AvatarCharacter;
  color: AvatarColor;
}

export const AVATAR_CHARACTERS: { id: AvatarCharacter; label: string }[] = [
  { id: 'knight', label: 'Knight' },
  { id: 'princess', label: 'Princess' },
  { id: 'wizard', label: 'Wizard' },
];

export const AVATAR_COLORS: {
  id: AvatarColor;
  label: string;
  swatchClass: string;
}[] = [
  { id: 'red', label: 'Red', swatchClass: 'bg-red-500 border-red-300' },
  { id: 'pink', label: 'Pink', swatchClass: 'bg-pink-400 border-pink-200' },
  { id: 'blue', label: 'Blue', swatchClass: 'bg-sky-500 border-sky-200' },
  { id: 'purple', label: 'Purple', swatchClass: 'bg-purple-500 border-purple-200' },
  { id: 'green', label: 'Green', swatchClass: 'bg-emerald-500 border-emerald-200' },
];

export const DEFAULT_PLAYER_AVATAR: PlayerAvatar = {
  character: 'knight',
  color: 'blue',
};

export interface TreasureHuntSaveState {
  level: number;
  size: number;
  grid: number[][]; // 0 = wall, 1 = corridor/room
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
  bonusCoins?: BonusCoin[];
  bonusCoinsTotal?: number;
  portals?: PortalPair[];
  switches?: SwitchGate[];
  doors?: LockedDoor[];
  keys?: MazeKey[];
  heldKeys?: KeyColor[];
  breakableWalls?: BreakableWall[];
  brokenWalls?: BrokenWallRecord[];
  vaultWalls?: GridPoint[];
  pickaxe?: MazePickaxe | null;
  extraPickaxes?: MazePickaxe[];
  hasPickaxe?: boolean;
  pickaxeUses?: number;
  updatedAt: number;
}

export const PICKAXE_MAX_USES = 5;
export const TREASURE_SAVE_STORAGE_KEY = 'ambient_tv_treasure_save';
export const TREASURE_SAVES_MAP_STORAGE_KEY = 'ambient_tv_treasure_saves';
export const TREASURE_AVATARS_STORAGE_KEY = 'ambient_tv_treasure_avatars';
export const TREASURE_VIEW_COLS = 12;
export const TREASURE_VIEW_ROWS = 10;
export const TREASURE_VIEW_BUFFER = 2;
export const TREASURE_LOOK_AHEAD = 3;
export const MIN_MAZE_SIZE = 10;
export const MAX_MAZE_SIZE = 24;

// Keys are no longer main prizes; they are color-coded tools for locked doors (Levels 11+).
export const TREASURE_CATALOG: { kind: MainPrizeKind; label: string }[] = [
  { kind: 'gem', label: 'Gem' },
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

export function pickTreasureKind(level: number): MainPrizeKind {
  return TREASURE_CATALOG[(Math.max(1, level) - 1) % TREASURE_CATALOG.length].kind;
}

export function pointKey(x: number, y: number): string {
  return `${x},${y}`;
}

export function samePoint(a: GridPoint, b: GridPoint): boolean {
  return a.x === b.x && a.y === b.y;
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

export function isOuterMazeWall(x: number, y: number, size: number): boolean {
  return x <= 0 || y <= 0 || x >= size - 1 || y >= size - 1;
}

function countOpenNeighbors(grid: number[][], x: number, y: number): number {
  const size = grid.length;
  let open = 0;
  if (y > 0 && grid[y - 1][x] === 1) open++;
  if (y < size - 1 && grid[y + 1][x] === 1) open++;
  if (x > 0 && grid[y][x - 1] === 1) open++;
  if (x < size - 1 && grid[y][x + 1] === 1) open++;
  return open;
}

function getOpenNeighbors(grid: number[][], x: number, y: number): GridPoint[] {
  const size = grid.length;
  const out: GridPoint[] = [];
  if (y > 0 && grid[y - 1][x] === 1) out.push({ x, y: y - 1 });
  if (y < size - 1 && grid[y + 1][x] === 1) out.push({ x, y: y + 1 });
  if (x > 0 && grid[y][x - 1] === 1) out.push({ x: x - 1, y });
  if (x < size - 1 && grid[y][x + 1] === 1) out.push({ x: x + 1, y });
  return out;
}

function computeBfsDistances(
  grid: number[][],
  start: GridPoint,
  blockedKeys?: Set<string>,
  portals?: PortalPair[]
): Map<string, number> {
  const size = grid.length;
  const dist = new Map<string, number>();
  const startKey = pointKey(start.x, start.y);
  if (
    !inBounds(start.x, start.y, size) ||
    grid[start.y][start.x] !== 1 ||
    blockedKeys?.has(startKey)
  ) {
    return dist;
  }

  const portalMap = new Map<string, GridPoint>();
  if (portals) {
    for (const p of portals) {
      portalMap.set(pointKey(p.a.x, p.a.y), p.b);
      portalMap.set(pointKey(p.b.x, p.b.y), p.a);
    }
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
    const curKey = pointKey(cur.x, cur.y);
    const curDist = dist.get(curKey) ?? 0;

    for (const [dx, dy] of dirs) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      if (!inBounds(nx, ny, size) || grid[ny][nx] !== 1) continue;
      const nKey = pointKey(nx, ny);
      if (blockedKeys?.has(nKey)) continue;
      if (!dist.has(nKey)) {
        dist.set(nKey, curDist + 1);
        queue.push({ x: nx, y: ny });
      }
    }

    const warp = portalMap.get(curKey);
    if (warp) {
      const wKey = pointKey(warp.x, warp.y);
      if (!blockedKeys?.has(wKey) && !dist.has(wKey)) {
        dist.set(wKey, curDist + 1);
        queue.push(warp);
      }
    }
  }
  return dist;
}

export function hasMazePath(
  grid: number[][],
  from: GridPoint,
  to: GridPoint,
  blockedKeys?: Set<string>,
  portals?: PortalPair[]
): boolean {
  const dist = computeBfsDistances(grid, from, blockedKeys, portals);
  return dist.has(pointKey(to.x, to.y));
}

export function countDeadEnds(grid: number[][]): number {
  const size = grid.length;
  let count = 0;
  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      if (grid[y][x] !== 1) continue;
      if (countOpenNeighbors(grid, x, y) === 1) count++;
    }
  }
  return count;
}

export function countOpenRooms2x2(grid: number[][]): number {
  const size = grid.length;
  let count = 0;
  for (let y = 1; y < size - 2; y++) {
    for (let x = 1; x < size - 2; x++) {
      if (
        grid[y][x] === 1 &&
        grid[y][x + 1] === 1 &&
        grid[y + 1][x] === 1 &&
        grid[y + 1][x + 1] === 1
      ) {
        count++;
      }
    }
  }
  return count;
}

/**
 * Full staged reachability verifier:
 * 1. Switch (if present) reachable with gate & locked doors closed.
 * 2. Keys reachable (with switch open; Ruby door opened if Gold key sits inside).
 * 3. Treasure reachable with all keys/switches applied.
 * 4. Exit reachable from Treasure with all doors/switches open.
 */
export function verifyTreasureLevelSolvable(state: TreasureHuntSaveState): boolean {
  const portals = state.portals ?? [];
  const switches = state.switches ?? [];
  const doors = state.doors ?? [];
  const keys = state.keys ?? [];

  const allBlocked = new Set<string>();
  for (const sw of switches) {
    if (!sw.activated) allBlocked.add(pointKey(sw.gatePos.x, sw.gatePos.y));
  }
  for (const d of doors) {
    if (!d.opened) allBlocked.add(pointKey(d.pos.x, d.pos.y));
  }

  // Stage 1: Switch must be reachable before its gate opens
  for (const sw of switches) {
    if (!sw.activated) {
      if (!hasMazePath(state.grid, state.entrancePos, sw.switchPos, allBlocked, portals)) {
        return false;
      }
    }
  }

  // Stage 2: With gates open, verify locked doors actually guard treasure & keys are reachable
  const doorsOnlyBlocked = new Set<string>();
  for (const d of doors) {
    if (!d.opened) doorsOnlyBlocked.add(pointKey(d.pos.x, d.pos.y));
  }

  // Locked treasure must NOT be reachable before unlocking doors
  if (doors.some((d) => !d.opened)) {
    if (hasMazePath(state.grid, state.entrancePos, state.treasurePos, doorsOnlyBlocked, portals)) {
      return false;
    }
    if (hasMazePath(state.grid, state.exitPos, state.treasurePos, doorsOnlyBlocked, portals)) {
      return false;
    }
  }

  // Simulate acquiring keys step by step
  const remainingDoors = new Set(doors.filter((d) => !d.opened).map((d) => d.color));
  const pendingKeys = new Set(keys.filter((k) => !k.collected));
  let progressed = true;
  while (progressed && pendingKeys.size > 0) {
    progressed = false;
    const blockedNow = new Set<string>();
    for (const d of doors) {
      if (!d.opened && remainingDoors.has(d.color)) {
        blockedNow.add(pointKey(d.pos.x, d.pos.y));
      }
    }
    const dist = computeBfsDistances(state.grid, state.entrancePos, blockedNow, portals);
    for (const k of Array.from(pendingKeys)) {
      if (dist.has(pointKey(k.pos.x, k.pos.y))) {
        pendingKeys.delete(k);
        remainingDoors.delete(k.color);
        progressed = true;
      }
    }
  }

  if (pendingKeys.size > 0) {
    return false;
  }

  // Stage 3 & 4: All doors unlocked -> entrance -> treasure -> exit
  if (!hasMazePath(state.grid, state.entrancePos, state.treasurePos, undefined, portals)) {
    return false;
  }
  if (!hasMazePath(state.grid, state.treasurePos, state.exitPos, undefined, portals)) {
    return false;
  }

  return true;
}

export function clampCamera(
  cam: GridPoint,
  size: number,
  viewCols: number = TREASURE_VIEW_COLS,
  viewRows: number = TREASURE_VIEW_ROWS
): GridPoint {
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

/**
 * Walks backwards from dead-end tips along strictly unbranched corridor stems.
 * Returns chains [tip, stem1, stem2, ...] sorted deepest first.
 */
function findDeadEndChains(
  grid: number[][],
  entrancePos: GridPoint,
  exitPos: GridPoint,
  entranceInner: GridPoint,
  exitInner: GridPoint
): GridPoint[][] {
  const size = grid.length;
  const chains: GridPoint[][] = [];

  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      if (grid[y][x] !== 1) continue;
      if (samePoint({ x, y }, entranceInner) || samePoint({ x, y }, exitInner)) continue;
      if (countOpenNeighbors(grid, x, y) !== 1) continue;

      const chain: GridPoint[] = [{ x, y }];
      const seen = new Set<string>([pointKey(x, y)]);
      let cur = { x, y };

      for (let step = 0; step < 6; step++) {
        const neighbors = getOpenNeighbors(grid, cur.x, cur.y).filter(
          (n) =>
            !seen.has(pointKey(n.x, n.y)) &&
            !samePoint(n, entrancePos) &&
            !samePoint(n, exitPos) &&
            n.x > 0 &&
            n.y > 0 &&
            n.x < size - 1 &&
            n.y < size - 1
        );
        if (neighbors.length !== 1) break;
        const next = neighbors[0];
        const nextOpenCount = countOpenNeighbors(grid, next.x, next.y);
        chain.push(next);
        seen.add(pointKey(next.x, next.y));
        cur = next;
        if (nextOpenCount !== 2) break;
      }

      chains.push(chain);
    }
  }

  return chains;
}

function carveOpenRooms(
  grid: number[][],
  size: number,
  targetRooms: number,
  avoidPoints: GridPoint[]
): boolean {
  const templates: [number, number][] = [
    [2, 2],
    [3, 2],
    [2, 3],
    [3, 3],
    [4, 3],
    [3, 4],
  ];
  const carvedBoxes: { x: number; y: number; w: number; h: number }[] = [];
  let carved = 0;

  for (let attempt = 0; attempt < 48 && carved < targetRooms; attempt++) {
    const [w, h] = templates[Math.floor(Math.random() * templates.length)];
    const minX = 2;
    const minY = 2;
    const maxX = size - 2 - w;
    const maxY = size - 2 - h;
    if (maxX < minX || maxY < minY) continue;

    const rx = minX + Math.floor(Math.random() * (maxX - minX + 1));
    const ry = minY + Math.floor(Math.random() * (maxY - minY + 1));

    // Leave 1-tile spacing from other carved rooms and protected doors/entrance/exit
    const overlapsRoom = carvedBoxes.some(
      (b) => rx <= b.x + b.w && rx + w >= b.x && ry <= b.y + b.h && ry + h >= b.y
    );
    if (overlapsRoom) continue;

    const nearProtected = avoidPoints.some(
      (p) => p.x >= rx - 1 && p.x <= rx + w && p.y >= ry - 1 && p.y <= ry + h
    );
    if (nearProtected) continue;

    let touchesCorridor = false;
    for (let y = ry; y < ry + h; y++) {
      for (let x = rx; x < rx + w; x++) {
        if (grid[y][x] === 1) touchesCorridor = true;
      }
    }
    if (!touchesCorridor) continue;

    for (let y = ry; y < ry + h; y++) {
      for (let x = rx; x < rx + w; x++) {
        grid[y][x] = 1;
      }
    }
    carvedBoxes.push({ x: rx, y: ry, w, h });
    carved++;
  }

  return carved > 0;
}

function buildBaseMaze(
  size: number,
  entranceSide: MazeSide,
  exitSide: MazeSide
): {
  grid: number[][];
  entrance: { door: GridPoint; inner: GridPoint };
  exit: { door: GridPoint; inner: GridPoint };
} {
  const grid: number[][] = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => 0)
  );
  const oddMax = size - 3;
  const visited = new Set<string>();
  const startCell: GridPoint = { x: 1, y: 1 };
  grid[startCell.y][startCell.x] = 1;
  visited.add(pointKey(startCell.x, startCell.y));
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
      .map(([dx, dy]) => ({
        nx: cur.x + dx,
        ny: cur.y + dy,
        wx: cur.x + dx / 2,
        wy: cur.y + dy / 2,
      }))
      .filter(
        ({ nx, ny }) =>
          nx >= 1 &&
          ny >= 1 &&
          nx <= oddMax &&
          ny <= oddMax &&
          !visited.has(pointKey(nx, ny))
      );

    if (neighbors.length === 0) {
      stack.pop();
      continue;
    }

    const picked = neighbors[0];
    grid[picked.wy][picked.wx] = 1;
    grid[picked.ny][picked.nx] = 1;
    visited.add(pointKey(picked.nx, picked.ny));
    stack.push({ x: picked.nx, y: picked.ny });
  }

  // On larger mazes, gently open a few shortcut walls (~3%) without making 2x2 rooms before L6
  if (size >= 14) {
    const candidates: GridPoint[] = [];
    for (let y = 2; y <= oddMax - 1; y++) {
      for (let x = 2; x <= oddMax - 1; x++) {
        if (grid[y][x] !== 0) continue;
        const horizontalBridge =
          grid[y][x - 1] === 1 && grid[y][x + 1] === 1 && grid[y - 1][x] === 0 && grid[y + 1][x] === 0;
        const verticalBridge =
          grid[y - 1][x] === 1 && grid[y + 1][x] === 1 && grid[y][x - 1] === 0 && grid[y][x + 1] === 0;
        if (horizontalBridge || verticalBridge) {
          candidates.push({ x, y });
        }
      }
    }
    const openCount = Math.min(candidates.length, Math.max(1, Math.floor(candidates.length * 0.03)));
    for (const pt of shuffle(candidates).slice(0, openCount)) {
      grid[pt.y][pt.x] = 1;
    }
  }

  // Carve single-tile dead-end spurs along the extra inner rim (row/col size-2)
  const rimIdx = size - 2;
  if (rimIdx > oddMax) {
    const spurs: GridPoint[] = [];
    for (let c = 1; c <= oddMax; c += 2) {
      if (grid[oddMax][c] === 1) spurs.push({ x: c, y: rimIdx });
      if (grid[c][oddMax] === 1) spurs.push({ x: rimIdx, y: c });
    }
    const chosenSpurs = shuffle(spurs).slice(0, Math.max(2, Math.floor(spurs.length * 0.45)));
    for (const sp of chosenSpurs) {
      grid[sp.y][sp.x] = 1;
    }
  }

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

  return { grid, entrance, exit };
}

function manhattan(a: GridPoint, b: GridPoint): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

function attemptGenerateLevel(
  safeLevel: number,
  size: number,
  entranceSide: MazeSide,
  exitSide: MazeSide,
  treasureKind: MainPrizeKind,
  previousInventory: Partial<Record<TreasureKind, number>>
): TreasureHuntSaveState | null {
  const { grid, entrance, exit } = buildBaseMaze(size, entranceSide, exitSide);
  const needOpenRooms = safeLevel >= 6;
  const needBonusCoins = safeLevel >= 3;
  const portalPairCount = safeLevel >= 21 ? 2 : safeLevel >= 8 ? 1 : 0;
  const needSwitchGate = safeLevel >= 10;
  const doorCount = safeLevel >= 21 ? 2 : safeLevel >= 11 ? 1 : 0;

  // Reserve a dead-end chain FIRST for locked treasure doors so rooms never break the vault
  let treasurePos: GridPoint | null = null;
  let doors: LockedDoor[] = [];
  const vaultReserved: GridPoint[] = [];

  if (doorCount > 0) {
    const requiredChainLen = doorCount === 2 ? 3 : 2;
    const chains = findDeadEndChains(grid, entrance.door, exit.door, entrance.inner, exit.inner)
      .filter((ch) => ch.length >= requiredChainLen)
      .filter((ch) => !ch.some((p) => samePoint(p, entrance.inner) || samePoint(p, exit.inner)));

    if (chains.length === 0) return null;

    // Pick among the deeper/longer dead-end chains
    const sorted = chains.sort((a, b) => {
      const distA = manhattan(a[0], entrance.door) + manhattan(a[0], exit.door);
      const distB = manhattan(b[0], entrance.door) + manhattan(b[0], exit.door);
      return distB - distA;
    });
    const pickPool = sorted.slice(0, Math.min(sorted.length, 4));
    const chosen = pickPool[Math.floor(Math.random() * pickPool.length)];

    treasurePos = chosen[0];
    if (doorCount === 1) {
      // Gold door 1-2 tiles from treasure
      const goldPos = chosen[1];
      doors = [{ color: 'gold', pos: goldPos, opened: false }];
      vaultReserved.push(...chosen.slice(0, 2));
    } else {
      // Ruby outer door -> foyer -> Gold inner door -> Treasure (all tight & visible!)
      const goldPos = chosen[1];
      const rubyPos = chosen[2];
      doors = [
        { color: 'ruby', pos: rubyPos, opened: false },
        { color: 'gold', pos: goldPos, opened: false },
      ];
      vaultReserved.push(...chosen.slice(0, 3));
    }
  }

  // Carve open rooms (2x2 up to 4x3) on Level 6+, avoiding entrance, exit, and locked vault
  if (needOpenRooms) {
    const roomTarget = safeLevel >= 21 ? 4 : safeLevel >= 11 ? 3 : 2;
    carveOpenRooms(grid, size, roomTarget, [
      entrance.door,
      entrance.inner,
      exit.door,
      exit.inner,
      ...vaultReserved,
    ]);
  }

  // If no locked doors (Levels 1-10), pick a deep interior treasure tile
  if (!treasurePos) {
    const distFromEntrance = computeBfsDistances(grid, entrance.door);
    const distFromExit = computeBfsDistances(grid, exit.door);
    const candidates: { pt: GridPoint; score: number }[] = [];
    for (let y = 1; y < size - 1; y++) {
      for (let x = 1; x < size - 1; x++) {
        if (grid[y][x] !== 1) continue;
        if (samePoint({ x, y }, entrance.inner) || samePoint({ x, y }, exit.inner)) continue;
        const d1 = distFromEntrance.get(pointKey(x, y));
        const d2 = distFromExit.get(pointKey(x, y));
        if (d1 === undefined || d2 === undefined) continue;
        const deadEndBonus = countOpenNeighbors(grid, x, y) === 1 ? 2.5 : 0;
        candidates.push({ pt: { x, y }, score: Math.min(d1, d2) + deadEndBonus });
      }
    }
    candidates.sort((a, b) => b.score - a.score);
    const topPool = Math.max(1, Math.min(candidates.length, Math.ceil(candidates.length * 0.3)));
    if (candidates.length === 0) return null;
    treasurePos = candidates[Math.floor(Math.random() * topPool)].pt;
  }

  // Ensure locked doors genuinely block treasure from both entrance and exit after rooms are carved
  const doorBlockedSet = new Set(doors.map((d) => pointKey(d.pos.x, d.pos.y)));
  if (doors.length > 0) {
    if (
      hasMazePath(grid, entrance.door, treasurePos, doorBlockedSet) ||
      hasMazePath(grid, exit.door, treasurePos, doorBlockedSet)
    ) {
      return null;
    }
  }

  const occupied = new Set<string>([
    pointKey(entrance.door.x, entrance.door.y),
    pointKey(entrance.inner.x, entrance.inner.y),
    pointKey(exit.door.x, exit.door.y),
    pointKey(exit.inner.x, exit.inner.y),
    pointKey(treasurePos.x, treasurePos.y),
    ...doors.map((d) => pointKey(d.pos.x, d.pos.y)),
  ]);

  // Helper: all tiles reachable right now from entrance while respecting locked doors
  const reachableMainDist = computeBfsDistances(grid, entrance.door, doorBlockedSet);

  // Place Switch & Gate (Level 10+)
  const switches: SwitchGate[] = [];
  if (needSwitchGate) {
    // Pick a corridor tile with 2 open neighbors (strictly outside vault) whose switch can be placed closer to entrance
    const gateCandidates: GridPoint[] = [];
    for (let y = 1; y < size - 1; y++) {
      for (let x = 1; x < size - 1; x++) {
        if (grid[y][x] !== 1) continue;
        const k = pointKey(x, y);
        if (occupied.has(k)) continue;
        const dEnt = reachableMainDist.get(k);
        if (dEnt === undefined || dEnt < 4) continue;
        if (countOpenNeighbors(grid, x, y) === 2) {
          gateCandidates.push({ x, y });
        }
      }
    }

    for (const gatePos of shuffle(gateCandidates).slice(0, 20)) {
      const blockedWithGate = new Set(doorBlockedSet);
      blockedWithGate.add(pointKey(gatePos.x, gatePos.y));
      const beforeGateDist = computeBfsDistances(grid, entrance.door, blockedWithGate);
      // Place switch on an unoccupied tile reachable BEFORE crossing the gate
      const switchPool: GridPoint[] = [];
      for (const [k, d] of beforeGateDist.entries()) {
        if (d < 2 || occupied.has(k) || k === pointKey(gatePos.x, gatePos.y)) continue;
        const [sx, sy] = k.split(',').map(Number);
        if (sx <= 0 || sy <= 0 || sx >= size - 1 || sy >= size - 1) continue;
        switchPool.push({ x: sx, y: sy });
      }
      if (switchPool.length === 0) continue;

      // Prefer a switch reasonably apart from its gate so the puzzle feels rewarding
      const goodSwitches = shuffle(switchPool).filter((sw) => manhattan(sw, gatePos) >= 4);
      const chosenSwitch = goodSwitches[0] ?? switchPool[Math.floor(Math.random() * switchPool.length)];
      switches.push({
        id: 'teal',
        switchPos: chosenSwitch,
        gatePos,
        activated: false,
      });
      occupied.add(pointKey(chosenSwitch.x, chosenSwitch.y));
      occupied.add(pointKey(gatePos.x, gatePos.y));
      break;
    }
  }

  // Place color-coded Keys (Levels 11+): strictly inside main maze reachable from entrance!
  const keys: MazeKey[] = [];
  if (doors.length > 0) {
    const colorsNeeded: KeyColor[] = doors.map((d) => d.color);
    const keyPool: { pt: GridPoint; dist: number; deadEnd: boolean }[] = [];
    for (const [k, d] of reachableMainDist.entries()) {
      if (occupied.has(k) || d < 3) continue;
      const [kx, ky] = k.split(',').map(Number);
      if (kx <= 0 || ky <= 0 || kx >= size - 1 || ky >= size - 1) continue;
      keyPool.push({
        pt: { x: kx, y: ky },
        dist: d,
        deadEnd: countOpenNeighbors(grid, kx, ky) === 1,
      });
    }
    keyPool.sort((a, b) => {
      const sa = a.dist + (a.deadEnd ? 4 : 0);
      const sb = b.dist + (b.deadEnd ? 4 : 0);
      return sb - sa;
    });

    const chosenKeys: GridPoint[] = [];
    for (const color of colorsNeeded) {
      const filtered = keyPool.filter(
        (cand) =>
          !occupied.has(pointKey(cand.pt.x, cand.pt.y)) &&
          chosenKeys.every((prev) => manhattan(prev, cand.pt) >= 4)
      );
      if (filtered.length === 0) return null;
      const topSlice = filtered.slice(0, Math.min(filtered.length, 6));
      const picked = topSlice[Math.floor(Math.random() * topSlice.length)].pt;
      keys.push({ color, pos: picked, collected: false });
      chosenKeys.push(picked);
      occupied.add(pointKey(picked.x, picked.y));
    }
  }

  // Place paired glowing Teleporter Portals (Levels 8+) strictly on main-maze tiles outside locked vault
  const portals: PortalPair[] = [];
  if (portalPairCount > 0) {
    const portalIds: PortalId[] = portalPairCount === 2 ? ['a', 'b'] : ['a'];
    const portalPool: GridPoint[] = [];
    for (const [k, d] of reachableMainDist.entries()) {
      if (occupied.has(k) || d < 2) continue;
      const [px, py] = k.split(',').map(Number);
      if (px <= 0 || py <= 0 || px >= size - 1 || py >= size - 1) continue;
      portalPool.push({ x: px, y: py });
    }
    const minPairDist = Math.max(5, Math.floor(size * 0.4));
    for (const id of portalIds) {
      const shuffledPool = shuffle(portalPool).filter((pt) => !occupied.has(pointKey(pt.x, pt.y)));
      let placed: PortalPair | null = null;
      for (let i = 0; i < Math.min(shuffledPool.length, 20); i++) {
        const a = shuffledPool[i];
        const partner = shuffledPool.find(
          (b) => !samePoint(a, b) && manhattan(a, b) >= minPairDist
        );
        if (partner) {
          placed = { id, a, b: partner };
          break;
        }
      }
      if (placed) {
        portals.push(placed);
        occupied.add(pointKey(placed.a.x, placed.a.y));
        occupied.add(pointKey(placed.b.x, placed.b.y));
      }
    }
  }

  // Collect protected interior walls bordering the locked vault so Pickaxe cannot bypass doors
  const vaultWalls: GridPoint[] = [];
  const vaultWallKeys = new Set<string>();
  if (vaultReserved.length > 0) {
    for (const vp of vaultReserved) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const wx = vp.x + dx;
          const wy = vp.y + dy;
          if (isOuterMazeWall(wx, wy, size)) continue;
          if (grid[wy][wx] !== 0) continue;
          const wk = pointKey(wx, wy);
          if (!vaultWallKeys.has(wk)) {
            vaultWallKeys.add(wk);
            vaultWalls.push({ x: wx, y: wy });
          }
        }
      }
    }
  }

  // Place Pickaxe pickup (Level 10+) strictly on a reachable main-maze tile outside the vault.
  // One pickaxe per level until the map reaches the larger tier (Level 21+), which allows a second.
  let pickaxe: MazePickaxe | null = null;
  const extraPickaxes: MazePickaxe[] = [];
  if (safeLevel >= 10) {
    const pickaxeCandidates: { pt: GridPoint; dist: number }[] = [];
    for (const [k, d] of reachableMainDist.entries()) {
      if (occupied.has(k) || d < 3) continue;
      const [px, py] = k.split(',').map(Number);
      if (isOuterMazeWall(px, py, size)) continue;
      pickaxeCandidates.push({ pt: { x: px, y: py }, dist: d });
    }
    if (pickaxeCandidates.length > 0) {
      const midSorted = pickaxeCandidates.sort(
        (a, b) => Math.abs(a.dist - size * 0.45) - Math.abs(b.dist - size * 0.45)
      );
      const pickPool = midSorted.slice(0, Math.min(midSorted.length, 8));
      const picked = pickPool[Math.floor(Math.random() * pickPool.length)].pt;
      pickaxe = { pos: picked, collected: false };
      occupied.add(pointKey(picked.x, picked.y));

      if (safeLevel >= 21 && size >= MAX_MAZE_SIZE) {
        const minSeparation = Math.max(5, Math.floor(size * 0.35));
        const secondCandidates = pickaxeCandidates.filter(
          (c) =>
            !occupied.has(pointKey(c.pt.x, c.pt.y)) &&
            Math.abs(c.pt.x - picked.x) + Math.abs(c.pt.y - picked.y) >= minSeparation
        );
        if (secondCandidates.length > 0) {
          const secondPool = secondCandidates.sort(
            (a, b) =>
              Math.abs(b.pt.x - picked.x) +
              Math.abs(b.pt.y - picked.y) -
              (Math.abs(a.pt.x - picked.x) + Math.abs(a.pt.y - picked.y))
          );
          const chosen = secondPool.slice(0, Math.min(secondPool.length, 8));
          const secondPicked = chosen[Math.floor(Math.random() * chosen.length)].pt;
          extraPickaxes.push({ pos: secondPicked, collected: false });
          occupied.add(pointKey(secondPicked.x, secondPicked.y));
        }
      }
    }
  }

  // Place scattered grey breakable walls (Level 7+) as 1-tile interior shortcut bridges
  const breakableWalls: BreakableWall[] = [];
  if (safeLevel >= 7) {
    const targetBreakable =
      safeLevel >= 21 ? 10 : safeLevel >= 11 ? 8 : 5;
    const bridgeCandidates: GridPoint[] = [];
    for (let y = 1; y < size - 1; y++) {
      for (let x = 1; x < size - 1; x++) {
        if (grid[y][x] !== 0) continue;
        const k = pointKey(x, y);
        if (vaultWallKeys.has(k) || occupied.has(k)) continue;
        const horizontalBridge =
          grid[y][x - 1] === 1 &&
          grid[y][x + 1] === 1 &&
          grid[y - 1][x] === 0 &&
          grid[y + 1][x] === 0;
        const verticalBridge =
          grid[y - 1][x] === 1 &&
          grid[y + 1][x] === 1 &&
          grid[y][x - 1] === 0 &&
          grid[y][x + 1] === 0;
        if (horizontalBridge || verticalBridge) {
          bridgeCandidates.push({ x, y });
        }
      }
    }
    for (const pt of shuffle(bridgeCandidates).slice(0, targetBreakable)) {
      breakableWalls.push({ x: pt.x, y: pt.y, hits: 0 });
    }
  }

  // Place Bonus Coins tucked inside remaining dead ends (Levels 3+)
  const bonusCoins: BonusCoin[] = [];
  if (needBonusCoins) {
    const targetCoins =
      safeLevel >= 21 ? 5 : safeLevel >= 11 ? 4 : safeLevel >= 6 ? 3 : 2;
    const deadEndCoins: GridPoint[] = [];
    for (let y = 1; y < size - 1; y++) {
      for (let x = 1; x < size - 1; x++) {
        if (grid[y][x] !== 1) continue;
        const k = pointKey(x, y);
        if (occupied.has(k)) continue;
        if (countOpenNeighbors(grid, x, y) === 1 && reachableMainDist.has(k)) {
          deadEndCoins.push({ x, y });
        }
      }
    }
    for (const pt of shuffle(deadEndCoins).slice(0, targetCoins)) {
      bonusCoins.push({ x: pt.x, y: pt.y, collected: false });
      occupied.add(pointKey(pt.x, pt.y));
    }
  }

  const playerPos: GridPoint = { x: entrance.door.x, y: entrance.door.y };
  const camera = centerCameraOn(playerPos, size);

  const candidateState: TreasureHuntSaveState = {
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
    bonusCoins,
    portals,
    switches,
    doors,
    keys,
    heldKeys: [],
    breakableWalls,
    brokenWalls: [],
    vaultWalls,
    pickaxe,
    extraPickaxes,
    hasPickaxe: false,
    pickaxeUses: 0,
    updatedAt: Date.now(),
  };

  if (!verifyTreasureLevelSolvable(candidateState)) {
    return null;
  }
  return candidateState;
}

function buildGuaranteedFallbackLevel(
  safeLevel: number,
  size: number,
  entranceSide: MazeSide,
  exitSide: MazeSide,
  treasureKind: MainPrizeKind,
  previousInventory: Partial<Record<TreasureKind, number>>
): TreasureHuntSaveState {
  // Clean open-courtyard fallback with guaranteed corridors + optional vault room
  const grid: number[][] = Array.from({ length: size }, (_, y) =>
    Array.from({ length: size }, (_, x) =>
      x > 0 && y > 0 && x < size - 1 && y < size - 1 ? 1 : 0
    )
  );
  // Carve a few interior divider walls so it still looks like a maze
  for (let y = 2; y < size - 2; y += 2) {
    for (let x = 2; x < size - 3; x++) {
      grid[y][x] = 0;
    }
  }
  // Open alternating vertical doorways
  for (let y = 2; y < size - 2; y += 2) {
    const gapX = (y / 2) % 2 === 1 ? size - 3 : 2;
    grid[y][gapX] = 1;
  }

  const entrance = pickSideDoor(entranceSide, size);
  const exit = pickSideDoor(exitSide, size);
  grid[entrance.door.y][entrance.door.x] = 1;
  grid[entrance.inner.y][entrance.inner.x] = 1;
  grid[exit.door.y][exit.door.x] = 1;
  grid[exit.inner.y][exit.inner.x] = 1;

  // Deterministic side vault near bottom-right corner
  const vx = size - 2;
  const vy = size - 2;
  const treasurePos: GridPoint = { x: vx, y: vy };
  const doors: LockedDoor[] = [];
  const keys: MazeKey[] = [];

  if (safeLevel >= 11) {
    // Wall off bottom-right alcove cleanly: (vx-1, vy-1) is wall, (vx, vy-1) is wall -> single entry left
    grid[vy - 1][vx] = 0;
    grid[vy - 1][vx - 1] = 0;
    grid[vy][vx] = 1;
    grid[vy][vx - 1] = 1;
    grid[vy][vx - 2] = 1;
    if (safeLevel >= 21) {
      grid[vy - 1][vx - 2] = 0;
      grid[vy][vx - 3] = 1;
      doors.push({ color: 'ruby', pos: { x: vx - 2, y: vy }, opened: false });
      doors.push({ color: 'gold', pos: { x: vx - 1, y: vy }, opened: false });
      keys.push({ color: 'ruby', pos: { x: 1, y: 1 }, collected: false });
      keys.push({ color: 'gold', pos: { x: size - 2, y: 1 }, collected: false });
    } else {
      doors.push({ color: 'gold', pos: { x: vx - 1, y: vy }, opened: false });
      keys.push({ color: 'gold', pos: { x: 1, y: 1 }, collected: false });
    }
  }

  const vaultWalls: GridPoint[] = [];
  if (safeLevel >= 11) {
    vaultWalls.push({ x: vx, y: vy - 1 }, { x: vx - 1, y: vy - 1 });
    if (safeLevel >= 21) {
      vaultWalls.push({ x: vx - 2, y: vy - 1 });
    }
  }

  const breakableWalls: BreakableWall[] = [];
  if (safeLevel >= 7) {
    for (let y = 2; y < size - 2; y += 2) {
      const bx = 3;
      if (
        !isOuterMazeWall(bx, y, size) &&
        grid[y][bx] === 0 &&
        !vaultWalls.some((vw) => vw.x === bx && vw.y === y)
      ) {
        breakableWalls.push({ x: bx, y, hits: 0 });
      }
    }
  }

  const pickaxe: MazePickaxe | null =
    safeLevel >= 10 && grid[1][2] === 1
      ? { pos: { x: 2, y: 1 }, collected: false }
      : null;
  const extraPickaxes: MazePickaxe[] = [];
  if (
    pickaxe &&
    safeLevel >= 21 &&
    size >= MAX_MAZE_SIZE &&
    grid[size - 2]?.[2] === 1 &&
    !(treasurePos.x === 2 && treasurePos.y === size - 2) &&
    !(entrance.door.x === 2 && entrance.door.y === size - 2) &&
    !(exit.door.x === 2 && exit.door.y === size - 2)
  ) {
    extraPickaxes.push({ pos: { x: 2, y: size - 2 }, collected: false });
  }

  const playerPos = { x: entrance.door.x, y: entrance.door.y };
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
    camera: centerCameraOn(playerPos, size),
    bonusCoins: [],
    portals: [],
    switches: [],
    doors,
    keys,
    heldKeys: [],
    breakableWalls,
    brokenWalls: [],
    vaultWalls,
    pickaxe,
    extraPickaxes,
    hasPickaxe: false,
    pickaxeUses: 0,
    updatedAt: Date.now(),
  };
}

export function generateTreasureLevel(
  level: number,
  requestedEntranceSide?: MazeSide,
  previousInventory: Partial<Record<TreasureKind, number>> = {},
  previousBonusCoinsTotal: number = 0
): TreasureHuntSaveState {
  const safeLevel = Math.max(1, Math.floor(level));
  const safeBonusCoinsTotal =
    typeof previousBonusCoinsTotal === 'number' &&
    Number.isFinite(previousBonusCoinsTotal) &&
    previousBonusCoinsTotal >= 0
      ? Math.floor(previousBonusCoinsTotal)
      : 0;
  const size = mazeSizeForLevel(safeLevel);
  const entranceSide = requestedEntranceSide ?? pickRandomSide();
  const exitSide = pickRandomSide(entranceSide);
  const treasureKind = pickTreasureKind(safeLevel);

  for (let attempt = 0; attempt < 36; attempt++) {
    const generated = attemptGenerateLevel(
      safeLevel,
      size,
      entranceSide,
      exitSide,
      treasureKind,
      previousInventory
    );
    if (generated) {
      return {
        ...generated,
        bonusCoinsTotal: safeBonusCoinsTotal,
      };
    }
  }

  return {
    ...buildGuaranteedFallbackLevel(
      safeLevel,
      size,
      entranceSide,
      exitSide,
      treasureKind,
      previousInventory
    ),
    bonusCoinsTotal: safeBonusCoinsTotal,
  };
}

function isValidSide(val: unknown): val is MazeSide {
  return val === 'top' || val === 'right' || val === 'bottom' || val === 'left';
}

function isValidTreasureKind(val: unknown): val is TreasureKind {
  return val === 'key' || TREASURE_CATALOG.some((t) => t.kind === val);
}

function isValidKeyColor(val: unknown): val is KeyColor {
  return val === 'gold' || val === 'ruby';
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

function normalizeSavePlayerKey(rawName?: string): string {
  const clean = typeof rawName === 'string' ? rawName.trim().toLowerCase() : '';
  return clean.length > 0 ? clean : 'explorer';
}

function parseTreasureHuntSaveObject(parsed: unknown): TreasureHuntSaveState | null {
  try {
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
      const invObj = obj.inventory as Record<string, unknown>;
      for (const item of TREASURE_CATALOG) {
        const count = invObj[item.kind];
        if (typeof count === 'number' && Number.isFinite(count) && count > 0) {
          inventory[item.kind] = Math.floor(count);
        }
      }
      if (typeof invObj.key === 'number' && Number.isFinite(invObj.key) && invObj.key > 0) {
        inventory.key = Math.floor(invObj.key);
      }
    }

    const bonusCoins: BonusCoin[] = [];
    if (Array.isArray(obj.bonusCoins)) {
      for (const c of obj.bonusCoins) {
        if (c && typeof c === 'object' && isValidPoint(c, size)) {
          bonusCoins.push({
            x: (c as GridPoint).x,
            y: (c as GridPoint).y,
            collected: Boolean((c as BonusCoin).collected),
          });
        }
      }
    }

    const portals: PortalPair[] = [];
    if (Array.isArray(obj.portals)) {
      for (const p of obj.portals) {
        if (!p || typeof p !== 'object') continue;
        const rec = p as Record<string, unknown>;
        if (
          (rec.id === 'a' || rec.id === 'b') &&
          isValidPoint(rec.a, size) &&
          isValidPoint(rec.b, size)
        ) {
          portals.push({ id: rec.id, a: rec.a, b: rec.b });
        }
      }
    }

    const switches: SwitchGate[] = [];
    if (Array.isArray(obj.switches)) {
      for (const s of obj.switches) {
        if (!s || typeof s !== 'object') continue;
        const rec = s as Record<string, unknown>;
        if (isValidPoint(rec.switchPos, size) && isValidPoint(rec.gatePos, size)) {
          switches.push({
            id: 'teal',
            switchPos: rec.switchPos,
            gatePos: rec.gatePos,
            activated: Boolean(rec.activated),
          });
        }
      }
    }

    const doors: LockedDoor[] = [];
    if (Array.isArray(obj.doors)) {
      for (const d of obj.doors) {
        if (!d || typeof d !== 'object') continue;
        const rec = d as Record<string, unknown>;
        if (isValidKeyColor(rec.color) && isValidPoint(rec.pos, size)) {
          doors.push({
            color: rec.color,
            pos: rec.pos,
            opened: Boolean(rec.opened),
          });
        }
      }
    }

    const keys: MazeKey[] = [];
    if (Array.isArray(obj.keys)) {
      for (const k of obj.keys) {
        if (!k || typeof k !== 'object') continue;
        const rec = k as Record<string, unknown>;
        if (isValidKeyColor(rec.color) && isValidPoint(rec.pos, size)) {
          keys.push({
            color: rec.color,
            pos: rec.pos,
            collected: Boolean(rec.collected),
          });
        }
      }
    }

    const heldKeys: KeyColor[] = [];
    if (Array.isArray(obj.heldKeys)) {
      for (const k of obj.heldKeys) {
        if (isValidKeyColor(k)) heldKeys.push(k);
      }
    }

    const breakableWalls: BreakableWall[] = [];
    if (Array.isArray(obj.breakableWalls)) {
      for (const bw of obj.breakableWalls) {
        if (!bw || typeof bw !== 'object') continue;
        const rec = bw as Record<string, unknown>;
        if (
          isValidPoint(rec, size) &&
          !isOuterMazeWall(rec.x, rec.y, size)
        ) {
          const rawHits = typeof rec.hits === 'number' ? Math.floor(rec.hits) : 0;
          const hits: BreakableWallHits = rawHits >= 2 ? 2 : rawHits === 1 ? 1 : 0;
          breakableWalls.push({ x: rec.x, y: rec.y, hits });
        }
      }
    }

    const brokenWalls: BrokenWallRecord[] = [];
    if (Array.isArray(obj.brokenWalls)) {
      for (const bw of obj.brokenWalls) {
        if (!bw || typeof bw !== 'object') continue;
        const rec = bw as Record<string, unknown>;
        if (
          isValidPoint(rec, size) &&
          !isOuterMazeWall(rec.x, rec.y, size)
        ) {
          brokenWalls.push({
            x: rec.x,
            y: rec.y,
            ...(rec.wasBreakable ? { wasBreakable: true } : {}),
          });
        }
      }
    }

    const vaultWalls: GridPoint[] = [];
    if (Array.isArray(obj.vaultWalls)) {
      for (const vw of obj.vaultWalls) {
        if (isValidPoint(vw, size) && !isOuterMazeWall(vw.x, vw.y, size)) {
          vaultWalls.push({ x: vw.x, y: vw.y });
        }
      }
    }

    let pickaxe: MazePickaxe | null = null;
    if (obj.pickaxe && typeof obj.pickaxe === 'object' && !Array.isArray(obj.pickaxe)) {
      const rec = obj.pickaxe as Record<string, unknown>;
      if (isValidPoint(rec.pos, size)) {
        pickaxe = {
          pos: { x: rec.pos.x, y: rec.pos.y },
          collected: Boolean(rec.collected),
        };
      }
    }

    const extraPickaxes: MazePickaxe[] = [];
    if (Array.isArray(obj.extraPickaxes)) {
      for (const item of obj.extraPickaxes) {
        if (item && typeof item === 'object' && !Array.isArray(item)) {
          const rec = item as Record<string, unknown>;
          if (isValidPoint(rec.pos, size)) {
            extraPickaxes.push({
              pos: { x: rec.pos.x, y: rec.pos.y },
              collected: Boolean(rec.collected),
            });
          }
        }
      }
    }

    const rawHasPickaxe = Boolean(obj.hasPickaxe);
    const pickaxeUses =
      typeof obj.pickaxeUses === 'number' &&
      Number.isFinite(obj.pickaxeUses) &&
      obj.pickaxeUses >= 0
        ? Math.floor(obj.pickaxeUses)
        : rawHasPickaxe
        ? PICKAXE_MAX_USES
        : 0;
    const hasPickaxe = rawHasPickaxe && pickaxeUses > 0;

    const rawCam = obj.camera as Record<string, unknown> | undefined;
    const camera =
      rawCam && typeof rawCam.x === 'number' && typeof rawCam.y === 'number'
        ? clampCamera({ x: rawCam.x, y: rawCam.y }, size)
        : centerCameraOn(obj.playerPos, size);

    const bonusCoinsTotal =
      typeof obj.bonusCoinsTotal === 'number' &&
      Number.isFinite(obj.bonusCoinsTotal) &&
      obj.bonusCoinsTotal >= 0
        ? Math.floor(obj.bonusCoinsTotal)
        : 0;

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
      bonusCoins,
      bonusCoinsTotal,
      portals,
      switches,
      doors,
      keys,
      heldKeys,
      breakableWalls,
      brokenWalls,
      vaultWalls,
      pickaxe,
      extraPickaxes,
      hasPickaxe,
      pickaxeUses,
      ...(typeof obj.playerName === 'string' && obj.playerName.trim().length > 0
        ? { playerName: obj.playerName.trim().slice(0, 16) }
        : {}),
      updatedAt: typeof obj.updatedAt === 'number' ? obj.updatedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

function readRawSavesMap(): Record<string, TreasureHuntSaveState> {
  const out: Record<string, TreasureHuntSaveState> = {};
  try {
    const rawMap = window.localStorage.getItem(TREASURE_SAVES_MAP_STORAGE_KEY);
    if (rawMap) {
      const parsedMap: unknown = JSON.parse(rawMap);
      if (parsedMap && typeof parsedMap === 'object' && !Array.isArray(parsedMap)) {
        for (const value of Object.values(parsedMap as Record<string, unknown>)) {
          const valid = parseTreasureHuntSaveObject(value);
          if (!valid) continue;
          const key = normalizeSavePlayerKey(valid.playerName);
          const existing = out[key];
          if (!existing || valid.updatedAt >= existing.updatedAt) {
            out[key] = valid;
          }
        }
      }
    }
  } catch {
    // Ignore malformed multi-save map
  }
  try {
    const rawLegacy = window.localStorage.getItem(TREASURE_SAVE_STORAGE_KEY);
    if (rawLegacy) {
      const validLegacy = parseTreasureHuntSaveObject(JSON.parse(rawLegacy));
      if (validLegacy) {
        const key = normalizeSavePlayerKey(validLegacy.playerName);
        const existing = out[key];
        if (!existing || validLegacy.updatedAt > existing.updatedAt) {
          out[key] = validLegacy;
        }
      }
    }
  } catch {
    // Ignore malformed legacy save
  }
  return out;
}

export function loadTreasureHuntSaves(): TreasureHuntSaveState[] {
  const map = readRawSavesMap();
  return Object.values(map).sort((a, b) => b.updatedAt - a.updatedAt);
}

export function loadTreasureHuntSave(playerName?: string): TreasureHuntSaveState | null {
  const map = readRawSavesMap();
  if (typeof playerName === 'string' && playerName.trim().length > 0) {
    return map[normalizeSavePlayerKey(playerName)] ?? null;
  }
  const all = Object.values(map).sort((a, b) => b.updatedAt - a.updatedAt);
  return all[0] ?? null;
}

export function saveTreasureHuntState(state: TreasureHuntSaveState): void {
  try {
    const cleanName =
      typeof state.playerName === 'string' && state.playerName.trim().length > 0
        ? state.playerName.trim().slice(0, 16)
        : 'Explorer';
    const payload: TreasureHuntSaveState = {
      ...state,
      playerName: cleanName,
      updatedAt: Date.now(),
    };
    const map = readRawSavesMap();
    map[normalizeSavePlayerKey(cleanName)] = payload;
    window.localStorage.setItem(TREASURE_SAVES_MAP_STORAGE_KEY, JSON.stringify(map));
    window.localStorage.setItem(TREASURE_SAVE_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota / private mode failures
  }
}

export function deleteTreasureHuntSave(playerName: string): void {
  try {
    const targetKey = normalizeSavePlayerKey(playerName);
    const map = readRawSavesMap();
    if (!(targetKey in map)) {
      return;
    }
    delete map[targetKey];
    window.localStorage.setItem(TREASURE_SAVES_MAP_STORAGE_KEY, JSON.stringify(map));
    const remaining = Object.values(map).sort((a, b) => b.updatedAt - a.updatedAt);
    if (remaining.length > 0) {
      window.localStorage.setItem(
        TREASURE_SAVE_STORAGE_KEY,
        JSON.stringify(remaining[0])
      );
    } else {
      window.localStorage.removeItem(TREASURE_SAVE_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

function isValidAvatarCharacter(val: unknown): val is AvatarCharacter {
  return val === 'knight' || val === 'princess' || val === 'wizard';
}

function isValidAvatarColor(val: unknown): val is AvatarColor {
  return (
    val === 'red' ||
    val === 'pink' ||
    val === 'blue' ||
    val === 'purple' ||
    val === 'green'
  );
}

export function sanitizePlayerAvatar(raw: unknown): PlayerAvatar {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_PLAYER_AVATAR };
  }
  const rec = raw as Record<string, unknown>;
  return {
    character: isValidAvatarCharacter(rec.character)
      ? rec.character
      : DEFAULT_PLAYER_AVATAR.character,
    color: isValidAvatarColor(rec.color)
      ? rec.color
      : DEFAULT_PLAYER_AVATAR.color,
  };
}

export function loadPlayerAvatars(): Record<string, PlayerAvatar> {
  const out: Record<string, PlayerAvatar> = {};
  try {
    const raw = window.localStorage.getItem(TREASURE_AVATARS_STORAGE_KEY);
    if (!raw) return out;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return out;
    }
    for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
      const cleanKey = key.trim().toLowerCase();
      if (!cleanKey) continue;
      out[cleanKey] = sanitizePlayerAvatar(val);
    }
  } catch {
    // Ignore malformed avatar storage
  }
  return out;
}

export function hasSavedPlayerAvatar(playerName?: string): boolean {
  if (!playerName || !playerName.trim()) return false;
  const key = normalizeSavePlayerKey(playerName);
  const map = loadPlayerAvatars();
  return key in map;
}

export function getPlayerAvatar(playerName?: string): PlayerAvatar {
  if (!playerName || !playerName.trim()) {
    return { ...DEFAULT_PLAYER_AVATAR };
  }
  const map = loadPlayerAvatars();
  const found = map[normalizeSavePlayerKey(playerName)];
  return found ? { ...found } : { ...DEFAULT_PLAYER_AVATAR };
}

export function savePlayerAvatar(playerName: string, avatar: PlayerAvatar): void {
  try {
    const cleanKey = normalizeSavePlayerKey(playerName);
    const map = loadPlayerAvatars();
    map[cleanKey] = sanitizePlayerAvatar(avatar);
    window.localStorage.setItem(
      TREASURE_AVATARS_STORAGE_KEY,
      JSON.stringify(map)
    );
  } catch {
    // Ignore storage quota / private mode failures
  }
}

export function deletePlayerAvatar(playerName: string): void {
  try {
    const cleanKey = normalizeSavePlayerKey(playerName);
    const map = loadPlayerAvatars();
    if (!(cleanKey in map)) return;
    delete map[cleanKey];
    window.localStorage.setItem(
      TREASURE_AVATARS_STORAGE_KEY,
      JSON.stringify(map)
    );
  } catch {
    // Ignore storage errors
  }
}


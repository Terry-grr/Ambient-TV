import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  ArcadeGameRecord,
  getArcadeGameRecord,
  getArcadeRecentNames,
  MAX_PLAYER_NAME_LENGTH,
  recordArcadeScore,
  sanitizePlayerName,
} from '../utils/arcadeScores';
import {
  activateTextInputEdit,
  armTextInputBorderOnly,
  isActivelyEditingTextElement,
  shouldUseReadOnlyNavigationGuard,
  unlockTextInputOnPointerDown,
} from '../utils/tvTextInput';
import { ArcadePauseOverlay, PauseMenuOption } from './ArcadePauseOverlay';
import {
  releaseCanvasArrayRef,
  releaseCanvasRef,
} from '../utils/arcadeCleanup';

const PAUSE_OPTIONS: readonly PauseMenuOption[] = [
  { id: 'continue', label: 'Continue' },
  { id: 'restart', label: 'Restart Round' },
  { id: 'exit', label: 'Exit' },
];

export type EmojiMatchDirection = 'up' | 'down' | 'left' | 'right';
type GamePhase = 'READY' | 'PLAYING' | 'NAME_ENTRY';
type BoardAnimState =
  | 'IDLE'
  | 'SWAPPING'
  | 'REVERTING'
  | 'EXPLODING'
  | 'FALLING';

export interface EmojiMatchHandle {
  handleDirection: (dir: EmojiMatchDirection) => void;
  handleConfirm: () => void;
  handleBack: () => void;
  handleHome?: () => boolean;
}

interface EmojiMatchOverlayProps {
  onBackToArcade: () => void;
  onScoreSaved?: (record: ArcadeGameRecord) => void;
}

interface CellPos {
  row: number;
  col: number;
}

interface FallAnimation {
  row: number;
  col: number;
  fromRow: number;
  kind: number;
}

interface BurstParticle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  lifeMs: number;
  maxLifeMs: number;
}

interface MatchGroupInfo {
  cells: CellPos[];
  bonus: number;
}

type NameEntryFocus =
  | { kind: 'quick'; index: number }
  | { kind: 'input' }
  | { kind: 'save' }
  | { kind: 'skip' }
  | { kind: 'exit' };

const GRID_SIZE = 8;
const CELL_PX = 56;
const BOARD_PX = GRID_SIZE * CELL_PX; // 448x448 crisp square canvas
const INITIAL_MOVES = 25;

// Distinct shapes + colors (stars, gems, hearts, and geometric shapes)
const TILE_COLORS = [
  '#FACC15', // gold star
  '#38BDF8', // cyan gem
  '#F43F5E', // red heart
  '#4ADE80', // green circle
  '#A855F7', // purple square
  '#FB923C', // orange diamond
] as const;
const TILE_COUNT = TILE_COLORS.length;

function drawRoundedSquarePath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  r: number
): void {
  const rad = Math.min(r, size / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + size, y, x + size, y + size, rad);
  ctx.arcTo(x + size, y + size, x, y + size, rad);
  ctx.arcTo(x, y + size, x, y, rad);
  ctx.arcTo(x, y, x + size, y, rad);
  ctx.closePath();
}

// Pure vector Canvas icons — guaranteed 100% visible on Android TV 11 WebView
// and all browsers with zero system emoji font dependency or blur overhead.
function drawTileIcon(ctx: CanvasRenderingContext2D, kind: number): void {
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  switch (kind) {
    case 0: {
      // Gold 5-point Star
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const angle = -Math.PI / 2 + (i * Math.PI) / 5;
        const radius = i % 2 === 0 ? 19 : 8.6;
        const px = Math.cos(angle) * radius;
        const py = Math.sin(angle) * radius + 1;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = '#FACC15';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#CA8A04';
      ctx.stroke();

      // Inner bright highlight
      ctx.beginPath();
      ctx.arc(-3.5, -3.5, 3, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(254, 249, 195, 0.78)';
      ctx.fill();
      break;
    }
    case 1: {
      // Cyan Faceted Gem
      ctx.beginPath();
      ctx.moveTo(-10, -14);
      ctx.lineTo(10, -14);
      ctx.lineTo(19, -3);
      ctx.lineTo(0, 17);
      ctx.lineTo(-19, -3);
      ctx.closePath();
      ctx.fillStyle = '#38BDF8';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#0284C7';
      ctx.stroke();

      // Top bright crown facet
      ctx.beginPath();
      ctx.moveTo(-10, -14);
      ctx.lineTo(10, -14);
      ctx.lineTo(14, -3);
      ctx.lineTo(-14, -3);
      ctx.closePath();
      ctx.fillStyle = 'rgba(224, 242, 254, 0.72)';
      ctx.fill();

      // Crisp inner facet lines
      ctx.beginPath();
      ctx.moveTo(-19, -3);
      ctx.lineTo(19, -3);
      ctx.moveTo(-7, -3);
      ctx.lineTo(0, 17);
      ctx.lineTo(7, -3);
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = 'rgba(224, 242, 254, 0.65)';
      ctx.stroke();
      break;
    }
    case 2: {
      // Red Heart
      ctx.beginPath();
      ctx.moveTo(0, 16);
      ctx.bezierCurveTo(-20, 4, -21, -15, -9, -15);
      ctx.bezierCurveTo(-3, -15, 0, -9.5, 0, -7);
      ctx.bezierCurveTo(0, -9.5, 3, -15, 9, -15);
      ctx.bezierCurveTo(21, -15, 20, 4, 0, 16);
      ctx.closePath();
      ctx.fillStyle = '#F43F5E';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#BE123C';
      ctx.stroke();

      // Glossy upper-left shine
      ctx.beginPath();
      ctx.arc(-8.2, -6.5, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 228, 230, 0.78)';
      ctx.fill();
      break;
    }
    case 3: {
      // Green Glossy Circle
      ctx.beginPath();
      ctx.arc(0, 0, 16.5, 0, Math.PI * 2);
      ctx.fillStyle = '#4ADE80';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#15803D';
      ctx.stroke();

      // Curved specular dot
      ctx.beginPath();
      ctx.arc(-5.5, -5.5, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(220, 252, 231, 0.78)';
      ctx.fill();
      break;
    }
    case 4: {
      // Purple Rounded Square
      drawRoundedSquarePath(ctx, -15, -15, 30, 7);
      ctx.fillStyle = '#A855F7';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#7E22CE';
      ctx.stroke();

      // Top-left inner gloss bar
      drawRoundedSquarePath(ctx, -10.5, -10.5, 21, 3.5);
      ctx.fillStyle = 'rgba(243, 232, 255, 0.25)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(-7.5, -7.5, 2.8, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(243, 232, 255, 0.72)';
      ctx.fill();
      break;
    }
    default: {
      // Orange Faceted Diamond
      ctx.beginPath();
      ctx.moveTo(0, -18.5);
      ctx.lineTo(17.5, 0);
      ctx.lineTo(0, 18.5);
      ctx.lineTo(-17.5, 0);
      ctx.closePath();
      ctx.fillStyle = '#FB923C';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#C2410C';
      ctx.stroke();

      // Upper facet highlight
      ctx.beginPath();
      ctx.moveTo(0, -13);
      ctx.lineTo(10, -1);
      ctx.lineTo(0, -4);
      ctx.lineTo(-10, -1);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255, 237, 213, 0.72)';
      ctx.fill();
      break;
    }
  }
}

// Animation timings (snappy, responsive, TV-friendly)
const SWAP_DURATION_MS = 145;
const EXPLODE_DURATION_MS = 260;
const FALL_DURATION_MS = 225;
const TARGET_FRAME_INTERVAL_MS = 1000 / 30; // 30fps cap for Android TV 11 / Chromecast
const MAX_FRAME_DELTA_MS = 100;
const NOTICE_DURATION_MS = 1600;
const PARTICLE_POOL_SIZE = 96;

const EMPTY_TILE = -1;

// Pre-render crisp vector icons once into offscreen 56x56 sprite canvases so every
// frame draws 64 icons with fast drawImage blits instead of 250+ Bezier calls.
function buildTileSprites(): HTMLCanvasElement[] | null {
  if (typeof document === 'undefined') return null;
  const sprites: HTMLCanvasElement[] = [];
  for (let kind = 0; kind < TILE_COUNT; kind++) {
    const off = document.createElement('canvas');
    off.width = CELL_PX;
    off.height = CELL_PX;
    const octx = off.getContext('2d');
    if (octx) {
      octx.translate(CELL_PX / 2, CELL_PX / 2);
      drawTileIcon(octx, kind);
    }
    sprites.push(off);
  }
  return sprites;
}

function randomTile(): number {
  return Math.floor(Math.random() * TILE_COUNT);
}

function createParticlePool(): BurstParticle[] {
  const pool: BurstParticle[] = [];
  for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
    pool.push({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      size: 3,
      color: '#FFFFFF',
      lifeMs: 0,
      maxLifeMs: 360,
    });
  }
  return pool;
}

function createEmptyGrid(): number[][] {
  const g: number[][] = [];
  for (let r = 0; r < GRID_SIZE; r++) {
    const row: number[] = [];
    for (let c = 0; c < GRID_SIZE; c++) {
      row.push(EMPTY_TILE);
    }
    g.push(row);
  }
  return g;
}

const ORTHO_DIRS: readonly [number, number][] = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];

function findMatches(grid: number[][]): MatchGroupInfo {
  const visited = new Uint8Array(GRID_SIZE * GRID_SIZE);
  const cells: CellPos[] = [];
  let bonus = 0;

  for (let r = 0; r < GRID_SIZE; r++) {
    for (let c = 0; c < GRID_SIZE; c++) {
      const startId = r * GRID_SIZE + c;
      if (visited[startId]) continue;
      const kind = grid[r][c];
      if (kind === EMPTY_TILE) {
        visited[startId] = 1;
        continue;
      }

      const comp: number[] = [startId];
      visited[startId] = 1;

      for (let i = 0; i < comp.length; i++) {
        const cur = comp[i];
        const cr = Math.floor(cur / GRID_SIZE);
        const cc = cur % GRID_SIZE;
        for (let d = 0; d < 4; d++) {
          const nr = cr + ORTHO_DIRS[d][0];
          const nc = cc + ORTHO_DIRS[d][1];
          if (nr < 0 || nr >= GRID_SIZE || nc < 0 || nc >= GRID_SIZE) continue;
          const nid = nr * GRID_SIZE + nc;
          if (!visited[nid] && grid[nr][nc] === kind) {
            visited[nid] = 1;
            comp.push(nid);
          }
        }
      }

      if (comp.length >= 3) {
        for (let i = 0; i < comp.length; i++) {
          const id = comp[i];
          cells.push({
            row: Math.floor(id / GRID_SIZE),
            col: id % GRID_SIZE,
          });
        }
        if (comp.length === 4) bonus += 20;
        else if (comp.length >= 5) bonus += 50 + (comp.length - 5) * 15;
      }
    }
  }

  return { cells, bonus };
}

function findFirstValidSwap(
  grid: number[][]
): { a: CellPos; b: CellPos } | null {
  const trySwap = (r1: number, c1: number, r2: number, c2: number): boolean => {
    if (grid[r1][c1] === grid[r2][c2]) return false;
    const tmp = grid[r1][c1];
    grid[r1][c1] = grid[r2][c2];
    grid[r2][c2] = tmp;
    const ok = findMatches(grid).cells.length > 0;
    grid[r2][c2] = grid[r1][c1];
    grid[r1][c1] = tmp;
    return ok;
  };

  for (let r = 0; r < GRID_SIZE; r++) {
    for (let c = 0; c < GRID_SIZE; c++) {
      if (c + 1 < GRID_SIZE && trySwap(r, c, r, c + 1)) {
        return { a: { row: r, col: c }, b: { row: r, col: c + 1 } };
      }
      if (r + 1 < GRID_SIZE && trySwap(r, c, r + 1, c)) {
        return { a: { row: r, col: c }, b: { row: r + 1, col: c } };
      }
    }
  }
  return null;
}

function hasAnyValidSwap(grid: number[][]): boolean {
  return findFirstValidSwap(grid) !== null;
}

function wouldFormClusterOfThree(
  grid: number[][],
  row: number,
  col: number,
  kind: number
): boolean {
  const seen = new Uint8Array(GRID_SIZE * GRID_SIZE);
  const queue: number[] = [];
  const startId = row * GRID_SIZE + col;
  seen[startId] = 1;

  for (let d = 0; d < 4; d++) {
    const nr = row + ORTHO_DIRS[d][0];
    const nc = col + ORTHO_DIRS[d][1];
    if (nr < 0 || nr >= GRID_SIZE || nc < 0 || nc >= GRID_SIZE) continue;
    if (grid[nr][nc] !== kind) continue;
    const nid = nr * GRID_SIZE + nc;
    if (!seen[nid]) {
      seen[nid] = 1;
      queue.push(nid);
    }
  }

  let count = 1;
  for (let i = 0; i < queue.length; i++) {
    count++;
    if (count >= 3) return true;
    const cur = queue[i];
    const cr = Math.floor(cur / GRID_SIZE);
    const cc = cur % GRID_SIZE;
    for (let d = 0; d < 4; d++) {
      const nr = cr + ORTHO_DIRS[d][0];
      const nc = cc + ORTHO_DIRS[d][1];
      if (nr < 0 || nr >= GRID_SIZE || nc < 0 || nc >= GRID_SIZE) continue;
      if (grid[nr][nc] !== kind) continue;
      const nid = nr * GRID_SIZE + nc;
      if (!seen[nid]) {
        seen[nid] = 1;
        queue.push(nid);
      }
    }
  }
  return false;
}

function generatePlayableGrid(): number[][] {
  for (let attempt = 0; attempt < 50; attempt++) {
    const grid = createEmptyGrid();
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        const candidates: number[] = [];
        for (let k = 0; k < TILE_COUNT; k++) {
          if (!wouldFormClusterOfThree(grid, r, c, k)) {
            candidates.push(k);
          }
        }
        grid[r][c] =
          candidates.length > 0
            ? candidates[Math.floor(Math.random() * candidates.length)]
            : randomTile();
      }
    }
    if (findMatches(grid).cells.length === 0 && hasAnyValidSwap(grid)) {
      return grid;
    }
  }
  // Fallback guaranteed playable board
  const fallback = createEmptyGrid();
  for (let r = 0; r < GRID_SIZE; r++) {
    for (let c = 0; c < GRID_SIZE; c++) {
      fallback[r][c] = (r * 2 + c) % TILE_COUNT;
    }
  }
  return fallback;
}

function easeOutCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  const inv = 1 - clamped;
  return 1 - inv * inv * inv;
}

function easeInOutQuad(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
}

export const EmojiMatchOverlay = forwardRef<
  EmojiMatchHandle,
  EmojiMatchOverlayProps
>(({ onBackToArcade, onScoreSaved }, ref) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const spriteCacheRef = useRef<HTMLCanvasElement[] | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const lastFrameMsRef = useRef<number>(0);
  const frameAccumMsRef = useRef<number>(0);
  const startLoopRef = useRef<() => void>(() => {});
  const isHiddenRef = useRef<boolean>(
    typeof document !== 'undefined' ? document.visibilityState === 'hidden' : false
  );

  // All mutable board & animation state stays inside refs
  const phaseRef = useRef<GamePhase>('READY');
  const isPausedRef = useRef<boolean>(false);
  const pauseFocusRef = useRef<number>(0);
  const gridRef = useRef<number[][]>(generatePlayableGrid());
  const animStateRef = useRef<BoardAnimState>('IDLE');
  const animElapsedMsRef = useRef<number>(0);
  const swapPairRef = useRef<{ a: CellPos; b: CellPos } | null>(null);
  const explodingCellsRef = useRef<CellPos[]>([]);
  const explodingSetRef = useRef<Set<number>>(new Set());
  const fallingAnimsRef = useRef<FallAnimation[]>([]);
  const fallingMapRef = useRef<Map<number, number>>(new Map());
  const particlesRef = useRef<BurstParticle[]>(createParticlePool());

  const cursorRef = useRef<CellPos>({ row: 3, col: 3 });
  const selectedRef = useRef<CellPos | null>(null);
  const scoreRef = useRef<number>(0);
  const movesLeftRef = useRef<number>(INITIAL_MOVES);
  const comboRef = useRef<number>(0);
  const noticeMsRef = useRef<number>(0);
  const noticeTextRef = useRef<string | null>(null);
  const pulseMsRef = useRef<number>(0);
  const idleMsRef = useRef<number>(0);
  const invalidStreakRef = useRef<number>(0);
  const hintPairRef = useRef<{ a: CellPos; b: CellPos } | null>(null);
  const hintShownThisRunRef = useRef<boolean>(false);

  const onBackToArcadeRef = useRef(onBackToArcade);
  onBackToArcadeRef.current = onBackToArcade;
  const onScoreSavedRef = useRef(onScoreSaved);
  onScoreSavedRef.current = onScoreSaved;

  // Lightweight React state synced only for HUD changes or phase transitions
  const [phase, setPhase] = useState<GamePhase>('READY');
  const [score, setScore] = useState<number>(0);
  const [movesLeft, setMovesLeft] = useState<number>(INITIAL_MOVES);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [record, setRecord] = useState<ArcadeGameRecord>(() =>
    getArcadeGameRecord('emoji-match')
  );
  const [recentNames, setRecentNames] = useState<string[]>(() =>
    getArcadeRecentNames()
  );
  const [lastRunScore, setLastRunScore] = useState<number | null>(null);
  const [lastRunNote, setLastRunNote] = useState<string | null>(null);
  const [playerName, setPlayerName] = useState<string>('');
  const [readyFocus, setReadyFocus] = useState<'start' | 'exit'>('start');
  const [playExitFocused, setPlayExitFocused] = useState<boolean>(false);
  const [nameFocus, setNameFocus] = useState<NameEntryFocus>({ kind: 'input' });
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [pauseFocus, setPauseFocus] = useState<number>(0);

  const highScore = record.highScore;
  const isNewTopPending = score > highScore;

  const recentNamesRef = useRef(recentNames);
  recentNamesRef.current = recentNames;
  const playerNameRef = useRef(playerName);
  playerNameRef.current = playerName;
  const readyFocusRef = useRef(readyFocus);
  readyFocusRef.current = readyFocus;
  const playExitFocusedRef = useRef(playExitFocused);
  playExitFocusedRef.current = playExitFocused;
  const nameFocusRef = useRef(nameFocus);
  nameFocusRef.current = nameFocus;
  const statusNoteCacheRef = useRef<string | null>(null);

  const pushNotice = useCallback((text: string) => {
    noticeTextRef.current = text;
    noticeMsRef.current = NOTICE_DURATION_MS;
    if (statusNoteCacheRef.current !== text) {
      statusNoteCacheRef.current = text;
      setStatusNote(text);
    }
  }, []);

  const spawnBurstAtCell = useCallback((row: number, col: number, kind: number) => {
    const pool = particlesRef.current;
    const cx = col * CELL_PX + CELL_PX / 2;
    const cy = row * CELL_PX + CELL_PX / 2;
    const color = TILE_COLORS[kind] ?? '#FFFFFF';
    let spawned = 0;
    for (let i = 0; i < pool.length && spawned < 6; i++) {
      const p = pool[i];
      if (p.active) continue;
      const angle = (Math.PI * 2 * spawned) / 6 + (Math.random() - 0.5) * 0.55;
      const speed = 58 + Math.random() * 72;
      p.active = true;
      p.x = cx;
      p.y = cy;
      p.vx = Math.cos(angle) * speed;
      p.vy = Math.sin(angle) * speed - 18;
      p.size = 3.2 + Math.random() * 2.2;
      p.color = spawned % 3 === 0 ? '#FFFFFF' : color;
      p.maxLifeMs = 280 + Math.random() * 140;
      p.lifeMs = p.maxLifeMs;
      spawned++;
    }
  }, []);

  const renderFrame = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (!spriteCacheRef.current) {
      spriteCacheRef.current = buildTileSprites();
    }
    const sprites = spriteCacheRef.current;

    // 1. Clean obsidian board surface
    ctx.fillStyle = '#07080A';
    ctx.fillRect(0, 0, BOARD_PX, BOARD_PX);

    // 2. Subtle checkerboard cells for effortless row/col reading
    ctx.fillStyle = 'rgba(255, 255, 255, 0.032)';
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = (r + 1) % 2; c < GRID_SIZE; c += 2) {
        ctx.fillRect(c * CELL_PX, r * CELL_PX, CELL_PX, CELL_PX);
      }
    }

    const grid = gridRef.current;
    const animState = animStateRef.current;
    const swap = swapPairRef.current;
    const explodingSet = explodingSetRef.current;
    const fallingMap = fallingMapRef.current;
    const pulse = 0.5 + 0.5 * Math.sin(pulseMsRef.current * 0.008);

    // Selected tile highlight cell background
    const sel = selectedRef.current;
    if (sel && phaseRef.current === 'PLAYING' && animState === 'IDLE') {
      ctx.fillStyle = `rgba(255, 255, 255, ${(0.1 + pulse * 0.07).toFixed(3)})`;
      ctx.fillRect(sel.col * CELL_PX + 2, sel.row * CELL_PX + 2, CELL_PX - 4, CELL_PX - 4);
    }

    // 3. Draw crisp vector tiles (always visible on every platform)

    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        const kind = grid[r][c];
        if (kind === EMPTY_TILE) continue;

        const key = r * GRID_SIZE + c;
        let drawX = c * CELL_PX + CELL_PX / 2;
        let drawY = r * CELL_PX + CELL_PX / 2;
        let scale = 1;
        let alpha = 1;

        if (sel && sel.row === r && sel.col === c && animState === 'IDLE') {
          scale = 1.12 + pulse * 0.04;
        }

        // Smooth swap / revert slide
        if (
          swap &&
          (animState === 'SWAPPING' || animState === 'REVERTING')
        ) {
          const tRaw = Math.min(1, animElapsedMsRef.current / SWAP_DURATION_MS);
          const t =
            animState === 'SWAPPING'
              ? easeInOutQuad(tRaw)
              : 1 - easeInOutQuad(tRaw);
          if (r === swap.a.row && c === swap.a.col) {
            drawX =
              (swap.a.col + (swap.b.col - swap.a.col) * t) * CELL_PX +
              CELL_PX / 2;
            drawY =
              (swap.a.row + (swap.b.row - swap.a.row) * t) * CELL_PX +
              CELL_PX / 2;
          } else if (r === swap.b.row && c === swap.b.col) {
            drawX =
              (swap.b.col + (swap.a.col - swap.b.col) * t) * CELL_PX +
              CELL_PX / 2;
            drawY =
              (swap.b.row + (swap.a.row - swap.b.row) * t) * CELL_PX +
              CELL_PX / 2;
          }
        }

        // Explosion flash + pop scale out
        if (animState === 'EXPLODING' && explodingSet.has(key)) {
          const t = Math.min(1, animElapsedMsRef.current / EXPLODE_DURATION_MS);
          if (t < 0.35) {
            scale = 1 + (t / 0.35) * 0.34;
          } else {
            const shrink = (t - 0.35) / 0.65;
            scale = 1.34 * (1 - shrink);
            alpha = 1 - shrink;
          }
          // Subtle radial pop ring behind matched icon
          ctx.save();
          ctx.strokeStyle = `rgba(255, 255, 255, ${((1 - t) * 0.65).toFixed(3)})`;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(drawX, drawY, 8 + t * 22, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        // Gravity fall interpolation
        if (animState === 'FALLING') {
          const fromRow = fallingMap.get(key);
          if (fromRow !== undefined) {
            const t = easeOutCubic(animElapsedMsRef.current / FALL_DURATION_MS);
            const currRow = fromRow + (r - fromRow) * t;
            drawY = currRow * CELL_PX + CELL_PX / 2;
          }
        }

        if (alpha <= 0.02 || scale <= 0.02) continue;
        const sprite = sprites ? sprites[kind] : null;
        if (sprite) {
          if (alpha === 1 && scale === 1) {
            ctx.drawImage(sprite, drawX - CELL_PX / 2, drawY - CELL_PX / 2);
          } else {
            const drawSize = CELL_PX * scale;
            ctx.globalAlpha = alpha;
            ctx.drawImage(
              sprite,
              drawX - drawSize / 2,
              drawY - drawSize / 2,
              drawSize,
              drawSize
            );
            ctx.globalAlpha = 1;
          }
        } else {
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.translate(drawX, drawY);
          ctx.scale(scale, scale);
          drawTileIcon(ctx, kind);
          ctx.restore();
        }
      }
    }

    // 4. Crisp explosion burst particles
    const pool = particlesRef.current;
    for (let i = 0; i < pool.length; i++) {
      const p = pool[i];
      if (!p.active) continue;
      const a = Math.max(0, p.lifeMs / p.maxLifeMs);
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size * 0.5, p.y - p.size * 0.5, p.size, p.size);
    }
    ctx.globalAlpha = 1;

    // 5. Hint outline, reject flash, D-pad focus cursor & selected lock outline
    if (phaseRef.current === 'PLAYING') {
      // Subtle coral reject outline when an invalid swap bounces back
      if (animState === 'REVERTING' && swap) {
        const rejectAlpha =
          0.35 +
          0.55 * (1 - Math.min(1, animElapsedMsRef.current / SWAP_DURATION_MS));
        ctx.save();
        ctx.strokeStyle = `rgba(244, 63, 94, ${rejectAlpha.toFixed(3)})`;
        ctx.lineWidth = 2.6;
        ctx.strokeRect(
          swap.a.col * CELL_PX + 2,
          swap.a.row * CELL_PX + 2,
          CELL_PX - 4,
          CELL_PX - 4
        );
        ctx.strokeRect(
          swap.b.col * CELL_PX + 2,
          swap.b.row * CELL_PX + 2,
          CELL_PX - 4,
          CELL_PX - 4
        );
        ctx.restore();
      }

      // Gentle pulsing golden outline around a guaranteed valid swap pair (no setLineDash)
      const hint = hintPairRef.current;
      if (hint && animState === 'IDLE') {
        ctx.strokeStyle = `rgba(250, 204, 21, ${(0.38 + pulse * 0.45).toFixed(3)})`;
        ctx.lineWidth = 2.2;
        ctx.strokeRect(
          hint.a.col * CELL_PX + 4.5,
          hint.a.row * CELL_PX + 4.5,
          CELL_PX - 9,
          CELL_PX - 9
        );
        ctx.strokeRect(
          hint.b.col * CELL_PX + 4.5,
          hint.b.row * CELL_PX + 4.5,
          CELL_PX - 9,
          CELL_PX - 9
        );
      }

      if (sel && animState === 'IDLE') {
        ctx.strokeStyle = `rgba(255, 255, 255, ${(0.82 + pulse * 0.18).toFixed(3)})`;
        ctx.lineWidth = 3;
        ctx.strokeRect(
          sel.col * CELL_PX + 2.5,
          sel.row * CELL_PX + 2.5,
          CELL_PX - 5,
          CELL_PX - 5
        );
      } else if (!playExitFocusedRef.current) {
        const cur = cursorRef.current;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
        ctx.lineWidth = 2.2;
        ctx.strokeRect(
          cur.col * CELL_PX + 3,
          cur.row * CELL_PX + 3,
          CELL_PX - 6,
          CELL_PX - 6
        );
      }
    }

    // 6. Clean outer board border
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(0.75, 0.75, BOARD_PX - 1.5, BOARD_PX - 1.5);
  }, []);

  const clearParticles = useCallback(() => {
    const pool = particlesRef.current;
    for (let i = 0; i < pool.length; i++) {
      pool[i].active = false;
    }
  }, []);

  const resetGame = useCallback(
    (nextPhase: GamePhase) => {
      gridRef.current = generatePlayableGrid();
      animStateRef.current = 'IDLE';
      animElapsedMsRef.current = 0;
      swapPairRef.current = null;
      explodingCellsRef.current = [];
      explodingSetRef.current.clear();
      fallingAnimsRef.current = [];
      fallingMapRef.current.clear();
      clearParticles();
      cursorRef.current = { row: 3, col: 3 };
      selectedRef.current = null;
      scoreRef.current = 0;
      movesLeftRef.current = INITIAL_MOVES;
      comboRef.current = 0;
      noticeMsRef.current = 0;
      noticeTextRef.current = null;
      statusNoteCacheRef.current = null;
      idleMsRef.current = 0;
      invalidStreakRef.current = 0;
      hintPairRef.current = null;
      hintShownThisRunRef.current = false;
      playExitFocusedRef.current = false;
      setPlayExitFocused(false);
      phaseRef.current = nextPhase;
      setPhase(nextPhase);
      setScore(0);
      setMovesLeft(INITIAL_MOVES);
      setStatusNote(null);
      renderFrame();
    },
    [clearParticles, renderFrame]
  );

  const blurNameInputClean = useCallback(() => {
    const el = nameInputRef.current;
    if (!el) return;
    armTextInputBorderOnly(el);
    if (document.activeElement === el) {
      el.blur();
    }
  }, []);

  const startRun = useCallback(() => {
    blurNameInputClean();
    setLastRunNote(null);
    resetGame('PLAYING');
    startLoopRef.current();
  }, [blurNameInputClean, resetGame]);

  const enterNameEntry = useCallback((finalScore: number) => {
    selectedRef.current = null;
    phaseRef.current = 'NAME_ENTRY';
    const names = getArcadeRecentNames();
    setRecentNames(names);
    recentNamesRef.current = names;
    setPlayerName('');
    playerNameRef.current = '';
    setLastRunScore(finalScore);
    setNameFocus(
      names.length > 0 ? { kind: 'quick', index: 0 } : { kind: 'input' }
    );
    setPhase('NAME_ENTRY');
  }, []);

  const commitScoreWithName = useCallback(
    (rawName: string) => {
      const finalScore = scoreRef.current;
      const cleanName = sanitizePlayerName(rawName) || 'Player';
      blurNameInputClean();
      const result = recordArcadeScore('emoji-match', cleanName, finalScore);
      setRecord(result.record);
      setRecentNames(result.recentNames);
      recentNamesRef.current = result.recentNames;
      setLastRunScore(finalScore);
      setLastRunNote(
        result.isNewTopScore
          ? `Saved · New #1 by ${cleanName}`
          : `Saved as ${cleanName}`
      );
      setReadyFocus('start');
      resetGame('READY');
      onScoreSavedRef.current?.(result.record);
    },
    [blurNameInputClean, resetGame]
  );

  const skipScoreRecording = useCallback(() => {
    const finalScore = scoreRef.current;
    blurNameInputClean();
    setLastRunScore(finalScore);
    setLastRunNote('Skipped · Not added to leaderboard');
    setReadyFocus('start');
    resetGame('READY');
  }, [blurNameInputClean, resetGame]);

  const beginExplode = useCallback(
    (match: MatchGroupInfo) => {
      comboRef.current += 1;
      const combo = comboRef.current;
      const points = (match.cells.length * 10 + match.bonus) * combo;
      scoreRef.current += points;
      setScore(scoreRef.current);

      if (combo >= 2) {
        pushNotice(`Combo ×${combo}`);
      } else if (match.cells.length >= 4) {
        pushNotice(`+${points}`);
      }

      const grid = gridRef.current;
      explodingCellsRef.current = match.cells;
      const set = explodingSetRef.current;
      set.clear();
      for (let i = 0; i < match.cells.length; i++) {
        const cell = match.cells[i];
        set.add(cell.row * GRID_SIZE + cell.col);
        const kind = grid[cell.row][cell.col];
        if (kind !== EMPTY_TILE) {
          spawnBurstAtCell(cell.row, cell.col, kind);
        }
      }

      animStateRef.current = 'EXPLODING';
      animElapsedMsRef.current = 0;
    },
    [pushNotice, spawnBurstAtCell]
  );

  const beginFall = useCallback(() => {
    const grid = gridRef.current;
    const cells = explodingCellsRef.current;
    for (let i = 0; i < cells.length; i++) {
      grid[cells[i].row][cells[i].col] = EMPTY_TILE;
    }
    explodingCellsRef.current = [];
    explodingSetRef.current.clear();

    const falls: FallAnimation[] = [];
    const fallMap = fallingMapRef.current;
    fallMap.clear();

    for (let c = 0; c < GRID_SIZE; c++) {
      let writeRow = GRID_SIZE - 1;
      for (let r = GRID_SIZE - 1; r >= 0; r--) {
        if (grid[r][c] !== EMPTY_TILE) {
          const kind = grid[r][c];
          if (r !== writeRow) {
            grid[writeRow][c] = kind;
            grid[r][c] = EMPTY_TILE;
            falls.push({ row: writeRow, col: c, fromRow: r, kind });
            fallMap.set(writeRow * GRID_SIZE + c, r);
          }
          writeRow--;
        }
      }
      // Spawn new random emojis falling smoothly from above row 0
      let spawnOffset = 1;
      for (let r = writeRow; r >= 0; r--) {
        const kind = randomTile();
        grid[r][c] = kind;
        const fromRow = -spawnOffset;
        falls.push({ row: r, col: c, fromRow, kind });
        fallMap.set(r * GRID_SIZE + c, fromRow);
        spawnOffset++;
      }
    }

    fallingAnimsRef.current = falls;
    animStateRef.current = 'FALLING';
    animElapsedMsRef.current = 0;
  }, []);

  const attemptSwap = useCallback((a: CellPos, b: CellPos) => {
    if (phaseRef.current !== 'PLAYING' || animStateRef.current !== 'IDLE') {
      return;
    }
    if (
      b.row < 0 ||
      b.row >= GRID_SIZE ||
      b.col < 0 ||
      b.col >= GRID_SIZE ||
      Math.abs(a.row - b.row) + Math.abs(a.col - b.col) !== 1
    ) {
      return;
    }
    selectedRef.current = null;
    cursorRef.current = { row: b.row, col: b.col };
    swapPairRef.current = { a: { ...a }, b: { ...b } };
    animStateRef.current = 'SWAPPING';
    animElapsedMsRef.current = 0;
  }, []);

  const exitGame = useCallback(() => {
    isPausedRef.current = false;
    setIsPaused(false);
    blurNameInputClean();
    onBackToArcadeRef.current();
  }, [blurNameInputClean]);

  const openPause = useCallback(() => {
    if (phaseRef.current !== 'PLAYING') return;
    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    pauseFocusRef.current = 0;
    setPauseFocus(0);
    isPausedRef.current = true;
    setIsPaused(true);
  }, []);

  const closePause = useCallback(() => {
    if (!isPausedRef.current) return;
    isPausedRef.current = false;
    setIsPaused(false);
    lastFrameMsRef.current = performance.now();
    frameAccumMsRef.current = 0;
    startLoopRef.current();
  }, []);

  const handlePauseSelect = useCallback(
    (id: PauseMenuOption['id']) => {
      if (id === 'continue') {
        closePause();
      } else if (id === 'restart') {
        isPausedRef.current = false;
        setIsPaused(false);
        startRun();
      } else if (id === 'exit') {
        exitGame();
      }
    },
    [closePause, startRun, exitGame]
  );

  const handleDirection = useCallback(
    (dir: EmojiMatchDirection) => {
      if (isPausedRef.current) {
        if (dir === 'up' || dir === 'left') {
          const next = (pauseFocusRef.current - 1 + PAUSE_OPTIONS.length) % PAUSE_OPTIONS.length;
          pauseFocusRef.current = next;
          setPauseFocus(next);
        } else if (dir === 'down' || dir === 'right') {
          const next = (pauseFocusRef.current + 1) % PAUSE_OPTIONS.length;
          pauseFocusRef.current = next;
          setPauseFocus(next);
        }
        return;
      }

      const currentPhase = phaseRef.current;

      if (currentPhase === 'PLAYING') {
        if (animStateRef.current !== 'IDLE') return;
        const dr = dir === 'up' ? -1 : dir === 'down' ? 1 : 0;
        const dc = dir === 'left' ? -1 : dir === 'right' ? 1 : 0;

        if (playExitFocusedRef.current) {
          if (dir === 'up') {
            playExitFocusedRef.current = false;
            setPlayExitFocused(false);
          }
          return;
        }

        if (selectedRef.current) {
          const from = selectedRef.current;
          const target: CellPos = { row: from.row + dr, col: from.col + dc };
          if (
            target.row >= 0 &&
            target.row < GRID_SIZE &&
            target.col >= 0 &&
            target.col < GRID_SIZE
          ) {
            attemptSwap(from, target);
          } else {
            selectedRef.current = null;
          }
          return;
        }

        if (dir === 'down' && cursorRef.current.row === GRID_SIZE - 1) {
          playExitFocusedRef.current = true;
          setPlayExitFocused(true);
          return;
        }

        cursorRef.current = {
          row: Math.max(0, Math.min(GRID_SIZE - 1, cursorRef.current.row + dr)),
          col: Math.max(0, Math.min(GRID_SIZE - 1, cursorRef.current.col + dc)),
        };
        return;
      }

      if (currentPhase === 'READY') {
        if (dir === 'up' || dir === 'down' || dir === 'left' || dir === 'right') {
          setReadyFocus((prev) => (prev === 'start' ? 'exit' : 'start'));
        }
        return;
      }

      if (currentPhase === 'NAME_ENTRY') {
        const names = recentNamesRef.current;
        const current = nameFocusRef.current;
        const hasQuick = names.length > 0;

        if (current.kind === 'quick') {
          if (dir === 'left' && current.index > 0) {
            setNameFocus({ kind: 'quick', index: current.index - 1 });
          } else if (dir === 'right' && current.index < names.length - 1) {
            setNameFocus({ kind: 'quick', index: current.index + 1 });
          } else if (dir === 'down') {
            setNameFocus({ kind: 'input' });
          }
          return;
        }

        if (current.kind === 'input') {
          if (dir === 'up' && hasQuick) {
            setNameFocus({ kind: 'quick', index: 0 });
          } else if (dir === 'down' || dir === 'right') {
            setNameFocus({ kind: 'save' });
          }
          return;
        }

        if (current.kind === 'save') {
          if (dir === 'up' || dir === 'left') {
            setNameFocus({ kind: 'input' });
          } else if (dir === 'right') {
            setNameFocus({ kind: 'skip' });
          } else if (dir === 'down') {
            setNameFocus({ kind: 'exit' });
          }
          return;
        }

        if (current.kind === 'skip') {
          if (dir === 'up') {
            setNameFocus({ kind: 'input' });
          } else if (dir === 'left') {
            setNameFocus({ kind: 'save' });
          } else if (dir === 'down' || dir === 'right') {
            setNameFocus({ kind: 'exit' });
          }
          return;
        }

        if (current.kind === 'exit') {
          if (dir === 'up' || dir === 'left') {
            setNameFocus({ kind: 'skip' });
          }
        }
      }
    },
    [attemptSwap]
  );

  const handleConfirm = useCallback(() => {
    if (isPausedRef.current) {
      const option = PAUSE_OPTIONS[pauseFocusRef.current];
      if (option) handlePauseSelect(option.id);
      return;
    }

    const currentPhase = phaseRef.current;

    if (currentPhase === 'READY') {
      if (readyFocusRef.current === 'exit') {
        exitGame();
      } else {
        startRun();
      }
      return;
    }

    if (currentPhase === 'PLAYING') {
      if (playExitFocusedRef.current) {
        exitGame();
        return;
      }
      if (animStateRef.current !== 'IDLE') return;
      const cur = cursorRef.current;
      const sel = selectedRef.current;
      if (sel && sel.row === cur.row && sel.col === cur.col) {
        selectedRef.current = null;
      } else {
        selectedRef.current = { row: cur.row, col: cur.col };
      }
      return;
    }

    if (currentPhase === 'NAME_ENTRY') {
      const current = nameFocusRef.current;
      if (current.kind === 'quick') {
        const chosen = recentNamesRef.current[current.index];
        if (chosen) commitScoreWithName(chosen);
      } else if (current.kind === 'input') {
        if (nameInputRef.current) {
          activateTextInputEdit(nameInputRef.current);
        }
      } else if (current.kind === 'save') {
        commitScoreWithName(playerNameRef.current);
      } else if (current.kind === 'skip') {
        skipScoreRecording();
      } else if (current.kind === 'exit') {
        exitGame();
      }
    }
  }, [startRun, exitGame, commitScoreWithName, skipScoreRecording, handlePauseSelect]);

  const handleBack = useCallback(() => {
    const el = nameInputRef.current;
    if (el && isActivelyEditingTextElement(el)) {
      armTextInputBorderOnly(el);
      el.blur();
      return;
    }
    if (isPausedRef.current) {
      closePause();
      return;
    }
    if (phaseRef.current === 'PLAYING') {
      openPause();
      return;
    }
  }, [closePause, openPause]);

  const handleCanvasClick = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      if (
        isPausedRef.current ||
        phaseRef.current !== 'PLAYING' ||
        animStateRef.current !== 'IDLE'
      ) {
        return;
      }
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const relX = (e.clientX - rect.left) / rect.width;
      const relY = (e.clientY - rect.top) / rect.height;
      const col = Math.floor(relX * GRID_SIZE);
      const row = Math.floor(relY * GRID_SIZE);
      if (row < 0 || row >= GRID_SIZE || col < 0 || col >= GRID_SIZE) return;

      playExitFocusedRef.current = false;
      setPlayExitFocused(false);
      cursorRef.current = { row, col };
      const sel = selectedRef.current;
      if (!sel) {
        selectedRef.current = { row, col };
      } else if (sel.row === row && sel.col === col) {
        selectedRef.current = null;
      } else if (Math.abs(sel.row - row) + Math.abs(sel.col - col) === 1) {
        attemptSwap(sel, { row, col });
      } else {
        selectedRef.current = { row, col };
      }
    },
    [attemptSwap]
  );

  const handleHome = useCallback((): boolean => {
    const el = nameInputRef.current;
    if (el && isActivelyEditingTextElement(el)) {
      armTextInputBorderOnly(el);
      el.blur();
      return true;
    }
    if (isPausedRef.current) {
      return true;
    }
    if (phaseRef.current === 'PLAYING') {
      openPause();
      return true;
    }
    return false;
  }, [openPause]);

  useImperativeHandle(
    ref,
    () => ({
      handleDirection,
      handleConfirm,
      handleBack,
      handleHome,
    }),
    [handleDirection, handleConfirm, handleBack, handleHome]
  );

  // Sync visual DOM focus when navigating name input inside NAME_ENTRY
  useEffect(() => {
    if (phase !== 'NAME_ENTRY') return;
    const el = nameInputRef.current;
    if (!el) return;
    if (nameFocus.kind === 'input') {
      if (document.activeElement !== el) {
        armTextInputBorderOnly(el);
        el.focus({ preventScroll: true });
      }
    } else if (document.activeElement === el) {
      armTextInputBorderOnly(el);
      el.blur();
    }
  }, [phase, nameFocus]);

  // Capped 30fps rAF loop for swap/explode/fall animations & watchdog safety
  useEffect(() => {
    resetGame('READY');
    lastFrameMsRef.current = performance.now();
    frameAccumMsRef.current = 0;

    const stepSimulation = (deltaMs: number) => {
      pulseMsRef.current += deltaMs;

      // Update inline status note timer
      if (noticeMsRef.current > 0) {
        noticeMsRef.current = Math.max(0, noticeMsRef.current - deltaMs);
        if (noticeMsRef.current === 0 && statusNoteCacheRef.current !== null) {
          noticeTextRef.current = null;
          statusNoteCacheRef.current = null;
          setStatusNote(null);
        }
      }

      // Advance burst particles
      const pool = particlesRef.current;
      const dtSec = deltaMs / 1000;
      for (let i = 0; i < pool.length; i++) {
        const p = pool[i];
        if (!p.active) continue;
        p.lifeMs -= deltaMs;
        if (p.lifeMs <= 0) {
          p.active = false;
          continue;
        }
        p.x += p.vx * dtSec;
        p.y += p.vy * dtSec;
        p.vy += 190 * dtSec;
      }

      // Advance board animation state machine
      if (phaseRef.current === 'PLAYING') {
        const state = animStateRef.current;
        if (state === 'IDLE') {
          if (!hintPairRef.current && !hintShownThisRunRef.current) {
            idleMsRef.current += deltaMs;
            if (idleMsRef.current >= 4200) {
              const found = findFirstValidSwap(gridRef.current);
              if (found) {
                hintPairRef.current = found;
                hintShownThisRunRef.current = true;
              }
            }
          }
        } else if (state === 'SWAPPING') {
          animElapsedMsRef.current += deltaMs;
          if (animElapsedMsRef.current >= SWAP_DURATION_MS) {
            const pair = swapPairRef.current;
            if (!pair) {
              animStateRef.current = 'IDLE';
            } else {
              const grid = gridRef.current;
              const tmp = grid[pair.a.row][pair.a.col];
              grid[pair.a.row][pair.a.col] = grid[pair.b.row][pair.b.col];
              grid[pair.b.row][pair.b.col] = tmp;

              const match = findMatches(grid);
              if (match.cells.length > 0) {
                movesLeftRef.current = Math.max(0, movesLeftRef.current - 1);
                setMovesLeft(movesLeftRef.current);
                comboRef.current = 0;
                idleMsRef.current = 0;
                invalidStreakRef.current = 0;
                hintPairRef.current = null;
                swapPairRef.current = null;
                beginExplode(match);
              } else {
                // Revert invalid swap back without spending a move
                grid[pair.b.row][pair.b.col] = grid[pair.a.row][pair.a.col];
                grid[pair.a.row][pair.a.col] = tmp;
                cursorRef.current = { row: pair.a.row, col: pair.a.col };
                invalidStreakRef.current += 1;
                pushNotice('No match');
                if (
                  invalidStreakRef.current >= 2 &&
                  !hintShownThisRunRef.current &&
                  !hintPairRef.current
                ) {
                  const found = findFirstValidSwap(grid);
                  if (found) {
                    hintPairRef.current = found;
                    hintShownThisRunRef.current = true;
                  }
                }
                animStateRef.current = 'REVERTING';
                animElapsedMsRef.current = 0;
              }
            }
          }
        } else if (state === 'REVERTING') {
          animElapsedMsRef.current += deltaMs;
          if (animElapsedMsRef.current >= SWAP_DURATION_MS) {
            swapPairRef.current = null;
            animStateRef.current = 'IDLE';
            animElapsedMsRef.current = 0;
          }
        } else if (state === 'EXPLODING') {
          animElapsedMsRef.current += deltaMs;
          if (animElapsedMsRef.current >= EXPLODE_DURATION_MS) {
            beginFall();
          }
        } else if (state === 'FALLING') {
          animElapsedMsRef.current += deltaMs;
          if (animElapsedMsRef.current >= FALL_DURATION_MS) {
            fallingAnimsRef.current = [];
            fallingMapRef.current.clear();
            const cascade = findMatches(gridRef.current);
            if (cascade.cells.length > 0) {
              beginExplode(cascade);
            } else if (movesLeftRef.current <= 0) {
              animStateRef.current = 'IDLE';
              enterNameEntry(scoreRef.current);
            } else {
              if (!hasAnyValidSwap(gridRef.current)) {
                gridRef.current = generatePlayableGrid();
                pushNotice('Shuffled');
              }
              idleMsRef.current = 0;
              hintPairRef.current = null;
              animStateRef.current = 'IDLE';
              animElapsedMsRef.current = 0;
            }
          }
        }
      }
    };

    const stopLoop = () => {
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };

    const tick = (nowMs: number) => {
      rafIdRef.current = null;
      if (isHiddenRef.current || isPausedRef.current) {
        return;
      }
      const rawDelta = nowMs - lastFrameMsRef.current;
      lastFrameMsRef.current = nowMs;

      const clampedMs = rawDelta > 0 ? Math.min(rawDelta, MAX_FRAME_DELTA_MS) : 0;
      frameAccumMsRef.current += clampedMs;
      if (frameAccumMsRef.current >= TARGET_FRAME_INTERVAL_MS) {
        const stepMs = Math.min(frameAccumMsRef.current, MAX_FRAME_DELTA_MS);
        frameAccumMsRef.current = 0;
        try {
          stepSimulation(stepMs);
          renderFrame();
        } catch {
          // Keep animation loop alive and recover safely on transient WebView faults
          swapPairRef.current = null;
          animStateRef.current = 'IDLE';
          animElapsedMsRef.current = 0;
        }
      }

      if (!isHiddenRef.current && !isPausedRef.current) {
        rafIdRef.current = window.requestAnimationFrame(tick);
      }
    };

    const startLoop = () => {
      if (isHiddenRef.current || isPausedRef.current) return;
      if (rafIdRef.current !== null) return;
      lastFrameMsRef.current = performance.now();
      frameAccumMsRef.current = 0;
      rafIdRef.current = window.requestAnimationFrame(tick);
    };
    startLoopRef.current = startLoop;

    const suspendForBackground = () => {
      isHiddenRef.current = true;
      stopLoop();
      openPause();
    };

    const resumeFromForeground = () => {
      isHiddenRef.current = document.visibilityState === 'hidden';
      if (isHiddenRef.current) {
        stopLoop();
        openPause();
      } else if (!isPausedRef.current) {
        startLoop();
      }
    };

    document.addEventListener('visibilitychange', resumeFromForeground);
    window.addEventListener('pagehide', suspendForBackground);
    window.addEventListener('pageshow', resumeFromForeground);
    window.addEventListener('tv-app-background', suspendForBackground);
    window.addEventListener('tv-app-foreground', resumeFromForeground);
    startLoop();

    return () => {
      startLoopRef.current = () => {};
      document.removeEventListener('visibilitychange', resumeFromForeground);
      window.removeEventListener('pagehide', suspendForBackground);
      window.removeEventListener('pageshow', resumeFromForeground);
      window.removeEventListener('tv-app-background', suspendForBackground);
      window.removeEventListener('tv-app-foreground', resumeFromForeground);
      stopLoop();
      releaseCanvasArrayRef(spriteCacheRef);
      releaseCanvasRef(canvasRef);
      nameInputRef.current = null;
      gridRef.current = [];
      explodingCellsRef.current = [];
      explodingSetRef.current.clear();
      fallingAnimsRef.current = [];
      fallingMapRef.current.clear();
      particlesRef.current = [];
      swapPairRef.current = null;
      hintPairRef.current = null;
      noticeTextRef.current = null;
      statusNoteCacheRef.current = null;
    };
  }, [
    resetGame,
    renderFrame,
    beginExplode,
    beginFall,
    enterNameEntry,
    openPause,
    pushNotice,
  ]);

  return (
    <div className="tv-surface relative flex w-full max-w-[760px] flex-col gap-4 rounded-3xl border border-white/15 bg-[#0A0D13]/96 p-5 text-white shadow-2xl sm:p-6">
      {/* Header HUD (zero pills) */}
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div className="flex items-baseline gap-3">
          <h2 className="font-display text-lg font-medium tracking-tight text-white sm:text-xl">
            Emoji Match
          </h2>
          <span className="text-xs text-white/60 tabular-nums sm:text-sm">
            Moves <strong className="ml-0.5 font-medium text-white">{movesLeft}</strong>
          </span>
          {statusNote && (
            <span className="text-xs font-medium text-white/85 sm:text-sm">
              {statusNote}
            </span>
          )}
        </div>

        <div className="flex items-baseline gap-5 text-sm tabular-nums">
          <span className="text-white/60">
            Score{' '}
            <strong className="ml-1 font-medium text-white">{score}</strong>
          </span>
          <span className="text-white/60">
            Best{' '}
            <strong className="ml-1 font-medium text-white">{highScore}</strong>
            {record.highScoreName && highScore > 0 && (
              <span className="ml-1.5 text-white/50">
                · {record.highScoreName}
              </span>
            )}
          </span>
        </div>
      </div>

      {/* Arena container (wide for overlays, centered big square canvas for gameplay) */}
      <div className="relative flex h-[340px] w-full items-center justify-center overflow-hidden rounded-2xl border border-white/15 bg-[#07080A] sm:h-[420px]">
        <canvas
          ref={canvasRef}
          width={BOARD_PX}
          height={BOARD_PX}
          onClick={handleCanvasClick}
          className="block h-full max-h-full w-auto max-w-full cursor-pointer"
        />

        {/* READY (Start) Screen with Full Leaderboard */}
        {phase === 'READY' && (
          <div className="absolute inset-0 flex flex-col justify-between gap-3 bg-[#07080A]/76 p-4 sm:flex-row sm:items-stretch sm:gap-5 sm:p-5">
            <div className="flex flex-1 flex-col justify-center gap-3">
              <div>
                <p className="font-display text-2xl font-light tracking-tight text-white sm:text-3xl">
                  Emoji Match
                </p>
                <p className="mt-1 text-xs text-white/65 sm:text-sm">
                  OK to select · D-pad to connect 3+ matching icons
                </p>
                <p className="mt-1 text-xs text-white/45 sm:text-sm">
                  {INITIAL_MOVES} valid moves · Chain cascades multiply points
                </p>
                {lastRunScore !== null && (
                  <p className="mt-2 text-xs text-white/80 tabular-nums sm:text-sm">
                    Last run: {lastRunScore}
                    {lastRunNote ? ` · ${lastRunNote}` : ''}
                  </p>
                )}
              </div>

              <button
                type="button"
                tabIndex={-1}
                onClick={startRun}
                className={`min-h-[44px] w-full max-w-[200px] rounded-xl border px-5 text-sm font-medium transition-colors focus-visible:outline-none ${
                  readyFocus === 'start'
                    ? 'border-white/85 bg-white/20 text-white'
                    : 'border-white/25 bg-white/10 text-white/80 hover:bg-white/18'
                }`}
              >
                Start
              </button>
            </div>

            <div className="flex min-h-0 w-full flex-col border-t border-white/12 pt-3 sm:w-[270px] sm:border-t-0 sm:border-l sm:pt-0 sm:pl-5">
              <div className="mb-2 flex items-baseline justify-between">
                <span className="text-xs font-medium tracking-wide text-white/75 uppercase">
                  Leaderboard
                </span>
                <span className="text-xs text-white/45 tabular-nums">
                  Top {record.leaderboard.length}
                </span>
              </div>

              {record.leaderboard.length === 0 ? (
                <p className="py-4 text-xs text-white/45 sm:text-sm">
                  No scores saved yet.
                </p>
              ) : (
                <ol className="no-scrollbar flex-1 divide-y divide-white/8 overflow-y-auto pr-1">
                  {record.leaderboard.map((entry, idx) => (
                    <li
                      key={`${entry.playedAt}-${idx}`}
                      className="flex items-center justify-between gap-3 py-1.5 text-xs tabular-nums sm:text-sm"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          className={`w-5 shrink-0 text-right ${
                            idx === 0
                              ? 'font-semibold text-white'
                              : 'text-white/45'
                          }`}
                        >
                          {idx + 1}.
                        </span>
                        <span
                          className={`truncate ${
                            idx === 0
                              ? 'font-medium text-white'
                              : 'text-white/80'
                          }`}
                        >
                          {entry.name}
                        </span>
                      </div>
                      <span
                        className={`shrink-0 font-medium ${
                          idx === 0 ? 'text-white' : 'text-white/70'
                        }`}
                      >
                        {entry.score}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        )}

        {/* NAME_ENTRY Screen (TV-safe end-of-run prompt with Skip) */}
        {phase === 'NAME_ENTRY' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3.5 overflow-y-auto bg-[#07080A]/88 px-5 py-4">
            <div className="text-center">
              <p className="font-display text-xl font-light tracking-tight text-white sm:text-2xl">
                Out of Moves · <span className="tabular-nums">{score}</span>
              </p>
              <p className="mt-0.5 text-xs text-white/65 sm:text-sm">
                {isNewTopPending && score > 0
                  ? 'New #1 score! Pick or enter a name to save.'
                  : 'Enter a name, quick-select one, or skip.'}
              </p>
            </div>

            {recentNames.length > 0 && (
              <div className="flex max-w-full flex-wrap items-center justify-center gap-2">
                {recentNames.map((name, idx) => {
                  const isFocused =
                    nameFocus.kind === 'quick' && nameFocus.index === idx;
                  return (
                    <button
                      key={name}
                      type="button"
                      tabIndex={-1}
                      onFocus={() => setNameFocus({ kind: 'quick', index: idx })}
                      onClick={() => commitScoreWithName(name)}
                      className={`min-h-[44px] rounded-xl border px-4 text-xs font-medium transition-colors sm:text-sm ${
                        isFocused
                          ? 'border-white/90 bg-white/24 text-white'
                          : 'border-white/18 bg-white/8 text-white/85 hover:bg-white/16'
                      }`}
                    >
                      {name}
                    </button>
                  );
                })}
              </div>
            )}

            <form
              className="flex w-full max-w-md flex-wrap items-center justify-center gap-2.5"
              onSubmit={(e) => {
                e.preventDefault();
                const inputEl = nameInputRef.current;
                if (inputEl?.dataset.tvActivating === 'true') {
                  return;
                }
                commitScoreWithName(playerNameRef.current);
              }}
            >
              <input
                ref={nameInputRef}
                type="text"
                maxLength={MAX_PLAYER_NAME_LENGTH}
                value={playerName}
                readOnly={shouldUseReadOnlyNavigationGuard()}
                placeholder="Enter name"
                aria-label="Player name for leaderboard"
                onPointerDown={(e) => unlockTextInputOnPointerDown(e.currentTarget)}
                onFocus={() => setNameFocus({ kind: 'input' })}
                onChange={(e) => {
                  playerNameRef.current = e.target.value;
                  setPlayerName(e.target.value);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.stopPropagation();
                    if (
                      e.repeat ||
                      e.currentTarget.dataset.tvActivating === 'true' ||
                      !isActivelyEditingTextElement(e.currentTarget)
                    ) {
                      return;
                    }
                    const trimmed = e.currentTarget.value.trim();
                    if (trimmed.length > 0) {
                      commitScoreWithName(trimmed);
                    } else {
                      armTextInputBorderOnly(e.currentTarget);
                      e.currentTarget.blur();
                      setNameFocus({ kind: 'save' });
                    }
                  }
                }}
                className={`min-h-[44px] min-w-[160px] flex-1 rounded-xl border bg-white/8 px-3.5 text-sm text-white placeholder-white/40 focus:outline-none ${
                  nameFocus.kind === 'input'
                    ? 'border-white/90 ring-1 ring-white/40'
                    : 'border-white/20'
                }`}
              />
              <button
                type="submit"
                tabIndex={-1}
                onFocus={() => setNameFocus({ kind: 'save' })}
                className={`min-h-[44px] rounded-xl border px-5 text-sm font-medium transition-colors ${
                  nameFocus.kind === 'save'
                    ? 'border-white/90 bg-white/24 text-white'
                    : 'border-white/25 bg-white/12 text-white/85 hover:bg-white/20'
                }`}
              >
                Save
              </button>
              <button
                type="button"
                tabIndex={-1}
                onFocus={() => setNameFocus({ kind: 'skip' })}
                onClick={skipScoreRecording}
                className={`min-h-[44px] rounded-xl border px-4 text-sm font-medium transition-colors ${
                  nameFocus.kind === 'skip'
                    ? 'border-white/85 bg-white/18 text-white'
                    : 'border-white/15 bg-transparent text-white/65 hover:bg-white/10 hover:text-white'
                }`}
              >
                Skip
              </button>
            </form>
          </div>
        )}
      </div>

      {/* Footer controls */}
      <div className="flex items-center justify-between gap-4 text-xs text-white/55 sm:text-sm">
        <span>
          {phase === 'PLAYING'
            ? playExitFocused
              ? 'OK to Exit · Up back to board'
              : 'D-pad move · OK lock · D-pad swap · Down to Exit'
            : phase === 'NAME_ENTRY'
            ? 'D-pad choose · OK select · Skip leaves leaderboard unchanged'
            : 'D-pad choose · OK select'}
        </span>
        <button
          type="button"
          tabIndex={-1}
          onClick={exitGame}
          className={`inline-flex min-h-[44px] items-center rounded-xl border px-4 text-xs font-medium transition-colors sm:text-sm ${
            (phase === 'READY' && readyFocus === 'exit') ||
            (phase === 'PLAYING' && playExitFocused) ||
            (phase === 'NAME_ENTRY' && nameFocus.kind === 'exit')
              ? 'border-white/90 bg-white/22 text-white ring-2 ring-white/40'
              : 'border-white/18 bg-white/8 text-white/80 hover:bg-white/12 hover:text-white'
          }`}
        >
          Exit
        </button>
      </div>
      {isPaused && (
        <ArcadePauseOverlay
          title="Emoji Match"
          options={PAUSE_OPTIONS}
          focusedIndex={pauseFocus}
          onFocusIndex={(idx) => {
            pauseFocusRef.current = idx;
            setPauseFocus(idx);
          }}
          onSelect={handlePauseSelect}
        />
      )}
    </div>
  );
});

EmojiMatchOverlay.displayName = 'EmojiMatchOverlay';

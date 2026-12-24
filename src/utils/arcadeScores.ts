export const ARCADE_SCORES_STORAGE_KEY = 'ambient_tv_arcade_scores';
export const MAX_LEADERBOARD_ENTRIES = 10;
export const MAX_RECENT_NAMES = 6;
export const MAX_PLAYER_NAME_LENGTH = 16;

export type ArcadeGameId =
  | 'snake-one'
  | 'snake'
  | 'block-breaker'
  | 'soar'
  | 'soar2'
  | 'emoji-match'
  | 'math_make10'
  | 'memory_match'
  | 'treasure_hunt'
  | 'dots_and_boxes'
  | 'number_hop'
  | 'puzzle_pals';

export interface ArcadeLeaderboardEntry {
  name: string;
  score: number;
  playedAt: number;
}

export interface NumberHopSavedRun {
  level: number;
  correctInLevel: number;
  runStars: number;
  streak: number;
}

export interface NumberHopProfile {
  bestLevel: number;
  totalStars: number;
  unlockedStickers: string[];
  savedRun?: NumberHopSavedRun;
}

export interface NumberHopState {
  profiles: Record<string, NumberHopProfile>;
  lastPlayer?: string;
}

export type PuzzlePalsSize = 4 | 5 | 6 | 7;
export type PuzzlePalsMode = 'coop' | 'solo';

export interface PuzzlePalsSavedRun {
  size: PuzzlePalsSize;
  seed: number;
  templateId: number;
  placedIndices: number[];
  trayOrder: number[];
  currentTurn: 1 | 2;
  wrongStreak: number;
  mode: PuzzlePalsMode;
}

export interface PuzzlePalsState {
  completedCount: number;
  largestSize: 0 | PuzzlePalsSize;
  unlockedStickers: string[];
  preferredSize: PuzzlePalsSize;
  preferredMode: PuzzlePalsMode;
  showBoardBackground: boolean;
  showTrayPreview: boolean;
  lastTemplateId?: number;
  savedRun?: PuzzlePalsSavedRun;
}

export interface ArcadeGameRecord {
  highScore: number;
  highScoreName: string;
  lastScore: number;
  updatedAt: number;
  leaderboard: ArcadeLeaderboardEntry[];
  bestMoves4x3?: number;
  numberHop?: NumberHopState;
  puzzlePals?: PuzzlePalsState;
}

export interface ArcadeScoresStore {
  recentNames: string[];
  games: Partial<Record<ArcadeGameId, ArcadeGameRecord>>;
}

function sanitizeScoreInt(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return 0;
  }
  return Math.floor(value);
}

function sanitizeTimestamp(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return 0;
  }
  return Math.floor(value);
}

export function sanitizePlayerName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, MAX_PLAYER_NAME_LENGTH);
}

function sortAndTrimLeaderboard(
  entries: ArcadeLeaderboardEntry[]
): ArcadeLeaderboardEntry[] {
  return [...entries]
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.playedAt - b.playedAt;
    })
    .slice(0, MAX_LEADERBOARD_ENTRIES);
}

function dedupeRecentNames(names: unknown): string[] {
  if (!Array.isArray(names)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of names) {
    const clean = sanitizePlayerName(item);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(clean);
    if (result.length >= MAX_RECENT_NAMES) break;
  }
  return result;
}

function emptyGameRecord(): ArcadeGameRecord {
  return {
    highScore: 0,
    highScoreName: '',
    lastScore: 0,
    updatedAt: 0,
    leaderboard: [],
  };
}

function normalizeGameRecord(raw: unknown): ArcadeGameRecord {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return emptyGameRecord();
  }
  const obj = raw as Record<string, unknown>;
  const rawList = Array.isArray(obj.leaderboard) ? obj.leaderboard : [];
  const parsedEntries: ArcadeLeaderboardEntry[] = [];
  for (const entry of rawList) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const rec = entry as Record<string, unknown>;
    const score = sanitizeScoreInt(rec.score);
    const name = sanitizePlayerName(rec.name) || 'Player';
    const playedAt = sanitizeTimestamp(rec.playedAt);
    parsedEntries.push({ name, score, playedAt });
  }

  let leaderboard = sortAndTrimLeaderboard(parsedEntries);
  const legacyHigh = sanitizeScoreInt(obj.highScore);
  const legacyName = sanitizePlayerName(obj.highScoreName) || 'Player';
  const updatedAt = sanitizeTimestamp(obj.updatedAt);

  // Migrate legacy single-score format smoothly when no leaderboard exists yet
  if (leaderboard.length === 0 && legacyHigh > 0) {
    leaderboard = [
      {
        name: legacyName,
        score: legacyHigh,
        playedAt: updatedAt,
      },
    ];
  }

  const rawBestMoves = obj.bestMoves4x3;
  const bestMoves4x3 =
    typeof rawBestMoves === 'number' && Number.isFinite(rawBestMoves) && rawBestMoves > 0
      ? Math.floor(rawBestMoves)
      : undefined;

  const numberHop = normalizeNumberHopState(obj.numberHop);
  const puzzlePals = normalizePuzzlePalsState(obj.puzzlePals);

  const top = leaderboard[0];
  return {
    highScore: top ? top.score : legacyHigh,
    highScoreName: top ? top.name : legacyHigh > 0 ? legacyName : '',
    lastScore: sanitizeScoreInt(obj.lastScore),
    updatedAt,
    leaderboard,
    ...(bestMoves4x3 !== undefined ? { bestMoves4x3 } : {}),
    ...(numberHop !== undefined ? { numberHop } : {}),
    ...(puzzlePals !== undefined ? { puzzlePals } : {}),
  };
}

export const NUMBER_HOP_DEFAULT_PLAYER = 'Pond';

function normalizeNumberHopSavedRun(raw: unknown): NumberHopSavedRun | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const level = Math.max(1, sanitizeScoreInt(obj.level) || 1);
  const maxInLevel = level <= 6 ? 4 : 6;
  const correctInLevel = Math.max(0, Math.min(maxInLevel, sanitizeScoreInt(obj.correctInLevel)));
  const runStars = sanitizeScoreInt(obj.runStars);
  const streak = sanitizeScoreInt(obj.streak);
  return { level, correctInLevel, runStars, streak };
}

function normalizeNumberHopProfile(raw: unknown): NumberHopProfile {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { bestLevel: 1, totalStars: 0, unlockedStickers: [] };
  }
  const obj = raw as Record<string, unknown>;
  const bestLevel = Math.max(1, sanitizeScoreInt(obj.bestLevel) || 1);
  const totalStars = sanitizeScoreInt(obj.totalStars);
  const rawStickers = Array.isArray(obj.unlockedStickers) ? obj.unlockedStickers : [];
  const seen = new Set<string>();
  const unlockedStickers: string[] = [];
  for (const s of rawStickers) {
    if (typeof s !== 'string') continue;
    const clean = s.trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    unlockedStickers.push(clean);
  }
  const savedRun = normalizeNumberHopSavedRun(obj.savedRun);
  return {
    bestLevel,
    totalStars,
    unlockedStickers,
    ...(savedRun ? { savedRun } : {}),
  };
}

function normalizeNumberHopState(raw: unknown): NumberHopState | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const rawProfiles = obj.profiles;
  const profiles: Record<string, NumberHopProfile> = {};
  if (rawProfiles && typeof rawProfiles === 'object' && !Array.isArray(rawProfiles)) {
    for (const [k, v] of Object.entries(rawProfiles as Record<string, unknown>)) {
      const cleanKey = sanitizePlayerName(k);
      if (!cleanKey) continue;
      profiles[cleanKey] = normalizeNumberHopProfile(v);
    }
  }
  const lastPlayer = sanitizePlayerName(obj.lastPlayer);
  return {
    profiles,
    ...(lastPlayer ? { lastPlayer } : {}),
  };
}

function sanitizePuzzleSize(value: unknown, fallback: PuzzlePalsSize = 5): PuzzlePalsSize {
  if (value === 4 || value === 5 || value === 6 || value === 7) return value;
  return fallback;
}

function sanitizeLargestPuzzleSize(value: unknown): 0 | PuzzlePalsSize {
  if (value === 4 || value === 5 || value === 6 || value === 7) return value;
  return 0;
}

function sanitizePuzzleMode(value: unknown): PuzzlePalsMode {
  return value === 'solo' ? 'solo' : 'coop';
}

function normalizePuzzlePalsSavedRun(raw: unknown): PuzzlePalsSavedRun | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const size = sanitizePuzzleSize(obj.size, 5);
  const total = size * size;
  const seed = sanitizeScoreInt(obj.seed);
  const templateId = Math.max(0, Math.min(9, sanitizeScoreInt(obj.templateId)));
  const mode = sanitizePuzzleMode(obj.mode);
  const currentTurn: 1 | 2 = mode === 'solo' ? 1 : obj.currentTurn === 2 ? 2 : 1;
  const wrongStreak = sanitizeScoreInt(obj.wrongStreak);

  const placedSet = new Set<number>();
  const placedIndices: number[] = [];
  if (Array.isArray(obj.placedIndices)) {
    for (const item of obj.placedIndices) {
      if (typeof item !== 'number' || !Number.isInteger(item)) continue;
      if (item < 0 || item >= total || placedSet.has(item)) continue;
      placedSet.add(item);
      placedIndices.push(item);
    }
  }

  const traySet = new Set<number>();
  const trayOrder: number[] = [];
  if (Array.isArray(obj.trayOrder)) {
    for (const item of obj.trayOrder) {
      if (typeof item !== 'number' || !Number.isInteger(item)) continue;
      if (item < 0 || item >= total || placedSet.has(item) || traySet.has(item)) continue;
      traySet.add(item);
      trayOrder.push(item);
    }
  }

  // Ensure every unplaced index appears in trayOrder even if stored data was partial
  for (let i = 0; i < total; i++) {
    if (!placedSet.has(i) && !traySet.has(i)) {
      trayOrder.push(i);
    }
  }

  if (placedIndices.length >= total || trayOrder.length === 0) {
    return undefined;
  }

  return {
    size,
    seed,
    templateId,
    placedIndices,
    trayOrder,
    currentTurn,
    wrongStreak,
    mode,
  };
}

function normalizePuzzlePalsState(raw: unknown): PuzzlePalsState | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const completedCount = sanitizeScoreInt(obj.completedCount);
  const largestSize = sanitizeLargestPuzzleSize(obj.largestSize);
  const preferredSize = sanitizePuzzleSize(obj.preferredSize, 5);
  const preferredMode = sanitizePuzzleMode(obj.preferredMode);
  const rawStickers = Array.isArray(obj.unlockedStickers) ? obj.unlockedStickers : [];
  const seen = new Set<string>();
  const unlockedStickers: string[] = [];
  for (const s of rawStickers) {
    if (typeof s !== 'string') continue;
    const clean = s.trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    unlockedStickers.push(clean);
  }
  const lastTemplateId =
    typeof obj.lastTemplateId === 'number' &&
    Number.isInteger(obj.lastTemplateId) &&
    obj.lastTemplateId >= 0 &&
    obj.lastTemplateId <= 9
      ? obj.lastTemplateId
      : undefined;
  const showBoardBackground =
    typeof obj.showBoardBackground === 'boolean'
      ? obj.showBoardBackground
      : false;
  const showTrayPreview =
    typeof obj.showTrayPreview === 'boolean' ? obj.showTrayPreview : true;
  const savedRun = normalizePuzzlePalsSavedRun(obj.savedRun);
  return {
    completedCount,
    largestSize,
    unlockedStickers,
    preferredSize,
    preferredMode,
    showBoardBackground,
    showTrayPreview,
    ...(lastTemplateId !== undefined ? { lastTemplateId } : {}),
    ...(savedRun ? { savedRun } : {}),
  };
}

export function readArcadeScoresStore(): ArcadeScoresStore {
  try {
    const raw = window.localStorage.getItem(ARCADE_SCORES_STORAGE_KEY);
    if (!raw) {
      return { recentNames: [], games: {} };
    }
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { recentNames: [], games: {} };
    }
    const root = parsed as Record<string, unknown>;
    const recentNames = dedupeRecentNames(root.recentNames);
    const games: Partial<Record<ArcadeGameId, ArcadeGameRecord>> = {};

    const rawGames = root.games;
    if (rawGames && typeof rawGames === 'object' && !Array.isArray(rawGames)) {
      const gamesObj = rawGames as Record<string, unknown>;
      if (gamesObj['snake-one']) {
        games['snake-one'] = normalizeGameRecord(gamesObj['snake-one']);
      }
      if (gamesObj.snake) {
        games.snake = normalizeGameRecord(gamesObj.snake);
      }
      if (gamesObj['block-breaker']) {
        games['block-breaker'] = normalizeGameRecord(gamesObj['block-breaker']);
      }
      if (gamesObj.soar) {
        games.soar = normalizeGameRecord(gamesObj.soar);
      }
      if (gamesObj.soar2) {
        games.soar2 = normalizeGameRecord(gamesObj.soar2);
      }
      if (gamesObj['emoji-match']) {
        games['emoji-match'] = normalizeGameRecord(gamesObj['emoji-match']);
      }
      if (gamesObj.math_make10) {
        games.math_make10 = normalizeGameRecord(gamesObj.math_make10);
      }
      if (gamesObj.memory_match) {
        games.memory_match = normalizeGameRecord(gamesObj.memory_match);
      }
      if (gamesObj.treasure_hunt) {
        games.treasure_hunt = normalizeGameRecord(gamesObj.treasure_hunt);
      }
      if (gamesObj.dots_and_boxes) {
        games.dots_and_boxes = normalizeGameRecord(gamesObj.dots_and_boxes);
      }
      if (gamesObj.number_hop) {
        games.number_hop = normalizeGameRecord(gamesObj.number_hop);
      }
      if (gamesObj.puzzle_pals) {
        games.puzzle_pals = normalizeGameRecord(gamesObj.puzzle_pals);
      }
    }

    // Legacy root-level { snake: { highScore, lastScore, updatedAt } } migration
    if (!games.snake && root.snake) {
      games.snake = normalizeGameRecord(root.snake);
    }

    return { recentNames, games };
  } catch {
    return { recentNames: [], games: {} };
  }
}

export function getArcadeGameRecord(gameId: ArcadeGameId): ArcadeGameRecord {
  const store = readArcadeScoresStore();
  return store.games[gameId] ?? emptyGameRecord();
}

export function getArcadeRecentNames(): string[] {
  return readArcadeScoresStore().recentNames;
}

/**
 * Records a completed run into the game's leaderboard and updates recentNames.
 * Never call this when the user selects Skip.
 */
export function recordArcadeScore(
  gameId: ArcadeGameId,
  rawName: string,
  score: number
): { record: ArcadeGameRecord; recentNames: string[]; isNewTopScore: boolean } {
  const safeScore = sanitizeScoreInt(score);
  const cleanName = sanitizePlayerName(rawName) || 'Player';
  const now = Date.now();
  const store = readArcadeScoresStore();
  const existing = store.games[gameId] ?? emptyGameRecord();
  const prevTop = existing.leaderboard[0]?.score ?? existing.highScore;
  const isNewTopScore = safeScore > prevTop;

  const nextLeaderboard = sortAndTrimLeaderboard([
    ...existing.leaderboard,
    { name: cleanName, score: safeScore, playedAt: now },
  ]);
  const top = nextLeaderboard[0];

  const nextRecord: ArcadeGameRecord = {
    highScore: top ? top.score : safeScore,
    highScoreName: top ? top.name : cleanName,
    lastScore: safeScore,
    updatedAt: now,
    leaderboard: nextLeaderboard,
    ...(existing.bestMoves4x3 !== undefined
      ? { bestMoves4x3: existing.bestMoves4x3 }
      : {}),
  };

  const nextRecentNames = dedupeRecentNames([
    cleanName,
    ...store.recentNames,
  ]);

  const nextStore: ArcadeScoresStore = {
    recentNames: nextRecentNames,
    games: {
      ...store.games,
      [gameId]: nextRecord,
    },
  };

  try {
    window.localStorage.setItem(
      ARCADE_SCORES_STORAGE_KEY,
      JSON.stringify(nextStore)
    );
  } catch {
    // Ignore storage quota or private-mode failures
  }

  return {
    record: nextRecord,
    recentNames: nextRecentNames,
    isNewTopScore,
  };
}

/**
 * Updates a game's best score/streak directly (used by no-typing games like Make 10)
 * without adding duplicate leaderboard rows or polluting recentNames.
 */
export function recordArcadeBestScore(
  gameId: ArcadeGameId,
  score: number,
  defaultName: string = 'Player'
): { record: ArcadeGameRecord; isNewTopScore: boolean } {
  const safeScore = sanitizeScoreInt(score);
  const cleanName = sanitizePlayerName(defaultName) || 'Player';
  const now = Date.now();
  const store = readArcadeScoresStore();
  const existing = store.games[gameId] ?? emptyGameRecord();
  const prevTop = Math.max(existing.highScore, existing.leaderboard[0]?.score ?? 0);
  const isNewTopScore = safeScore > prevTop;
  const bestScore = isNewTopScore ? safeScore : prevTop;
  const bestName = isNewTopScore
    ? cleanName
    : existing.highScoreName || existing.leaderboard[0]?.name || cleanName;

  const nextLeaderboard: ArcadeLeaderboardEntry[] =
    bestScore > 0
      ? [{ name: bestName, score: bestScore, playedAt: isNewTopScore ? now : existing.updatedAt || now }]
      : [];

  const nextRecord: ArcadeGameRecord = {
    highScore: bestScore,
    highScoreName: bestScore > 0 ? bestName : '',
    lastScore: safeScore,
    updatedAt: now,
    leaderboard: nextLeaderboard,
  };

  const nextStore: ArcadeScoresStore = {
    recentNames: store.recentNames,
    games: {
      ...store.games,
      [gameId]: nextRecord,
    },
  };

  try {
    window.localStorage.setItem(
      ARCADE_SCORES_STORAGE_KEY,
      JSON.stringify(nextStore)
    );
  } catch {
    // Ignore storage quota or private-mode failures
  }

  return {
    record: nextRecord,
    isNewTopScore,
  };
}

/**
 * Updates Memory Match best fewest moves for the 4x3 round while preserving
 * the leaderboard and recentNames inside ambient_tv_arcade_scores.
 */
export function recordMemoryMatchBestMoves(
  moves: number
): ArcadeGameRecord {
  const safeMoves = sanitizeScoreInt(moves);
  const now = Date.now();
  const store = readArcadeScoresStore();
  const existing = store.games.memory_match ?? emptyGameRecord();
  const prevBest = existing.bestMoves4x3;
  const nextBest =
    safeMoves > 0 && (prevBest === undefined || safeMoves < prevBest)
      ? safeMoves
      : prevBest;

  const nextRecord: ArcadeGameRecord = {
    ...existing,
    updatedAt: now,
    ...(nextBest !== undefined ? { bestMoves4x3: nextBest } : {}),
  };

  const nextStore: ArcadeScoresStore = {
    recentNames: store.recentNames,
    games: {
      ...store.games,
      memory_match: nextRecord,
    },
  };

  try {
    window.localStorage.setItem(
      ARCADE_SCORES_STORAGE_KEY,
      JSON.stringify(nextStore)
    );
  } catch {
    // Ignore storage quota or private-mode failures
  }

  return nextRecord;
}

/**
 * Returns every unique player name found across recentNames and all game leaderboards.
 * Ordered with recentNames first, then remaining leaderboard names alphabetically.
 */
export function getAllArcadePlayerNames(): string[] {
  const store = readArcadeScoresStore();
  const seen = new Set<string>();
  const result: string[] = [];

  for (const name of store.recentNames) {
    const clean = sanitizePlayerName(name);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(clean);
  }

  const extraNames: string[] = [];
  for (const gameRec of Object.values(store.games)) {
    if (!gameRec) continue;
    for (const entry of gameRec.leaderboard) {
      const clean = sanitizePlayerName(entry.name);
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      extraNames.push(clean);
    }
    const topName = sanitizePlayerName(gameRec.highScoreName);
    if (topName) {
      const key = topName.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        extraNames.push(topName);
      }
    }
  }

  extraNames.sort((a, b) => a.localeCompare(b));
  return [...result, ...extraNames];
}

/**
 * Returns each player along with how many leaderboard entries belong to them.
 */
export function getArcadePlayerSummaries(): { name: string; scoreCount: number }[] {
  const store = readArcadeScoresStore();
  const names = getAllArcadePlayerNames();
  return names.map((name) => {
    const key = name.toLowerCase();
    let scoreCount = 0;
    for (const gameRec of Object.values(store.games)) {
      if (!gameRec) continue;
      for (const entry of gameRec.leaderboard) {
        if (sanitizePlayerName(entry.name).toLowerCase() === key) {
          scoreCount++;
        }
      }
    }
    return { name, scoreCount };
  });
}

/**
 * Records a player's best score/level without creating duplicate rows for the same player.
 * Updates their existing leaderboard row if the new score is higher, or inserts a new row.
 */
export function recordArcadePlayerBest(
  gameId: ArcadeGameId,
  rawName: string,
  score: number
): { record: ArcadeGameRecord; recentNames: string[]; isNewTopScore: boolean } {
  const safeScore = sanitizeScoreInt(score);
  const cleanName = sanitizePlayerName(rawName) || 'Explorer';
  const nameKey = cleanName.toLowerCase();
  const now = Date.now();
  const store = readArcadeScoresStore();
  const existing = store.games[gameId] ?? emptyGameRecord();
  const prevTop = existing.leaderboard[0]?.score ?? existing.highScore;
  const isNewTopScore = safeScore > prevTop;

  let matched = false;
  const merged = existing.leaderboard.map((entry) => {
    if (sanitizePlayerName(entry.name).toLowerCase() === nameKey) {
      matched = true;
      if (safeScore > entry.score) {
        return { name: cleanName, score: safeScore, playedAt: now };
      }
      return { ...entry, name: cleanName };
    }
    return entry;
  });

  if (!matched && safeScore > 0) {
    merged.push({ name: cleanName, score: safeScore, playedAt: now });
  }

  const nextLeaderboard = sortAndTrimLeaderboard(merged);
  const top = nextLeaderboard[0];

  const nextRecord: ArcadeGameRecord = {
    highScore: top ? top.score : 0,
    highScoreName: top ? top.name : '',
    lastScore: safeScore,
    updatedAt: now,
    leaderboard: nextLeaderboard,
    ...(existing.bestMoves4x3 !== undefined
      ? { bestMoves4x3: existing.bestMoves4x3 }
      : {}),
  };

  const nextRecentNames = dedupeRecentNames([
    cleanName,
    ...store.recentNames,
  ]);

  const nextStore: ArcadeScoresStore = {
    recentNames: nextRecentNames,
    games: {
      ...store.games,
      [gameId]: nextRecord,
    },
  };

  try {
    window.localStorage.setItem(
      ARCADE_SCORES_STORAGE_KEY,
      JSON.stringify(nextStore)
    );
  } catch {
    // Ignore storage quota or private-mode failures
  }

  return {
    record: nextRecord,
    recentNames: nextRecentNames,
    isNewTopScore,
  };
}

/**
 * Increments a player's cumulative win count by 1 (case-insensitive merge)
 * for head-to-head games like Dots and Boxes.
 */
export function recordArcadePlayerWin(
  gameId: ArcadeGameId,
  rawName: string
): {
  record: ArcadeGameRecord;
  recentNames: string[];
  playerWins: number;
  isNewTopScore: boolean;
} {
  const cleanName = sanitizePlayerName(rawName) || 'Player';
  const nameKey = cleanName.toLowerCase();
  const now = Date.now();
  const store = readArcadeScoresStore();
  const existing = store.games[gameId] ?? emptyGameRecord();
  const prevTop = existing.leaderboard[0]?.score ?? existing.highScore;

  let matched = false;
  let playerWins = 1;
  const merged = existing.leaderboard.map((entry) => {
    if (sanitizePlayerName(entry.name).toLowerCase() === nameKey) {
      matched = true;
      playerWins = entry.score + 1;
      return { name: cleanName, score: playerWins, playedAt: now };
    }
    return entry;
  });

  if (!matched) {
    merged.push({ name: cleanName, score: 1, playedAt: now });
  }

  const nextLeaderboard = sortAndTrimLeaderboard(merged);
  const top = nextLeaderboard[0];
  const isNewTopScore = playerWins > prevTop;

  const nextRecord: ArcadeGameRecord = {
    highScore: top ? top.score : playerWins,
    highScoreName: top ? top.name : cleanName,
    lastScore: playerWins,
    updatedAt: now,
    leaderboard: nextLeaderboard,
    ...(existing.bestMoves4x3 !== undefined
      ? { bestMoves4x3: existing.bestMoves4x3 }
      : {}),
  };

  const nextRecentNames = dedupeRecentNames([
    cleanName,
    ...store.recentNames,
  ]);

  const nextStore: ArcadeScoresStore = {
    recentNames: nextRecentNames,
    games: {
      ...store.games,
      [gameId]: nextRecord,
    },
  };

  try {
    window.localStorage.setItem(
      ARCADE_SCORES_STORAGE_KEY,
      JSON.stringify(nextStore)
    );
  } catch {
    // Ignore storage quota or private-mode failures
  }

  return {
    record: nextRecord,
    recentNames: nextRecentNames,
    playerWins,
    isNewTopScore,
  };
}

/**
 * Deletes a player (case-insensitive) from recentNames and all game leaderboards,
 * recomputing each game's highScore and highScoreName cleanly.
 */
export function deleteArcadePlayer(rawName: string): ArcadeScoresStore {
  const cleanTarget = sanitizePlayerName(rawName).toLowerCase();
  const store = readArcadeScoresStore();
  if (!cleanTarget) return store;

  const nextRecentNames = store.recentNames.filter(
    (name) => sanitizePlayerName(name).toLowerCase() !== cleanTarget
  );

  const nextGames: Partial<Record<ArcadeGameId, ArcadeGameRecord>> = {};
  for (const [gameKey, gameRec] of Object.entries(store.games)) {
    if (!gameRec) continue;
    const filtered = sortAndTrimLeaderboard(
      gameRec.leaderboard.filter(
        (entry) => sanitizePlayerName(entry.name).toLowerCase() !== cleanTarget
      )
    );
    const top = filtered[0];
    let nextNumberHop = gameRec.numberHop;
    if (gameKey === 'number_hop' && nextNumberHop) {
      const keptProfiles: Record<string, NumberHopProfile> = {};
      for (const [pName, pData] of Object.entries(nextNumberHop.profiles)) {
        if (sanitizePlayerName(pName).toLowerCase() !== cleanTarget) {
          keptProfiles[pName] = pData;
        }
      }
      const keptLast =
        nextNumberHop.lastPlayer &&
        sanitizePlayerName(nextNumberHop.lastPlayer).toLowerCase() !== cleanTarget
          ? nextNumberHop.lastPlayer
          : undefined;
      nextNumberHop = {
        profiles: keptProfiles,
        ...(keptLast ? { lastPlayer: keptLast } : {}),
      };
    }

    nextGames[gameKey as ArcadeGameId] = {
      highScore: top ? top.score : 0,
      highScoreName: top ? top.name : '',
      lastScore: gameRec.lastScore,
      updatedAt: Date.now(),
      leaderboard: filtered,
      ...(gameRec.bestMoves4x3 !== undefined
        ? { bestMoves4x3: gameRec.bestMoves4x3 }
        : {}),
      ...(nextNumberHop !== undefined ? { numberHop: nextNumberHop } : {}),
      ...(gameRec.puzzlePals !== undefined ? { puzzlePals: gameRec.puzzlePals } : {}),
    };
  }

  const nextStore: ArcadeScoresStore = {
    recentNames: nextRecentNames,
    games: nextGames,
  };

  try {
    window.localStorage.setItem(
      ARCADE_SCORES_STORAGE_KEY,
      JSON.stringify(nextStore)
    );
  } catch {
    // Ignore storage quota or private-mode failures
  }

  return nextStore;
}

function emptyNumberHopProfile(): NumberHopProfile {
  return { bestLevel: 1, totalStars: 0, unlockedStickers: [] };
}

export function getNumberHopState(): NumberHopState {
  const rec = getArcadeGameRecord('number_hop');
  return rec.numberHop ?? { profiles: {} };
}

export function getNumberHopProfile(rawPlayerName?: string): NumberHopProfile {
  const cleanName = sanitizePlayerName(rawPlayerName) || NUMBER_HOP_DEFAULT_PLAYER;
  const state = getNumberHopState();
  const keyLower = cleanName.toLowerCase();
  for (const [k, profile] of Object.entries(state.profiles)) {
    if (sanitizePlayerName(k).toLowerCase() === keyLower) {
      return profile;
    }
  }
  return emptyNumberHopProfile();
}

export function getNumberHopGridSummary(): {
  bestLevel: number;
  totalStars: number;
} {
  const state = getNumberHopState();
  let bestLevel = 0;
  let totalStars = 0;
  for (const profile of Object.values(state.profiles)) {
    if (profile.totalStars > 0 || profile.bestLevel > 1 || profile.unlockedStickers.length > 0) {
      if (profile.bestLevel > bestLevel) bestLevel = profile.bestLevel;
      if (profile.totalStars > totalStars) totalStars = profile.totalStars;
    }
  }
  return { bestLevel, totalStars };
}

export function saveNumberHopProfile(
  rawPlayerName: string,
  profile: NumberHopProfile,
  setAsLastPlayer: boolean = true
): NumberHopState {
  const cleanName = sanitizePlayerName(rawPlayerName) || NUMBER_HOP_DEFAULT_PLAYER;
  const now = Date.now();
  const store = readArcadeScoresStore();
  const existing = store.games.number_hop ?? emptyGameRecord();
  const currentState = existing.numberHop ?? { profiles: {} };

  const nextProfiles: Record<string, NumberHopProfile> = {};
  const keyLower = cleanName.toLowerCase();
  for (const [k, v] of Object.entries(currentState.profiles)) {
    if (sanitizePlayerName(k).toLowerCase() !== keyLower) {
      nextProfiles[k] = v;
    }
  }

  const normalizedProfile = normalizeNumberHopProfile(profile);
  nextProfiles[cleanName] = normalizedProfile;

  const nextState: NumberHopState = {
    profiles: nextProfiles,
    ...(setAsLastPlayer
      ? { lastPlayer: cleanName }
      : currentState.lastPlayer
      ? { lastPlayer: currentState.lastPlayer }
      : {}),
  };

  // Sync leaderboard for shared Edit Players cleanup and Arcade summaries
  const nextLeaderboard = sortAndTrimLeaderboard(
    Object.entries(nextProfiles)
      .filter(([, p]) => p.totalStars > 0 || p.bestLevel > 1)
      .map(([name, p]) => ({ name, score: p.totalStars, playedAt: now }))
  );
  const top = nextLeaderboard[0];

  const nextRecord: ArcadeGameRecord = {
    highScore: top ? top.score : 0,
    highScoreName: top ? top.name : '',
    lastScore: normalizedProfile.totalStars,
    updatedAt: now,
    leaderboard: nextLeaderboard,
    numberHop: nextState,
  };

  const nextStore: ArcadeScoresStore = {
    recentNames: store.recentNames,
    games: {
      ...store.games,
      number_hop: nextRecord,
    },
  };

  try {
    window.localStorage.setItem(
      ARCADE_SCORES_STORAGE_KEY,
      JSON.stringify(nextStore)
    );
  } catch {
    // Ignore storage quota or private-mode failures
  }

  return nextState;
}

export function emptyPuzzlePalsState(): PuzzlePalsState {
  return {
    completedCount: 0,
    largestSize: 0,
    unlockedStickers: [],
    preferredSize: 5,
    preferredMode: 'coop',
    showBoardBackground: false,
    showTrayPreview: true,
  };
}

export function getPuzzlePalsState(): PuzzlePalsState {
  const rec = getArcadeGameRecord('puzzle_pals');
  return rec.puzzlePals ?? emptyPuzzlePalsState();
}

export function savePuzzlePalsState(nextState: PuzzlePalsState): PuzzlePalsState {
  const now = Date.now();
  const store = readArcadeScoresStore();
  const normalized = normalizePuzzlePalsState(nextState) ?? emptyPuzzlePalsState();
  const existing = store.games.puzzle_pals ?? emptyGameRecord();

  const nextRecord: ArcadeGameRecord = {
    highScore: normalized.completedCount,
    highScoreName: existing.highScoreName || '',
    lastScore: normalized.completedCount,
    updatedAt: now,
    leaderboard: existing.leaderboard,
    puzzlePals: normalized,
  };

  const nextStore: ArcadeScoresStore = {
    recentNames: store.recentNames,
    games: {
      ...store.games,
      puzzle_pals: nextRecord,
    },
  };

  try {
    window.localStorage.setItem(
      ARCADE_SCORES_STORAGE_KEY,
      JSON.stringify(nextStore)
    );
  } catch {
    // Ignore storage quota or private-mode failures
  }

  return normalized;
}

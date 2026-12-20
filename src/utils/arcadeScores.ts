export const ARCADE_SCORES_STORAGE_KEY = 'ambient_tv_arcade_scores';
export const MAX_LEADERBOARD_ENTRIES = 10;
export const MAX_RECENT_NAMES = 6;
export const MAX_PLAYER_NAME_LENGTH = 16;

export type ArcadeGameId =
  | 'snake-one'
  | 'snake'
  | 'block-breaker'
  | 'soar'
  | 'emoji-match'
  | 'math_make10'
  | 'memory_match'
  | 'treasure_hunt';

export interface ArcadeLeaderboardEntry {
  name: string;
  score: number;
  playedAt: number;
}

export interface ArcadeGameRecord {
  highScore: number;
  highScoreName: string;
  lastScore: number;
  updatedAt: number;
  leaderboard: ArcadeLeaderboardEntry[];
  bestMoves4x3?: number;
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

  const top = leaderboard[0];
  return {
    highScore: top ? top.score : legacyHigh,
    highScoreName: top ? top.name : legacyHigh > 0 ? legacyName : '',
    lastScore: sanitizeScoreInt(obj.lastScore),
    updatedAt,
    leaderboard,
    ...(bestMoves4x3 !== undefined ? { bestMoves4x3 } : {}),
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

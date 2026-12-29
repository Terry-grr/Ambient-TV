import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ArcadeGameRecord,
  getAllArcadePlayerNames,
  getArcadeGameRecord,
  MAX_PLAYER_NAME_LENGTH,
  recordArcadePlayerBest,
  sanitizePlayerName,
} from '../utils/arcadeScores';
import {
  activateTextInputEdit,
  armTextInputBorderOnly,
  isActivelyEditingTextElement,
  shouldUseReadOnlyNavigationGuard,
  unlockTextInputOnPointerDown,
} from '../utils/tvTextInput';
import {
  AVATAR_CHARACTERS,
  AVATAR_COLORS,
  BonusCoin,
  BreakableWall,
  centerCameraOn,
  DEFAULT_PLAYER_AVATAR,
  generateTreasureLevel,
  getPlayerAvatar,
  hasSavedPlayerAvatar,
  isOuterMazeWall,
  KeyColor,
  loadPlayerAvatars,
  loadTreasureHuntSave,
  loadTreasureHuntSaves,
  LockedDoor,
  mazeSizeForLevel,
  MazeKey,
  PICKAXE_MAX_USES,
  PlayerAvatar,
  pointKey,
  PortalPair,
  samePoint,
  savePlayerAvatar,
  saveTreasureHuntState,
  SwitchGate,
  TREASURE_CATALOG,
  TREASURE_VIEW_BUFFER,
  TREASURE_VIEW_COLS,
  TREASURE_VIEW_ROWS,
  TreasureHuntSaveState,
  TreasureKind,
  updateCameraForMove,
} from '../utils/treasureMaze';
import { ArcadePauseOverlay, PauseMenuOption } from './ArcadePauseOverlay';
import {
  BonusCoinIcon,
  BreakableWallIcon,
  DoorMarkerIcon,
  FloorSwitchIcon,
  GateBarrierIcon,
  KeyItemIcon,
  LockedDoorIcon,
  PickaxeIcon,
  PixelAvatarIcon,
  PortalPadIcon,
  TreasureSvgIcon,
} from './TreasureHuntIcons';

export type TreasureHuntDirection = 'up' | 'down' | 'left' | 'right';

export interface TreasureHuntHandle {
  handleDirection: (
    dir: TreasureHuntDirection,
    options?: { isRepeat?: boolean }
  ) => void;
  handleConfirm: () => void;
  handleBack: () => void;
  handleHome?: () => boolean;
}

interface TreasureHuntOverlayProps {
  onBackToArcade: () => void;
  onScoreSaved?: (record: ArcadeGameRecord) => void;
}

type GamePhase =
  | 'START'
  | 'CONTINUE_PICKER'
  | 'WHO_PLAYING'
  | 'PLAYING'
  | 'PAUSED'
  | 'AVATAR_PICKER'
  | 'LEVEL_COMPLETE'
  | 'SAVE_NAME';

type NamePickerFocus =
  | { kind: 'quick'; index: number }
  | { kind: 'input' }
  | { kind: 'char'; index: number }
  | { kind: 'color'; index: number }
  | { kind: 'primary' }
  | { kind: 'cancel' };

type AvatarModalFocus =
  | { kind: 'char'; index: number }
  | { kind: 'color'; index: number }
  | { kind: 'done' }
  | { kind: 'cancel' };

const PAUSE_OPTIONS: readonly PauseMenuOption[] = [
  { id: 'continue', label: 'Continue' },
  { id: 'change-avatar', label: 'Change Avatar' },
  { id: 'restart', label: 'Restart Round' },
  { id: 'save-exit', label: 'Save & Exit' },
  { id: 'exit', label: 'Exit' },
];

function labelForTreasure(kind: TreasureKind): string {
  return TREASURE_CATALOG.find((t) => t.kind === kind)?.label ?? 'Treasure';
}

function labelForKey(color: KeyColor): string {
  return color === 'ruby' ? 'Ruby' : 'Gold';
}

function decrementInventory(
  inv: Partial<Record<TreasureKind, number>>,
  kind: TreasureKind,
  amount: number
): void {
  if (amount <= 0) return;
  const nextCount = (inv[kind] ?? 0) - amount;
  if (nextCount <= 0) {
    delete inv[kind];
  } else {
    inv[kind] = nextCount;
  }
}

function cloneSaveState(src: TreasureHuntSaveState): TreasureHuntSaveState {
  return {
    ...src,
    grid: src.grid.map((row) => [...row]),
    playerPos: { ...src.playerPos },
    camera: { ...src.camera },
    inventory: { ...src.inventory },
    bonusCoins: (src.bonusCoins ?? []).map((c) => ({ ...c })),
    portals: (src.portals ?? []).map((p) => ({
      ...p,
      a: { ...p.a },
      b: { ...p.b },
    })),
    switches: (src.switches ?? []).map((s) => ({
      ...s,
      switchPos: { ...s.switchPos },
      gatePos: { ...s.gatePos },
    })),
    doors: (src.doors ?? []).map((d) => ({
      ...d,
      pos: { ...d.pos },
    })),
    keys: (src.keys ?? []).map((k) => ({
      ...k,
      pos: { ...k.pos },
    })),
    heldKeys: [...(src.heldKeys ?? [])],
    breakableWalls: (src.breakableWalls ?? []).map((bw) => ({ ...bw })),
    brokenWalls: (src.brokenWalls ?? []).map((bw) => ({ ...bw })),
    vaultWalls: (src.vaultWalls ?? []).map((vw) => ({ ...vw })),
    pickaxe: src.pickaxe
      ? { pos: { ...src.pickaxe.pos }, collected: src.pickaxe.collected }
      : null,
    extraPickaxes: (src.extraPickaxes ?? []).map((p) => ({
      pos: { ...p.pos },
      collected: p.collected,
    })),
    hasPickaxe: Boolean(src.hasPickaxe) && (src.pickaxeUses ?? (src.hasPickaxe ? PICKAXE_MAX_USES : 0)) > 0,
    pickaxeUses:
      typeof src.pickaxeUses === 'number'
        ? Math.max(0, Math.floor(src.pickaxeUses))
        : src.hasPickaxe
        ? PICKAXE_MAX_USES
        : 0,
  };
}

function totalTreasureCount(inv: Partial<Record<TreasureKind, number>>): number {
  let sum = 0;
  for (const item of TREASURE_CATALOG) {
    sum += inv[item.kind] ?? 0;
  }
  return sum;
}

interface TreasureMazeTileProps {
  isWall: boolean;
  isOuterWall: boolean;
  breakableHits: 0 | 1 | 2 | -1;
  doorColor: KeyColor | null;
  isClosedGate: boolean;
  isTreasure: boolean;
  treasureKind: TreasureKind;
  keyColor: KeyColor | null;
  hasPickaxe: boolean;
  hasCoin: boolean;
  isExit: boolean;
  exitOpen: boolean;
  switchActivated: -1 | 0 | 1;
  portalId: 'a' | 'b' | null;
  isEntrance: boolean;
}

const TreasureMazeTile = React.memo<TreasureMazeTileProps>(
  ({
    isWall,
    isOuterWall,
    breakableHits,
    doorColor,
    isClosedGate,
    isTreasure,
    treasureKind,
    keyColor,
    hasPickaxe,
    hasCoin,
    isExit,
    exitOpen,
    switchActivated,
    portalId,
    isEntrance,
  }) => {
    const tileClass = isWall
      ? breakableHits >= 0
        ? 'overflow-hidden bg-[#0E131D]'
        : isOuterWall
        ? 'border border-zinc-300/60 bg-zinc-400/75'
        : 'border border-sky-400/25 bg-sky-950/80'
      : doorColor
      ? doorColor === 'ruby'
        ? 'border border-rose-400/60 bg-rose-950/55'
        : 'border border-amber-300/60 bg-amber-950/55'
      : isClosedGate
      ? 'border border-teal-300/55 bg-teal-950/55'
      : isExit && exitOpen
      ? 'border border-emerald-300/60 bg-emerald-500/20'
      : isTreasure
      ? 'border border-amber-300/50 bg-amber-400/15'
      : hasPickaxe
      ? 'border border-amber-300/55 bg-amber-400/12'
      : portalId
      ? portalId === 'b'
        ? 'border border-orange-300/45 bg-orange-500/12'
        : 'border border-purple-300/45 bg-purple-500/15'
      : switchActivated >= 0
      ? 'border border-teal-300/35 bg-teal-500/10'
      : 'bg-[#0E131D]';

    return (
      <div
        className={`flex h-full w-full items-center justify-center rounded-md ${tileClass}`}
      >
        {isWall ? (
          breakableHits >= 0 ? (
            <BreakableWallIcon
              hits={breakableHits as 0 | 1 | 2}
              className="h-full w-full"
            />
          ) : null
        ) : doorColor ? (
          <LockedDoorIcon color={doorColor} className="h-[78%] w-[78%]" />
        ) : isClosedGate ? (
          <GateBarrierIcon className="h-[78%] w-[78%]" />
        ) : isTreasure ? (
          <TreasureSvgIcon kind={treasureKind} className="h-[72%] w-[72%]" />
        ) : keyColor ? (
          <KeyItemIcon color={keyColor} className="h-[70%] w-[70%]" />
        ) : hasPickaxe ? (
          <PickaxeIcon className="h-[72%] w-[72%]" />
        ) : hasCoin ? (
          <BonusCoinIcon className="h-[60%] w-[60%]" />
        ) : isExit ? (
          <DoorMarkerIcon
            kind={exitOpen ? 'exit-open' : 'exit-locked'}
            className="h-[72%] w-[72%]"
          />
        ) : switchActivated >= 0 ? (
          <FloorSwitchIcon
            activated={switchActivated === 1}
            className="h-[70%] w-[70%]"
          />
        ) : portalId ? (
          <PortalPadIcon id={portalId} className="h-[78%] w-[78%]" />
        ) : isEntrance ? (
          <DoorMarkerIcon
            kind="entrance"
            className="h-[70%] w-[70%] opacity-75"
          />
        ) : null}
      </div>
    );
  }
);

TreasureMazeTile.displayName = 'TreasureMazeTile';

export const TreasureHuntOverlay = forwardRef<
  TreasureHuntHandle,
  TreasureHuntOverlayProps
>(({ onBackToArcade, onScoreSaved }, ref) => {
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  const [allSaves, setAllSaves] = useState<TreasureHuntSaveState[]>(() =>
    loadTreasureHuntSaves()
  );
  const [savedSnapshot, setSavedSnapshot] = useState<TreasureHuntSaveState | null>(
    () => loadTreasureHuntSave()
  );
  const [record, setRecord] = useState<ArcadeGameRecord>(() =>
    getArcadeGameRecord('treasure_hunt')
  );
  const [playerNames, setPlayerNames] = useState<string[]>(() =>
    getAllArcadePlayerNames()
  );

  // Mutable game state held in refs; React state updates only on discrete changes
  const phaseRef = useRef<GamePhase>('START');
  const saveReturnPhaseRef = useRef<'PAUSED' | 'LEVEL_COMPLETE'>('PAUSED');
  const gameRef = useRef<TreasureHuntSaveState | null>(null);
  const pendingNextLevelRef = useRef<TreasureHuntSaveState | null>(null);
  const activePlayerRef = useRef<string>(savedSnapshot?.playerName ?? 'Explorer');
  const allSavesRef = useRef<TreasureHuntSaveState[]>(allSaves);
  allSavesRef.current = allSaves;
  const startFocusRef = useRef<number>(0);
  const continueFocusRef = useRef<number>(0);
  const pauseFocusRef = useRef<number>(0);
  const completeFocusRef = useRef<number>(0);
  const noticeTimerRef = useRef<number | null>(null);
  const lastDirAtRef = useRef<number>(0);
  const lastDirRef = useRef<TreasureHuntDirection | null>(null);
  const lastMoveCommitAtRef = useRef<number>(0);
  const cameraScrollLockUntilRef = useRef<number>(0);
  const lastPlayerMoveAtRef = useRef<number>(0);
  const lastWallBreakAtRef = useRef<number>(0);

  const onBackToArcadeRef = useRef(onBackToArcade);
  onBackToArcadeRef.current = onBackToArcade;
  const onScoreSavedRef = useRef(onScoreSaved);
  onScoreSavedRef.current = onScoreSaved;

  const [phase, setPhase] = useState<GamePhase>('START');
  const [game, setGame] = useState<TreasureHuntSaveState | null>(null);
  const [activePlayer, setActivePlayer] = useState<string>(
    savedSnapshot?.playerName ?? 'Explorer'
  );
  const [avatarMap, setAvatarMap] = useState<Record<string, PlayerAvatar>>(() =>
    loadPlayerAvatars()
  );
  const [activeAvatar, setActiveAvatar] = useState<PlayerAvatar>(() =>
    getPlayerAvatar(savedSnapshot?.playerName ?? 'Explorer')
  );
  const [pickerAvatar, setPickerAvatar] = useState<PlayerAvatar>(() =>
    ({ ...DEFAULT_PLAYER_AVATAR })
  );
  const [avatarDraft, setAvatarDraft] = useState<PlayerAvatar>(() =>
    ({ ...DEFAULT_PLAYER_AVATAR })
  );
  const [avatarModalFocus, setAvatarModalFocus] = useState<AvatarModalFocus>({
    kind: 'char',
    index: 0,
  });
  const [playerNameInput, setPlayerNameInput] = useState<string>('');
  const [nameFocus, setNameFocus] = useState<NamePickerFocus>({ kind: 'input' });
  const [startFocus, setStartFocus] = useState<number>(0);
  const [continueFocus, setContinueFocus] = useState<number>(0);
  const [pauseFocus, setPauseFocus] = useState<number>(0);
  const [completeFocus, setCompleteFocus] = useState<number>(0);
  const [notice, setNotice] = useState<string | null>(null);
  const boardStageRef = useRef<HTMLDivElement | null>(null);
  const mazeStripRef = useRef<HTMLDivElement | null>(null);
  const avatarLayerRef = useRef<HTMLDivElement | null>(null);
  const avatarBumpRef = useRef<HTMLDivElement | null>(null);
  const prevMoveRef = useRef<{
    level: number;
    camX: number;
    camY: number;
    playerX: number;
    playerY: number;
  } | null>(null);
  const stripAnimRef = useRef<Animation | null>(null);
  const avatarAnimRef = useRef<Animation | null>(null);
  const bumpAnimRef = useRef<Animation | null>(null);
  const [tileSize, setTileSize] = useState<number>(() => {
    if (typeof window === 'undefined') return 38;
    const availH = Math.max(240, window.innerHeight - 132);
    const availW = Math.max(280, window.innerWidth - 310);
    const byH = Math.floor((availH - (TREASURE_VIEW_ROWS - 1) * 2) / TREASURE_VIEW_ROWS);
    const byW = Math.floor((availW - (TREASURE_VIEW_COLS - 1) * 2) / TREASURE_VIEW_COLS);
    return Math.max(20, Math.min(52, byH, byW));
  });

  const triggerBump = useCallback((dir?: TreasureHuntDirection) => {
    const el = avatarBumpRef.current;
    if (!el || typeof el.animate !== 'function') return;
    if (
      document.documentElement.classList.contains('tv-anim-basic') ||
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    bumpAnimRef.current?.cancel();
    const bx = dir === 'left' ? -5 : dir === 'right' ? 5 : 0;
    const by = dir === 'up' ? -5 : dir === 'down' ? 5 : 0;
    const anim = el.animate(
      [
        { transform: 'translate3d(0, 0, 0)' },
        { transform: `translate3d(${bx}px, ${by}px, 0)` },
        { transform: 'translate3d(0, 0, 0)' },
      ],
      { duration: 95, easing: 'ease-out' }
    );
    bumpAnimRef.current = anim;
    anim.onfinish = () => {
      if (bumpAnimRef.current === anim) bumpAnimRef.current = null;
    };
  }, []);

  const playerNamesRef = useRef(playerNames);
  playerNamesRef.current = playerNames;
  const playerNameInputRef = useRef(playerNameInput);
  playerNameInputRef.current = playerNameInput;
  const nameFocusRef = useRef(nameFocus);
  nameFocusRef.current = nameFocus;
  const pickerAvatarRef = useRef(pickerAvatar);
  pickerAvatarRef.current = pickerAvatar;
  const pickerAvatarDirtyRef = useRef(false);
  const avatarDraftRef = useRef(avatarDraft);
  avatarDraftRef.current = avatarDraft;
  const avatarModalFocusRef = useRef(avatarModalFocus);
  avatarModalFocusRef.current = avatarModalFocus;

  const hasSave = savedSnapshot !== null;
  const bestLevel = record.highScore;

  const lookupAvatar = useCallback(
    (name?: string): PlayerAvatar => {
      if (!name || !name.trim()) return { ...DEFAULT_PLAYER_AVATAR };
      const found = avatarMap[name.trim().toLowerCase()];
      return found ? { ...found } : { ...DEFAULT_PLAYER_AVATAR };
    },
    [avatarMap]
  );

  const clearNoticeTimer = useCallback(() => {
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
  }, []);

  const blurNameInputClean = useCallback(() => {
    const el = nameInputRef.current;
    if (!el) return;
    armTextInputBorderOnly(el);
    if (document.activeElement === el) {
      el.blur();
    }
  }, []);

  const showBriefNotice = useCallback(
    (msg: string, ms: number = 1400) => {
      clearNoticeTimer();
      setNotice(msg);
      noticeTimerRef.current = window.setTimeout(() => {
        noticeTimerRef.current = null;
        setNotice(null);
      }, ms);
    },
    [clearNoticeTimer]
  );

  const updateBestLevel = useCallback((level: number, playerName?: string) => {
    const resolvedName =
      sanitizePlayerName(playerName ?? activePlayerRef.current) || 'Explorer';
    const res = recordArcadePlayerBest('treasure_hunt', resolvedName, level);
    setRecord(res.record);
    onScoreSavedRef.current?.(res.record);
  }, []);

  const startLevelState = useCallback(
    (nextState: TreasureHuntSaveState, chosenPlayer?: string, chosenAvatar?: PlayerAvatar) => {
      clearNoticeTimer();
      const resolvedName =
        sanitizePlayerName(
          chosenPlayer ?? nextState.playerName ?? activePlayerRef.current
        ) || 'Explorer';
      activePlayerRef.current = resolvedName;
      setActivePlayer(resolvedName);
      const resolvedAvatar = chosenAvatar
        ? { ...chosenAvatar }
        : getPlayerAvatar(resolvedName);
      if (chosenAvatar) {
        savePlayerAvatar(resolvedName, resolvedAvatar);
        setAvatarMap(loadPlayerAvatars());
      }
      setActiveAvatar(resolvedAvatar);
      const stamped: TreasureHuntSaveState = {
        ...nextState,
        playerName: resolvedName,
        bonusCoinsTotal: nextState.bonusCoinsTotal ?? 0,
      };
      pendingNextLevelRef.current = null;
      gameRef.current = stamped;
      phaseRef.current = 'PLAYING';
      setGame(stamped);
      setPhase('PLAYING');
      setNotice(null);
      updateBestLevel(stamped.level, resolvedName);
    },
    [clearNoticeTimer, updateBestLevel]
  );

  const openWhoPlaying = useCallback(() => {
    clearNoticeTimer();
    const names = getAllArcadePlayerNames();
    setPlayerNames(names);
    playerNamesRef.current = names;
    setAvatarMap(loadPlayerAvatars());
    setPlayerNameInput('');
    playerNameInputRef.current = '';
    const initialAvatar =
      names.length > 0 ? getPlayerAvatar(names[0]) : { ...DEFAULT_PLAYER_AVATAR };
    pickerAvatarDirtyRef.current = false;
    pickerAvatarRef.current = initialAvatar;
    setPickerAvatar(initialAvatar);
    const initialFocus: NamePickerFocus =
      names.length > 0 ? { kind: 'quick', index: 0 } : { kind: 'input' };
    nameFocusRef.current = initialFocus;
    setNameFocus(initialFocus);
    phaseRef.current = 'WHO_PLAYING';
    setPhase('WHO_PLAYING');
  }, [clearNoticeTimer]);

  const startNewGameAs = useCallback(
    (rawName: string, usePlayerSavedAvatar = false) => {
      blurNameInputClean();
      const cleanName = sanitizePlayerName(rawName) || 'Explorer';
      const chosenAvatar =
        usePlayerSavedAvatar &&
        !pickerAvatarDirtyRef.current &&
        hasSavedPlayerAvatar(cleanName)
          ? getPlayerAvatar(cleanName)
          : pickerAvatarRef.current;
      const fresh = generateTreasureLevel(1, undefined, {}, 0);
      startLevelState(fresh, cleanName, chosenAvatar);
    },
    [blurNameInputClean, startLevelState]
  );

  const openContinuePicker = useCallback(() => {
    clearNoticeTimer();
    const saves = loadTreasureHuntSaves();
    if (saves.length === 0) {
      openWhoPlaying();
      return;
    }
    setAllSaves(saves);
    allSavesRef.current = saves;
    setSavedSnapshot(saves[0] ?? null);
    continueFocusRef.current = 0;
    setContinueFocus(0);
    phaseRef.current = 'CONTINUE_PICKER';
    setPhase('CONTINUE_PICKER');
  }, [clearNoticeTimer, openWhoPlaying]);

  const continueSelectedSave = useCallback(
    (chosen: TreasureHuntSaveState) => {
      startLevelState(cloneSaveState(chosen), chosen.playerName);
    },
    [startLevelState]
  );

  const cancelContinuePicker = useCallback(() => {
    phaseRef.current = 'START';
    setPhase('START');
  }, []);

  const advanceToNextLevel = useCallback(() => {
    const cur = gameRef.current;
    if (!cur) {
      openWhoPlaying();
      return;
    }
    const next =
      pendingNextLevelRef.current ??
      generateTreasureLevel(
        cur.level + 1,
        cur.exitSide,
        cur.inventory,
        cur.bonusCoinsTotal ?? 0
      );
    pendingNextLevelRef.current = null;
    startLevelState(next, cur.playerName ?? activePlayerRef.current);
  }, [startLevelState, openWhoPlaying]);

  const restartCurrentRound = useCallback(() => {
    const cur = gameRef.current;
    if (!cur) {
      openWhoPlaying();
      return;
    }
    clearNoticeTimer();
    const nextInventory = { ...cur.inventory };
    if (cur.treasureCollected) {
      decrementInventory(nextInventory, cur.treasureKind, 1);
    }
    const collectedCoinsCount = (cur.bonusCoins ?? []).filter(
      (c) => c.collected
    ).length;
    const resetBonusCoinsTotal = Math.max(
      0,
      (cur.bonusCoinsTotal ?? 0) - collectedCoinsCount
    );
    const restoredGrid = cur.grid.map((row) => [...row]);
    const restoredBreakableWalls: BreakableWall[] = (cur.breakableWalls ?? []).map(
      (bw) => ({ x: bw.x, y: bw.y, hits: 0 })
    );
    for (const broken of cur.brokenWalls ?? []) {
      if (!isOuterMazeWall(broken.x, broken.y, cur.size)) {
        restoredGrid[broken.y][broken.x] = 0;
        if (broken.wasBreakable) {
          restoredBreakableWalls.push({ x: broken.x, y: broken.y, hits: 0 });
        }
      }
    }
    const resetState: TreasureHuntSaveState = {
      ...cur,
      grid: restoredGrid,
      playerPos: { x: cur.entrancePos.x, y: cur.entrancePos.y },
      treasureCollected: false,
      inventory: nextInventory,
      bonusCoinsTotal: resetBonusCoinsTotal,
      bonusCoins: (cur.bonusCoins ?? []).map((c) => ({
        ...c,
        collected: false,
      })),
      switches: (cur.switches ?? []).map((s) => ({
        ...s,
        switchPos: { ...s.switchPos },
        gatePos: { ...s.gatePos },
        activated: false,
      })),
      doors: (cur.doors ?? []).map((d) => ({
        ...d,
        pos: { ...d.pos },
        opened: false,
      })),
      keys: (cur.keys ?? []).map((k) => ({
        ...k,
        pos: { ...k.pos },
        collected: false,
      })),
      heldKeys: [],
      breakableWalls: restoredBreakableWalls,
      brokenWalls: [],
      vaultWalls: (cur.vaultWalls ?? []).map((vw) => ({ ...vw })),
      pickaxe: cur.pickaxe
        ? { pos: { ...cur.pickaxe.pos }, collected: false }
        : null,
      extraPickaxes: (cur.extraPickaxes ?? []).map((p) => ({
        pos: { ...p.pos },
        collected: false,
      })),
      hasPickaxe: false,
      pickaxeUses: 0,
      camera: centerCameraOn(cur.entrancePos, cur.size),
      updatedAt: Date.now(),
    };
    pendingNextLevelRef.current = null;
    gameRef.current = resetState;
    phaseRef.current = 'PLAYING';
    setGame(resetState);
    setPhase('PLAYING');
    setNotice(null);
  }, [clearNoticeTimer, openWhoPlaying]);

  const openSaveNamePrompt = useCallback(() => {
    clearNoticeTimer();
    const curPhase = phaseRef.current;
    saveReturnPhaseRef.current =
      curPhase === 'LEVEL_COMPLETE' ? 'LEVEL_COMPLETE' : 'PAUSED';
    const names = getAllArcadePlayerNames();
    setPlayerNames(names);
    playerNamesRef.current = names;
    setAvatarMap(loadPlayerAvatars());
    const prefill =
      sanitizePlayerName(
        gameRef.current?.playerName ?? activePlayerRef.current
      ) || '';
    setPlayerNameInput(prefill);
    playerNameInputRef.current = prefill;
    const initialAvatar = getPlayerAvatar(prefill || activePlayerRef.current);
    pickerAvatarDirtyRef.current = false;
    pickerAvatarRef.current = initialAvatar;
    setPickerAvatar(initialAvatar);
    const initialFocus: NamePickerFocus = prefill
      ? { kind: 'primary' }
      : names.length > 0
      ? { kind: 'quick', index: 0 }
      : { kind: 'input' };
    nameFocusRef.current = initialFocus;
    setNameFocus(initialFocus);
    phaseRef.current = 'SAVE_NAME';
    setPhase('SAVE_NAME');
  }, [clearNoticeTimer]);

  const commitSaveAndExit = useCallback(
    (rawName: string, usePlayerSavedAvatar = false) => {
      blurNameInputClean();
      clearNoticeTimer();
      const cleanName =
        sanitizePlayerName(rawName) ||
        sanitizePlayerName(activePlayerRef.current) ||
        'Explorer';
      activePlayerRef.current = cleanName;
      setActivePlayer(cleanName);
      const chosenAvatar =
        usePlayerSavedAvatar &&
        !pickerAvatarDirtyRef.current &&
        hasSavedPlayerAvatar(cleanName)
          ? getPlayerAvatar(cleanName)
          : pickerAvatarRef.current;
      savePlayerAvatar(cleanName, chosenAvatar);
      setAvatarMap(loadPlayerAvatars());
      setActiveAvatar(chosenAvatar);
      const cur = gameRef.current;
      if (cur) {
        const toSave: TreasureHuntSaveState =
          saveReturnPhaseRef.current === 'LEVEL_COMPLETE'
            ? {
                ...(pendingNextLevelRef.current ??
                  generateTreasureLevel(
                    cur.level + 1,
                    cur.exitSide,
                    cur.inventory,
                    cur.bonusCoinsTotal ?? 0
                  )),
                playerName: cleanName,
                bonusCoinsTotal: cur.bonusCoinsTotal ?? 0,
                updatedAt: Date.now(),
              }
            : {
                ...cur,
                playerName: cleanName,
                bonusCoinsTotal: cur.bonusCoinsTotal ?? 0,
                updatedAt: Date.now(),
              };
        saveTreasureHuntState(toSave);
        setAllSaves(loadTreasureHuntSaves());
        setSavedSnapshot(toSave);
        updateBestLevel(cur.level, cleanName);
      }
      onBackToArcadeRef.current();
    },
    [blurNameInputClean, clearNoticeTimer, updateBestLevel]
  );

  const cancelSaveNamePrompt = useCallback(() => {
    blurNameInputClean();
    const backTo = saveReturnPhaseRef.current;
    phaseRef.current = backTo;
    setPhase(backTo);
  }, [blurNameInputClean]);

  const cancelWhoPlaying = useCallback(() => {
    blurNameInputClean();
    phaseRef.current = 'START';
    setPhase('START');
  }, [blurNameInputClean]);

  const exitGame = useCallback(() => {
    blurNameInputClean();
    clearNoticeTimer();
    onBackToArcadeRef.current();
  }, [blurNameInputClean, clearNoticeTimer]);

  const openPause = useCallback(() => {
    if (phaseRef.current !== 'PLAYING') return;
    clearNoticeTimer();
    pauseFocusRef.current = 0;
    setPauseFocus(0);
    phaseRef.current = 'PAUSED';
    setPhase('PAUSED');
  }, [clearNoticeTimer]);

  useEffect(() => {
    const suspendForBackground = () => {
      clearNoticeTimer();
      openPause();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState !== 'visible') {
        suspendForBackground();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', suspendForBackground);
    window.addEventListener('tv-app-background', suspendForBackground);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', suspendForBackground);
      window.removeEventListener('tv-app-background', suspendForBackground);
      clearNoticeTimer();
      nameInputRef.current = null;
      gameRef.current = null;
      pendingNextLevelRef.current = null;
      allSavesRef.current = [];
    };
  }, [clearNoticeTimer, openPause]);

  const closePause = useCallback(() => {
    if (phaseRef.current !== 'PAUSED') return;
    phaseRef.current = 'PLAYING';
    setPhase('PLAYING');
  }, []);

  const openAvatarPicker = useCallback(() => {
    const current = getPlayerAvatar(
      gameRef.current?.playerName ?? activePlayerRef.current
    );
    avatarDraftRef.current = current;
    setAvatarDraft(current);
    const charIdx = Math.max(
      0,
      AVATAR_CHARACTERS.findIndex((c) => c.id === current.character)
    );
    const initialFocus: AvatarModalFocus = { kind: 'char', index: charIdx };
    avatarModalFocusRef.current = initialFocus;
    setAvatarModalFocus(initialFocus);
    phaseRef.current = 'AVATAR_PICKER';
    setPhase('AVATAR_PICKER');
  }, []);

  const cancelAvatarPicker = useCallback(() => {
    phaseRef.current = 'PAUSED';
    setPhase('PAUSED');
  }, []);

  const saveAvatarPicker = useCallback(() => {
    const targetName =
      sanitizePlayerName(
        gameRef.current?.playerName ?? activePlayerRef.current
      ) || 'Explorer';
    const nextAvatar = { ...avatarDraftRef.current };
    savePlayerAvatar(targetName, nextAvatar);
    setAvatarMap(loadPlayerAvatars());
    setActiveAvatar(nextAvatar);
    phaseRef.current = 'PAUSED';
    setPhase('PAUSED');
  }, []);

  const handlePauseSelect = useCallback(
    (id: PauseMenuOption['id']) => {
      if (id === 'continue') {
        closePause();
      } else if (id === 'change-avatar') {
        openAvatarPicker();
      } else if (id === 'restart') {
        restartCurrentRound();
      } else if (id === 'save-exit') {
        openSaveNamePrompt();
      } else if (id === 'exit') {
        exitGame();
      }
    },
    [closePause, openAvatarPicker, restartCurrentRound, openSaveNamePrompt, exitGame]
  );

  const attemptMove = useCallback(
    (dir: TreasureHuntDirection, isRepeat: boolean = false) => {
      if (phaseRef.current !== 'PLAYING') return;
      const cur = gameRef.current;
      if (!cur) return;

      const dx = dir === 'left' ? -1 : dir === 'right' ? 1 : 0;
      const dy = dir === 'up' ? -1 : dir === 'down' ? 1 : 0;
      const nx = cur.playerPos.x + dx;
      const ny = cur.playerPos.y + dy;

      if (nx < 0 || ny < 0 || nx >= cur.size || ny >= cur.size) {
        triggerBump(dir);
        return;
      }

      const switches = cur.switches ?? [];
      const doors = cur.doors ?? [];
      const keys = cur.keys ?? [];
      const bonusCoins = cur.bonusCoins ?? [];
      const portals = cur.portals ?? [];
      const breakableWalls = cur.breakableWalls ?? [];
      const brokenWalls = cur.brokenWalls ?? [];
      const vaultWalls = cur.vaultWalls ?? [];
      let nextPickaxe = cur.pickaxe ?? null;
      let nextExtraPickaxes = cur.extraPickaxes ?? [];
      let nextPickaxeUses =
        typeof cur.pickaxeUses === 'number'
          ? Math.max(0, Math.floor(cur.pickaxeUses))
          : cur.hasPickaxe
          ? PICKAXE_MAX_USES
          : 0;
      let nextHasPickaxe = Boolean(cur.hasPickaxe) && nextPickaxeUses > 0;

      // Wall collision: outer borders never break; Pickaxe breaks grey bricks in 1 hit (0 uses) and non-vault solid walls in 1 hit (-1 use); bare-handed cracks grey bricks over 3 hits
      if (cur.grid[ny][nx] !== 1) {
        if (isOuterMazeWall(nx, ny, cur.size)) {
          triggerBump(dir);
          return;
        }

        const bwIdx = breakableWalls.findIndex((bw) => bw.x === nx && bw.y === ny);
        const isVaultWall = vaultWalls.some((vw) => vw.x === nx && vw.y === ny);
        const nowMs = performance.now();

        if (nextHasPickaxe && nextPickaxeUses > 0) {
          if (isVaultWall) {
            triggerBump(dir);
            showBriefNotice('Vault wall — find the Key!');
            return;
          }
          // Require a deliberate fresh press to spend pickaxe uses so walking/holding or camera-scroll bounces never smash walls accidentally
          const isGreyBrick = bwIdx >= 0;
          if (
            isRepeat ||
            (!isGreyBrick &&
              (nowMs - lastPlayerMoveAtRef.current < 320 ||
                nowMs - lastWallBreakAtRef.current < 300))
          ) {
            triggerBump(dir);
            return;
          }
          const nextGrid = cur.grid.map((row, ry) =>
            ry === ny ? row.map((cell, rx) => (rx === nx ? 1 : cell)) : row
          );
          const nextBreakable = isGreyBrick
            ? breakableWalls.filter((_, idx) => idx !== bwIdx)
            : breakableWalls;
          const nextBroken = [
            ...brokenWalls,
            { x: nx, y: ny, ...(isGreyBrick ? { wasBreakable: true } : {}) },
          ];
          const remainingUses = isGreyBrick
            ? nextPickaxeUses
            : Math.max(0, nextPickaxeUses - 1);
          const stillHasPickaxe = remainingUses > 0;
          const updatedWall: TreasureHuntSaveState = {
            ...cur,
            grid: nextGrid,
            breakableWalls: nextBreakable,
            brokenWalls: nextBroken,
            hasPickaxe: stillHasPickaxe,
            pickaxeUses: remainingUses,
            updatedAt: Date.now(),
          };
          lastWallBreakAtRef.current = nowMs;
          gameRef.current = updatedWall;
          setGame(updatedWall);
          triggerBump(dir);
          showBriefNotice(
            isGreyBrick
              ? 'Brick broken! (No pickaxe use)'
              : stillHasPickaxe
              ? `Wall broken! (${remainingUses} ${remainingUses === 1 ? 'use' : 'uses'} left)`
              : 'Wall broken! Pickaxe broke!'
          );
          return;
        }

        if (bwIdx >= 0) {
          const targetWall = breakableWalls[bwIdx];
          if (targetWall.hits >= 2) {
            const nextGrid = cur.grid.map((row, ry) =>
              ry === ny ? row.map((cell, rx) => (rx === nx ? 1 : cell)) : row
            );
            const nextBreakable = breakableWalls.filter((_, idx) => idx !== bwIdx);
            const nextBroken = [
              ...brokenWalls,
              { x: nx, y: ny, wasBreakable: true },
            ];
            const updatedWall: TreasureHuntSaveState = {
              ...cur,
              grid: nextGrid,
              breakableWalls: nextBreakable,
              brokenWalls: nextBroken,
              updatedAt: Date.now(),
            };
            gameRef.current = updatedWall;
            setGame(updatedWall);
            triggerBump(dir);
            showBriefNotice('Wall broken!');
            return;
          }
          const nextHits: 1 | 2 = targetWall.hits === 0 ? 1 : 2;
          const nextBreakable = breakableWalls.map((bw, idx) =>
            idx === bwIdx ? { ...bw, hits: nextHits } : bw
          );
          const updatedWall: TreasureHuntSaveState = {
            ...cur,
            breakableWalls: nextBreakable,
            updatedAt: Date.now(),
          };
          gameRef.current = updatedWall;
          setGame(updatedWall);
          triggerBump(dir);
          showBriefNotice(
            nextHits === 1 ? 'Crack! (2 hits left)' : 'Almost broken! (1 hit left)'
          );
          return;
        }

        triggerBump(dir);
        return;
      }

      let nextHeldKeys = cur.heldKeys ?? [];
      let nextDoors: LockedDoor[] = doors;
      let nextKeys: MazeKey[] = keys;
      let nextSwitches: SwitchGate[] = switches;
      let nextBonusCoins: BonusCoin[] = bonusCoins;

      // Closed teal gate blocks movement until its switch is pressed
      const blockingGate = switches.find(
        (s) => !s.activated && s.gatePos.x === nx && s.gatePos.y === ny
      );
      if (blockingGate) {
        triggerBump(dir);
        showBriefNotice('Find the Teal Switch!');
        return;
      }

      // Unopened locked door requires consuming one matching key
      let doorUnlockedNotice: string | null = null;
      const lockedDoor = doors.find(
        (d) => !d.opened && d.pos.x === nx && d.pos.y === ny
      );
      if (lockedDoor) {
        const keyIdx = nextHeldKeys.indexOf(lockedDoor.color);
        if (keyIdx === -1) {
          triggerBump(dir);
          showBriefNotice(`Find the ${labelForKey(lockedDoor.color)} Key first!`);
          return;
        }
        nextHeldKeys = nextHeldKeys.filter((_, idx) => idx !== keyIdx);
        nextDoors = doors.map((d) =>
          d.color === lockedDoor.color && samePoint(d.pos, lockedDoor.pos)
            ? { ...d, opened: true }
            : d
        );
        doorUnlockedNotice = `${labelForKey(lockedDoor.color)} Door unlocked!`;
      }

      let nextPlayer = { x: nx, y: ny };
      let nextCamera = updateCameraForMove(
        cur.camera,
        nextPlayer,
        dir,
        cur.size,
        TREASURE_VIEW_COLS,
        TREASURE_VIEW_ROWS
      );

      let nextCollected = cur.treasureCollected;
      let nextInventory = cur.inventory;
      let nextBonusCoinsTotal = cur.bonusCoinsTotal ?? 0;
      let stepNotice: string | null = doorUnlockedNotice;

      // Bonus coin in dead end is tracked separately from the main Coin prize
      const coinHere = bonusCoins.find(
        (c) => !c.collected && c.x === nextPlayer.x && c.y === nextPlayer.y
      );
      if (coinHere) {
        nextBonusCoins = bonusCoins.map((c) =>
          c.x === coinHere.x && c.y === coinHere.y
            ? { ...c, collected: true }
            : c
        );
        nextBonusCoinsTotal += 1;
        const levelFoundNow = nextBonusCoins.filter((c) => c.collected).length;
        if (!stepNotice) {
          stepNotice = `+1 Bonus Coin! (${levelFoundNow}/${nextBonusCoins.length})`;
        }
      }

      // Key pickup goes into heldKeys strip
      const keyHere = keys.find(
        (k) => !k.collected && samePoint(k.pos, nextPlayer)
      );
      if (keyHere) {
        nextKeys = keys.map((k) =>
          k.color === keyHere.color && samePoint(k.pos, keyHere.pos)
            ? { ...k, collected: true }
            : k
        );
        nextHeldKeys = [...nextHeldKeys, keyHere.color];
        stepNotice = `Picked up ${labelForKey(keyHere.color)} Key!`;
      }

      // Floor switch permanently opens its matching teal gate
      const switchHere = switches.find(
        (s) => !s.activated && samePoint(s.switchPos, nextPlayer)
      );
      if (switchHere) {
        nextSwitches = switches.map((s) =>
          s.id === switchHere.id ? { ...s, activated: true } : s
        );
        stepNotice = 'Teal Gate opened!';
      }

      // Level-only Pickaxe pickup (Level 10+, 5 uses each; 2nd pickaxe on Level 21+ large maps)
      if (
        nextPickaxe &&
        !nextPickaxe.collected &&
        samePoint(nextPickaxe.pos, nextPlayer)
      ) {
        nextPickaxe = { ...nextPickaxe, collected: true };
        const wasHolding = nextHasPickaxe && nextPickaxeUses > 0;
        nextPickaxeUses = wasHolding
          ? nextPickaxeUses + PICKAXE_MAX_USES
          : PICKAXE_MAX_USES;
        nextHasPickaxe = true;
        stepNotice = wasHolding
          ? `Picked up Pickaxe! (+${PICKAXE_MAX_USES} uses, ${nextPickaxeUses} left)`
          : `Picked up Pickaxe! (${PICKAXE_MAX_USES} uses)`;
      } else {
        const extraIdx = nextExtraPickaxes.findIndex(
          (p) => !p.collected && samePoint(p.pos, nextPlayer)
        );
        if (extraIdx >= 0) {
          nextExtraPickaxes = nextExtraPickaxes.map((p, idx) =>
            idx === extraIdx ? { ...p, collected: true } : p
          );
          const wasHolding = nextHasPickaxe && nextPickaxeUses > 0;
          nextPickaxeUses = wasHolding
            ? nextPickaxeUses + PICKAXE_MAX_USES
            : PICKAXE_MAX_USES;
          nextHasPickaxe = true;
          stepNotice = wasHolding
            ? `Picked up Pickaxe! (+${PICKAXE_MAX_USES} uses, ${nextPickaxeUses} left)`
            : `Picked up Pickaxe! (${PICKAXE_MAX_USES} uses)`;
        }
      }

      // Main treasure pickup
      if (!cur.treasureCollected && samePoint(nextPlayer, cur.treasurePos)) {
        nextCollected = true;
        nextInventory = {
          ...nextInventory,
          [cur.treasureKind]: (nextInventory[cur.treasureKind] ?? 0) + 1,
        };
        stepNotice = `Found the ${labelForTreasure(cur.treasureKind)}! Head to the Exit.`;
      }

      // Teleporter portal warps once to partner pad with no bounce-back
      const portalHere = portals.find(
        (p) => samePoint(p.a, nextPlayer) || samePoint(p.b, nextPlayer)
      );
      if (portalHere) {
        const destination = samePoint(portalHere.a, nextPlayer)
          ? portalHere.b
          : portalHere.a;
        nextPlayer = { x: destination.x, y: destination.y };
        nextCamera = centerCameraOn(
          nextPlayer,
          cur.size,
          TREASURE_VIEW_COLS,
          TREASURE_VIEW_ROWS
        );
        if (!stepNotice) stepNotice = 'Teleported!';
      }

      const wasAllPickupsCollected =
        cur.treasureCollected &&
        bonusCoins.every((c) => c.collected) &&
        keys.every((k) => k.collected) &&
        (!cur.pickaxe || cur.pickaxe.collected) &&
        (cur.extraPickaxes ?? []).every((p) => p.collected);
      const isNowAllPickupsCollected =
        nextCollected &&
        nextBonusCoins.every((c) => c.collected) &&
        nextKeys.every((k) => k.collected) &&
        (!nextPickaxe || nextPickaxe.collected) &&
        nextExtraPickaxes.every((p) => p.collected);
      if (!wasAllPickupsCollected && isNowAllPickupsCollected) {
        stepNotice = !cur.treasureCollected
          ? `Found the ${labelForTreasure(cur.treasureKind)}! All pickups collected — head to the Exit!`
          : 'All pickups collected! Head to the Exit!';
      }

      const updated: TreasureHuntSaveState = {
        ...cur,
        playerPos: nextPlayer,
        camera: nextCamera,
        treasureCollected: nextCollected,
        inventory: nextInventory,
        bonusCoins: nextBonusCoins,
        bonusCoinsTotal: nextBonusCoinsTotal,
        switches: nextSwitches,
        doors: nextDoors,
        keys: nextKeys,
        heldKeys: nextHeldKeys,
        pickaxe: nextPickaxe,
        extraPickaxes: nextExtraPickaxes,
        hasPickaxe: nextHasPickaxe,
        pickaxeUses: nextPickaxeUses,
        updatedAt: Date.now(),
      };
      lastPlayerMoveAtRef.current = performance.now();
      gameRef.current = updated;
      setGame(updated);

      if (samePoint(nextPlayer, cur.exitPos)) {
        if (nextCollected) {
          clearNoticeTimer();
          const playerName =
            sanitizePlayerName(cur.playerName ?? activePlayerRef.current) ||
            'Explorer';
          updateBestLevel(cur.level, playerName);
          // Auto-save next level immediately so progress survives unexpected exits
          const autoSavedNext: TreasureHuntSaveState = {
            ...generateTreasureLevel(
              cur.level + 1,
              cur.exitSide,
              nextInventory,
              nextBonusCoinsTotal
            ),
            playerName,
            updatedAt: Date.now(),
          };
          pendingNextLevelRef.current = autoSavedNext;
          saveTreasureHuntState(autoSavedNext);
          setAllSaves(loadTreasureHuntSaves());
          setSavedSnapshot(autoSavedNext);
          completeFocusRef.current = 0;
          setCompleteFocus(0);
          phaseRef.current = 'LEVEL_COMPLETE';
          setPhase('LEVEL_COMPLETE');
          setNotice(null);
          return;
        }
        const closedDoor = nextDoors.find((d) => !d.opened);
        if (closedDoor) {
          showBriefNotice(
            `Unlock the ${labelForKey(closedDoor.color)} Door first!`
          );
        } else {
          showBriefNotice(`Find the ${labelForTreasure(cur.treasureKind)} first!`);
        }
        return;
      }

      if (stepNotice) {
        showBriefNotice(stepNotice);
      }
    },
    [showBriefNotice, clearNoticeTimer, updateBestLevel, triggerBump]
  );

  const handleDirection = useCallback(
    (dir: TreasureHuntDirection, options?: { isRepeat?: boolean }) => {
      const curPhase = phaseRef.current;
      const isRepeat = Boolean(options?.isRepeat);
      const nowMs = performance.now();
      if (curPhase === 'PLAYING') {
        // Ignore queued repeats while a camera scroll is still committing/gliding
        if (isRepeat && nowMs < cameraScrollLockUntilRef.current) {
          return;
        }
        const sameDir = lastDirRef.current === dir;
        if (
          sameDir &&
          (nowMs - lastDirAtRef.current < (isRepeat ? 140 : 120) ||
            nowMs - lastMoveCommitAtRef.current < (isRepeat ? 150 : 130))
        ) {
          return;
        }
      } else if (lastDirRef.current === dir && nowMs - lastDirAtRef.current < 90) {
        return;
      }
      lastDirRef.current = dir;
      lastDirAtRef.current = nowMs;

      if (curPhase === 'START') {
        const optionCount = hasSave ? 3 : 2;
        setStartFocus((prev) => {
          const next =
            dir === 'up' || dir === 'left'
              ? (prev - 1 + optionCount) % optionCount
              : (prev + 1) % optionCount;
          startFocusRef.current = next;
          return next;
        });
        return;
      }

      if (curPhase === 'CONTINUE_PICKER') {
        // Items: each saved player game + trailing "Back" button
        const optionCount = allSavesRef.current.length + 1;
        setContinueFocus((prev) => {
          const next =
            dir === 'up' || dir === 'left'
              ? (prev - 1 + optionCount) % optionCount
              : (prev + 1) % optionCount;
          continueFocusRef.current = next;
          return next;
        });
        return;
      }

      if (curPhase === 'WHO_PLAYING' || curPhase === 'SAVE_NAME') {
        const names = playerNamesRef.current;
        const current = nameFocusRef.current;
        const hasQuick = names.length > 0;
        let next: NamePickerFocus = current;

        if (current.kind === 'quick') {
          if (dir === 'left' && current.index > 0) {
            next = { kind: 'quick', index: current.index - 1 };
          } else if (dir === 'right' && current.index < names.length - 1) {
            next = { kind: 'quick', index: current.index + 1 };
          } else if (dir === 'down') {
            next = { kind: 'input' };
          }
          if (next.kind === 'quick' && !pickerAvatarDirtyRef.current) {
            const matchedName = names[next.index];
            if (matchedName) {
              const av = getPlayerAvatar(matchedName);
              pickerAvatarRef.current = av;
              setPickerAvatar(av);
            }
          }
        } else if (current.kind === 'input') {
          if (dir === 'up' && hasQuick) {
            next = { kind: 'quick', index: 0 };
          } else if (dir === 'down') {
            const ci = Math.max(
              0,
              AVATAR_CHARACTERS.findIndex(
                (c) => c.id === pickerAvatarRef.current.character
              )
            );
            next = { kind: 'char', index: ci };
          }
        } else if (current.kind === 'char') {
          if (dir === 'left') {
            const idx =
              (current.index - 1 + AVATAR_CHARACTERS.length) %
              AVATAR_CHARACTERS.length;
            next = { kind: 'char', index: idx };
            const updated: PlayerAvatar = {
              ...pickerAvatarRef.current,
              character: AVATAR_CHARACTERS[idx].id,
            };
            pickerAvatarDirtyRef.current = true;
            pickerAvatarRef.current = updated;
            setPickerAvatar(updated);
          } else if (dir === 'right') {
            const idx = (current.index + 1) % AVATAR_CHARACTERS.length;
            next = { kind: 'char', index: idx };
            const updated: PlayerAvatar = {
              ...pickerAvatarRef.current,
              character: AVATAR_CHARACTERS[idx].id,
            };
            pickerAvatarDirtyRef.current = true;
            pickerAvatarRef.current = updated;
            setPickerAvatar(updated);
          } else if (dir === 'up') {
            next = { kind: 'input' };
          } else if (dir === 'down') {
            const ci = Math.max(
              0,
              AVATAR_COLORS.findIndex(
                (c) => c.id === pickerAvatarRef.current.color
              )
            );
            next = { kind: 'color', index: ci };
          }
        } else if (current.kind === 'color') {
          if (dir === 'left') {
            const idx =
              (current.index - 1 + AVATAR_COLORS.length) % AVATAR_COLORS.length;
            next = { kind: 'color', index: idx };
            const updated: PlayerAvatar = {
              ...pickerAvatarRef.current,
              color: AVATAR_COLORS[idx].id,
            };
            pickerAvatarDirtyRef.current = true;
            pickerAvatarRef.current = updated;
            setPickerAvatar(updated);
          } else if (dir === 'right') {
            const idx = (current.index + 1) % AVATAR_COLORS.length;
            next = { kind: 'color', index: idx };
            const updated: PlayerAvatar = {
              ...pickerAvatarRef.current,
              color: AVATAR_COLORS[idx].id,
            };
            pickerAvatarDirtyRef.current = true;
            pickerAvatarRef.current = updated;
            setPickerAvatar(updated);
          } else if (dir === 'up') {
            const ci = Math.max(
              0,
              AVATAR_CHARACTERS.findIndex(
                (c) => c.id === pickerAvatarRef.current.character
              )
            );
            next = { kind: 'char', index: ci };
          } else if (dir === 'down') {
            next = { kind: 'primary' };
          }
        } else if (current.kind === 'primary') {
          if (dir === 'up') {
            const ci = Math.max(
              0,
              AVATAR_COLORS.findIndex(
                (c) => c.id === pickerAvatarRef.current.color
              )
            );
            next = { kind: 'color', index: ci };
          } else if (dir === 'right' || dir === 'down') {
            next = { kind: 'cancel' };
          }
        } else if (current.kind === 'cancel') {
          if (dir === 'up') {
            const ci = Math.max(
              0,
              AVATAR_COLORS.findIndex(
                (c) => c.id === pickerAvatarRef.current.color
              )
            );
            next = { kind: 'color', index: ci };
          } else if (dir === 'left') {
            next = { kind: 'primary' };
          }
        }

        nameFocusRef.current = next;
        setNameFocus(next);
        return;
      }

      if (curPhase === 'AVATAR_PICKER') {
        const current = avatarModalFocusRef.current;
        let next: AvatarModalFocus = current;

        if (current.kind === 'char') {
          if (dir === 'left') {
            const idx =
              (current.index - 1 + AVATAR_CHARACTERS.length) %
              AVATAR_CHARACTERS.length;
            next = { kind: 'char', index: idx };
            const updated: PlayerAvatar = {
              ...avatarDraftRef.current,
              character: AVATAR_CHARACTERS[idx].id,
            };
            avatarDraftRef.current = updated;
            setAvatarDraft(updated);
          } else if (dir === 'right') {
            const idx = (current.index + 1) % AVATAR_CHARACTERS.length;
            next = { kind: 'char', index: idx };
            const updated: PlayerAvatar = {
              ...avatarDraftRef.current,
              character: AVATAR_CHARACTERS[idx].id,
            };
            avatarDraftRef.current = updated;
            setAvatarDraft(updated);
          } else if (dir === 'down') {
            const ci = Math.max(
              0,
              AVATAR_COLORS.findIndex((c) => c.id === avatarDraftRef.current.color)
            );
            next = { kind: 'color', index: ci };
          }
        } else if (current.kind === 'color') {
          if (dir === 'left') {
            const idx =
              (current.index - 1 + AVATAR_COLORS.length) % AVATAR_COLORS.length;
            next = { kind: 'color', index: idx };
            const updated: PlayerAvatar = {
              ...avatarDraftRef.current,
              color: AVATAR_COLORS[idx].id,
            };
            avatarDraftRef.current = updated;
            setAvatarDraft(updated);
          } else if (dir === 'right') {
            const idx = (current.index + 1) % AVATAR_COLORS.length;
            next = { kind: 'color', index: idx };
            const updated: PlayerAvatar = {
              ...avatarDraftRef.current,
              color: AVATAR_COLORS[idx].id,
            };
            avatarDraftRef.current = updated;
            setAvatarDraft(updated);
          } else if (dir === 'up') {
            const ci = Math.max(
              0,
              AVATAR_CHARACTERS.findIndex(
                (c) => c.id === avatarDraftRef.current.character
              )
            );
            next = { kind: 'char', index: ci };
          } else if (dir === 'down') {
            next = { kind: 'done' };
          }
        } else if (current.kind === 'done') {
          if (dir === 'up') {
            const ci = Math.max(
              0,
              AVATAR_COLORS.findIndex((c) => c.id === avatarDraftRef.current.color)
            );
            next = { kind: 'color', index: ci };
          } else if (dir === 'right' || dir === 'down') {
            next = { kind: 'cancel' };
          }
        } else if (current.kind === 'cancel') {
          if (dir === 'up') {
            const ci = Math.max(
              0,
              AVATAR_COLORS.findIndex((c) => c.id === avatarDraftRef.current.color)
            );
            next = { kind: 'color', index: ci };
          } else if (dir === 'left') {
            next = { kind: 'done' };
          }
        }

        avatarModalFocusRef.current = next;
        setAvatarModalFocus(next);
        return;
      }

      if (curPhase === 'PAUSED') {
        setPauseFocus((prev) => {
          const next =
            dir === 'up' || dir === 'left'
              ? (prev - 1 + PAUSE_OPTIONS.length) % PAUSE_OPTIONS.length
              : (prev + 1) % PAUSE_OPTIONS.length;
          pauseFocusRef.current = next;
          return next;
        });
        return;
      }

      if (curPhase === 'LEVEL_COMPLETE') {
        setCompleteFocus((prev) => {
          const next =
            dir === 'up' || dir === 'left'
              ? (prev - 1 + 3) % 3
              : (prev + 1) % 3;
          completeFocusRef.current = next;
          return next;
        });
        return;
      }

      attemptMove(dir, isRepeat);
    },
    [hasSave, attemptMove]
  );

  const handleConfirm = useCallback(() => {
    const curPhase = phaseRef.current;

    if (curPhase === 'START') {
      const idx = startFocusRef.current;
      if (hasSave) {
        if (idx === 0) openContinuePicker();
        else if (idx === 1) openWhoPlaying();
        else exitGame();
      } else {
        if (idx === 0) openWhoPlaying();
        else exitGame();
      }
      return;
    }

    if (curPhase === 'CONTINUE_PICKER') {
      const idx = continueFocusRef.current;
      const saves = allSavesRef.current;
      if (idx < saves.length) {
        continueSelectedSave(saves[idx]);
      } else {
        cancelContinuePicker();
      }
      return;
    }

    if (curPhase === 'WHO_PLAYING' || curPhase === 'SAVE_NAME') {
      const current = nameFocusRef.current;
      if (current.kind === 'quick') {
        const chosen = playerNamesRef.current[current.index];
        if (chosen) {
          if (curPhase === 'WHO_PLAYING') startNewGameAs(chosen, true);
          else commitSaveAndExit(chosen, true);
        }
      } else if (current.kind === 'input') {
        if (nameInputRef.current) {
          activateTextInputEdit(nameInputRef.current);
        }
      } else if (current.kind === 'char') {
        const chosenChar = AVATAR_CHARACTERS[current.index]?.id;
        if (chosenChar) {
          const updated: PlayerAvatar = {
            ...pickerAvatarRef.current,
            character: chosenChar,
          };
          pickerAvatarDirtyRef.current = true;
          pickerAvatarRef.current = updated;
          setPickerAvatar(updated);
          const ci = Math.max(
            0,
            AVATAR_COLORS.findIndex((c) => c.id === updated.color)
          );
          const next: NamePickerFocus = { kind: 'color', index: ci };
          nameFocusRef.current = next;
          setNameFocus(next);
        }
      } else if (current.kind === 'color') {
        const chosenColor = AVATAR_COLORS[current.index]?.id;
        if (chosenColor) {
          const updated: PlayerAvatar = {
            ...pickerAvatarRef.current,
            color: chosenColor,
          };
          pickerAvatarDirtyRef.current = true;
          pickerAvatarRef.current = updated;
          setPickerAvatar(updated);
          const next: NamePickerFocus = { kind: 'primary' };
          nameFocusRef.current = next;
          setNameFocus(next);
        }
      } else if (current.kind === 'primary') {
        if (curPhase === 'WHO_PLAYING') startNewGameAs(playerNameInputRef.current);
        else commitSaveAndExit(playerNameInputRef.current);
      } else if (current.kind === 'cancel') {
        if (curPhase === 'WHO_PLAYING') cancelWhoPlaying();
        else cancelSaveNamePrompt();
      }
      return;
    }

    if (curPhase === 'AVATAR_PICKER') {
      const current = avatarModalFocusRef.current;
      if (current.kind === 'char') {
        const chosenChar = AVATAR_CHARACTERS[current.index]?.id;
        if (chosenChar) {
          const updated: PlayerAvatar = {
            ...avatarDraftRef.current,
            character: chosenChar,
          };
          avatarDraftRef.current = updated;
          setAvatarDraft(updated);
          const ci = Math.max(
            0,
            AVATAR_COLORS.findIndex((c) => c.id === updated.color)
          );
          const next: AvatarModalFocus = { kind: 'color', index: ci };
          avatarModalFocusRef.current = next;
          setAvatarModalFocus(next);
        }
      } else if (current.kind === 'color') {
        const chosenColor = AVATAR_COLORS[current.index]?.id;
        if (chosenColor) {
          const updated: PlayerAvatar = {
            ...avatarDraftRef.current,
            color: chosenColor,
          };
          avatarDraftRef.current = updated;
          setAvatarDraft(updated);
          const next: AvatarModalFocus = { kind: 'done' };
          avatarModalFocusRef.current = next;
          setAvatarModalFocus(next);
        }
      } else if (current.kind === 'done') {
        saveAvatarPicker();
      } else if (current.kind === 'cancel') {
        cancelAvatarPicker();
      }
      return;
    }

    if (curPhase === 'PAUSED') {
      const chosen = PAUSE_OPTIONS[pauseFocusRef.current];
      if (chosen) handlePauseSelect(chosen.id);
      return;
    }

    if (curPhase === 'LEVEL_COMPLETE') {
      const idx = completeFocusRef.current;
      if (idx === 0) advanceToNextLevel();
      else if (idx === 1) openSaveNamePrompt();
      else exitGame();
      return;
    }
  }, [
    hasSave,
    openContinuePicker,
    continueSelectedSave,
    cancelContinuePicker,
    openWhoPlaying,
    startNewGameAs,
    commitSaveAndExit,
    cancelWhoPlaying,
    cancelSaveNamePrompt,
    saveAvatarPicker,
    cancelAvatarPicker,
    exitGame,
    handlePauseSelect,
    advanceToNextLevel,
    openSaveNamePrompt,
  ]);

  const handleBack = useCallback(() => {
    const el = nameInputRef.current;
    if (el && isActivelyEditingTextElement(el)) {
      armTextInputBorderOnly(el);
      el.blur();
      return;
    }
    const curPhase = phaseRef.current;
    if (curPhase === 'CONTINUE_PICKER') {
      cancelContinuePicker();
      return;
    }
    if (curPhase === 'WHO_PLAYING') {
      cancelWhoPlaying();
      return;
    }
    if (curPhase === 'SAVE_NAME') {
      cancelSaveNamePrompt();
      return;
    }
    if (curPhase === 'AVATAR_PICKER') {
      cancelAvatarPicker();
      return;
    }
    if (curPhase === 'PLAYING') {
      openPause();
      return;
    }
    if (curPhase === 'PAUSED') {
      closePause();
      return;
    }
    if (curPhase === 'START' || curPhase === 'LEVEL_COMPLETE') {
      exitGame();
    }
  }, [
    cancelContinuePicker,
    cancelWhoPlaying,
    cancelSaveNamePrompt,
    cancelAvatarPicker,
    openPause,
    closePause,
    exitGame,
  ]);

  const handleHome = useCallback((): boolean => {
    const el = nameInputRef.current;
    if (el && isActivelyEditingTextElement(el)) {
      armTextInputBorderOnly(el);
      el.blur();
      return true;
    }
    const curPhase = phaseRef.current;
    if (curPhase === 'PLAYING') {
      openPause();
      return true;
    }
    if (
      curPhase === 'PAUSED' ||
      curPhase === 'AVATAR_PICKER' ||
      curPhase === 'SAVE_NAME' ||
      curPhase === 'LEVEL_COMPLETE'
    ) {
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

  // Sync TV-safe readonly border-only focus when resting on the name input
  useEffect(() => {
    if (phase !== 'WHO_PLAYING' && phase !== 'SAVE_NAME') return;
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

  useEffect(() => {
    try {
      window.AmbientHomeGuard?.setGameModalActive?.(true);
    } catch {
      // Ignore native bridge errors
    }
    return () => {
      clearNoticeTimer();
    };
  }, [clearNoticeTimer]);

  const startOptions = hasSave
    ? [
        { id: 'continue', label: 'Continue', action: openContinuePicker },
        { id: 'new', label: 'New Game', action: openWhoPlaying },
        { id: 'exit', label: 'Exit', action: exitGame },
      ]
    : [
        { id: 'new', label: 'Start', action: openWhoPlaying },
        { id: 'exit', label: 'Exit', action: exitGame },
      ];

  const invSource = game?.inventory ?? savedSnapshot?.inventory ?? {};
  const collectedTotal = totalTreasureCount(invSource);
  const bonusCoinsTotal = game?.bonusCoinsTotal ?? savedSnapshot?.bonusCoinsTotal ?? 0;

  const visibleCols = game ? Math.min(game.size, TREASURE_VIEW_COLS) : 10;
  const visibleRows = game ? Math.min(game.size, TREASURE_VIEW_ROWS) : 10;
  const bufStartX = game ? Math.max(0, game.camera.x - TREASURE_VIEW_BUFFER) : 0;
  const bufEndX = game
    ? Math.min(game.size - 1, game.camera.x + visibleCols - 1 + TREASURE_VIEW_BUFFER)
    : 0;
  const bufStartY = game ? Math.max(0, game.camera.y - TREASURE_VIEW_BUFFER) : 0;
  const bufEndY = game
    ? Math.min(game.size - 1, game.camera.y + visibleRows - 1 + TREASURE_VIEW_BUFFER)
    : 0;
  const bufCols = game ? bufEndX - bufStartX + 1 : 0;
  const bufRows = game ? bufEndY - bufStartY + 1 : 0;
  const baseOffsetX = game ? game.camera.x - bufStartX : 0;
  const baseOffsetY = game ? game.camera.y - bufStartY : 0;
  const canScrollLeft = Boolean(game && game.camera.x > 0);
  const canScrollRight = Boolean(game && game.camera.x + visibleCols < game.size);
  const canScrollUp = Boolean(game && game.camera.y > 0);
  const canScrollDown = Boolean(game && game.camera.y + visibleRows < game.size);

  const tileGap = 2;
  const tileStride = tileSize + tileGap;
  const avatarScreenCol = game ? game.playerPos.x - game.camera.x : 0;
  const avatarScreenRow = game ? game.playerPos.y - game.camera.y : 0;

  // Measure the available maze stage and pick the largest crisp integer tile size that fits 100%
  useLayoutEffect(() => {
    if (phase !== 'PLAYING' || !game) return;
    const stage = boardStageRef.current;
    if (!stage) return;

    const recompute = () => {
      const style = window.getComputedStyle(stage);
      const padX = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
      const padY = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
      const availW = Math.max(120, stage.clientWidth - padX);
      const availH = Math.max(120, stage.clientHeight - padY);
      const maxByW = Math.floor((availW - Math.max(0, visibleCols - 1) * tileGap) / visibleCols);
      const maxByH = Math.floor((availH - Math.max(0, visibleRows - 1) * tileGap) / visibleRows);
      const nextSize = Math.max(18, Math.min(52, maxByW, maxByH));
      setTileSize((prev) => (prev === nextSize ? prev : nextSize));
    };

    recompute();
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(recompute);
      observer.observe(stage);
      window.addEventListener('resize', recompute);
      return () => {
        observer.disconnect();
        window.removeEventListener('resize', recompute);
      };
    }
    window.addEventListener('resize', recompute);
    return () => window.removeEventListener('resize', recompute);
  }, [phase, game?.level, visibleCols, visibleRows]);

  // Move the scrolling maze strip and screen-space avatar layer in lockstep on exact pixels
  // so camera scrolls keep the avatar rock-steady instead of jumping toward the wall first.
  useLayoutEffect(() => {
    const stripEl = mazeStripRef.current;
    const avatarEl = avatarLayerRef.current;
    if (phase !== 'PLAYING' || !game || !stripEl || !avatarEl) {
      prevMoveRef.current = null;
      stripAnimRef.current?.cancel();
      stripAnimRef.current = null;
      avatarAnimRef.current?.cancel();
      avatarAnimRef.current = null;
      return;
    }

    const stripTargetX = -baseOffsetX * tileStride;
    const stripTargetY = -baseOffsetY * tileStride;
    const avatarTargetX = avatarScreenCol * tileStride;
    const avatarTargetY = avatarScreenRow * tileStride;

    const stripTarget = `translate3d(${stripTargetX}px, ${stripTargetY}px, 0)`;
    const avatarTarget = `translate3d(${avatarTargetX}px, ${avatarTargetY}px, 0)`;

    const prev = prevMoveRef.current;
    prevMoveRef.current = {
      level: game.level,
      camX: game.camera.x,
      camY: game.camera.y,
      playerX: game.playerPos.x,
      playerY: game.playerPos.y,
    };

    const reduceMotion =
      document.documentElement.classList.contains('tv-anim-basic') ||
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

    const canAnimate =
      !reduceMotion &&
      prev !== null &&
      prev.level === game.level &&
      typeof stripEl.animate === 'function' &&
      typeof avatarEl.animate === 'function';

    stripAnimRef.current?.cancel();
    stripAnimRef.current = null;
    avatarAnimRef.current?.cancel();
    avatarAnimRef.current = null;

    if (canAnimate && prev) {
      const dCamX = game.camera.x - prev.camX;
      const dCamY = game.camera.y - prev.camY;
      const dPlayerX = game.playerPos.x - prev.playerX;
      const dPlayerY = game.playerPos.y - prev.playerY;

      const prevScreenCol = prev.playerX - prev.camX;
      const prevScreenRow = prev.playerY - prev.camY;
      const dScreenX = avatarScreenCol - prevScreenCol;
      const dScreenY = avatarScreenRow - prevScreenRow;

      // Single-tile camera scroll: glide the maze strip under the stationary avatar
      if ((dCamX !== 0 || dCamY !== 0) && Math.abs(dCamX) <= 1 && Math.abs(dCamY) <= 1) {
        const committedAt = performance.now();
        lastMoveCommitAtRef.current = committedAt;
        cameraScrollLockUntilRef.current = committedAt + 165;
        const stripStartX = -(baseOffsetX - dCamX) * tileStride;
        const stripStartY = -(baseOffsetY - dCamY) * tileStride;
        stripEl.style.transform = stripTarget;
        const stripAnim = stripEl.animate(
          [
            { transform: `translate3d(${stripStartX}px, ${stripStartY}px, 0)` },
            { transform: stripTarget },
          ],
          { duration: 125, easing: 'ease-out' }
        );
        stripAnimRef.current = stripAnim;
        stripAnim.onfinish = () => {
          if (stripAnimRef.current === stripAnim) stripAnimRef.current = null;
        };

        // If camera clamped on one axis while player stepped on the other, glide that delta too
        avatarEl.style.transform = avatarTarget;
        if ((dScreenX !== 0 || dScreenY !== 0) && Math.abs(dScreenX) <= 1 && Math.abs(dScreenY) <= 1) {
          const avStartX = prevScreenCol * tileStride;
          const avStartY = prevScreenRow * tileStride;
          const avAnim = avatarEl.animate(
            [
              { transform: `translate3d(${avStartX}px, ${avStartY}px, 0)` },
              { transform: avatarTarget },
            ],
            { duration: 125, easing: 'ease-out' }
          );
          avatarAnimRef.current = avAnim;
          avAnim.onfinish = () => {
            if (avatarAnimRef.current === avAnim) avatarAnimRef.current = null;
          };
        }
        return;
      }

      // Stationary camera step: glide the avatar smoothly one tile while the maze stays locked
      if (
        dCamX === 0 &&
        dCamY === 0 &&
        (dPlayerX !== 0 || dPlayerY !== 0) &&
        Math.abs(dPlayerX) <= 1 &&
        Math.abs(dPlayerY) <= 1
      ) {
        stripEl.style.transform = stripTarget;
        avatarEl.style.transform = avatarTarget;
        const avStartX = prevScreenCol * tileStride;
        const avStartY = prevScreenRow * tileStride;
        const avAnim = avatarEl.animate(
          [
            { transform: `translate3d(${avStartX}px, ${avStartY}px, 0)` },
            { transform: avatarTarget },
          ],
          { duration: 100, easing: 'ease-out' }
        );
        avatarAnimRef.current = avAnim;
        avAnim.onfinish = () => {
          if (avatarAnimRef.current === avAnim) avatarAnimRef.current = null;
        };
        return;
      }
    }

    stripEl.style.transform = stripTarget;
    avatarEl.style.transform = avatarTarget;
  }, [
    phase,
    game?.level,
    game?.camera.x,
    game?.camera.y,
    game?.playerPos.x,
    game?.playerPos.y,
    baseOffsetX,
    baseOffsetY,
    avatarScreenCol,
    avatarScreenRow,
    tileStride,
  ]);

  useEffect(() => {
    return () => {
      stripAnimRef.current?.cancel();
      stripAnimRef.current = null;
      avatarAnimRef.current?.cancel();
      avatarAnimRef.current = null;
      bumpAnimRef.current?.cancel();
      bumpAnimRef.current = null;
    };
  }, []);

  const isSaveNameMode = phase === 'SAVE_NAME';

  const activeDoors = game?.doors ?? [];
  const activeKeys = game?.keys ?? [];
  const activeHeldKeys = game?.heldKeys ?? [];
  const activeSwitches = game?.switches ?? [];
  const activeBonusCoins = game?.bonusCoins ?? [];
  const activePortals = game?.portals ?? [];
  const activeBreakableWalls = game?.breakableWalls ?? [];
  const activePickaxe = game?.pickaxe ?? null;
  const activeExtraPickaxes = game?.extraPickaxes ?? [];

  // O(1) coordinate lookup maps rebuilt only when entity arrays change
  const mazeIndex = useMemo(() => {
    const unopenedDoors = new Map<string, LockedDoor>();
    for (const d of game?.doors ?? []) {
      if (!d.opened) unopenedDoors.set(pointKey(d.pos.x, d.pos.y), d);
    }
    const closedGates = new Set<string>();
    const floorSwitches = new Map<string, SwitchGate>();
    for (const s of game?.switches ?? []) {
      floorSwitches.set(pointKey(s.switchPos.x, s.switchPos.y), s);
      if (!s.activated) closedGates.add(pointKey(s.gatePos.x, s.gatePos.y));
    }
    const uncollectedKeys = new Map<string, MazeKey>();
    for (const k of game?.keys ?? []) {
      if (!k.collected) uncollectedKeys.set(pointKey(k.pos.x, k.pos.y), k);
    }
    const uncollectedCoins = new Set<string>();
    for (const c of game?.bonusCoins ?? []) {
      if (!c.collected) uncollectedCoins.add(pointKey(c.x, c.y));
    }
    const portals = new Map<string, PortalPair>();
    for (const p of game?.portals ?? []) {
      portals.set(pointKey(p.a.x, p.a.y), p);
      portals.set(pointKey(p.b.x, p.b.y), p);
    }
    const breakableWalls = new Map<string, BreakableWall>();
    for (const bw of game?.breakableWalls ?? []) {
      breakableWalls.set(pointKey(bw.x, bw.y), bw);
    }
    const uncollectedPickaxes = new Set<string>();
    if (game?.pickaxe && !game.pickaxe.collected) {
      uncollectedPickaxes.add(pointKey(game.pickaxe.pos.x, game.pickaxe.pos.y));
    }
    for (const p of game?.extraPickaxes ?? []) {
      if (!p.collected) uncollectedPickaxes.add(pointKey(p.pos.x, p.pos.y));
    }
    return {
      unopenedDoors,
      closedGates,
      floorSwitches,
      uncollectedKeys,
      uncollectedCoins,
      portals,
      breakableWalls,
      uncollectedPickaxes,
    };
  }, [
    game?.doors,
    game?.switches,
    game?.keys,
    game?.bonusCoins,
    game?.portals,
    game?.breakableWalls,
    game?.pickaxe,
    game?.extraPickaxes,
  ]);
  const activePickaxeUses =
    typeof game?.pickaxeUses === 'number'
      ? Math.max(0, Math.floor(game.pickaxeUses))
      : game?.hasPickaxe
      ? PICKAXE_MAX_USES
      : 0;
  const activeHasPickaxe = Boolean(game?.hasPickaxe) && activePickaxeUses > 0;
  const remainingMapPickaxes =
    (activePickaxe && !activePickaxe.collected ? 1 : 0) +
    activeExtraPickaxes.filter((p) => !p.collected).length;
  const hasAnyPickaxeInLevel =
    activePickaxe !== null || activeExtraPickaxes.length > 0 || activeHasPickaxe;
  const levelCoinsCollected = activeBonusCoins.filter((c) => c.collected).length;
  const levelCoinsTotal = activeBonusCoins.length;
  const allPickupsCollected =
    Boolean(game?.treasureCollected) &&
    activeBonusCoins.every((c) => c.collected) &&
    activeKeys.every((k) => k.collected) &&
    (!activePickaxe || activePickaxe.collected) &&
    activeExtraPickaxes.every((p) => p.collected);
  const hasClosedGate = activeSwitches.some((s) => !s.activated);

  // Determine the clearest next Goal icon/label for the player
  const doorReadyToUnlock = activeDoors.find(
    (d) => !d.opened && activeHeldKeys.includes(d.color)
  );
  const nextUncollectedKey = (() => {
    const rubyKey = activeKeys.find((k) => !k.collected && k.color === 'ruby');
    if (rubyKey) return rubyKey;
    return activeKeys.find((k) => !k.collected) ?? null;
  })();

  const isPlayLayout =
    Boolean(game) &&
    (phase === 'PLAYING' || phase === 'PAUSED' || phase === 'AVATAR_PICKER');

  return (
    <div
      className={`tv-surface relative flex w-full flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#0A0D13]/96 text-white shadow-2xl sm:rounded-3xl ${
        isPlayLayout
          ? 'h-full max-h-full max-w-[1040px] gap-2 p-3 sm:gap-2.5 sm:p-4'
          : 'max-h-[94vh] max-w-[820px] gap-3 p-4 sm:p-5'
      }`}
    >
      {/* Compact Header */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <div className="flex items-baseline gap-3">
          <h2 className="font-display text-lg font-light tracking-tight text-white sm:text-xl">
            Treasure Hunt
          </h2>
          {game &&
            phase !== 'START' &&
            phase !== 'CONTINUE_PICKER' &&
            phase !== 'WHO_PLAYING' && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-300/90 sm:text-sm">
                <PixelAvatarIcon avatar={activeAvatar} className="h-5 w-5 shrink-0" />
                <span>{game.playerName ?? activePlayer}</span>
              </span>
            )}
        </div>
        <div className="flex items-center gap-4 text-xs tabular-nums sm:text-sm">
          {game && (
            <>
              <span className="text-white/60">
                Level <span className="font-medium text-white">{game.level}</span>
              </span>
              <span className="text-white/60">
                Maze{' '}
                <span className="font-medium text-sky-300">
                  {game.size}×{game.size}
                </span>
              </span>
            </>
          )}
          <span className="text-white/60">
            Best{' '}
            <span className="font-medium text-amber-300">
              {bestLevel > 0 ? `Lvl ${bestLevel}` : '—'}
            </span>
            {record.highScoreName && bestLevel > 0 && (
              <span className="ml-1 text-white/45">· {record.highScoreName}</span>
            )}
          </span>
        </div>
      </div>

      {phase === 'START' ? (
        <div className="flex flex-col justify-between gap-5 rounded-2xl border border-white/10 bg-[#050608] p-6 sm:flex-row sm:items-center sm:gap-8">
          <div className="flex flex-1 flex-col items-start gap-4">
            <div className="flex items-center gap-3">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-300/40 bg-amber-400/15">
                <TreasureSvgIcon kind="chest" className="h-9 w-9" />
              </div>
              <div>
                <p className="font-display text-3xl font-semibold tracking-tight text-amber-300">
                  Treasure Hunt
                </p>
                <p className="text-sm text-white/70">
                  D-pad to move · Back to pause
                </p>
              </div>
            </div>

            <div className="flex w-full max-w-[340px] flex-col gap-2.5">
              {startOptions.map((opt, idx) => (
                <button
                  key={opt.id}
                  type="button"
                  tabIndex={-1}
                  onFocus={() => {
                    startFocusRef.current = idx;
                    setStartFocus(idx);
                  }}
                  onClick={opt.action}
                  className={`min-h-[48px] w-full rounded-2xl border px-5 text-base font-semibold transition-transform focus:outline-none sm:text-lg ${
                    startFocus === idx
                      ? opt.id === 'continue'
                        ? 'scale-[1.03] border-sky-300 bg-emerald-500/30 text-white ring-2 ring-sky-300/85'
                        : 'scale-[1.03] border-sky-300 bg-sky-400/25 text-white ring-2 ring-sky-300/85'
                      : 'border-white/20 bg-white/[0.07] text-white/85'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex w-full flex-col gap-2.5 rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:w-[240px]">
            {allSaves.length > 1 ? (
              <>
                <div className="flex items-baseline justify-between">
                  <span className="text-xs font-medium tracking-wide text-white/65 uppercase">
                    Saved Games
                  </span>
                  <span className="text-xs text-amber-300 tabular-nums">
                    {allSaves.length} players
                  </span>
                </div>
                <div className="flex flex-col gap-1.5">
                  {allSaves.slice(0, 4).map((save) => {
                    const saveAvatar = lookupAvatar(save.playerName);
                    const saveCoins = save.bonusCoinsTotal ?? 0;
                    return (
                      <div
                        key={`${save.playerName ?? 'Explorer'}-${save.updatedAt}`}
                        className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-xs"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <PixelAvatarIcon
                            avatar={saveAvatar}
                            className="h-5 w-5 shrink-0"
                          />
                          <span className="truncate font-medium text-white">
                            {save.playerName ?? 'Explorer'}
                          </span>
                        </span>
                        <span className="flex shrink-0 items-center gap-2 tabular-nums">
                          {saveCoins > 0 && (
                            <span className="inline-flex items-center gap-0.5 text-amber-200/85">
                              <BonusCoinIcon className="h-3.5 w-3.5" />
                              {saveCoins}
                            </span>
                          )}
                          <span className="text-amber-300">Lvl {save.level}</span>
                        </span>
                      </div>
                    );
                  })}
                  {allSaves.length > 4 && (
                    <span className="text-center text-[11px] text-white/45">
                      +{allSaves.length - 4} more
                    </span>
                  )}
                </div>
              </>
            ) : (
              <>
                <div className="flex items-baseline justify-between">
                  <span className="text-xs font-medium tracking-wide text-white/65 uppercase">
                    Saved Bag
                  </span>
                  <span className="text-xs text-amber-300 tabular-nums">
                    {collectedTotal} found
                  </span>
                </div>
                {collectedTotal === 0 && bonusCoinsTotal === 0 ? (
                  <p className="py-3 text-xs text-white/45 sm:text-sm">
                    Find treasure inside each maze to fill your bag.
                  </p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {collectedTotal > 0 && (
                      <div className="grid grid-cols-2 gap-2">
                        {TREASURE_CATALOG.filter(
                          (item) => (invSource[item.kind] ?? 0) > 0
                        ).map((item) => (
                          <div
                            key={item.kind}
                            className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-1.5"
                          >
                            <TreasureSvgIcon
                              kind={item.kind}
                              className="h-5 w-5 shrink-0"
                            />
                            <span className="text-sm font-medium text-white tabular-nums">
                              ×{invSource[item.kind]}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                    {bonusCoinsTotal > 0 && (
                      <div className="flex items-center justify-between border-t border-white/10 pt-2 text-xs text-amber-200 tabular-nums">
                        <span className="inline-flex items-center gap-1.5">
                          <BonusCoinIcon className="h-4 w-4" />
                          Bonus coins
                        </span>
                        <span className="font-semibold">{bonusCoinsTotal}</span>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      ) : phase === 'CONTINUE_PICKER' ? (
        <div className="flex flex-col items-center justify-center gap-5 rounded-2xl border border-white/12 bg-[#050608] px-6 py-7 text-center">
          <div>
            <p className="font-display text-2xl font-semibold tracking-tight text-amber-300 sm:text-3xl">
              Whose game?
            </p>
            <p className="mt-1 text-xs text-white/65 sm:text-sm">
              Choose a saved player to continue.
            </p>
          </div>

          <div className="flex w-full max-w-md flex-col gap-2.5">
            {allSaves.map((save, idx) => {
              const isFocused = continueFocus === idx;
              const bagCount = totalTreasureCount(save.inventory);
              const saveCoins = save.bonusCoinsTotal ?? 0;
              const saveAvatar = lookupAvatar(save.playerName);
              return (
                <button
                  key={`${save.playerName ?? 'Explorer'}-${idx}`}
                  type="button"
                  tabIndex={-1}
                  onFocus={() => {
                    continueFocusRef.current = idx;
                    setContinueFocus(idx);
                  }}
                  onClick={() => continueSelectedSave(save)}
                  className={`flex min-h-[56px] w-full items-center justify-between gap-3 rounded-2xl border px-4 text-left transition-transform focus:outline-none ${
                    isFocused
                      ? 'scale-[1.03] border-sky-300 bg-emerald-500/30 text-white ring-2 ring-sky-300/85'
                      : 'border-white/20 bg-white/[0.07] text-white/90 hover:bg-white/14'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/12 bg-[#050608]/80">
                      <PixelAvatarIcon avatar={saveAvatar} className="h-7 w-7" />
                    </span>
                    <span className="truncate text-base font-semibold sm:text-lg">
                      {save.playerName ?? 'Explorer'}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2.5 text-xs tabular-nums sm:text-sm">
                    <span className="font-semibold text-amber-300">
                      Lvl {save.level}
                    </span>
                    <span className="text-white/65">{bagCount} found</span>
                    <span className="inline-flex items-center gap-1 text-amber-200/90">
                      <BonusCoinIcon className="h-4 w-4" />
                      {saveCoins}
                    </span>
                  </span>
                </button>
              );
            })}

            <button
              type="button"
              tabIndex={-1}
              onFocus={() => {
                continueFocusRef.current = allSaves.length;
                setContinueFocus(allSaves.length);
              }}
              onClick={cancelContinuePicker}
              className={`mt-1 min-h-[48px] w-full rounded-2xl border px-5 text-base font-medium transition-transform focus:outline-none ${
                continueFocus === allSaves.length
                  ? 'scale-[1.03] border-sky-300 bg-white/20 text-white ring-2 ring-sky-300/85'
                  : 'border-white/20 bg-white/[0.07] text-white/80'
              }`}
            >
              Back
            </button>
          </div>
        </div>
      ) : phase === 'WHO_PLAYING' || phase === 'SAVE_NAME' ? (
        <div className="flex flex-col items-center justify-center gap-4 rounded-2xl border border-white/12 bg-[#050608] px-6 py-5 text-center">
          <div>
            <p className="font-display text-2xl font-semibold tracking-tight text-amber-300 sm:text-3xl">
              {isSaveNameMode
                ? `Save ${game?.playerName ?? activePlayer}'s Progress`
                : "Who's playing?"}
            </p>
            <p className="mt-0.5 text-xs text-white/65 sm:text-sm">
              {isSaveNameMode
                ? `Press Save & Exit to update Level ${game?.level ?? 1}, or choose another name.`
                : 'Pick a name from the leaderboard or enter a new one.'}
            </p>
            {isSaveNameMode &&
              nameFocus.kind === 'quick' &&
              (() => {
                const targetName = playerNames[nameFocus.index];
                if (!targetName) return null;
                const currentName = (game?.playerName ?? activePlayer).trim().toLowerCase();
                if (targetName.trim().toLowerCase() === currentName) return null;
                const targetSave = allSaves.find(
                  (s) => (s.playerName ?? '').trim().toLowerCase() === targetName.trim().toLowerCase()
                );
                if (!targetSave) return null;
                return (
                  <p className="mt-1 text-xs font-medium text-amber-300">
                    Replaces {targetName}&apos;s Level {targetSave.level} save with Level{' '}
                    {game?.level ?? 1}
                  </p>
                );
              })()}
          </div>

          {playerNames.length > 0 && (
            <div className="flex max-w-full flex-wrap items-center justify-center gap-2">
              {playerNames.map((name, idx) => {
                const isFocused =
                  nameFocus.kind === 'quick' && nameFocus.index === idx;
                const chipAvatar = lookupAvatar(name);
                return (
                  <button
                    key={name}
                    type="button"
                    tabIndex={-1}
                    onFocus={() => {
                      nameFocusRef.current = { kind: 'quick', index: idx };
                      setNameFocus({ kind: 'quick', index: idx });
                      if (!pickerAvatarDirtyRef.current) {
                        const av = getPlayerAvatar(name);
                        pickerAvatarRef.current = av;
                        setPickerAvatar(av);
                      }
                    }}
                    onClick={() => {
                      if (isSaveNameMode) commitSaveAndExit(name, true);
                      else startNewGameAs(name, true);
                    }}
                    className={`inline-flex min-h-[44px] items-center gap-2 rounded-2xl border px-4 text-sm font-semibold transition-transform focus:outline-none sm:text-base ${
                      isFocused
                        ? 'scale-[1.04] border-sky-300 bg-sky-400/25 text-white ring-2 ring-sky-300/85'
                        : 'border-white/20 bg-white/[0.08] text-white/85 hover:bg-white/16'
                    }`}
                  >
                    <PixelAvatarIcon avatar={chipAvatar} className="h-6 w-6 shrink-0" />
                    <span>{name}</span>
                  </button>
                );
              })}
            </div>
          )}

          <form
            className="flex w-full max-w-lg flex-col items-center gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              const inputEl = nameInputRef.current;
              if (inputEl?.dataset.tvActivating === 'true') return;
              if (isSaveNameMode) commitSaveAndExit(playerNameInputRef.current);
              else startNewGameAs(playerNameInputRef.current);
            }}
          >
            <input
              ref={nameInputRef}
              type="text"
              maxLength={MAX_PLAYER_NAME_LENGTH}
              value={playerNameInput}
              readOnly={shouldUseReadOnlyNavigationGuard()}
              placeholder="New player name"
              aria-label="Player name"
              onPointerDown={(e) => unlockTextInputOnPointerDown(e.currentTarget)}
              onFocus={() => {
                nameFocusRef.current = { kind: 'input' };
                setNameFocus({ kind: 'input' });
              }}
              onChange={(e) => {
                const nextVal = e.target.value;
                playerNameInputRef.current = nextVal;
                setPlayerNameInput(nextVal);
                if (!pickerAvatarDirtyRef.current && hasSavedPlayerAvatar(nextVal)) {
                  const av = getPlayerAvatar(nextVal);
                  pickerAvatarRef.current = av;
                  setPickerAvatar(av);
                }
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
                    if (isSaveNameMode) commitSaveAndExit(trimmed);
                    else startNewGameAs(trimmed);
                  } else {
                    armTextInputBorderOnly(e.currentTarget);
                    e.currentTarget.blur();
                    nameFocusRef.current = { kind: 'primary' };
                    setNameFocus({ kind: 'primary' });
                  }
                }
              }}
              className={`min-h-[44px] w-full max-w-md rounded-2xl border bg-white/[0.08] px-4 text-center text-base text-white placeholder-white/40 focus:outline-none ${
                nameFocus.kind === 'input'
                  ? 'border-sky-300 ring-2 ring-sky-300/75'
                  : 'border-white/20'
              }`}
            />

            {/* Compact D-pad-friendly Illustrated Avatar Selector */}
            <div className="flex w-full items-center justify-center gap-4 border-y border-white/10 py-3">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border border-white/15 bg-[#0E131D]">
                <PixelAvatarIcon avatar={pickerAvatar} className="h-12 w-12" />
              </div>

              <div className="flex flex-col items-start gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {AVATAR_CHARACTERS.map((char, idx) => {
                    const selected = pickerAvatar.character === char.id;
                    const focused =
                      nameFocus.kind === 'char' && nameFocus.index === idx;
                    return (
                      <button
                        key={char.id}
                        type="button"
                        tabIndex={-1}
                        onFocus={() => {
                          nameFocusRef.current = { kind: 'char', index: idx };
                          setNameFocus({ kind: 'char', index: idx });
                        }}
                        onClick={() => {
                          const updated: PlayerAvatar = {
                            ...pickerAvatarRef.current,
                            character: char.id,
                          };
                          pickerAvatarDirtyRef.current = true;
                          pickerAvatarRef.current = updated;
                          setPickerAvatar(updated);
                          nameFocusRef.current = { kind: 'char', index: idx };
                          setNameFocus({ kind: 'char', index: idx });
                        }}
                        className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-transform focus:outline-none sm:text-sm ${
                          focused
                            ? 'scale-[1.04] border-sky-300 bg-sky-400/25 text-white ring-2 ring-sky-300/85'
                            : selected
                            ? 'border-white/45 bg-white/16 text-white'
                            : 'border-white/15 bg-white/[0.05] text-white/70 hover:bg-white/12'
                        }`}
                      >
                        <PixelAvatarIcon
                          avatar={{ character: char.id, color: pickerAvatar.color }}
                          className="h-5 w-5 shrink-0"
                        />
                        <span>{char.label}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-2.5">
                  {AVATAR_COLORS.map((col, idx) => {
                    const selected = pickerAvatar.color === col.id;
                    const focused =
                      nameFocus.kind === 'color' && nameFocus.index === idx;
                    return (
                      <button
                        key={col.id}
                        type="button"
                        tabIndex={-1}
                        aria-label={`${col.label} colour`}
                        onFocus={() => {
                          nameFocusRef.current = { kind: 'color', index: idx };
                          setNameFocus({ kind: 'color', index: idx });
                        }}
                        onClick={() => {
                          const updated: PlayerAvatar = {
                            ...pickerAvatarRef.current,
                            color: col.id,
                          };
                          pickerAvatarDirtyRef.current = true;
                          pickerAvatarRef.current = updated;
                          setPickerAvatar(updated);
                          nameFocusRef.current = { kind: 'color', index: idx };
                          setNameFocus({ kind: 'color', index: idx });
                        }}
                        className={`h-8 w-8 rounded-full border-2 transition-transform focus:outline-none ${col.swatchClass} ${
                          focused
                            ? 'scale-110 ring-2 ring-sky-300 ring-offset-2 ring-offset-[#050608]'
                            : selected
                            ? 'scale-105 ring-2 ring-white/85 ring-offset-1 ring-offset-[#050608]'
                            : 'opacity-75 hover:opacity-100'
                        }`}
                      />
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="flex w-full max-w-md items-center justify-center gap-3">
              <button
                type="submit"
                tabIndex={-1}
                onFocus={() => {
                  nameFocusRef.current = { kind: 'primary' };
                  setNameFocus({ kind: 'primary' });
                }}
                className={`min-h-[46px] flex-1 rounded-2xl border px-5 text-base font-semibold transition-transform focus:outline-none ${
                  nameFocus.kind === 'primary'
                    ? 'scale-[1.03] border-sky-300 bg-emerald-500/30 text-white ring-2 ring-sky-300/85'
                    : 'border-emerald-300/40 bg-emerald-500/15 text-emerald-100'
                }`}
              >
                {isSaveNameMode ? 'Save & Exit' : 'Start'}
              </button>
              <button
                type="button"
                tabIndex={-1}
                onFocus={() => {
                  nameFocusRef.current = { kind: 'cancel' };
                  setNameFocus({ kind: 'cancel' });
                }}
                onClick={isSaveNameMode ? cancelSaveNamePrompt : cancelWhoPlaying}
                className={`min-h-[46px] flex-1 rounded-2xl border px-5 text-base font-medium transition-transform focus:outline-none ${
                  nameFocus.kind === 'cancel'
                    ? 'scale-[1.03] border-sky-300 bg-white/20 text-white ring-2 ring-sky-300/85'
                    : 'border-white/20 bg-white/[0.07] text-white/80'
                }`}
              >
                Back
              </button>
            </div>
          </form>
        </div>
      ) : phase === 'LEVEL_COMPLETE' && game ? (
        <div className="flex flex-col items-center gap-5 rounded-2xl border-2 border-emerald-300/50 bg-[#050608] px-6 py-8 text-center">
          <div className="flex items-center gap-4">
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-white/15 bg-[#0E131D]">
              <PixelAvatarIcon avatar={activeAvatar} className="h-12 w-12" />
            </div>
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-amber-300/50 bg-amber-400/15">
              <TreasureSvgIcon kind={game.treasureKind} className="h-11 w-11" />
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <p className="font-display text-3xl font-semibold text-emerald-300 sm:text-4xl">
              {allPickupsCollected
                ? `Level ${game.level} Cleared!`
                : `Level ${game.level} Complete!`}
            </p>
            {allPickupsCollected && (
              <p className="text-sm font-semibold text-amber-300">
                All pickups collected
              </p>
            )}
            <p className="text-sm text-white/75 tabular-nums sm:text-base">
              Added 1 {labelForTreasure(game.treasureKind)}
              {levelCoinsCollected > 0
                ? ` · +${levelCoinsCollected} bonus coin${
                    levelCoinsCollected === 1 ? '' : 's'
                  }`
                : ''}
              {bonusCoinsTotal > 0 ? ` (Total: ${bonusCoinsTotal})` : ''} · Next
              maze: {mazeSizeForLevel(game.level + 1)}×
              {mazeSizeForLevel(game.level + 1)}
            </p>
            <p className="text-xs font-medium text-emerald-300/80">
              Progress saved
            </p>
          </div>
          <div className="flex w-full max-w-[460px] flex-wrap items-center justify-center gap-3">
            {[
              { id: 'next', label: 'Next Level', action: advanceToNextLevel },
              { id: 'save', label: 'Save & Exit', action: openSaveNamePrompt },
              { id: 'exit', label: 'Exit', action: exitGame },
            ].map((opt, idx) => (
              <button
                key={opt.id}
                type="button"
                tabIndex={-1}
                onFocus={() => {
                  completeFocusRef.current = idx;
                  setCompleteFocus(idx);
                }}
                onClick={opt.action}
                className={`min-h-[50px] flex-1 min-w-[130px] rounded-2xl border px-4 text-base font-semibold transition-transform focus:outline-none ${
                  completeFocus === idx
                    ? opt.id === 'next'
                      ? 'scale-[1.03] border-sky-300 bg-emerald-500/30 text-white ring-2 ring-sky-300/85'
                      : 'scale-[1.03] border-sky-300 bg-white/20 text-white ring-2 ring-sky-300/85'
                    : 'border-white/20 bg-white/[0.07] text-white/85'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      ) : (
        game && (
          <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-hidden sm:flex-row sm:items-stretch">
            {/* Screen-fitted Scrolling Maze Viewport */}
            <div
              ref={boardStageRef}
              className="relative flex min-h-0 min-w-0 flex-1 items-center justify-center overflow-hidden rounded-2xl border border-white/12 bg-[#050608] p-5"
            >
              {canScrollUp && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1 left-1/2 -translate-x-1/2 text-[11px] leading-none text-sky-300/80"
                >
                  ▲
                </span>
              )}
              {canScrollDown && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute bottom-1 left-1/2 -translate-x-1/2 text-[11px] leading-none text-sky-300/80"
                >
                  ▼
                </span>
              )}
              {canScrollLeft && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute left-1.5 top-1/2 -translate-y-1/2 text-[11px] leading-none text-sky-300/80"
                >
                  ◄
                </span>
              )}
              {canScrollRight && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 text-[11px] leading-none text-sky-300/80"
                >
                  ►
                </span>
              )}

              <div
                className="relative shrink-0 overflow-hidden rounded-md bg-[#050608]"
                style={{
                  width: `${visibleCols * tileSize + Math.max(0, visibleCols - 1) * tileGap}px`,
                  height: `${visibleRows * tileSize + Math.max(0, visibleRows - 1) * tileGap}px`,
                }}
              >
                <div
                  ref={mazeStripRef}
                  role="grid"
                  aria-label={`Treasure Hunt maze level ${game.level}`}
                  className="grid will-change-transform"
                  style={{
                    gap: `${tileGap}px`,
                    gridTemplateColumns: `repeat(${bufCols}, ${tileSize}px)`,
                    gridTemplateRows: `repeat(${bufRows}, ${tileSize}px)`,
                    width: `${bufCols * tileSize + Math.max(0, bufCols - 1) * tileGap}px`,
                    height: `${bufRows * tileSize + Math.max(0, bufRows - 1) * tileGap}px`,
                  }}
                >
                  {Array.from({ length: bufRows }, (_, ry) => {
                    const wy = bufStartY + ry;
                    return Array.from({ length: bufCols }, (_, rx) => {
                      const wx = bufStartX + rx;
                      const key = pointKey(wx, wy);
                      const isWall = game.grid[wy]?.[wx] !== 1;
                      const isTreasure =
                        !game.treasureCollected &&
                        game.treasurePos.x === wx &&
                        game.treasurePos.y === wy;
                      const isEntrance =
                        game.entrancePos.x === wx && game.entrancePos.y === wy;
                      const isExit =
                        game.exitPos.x === wx && game.exitPos.y === wy;

                      const unopenedDoor = mazeIndex.unopenedDoors.get(key);
                      const closedGate = mazeIndex.closedGates.has(key);
                      const uncollectedKey = mazeIndex.uncollectedKeys.get(key);
                      const uncollectedCoin = mazeIndex.uncollectedCoins.has(key);
                      const floorSwitch = mazeIndex.floorSwitches.get(key);
                      const portal = mazeIndex.portals.get(key);
                      const breakableWall = isWall
                        ? mazeIndex.breakableWalls.get(key)
                        : undefined;
                      const uncollectedPickaxe =
                        !isWall && mazeIndex.uncollectedPickaxes.has(key);

                      return (
                        <TreasureMazeTile
                          key={key}
                          isWall={isWall}
                          isOuterWall={isWall && isOuterMazeWall(wx, wy, game.size)}
                          breakableHits={breakableWall ? breakableWall.hits : -1}
                          doorColor={unopenedDoor ? unopenedDoor.color : null}
                          isClosedGate={closedGate}
                          isTreasure={isTreasure}
                          treasureKind={game.treasureKind}
                          keyColor={uncollectedKey ? uncollectedKey.color : null}
                          hasPickaxe={uncollectedPickaxe}
                          hasCoin={uncollectedCoin}
                          isExit={isExit}
                          exitOpen={game.treasureCollected}
                          switchActivated={
                            floorSwitch ? (floorSwitch.activated ? 1 : 0) : -1
                          }
                          portalId={portal ? portal.id : null}
                          isEntrance={isEntrance}
                        />
                      );
                    });
                  })}
                </div>

                {/* Independent screen-space avatar layer keeps the player steady during camera scrolls */}
                <div
                  ref={avatarLayerRef}
                  className="pointer-events-none absolute top-0 left-0 z-10 will-change-transform"
                  style={{
                    width: `${tileSize}px`,
                    height: `${tileSize}px`,
                  }}
                >
                  <div
                    ref={avatarBumpRef}
                    className="flex h-full w-full items-center justify-center will-change-transform"
                  >
                    <PixelAvatarIcon
                      avatar={activeAvatar}
                      className="h-[84%] w-[84%]"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Compact Inventory & Objective Sidebar */}
            <div className="no-scrollbar flex w-full shrink-0 flex-col justify-between gap-2 overflow-y-auto rounded-2xl border border-white/12 bg-white/[0.03] p-2.5 sm:w-[210px] sm:p-3">
              <div className="flex flex-col gap-2">
                <div className="rounded-xl border border-white/10 bg-[#050608]/80 px-2.5 py-2 text-center">
                  <p className="text-[10px] font-medium tracking-wider text-white/50 uppercase">
                    Goal
                  </p>
                  <div className="mt-1.5 flex items-center justify-center gap-2">
                    {game.treasureCollected ? (
                      <>
                        <DoorMarkerIcon kind="exit-open" className="h-6 w-6 shrink-0" />
                        <span className="text-sm font-semibold text-emerald-300">
                          Reach Exit
                        </span>
                      </>
                    ) : doorReadyToUnlock ? (
                      <>
                        <LockedDoorIcon
                          color={doorReadyToUnlock.color}
                          className="h-6 w-6 shrink-0"
                        />
                        <span className="text-sm font-semibold text-amber-200">
                          Open {labelForKey(doorReadyToUnlock.color)} Door
                        </span>
                      </>
                    ) : nextUncollectedKey ? (
                      <>
                        <KeyItemIcon
                          color={nextUncollectedKey.color}
                          className="h-6 w-6 shrink-0"
                        />
                        <span className="text-sm font-semibold text-amber-200">
                          Find {labelForKey(nextUncollectedKey.color)} Key
                        </span>
                      </>
                    ) : (
                      <>
                        <TreasureSvgIcon
                          kind={game.treasureKind}
                          className="h-6 w-6 shrink-0"
                        />
                        <span className="text-sm font-semibold text-amber-200">
                          Find {labelForTreasure(game.treasureKind)}
                        </span>
                      </>
                    )}
                  </div>
                  {!game.treasureCollected && hasClosedGate && (
                    <div className="mt-2 flex items-center justify-center gap-1.5 border-t border-white/10 pt-2 text-[11px] text-teal-200/85">
                      <FloorSwitchIcon activated={false} className="h-4 w-4 shrink-0" />
                      <span>Teal switch opens gate</span>
                    </div>
                  )}
                </div>

                {hasAnyPickaxeInLevel && (
                  <div>
                    <div className="mb-1 flex items-baseline justify-between">
                      <span className="text-[10px] font-medium tracking-wide text-white/65 uppercase">
                        Tool
                      </span>
                      <span className="text-[10px] text-white/45 tabular-nums">
                        {activeHasPickaxe
                          ? `${activePickaxeUses} ${activePickaxeUses === 1 ? 'use' : 'uses'} left`
                          : remainingMapPickaxes > 0
                          ? `${remainingMapPickaxes} on map`
                          : 'Broken'}
                      </span>
                    </div>
                    <div
                      className={`flex flex-col gap-1 rounded-xl border px-2 py-1 ${
                        activeHasPickaxe
                          ? 'border-amber-300/60 bg-amber-400/18 text-amber-100'
                          : 'border-white/10 bg-white/[0.02] text-white/45'
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <PickaxeIcon
                          className={`h-4 w-4 shrink-0 ${
                            activeHasPickaxe ? '' : 'opacity-40'
                          }`}
                        />
                        <span className="text-[11px] font-semibold">
                          {activeHasPickaxe
                            ? 'Pickaxe ready'
                            : remainingMapPickaxes > 0
                            ? 'Find Pickaxe'
                            : 'Pickaxe broke'}
                        </span>
                      </div>
                      {activeHasPickaxe && (
                        <div className="flex items-center gap-1" aria-label={`${activePickaxeUses} pickaxe uses remaining`}>
                          {activePickaxeUses <= PICKAXE_MAX_USES ? (
                            Array.from({ length: PICKAXE_MAX_USES }, (_, idx) => (
                              <span
                                key={idx}
                                className={`h-1 flex-1 rounded-full ${
                                  idx < activePickaxeUses
                                    ? 'bg-amber-300'
                                    : 'bg-white/15'
                                }`}
                              />
                            ))
                          ) : (
                            <span className="text-[10px] font-medium text-amber-200 tabular-nums">
                              {activePickaxeUses} uses stocked
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {activeDoors.length > 0 && (
                  <div>
                    <div className="mb-1 flex items-baseline justify-between">
                      <span className="text-[10px] font-medium tracking-wide text-white/65 uppercase">
                        Keys
                      </span>
                      <span className="text-[10px] text-white/45 tabular-nums">
                        {activeDoors.filter((d) => d.opened).length}/{activeDoors.length}{' '}
                        open
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {activeDoors.map((door) => {
                        const holding = activeHeldKeys.includes(door.color);
                        return (
                          <div
                            key={`${door.color}-${door.pos.x}-${door.pos.y}`}
                            className={`flex flex-1 min-w-[74px] items-center justify-center gap-1 rounded-xl border px-2 py-1 ${
                              door.opened
                                ? 'border-emerald-300/35 bg-emerald-500/12 text-emerald-200'
                                : holding
                                ? door.color === 'ruby'
                                  ? 'border-rose-300/60 bg-rose-500/20 text-white'
                                  : 'border-amber-300/60 bg-amber-400/20 text-white'
                                : 'border-white/10 bg-white/[0.02] text-white/35'
                            }`}
                          >
                            <KeyItemIcon
                              color={door.color}
                              className={`h-3.5 w-3.5 shrink-0 ${
                                holding || door.opened ? '' : 'opacity-30'
                              }`}
                            />
                            <span className="text-[11px] font-semibold">
                              {door.opened ? 'Open' : labelForKey(door.color)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div>
                  <div className="mb-1 flex items-baseline justify-between">
                    <span className="text-[10px] font-medium tracking-wide text-white/65 uppercase">
                      Bonus Coins
                    </span>
                    {levelCoinsTotal > 0 && (
                      <span className="text-[10px] text-white/50 tabular-nums">
                        {levelCoinsCollected}/{levelCoinsTotal} here
                      </span>
                    )}
                  </div>
                  <div
                    className={`flex items-center justify-between rounded-xl border px-2 py-1 ${
                      bonusCoinsTotal > 0
                        ? 'border-amber-300/40 bg-amber-400/12 text-amber-100'
                        : 'border-white/10 bg-white/[0.02] text-white/45'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-medium">
                      <BonusCoinIcon className="h-4 w-4 shrink-0" />
                      <span>Total</span>
                    </span>
                    <span className="text-xs font-semibold tabular-nums">
                      {bonusCoinsTotal}
                    </span>
                  </div>
                </div>

                <div>
                  <div className="mb-1 flex items-baseline justify-between">
                    <span className="text-[10px] font-medium tracking-wide text-white/65 uppercase">
                      Inventory
                    </span>
                    <span className="text-[10px] text-amber-300 tabular-nums">
                      {collectedTotal}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    {TREASURE_CATALOG.map((item) => {
                      const count = game.inventory[item.kind] ?? 0;
                      return (
                        <div
                          key={item.kind}
                          className={`flex items-center gap-1.5 rounded-xl border px-2 py-1 ${
                            count > 0
                              ? 'border-amber-300/35 bg-amber-400/10 text-white'
                              : 'border-white/8 bg-white/[0.02] text-white/30'
                          }`}
                        >
                          <TreasureSvgIcon kind={item.kind} className="h-4 w-4 shrink-0" />
                          <span className="text-[11px] font-semibold tabular-nums">
                            {count}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="min-h-[26px]">
                  {notice && (
                    <p className="rounded-xl border border-amber-300/35 bg-amber-400/10 px-2 py-1.5 text-center text-[11px] font-medium text-amber-100">
                      {notice}
                    </p>
                  )}
                </div>
              </div>

              <p className="shrink-0 text-center text-[11px] text-white/45">
                Back · Pause menu
              </p>
            </div>
          </div>
        )
      )}

      {phase === 'PAUSED' && (
        <ArcadePauseOverlay
          title="Treasure Hunt"
          options={PAUSE_OPTIONS}
          focusedIndex={pauseFocus}
          onFocusIndex={(idx) => {
            pauseFocusRef.current = idx;
            setPauseFocus(idx);
          }}
          onSelect={handlePauseSelect}
        />
      )}

      {phase === 'AVATAR_PICKER' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Change Avatar"
          className="absolute inset-0 z-30 flex items-center justify-center rounded-3xl bg-[#050608]/88 p-4"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex w-full max-w-[420px] flex-col items-center gap-4 rounded-3xl border border-white/20 bg-[#0A0D13]/98 px-6 py-6 text-center text-white shadow-2xl">
            <div>
              <h3 className="font-display text-2xl font-semibold tracking-tight text-white">
                Change Avatar
              </h3>
              <p className="mt-1 text-xs text-white/60 sm:text-sm">
                {game?.playerName ?? activePlayer} · Saved for future games
              </p>
            </div>

            <div className="flex h-24 w-24 items-center justify-center rounded-2xl border border-white/15 bg-[#0E131D]">
              <PixelAvatarIcon avatar={avatarDraft} className="h-[72px] w-[72px]" />
            </div>

            <div className="flex w-full flex-col items-center gap-3">
              <div className="flex flex-wrap items-center justify-center gap-2">
                {AVATAR_CHARACTERS.map((char, idx) => {
                  const selected = avatarDraft.character === char.id;
                  const focused =
                    avatarModalFocus.kind === 'char' &&
                    avatarModalFocus.index === idx;
                  return (
                    <button
                      key={char.id}
                      type="button"
                      tabIndex={-1}
                      onFocus={() => {
                        avatarModalFocusRef.current = { kind: 'char', index: idx };
                        setAvatarModalFocus({ kind: 'char', index: idx });
                      }}
                      onClick={() => {
                        const updated: PlayerAvatar = {
                          ...avatarDraftRef.current,
                          character: char.id,
                        };
                        avatarDraftRef.current = updated;
                        setAvatarDraft(updated);
                        avatarModalFocusRef.current = { kind: 'char', index: idx };
                        setAvatarModalFocus({ kind: 'char', index: idx });
                      }}
                      className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border px-3.5 text-sm font-semibold transition-transform focus:outline-none ${
                        focused
                          ? 'scale-[1.04] border-sky-300 bg-sky-400/25 text-white ring-2 ring-sky-300/85'
                          : selected
                          ? 'border-white/45 bg-white/16 text-white'
                          : 'border-white/15 bg-white/[0.06] text-white/75 hover:bg-white/14'
                      }`}
                    >
                      <PixelAvatarIcon
                        avatar={{ character: char.id, color: avatarDraft.color }}
                        className="h-5 w-5 shrink-0"
                      />
                      <span>{char.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-center gap-3 py-1">
                {AVATAR_COLORS.map((col, idx) => {
                  const selected = avatarDraft.color === col.id;
                  const focused =
                    avatarModalFocus.kind === 'color' &&
                    avatarModalFocus.index === idx;
                  return (
                    <button
                      key={col.id}
                      type="button"
                      tabIndex={-1}
                      aria-label={`${col.label} colour`}
                      onFocus={() => {
                        avatarModalFocusRef.current = { kind: 'color', index: idx };
                        setAvatarModalFocus({ kind: 'color', index: idx });
                      }}
                      onClick={() => {
                        const updated: PlayerAvatar = {
                          ...avatarDraftRef.current,
                          color: col.id,
                        };
                        avatarDraftRef.current = updated;
                        setAvatarDraft(updated);
                        avatarModalFocusRef.current = { kind: 'color', index: idx };
                        setAvatarModalFocus({ kind: 'color', index: idx });
                      }}
                      className={`h-9 w-9 rounded-full border-2 transition-transform focus:outline-none ${col.swatchClass} ${
                        focused
                          ? 'scale-110 ring-2 ring-sky-300 ring-offset-2 ring-offset-[#0A0D13]'
                          : selected
                          ? 'scale-105 ring-2 ring-white/85 ring-offset-2 ring-offset-[#0A0D13]'
                          : 'opacity-75 hover:opacity-100'
                      }`}
                    />
                  );
                })}
              </div>
            </div>

            <div className="flex w-full items-center gap-3 pt-1">
              <button
                type="button"
                tabIndex={-1}
                onFocus={() => {
                  avatarModalFocusRef.current = { kind: 'done' };
                  setAvatarModalFocus({ kind: 'done' });
                }}
                onClick={saveAvatarPicker}
                className={`min-h-[46px] flex-1 rounded-2xl border px-5 text-base font-semibold transition-transform focus:outline-none ${
                  avatarModalFocus.kind === 'done'
                    ? 'scale-[1.03] border-sky-300 bg-emerald-500/30 text-white ring-2 ring-sky-300/85'
                    : 'border-emerald-300/40 bg-emerald-500/15 text-emerald-100'
                }`}
              >
                Done
              </button>
              <button
                type="button"
                tabIndex={-1}
                onFocus={() => {
                  avatarModalFocusRef.current = { kind: 'cancel' };
                  setAvatarModalFocus({ kind: 'cancel' });
                }}
                onClick={cancelAvatarPicker}
                className={`min-h-[46px] flex-1 rounded-2xl border px-5 text-base font-medium transition-transform focus:outline-none ${
                  avatarModalFocus.kind === 'cancel'
                    ? 'scale-[1.03] border-sky-300 bg-white/20 text-white ring-2 ring-sky-300/85'
                    : 'border-white/20 bg-white/[0.07] text-white/80'
                }`}
              >
                Back
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
});

TreasureHuntOverlay.displayName = 'TreasureHuntOverlay';

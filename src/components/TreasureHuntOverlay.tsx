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
  BonusCoin,
  centerCameraOn,
  generateTreasureLevel,
  KeyColor,
  loadTreasureHuntSave,
  loadTreasureHuntSaves,
  LockedDoor,
  mazeSizeForLevel,
  MazeKey,
  samePoint,
  saveTreasureHuntState,
  SwitchGate,
  TREASURE_CATALOG,
  TREASURE_VIEW_COLS,
  TREASURE_VIEW_ROWS,
  TreasureHuntSaveState,
  TreasureKind,
  updateCameraForMove,
} from '../utils/treasureMaze';
import { ArcadePauseOverlay, PauseMenuOption } from './ArcadePauseOverlay';
import {
  BonusCoinIcon,
  DoorMarkerIcon,
  FloorSwitchIcon,
  GateBarrierIcon,
  KeyItemIcon,
  LockedDoorIcon,
  PlayerExplorerIcon,
  PortalPadIcon,
  TreasureSvgIcon,
} from './TreasureHuntIcons';

export type TreasureHuntDirection = 'up' | 'down' | 'left' | 'right';

export interface TreasureHuntHandle {
  handleDirection: (dir: TreasureHuntDirection) => void;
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
  | 'LEVEL_COMPLETE'
  | 'SAVE_NAME';

type NamePickerFocus =
  | { kind: 'quick'; index: number }
  | { kind: 'input' }
  | { kind: 'primary' }
  | { kind: 'cancel' };

const PAUSE_OPTIONS: readonly PauseMenuOption[] = [
  { id: 'continue', label: 'Continue' },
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
  };
}

function totalTreasureCount(inv: Partial<Record<TreasureKind, number>>): number {
  let sum = 0;
  for (const item of TREASURE_CATALOG) {
    sum += inv[item.kind] ?? 0;
  }
  return sum;
}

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

  const onBackToArcadeRef = useRef(onBackToArcade);
  onBackToArcadeRef.current = onBackToArcade;
  const onScoreSavedRef = useRef(onScoreSaved);
  onScoreSavedRef.current = onScoreSaved;

  const [phase, setPhase] = useState<GamePhase>('START');
  const [game, setGame] = useState<TreasureHuntSaveState | null>(null);
  const [activePlayer, setActivePlayer] = useState<string>(
    savedSnapshot?.playerName ?? 'Explorer'
  );
  const [playerNameInput, setPlayerNameInput] = useState<string>('');
  const [nameFocus, setNameFocus] = useState<NamePickerFocus>({ kind: 'input' });
  const [startFocus, setStartFocus] = useState<number>(0);
  const [continueFocus, setContinueFocus] = useState<number>(0);
  const [pauseFocus, setPauseFocus] = useState<number>(0);
  const [completeFocus, setCompleteFocus] = useState<number>(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [bumpKey, setBumpKey] = useState<number>(0);

  const playerNamesRef = useRef(playerNames);
  playerNamesRef.current = playerNames;
  const playerNameInputRef = useRef(playerNameInput);
  playerNameInputRef.current = playerNameInput;
  const nameFocusRef = useRef(nameFocus);
  nameFocusRef.current = nameFocus;

  const hasSave = savedSnapshot !== null;
  const bestLevel = record.highScore;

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
    (nextState: TreasureHuntSaveState, chosenPlayer?: string) => {
      clearNoticeTimer();
      const resolvedName =
        sanitizePlayerName(
          chosenPlayer ?? nextState.playerName ?? activePlayerRef.current
        ) || 'Explorer';
      activePlayerRef.current = resolvedName;
      setActivePlayer(resolvedName);
      const stamped: TreasureHuntSaveState = {
        ...nextState,
        playerName: resolvedName,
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
    setPlayerNameInput('');
    playerNameInputRef.current = '';
    const initialFocus: NamePickerFocus =
      names.length > 0 ? { kind: 'quick', index: 0 } : { kind: 'input' };
    nameFocusRef.current = initialFocus;
    setNameFocus(initialFocus);
    phaseRef.current = 'WHO_PLAYING';
    setPhase('WHO_PLAYING');
  }, [clearNoticeTimer]);

  const startNewGameAs = useCallback(
    (rawName: string) => {
      blurNameInputClean();
      const cleanName = sanitizePlayerName(rawName) || 'Explorer';
      const fresh = generateTreasureLevel(1, undefined, {});
      startLevelState(fresh, cleanName);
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
      generateTreasureLevel(cur.level + 1, cur.exitSide, cur.inventory);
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
    if (collectedCoinsCount > 0) {
      decrementInventory(nextInventory, 'coin', collectedCoinsCount);
    }
    const resetState: TreasureHuntSaveState = {
      ...cur,
      playerPos: { x: cur.entrancePos.x, y: cur.entrancePos.y },
      treasureCollected: false,
      inventory: nextInventory,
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
    const prefill =
      sanitizePlayerName(
        gameRef.current?.playerName ?? activePlayerRef.current
      ) || '';
    setPlayerNameInput(prefill);
    playerNameInputRef.current = prefill;
    const initialFocus: NamePickerFocus =
      names.length > 0 ? { kind: 'quick', index: 0 } : { kind: 'input' };
    nameFocusRef.current = initialFocus;
    setNameFocus(initialFocus);
    phaseRef.current = 'SAVE_NAME';
    setPhase('SAVE_NAME');
  }, [clearNoticeTimer]);

  const commitSaveAndExit = useCallback(
    (rawName: string) => {
      blurNameInputClean();
      clearNoticeTimer();
      const cleanName =
        sanitizePlayerName(rawName) ||
        sanitizePlayerName(activePlayerRef.current) ||
        'Explorer';
      activePlayerRef.current = cleanName;
      setActivePlayer(cleanName);
      const cur = gameRef.current;
      if (cur) {
        const toSave: TreasureHuntSaveState =
          saveReturnPhaseRef.current === 'LEVEL_COMPLETE'
            ? {
                ...(pendingNextLevelRef.current ??
                  generateTreasureLevel(
                    cur.level + 1,
                    cur.exitSide,
                    cur.inventory
                  )),
                playerName: cleanName,
                updatedAt: Date.now(),
              }
            : {
                ...cur,
                playerName: cleanName,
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
    };
  }, [clearNoticeTimer, openPause]);

  const closePause = useCallback(() => {
    if (phaseRef.current !== 'PAUSED') return;
    phaseRef.current = 'PLAYING';
    setPhase('PLAYING');
  }, []);

  const handlePauseSelect = useCallback(
    (id: PauseMenuOption['id']) => {
      if (id === 'continue') {
        closePause();
      } else if (id === 'restart') {
        restartCurrentRound();
      } else if (id === 'save-exit') {
        openSaveNamePrompt();
      } else if (id === 'exit') {
        exitGame();
      }
    },
    [closePause, restartCurrentRound, openSaveNamePrompt, exitGame]
  );

  const attemptMove = useCallback(
    (dir: TreasureHuntDirection) => {
      if (phaseRef.current !== 'PLAYING') return;
      const cur = gameRef.current;
      if (!cur) return;

      const dx = dir === 'left' ? -1 : dir === 'right' ? 1 : 0;
      const dy = dir === 'up' ? -1 : dir === 'down' ? 1 : 0;
      const nx = cur.playerPos.x + dx;
      const ny = cur.playerPos.y + dy;

      if (
        nx < 0 ||
        ny < 0 ||
        nx >= cur.size ||
        ny >= cur.size ||
        cur.grid[ny][nx] !== 1
      ) {
        setBumpKey((k) => k + 1);
        return;
      }

      const switches = cur.switches ?? [];
      const doors = cur.doors ?? [];
      const keys = cur.keys ?? [];
      const bonusCoins = cur.bonusCoins ?? [];
      const portals = cur.portals ?? [];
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
        setBumpKey((k) => k + 1);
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
          setBumpKey((k) => k + 1);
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
      let stepNotice: string | null = doorUnlockedNotice;

      // Bonus coin in dead end adds directly to coin count
      const coinHere = bonusCoins.find(
        (c) => !c.collected && c.x === nextPlayer.x && c.y === nextPlayer.y
      );
      if (coinHere) {
        nextBonusCoins = bonusCoins.map((c) =>
          c.x === coinHere.x && c.y === coinHere.y
            ? { ...c, collected: true }
            : c
        );
        nextInventory = {
          ...nextInventory,
          coin: (nextInventory.coin ?? 0) + 1,
        };
        if (!stepNotice) stepNotice = '+1 Bonus Coin!';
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

      const updated: TreasureHuntSaveState = {
        ...cur,
        playerPos: nextPlayer,
        camera: nextCamera,
        treasureCollected: nextCollected,
        inventory: nextInventory,
        bonusCoins: nextBonusCoins,
        switches: nextSwitches,
        doors: nextDoors,
        keys: nextKeys,
        heldKeys: nextHeldKeys,
        updatedAt: Date.now(),
      };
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
              nextInventory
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
    [showBriefNotice, clearNoticeTimer, updateBestLevel]
  );

  const handleDirection = useCallback(
    (dir: TreasureHuntDirection) => {
      const curPhase = phaseRef.current;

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
        } else if (current.kind === 'input') {
          if (dir === 'up' && hasQuick) {
            next = { kind: 'quick', index: 0 };
          } else if (dir === 'down' || dir === 'right') {
            next = { kind: 'primary' };
          }
        } else if (current.kind === 'primary') {
          if (dir === 'up' || dir === 'left') {
            next = { kind: 'input' };
          } else if (dir === 'right' || dir === 'down') {
            next = { kind: 'cancel' };
          }
        } else if (current.kind === 'cancel') {
          if (dir === 'up') {
            next = { kind: 'input' };
          } else if (dir === 'left') {
            next = { kind: 'primary' };
          }
        }

        nameFocusRef.current = next;
        setNameFocus(next);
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

      attemptMove(dir);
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
          if (curPhase === 'WHO_PLAYING') startNewGameAs(chosen);
          else commitSaveAndExit(chosen);
        }
      } else if (current.kind === 'input') {
        if (nameInputRef.current) {
          activateTextInputEdit(nameInputRef.current);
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
  }, [cancelContinuePicker, cancelWhoPlaying, cancelSaveNamePrompt, openPause, closePause, exitGame]);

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

  const visibleCols = game ? Math.min(game.size, TREASURE_VIEW_COLS) : 10;
  const visibleRows = game ? Math.min(game.size, TREASURE_VIEW_ROWS) : 10;
  const gridColsClass = visibleCols >= 12 ? 'grid-cols-12' : 'grid-cols-10';
  const canScrollLeft = Boolean(game && game.camera.x > 0);
  const canScrollRight = Boolean(game && game.camera.x + visibleCols < game.size);
  const canScrollUp = Boolean(game && game.camera.y > 0);
  const canScrollDown = Boolean(game && game.camera.y + visibleRows < game.size);

  const isSaveNameMode = phase === 'SAVE_NAME';

  const activeDoors = game?.doors ?? [];
  const activeKeys = game?.keys ?? [];
  const activeHeldKeys = game?.heldKeys ?? [];
  const activeSwitches = game?.switches ?? [];
  const activeBonusCoins = game?.bonusCoins ?? [];
  const activePortals = game?.portals ?? [];
  const levelCoinsCollected = activeBonusCoins.filter((c) => c.collected).length;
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

  return (
    <div className="tv-surface relative flex max-h-[94vh] w-full max-w-[820px] flex-col gap-3 overflow-hidden rounded-3xl border border-white/15 bg-[#0A0D13]/96 p-4 text-white shadow-2xl sm:p-5">
      {/* Compact Header */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <div className="flex items-baseline gap-3">
          <h2 className="font-display text-xl font-light tracking-tight text-white sm:text-2xl">
            Treasure Hunt
          </h2>
          {game &&
            phase !== 'START' &&
            phase !== 'CONTINUE_PICKER' &&
            phase !== 'WHO_PLAYING' && (
              <span className="text-xs font-medium text-emerald-300/90 sm:text-sm">
                {game.playerName ?? activePlayer}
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
                  {allSaves.slice(0, 4).map((save) => (
                    <div
                      key={`${save.playerName ?? 'Explorer'}-${save.updatedAt}`}
                      className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs"
                    >
                      <span className="truncate font-medium text-white">
                        {save.playerName ?? 'Explorer'}
                      </span>
                      <span className="ml-2 shrink-0 text-amber-300 tabular-nums">
                        Lvl {save.level}
                      </span>
                    </div>
                  ))}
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
                {collectedTotal === 0 ? (
                  <p className="py-3 text-xs text-white/45 sm:text-sm">
                    Find treasure inside each maze to fill your bag.
                  </p>
                ) : (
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
                  className={`flex min-h-[54px] w-full items-center justify-between gap-3 rounded-2xl border px-5 text-left transition-transform focus:outline-none ${
                    isFocused
                      ? 'scale-[1.03] border-sky-300 bg-emerald-500/30 text-white ring-2 ring-sky-300/85'
                      : 'border-white/20 bg-white/[0.07] text-white/90 hover:bg-white/14'
                  }`}
                >
                  <span className="truncate text-base font-semibold sm:text-lg">
                    {save.playerName ?? 'Explorer'}
                  </span>
                  <span className="flex shrink-0 items-center gap-3 text-xs tabular-nums sm:text-sm">
                    <span className="font-semibold text-amber-300">
                      Lvl {save.level}
                    </span>
                    <span className="text-white/65">{bagCount} found</span>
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
        <div className="flex flex-col items-center justify-center gap-5 rounded-2xl border border-white/12 bg-[#050608] px-6 py-7 text-center">
          <div>
            <p className="font-display text-2xl font-semibold tracking-tight text-amber-300 sm:text-3xl">
              {isSaveNameMode ? 'Save Progress' : "Who's playing?"}
            </p>
            <p className="mt-1 text-xs text-white/65 sm:text-sm">
              {isSaveNameMode
                ? `Pick a player name or type a new one to save Level ${game?.level ?? 1}.`
                : 'Pick a name from the leaderboard or enter a new one.'}
            </p>
          </div>

          {playerNames.length > 0 && (
            <div className="flex max-w-full flex-wrap items-center justify-center gap-2.5">
              {playerNames.map((name, idx) => {
                const isFocused =
                  nameFocus.kind === 'quick' && nameFocus.index === idx;
                return (
                  <button
                    key={name}
                    type="button"
                    tabIndex={-1}
                    onFocus={() => {
                      nameFocusRef.current = { kind: 'quick', index: idx };
                      setNameFocus({ kind: 'quick', index: idx });
                    }}
                    onClick={() => {
                      if (isSaveNameMode) commitSaveAndExit(name);
                      else startNewGameAs(name);
                    }}
                    className={`min-h-[46px] rounded-2xl border px-5 text-sm font-semibold transition-transform focus:outline-none sm:text-base ${
                      isFocused
                        ? 'scale-[1.04] border-sky-300 bg-sky-400/25 text-white ring-2 ring-sky-300/85'
                        : 'border-white/20 bg-white/[0.08] text-white/85 hover:bg-white/16'
                    }`}
                  >
                    {name}
                  </button>
                );
              })}
            </div>
          )}

          <form
            className="flex w-full max-w-md flex-col items-center gap-3"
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
                playerNameInputRef.current = e.target.value;
                setPlayerNameInput(e.target.value);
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
              className={`min-h-[48px] w-full rounded-2xl border bg-white/[0.08] px-4 text-center text-base text-white placeholder-white/40 focus:outline-none ${
                nameFocus.kind === 'input'
                  ? 'border-sky-300 ring-2 ring-sky-300/75'
                  : 'border-white/20'
              }`}
            />

            <div className="flex w-full items-center justify-center gap-3">
              <button
                type="submit"
                tabIndex={-1}
                onFocus={() => {
                  nameFocusRef.current = { kind: 'primary' };
                  setNameFocus({ kind: 'primary' });
                }}
                className={`min-h-[48px] flex-1 rounded-2xl border px-5 text-base font-semibold transition-transform focus:outline-none ${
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
                className={`min-h-[48px] flex-1 rounded-2xl border px-5 text-base font-medium transition-transform focus:outline-none ${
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
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-amber-300/50 bg-amber-400/15">
            <TreasureSvgIcon kind={game.treasureKind} className="h-11 w-11" />
          </div>
          <div className="flex flex-col gap-1">
            <p className="font-display text-3xl font-semibold text-emerald-300 sm:text-4xl">
              Level {game.level} Complete!
            </p>
            <p className="text-sm text-white/75 sm:text-base">
              Added 1 {labelForTreasure(game.treasureKind)}
              {levelCoinsCollected > 0
                ? ` · +${levelCoinsCollected} bonus coin${
                    levelCoinsCollected === 1 ? '' : 's'
                  }`
                : ''}{' '}
              · Next maze: {mazeSizeForLevel(game.level + 1)}×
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
          <div className="flex flex-col gap-3 sm:flex-row sm:items-stretch">
            {/* Fixed-size Scrolling Maze Viewport */}
            <div className="relative flex flex-1 flex-col items-center justify-center rounded-2xl border border-white/12 bg-[#050608] p-3">
              {canScrollUp && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1 left-1/2 -translate-x-1/2 text-xs text-sky-300/80"
                >
                  ▲
                </span>
              )}
              {canScrollDown && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute bottom-1 left-1/2 -translate-x-1/2 text-xs text-sky-300/80"
                >
                  ▼
                </span>
              )}
              {canScrollLeft && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute left-1.5 top-1/2 -translate-y-1/2 text-xs text-sky-300/80"
                >
                  ◄
                </span>
              )}
              {canScrollRight && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 text-xs text-sky-300/80"
                >
                  ►
                </span>
              )}

              <div
                key={`maze-bump-${bumpKey}`}
                role="grid"
                aria-label={`Treasure Hunt maze level ${game.level}`}
                className={`grid ${gridColsClass} gap-[2px] rounded-xl bg-[#050608] p-1`}
              >
                {Array.from({ length: visibleRows }, (_, ry) => {
                  const wy = game.camera.y + ry;
                  return Array.from({ length: visibleCols }, (_, rx) => {
                    const wx = game.camera.x + rx;
                    const isWall = game.grid[wy]?.[wx] !== 1;
                    const isPlayer =
                      game.playerPos.x === wx && game.playerPos.y === wy;
                    const isTreasure =
                      !game.treasureCollected &&
                      game.treasurePos.x === wx &&
                      game.treasurePos.y === wy;
                    const isEntrance =
                      game.entrancePos.x === wx && game.entrancePos.y === wy;
                    const isExit =
                      game.exitPos.x === wx && game.exitPos.y === wy;

                    const cellPos = { x: wx, y: wy };
                    const unopenedDoor = activeDoors.find(
                      (d) => !d.opened && samePoint(d.pos, cellPos)
                    );
                    const closedGate = activeSwitches.some(
                      (s) => !s.activated && samePoint(s.gatePos, cellPos)
                    );
                    const uncollectedKey = activeKeys.find(
                      (k) => !k.collected && samePoint(k.pos, cellPos)
                    );
                    const uncollectedCoin = activeBonusCoins.some(
                      (c) => !c.collected && c.x === wx && c.y === wy
                    );
                    const floorSwitch = activeSwitches.find((s) =>
                      samePoint(s.switchPos, cellPos)
                    );
                    const portal = activePortals.find(
                      (p) => samePoint(p.a, cellPos) || samePoint(p.b, cellPos)
                    );

                    const tileClass = isWall
                      ? 'border border-sky-400/25 bg-sky-950/80'
                      : unopenedDoor
                      ? unopenedDoor.color === 'ruby'
                        ? 'border border-rose-400/60 bg-rose-950/55'
                        : 'border border-amber-300/60 bg-amber-950/55'
                      : closedGate
                      ? 'border border-teal-300/55 bg-teal-950/55'
                      : isExit && game.treasureCollected
                      ? 'border border-emerald-300/60 bg-emerald-500/20'
                      : isTreasure
                      ? 'border border-amber-300/50 bg-amber-400/15'
                      : portal
                      ? portal.id === 'b'
                        ? 'border border-orange-300/45 bg-orange-500/12'
                        : 'border border-purple-300/45 bg-purple-500/15'
                      : floorSwitch
                      ? 'border border-teal-300/35 bg-teal-500/10'
                      : 'bg-[#0E131D]';

                    return (
                      <div
                        key={`${rx}-${ry}`}
                        className={`flex h-9 w-9 items-center justify-center rounded-md sm:h-10 sm:w-10 ${tileClass}`}
                      >
                        {isPlayer ? (
                          <PlayerExplorerIcon className="h-7 w-7 sm:h-8 sm:w-8" />
                        ) : unopenedDoor ? (
                          <LockedDoorIcon
                            color={unopenedDoor.color}
                            className="h-7 w-7 sm:h-8 sm:w-8"
                          />
                        ) : closedGate ? (
                          <GateBarrierIcon className="h-7 w-7 sm:h-8 sm:w-8" />
                        ) : isTreasure ? (
                          <TreasureSvgIcon
                            kind={game.treasureKind}
                            className="h-6 w-6 sm:h-7 sm:w-7"
                          />
                        ) : uncollectedKey ? (
                          <KeyItemIcon
                            color={uncollectedKey.color}
                            className="h-6 w-6 sm:h-7 sm:w-7"
                          />
                        ) : uncollectedCoin ? (
                          <BonusCoinIcon className="h-5 w-5 sm:h-6 sm:w-6" />
                        ) : isExit ? (
                          <DoorMarkerIcon
                            kind={
                              game.treasureCollected ? 'exit-open' : 'exit-locked'
                            }
                            className="h-6 w-6 sm:h-7 sm:w-7"
                          />
                        ) : floorSwitch ? (
                          <FloorSwitchIcon
                            activated={floorSwitch.activated}
                            className="h-6 w-6 sm:h-7 sm:w-7"
                          />
                        ) : portal ? (
                          <PortalPadIcon
                            id={portal.id}
                            className="h-7 w-7 sm:h-8 sm:w-8"
                          />
                        ) : isEntrance ? (
                          <DoorMarkerIcon
                            kind="entrance"
                            className="h-6 w-6 opacity-75 sm:h-7 sm:w-7"
                          />
                        ) : null}
                      </div>
                    );
                  });
                })}
              </div>
            </div>

            {/* Compact Inventory & Objective Sidebar */}
            <div className="flex w-full shrink-0 flex-col justify-between gap-3 rounded-2xl border border-white/12 bg-white/[0.03] p-4 sm:w-[205px]">
              <div className="flex flex-col gap-3">
                <div className="rounded-xl border border-white/10 bg-[#050608]/80 p-3 text-center">
                  <p className="text-[11px] font-medium tracking-wider text-white/50 uppercase">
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

                {activeDoors.length > 0 && (
                  <div>
                    <div className="mb-1.5 flex items-baseline justify-between">
                      <span className="text-xs font-medium tracking-wide text-white/65 uppercase">
                        Keys
                      </span>
                      <span className="text-xs text-white/45 tabular-nums">
                        {activeDoors.filter((d) => d.opened).length}/{activeDoors.length}{' '}
                        open
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {activeDoors.map((door) => {
                        const holding = activeHeldKeys.includes(door.color);
                        return (
                          <div
                            key={`${door.color}-${door.pos.x}-${door.pos.y}`}
                            className={`flex flex-1 min-w-[78px] items-center justify-center gap-1.5 rounded-xl border px-2 py-1.5 ${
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
                              className={`h-4 w-4 shrink-0 ${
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
                  <div className="mb-2 flex items-baseline justify-between">
                    <span className="text-xs font-medium tracking-wide text-white/65 uppercase">
                      Inventory
                    </span>
                    <span className="text-xs text-amber-300 tabular-nums">
                      {collectedTotal}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {TREASURE_CATALOG.map((item) => {
                      const count = game.inventory[item.kind] ?? 0;
                      return (
                        <div
                          key={item.kind}
                          className={`flex items-center gap-1.5 rounded-xl border px-2 py-1.5 ${
                            count > 0
                              ? 'border-amber-300/35 bg-amber-400/10 text-white'
                              : 'border-white/8 bg-white/[0.02] text-white/30'
                          }`}
                        >
                          <TreasureSvgIcon kind={item.kind} className="h-5 w-5 shrink-0" />
                          <span className="text-xs font-semibold tabular-nums">
                            {count}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {notice && (
                  <p className="rounded-xl border border-amber-300/35 bg-amber-400/10 px-2.5 py-2 text-center text-xs font-medium text-amber-100">
                    {notice}
                  </p>
                )}
              </div>

              <p className="text-center text-xs text-white/45">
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
    </div>
  );
});

TreasureHuntOverlay.displayName = 'TreasureHuntOverlay';

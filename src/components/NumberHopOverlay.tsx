import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  getAllArcadePlayerNames,
  getNumberHopProfile,
  getNumberHopState,
  NUMBER_HOP_DEFAULT_PLAYER,
  NumberHopProfile,
  saveNumberHopProfile,
} from '../utils/arcadeScores';
import { ArcadePauseOverlay, PauseMenuOption } from './ArcadePauseOverlay';

const PAUSE_OPTIONS: readonly PauseMenuOption[] = [
  { id: 'continue', label: 'Continue' },
  { id: 'save-exit', label: 'Save & Exit' },
  { id: 'exit', label: 'Exit' },
];

export type NumberHopDirection = 'up' | 'down' | 'left' | 'right';
type GamePhase = 'READY' | 'PLAYING';
type Operator = '+' | '−';
type StickerId = 'frog' | 'star' | 'rainbow' | 'turtle' | 'butterfly' | 'trophy';
type FeedbackKind = 'idle' | 'correct' | 'wrong' | 'levelup';

export interface NumberHopHandle {
  handleDirection: (dir: NumberHopDirection) => void;
  handleConfirm: () => void;
  handleBack: () => void;
  handleHome?: () => boolean;
}

interface NumberHopOverlayProps {
  onBackToArcade: () => void;
}

interface Equation {
  a: number;
  b: number;
  op: Operator;
  answer: number;
  choices: [number, number, number];
  key: string;
}

interface StickerDef {
  id: StickerId;
  label: string;
  unlockLevel: number;
}

const MAX_LEVEL = 6;
const CORRECT_PER_LEVEL = 5;

const STICKERS: readonly StickerDef[] = [
  { id: 'frog', label: 'Frog', unlockLevel: 1 },
  { id: 'star', label: 'Star', unlockLevel: 2 },
  { id: 'rainbow', label: 'Rainbow', unlockLevel: 3 },
  { id: 'turtle', label: 'Turtle', unlockLevel: 4 },
  { id: 'butterfly', label: 'Butterfly', unlockLevel: 5 },
  { id: 'trophy', label: 'Trophy', unlockLevel: 6 },
];

// Calm 60-30-10 pond surface shifts per level (compositor-friendly flat solid colors, zero blur/gradients)
const LEVEL_THEMES: readonly {
  name: string;
  pondBg: string;
  cardBg: string;
  border: string;
  accentText: string;
}[] = [
  {
    name: 'Dawn Pond',
    pondBg: 'bg-[#0B2229]',
    cardBg: 'bg-[#12313A]',
    border: 'border-[#4D9A86]/35',
    accentText: 'text-[#8CE6CE]',
  },
  {
    name: 'Sunny Lily',
    pondBg: 'bg-[#0F2723]',
    cardBg: 'bg-[#173630]',
    border: 'border-[#64AD72]/35',
    accentText: 'text-[#A6EC9E]',
  },
  {
    name: 'Emerald Stream',
    pondBg: 'bg-[#0B242B]',
    cardBg: 'bg-[#12343D]',
    border: 'border-[#54A8A2]/35',
    accentText: 'text-[#8AEAE2]',
  },
  {
    name: 'Amber Dusk',
    pondBg: 'bg-[#1B2229]',
    cardBg: 'bg-[#252F38]',
    border: 'border-[#D49F55]/35',
    accentText: 'text-[#F6C851]',
  },
  {
    name: 'Lotus Evening',
    pondBg: 'bg-[#181E2D]',
    cardBg: 'bg-[#222B3F]',
    border: 'border-[#8D9AE0]/35',
    accentText: 'text-[#C2CCFF]',
  },
  {
    name: 'Starlight Lagoon',
    pondBg: 'bg-[#0D1A2B]',
    cardBg: 'bg-[#14273F]',
    border: 'border-[#7BB8E8]/40',
    accentText: 'text-[#A9DAFF]',
  },
];

// Crisp custom inline SVGs (zero emojis, zero external assets, zero SVG filters)

export const FrogIconSvg: React.FC<{ className?: string }> = ({
  className = 'h-5 w-5',
}) => (
  <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
    <circle cx="15" cy="14" r="6" fill="#4FB376" />
    <circle cx="33" cy="14" r="6" fill="#4FB376" />
    <circle cx="15" cy="14" r="3.4" fill="#F8FAFC" />
    <circle cx="33" cy="14" r="3.4" fill="#F8FAFC" />
    <circle cx="15.8" cy="14.4" r="1.8" fill="#0E2019" />
    <circle cx="32.2" cy="14.4" r="1.8" fill="#0E2019" />
    <ellipse cx="24" cy="27" rx="16" ry="13" fill="#4FB376" />
    <ellipse cx="24" cy="31" rx="10.5" ry="7" fill="#A9E5B8" />
    <circle cx="12.5" cy="27" r="2.4" fill="#F09A9E" />
    <circle cx="35.5" cy="27" r="2.4" fill="#F09A9E" />
    <path
      d="M16 28.5 Q24 34 32 28.5"
      fill="none"
      stroke="#0E2019"
      strokeWidth="2.4"
      strokeLinecap="round"
    />
  </svg>
);

const FrogMascotSvg: React.FC<{
  mood: 'idle' | 'happy' | 'blink';
  className?: string;
}> = ({ mood, className = 'h-16 w-16' }) => (
  <svg viewBox="0 0 64 56" className={className} aria-hidden="true">
    {/* Back legs */}
    <ellipse cx="13" cy="44" rx="8" ry="5" fill="#358C59" />
    <ellipse cx="51" cy="44" rx="8" ry="5" fill="#358C59" />
    <path
      d="M8 48 L14 46 M12 49 L18 47 M56 48 L50 46 M52 49 L46 47"
      stroke="#358C59"
      strokeWidth="3"
      strokeLinecap="round"
    />
    {/* Eye bumps */}
    <circle cx="20" cy="16" r="8.5" fill="#4FB376" />
    <circle cx="44" cy="16" r="8.5" fill="#4FB376" />
    {/* Body */}
    <ellipse cx="32" cy="33" rx="22" ry="17" fill="#4FB376" />
    <ellipse cx="32" cy="38" rx="14.5" ry="9.5" fill="#B2EAC0" />
    {/* Eyes */}
    {mood === 'blink' ? (
      <>
        <path
          d="M15 16 Q20 19 25 16"
          fill="none"
          stroke="#0E2019"
          strokeWidth="2.6"
          strokeLinecap="round"
        />
        <path
          d="M39 16 Q44 19 49 16"
          fill="none"
          stroke="#0E2019"
          strokeWidth="2.6"
          strokeLinecap="round"
        />
      </>
    ) : (
      <>
        <circle cx="20" cy="16" r="5" fill="#F8FAFC" />
        <circle cx="44" cy="16" r="5" fill="#F8FAFC" />
        <circle cx="21" cy={mood === 'happy' ? '15' : '16.5'} r="2.6" fill="#0E2019" />
        <circle cx="43" cy={mood === 'happy' ? '15' : '16.5'} r="2.6" fill="#0E2019" />
        <circle cx="22.2" cy="14.2" r="1" fill="#FFFFFF" />
        <circle cx="44.2" cy="14.2" r="1" fill="#FFFFFF" />
      </>
    )}
    {/* Cheeks */}
    <circle cx="17" cy="32" r="3.4" fill="#F19B9E" />
    <circle cx="47" cy="32" r="3.4" fill="#F19B9E" />
    {/* Smile */}
    <path
      d={mood === 'happy' ? 'M21 31 Q32 42 43 31' : 'M22 33 Q32 39.5 42 33'}
      fill={mood === 'happy' ? '#2C6345' : 'none'}
      stroke="#0E2019"
      strokeWidth="2.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const LilyPadSvg: React.FC<{
  state: 'default' | 'focused' | 'correct' | 'wrong' | 'hint';
}> = ({ state }) => {
  const fill =
    state === 'correct'
      ? '#3FA36C'
      : state === 'wrong'
      ? '#6D4C4C'
      : state === 'focused'
      ? '#34875D'
      : state === 'hint'
      ? '#3B9467'
      : '#266949';
  const stroke =
    state === 'correct'
      ? '#F6C851'
      : state === 'hint'
      ? '#F6C851'
      : state === 'focused'
      ? '#E9FAF0'
      : state === 'wrong'
      ? '#E08B8B'
      : '#4DA678';
  return (
    <svg
      viewBox="0 0 140 100"
      className="h-full w-full"
      aria-hidden="true"
    >
      {/* Subtle pond water ring beneath pad */}
      <ellipse
        cx="70"
        cy="56"
        rx="66"
        ry="40"
        fill="#07191F"
        stroke="none"
      />
      {/* Main scalloped lily pad with classic V-notch */}
      <path
        d="M70 10 C105 10, 134 27, 134 50 C134 73, 105 90, 70 90 C35 90, 6 73, 6 50 C6 33, 21 18, 45 13 L68 46 L70 10 Z"
        fill={fill}
        stroke={stroke}
        strokeWidth={state === 'focused' || state === 'correct' || state === 'hint' ? '4' : '2.2'}
        strokeLinejoin="round"
      />
      {/* Crisp leaf vein highlights */}
      <path
        d="M68 46 L25 48 M68 46 L39 74 M68 46 L94 74 M68 46 L114 48 M68 46 L102 25"
        stroke={stroke}
        strokeWidth="1.5"
        strokeOpacity="0.35"
        strokeLinecap="round"
      />
    </svg>
  );
};

const StarSvg: React.FC<{
  filled?: boolean;
  className?: string;
}> = ({ filled = true, className = 'h-5 w-5' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      d="M12 2.4 L14.9 8.3 L21.4 9.2 L16.7 13.8 L17.8 20.3 L12 17.2 L6.2 20.3 L7.3 13.8 L2.6 9.2 L9.1 8.3 Z"
      fill={filled ? '#F6C851' : 'none'}
      stroke={filled ? '#FFE18C' : '#6A8F99'}
      strokeWidth="1.8"
      strokeLinejoin="round"
    />
  </svg>
);

const CountingDotSvg: React.FC<{
  tone: 'first' | 'second' | 'removed';
}> = ({ tone }) => {
  const fill = tone === 'first' ? '#72DEC2' : tone === 'second' ? '#F6C851' : '#355159';
  const stroke = tone === 'first' ? '#B9F4E5' : tone === 'second' ? '#FFE499' : '#E08B8B';
  return (
    <svg viewBox="0 0 24 24" className="h-6 w-6 sm:h-7 sm:w-7" aria-hidden="true">
      <circle cx="12" cy="12" r="8.5" fill={fill} stroke={stroke} strokeWidth="2" />
      {tone === 'removed' ? (
        <path
          d="M6.5 6.5 L17.5 17.5 M17.5 6.5 L6.5 17.5"
          stroke="#F8FAFC"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
      ) : (
        <circle cx="9.2" cy="9.2" r="2.1" fill="#FFFFFF" fillOpacity="0.65" />
      )}
    </svg>
  );
};

const NumberHopStickerSvg: React.FC<{
  id: StickerId;
  unlocked: boolean;
  className?: string;
}> = ({ id, unlocked, className = 'h-8 w-8' }) => {
  if (!unlocked) {
    return (
      <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
        <circle
          cx="20"
          cy="20"
          r="15"
          fill="#0D2229"
          stroke="#3E616B"
          strokeWidth="2"
          strokeDasharray="4 3"
        />
        <path
          d="M20 12 L22 17 L27 17.5 L23.2 21 L24.3 26 L20 23.3 L15.7 26 L16.8 21 L13 17.5 L18 17 Z"
          fill="none"
          stroke="#4F7480"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  switch (id) {
    case 'frog':
      return <FrogIconSvg className={className} />;
    case 'star':
      return (
        <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
          <path
            d="M20 4.5 L24.6 13.8 L34.8 15.3 L27.4 22.5 L29.1 32.7 L20 27.9 L10.9 32.7 L12.6 22.5 L5.2 15.3 L15.4 13.8 Z"
            fill="#F6C851"
            stroke="#FFF0B8"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <circle cx="16.5" cy="18.5" r="1.5" fill="#4A3407" />
          <circle cx="23.5" cy="18.5" r="1.5" fill="#4A3407" />
        </svg>
      );
    case 'rainbow':
      return (
        <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
          <path d="M5 29 A15 15 0 0 1 35 29" fill="none" stroke="#EF7979" strokeWidth="4" strokeLinecap="round" />
          <path d="M9.5 29 A10.5 10.5 0 0 1 30.5 29" fill="none" stroke="#F6C851" strokeWidth="4" strokeLinecap="round" />
          <path d="M14 29 A6 6 0 0 1 26 29" fill="none" stroke="#62C99A" strokeWidth="4" strokeLinecap="round" />
          <circle cx="8" cy="30" r="4" fill="#F1F5F9" />
          <circle cx="32" cy="30" r="4" fill="#F1F5F9" />
        </svg>
      );
    case 'turtle':
      return (
        <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
          <circle cx="32" cy="21" r="4.5" fill="#68BA87" />
          <circle cx="33.2" cy="19.8" r="1.1" fill="#0E2019" />
          <ellipse cx="12" cy="28" rx="3.8" ry="2.6" fill="#529C6E" />
          <ellipse cx="25" cy="28" rx="3.8" ry="2.6" fill="#529C6E" />
          <path
            d="M7 25 A12 11 0 0 1 30 25 Z"
            fill="#3B8C68"
            stroke="#9BE0B8"
            strokeWidth="2"
          />
          <path d="M18.5 14.5 L18.5 24 M12.5 19.5 L24.5 19.5" stroke="#9BE0B8" strokeWidth="1.6" />
        </svg>
      );
    case 'butterfly':
      return (
        <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
          <ellipse cx="13" cy="15" rx="7.5" ry="6.2" fill="#6ABCF2" stroke="#BCE4FF" strokeWidth="1.5" />
          <ellipse cx="27" cy="15" rx="7.5" ry="6.2" fill="#6ABCF2" stroke="#BCE4FF" strokeWidth="1.5" />
          <ellipse cx="14" cy="25.5" rx="5.5" ry="5" fill="#9D96F2" stroke="#D5D2FF" strokeWidth="1.5" />
          <ellipse cx="26" cy="25.5" rx="5.5" ry="5" fill="#9D96F2" stroke="#D5D2FF" strokeWidth="1.5" />
          <rect x="18.2" y="12" width="3.6" height="17" rx="1.8" fill="#1E293B" />
          <path d="M19 12 L15 7 M21 12 L25 7" stroke="#E2E8F0" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );
    case 'trophy':
      return (
        <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
          <path
            d="M11 9 H29 V18 C29 23.5 25 27 20 27 C15 27 11 23.5 11 18 Z"
            fill="#F6C851"
            stroke="#FFF0B8"
            strokeWidth="1.8"
          />
          <path d="M11 12 H7 C7 17 8.5 20 12 20 M29 12 H33 C33 17 31.5 20 28 20" fill="none" stroke="#F6C851" strokeWidth="2.4" strokeLinecap="round" />
          <rect x="17.5" y="27" width="5" height="4.5" fill="#E3AE34" />
          <rect x="13" y="31" width="14" height="3.5" rx="1.5" fill="#F6C851" />
        </svg>
      );
  }
};

function randInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function generateEquation(level: number, prevKey: string): Equation {
  for (let attempt = 0; attempt < 20; attempt++) {
    let a = 1;
    let b = 1;
    let op: Operator = '+';

    if (level <= 1) {
      // Addition within 5
      op = '+';
      a = randInt(1, 4);
      b = randInt(1, 5 - a);
    } else if (level === 2) {
      // Addition within 10
      op = '+';
      a = randInt(1, 8);
      b = randInt(1, Math.min(9, 10 - a));
    } else if (level === 3) {
      // Subtraction within 10
      op = '−';
      a = randInt(2, 10);
      b = randInt(1, a - 1);
    } else if (level === 4) {
      // Mixed +/- within 10
      if (Math.random() < 0.5) {
        op = '+';
        a = randInt(1, 8);
        b = randInt(1, 10 - a);
      } else {
        op = '−';
        a = randInt(2, 10);
        b = randInt(1, a - 1);
      }
    } else if (level === 5) {
      // Addition within 20
      op = '+';
      a = randInt(2, 14);
      b = randInt(2, Math.min(12, 20 - a));
    } else {
      // Level 6 (and endless): Mixed +/- within 20
      if (Math.random() < 0.5) {
        op = '+';
        a = randInt(3, 15);
        b = randInt(2, 20 - a);
      } else {
        op = '−';
        a = randInt(5, 20);
        b = randInt(1, Math.min(12, a - 1));
      }
    }

    const answer = op === '+' ? a + b : a - b;
    const key = `${a}${op}${b}`;
    if (key === prevKey && attempt < 15) continue;

    const maxPossible = level <= 1 ? 5 : level <= 4 ? 10 : 20;
    const pool = new Set<number>([answer]);
    const offsets = [-3, -2, -1, 1, 2, 3, -4, 4];
    for (let i = offsets.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = offsets[i];
      offsets[i] = offsets[j];
      offsets[j] = tmp;
    }
    for (const off of offsets) {
      if (pool.size >= 3) break;
      const cand = answer + off;
      if (cand >= 0 && cand <= maxPossible + 2) {
        pool.add(cand);
      }
    }
    while (pool.size < 3) {
      pool.add(randInt(0, maxPossible));
    }

    const arr = Array.from(pool);
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }

    return {
      a,
      b,
      op,
      answer,
      choices: [arr[0], arr[1], arr[2]],
      key,
    };
  }

  return { a: 1, b: 1, op: '+', answer: 2, choices: [1, 2, 3], key: '1+1' };
}

function mapKeyToDir(e: KeyboardEvent): NumberHopDirection | null {
  if (
    e.key === 'ArrowLeft' ||
    e.key === 'Left' ||
    e.key === 'DPadLeft' ||
    e.code === 'ArrowLeft' ||
    e.key === 'a' ||
    e.key === 'A' ||
    e.keyCode === 37 ||
    e.keyCode === 21
  ) {
    return 'left';
  }
  if (
    e.key === 'ArrowRight' ||
    e.key === 'Right' ||
    e.key === 'DPadRight' ||
    e.code === 'ArrowRight' ||
    e.key === 'd' ||
    e.key === 'D' ||
    e.keyCode === 39 ||
    e.keyCode === 22
  ) {
    return 'right';
  }
  if (
    e.key === 'ArrowUp' ||
    e.key === 'Up' ||
    e.key === 'DPadUp' ||
    e.code === 'ArrowUp' ||
    e.key === 'w' ||
    e.key === 'W' ||
    e.keyCode === 38 ||
    e.keyCode === 19
  ) {
    return 'up';
  }
  if (
    e.key === 'ArrowDown' ||
    e.key === 'Down' ||
    e.key === 'DPadDown' ||
    e.code === 'ArrowDown' ||
    e.key === 's' ||
    e.key === 'S' ||
    e.keyCode === 40 ||
    e.keyCode === 20
  ) {
    return 'down';
  }
  return null;
}

const SPARK_CLASSES = [
  'animate-maketen-spark-a',
  'animate-maketen-spark-b',
  'animate-maketen-spark-c',
  'animate-maketen-spark-d',
  'animate-maketen-spark-e',
  'animate-maketen-spark-f',
] as const;

export const NumberHopOverlay = forwardRef<
  NumberHopHandle,
  NumberHopOverlayProps
>(({ onBackToArcade }, ref) => {
  const initialState = getNumberHopState();
  const initialSavedNames = getAllArcadePlayerNames();
  const playerOptions = [
    NUMBER_HOP_DEFAULT_PLAYER,
    ...initialSavedNames.filter(
      (n) => n.toLowerCase() !== NUMBER_HOP_DEFAULT_PLAYER.toLowerCase()
    ),
  ];
  const initialActivePlayer =
    initialState.lastPlayer &&
    playerOptions.some(
      (n) => n.toLowerCase() === initialState.lastPlayer!.toLowerCase()
    )
      ? initialState.lastPlayer
      : NUMBER_HOP_DEFAULT_PLAYER;

  const [players] = useState<string[]>(playerOptions);
  const [activePlayer, setActivePlayer] = useState<string>(initialActivePlayer);
  const [profile, setProfile] = useState<NumberHopProfile>(() =>
    getNumberHopProfile(initialActivePlayer)
  );
  const [phase, setPhase] = useState<GamePhase>('READY');
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [pauseFocus, setPauseFocus] = useState<number>(0);

  // Ready screen focus: row 'players' (index 0..players.length-1) or row 'actions' (continue?, start, back)
  const [readyZone, setReadyZone] = useState<'players' | 'actions'>('actions');
  const [readyPlayerIdx, setReadyPlayerIdx] = useState<number>(() => {
    const idx = playerOptions.findIndex(
      (n) => n.toLowerCase() === initialActivePlayer.toLowerCase()
    );
    return idx >= 0 ? idx : 0;
  });
  const [readyActionIdx, setReadyActionIdx] = useState<number>(0);

  // Active gameplay HUD state (synced only when equation / answer / HUD changes)
  const [level, setLevel] = useState<number>(1);
  const [correctInLevel, setCorrectInLevel] = useState<number>(0);
  const [runStars, setRunStars] = useState<number>(0);
  const [streak, setStreak] = useState<number>(0);
  const [equation, setEquation] = useState<Equation>(() => generateEquation(1, ''));
  const [focusedPad, setFocusedPad] = useState<number>(1);
  const [wrongAttempts, setWrongAttempts] = useState<number>(0);
  const [wobblePad, setWobblePad] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<FeedbackKind>('idle');
  const [burstKey, setBurstKey] = useState<number>(0);
  const [levelUpSticker, setLevelUpSticker] = useState<StickerId | null>(null);

  // Mutable refs for zero-stale imperative handlers and lifecycle cleanup
  const onBackToArcadeRef = useRef(onBackToArcade);
  onBackToArcadeRef.current = onBackToArcade;
  const playersRef = useRef(players);
  playersRef.current = players;
  const activePlayerRef = useRef(activePlayer);
  activePlayerRef.current = activePlayer;
  const profileRef = useRef(profile);
  profileRef.current = profile;
  const phaseRef = useRef<GamePhase>('READY');
  phaseRef.current = phase;
  const isPausedRef = useRef(false);
  isPausedRef.current = isPaused;
  const pauseFocusRef = useRef(0);
  pauseFocusRef.current = pauseFocus;
  const readyZoneRef = useRef<'players' | 'actions'>(readyZone);
  readyZoneRef.current = readyZone;
  const readyPlayerIdxRef = useRef(readyPlayerIdx);
  readyPlayerIdxRef.current = readyPlayerIdx;
  const readyActionIdxRef = useRef(readyActionIdx);
  readyActionIdxRef.current = readyActionIdx;

  const levelRef = useRef(1);
  const correctInLevelRef = useRef(0);
  const runStarsRef = useRef(0);
  const streakRef = useRef(0);
  const equationRef = useRef(equation);
  equationRef.current = equation;
  const focusedPadRef = useRef(1);
  focusedPadRef.current = focusedPad;
  const wrongAttemptsRef = useRef(0);
  const isTransitioningRef = useRef(false);
  const pendingAdvanceRef = useRef(false);
  const timersRef = useRef<number[]>([]);

  const clearAllTimers = useCallback(() => {
    const list = timersRef.current;
    for (let i = 0; i < list.length; i++) {
      window.clearTimeout(list[i]);
    }
    timersRef.current = [];
  }, []);

  const scheduleTimeout = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      timersRef.current = timersRef.current.filter((t) => t !== id);
      fn();
    }, ms);
    timersRef.current.push(id);
  }, []);

  const getReadyActions = useCallback((): ('continue' | 'new' | 'back')[] => {
    return profileRef.current.savedRun
      ? ['continue', 'new', 'back']
      : ['new', 'back'];
  }, []);

  const selectPlayerByIndex = useCallback((idx: number) => {
    const list = playersRef.current;
    const clamped = Math.max(0, Math.min(list.length - 1, idx));
    const chosen = list[clamped] || NUMBER_HOP_DEFAULT_PLAYER;
    const nextProfile = getNumberHopProfile(chosen);
    readyPlayerIdxRef.current = clamped;
    setReadyPlayerIdx(clamped);
    activePlayerRef.current = chosen;
    setActivePlayer(chosen);
    profileRef.current = nextProfile;
    setProfile(nextProfile);
    readyActionIdxRef.current = 0;
    setReadyActionIdx(0);
  }, []);

  const advanceToNextEquation = useCallback((targetLevel: number) => {
    const nextEq = generateEquation(targetLevel, equationRef.current.key);
    equationRef.current = nextEq;
    setEquation(nextEq);
    wrongAttemptsRef.current = 0;
    setWrongAttempts(0);
    setWobblePad(null);
    setFeedback('idle');
    setLevelUpSticker(null);
    isTransitioningRef.current = false;
    pendingAdvanceRef.current = false;
    focusedPadRef.current = 1;
    setFocusedPad(1);
  }, []);

  const startSession = useCallback(
    (resumeSaved: boolean) => {
      clearAllTimers();
      const currentProfile = profileRef.current;
      const saved = resumeSaved ? currentProfile.savedRun : undefined;
      const startLv = saved ? saved.level : 1;
      const startInLv = saved ? saved.correctInLevel : 0;
      const startRunStars = saved ? saved.runStars : 0;
      const startStreak = saved ? saved.streak : 0;

      // Clear any previous savedRun when starting a fresh run
      if (!resumeSaved && currentProfile.savedRun) {
        const updatedProfile: NumberHopProfile = {
          bestLevel: currentProfile.bestLevel,
          totalStars: currentProfile.totalStars,
          unlockedStickers: currentProfile.unlockedStickers,
        };
        saveNumberHopProfile(activePlayerRef.current, updatedProfile, true);
        profileRef.current = updatedProfile;
        setProfile(updatedProfile);
      }

      levelRef.current = startLv;
      correctInLevelRef.current = startInLv;
      runStarsRef.current = startRunStars;
      streakRef.current = startStreak;
      setLevel(startLv);
      setCorrectInLevel(startInLv);
      setRunStars(startRunStars);
      setStreak(startStreak);

      const firstEq = generateEquation(startLv, '');
      equationRef.current = firstEq;
      setEquation(firstEq);
      wrongAttemptsRef.current = 0;
      setWrongAttempts(0);
      setWobblePad(null);
      setFeedback('idle');
      setLevelUpSticker(null);
      isTransitioningRef.current = false;
      pendingAdvanceRef.current = false;
      focusedPadRef.current = 1;
      setFocusedPad(1);
      isPausedRef.current = false;
      setIsPaused(false);
      phaseRef.current = 'PLAYING';
      setPhase('PLAYING');
    },
    [clearAllTimers]
  );

  const submitAnswer = useCallback(
    (padIndex: number) => {
      if (isPausedRef.current || phaseRef.current !== 'PLAYING' || isTransitioningRef.current) {
        return;
      }
      const eq = equationRef.current;
      const chosen = eq.choices[padIndex];

      if (chosen === eq.answer) {
        isTransitioningRef.current = true;
        const nextRunStars = runStarsRef.current + 1;
        const nextStreak = streakRef.current + 1;
        const rawInLevel = correctInLevelRef.current + 1;
        const didCompleteSet = rawInLevel >= CORRECT_PER_LEVEL;

        const currentLevel = levelRef.current;
        const nextLevel = didCompleteSet
          ? Math.min(MAX_LEVEL, currentLevel + 1)
          : currentLevel;
        const nextInLevel = didCompleteSet ? 0 : rawInLevel;

        runStarsRef.current = nextRunStars;
        streakRef.current = nextStreak;
        correctInLevelRef.current = nextInLevel;
        levelRef.current = nextLevel;

        setRunStars(nextRunStars);
        setStreak(nextStreak);
        setCorrectInLevel(nextInLevel);
        setBurstKey((k) => k + 1);

        const prevProf = profileRef.current;
        const nextStickers = [...prevProf.unlockedStickers];
        let unlockedNow: StickerId | null = null;
        if (didCompleteSet) {
          const def = STICKERS.find((s) => s.unlockLevel === currentLevel);
          if (def && !nextStickers.includes(def.id)) {
            nextStickers.push(def.id);
            unlockedNow = def.id;
          }
        }

        const nextProfile: NumberHopProfile = {
          bestLevel: Math.max(prevProf.bestLevel, nextLevel),
          totalStars: prevProf.totalStars + 1,
          unlockedStickers: nextStickers,
          ...(prevProf.savedRun ? { savedRun: undefined } : {}),
        };
        saveNumberHopProfile(activePlayerRef.current, nextProfile, true);
        profileRef.current = nextProfile;
        setProfile(nextProfile);

        if (didCompleteSet) {
          setLevel(nextLevel);
          setLevelUpSticker(unlockedNow);
          setFeedback('levelup');
          pendingAdvanceRef.current = true;
          scheduleTimeout(() => advanceToNextEquation(nextLevel), 1650);
        } else {
          setFeedback('correct');
          pendingAdvanceRef.current = true;
          scheduleTimeout(() => advanceToNextEquation(nextLevel), 820);
        }
      } else {
        const nextWrong = wrongAttemptsRef.current + 1;
        wrongAttemptsRef.current = nextWrong;
        setWrongAttempts(nextWrong);
        setWobblePad(padIndex);
        setFeedback('wrong');
        scheduleTimeout(() => {
          setWobblePad((prev) => (prev === padIndex ? null : prev));
        }, 460);
      }
    },
    [advanceToNextEquation, scheduleTimeout]
  );

  const openPause = useCallback(() => {
    if (phaseRef.current !== 'PLAYING' || isPausedRef.current) return;
    clearAllTimers();
    pauseFocusRef.current = 0;
    setPauseFocus(0);
    isPausedRef.current = true;
    setIsPaused(true);
  }, [clearAllTimers]);

  const resumeFromPause = useCallback(() => {
    if (!isPausedRef.current) return;
    isPausedRef.current = false;
    setIsPaused(false);
    if (pendingAdvanceRef.current) {
      advanceToNextEquation(levelRef.current);
    }
  }, [advanceToNextEquation]);

  const exitToArcade = useCallback(() => {
    clearAllTimers();
    isPausedRef.current = false;
    setIsPaused(false);
    onBackToArcadeRef.current();
  }, [clearAllTimers]);

  const saveAndExit = useCallback(() => {
    clearAllTimers();
    const prevProf = profileRef.current;
    const savedProfile: NumberHopProfile = {
      bestLevel: Math.max(prevProf.bestLevel, levelRef.current),
      totalStars: prevProf.totalStars,
      unlockedStickers: prevProf.unlockedStickers,
      savedRun: {
        level: levelRef.current,
        correctInLevel: correctInLevelRef.current,
        runStars: runStarsRef.current,
        streak: streakRef.current,
      },
    };
    saveNumberHopProfile(activePlayerRef.current, savedProfile, true);
    profileRef.current = savedProfile;
    setProfile(savedProfile);
    isPausedRef.current = false;
    setIsPaused(false);
    onBackToArcadeRef.current();
  }, [clearAllTimers]);

  const handlePauseSelect = useCallback(
    (id: PauseMenuOption['id']) => {
      if (id === 'continue') resumeFromPause();
      else if (id === 'save-exit') saveAndExit();
      else if (id === 'exit') exitToArcade();
    },
    [exitToArcade, resumeFromPause, saveAndExit]
  );

  const handleDirection = useCallback(
    (dir: NumberHopDirection) => {
      if (isPausedRef.current) {
        if (dir === 'up' || dir === 'left') {
          setPauseFocus((prev) => {
            const next = (prev - 1 + PAUSE_OPTIONS.length) % PAUSE_OPTIONS.length;
            pauseFocusRef.current = next;
            return next;
          });
        } else if (dir === 'down' || dir === 'right') {
          setPauseFocus((prev) => {
            const next = (prev + 1) % PAUSE_OPTIONS.length;
            pauseFocusRef.current = next;
            return next;
          });
        }
        return;
      }

      if (phaseRef.current === 'READY') {
        const hasMultiplePlayers = playersRef.current.length > 1;
        const actions = getReadyActions();
        if (readyZoneRef.current === 'players') {
          if (dir === 'left') {
            selectPlayerByIndex(
              (readyPlayerIdxRef.current - 1 + playersRef.current.length) %
                playersRef.current.length
            );
          } else if (dir === 'right') {
            selectPlayerByIndex(
              (readyPlayerIdxRef.current + 1) % playersRef.current.length
            );
          } else if (dir === 'down') {
            readyZoneRef.current = 'actions';
            setReadyZone('actions');
          }
          return;
        }

        // Actions row
        if (dir === 'left') {
          const next = (readyActionIdxRef.current - 1 + actions.length) % actions.length;
          readyActionIdxRef.current = next;
          setReadyActionIdx(next);
        } else if (dir === 'right') {
          const next = (readyActionIdxRef.current + 1) % actions.length;
          readyActionIdxRef.current = next;
          setReadyActionIdx(next);
        } else if (dir === 'up' && hasMultiplePlayers) {
          readyZoneRef.current = 'players';
          setReadyZone('players');
        }
        return;
      }

      // PLAYING: Left/Right (or Up/Down wrap) steps smoothly between the 3 lily pads
      if (isTransitioningRef.current) return;
      if (dir === 'left' || dir === 'up') {
        const next = (focusedPadRef.current + 2) % 3;
        focusedPadRef.current = next;
        setFocusedPad(next);
      } else if (dir === 'right' || dir === 'down') {
        const next = (focusedPadRef.current + 1) % 3;
        focusedPadRef.current = next;
        setFocusedPad(next);
      }
    },
    [getReadyActions, selectPlayerByIndex]
  );

  const handleConfirm = useCallback(() => {
    if (isPausedRef.current) {
      const opt = PAUSE_OPTIONS[pauseFocusRef.current];
      if (opt) handlePauseSelect(opt.id);
      return;
    }

    if (phaseRef.current === 'READY') {
      if (readyZoneRef.current === 'players') {
        readyZoneRef.current = 'actions';
        setReadyZone('actions');
        return;
      }
      const actions = getReadyActions();
      const chosen = actions[readyActionIdxRef.current] ?? 'new';
      if (chosen === 'continue') startSession(true);
      else if (chosen === 'new') startSession(false);
      else exitToArcade();
      return;
    }

    submitAnswer(focusedPadRef.current);
  }, [exitToArcade, getReadyActions, handlePauseSelect, startSession, submitAnswer]);

  const handleBack = useCallback(() => {
    if (isPausedRef.current) {
      resumeFromPause();
      return;
    }
    if (phaseRef.current === 'PLAYING') {
      openPause();
      return;
    }
    exitToArcade();
  }, [exitToArcade, openPause, resumeFromPause]);

  const handleHome = useCallback((): boolean => {
    if (phaseRef.current === 'PLAYING' && !isPausedRef.current) {
      openPause();
      return true;
    }
    return false;
  }, [openPause]);

  useImperativeHandle(
    ref,
    () => ({ handleDirection, handleConfirm, handleBack, handleHome }),
    [handleDirection, handleConfirm, handleBack, handleHome]
  );

  // Stop background Arcade navigation and allow crisp Space/WASD support while open
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isPausedRef.current) {
        if (e.key === 'Escape' || e.key === 'Backspace') {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      if (phaseRef.current !== 'PLAYING') return;
      const dir = mapKeyToDir(e);
      if (dir && (e.key === 'a' || e.key === 'A' || e.key === 'd' || e.key === 'D' || e.key === 'w' || e.key === 'W' || e.key === 's' || e.key === 'S')) {
        e.preventDefault();
        e.stopPropagation();
        handleDirection(dir);
      } else if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        e.stopPropagation();
        submitAnswer(focusedPadRef.current);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [handleDirection, submitAnswer]);

  // Background suspension & full timer cleanup (prevents dangling timers / watchdog false triggers)
  useEffect(() => {
    const suspendForBackground = () => {
      clearAllTimers();
      if (phaseRef.current === 'PLAYING' && !isPausedRef.current) {
        openPause();
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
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
      clearAllTimers();
    };
  }, [clearAllTimers, openPause]);

  const theme = LEVEL_THEMES[Math.min(LEVEL_THEMES.length - 1, Math.max(0, level - 1))];
  const showCountingHints = level <= 3;
  const readyActions = profile.savedRun
    ? (['continue', 'new', 'back'] as const)
    : (['new', 'back'] as const);
  const hintPadIdx =
    wrongAttempts >= 2 && feedback !== 'correct' && feedback !== 'levelup'
      ? equation.choices.findIndex((c) => c === equation.answer)
      : -1;

  const trophyStrip = (
    <div className="flex flex-col items-center gap-1.5">
      <span className="text-[11px] font-medium tracking-wide text-white/55">
        Trophy Shelf · {profile.unlockedStickers.length}/{STICKERS.length}
      </span>
      <div className="flex items-center justify-center gap-2.5">
        {STICKERS.map((sticker) => {
          const unlocked = profile.unlockedStickers.includes(sticker.id);
          return (
            <div
              key={sticker.id}
              title={unlocked ? sticker.label : `Level ${sticker.unlockLevel}`}
              className="flex flex-col items-center gap-0.5"
            >
              <NumberHopStickerSvg
                id={sticker.id}
                unlocked={unlocked}
                className="h-8 w-8 sm:h-9 sm:w-9"
              />
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <div
      className={`tv-surface relative flex w-full max-w-[740px] flex-col gap-3 rounded-3xl border ${theme.border} ${theme.pondBg} p-5 text-white shadow-2xl transition-colors duration-300 sm:gap-4 sm:p-6`}
    >
      {/* Header HUD (clean unboxed metadata, zero pills) */}
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div className="flex items-baseline gap-2.5">
          <h2 className="font-display text-lg font-semibold tracking-tight text-white sm:text-xl">
            Number Hop
          </h2>
          {phase === 'PLAYING' && (
            <span className={`text-xs font-medium tabular-nums sm:text-sm ${theme.accentText}`}>
              Level {level} · {theme.name}
            </span>
          )}
        </div>

        <div className="flex items-center gap-3 text-xs tabular-nums text-white/75 sm:text-sm">
          <span className="inline-flex items-center gap-1">
            <StarSvg filled className="h-4 w-4" />
            <strong className="font-semibold text-[#F6C851]">
              {phase === 'PLAYING' ? runStars : profile.totalStars}
            </strong>
            {phase === 'PLAYING' && (
              <span className="text-white/45">/ {profile.totalStars}</span>
            )}
          </span>
          <span aria-hidden="true" className="text-white/25">
            ·
          </span>
          <span>
            Best <strong className="font-semibold text-white">Lv {profile.bestLevel}</strong>
          </span>
          {phase === 'PLAYING' && streak >= 2 && (
            <>
              <span aria-hidden="true" className="text-white/25">
                ·
              </span>
              <span className={theme.accentText}>Streak {streak}</span>
            </>
          )}
        </div>
      </div>

      {/* Start Screen */}
      {phase === 'READY' && (
        <div className="flex flex-col items-center gap-5 py-3 text-center sm:py-5">
          <div className="flex flex-col items-center gap-2">
            <FrogMascotSvg mood="happy" className="h-20 w-20 sm:h-24 sm:w-24" />
            <h3 className="font-display text-3xl font-semibold tracking-tight text-white sm:text-4xl">
              Number Hop
            </h3>
            <p className="text-xs text-white/70 sm:text-sm">
              D-pad to pick the answer · OK to hop
            </p>
            <p className="text-xs tabular-nums text-[#A6EC9E]">
              Best Level {profile.bestLevel} · {profile.totalStars} Stars
              {profile.savedRun
                ? ` · Saved Lv ${profile.savedRun.level}`
                : ''}
            </p>
          </div>

          {/* Optional Saved-Name Player Picker */}
          {players.length > 1 && (
            <div className="flex max-w-full flex-col items-center gap-1.5">
              <span className="text-[11px] font-medium text-white/50">
                Player
              </span>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {players.map((pName, idx) => {
                  const isActive =
                    pName.toLowerCase() === activePlayer.toLowerCase();
                  const isFocused =
                    readyZone === 'players' && readyPlayerIdx === idx;
                  return (
                    <button
                      key={pName}
                      type="button"
                      tabIndex={-1}
                      onFocus={() => {
                        readyZoneRef.current = 'players';
                        setReadyZone('players');
                        selectPlayerByIndex(idx);
                      }}
                      onClick={() => selectPlayerByIndex(idx)}
                      className={`min-h-[40px] rounded-xl border px-3.5 text-xs font-medium transition-colors sm:text-sm ${
                        isFocused
                          ? 'border-white bg-white/22 text-white ring-2 ring-[#F6C851]/80'
                          : isActive
                          ? 'border-[#8CE6CE]/70 bg-[#266949]/60 text-white'
                          : 'border-white/15 bg-white/8 text-white/75 hover:bg-white/15'
                      }`}
                    >
                      {pName}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 6-Slot Custom SVG Trophy Shelf */}
          <div className="w-full max-w-[460px] rounded-2xl border border-white/10 bg-[#07161B]/65 px-4 py-3">
            <div className="mb-2 flex items-baseline justify-between">
              <span className="text-xs font-medium text-white/75">
                Trophy Shelf
              </span>
              <span className="text-xs tabular-nums text-white/45">
                {profile.unlockedStickers.length}/{STICKERS.length} stickers
              </span>
            </div>
            <div className="grid grid-cols-6 gap-2">
              {STICKERS.map((sticker) => {
                const unlocked = profile.unlockedStickers.includes(sticker.id);
                return (
                  <div
                    key={sticker.id}
                    className="flex flex-col items-center gap-1"
                  >
                    <NumberHopStickerSvg
                      id={sticker.id}
                      unlocked={unlocked}
                      className="h-9 w-9 sm:h-10 sm:w-10"
                    />
                    <span className="text-[10px] text-white/55">
                      {unlocked ? sticker.label : `Lv ${sticker.unlockLevel}`}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Primary Start / Continue / Back Actions */}
          <div className="flex flex-wrap items-center justify-center gap-3">
            {readyActions.map((act, idx) => {
              const isFocused =
                readyZone === 'actions' && readyActionIdx === idx;
              const label =
                act === 'continue'
                  ? `Continue (Lv ${profile.savedRun?.level ?? 1})`
                  : act === 'new'
                  ? profile.savedRun
                    ? 'New Game'
                    : 'Start'
                  : 'Back';
              return (
                <button
                  key={act}
                  type="button"
                  tabIndex={-1}
                  onFocus={() => {
                    readyZoneRef.current = 'actions';
                    setReadyZone('actions');
                    readyActionIdxRef.current = idx;
                    setReadyActionIdx(idx);
                  }}
                  onClick={() => {
                    if (act === 'continue') startSession(true);
                    else if (act === 'new') startSession(false);
                    else exitToArcade();
                  }}
                  className={`min-h-[46px] rounded-xl border px-6 text-sm font-semibold transition-transform focus:outline-none sm:text-base ${
                    isFocused
                      ? act === 'back'
                        ? 'scale-[1.03] border-white bg-white/20 text-white ring-2 ring-white/75'
                        : 'scale-[1.03] border-[#FFE18C] bg-[#2E7D55] text-white ring-2 ring-[#F6C851]/85'
                      : act === 'back'
                      ? 'border-white/18 bg-white/8 text-white/80 hover:bg-white/15'
                      : 'border-[#5FC28F]/45 bg-[#1F5A3E] text-white/95 hover:bg-[#2A724F]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Active Gameplay Pond */}
      {phase === 'PLAYING' && (
        <div className="flex flex-col items-center gap-4">
          {/* 5-star progress meter toward next Level Up */}
          <div className="flex items-center gap-2">
            {Array.from({ length: CORRECT_PER_LEVEL }).map((_, i) => (
              <StarSvg
                key={i}
                filled={i < correctInLevel || feedback === 'levelup'}
                className="h-5 w-5 sm:h-6 sm:w-6"
              />
            ))}
          </div>

          {/* Big Equation Card + Optional Counting Dots */}
          <div
            className={`relative flex w-full max-w-[540px] flex-col items-center justify-center gap-3 rounded-2xl border ${theme.border} ${theme.cardBg} px-6 py-5 text-center sm:py-6`}
          >
            {/* Short-lived CSS Star Burst on correct answer / Level Up */}
            {(feedback === 'correct' || feedback === 'levelup') && (
              <div
                key={burstKey}
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden"
              >
                {SPARK_CLASSES.map((cls) => (
                  <div key={cls} className={`absolute ${cls}`}>
                    <StarSvg filled className="h-6 w-6" />
                  </div>
                ))}
              </div>
            )}

            <p className="font-display text-5xl font-bold tracking-tight tabular-nums text-white sm:text-6xl">
              {equation.a} {equation.op} {equation.b} = ?
            </p>

            {/* Visual Counting Dots (Levels 1–2 addition, Level 3 early subtraction with cross-outs) */}
            {showCountingHints && (
              <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                {equation.op === '+' ? (
                  <>
                    <div className="flex max-w-[200px] flex-wrap items-center justify-center gap-1">
                      {Array.from({ length: equation.a }).map((_, idx) => (
                        <CountingDotSvg key={`a-${idx}`} tone="first" />
                      ))}
                    </div>
                    <span className="text-2xl font-bold text-white/60">+</span>
                    <div className="flex max-w-[200px] flex-wrap items-center justify-center gap-1">
                      {Array.from({ length: equation.b }).map((_, idx) => (
                        <CountingDotSvg key={`b-${idx}`} tone="second" />
                      ))}
                    </div>
                  </>
                ) : (
                  <div className="flex max-w-[360px] flex-wrap items-center justify-center gap-1.5">
                    {Array.from({ length: equation.a }).map((_, idx) => (
                      <CountingDotSvg
                        key={`s-${idx}`}
                        tone={idx >= equation.a - equation.b ? 'removed' : 'first'}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Concise gentle feedback */}
            <p className="min-h-[24px] text-sm font-semibold sm:text-base">
              {feedback === 'levelup' ? (
                <span className="inline-flex items-center gap-2 text-[#F6C851]">
                  {levelUpSticker ? (
                    <>
                      <span>Level Up! Unlocked</span>
                      <NumberHopStickerSvg
                        id={levelUpSticker}
                        unlocked
                        className="h-6 w-6"
                      />
                    </>
                  ) : (
                    <span>Awesome! +5 Stars!</span>
                  )}
                </span>
              ) : feedback === 'correct' ? (
                <span className="text-[#8CE6CE]">Great hop!</span>
              ) : feedback === 'wrong' ? (
                <span className="text-[#F6B4B4]">Try again!</span>
              ) : (
                <span className="text-white/40">
                  {wrongAttempts >= 2 ? 'Hint: watch the glowing pad' : 'Pick a lily pad'}
                </span>
              )}
            </p>
          </div>

          {/* 3 Large Numbered Lily Pads with Frog Selection Marker */}
          <div className="grid w-full max-w-[600px] grid-cols-3 gap-3 pt-10 sm:gap-5 sm:pt-12">
            {equation.choices.map((value, idx) => {
              const isFocused = focusedPad === idx;
              const isCorrectPad =
                (feedback === 'correct' || feedback === 'levelup') &&
                value === equation.answer;
              const isWobbling = wobblePad === idx;
              const isHint = hintPadIdx === idx;
              const padState = isCorrectPad
                ? 'correct'
                : isWobbling
                ? 'wrong'
                : isHint
                ? 'hint'
                : isFocused
                ? 'focused'
                : 'default';

              return (
                <div key={`${equation.key}-${idx}`} className="relative flex flex-col items-center">
                  {/* Frog mascot perched above the currently selected lily pad */}
                  <div
                    className={`pointer-events-none absolute -top-11 z-10 sm:-top-13 ${
                      isFocused
                        ? isCorrectPad
                          ? 'opacity-100 animate-numberhop-jump'
                          : 'opacity-100'
                        : 'opacity-0'
                    }`}
                  >
                    <FrogMascotSvg
                      mood={
                        isCorrectPad
                          ? 'happy'
                          : isWobbling
                          ? 'blink'
                          : 'idle'
                      }
                      className="h-12 w-12 sm:h-14 sm:w-14"
                    />
                  </div>

                  <button
                    type="button"
                    tabIndex={-1}
                    onFocus={() => {
                      focusedPadRef.current = idx;
                      setFocusedPad(idx);
                    }}
                    onClick={() => {
                      focusedPadRef.current = idx;
                      setFocusedPad(idx);
                      submitAnswer(idx);
                    }}
                    className={`relative aspect-[7/5] w-full rounded-2xl transition-transform duration-150 focus:outline-none ${
                      isWobbling
                        ? 'animate-numberhop-wobble'
                        : isHint
                        ? 'animate-numberhop-hint'
                        : isFocused
                        ? 'scale-[1.05]'
                        : 'scale-100 opacity-90 hover:opacity-100'
                    }`}
                    aria-label={`Answer ${value}`}
                  >
                    <LilyPadSvg state={padState} />
                    <span className="pointer-events-none absolute inset-0 flex items-center justify-center pt-1 font-display text-4xl font-bold tabular-nums text-white sm:text-5xl">
                      {value}
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Footer Hints */}
      <div className="flex items-center justify-between gap-4 border-t border-white/10 pt-3 text-xs text-white/55 sm:text-sm">
        <span>
          {phase === 'PLAYING'
            ? 'D-pad move · OK to hop · Back to Pause'
            : 'D-pad choose · OK select · Back to Arcade'}
        </span>
        <button
          type="button"
          tabIndex={-1}
          onClick={handleBack}
          className="inline-flex min-h-[40px] items-center rounded-xl border border-transparent px-4 text-xs font-medium text-white/75 transition-colors hover:bg-white/10 hover:text-white sm:text-sm"
        >
          {phase === 'PLAYING' ? 'Pause' : 'Back'}
        </button>
      </div>

      {isPaused && (
        <ArcadePauseOverlay
          title="Number Hop"
          options={PAUSE_OPTIONS}
          focusedIndex={pauseFocus}
          onFocusIndex={(idx) => {
            pauseFocusRef.current = idx;
            setPauseFocus(idx);
          }}
          onSelect={handlePauseSelect}
          headerExtra={trophyStrip}
        />
      )}
    </div>
  );
});

NumberHopOverlay.displayName = 'NumberHopOverlay';

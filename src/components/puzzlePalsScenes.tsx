import React, { useEffect, useRef } from 'react';
import { clearSvgSubtree } from '../utils/arcadeCleanup';

export const PUZZLE_SCENE_W = 120;
export const PUZZLE_SCENE_H = 90;
export const PUZZLE_TEMPLATE_COUNT = 10;

export type PuzzlePaletteMood = 'day' | 'night' | 'pastel' | 'bright';

export type PuzzleStickerId =
  | 'star'
  | 'castle'
  | 'dragon'
  | 'unicorn'
  | 'rocket'
  | 'crown'
  | 'mermaid'
  | 'rainbow';

export interface PuzzleStickerDef {
  id: PuzzleStickerId;
  label: string;
  unlockAt: number;
}

export const PUZZLE_STICKERS: readonly PuzzleStickerDef[] = [
  { id: 'star', label: 'Star', unlockAt: 1 },
  { id: 'castle', label: 'Castle', unlockAt: 2 },
  { id: 'dragon', label: 'Dragon', unlockAt: 3 },
  { id: 'unicorn', label: 'Unicorn', unlockAt: 4 },
  { id: 'rocket', label: 'Rocket', unlockAt: 5 },
  { id: 'rainbow', label: 'Rainbow', unlockAt: 6 },
  { id: 'mermaid', label: 'Mermaid', unlockAt: 7 },
  { id: 'crown', label: 'Crown', unlockAt: 8 },
];

export const PUZZLE_TEMPLATE_NAMES: readonly string[] = [
  'Castle on a Hill',
  'Friendly Dragon',
  'Unicorn Meadow',
  'Space Rocket',
  'Mermaid Lagoon',
  'Treehouse',
  'Wizard Tower',
  'Dinosaur Valley',
  'Pirate Island',
  'Robot Garden',
];

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffleWithSeed<T>(items: readonly T[], seed: number): T[] {
  const rng = mulberry32(seed ^ 0x9e3779b9);
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

interface MoodPalette {
  mood: PuzzlePaletteMood;
  skyTop: string;
  skyBand: string;
  celestial: string;
  celestialAlt: string;
  cloud: string;
  hillBack: string;
  hillMid: string;
  hillFront: string;
  water: string;
  waterWave: string;
  accentA: string;
  accentB: string;
  accentC: string;
  accentD: string;
  ink: string;
  light: string;
  stone: string;
  stoneDark: string;
  wood: string;
  woodDark: string;
}

const MOOD_PALETTES: Record<PuzzlePaletteMood, MoodPalette> = {
  day: {
    mood: 'day',
    skyTop: '#56B4E9',
    skyBand: '#8CD1F7',
    celestial: '#FFD93D',
    celestialAlt: '#FFF3A1',
    cloud: '#F8FAFC',
    hillBack: '#4F9E6E',
    hillMid: '#68BC5E',
    hillFront: '#88D459',
    water: '#1F87C9',
    waterWave: '#63C2F2',
    accentA: '#E85D75',
    accentB: '#FF9F1C',
    accentC: '#8E6CEF',
    accentD: '#2EC4B6',
    ink: '#1E293B',
    light: '#FFFDF7',
    stone: '#D6D9E0',
    stoneDark: '#A6AEBC',
    wood: '#9A633A',
    woodDark: '#6B4226',
  },
  night: {
    mood: 'night',
    skyTop: '#1A2456',
    skyBand: '#2D3A7A',
    celestial: '#FFF3B0',
    celestialAlt: '#F4D35E',
    cloud: '#6F7EAD',
    hillBack: '#2C4A68',
    hillMid: '#2E626B',
    hillFront: '#387D6B',
    water: '#144D7D',
    waterWave: '#3DA5D9',
    accentA: '#FF7B89',
    accentB: '#FFB703',
    accentC: '#B388FF',
    accentD: '#48CAE4',
    ink: '#0F172A',
    light: '#F8FAFC',
    stone: '#B7C0D6',
    stoneDark: '#7C88A8',
    wood: '#7D4E32',
    woodDark: '#52321E',
  },
  pastel: {
    mood: 'pastel',
    skyTop: '#F9C6D4',
    skyBand: '#BDE8F5',
    celestial: '#FFE680',
    celestialAlt: '#FFF5C2',
    cloud: '#FFFFFF',
    hillBack: '#8ED1B5',
    hillMid: '#A6DF9E',
    hillFront: '#C3EA95',
    water: '#6BBDE8',
    waterWave: '#A8E0F9',
    accentA: '#F2849E',
    accentB: '#FFB36B',
    accentC: '#A78BFA',
    accentD: '#56CFE1',
    ink: '#2E344D',
    light: '#FFFDFB',
    stone: '#E5DFE8',
    stoneDark: '#BEB5C4',
    wood: '#B07C56',
    woodDark: '#82573A',
  },
  bright: {
    mood: 'bright',
    skyTop: '#2EC4B6',
    skyBand: '#72EFDD',
    celestial: '#FFBE0B',
    celestialAlt: '#FFE066',
    cloud: '#FFFFFF',
    hillBack: '#3A9D5D',
    hillMid: '#56C554',
    hillFront: '#9BE146',
    water: '#0096C7',
    waterWave: '#90E0EF',
    accentA: '#FF006E',
    accentB: '#FB5607',
    accentC: '#8338EC',
    accentD: '#3A86FF',
    ink: '#171C2B',
    light: '#FFFFFF',
    stone: '#DCE1EA',
    stoneDark: '#9BA4B8',
    wood: '#A86534',
    woodDark: '#73421E',
  },
};

const MOOD_LIST: readonly PuzzlePaletteMood[] = ['day', 'night', 'pastel', 'bright'];

function range(rng: () => number, min: number, max: number): number {
  return min + rng() * (max - min);
}

function intRange(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

function r1(n: number): number {
  return Math.round(n * 10) / 10;
}

function starPath(cx: number, cy: number, outer: number, inner: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const a = (Math.PI / 5) * i - Math.PI / 2;
    const rad = i % 2 === 0 ? outer : inner;
    pts.push(`${r1(cx + Math.cos(a) * rad)},${r1(cy + Math.sin(a) * rad)}`);
  }
  return `M${pts.join('L')}Z`;
}

function CloudShape({ x, y, s, fill }: { x: number; y: number; s: number; fill: string }) {
  return (
    <g transform={`translate(${r1(x)},${r1(y)}) scale(${r1(s)})`}>
      <circle cx="-7" cy="2" r="4.5" fill={fill} />
      <circle cx="0" cy="-1.5" r="6" fill={fill} />
      <circle cx="7.5" cy="1.8" r="4.6" fill={fill} />
      <rect x="-8" y="1" width="16" height="5.5" rx="2.5" fill={fill} />
    </g>
  );
}

function BirdV({ x, y, s, color }: { x: number; y: number; s: number; color: string }) {
  return (
    <path
      d={`M${r1(x - 3.5 * s)},${r1(y)} Q${r1(x - 1.5 * s)},${r1(y - 2.6 * s)} ${r1(x)},${r1(y)} Q${r1(x + 1.5 * s)},${r1(y - 2.6 * s)} ${r1(x + 3.5 * s)},${r1(y)}`}
      fill="none"
      stroke={color}
      strokeWidth="1.2"
      strokeLinecap="round"
    />
  );
}

function SkyBandAndCelestial({
  p,
  rng,
  forceNight,
  sunX,
  sunY,
}: {
  p: MoodPalette;
  rng: () => number;
  forceNight?: boolean;
  sunX: number;
  sunY: number;
}) {
  const isNight = forceNight || p.mood === 'night';
  const cloudCount = isNight ? intRange(rng, 1, 2) : intRange(rng, 2, 4);
  const clouds = Array.from({ length: cloudCount }, (_, idx) => {
    const base = idx === 0 ? (sunX > 60 ? 22 : 96) : range(rng, 14, 106);
    const cy = range(rng, 11, 28);
    const sc = range(rng, 0.72, 1.15);
    return { x: base, y: cy, s: sc };
  });
  const stars = isNight
    ? Array.from({ length: intRange(rng, 8, 12) }, () => ({
        x: range(rng, 6, 114),
        y: range(rng, 5, 42),
        r: range(rng, 1.1, 2.3),
      }))
    : [];

  return (
    <g>
      <rect x="0" y="0" width="120" height="90" fill={p.skyTop} />
      <rect x="0" y="28" width="120" height="40" fill={p.skyBand} />
      {stars.map((st, idx) => (
        <circle key={idx} cx={r1(st.x)} cy={r1(st.y)} r={r1(st.r)} fill={p.celestial} />
      ))}
      {isNight ? (
        <g transform={`translate(${r1(sunX)},${r1(sunY)})`}>
          <circle cx="0" cy="0" r="8.5" fill={p.celestial} />
          <circle cx="3.2" cy="-2.2" r="7" fill={p.skyTop} />
        </g>
      ) : (
        <g transform={`translate(${r1(sunX)},${r1(sunY)})`}>
          {Array.from({ length: 8 }, (_, i) => {
            const ang = (Math.PI / 4) * i;
            return (
              <line
                key={i}
                x1={r1(Math.cos(ang) * 9.8)}
                y1={r1(Math.sin(ang) * 9.8)}
                x2={r1(Math.cos(ang) * 13.5)}
                y2={r1(Math.sin(ang) * 13.5)}
                stroke={p.celestialAlt}
                strokeWidth="2.1"
                strokeLinecap="round"
              />
            );
          })}
          <circle cx="0" cy="0" r="8.2" fill={p.celestial} />
          <circle cx="0" cy="0" r="5.6" fill={p.celestialAlt} />
        </g>
      )}
      {clouds.map((c, idx) => (
        <CloudShape key={idx} x={c.x} y={c.y} s={c.s} fill={p.cloud} />
      ))}
    </g>
  );
}

// 0: Castle on a Hill
function CastleScene({ p, rng }: { p: MoodPalette; rng: () => number }) {
  const sunX = rng() > 0.5 ? range(rng, 18, 30) : range(rng, 92, 104);
  const sunY = range(rng, 14, 22);
  const hillAmp = range(rng, 4, 10);
  const treeCount = intRange(rng, 3, 5);
  const trees = Array.from({ length: treeCount }, (_, i) => ({
    x: i < 2 ? range(rng, 8, 28) : range(rng, 92, 113),
    y: range(rng, 64, 76),
    s: range(rng, 0.82, 1.16),
  }));

  return (
    <g>
      <SkyBandAndCelestial p={p} rng={rng} sunX={sunX} sunY={sunY} />
      <path
        d={`M0,62 Q30,${r1(52 - hillAmp)} 60,60 Q95,${r1(50 - hillAmp)} 120,62 L120,90 L0,90 Z`}
        fill={p.hillBack}
      />
      <path
        d={`M0,74 Q60,${r1(56 - hillAmp * 0.6)} 120,74 L120,90 L0,90 Z`}
        fill={p.hillMid}
      />
      {/* Main Castle */}
      <g>
        {/* Left & right tall towers */}
        <rect x="33" y="34" width="12" height="34" fill={p.stoneDark} />
        <rect x="75" y="34" width="12" height="34" fill={p.stoneDark} />
        <polygon points="31,35 39,20 47,35" fill={p.accentA} />
        <polygon points="73,35 81,20 89,35" fill={p.accentA} />
        {/* Flags */}
        <line x1="39" y1="20" x2="39" y2="11" stroke={p.ink} strokeWidth="1.2" />
        <polygon points="39,11 49,14 39,17" fill={p.accentB} />
        <line x1="81" y1="20" x2="81" y2="11" stroke={p.ink} strokeWidth="1.2" />
        <polygon points="81,11 91,14 81,17" fill={p.accentC} />
        {/* Center keep */}
        <rect x="44" y="40" width="32" height="29" fill={p.stone} />
        <polygon points="51,40 60,23 69,40" fill={p.accentC} />
        <line x1="60" y1="23" x2="60" y2="13" stroke={p.ink} strokeWidth="1.2" />
        <polygon points="60,13 71,16.5 60,20" fill={p.accentA} />
        {/* Battlements */}
        {[44, 50, 56, 62, 68, 72].map((bx) => (
          <rect key={bx} x={bx} y="37" width="4" height="4" fill={p.stone} />
        ))}
        {/* Gate & Windows */}
        <path d="M53,69 L53,58 Q60,51 67,58 L67,69 Z" fill={p.woodDark} />
        <rect x="59.3" y="54" width="1.4" height="15" fill={p.wood} />
        <rect x="37" y="42" width="4" height="6" rx="2" fill={p.celestial} />
        <rect x="79" y="42" width="4" height="6" rx="2" fill={p.celestial} />
        <rect x="58" y="43" width="4" height="6" rx="2" fill={p.accentD} />
        <rect x="48" y="47" width="4" height="6" rx="2" fill={p.accentB} />
        <rect x="68" y="47" width="4" height="6" rx="2" fill={p.accentB} />
      </g>
      {/* Winding Path & Foreground Hill */}
      <path d="M0,78 Q28,70 60,78 Q92,84 120,74 L120,90 L0,90 Z" fill={p.hillFront} />
      <path d="M54,69 Q50,79 44,90 L69,90 Q64,79 66,69 Z" fill="#E8C98F" />
      {/* Trees */}
      {trees.map((t, idx) => (
        <g key={idx} transform={`translate(${r1(t.x)},${r1(t.y)}) scale(${r1(t.s)})`}>
          <rect x="-1.8" y="0" width="3.6" height="9" fill={p.wood} />
          <circle cx="0" cy="-2" r="6" fill={idx % 2 === 0 ? p.accentD : '#2E8B57'} />
          <circle cx="-3.5" cy="1" r="4" fill={p.hillBack} />
          <circle cx="3.5" cy="1" r="4" fill={p.hillMid} />
        </g>
      ))}
    </g>
  );
}

// 1: Friendly Dragon over Mountains
function DragonScene({ p, rng }: { p: MoodPalette; rng: () => number }) {
  const sunX = range(rng, 16, 28);
  const sunY = range(rng, 14, 24);
  const peakAmp = range(rng, 3, 9);
  const birdCount = intRange(rng, 2, 4);

  return (
    <g>
      <SkyBandAndCelestial p={p} rng={rng} sunX={sunX} sunY={sunY} />
      {/* Mountains */}
      <polygon points={`-4,82 26,${r1(36 - peakAmp)} 58,82`} fill="#596E96" />
      <polygon points={`18,${r1(48 - peakAmp * 0.7)} 26,${r1(36 - peakAmp)} 35,${r1(49 - peakAmp * 0.7)}`} fill={p.light} />
      <polygon points={`46,84 82,${r1(32 - peakAmp)} 124,84`} fill="#485B80" />
      <polygon points={`71,${r1(48 - peakAmp * 0.6)} 82,${r1(32 - peakAmp)} 94,${r1(48 - peakAmp * 0.6)}`} fill={p.light} />
      <path d="M0,74 Q36,62 66,74 Q94,62 120,76 L120,90 L0,90 Z" fill={p.hillMid} />
      <path d="M0,81 Q58,72 120,82 L120,90 L0,90 Z" fill={p.hillFront} />
      {/* Friendly Dragon */}
      <g transform={`translate(${r1(range(rng, 52, 62))},${r1(range(rng, 34, 42))}) rotate(${r1(range(rng, -5, 5))})`}>
        {/* Wings */}
        <polygon points="-6,-2 -24,-22 -2, -16" fill={p.accentB} />
        <polygon points="4,-3 18,-23 16,-2" fill={p.accentA} />
        {/* Tail */}
        <path d="M10,8 Q26,14 34,2" fill="none" stroke={p.accentD} strokeWidth="6" strokeLinecap="round" />
        <polygon points="33,2 40,-3 37,6" fill={p.accentB} />
        {/* Body */}
        <ellipse cx="0" cy="6" rx="14" ry="10" fill={p.accentD} />
        <ellipse cx="-2" cy="8.5" rx="9" ry="5.5" fill={p.celestialAlt} />
        {/* Neck & Head */}
        <path d="M-9,0 Q-16,-6 -20,-4" fill="none" stroke={p.accentD} strokeWidth="8.5" strokeLinecap="round" />
        <ellipse cx="-24" cy="-5" rx="9" ry="6.5" fill={p.accentD} />
        {/* Snout puff */}
        <circle cx="-35" cy="-4" r="3" fill={p.celestial} />
        <circle cx="-39" cy="-6" r="2" fill={p.accentB} />
        {/* Horns & Spine */}
        <polygon points="-21,-10 -18,-17 -15,-10" fill={p.accentB} />
        <polygon points="-26,-10 -24,-16 -21,-10" fill={p.accentB} />
        {/* Friendly eye & smile */}
        <circle cx="-25" cy="-6.5" r="2.2" fill={p.light} />
        <circle cx="-25.6" cy="-6.5" r="1.2" fill={p.ink} />
        <path d="M-31,-2 Q-27,0.5 -23,-1.5" fill="none" stroke={p.ink} strokeWidth="1.2" strokeLinecap="round" />
        {/* Feet */}
        <ellipse cx="-7" cy="16" rx="4" ry="2.6" fill="#1F8A7F" />
        <ellipse cx="6" cy="16" rx="4" ry="2.6" fill="#1F8A7F" />
      </g>
      {Array.from({ length: birdCount }, (_, i) => (
        <BirdV key={i} x={range(rng, 10, 108)} y={range(rng, 14, 34)} s={range(rng, 0.9, 1.3)} color={p.ink} />
      ))}
    </g>
  );
}

// 2: Unicorn in a Meadow
function UnicornScene({ p, rng }: { p: MoodPalette; rng: () => number }) {
  const sunX = rng() > 0.5 ? 20 : 100;
  const sunY = range(rng, 14, 21);
  const flowerCount = intRange(rng, 8, 12);
  const rainbowColors = ['#E85D75', '#FF9F1C', '#FFD93D', '#56C554', '#3A86FF', '#8E6CEF'];

  return (
    <g>
      <SkyBandAndCelestial p={p} rng={rng} sunX={sunX} sunY={sunY} />
      {/* Bold Rainbow Arch */}
      <g>
        {rainbowColors.map((col, idx) => (
          <path
            key={col}
            d={`M${12 + idx * 3.4},68 A${48 - idx * 3.4},${42 - idx * 3} 0 0 1 ${108 - idx * 3.4},68`}
            fill="none"
            stroke={col}
            strokeWidth="3.6"
          />
        ))}
      </g>
      {/* Rolling Meadow Hills */}
      <path d="M0,62 Q32,54 62,62 Q92,52 120,62 L120,90 L0,90 Z" fill={p.hillBack} />
      <path d="M0,71 Q50,60 120,72 L120,90 L0,90 Z" fill={p.hillFront} />
      {/* Unicorn */}
      <g transform={`translate(${r1(range(rng, 56, 65))},57)`}>
        {/* Tail */}
        <path d="M12,4 Q25,2 26,15 Q19,16 14,10 Z" fill={p.accentC} />
        <path d="M13,5 Q22,6 22,15" fill="none" stroke={p.accentA} strokeWidth="3" strokeLinecap="round" />
        {/* Legs */}
        <rect x="-11" y="9" width="4.5" height="16" rx="2" fill={p.light} />
        <rect x="-4" y="10" width="4.5" height="15" rx="2" fill={p.stone} />
        <rect x="6" y="10" width="4.5" height="15" rx="2" fill={p.stone} />
        <rect x="11" y="9" width="4.5" height="16" rx="2" fill={p.light} />
        <rect x="-11" y="23" width="4.5" height="2.6" fill={p.accentB} />
        <rect x="-4" y="23" width="4.5" height="2.6" fill={p.accentB} />
        <rect x="6" y="23" width="4.5" height="2.6" fill={p.accentB} />
        <rect x="11" y="23" width="4.5" height="2.6" fill={p.accentB} />
        {/* Body */}
        <ellipse cx="1" cy="6" rx="15" ry="9" fill={p.light} />
        {/* Neck & Head */}
        <path d="M-9,4 L-15,-12 L-5,-12 L-1,3 Z" fill={p.light} />
        <ellipse cx="-16" cy="-12" rx="8.5" ry="5.5" transform="rotate(-14 -16 -12)" fill={p.light} />
        {/* Rainbow Mane */}
        <circle cx="-10" cy="-15" r="4.2" fill={p.accentA} />
        <circle cx="-6" cy="-10" r="4" fill={p.accentB} />
        <circle cx="-4" cy="-4" r="3.6" fill={p.accentD} />
        {/* Horn */}
        <polygon points="-17,-16 -24,-29 -13,-18" fill={p.celestial} />
        {/* Eye & cheek */}
        <circle cx="-16" cy="-13" r="1.5" fill={p.ink} />
        <circle cx="-19" cy="-10" r="1.8" fill="#F9A8B8" />
      </g>
      {/* Flowers */}
      {Array.from({ length: flowerCount }, (_, i) => {
        const fx = 7 + (i * 106) / (flowerCount - 1) + range(rng, -3, 3);
        const fy = range(rng, 73, 86);
        const fc = i % 3 === 0 ? p.accentA : i % 3 === 1 ? p.celestial : p.accentC;
        return (
          <g key={i} transform={`translate(${r1(fx)},${r1(fy)})`}>
            <line x1="0" y1="0" x2="0" y2="5" stroke="#2D6A4F" strokeWidth="1.2" />
            <circle cx="-2" cy="0" r="1.8" fill={fc} />
            <circle cx="2" cy="0" r="1.8" fill={fc} />
            <circle cx="0" cy="-2" r="1.8" fill={fc} />
            <circle cx="0" cy="2" r="1.8" fill={fc} />
            <circle cx="0" cy="0" r="1.5" fill={p.light} />
          </g>
        );
      })}
      {/* Butterflies */}
      {Array.from({ length: intRange(rng, 2, 3) }, (_, i) => {
        const bx = i === 0 ? range(rng, 16, 30) : range(rng, 88, 108);
        const by = range(rng, 40, 58);
        const bc = i % 2 === 0 ? p.accentB : p.accentD;
        return (
          <g key={i} transform={`translate(${r1(bx)},${r1(by)}) rotate(${r1(range(rng, -18, 18))})`}>
            <ellipse cx="-2.6" cy="-1" rx="2.8" ry="2" fill={bc} />
            <ellipse cx="2.6" cy="-1" rx="2.8" ry="2" fill={bc} />
            <ellipse cx="-2" cy="2" rx="2" ry="1.5" fill={p.accentA} />
            <ellipse cx="2" cy="2" rx="2" ry="1.5" fill={p.accentA} />
            <rect x="-0.6" y="-2.5" width="1.2" height="6" rx="0.6" fill={p.ink} />
          </g>
        );
      })}
    </g>
  );
}

// 3: Rocket in Space
function RocketScene({ p, rng }: { p: MoodPalette; rng: () => number }) {
  const spaceBg = p.mood === 'pastel' ? '#362D59' : p.mood === 'bright' ? '#12224A' : '#101836';
  const bandBg = p.mood === 'pastel' ? '#4B3E78' : '#1B285A';
  const stars = Array.from({ length: intRange(rng, 16, 22) }, () => ({
    x: range(rng, 4, 116),
    y: range(rng, 4, 86),
    r: range(rng, 0.9, 2.1),
  }));
  const ringX = rng() > 0.5 ? 23 : 97;
  const moonX = ringX < 60 ? 96 : 22;

  return (
    <g>
      <rect x="0" y="0" width="120" height="90" fill={spaceBg} />
      <ellipse cx="60" cy="45" rx="68" ry="30" transform="rotate(-14 60 45)" fill={bandBg} />
      {stars.map((s, idx) =>
        idx % 5 === 0 ? (
          <path key={idx} d={starPath(s.x, s.y, s.r * 2.1, s.r * 0.9)} fill={p.celestial} />
        ) : (
          <circle key={idx} cx={r1(s.x)} cy={r1(s.y)} r={r1(s.r)} fill={idx % 2 === 0 ? p.light : p.celestialAlt} />
        )
      )}
      {/* Comet */}
      <g transform={`translate(${r1(range(rng, 16, 36))},${r1(range(rng, 14, 24))}) rotate(18)`}>
        <polygon points="0,0 -26,-6 -22,6" fill={p.accentD} />
        <polygon points="0,0 -18,-3 -16,3" fill={p.celestialAlt} />
        <circle cx="0" cy="0" r="4.5" fill={p.light} />
      </g>
      {/* Ringed Planet */}
      <g transform={`translate(${ringX},${r1(range(rng, 60, 72))}) rotate(-16)`}>
        <ellipse cx="0" cy="0" rx="22" ry="6" fill="none" stroke={p.celestial} strokeWidth="3" />
        <circle cx="0" cy="0" r="12" fill={p.accentB} />
        <path d="M-11,2 Q0,6 11,2" fill="none" stroke={p.accentA} strokeWidth="2.8" />
        <path d="M-10,-4 Q0,0 10,-4" fill="none" stroke={p.celestialAlt} strokeWidth="2" />
        <path d="M-22,0 A22,6 0 0 0 22,0" fill="none" stroke={p.celestial} strokeWidth="3" />
      </g>
      {/* Cratered Planet / Moon */}
      <g transform={`translate(${moonX},${r1(range(rng, 18, 28))})`}>
        <circle cx="0" cy="0" r="10.5" fill={p.accentC} />
        <circle cx="-3.5" cy="-2" r="2.8" fill="#6F4FC4" />
        <circle cx="4" cy="3" r="2.1" fill="#6F4FC4" />
        <circle cx="2.5" cy="-4.5" r="1.4" fill="#6F4FC4" />
      </g>
      {/* Bottom Planet Rim */}
      <ellipse cx="60" cy="96" rx="46" ry="18" fill={p.accentD} />
      {/* Bold Rocket */}
      <g transform={`translate(60,46) rotate(${r1(range(rng, -24, 24))})`}>
        {/* Flame */}
        <polygon points="-8,18 0,36 8,18" fill={p.accentB} />
        <polygon points="-4.5,18 0,29 4.5,18" fill={p.celestial} />
        {/* Fins */}
        <polygon points="-9,5 -20,21 -9,18" fill={p.accentA} />
        <polygon points="9,5 20,21 9,18" fill={p.accentA} />
        {/* Body */}
        <path d="M0,-28 C11,-14 11,6 9,18 L-9,18 C-11,6 -11,-14 0,-28 Z" fill={p.light} />
        {/* Nose Cone */}
        <path d="M0,-28 C6,-21 8.5,-15 9.5,-10 L-9.5,-10 C-8.5,-15 -6,-21 0,-28 Z" fill={p.accentA} />
        {/* Stripe */}
        <rect x="-10" y="12" width="20" height="4" fill={p.accentA} />
        {/* Porthole */}
        <circle cx="0" cy="-1" r="6" fill={p.accentD} />
        <circle cx="0" cy="-1" r="4" fill="#BDE8F5" />
        <circle cx="-1.6" cy="-2.6" r="1.2" fill={p.light} />
      </g>
    </g>
  );
}

// 4: Mermaid Underwater
function MermaidScene({ p, rng }: { p: MoodPalette; rng: () => number }) {
  const oceanTop = p.mood === 'night' ? '#0D446E' : p.mood === 'pastel' ? '#58B4D1' : '#0E78B4';
  const oceanBot = p.mood === 'night' ? '#092B4A' : p.mood === 'pastel' ? '#368EB3' : '#094E80';
  const sand = p.mood === 'pastel' ? '#F5D9A6' : '#E8C57B';
  const fishCount = intRange(rng, 4, 6);
  const bubbleCount = intRange(rng, 8, 12);

  return (
    <g>
      <rect x="0" y="0" width="120" height="90" fill={oceanTop} />
      <rect x="0" y="42" width="120" height="48" fill={oceanBot} />
      {/* Sunbeam Stripes */}
      <polygon points="18,0 32,0 16,60 4,60" fill={p.waterWave} opacity="0.24" />
      <polygon points="56,0 74,0 62,62 46,62" fill={p.waterWave} opacity="0.22" />
      <polygon points="94,0 108,0 98,58 84,58" fill={p.waterWave} opacity="0.22" />
      {/* Surface wave strip */}
      <path d="M0,7 Q15,2 30,7 Q45,12 60,7 Q75,2 90,7 Q105,12 120,7 L120,0 L0,0 Z" fill={p.waterWave} />
      {/* Seafloor Sand */}
      <path d="M0,76 Q32,68 62,76 Q92,68 120,75 L120,90 L0,90 Z" fill={sand} />
      {/* Coral & Seaweed */}
      <g>
        <path d="M12,82 Q8,66 14,52 M18,82 Q24,68 19,56 M23,82 Q28,70 25,60" fill="none" stroke="#2EC4B6" strokeWidth="4" strokeLinecap="round" />
        <path d="M100,82 Q96,68 102,56 M106,82 Q112,68 107,54 M102,68 L94,63 M107,65 L115,61" fill="none" stroke={p.accentA} strokeWidth="4" strokeLinecap="round" />
        <circle cx="91" cy="78" r="5" fill={p.accentC} />
        <circle cx="32" cy="80" r="4" fill={p.accentB} />
      </g>
      {/* Friendly Mermaid */}
      <g transform="translate(58,48)">
        {/* Tail */}
        <path d="M-2,8 Q-2,24 18,26 Q25,24 27,18 Q21,16 14,19 Q6,19 5,7 Z" fill={p.accentD} />
        <polygon points="24,22 36,16 32,25 36,31" fill={p.accentC} />
        {/* Hair */}
        <path d="M-12,-14 Q-18,-2 -12,6 Q-4,8 0,-2 L4,-14 Z" fill={p.accentB} />
        {/* Torso & Arms */}
        <rect x="-5" y="-4" width="10" height="13" rx="4" fill="#F6C8A4" />
        <rect x="-5.5" y="-1" width="11" height="5" rx="2.5" fill={p.accentC} />
        <path d="M-5,-1 L-15,-8" stroke="#F6C8A4" strokeWidth="3.5" strokeLinecap="round" />
        <path d="M5,-1 L15,-6" stroke="#F6C8A4" strokeWidth="3.5" strokeLinecap="round" />
        {/* Head */}
        <circle cx="-1" cy="-12" r="7.5" fill="#F6C8A4" />
        <path d="M-8,-14 Q-1,-22 6.5,-13 Q2,-15 -8,-14 Z" fill={p.accentB} />
        <circle cx="-3.5" cy="-12" r="1.2" fill={p.ink} />
        <circle cx="1.8" cy="-12" r="1.2" fill={p.ink} />
        <path d="M-3,-8.5 Q-0.5,-6.5 2,-8.5" fill="none" stroke={p.ink} strokeWidth="1.2" strokeLinecap="round" />
      </g>
      {/* Fish */}
      {Array.from({ length: fishCount }, (_, i) => {
        const fx = i % 2 === 0 ? range(rng, 10, 38) : range(rng, 82, 110);
        const fy = range(rng, 18, 56);
        const dir = i % 2 === 0 ? 1 : -1;
        const fc = i % 3 === 0 ? p.celestial : i % 3 === 1 ? p.accentA : p.accentB;
        return (
          <g key={i} transform={`translate(${r1(fx)},${r1(fy)}) scale(${dir},1)`}>
            <polygon points="-5,0 -10,-4 -10,4" fill={fc} />
            <ellipse cx="0" cy="0" rx="6" ry="3.8" fill={fc} />
            <circle cx="3" cy="-0.8" r="1" fill={p.ink} />
          </g>
        );
      })}
      {/* Bubbles */}
      {Array.from({ length: bubbleCount }, (_, i) => (
        <circle
          key={i}
          cx={r1(range(rng, 12, 108))}
          cy={r1(range(rng, 12, 66))}
          r={r1(range(rng, 1.4, 3.2))}
          fill="none"
          stroke={p.light}
          strokeWidth="1"
        />
      ))}
    </g>
  );
}

// 5: Treehouse
function TreehouseScene({ p, rng }: { p: MoodPalette; rng: () => number }) {
  const sunX = rng() > 0.5 ? 20 : 100;
  const sunY = range(rng, 14, 21);
  const birdCount = intRange(rng, 2, 4);

  return (
    <g>
      <SkyBandAndCelestial p={p} rng={rng} sunX={sunX} sunY={sunY} />
      <path d="M0,66 Q36,56 76,66 Q102,58 120,66 L120,90 L0,90 Z" fill={p.hillMid} />
      <path d="M0,76 Q60,68 120,76 L120,90 L0,90 Z" fill={p.hillFront} />
      {/* Giant Tree Trunk & Branches */}
      <g>
        <path d="M46,84 Q51,64 49,40 L71,40 Q69,64 75,84 Z" fill={p.woodDark} />
        <path d="M49,54 L26,40 L29,35 L52,48 Z" fill={p.woodDark} />
        <path d="M70,52 L94,38 L91,33 L68,46 Z" fill={p.woodDark} />
        {/* Lush Canopy */}
        <circle cx="32" cy="34" r="18" fill={p.hillBack} />
        <circle cx="88" cy="34" r="18" fill={p.hillBack} />
        <circle cx="60" cy="24" r="22" fill={p.hillMid} />
        <circle cx="44" cy="20" r="14" fill={p.hillFront} />
        <circle cx="76" cy="22" r="14" fill={p.hillFront} />
        {/* Red Apples */}
        {[
          [26, 30],
          [38, 22],
          [82, 24],
          [94, 34],
          [56, 12],
        ].map(([ax, ay], i) => (
          <circle key={i} cx={ax} cy={ay} r="2.6" fill={p.accentA} />
        ))}
      </g>
      {/* Cozy Treehouse */}
      <g>
        <rect x="38" y="42" width="44" height="5" rx="1.5" fill={p.wood} />
        <rect x="44" y="25" width="32" height="19" fill="#E3B376" />
        <polygon points="39,27 60,13 81,27" fill={p.accentA} />
        {/* Door & Round Window */}
        <rect x="49" y="31" width="9" height="13" rx="2" fill={p.woodDark} />
        <circle cx="66.5" cy="34" r="4.5" fill={p.celestial} />
        <line x1="66.5" y1="29.5" x2="66.5" y2="38.5" stroke={p.woodDark} strokeWidth="1" />
        <line x1="62" y1="34" x2="71" y2="34" stroke={p.woodDark} strokeWidth="1" />
        {/* Rope Ladder */}
        <line x1="51" y1="47" x2="51" y2="82" stroke={p.celestialAlt} strokeWidth="1.5" />
        <line x1="59" y1="47" x2="59" y2="82" stroke={p.celestialAlt} strokeWidth="1.5" />
        {[52, 58, 64, 70, 76].map((ry) => (
          <line key={ry} x1="50" y1={ry} x2="60" y2={ry} stroke={p.wood} strokeWidth="2.1" />
        ))}
      </g>
      {/* Tire Swing on Right Branch */}
      <g>
        <line x1="90" y1="48" x2="90" y2="66" stroke={p.celestialAlt} strokeWidth="1.4" />
        <circle cx="90" cy="70" r="5" fill="none" stroke={p.ink} strokeWidth="3" />
      </g>
      {Array.from({ length: birdCount }, (_, i) => (
        <BirdV key={i} x={range(rng, 8, 112)} y={range(rng, 8, 22)} s={1} color={p.ink} />
      ))}
    </g>
  );
}

// 6: Wizard Tower
function WizardTowerScene({ p, rng }: { p: MoodPalette; rng: () => number }) {
  const moonX = rng() > 0.5 ? 22 : 98;
  const moonY = range(rng, 14, 22);
  const lanternCount = intRange(rng, 4, 6);

  return (
    <g>
      <SkyBandAndCelestial p={p} rng={rng} forceNight sunX={moonX} sunY={moonY} />
      {/* Rolling Night Hills */}
      <path d="M0,62 Q30,48 64,62 Q94,48 120,62 L120,90 L0,90 Z" fill="#2A3B63" />
      <path d="M0,74 Q58,62 120,76 L120,90 L0,90 Z" fill="#1F515C" />
      {/* Tall Wizard Tower */}
      <g>
        <path d="M46,82 L50,36 L70,36 L74,82 Z" fill={p.stoneDark} />
        <rect x="44" y="34" width="32" height="5" rx="1.5" fill={p.stone} />
        {/* Pointed Starry Hat Roof */}
        <polygon points="41,34 62,6 79,34" fill={p.accentC} />
        <path d={starPath(60, 21, 5, 2.2)} fill={p.celestial} />
        <circle cx="53" cy="28" r="1.6" fill={p.celestialAlt} />
        <circle cx="67" cy="27" r="1.6" fill={p.celestialAlt} />
        {/* Glowing Windows */}
        <path d="M56,49 Q60,41 64,49 L64,55 L56,55 Z" fill={p.celestial} />
        <path d="M56,64 Q60,57 64,64 L64,69 L56,69 Z" fill={p.accentD} />
        {/* Arched Wooden Door */}
        <path d="M54,84 L54,75 Q60,69 66,75 L66,84 Z" fill={p.woodDark} />
        <circle cx="63" cy="79" r="1.2" fill={p.celestial} />
      </g>
      {/* Floating Magical Lanterns */}
      {Array.from({ length: lanternCount }, (_, i) => {
        const lx = i % 2 === 0 ? range(rng, 10, 38) : range(rng, 82, 110);
        const ly = range(rng, 22, 56);
        return (
          <g key={i} transform={`translate(${r1(lx)},${r1(ly)})`}>
            <circle cx="0" cy="0" r="6" fill={p.accentB} opacity="0.28" />
            <rect x="-3" y="-3.5" width="6" height="7" rx="2" fill={p.celestial} />
            <rect x="-3.6" y="-4.5" width="7.2" height="1.5" fill={p.ink} />
            <rect x="-3.6" y="3" width="7.2" height="1.5" fill={p.ink} />
          </g>
        );
      })}
      {/* Spiral Path */}
      <path d="M55,84 Q42,87 38,90 L70,90 Q66,87 65,84 Z" fill="#8C99B8" />
    </g>
  );
}

// 7: Dinosaur Valley
function DinosaurScene({ p, rng }: { p: MoodPalette; rng: () => number }) {
  const sunX = range(rng, 16, 30);
  const sunY = range(rng, 13, 21);

  return (
    <g>
      <SkyBandAndCelestial p={p} rng={rng} sunX={sunX} sunY={sunY} />
      {/* Volcano */}
      <g>
        <polygon points="62,68 84,26 98,26 122,68" fill="#5D516B" />
        <polygon points="84,26 98,26 102,38 94,34 89,40 81,34" fill={p.accentB} />
        <circle cx="88" cy="18" r="5" fill={p.stone} />
        <circle cx="96" cy="13" r="6.5" fill={p.cloud} />
        <circle cx="105" cy="9" r="5.5" fill={p.stone} />
      </g>
      {/* Hills & River */}
      <path d="M0,62 Q30,52 60,64 Q90,54 120,66 L120,90 L0,90 Z" fill={p.hillBack} />
      <path d="M0,74 Q58,64 120,76 L120,90 L0,90 Z" fill={p.hillFront} />
      <path d="M0,84 Q42,76 74,84 Q98,90 120,82 L120,90 L0,90 Z" fill={p.water} />
      {/* Friendly Long-Neck Dino */}
      <g transform="translate(46,56)">
        <path d="M-8,10 Q-22,12 -28,20" fill="none" stroke={p.accentD} strokeWidth="6" strokeLinecap="round" />
        <path d="M8,6 Q18,-8 22,-18" fill="none" stroke={p.accentD} strokeWidth="7" strokeLinecap="round" />
        <ellipse cx="26" cy="-19" rx="7.5" ry="5" fill={p.accentD} />
        <circle cx="27" cy="-20.5" r="1.4" fill={p.ink} />
        <path d="M23,-17 Q27,-15 31,-17" fill="none" stroke={p.ink} strokeWidth="1.1" strokeLinecap="round" />
        <ellipse cx="0" cy="10" rx="14" ry="9" fill={p.accentD} />
        <ellipse cx="1" cy="13" rx="9" ry="5" fill="#90F1E3" />
        <rect x="-10" y="15" width="5.5" height="10" rx="2" fill="#1F8A7F" />
        <rect x="4" y="15" width="5.5" height="10" rx="2" fill="#1F8A7F" />
        <circle cx="-4" cy="7" r="2.2" fill="#1F8A7F" />
        <circle cx="3" cy="6" r="1.7" fill="#1F8A7F" />
      </g>
      {/* Palm Trees */}
      {[14, 106].map((tx, idx) => (
        <g key={tx} transform={`translate(${tx},64)`}>
          <path d={`M0,12 Q${idx === 0 ? -4 : 4},0 0,-12`} fill="none" stroke={p.wood} strokeWidth="4" strokeLinecap="round" />
          <path d="M0,-12 Q-12,-16 -14,-8" fill="none" stroke="#2D9358" strokeWidth="4" strokeLinecap="round" />
          <path d="M0,-12 Q12,-16 14,-8" fill="none" stroke="#2D9358" strokeWidth="4" strokeLinecap="round" />
          <path d="M0,-12 Q-6,-22 0,-22" fill="none" stroke={p.hillFront} strokeWidth="3.5" strokeLinecap="round" />
          <path d="M0,-12 Q8,-22 10,-19" fill="none" stroke={p.hillFront} strokeWidth="3.5" strokeLinecap="round" />
        </g>
      ))}
    </g>
  );
}

// 8: Pirate Island
function PirateScene({ p, rng }: { p: MoodPalette; rng: () => number }) {
  const sunX = rng() > 0.5 ? 20 : 100;
  const sunY = range(rng, 13, 21);
  const waveAmp = range(rng, 2, 5);

  return (
    <g>
      <SkyBandAndCelestial p={p} rng={rng} sunX={sunX} sunY={sunY} />
      {/* Ocean */}
      <rect x="0" y="54" width="120" height="36" fill={p.water} />
      <path
        d={`M0,62 Q15,${r1(58 - waveAmp)} 30,62 Q45,${r1(66 + waveAmp)} 60,62 Q75,${r1(58 - waveAmp)} 90,62 Q105,${r1(66 + waveAmp)} 120,62`}
        fill="none"
        stroke={p.waterWave}
        strokeWidth="2.4"
      />
      <path
        d={`M0,78 Q20,${r1(74 - waveAmp)} 40,78 Q60,${r1(82 + waveAmp)} 80,78 Q100,${r1(74 - waveAmp)} 120,78`}
        fill="none"
        stroke={p.waterWave}
        strokeWidth="2.2"
      />
      {/* Pirate Ship */}
      <g transform="translate(36,49)">
        <line x1="0" y1="4" x2="0" y2="-26" stroke={p.woodDark} strokeWidth="3" />
        <polygon points="0,-24 18,-10 0,-3" fill={p.light} />
        <polygon points="-2,-20 -15,-9 -2,-4" fill={p.stone} />
        {/* Flag */}
        <polygon points="0,-26 12,-23 0,-19" fill={p.ink} />
        <circle cx="4.5" cy="-22.6" r="1.6" fill={p.light} />
        {/* Hull */}
        <path d="M-20,3 L22,3 L14,14 L-12,14 Z" fill={p.wood} />
        <rect x="-15" y="5" width="32" height="2.6" fill={p.accentB} />
        <circle cx="-6" cy="10" r="1.8" fill={p.celestial} />
        <circle cx="2" cy="10" r="1.8" fill={p.celestial} />
        <circle cx="10" cy="10" r="1.8" fill={p.celestial} />
      </g>
      {/* Sandy Island */}
      <path d="M62,74 Q88,52 120,68 L120,90 L60,90 Z" fill="#F0CA7A" />
      <path d="M74,73 Q92,62 112,72" fill="none" stroke="#D9AE59" strokeWidth="2" />
      {/* Palm Tree on Island */}
      <g transform="translate(99,60)">
        <path d="M0,10 Q5,-2 2,-16" fill="none" stroke={p.wood} strokeWidth="4" strokeLinecap="round" />
        <path d="M2,-16 Q-10,-20 -14,-11" fill="none" stroke="#2D9358" strokeWidth="4" strokeLinecap="round" />
        <path d="M2,-16 Q14,-20 17,-10" fill="none" stroke="#2D9358" strokeWidth="4" strokeLinecap="round" />
        <path d="M2,-16 Q-4,-26 6,-24" fill="none" stroke={p.hillFront} strokeWidth="3.5" strokeLinecap="round" />
      </g>
      {/* Treasure Chest */}
      <g transform="translate(80,68)">
        <rect x="0" y="0" width="16" height="10" rx="1.5" fill={p.woodDark} />
        <rect x="0" y="3.5" width="16" height="2.2" fill={p.celestial} />
        <rect x="6.5" y="2" width="3" height="5" rx="0.8" fill={p.celestial} />
        <rect x="1" y="-3" width="14" height="3.5" rx="1.5" fill={p.celestialAlt} />
      </g>
      {Array.from({ length: intRange(rng, 2, 4) }, (_, i) => (
        <BirdV key={i} x={range(rng, 14, 108)} y={range(rng, 10, 30)} s={1} color={p.ink} />
      ))}
    </g>
  );
}

// 9: Robot Garden
function RobotGardenScene({ p, rng }: { p: MoodPalette; rng: () => number }) {
  const sunX = rng() > 0.5 ? 20 : 100;
  const sunY = range(rng, 14, 21);
  const mushCount = intRange(rng, 3, 5);

  return (
    <g>
      <SkyBandAndCelestial p={p} rng={rng} sunX={sunX} sunY={sunY} />
      <path d="M0,62 Q34,50 66,64 Q94,52 120,62 L120,90 L0,90 Z" fill={p.hillBack} />
      <path d="M0,74 Q58,64 120,76 L120,90 L0,90 Z" fill={p.hillFront} />
      {/* Glowing Crystals */}
      <g transform="translate(96,68)">
        <polygon points="-8,8 -4,-10 2,8" fill={p.accentC} />
        <polygon points="0,8 6,-16 12,8" fill={p.accentD} />
        <polygon points="7,8 13,-7 16,8" fill={p.accentA} />
      </g>
      {/* Friendly Garden Robot */}
      <g transform="translate(56,48)">
        {/* Antenna */}
        <line x1="0" y1="-22" x2="0" y2="-30" stroke={p.stoneDark} strokeWidth="2.5" />
        <circle cx="0" cy="-32" r="3.4" fill={p.accentA} />
        {/* Head */}
        <rect x="-13" y="-22" width="26" height="18" rx="4" fill={p.stone} />
        <rect x="-9" y="-18" width="18" height="10" rx="2" fill={p.ink} />
        <circle cx="-4.2" cy="-13" r="2.6" fill={p.accentD} />
        <circle cx="4.2" cy="-13" r="2.6" fill={p.accentD} />
        <path d="M-4,-9 Q0,-7 4,-9" fill="none" stroke={p.celestial} strokeWidth="1.2" strokeLinecap="round" />
        {/* Body */}
        <rect x="-15" y="-2" width="30" height="24" rx="4" fill={p.accentD} />
        <rect x="-9" y="4" width="18" height="11" rx="2" fill={p.light} />
        <circle cx="-4" cy="9.5" r="2.2" fill={p.accentA} />
        <circle cx="4" cy="9.5" r="2.2" fill={p.accentB} />
        {/* Arms holding a flower */}
        <path d="M-15,6 L-24,2" stroke={p.stoneDark} strokeWidth="4" strokeLinecap="round" />
        <path d="M15,6 L25,-2" stroke={p.stoneDark} strokeWidth="4" strokeLinecap="round" />
        <line x1="25" y1="-2" x2="25" y2="-11" stroke="#2D6A4F" strokeWidth="2" />
        <circle cx="25" cy="-13" r="4" fill={p.celestial} />
        <circle cx="25" cy="-13" r="1.8" fill={p.accentB} />
        {/* Legs */}
        <rect x="-10" y="22" width="6" height="9" rx="2" fill={p.stoneDark} />
        <rect x="4" y="22" width="6" height="9" rx="2" fill={p.stoneDark} />
      </g>
      {/* Big Polka-Dot Mushrooms */}
      {Array.from({ length: mushCount }, (_, i) => {
        const mx = i < 2 ? 12 + i * 16 : 82 + (i - 2) * 14;
        const my = range(rng, 70, 81);
        const sc = range(rng, 0.78, 1.15);
        return (
          <g key={i} transform={`translate(${r1(mx)},${r1(my)}) scale(${r1(sc)})`}>
            <rect x="-3" y="-2" width="6" height="10" rx="2" fill={p.light} />
            <path d="M-9,-1 Q0,-13 9,-1 Z" fill={i % 2 === 0 ? p.accentA : p.accentB} />
            <circle cx="-3.5" cy="-4.5" r="1.6" fill={p.light} />
            <circle cx="3.2" cy="-5" r="1.4" fill={p.light} />
          </g>
        );
      })}
    </g>
  );
}

/**
 * Renders the single hidden <defs><g id="puzzle-scene">…</g></defs> source.
 * Every board tile, tray tile, held preview, and faint guide slices into it via <use>.
 */
export const PuzzleSceneDefs: React.FC<{
  templateId: number;
  seed: number;
}> = React.memo(({ templateId, seed }) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const defsRef = useRef<SVGDefsElement | null>(null);
  const sceneGroupRef = useRef<SVGGElement | null>(null);

  useEffect(() => {
    const svg = svgRef.current;
    const defs = defsRef.current;
    const group = sceneGroupRef.current;
    return () => {
      sceneGroupRef.current = null;
      defsRef.current = null;
      svgRef.current = null;
      queueMicrotask(() => {
        if (svg && !svg.isConnected) {
          clearSvgSubtree(group);
          clearSvgSubtree(defs);
          clearSvgSubtree(svg);
        }
      });
    };
  }, []);

  const rng = mulberry32(seed);
  const mood = MOOD_LIST[Math.floor(rng() * MOOD_LIST.length)];
  const p = MOOD_PALETTES[mood];
  const mirror = rng() > 0.5;
  const safeTemplate = Math.abs(templateId) % PUZZLE_TEMPLATE_COUNT;

  let sceneNode: React.ReactNode;
  switch (safeTemplate) {
    case 0:
      sceneNode = <CastleScene p={p} rng={rng} />;
      break;
    case 1:
      sceneNode = <DragonScene p={p} rng={rng} />;
      break;
    case 2:
      sceneNode = <UnicornScene p={p} rng={rng} />;
      break;
    case 3:
      sceneNode = <RocketScene p={p} rng={rng} />;
      break;
    case 4:
      sceneNode = <MermaidScene p={p} rng={rng} />;
      break;
    case 5:
      sceneNode = <TreehouseScene p={p} rng={rng} />;
      break;
    case 6:
      sceneNode = <WizardTowerScene p={p} rng={rng} />;
      break;
    case 7:
      sceneNode = <DinosaurScene p={p} rng={rng} />;
      break;
    case 8:
      sceneNode = <PirateScene p={p} rng={rng} />;
      break;
    case 9:
    default:
      sceneNode = <RobotGardenScene p={p} rng={rng} />;
      break;
  }

  return (
    <svg
      ref={svgRef}
      width="0"
      height="0"
      aria-hidden="true"
      className="pointer-events-none fixed h-0 w-0 overflow-hidden"
    >
      <defs ref={defsRef}>
        <g
          ref={sceneGroupRef}
          id="puzzle-scene"
          transform={mirror ? `translate(${PUZZLE_SCENE_W}, 0) scale(-1, 1)` : undefined}
        >
          {sceneNode}
        </g>
      </defs>
    </svg>
  );
});

PuzzleSceneDefs.displayName = 'PuzzleSceneDefs';

// Crisp custom Bear (Player 1) & Bunny (Player 2) inline SVGs (zero emojis)

export const BearMarkerSvg: React.FC<{ className?: string }> = ({
  className = 'h-5 w-5',
}) => (
  <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
    <circle cx="11" cy="11" r="6" fill="#D98B38" />
    <circle cx="29" cy="11" r="6" fill="#D98B38" />
    <circle cx="11" cy="11" r="3" fill="#F6C88A" />
    <circle cx="29" cy="11" r="3" fill="#F6C88A" />
    <circle cx="20" cy="22" r="13.5" fill="#E39A44" />
    <ellipse cx="20" cy="26" rx="6.5" ry="5" fill="#F8DEC0" />
    <circle cx="15" cy="19.5" r="2" fill="#1E293B" />
    <circle cx="25" cy="19.5" r="2" fill="#1E293B" />
    <ellipse cx="20" cy="24.2" rx="2.6" ry="1.9" fill="#3B2314" />
    <path d="M17 27.2 Q20 29.5 23 27.2" fill="none" stroke="#3B2314" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
);

export const BunnyMarkerSvg: React.FC<{ className?: string }> = ({
  className = 'h-5 w-5',
}) => (
  <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
    <ellipse cx="14" cy="11" rx="4.2" ry="9" fill="#9BD7FA" />
    <ellipse cx="26" cy="11" rx="4.2" ry="9" fill="#9BD7FA" />
    <ellipse cx="14" cy="11.5" rx="2.1" ry="5.6" fill="#F9B5C6" />
    <ellipse cx="26" cy="11.5" rx="2.1" ry="5.6" fill="#F9B5C6" />
    <ellipse cx="20" cy="25" rx="12.5" ry="11" fill="#BCE6FD" />
    <circle cx="15.5" cy="23" r="1.9" fill="#1E293B" />
    <circle cx="24.5" cy="23" r="1.9" fill="#1E293B" />
    <circle cx="12" cy="26.5" r="2" fill="#F9B5C6" />
    <circle cx="28" cy="26.5" r="2" fill="#F9B5C6" />
    <polygon points="18,26 22,26 20,28.4" fill="#F2849E" />
    <path d="M17.2 29.6 Q20 31.6 22.8 29.6" fill="none" stroke="#334155" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

export const PuzzleStickerSvg: React.FC<{
  id: PuzzleStickerId;
  unlocked?: boolean;
  className?: string;
}> = ({ id, unlocked = true, className = 'h-7 w-7' }) => {
  if (!unlocked) {
    return (
      <svg viewBox="0 0 36 36" className={className} aria-hidden="true">
        <circle cx="18" cy="18" r="14" fill="#1E293B" stroke="#475569" strokeWidth="1.8" strokeDasharray="3 3" />
        <text
          x="18"
          y="22.5"
          textAnchor="middle"
          fill="#64748B"
          fontSize="13"
          fontWeight="700"
        >
          ?
        </text>
      </svg>
    );
  }

  switch (id) {
    case 'star':
      return (
        <svg viewBox="0 0 36 36" className={className} aria-hidden="true">
          <path d={starPath(18, 18, 14, 6.2)} fill="#FFD93D" />
          <circle cx="14.5" cy="16.5" r="1.4" fill="#1E293B" />
          <circle cx="21.5" cy="16.5" r="1.4" fill="#1E293B" />
          <path d="M15 20.5 Q18 23 21 20.5" fill="none" stroke="#1E293B" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      );
    case 'castle':
      return (
        <svg viewBox="0 0 36 36" className={className} aria-hidden="true">
          <rect x="6" y="14" width="6" height="16" fill="#CBD5E1" />
          <rect x="24" y="14" width="6" height="16" fill="#CBD5E1" />
          <rect x="11" y="17" width="14" height="13" fill="#E2E8F0" />
          <polygon points="5,14 9,6 13,14" fill="#E85D75" />
          <polygon points="23,14 27,6 31,14" fill="#E85D75" />
          <polygon points="14,17 18,8 22,17" fill="#8E6CEF" />
          <path d="M15 30 L15 24 Q18 21 21 24 L21 30 Z" fill="#6B4226" />
        </svg>
      );
    case 'dragon':
      return (
        <svg viewBox="0 0 36 36" className={className} aria-hidden="true">
          <polygon points="6,19 2,9 12,13" fill="#FF9F1C" />
          <polygon points="30,19 34,9 24,13" fill="#E85D75" />
          <ellipse cx="18" cy="20" rx="10" ry="8.5" fill="#2EC4B6" />
          <circle cx="14.5" cy="18.5" r="2" fill="#FFFFFF" />
          <circle cx="21.5" cy="18.5" r="2" fill="#FFFFFF" />
          <circle cx="14.5" cy="18.5" r="1.1" fill="#1E293B" />
          <circle cx="21.5" cy="18.5" r="1.1" fill="#1E293B" />
          <path d="M14 23 Q18 26 22 23" fill="none" stroke="#1E293B" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    case 'unicorn':
      return (
        <svg viewBox="0 0 36 36" className={className} aria-hidden="true">
          <polygon points="14,13 18,3 22,13" fill="#FFD93D" />
          <circle cx="11" cy="16" r="4" fill="#E85D75" />
          <circle cx="25" cy="16" r="4" fill="#8E6CEF" />
          <circle cx="18" cy="21" r="10" fill="#F8FAFC" />
          <circle cx="14.5" cy="20" r="1.5" fill="#1E293B" />
          <circle cx="21.5" cy="20" r="1.5" fill="#1E293B" />
          <circle cx="12" cy="23" r="1.8" fill="#F9A8B8" />
          <circle cx="24" cy="23" r="1.8" fill="#F9A8B8" />
        </svg>
      );
    case 'rocket':
      return (
        <svg viewBox="0 0 36 36" className={className} aria-hidden="true">
          <polygon points="14,25 18,33 22,25" fill="#FF9F1C" />
          <polygon points="12,18 6,27 12,25" fill="#E85D75" />
          <polygon points="24,18 30,27 24,25" fill="#E85D75" />
          <path d="M18,4 C24,11 24,20 23,25 L13,25 C12,20 12,11 18,4 Z" fill="#F8FAFC" />
          <path d="M18,4 C21,8 22.5,11 23,13 L13,13 C13.5,11 15,8 18,4 Z" fill="#E85D75" />
          <circle cx="18" cy="18" r="3.4" fill="#38BDF8" />
        </svg>
      );
    case 'rainbow':
      return (
        <svg viewBox="0 0 36 36" className={className} aria-hidden="true">
          <path d="M4,26 A14,14 0 0 1 32,26" fill="none" stroke="#E85D75" strokeWidth="3.2" />
          <path d="M7.5,26 A10.5,10.5 0 0 1 28.5,26" fill="none" stroke="#FFD93D" strokeWidth="3.2" />
          <path d="M11,26 A7,7 0 0 1 25,26" fill="none" stroke="#56C554" strokeWidth="3.2" />
          <path d="M14.5,26 A3.5,3.5 0 0 1 21.5,26" fill="none" stroke="#38BDF8" strokeWidth="3.2" />
        </svg>
      );
    case 'mermaid':
      return (
        <svg viewBox="0 0 36 36" className={className} aria-hidden="true">
          <path d="M10,28 Q16,20 22,12" fill="none" stroke="#2EC4B6" strokeWidth="7" strokeLinecap="round" />
          <polygon points="10,27 3,24 6,31 12,33" fill="#8E6CEF" />
          <circle cx="24" cy="10" r="6" fill="#F6C8A4" />
          <path d="M18,9 Q24,2 30,10 Q25,8 18,9 Z" fill="#FF9F1C" />
          <circle cx="22.5" cy="10" r="1" fill="#1E293B" />
          <circle cx="26" cy="10" r="1" fill="#1E293B" />
        </svg>
      );
    case 'crown':
    default:
      return (
        <svg viewBox="0 0 36 36" className={className} aria-hidden="true">
          <polygon points="5,26 7,10 14,18 18,8 22,18 29,10 31,26" fill="#FFD93D" />
          <rect x="5" y="25" width="26" height="4" rx="1.5" fill="#F59E0B" />
          <circle cx="18" cy="21" r="2.2" fill="#E85D75" />
          <circle cx="11" cy="21" r="1.7" fill="#38BDF8" />
          <circle cx="25" cy="21" r="1.7" fill="#2EC4B6" />
        </svg>
      );
  }
};

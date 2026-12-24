import React from 'react';
import {
  AvatarColor,
  BreakableWallHits,
  DEFAULT_PLAYER_AVATAR,
  KeyColor,
  PlayerAvatar,
  PortalId,
  TreasureKind,
} from '../utils/treasureMaze';

interface IconProps {
  className?: string;
}

interface AvatarPalette {
  p: string; // primary colour
  h: string; // bright highlight
  d: string; // deep shade
  t: string; // soft pale tint
}

const AVATAR_PALETTES: Record<AvatarColor, AvatarPalette> = {
  red: { p: '#EF4444', h: '#FCA5A5', d: '#991B1B', t: '#FEE2E2' },
  pink: { p: '#EC4899', h: '#F9A8D4', d: '#9D174D', t: '#FCE7F3' },
  blue: { p: '#3B82F6', h: '#93C5FD', d: '#1D4ED8', t: '#DBEAFE' },
  purple: { p: '#A855F7', h: '#D8B4FE', d: '#6B21A8', t: '#F3E8FF' },
  green: { p: '#10B981', h: '#6EE7B7', d: '#047857', t: '#D1FAE5' },
};

const OUTLINE = '#0F172A';

function renderKnightVector(pal: AvatarPalette): React.ReactNode {
  return (
    <g strokeLinejoin="round" strokeLinecap="round">
      {/* Flowing cape behind shoulders */}
      <path
        d="M21 38 L15 56 C20 59 38 59 45 55 L42 38 Z"
        fill={pal.d}
        stroke={OUTLINE}
        strokeWidth="2.4"
      />

      {/* Upright broadsword (right side) */}
      <g>
        <path
          d="M51 6 L55.5 14 L54.5 36.5 L47.5 36.5 L46.5 14 Z"
          fill="#E2E8F0"
          stroke={OUTLINE}
          strokeWidth="2.2"
        />
        <path d="M51 8.5 L51 35.5" stroke="#94A3B8" strokeWidth="1.6" />
        <path d="M48.5 14.5 L50.8 9.2 L50.8 34.5 L48.8 34.5 Z" fill="#F8FAFC" />
        {/* Grip & pommel */}
        <rect
          x="48.8"
          y="40"
          width="4.4"
          height="7.5"
          rx="1.2"
          fill="#92400E"
          stroke={OUTLINE}
          strokeWidth="2"
        />
        <circle
          cx="51"
          cy="48.5"
          r="2.9"
          fill="#FBBF24"
          stroke={OUTLINE}
          strokeWidth="2"
        />
        {/* Crossguard */}
        <rect
          x="42.5"
          y="35.8"
          width="17"
          height="4.6"
          rx="2.3"
          fill="#FBBF24"
          stroke={OUTLINE}
          strokeWidth="2.1"
        />
        <path d="M45 37.3 H56" stroke="#FEF08A" strokeWidth="1.2" />
      </g>

      {/* Feet / sabatons */}
      <path
        d="M21 56 L29.5 56 L29.5 59.5 C29.5 60.6 28.4 61 27.2 61 L22.5 61 C20.8 61 20 60 20 58.6 C20 57 20.4 56 21 56 Z"
        fill="#CBD5E1"
        stroke={OUTLINE}
        strokeWidth="2.1"
      />
      <path
        d="M32.5 56 L41 56 C41.6 56 42 57 42 58.6 C42 60 41.2 61 39.5 61 L34.8 61 C33.6 61 32.5 60.6 32.5 59.5 Z"
        fill="#94A3B8"
        stroke={OUTLINE}
        strokeWidth="2.1"
      />

      {/* Tunic / torso */}
      <path
        d="M19.5 38 L42.5 38 L44.5 56.5 C38 58 24 58 17.5 56.5 Z"
        fill={pal.p}
        stroke={OUTLINE}
        strokeWidth="2.4"
      />
      {/* Tunic highlight fold */}
      <path
        d="M22.5 39.5 L31 39.5 L31 55.5 L21 55.5 Z"
        fill={pal.h}
        fillOpacity="0.4"
      />
      {/* Gold belt & buckle */}
      <rect
        x="18.2"
        y="46.5"
        width="25.6"
        height="4.2"
        rx="1.2"
        fill="#78350F"
        stroke={OUTLINE}
        strokeWidth="1.9"
      />
      <rect
        x="28"
        y="45.6"
        width="6.2"
        height="6"
        rx="1.1"
        fill="#FBBF24"
        stroke={OUTLINE}
        strokeWidth="1.7"
      />

      {/* Shoulder pauldrons */}
      <ellipse
        cx="41.5"
        cy="39.5"
        rx="6.2"
        ry="5.2"
        fill="#CBD5E1"
        stroke={OUTLINE}
        strokeWidth="2.2"
      />
      <path d="M38.5 37.3 C40.5 35.8 43 36 44.8 37.6" stroke="#F8FAFC" strokeWidth="1.8" fill="none" />
      {/* Right gauntlet holding sword */}
      <circle
        cx="49.5"
        cy="42"
        r="3.8"
        fill="#CBD5E1"
        stroke={OUTLINE}
        strokeWidth="2.1"
      />

      {/* Sweeping helmet plume */}
      <path
        d="M31 15 C30 7.5 23 3.5 16 7 C11 9.5 9.5 15 12.5 19.5 C15 16.5 18.5 15.5 22 17 C24.5 18 26.5 16.5 31 15 Z"
        fill={pal.p}
        stroke={OUTLINE}
        strokeWidth="2.3"
      />
      <path
        d="M27.5 12.2 C25.5 8.5 20.5 7 15.5 9.5 C13.5 10.6 12.3 12.3 12 14.3 C15 12 19 11.5 23.5 13 Z"
        fill={pal.h}
      />

      {/* Knight helmet */}
      <path
        d="M17.5 31 C17.5 18 23.5 13 31 13 C38.5 13 44.5 18 44.5 31 L44.5 35.5 C44.5 39 38.5 41.2 31 41.2 C23.5 41.2 17.5 39 17.5 35.5 Z"
        fill="#CBD5E1"
        stroke={OUTLINE}
        strokeWidth="2.4"
      />
      {/* Steel helmet left highlight */}
      <path
        d="M20.2 29 C20.4 20.5 24.5 15.8 30.2 15.5 C26.5 18.5 24.5 23 24.2 29 Z"
        fill="#F8FAFC"
      />
      {/* Steel helmet right shadow */}
      <path
        d="M36 16.2 C40.5 18.5 42.5 23.5 42.5 30 L42.5 34.5 C42.5 37 39.5 38.6 35 39.2 C38 35.5 39 30 39 24 C39 20.5 38 18 36 16.2 Z"
        fill="#94A3B8"
        fillOpacity="0.65"
      />
      {/* Gold crest clasp */}
      <rect
        x="28"
        y="11.5"
        width="6"
        height="4.8"
        rx="2"
        fill="#FBBF24"
        stroke={OUTLINE}
        strokeWidth="1.9"
      />
      {/* Gold brow trim */}
      <path
        d="M18.2 25 Q31 23 43.8 25"
        fill="none"
        stroke="#FBBF24"
        strokeWidth="3.2"
      />
      {/* Iconic T-visor */}
      <path
        d="M21 27.6 L41 27.6 L41 31.2 L33.2 31.2 L33.2 38 L28.8 38 L28.8 31.2 L21 31.2 Z"
        fill={OUTLINE}
      />
      {/* Subtle glint inside visor */}
      <rect x="23" y="28.6" width="4.2" height="1.4" rx="0.7" fill="#64748B" />
      <rect x="34.8" y="28.6" width="4.2" height="1.4" rx="0.7" fill="#64748B" />
      {/* Visor cheek rivets */}
      <circle cx="24" cy="35" r="1.2" fill="#475569" />
      <circle cx="38" cy="35" r="1.2" fill="#475569" />

      {/* Heater shield (front left — bold emblem) */}
      <g>
        <path
          d="M6.5 36.2 Q16 32.8 25.5 36.2 L25.5 45.8 C25.5 52.8 20.2 57.5 16 59.6 C11.8 57.5 6.5 52.8 6.5 45.8 Z"
          fill="#FBBF24"
          stroke={OUTLINE}
          strokeWidth="2.3"
        />
        <path
          d="M9.6 38.3 Q16 36 22.4 38.3 L22.4 45.5 C22.4 50.8 18.6 54.4 16 56 C13.4 54.4 9.6 50.8 9.6 45.5 Z"
          fill={pal.p}
          stroke={OUTLINE}
          strokeWidth="1.4"
        />
        {/* Heraldic half tint */}
        <path
          d="M9.6 38.3 Q13 37.1 16 37.1 L16 56 C13.4 54.4 9.6 50.8 9.6 45.5 Z"
          fill={pal.h}
          fillOpacity="0.48"
        />
        {/* Shield emblem cross */}
        <rect x="14.5" y="38.8" width="3" height="14.5" rx="0.8" fill="#FEF08A" />
        <rect x="10.8" y="43.5" width="10.4" height="2.8" rx="0.8" fill="#FEF08A" />
      </g>
    </g>
  );
}

function renderPrincessVector(pal: AvatarPalette): React.ReactNode {
  return (
    <g strokeLinejoin="round" strokeLinecap="round">
      {/* Subtle royal sparkles */}
      <path
        d="M11.5 13 L12.6 15.8 L15.5 16.9 L12.6 18 L11.5 20.8 L10.4 18 L7.5 16.9 L10.4 15.8 Z"
        fill="#FEF08A"
        stroke="#F59E0B"
        strokeWidth="0.9"
      />
      <path
        d="M53.5 15 L54.4 17.3 L56.8 18.2 L54.4 19.1 L53.5 21.4 L52.6 19.1 L50.2 18.2 L52.6 17.3 Z"
        fill="#FEF08A"
        stroke="#F59E0B"
        strokeWidth="0.9"
      />

      {/* Flowing golden hair (back layer) */}
      <path
        d="M19 24 C17 20 22 14 32 14 C42 14 47 20 45 24 L47.5 34.5 C48.2 38.5 45.5 42 42 42 C41 42 40 41.5 39 40.5 L25 40.5 C24 41.5 23 42 22 42 C18.5 42 15.8 38.5 16.5 34.5 Z"
        fill="#F59E0B"
        stroke={OUTLINE}
        strokeWidth="2.4"
      />
      {/* Hair inner warm gold */}
      <path
        d="M21 25 C20 21 24 16 32 16 C40 16 44 21 43 25 L45 34 C45.4 36.8 43.8 39 41.6 39 L22.4 39 C20.2 39 18.6 36.8 19 34 Z"
        fill="#FCD34D"
      />

      {/* Puffy royal sleeves */}
      <ellipse
        cx="20.2"
        cy="42"
        rx="6"
        ry="4.8"
        fill={pal.h}
        stroke={OUTLINE}
        strokeWidth="2.2"
      />
      <ellipse
        cx="43.8"
        cy="42"
        rx="6"
        ry="4.8"
        fill={pal.h}
        stroke={OUTLINE}
        strokeWidth="2.2"
      />
      {/* Small gloved hands */}
      <circle cx="15" cy="46.2" r="2.6" fill="#FDE2C4" stroke={OUTLINE} strokeWidth="1.9" />
      <circle cx="49" cy="46.2" r="2.6" fill="#FDE2C4" stroke={OUTLINE} strokeWidth="1.9" />

      {/* Wide flared ballgown skirt */}
      <path
        d="M23.5 44 L40.5 44 C46.5 47 52 53.5 53.5 59.5 C46.5 61.5 17.5 61.5 10.5 59.5 C12 53.5 17.5 47 23.5 44 Z"
        fill={pal.p}
        stroke={OUTLINE}
        strokeWidth="2.4"
      />
      {/* Center lighter skirt panel */}
      <path
        d="M28.2 44.5 L35.8 44.5 C38.5 49 41.5 54.5 42.2 60 C36 60.8 28 60.8 21.8 60 C22.5 54.5 25.5 49 28.2 44.5 Z"
        fill={pal.h}
      />
      {/* Skirt fold curves */}
      <path
        d="M25.8 46.5 C23.2 50.5 20.5 55 19.2 59.5 M38.2 46.5 C40.8 50.5 43.5 55 44.8 59.5"
        fill="none"
        stroke={pal.d}
        strokeWidth="1.6"
        strokeOpacity="0.65"
      />
      {/* Decorative hem trim */}
      <path
        d="M12.2 57.3 Q19 59.3 25 57.6 Q32 59.6 39 57.6 Q45 59.3 51.8 57.3"
        fill="none"
        stroke="#FEF08A"
        strokeWidth="2.2"
      />

      {/* Fitted bodice */}
      <path
        d="M23 37.8 L41 37.8 L40 44.8 L24 44.8 Z"
        fill={pal.d}
        stroke={OUTLINE}
        strokeWidth="2.2"
      />
      {/* Gold waist sash & jewel */}
      <path
        d="M23.2 44.2 Q32 46.2 40.8 44.2"
        fill="none"
        stroke="#FEF08A"
        strokeWidth="2.8"
      />
      <circle cx="32" cy="40.8" r="2.2" fill="#FEF08A" stroke="#D97706" strokeWidth="1" />

      {/* Neck & pearl collar */}
      <rect x="29" y="34.5" width="6" height="4" fill="#FDE2C4" />
      <path d="M27.5 37.8 Q32 39.8 36.5 37.8" fill="none" stroke="#F8FAFC" strokeWidth="2.2" />

      {/* Head & face */}
      <ellipse
        cx="32"
        cy="27.2"
        rx="11.2"
        ry="10.2"
        fill="#FDE2C4"
        stroke={OUTLINE}
        strokeWidth="2.3"
      />
      {/* Soft swept blonde bangs */}
      <path
        d="M21 25 C21.5 19.5 26 17 32 17 C38 17 42.5 19.5 43 25 C39.5 22.8 36.2 23.2 33.8 20.5 C31.2 23.8 26.2 22.5 21 25 Z"
        fill="#FDE68A"
        stroke={OUTLINE}
        strokeWidth="1.9"
      />
      {/* Rosy cheeks */}
      <ellipse cx="24.8" cy="30.2" rx="2.4" ry="1.5" fill="#FB7185" fillOpacity="0.45" />
      <ellipse cx="39.2" cy="30.2" rx="2.4" ry="1.5" fill="#FB7185" fillOpacity="0.45" />
      {/* Friendly eyes with white highlight */}
      <circle cx="27.6" cy="27.8" r="2" fill={OUTLINE} />
      <circle cx="27" cy="27.1" r="0.7" fill="#FFFFFF" />
      <circle cx="36.4" cy="27.8" r="2" fill={OUTLINE} />
      <circle cx="35.8" cy="27.1" r="0.7" fill="#FFFFFF" />
      {/* Gentle smile */}
      <path
        d="M29.2 31.8 Q32 34.4 34.8 31.8"
        fill="none"
        stroke="#9A3412"
        strokeWidth="1.6"
      />

      {/* Iconic golden crown with colour-matched gem */}
      <g>
        <path
          d="M21 18.8 L18.5 8.5 L26.5 14 L32 4.5 L37.5 14 L45.5 8.5 L43 18.8 Z"
          fill="#FBBF24"
          stroke={OUTLINE}
          strokeWidth="2.2"
        />
        <path
          d="M23.5 16.5 L22 12 L27.5 15.2 L32 7.8 L34.2 15.5 Z"
          fill="#FEF08A"
        />
        {/* Tip pearls */}
        <circle cx="18.5" cy="8.2" r="2" fill="#FEF08A" stroke={OUTLINE} strokeWidth="1.4" />
        <circle cx="32" cy="4.4" r="2.3" fill="#FEF08A" stroke={OUTLINE} strokeWidth="1.4" />
        <circle cx="45.5" cy="8.2" r="2" fill="#FEF08A" stroke={OUTLINE} strokeWidth="1.4" />
        {/* Crown colour gem */}
        <circle cx="32" cy="15.3" r="2.6" fill={pal.p} stroke={OUTLINE} strokeWidth="1.3" />
        <circle cx="31.2" cy="14.5" r="0.8" fill={pal.t} />
      </g>
    </g>
  );
}

function renderWizardVector(pal: AvatarPalette): React.ReactNode {
  return (
    <g strokeLinejoin="round" strokeLinecap="round">
      {/* Magic staff & glowing orb (right side) */}
      <g>
        {/* Outer soft orb glow */}
        <circle cx="52.5" cy="13.5" r="8.5" fill="#38BDF8" fillOpacity="0.3" />
        {/* Staff shaft */}
        <path
          d="M52.2 21.5 L49 59.5"
          stroke={OUTLINE}
          strokeWidth="6.4"
        />
        <path
          d="M52.2 21.5 L49 59.5"
          stroke="#B45309"
          strokeWidth="3.4"
        />
        <path
          d="M51.4 22 L48.4 58.8"
          stroke="#D97706"
          strokeWidth="1.1"
        />
        {/* Gold orb cradle */}
        <path
          d="M47 16.5 C48.2 21.8 55.8 22.2 57.5 16.8"
          fill="none"
          stroke={OUTLINE}
          strokeWidth="4.6"
        />
        <path
          d="M47 16.5 C48.2 21.8 55.8 22.2 57.5 16.8"
          fill="none"
          stroke="#FBBF24"
          strokeWidth="2.4"
        />
        {/* Glowing crystal orb */}
        <circle
          cx="52.5"
          cy="13.5"
          r="5.6"
          fill="#38BDF8"
          stroke={OUTLINE}
          strokeWidth="2.1"
        />
        <circle cx="50.7" cy="11.7" r="2" fill="#E0F2FE" />
        <circle cx="54.2" cy="15.3" r="1.2" fill="#7DD3FC" />
        {/* Small star spark beside orb */}
        <path
          d="M59.5 6.5 L60.2 8.2 L62 8.9 L60.2 9.6 L59.5 11.3 L58.8 9.6 L57 8.9 L58.8 8.2 Z"
          fill="#FEF08A"
        />
      </g>

      {/* Flowing wizard robe */}
      <path
        d="M17.5 39 L40.5 39 C43.5 45 45.8 53 46.5 59.5 C38 61.5 19 61.5 10.5 59.5 C11.8 52.5 14 44.5 17.5 39 Z"
        fill={pal.p}
        stroke={OUTLINE}
        strokeWidth="2.4"
      />
      {/* Robe shadow & highlight folds */}
      <path
        d="M34 40 L40 40 C42.6 46 44.5 52.5 45 58.6 L36.5 59.6 C36.5 52 35.8 45.5 34 40 Z"
        fill={pal.d}
        fillOpacity="0.65"
      />
      <path
        d="M18.8 40.5 L24 40.5 C21.8 47 20.4 53 20 59 L12.4 58.3 C13.8 52.5 16 45.5 18.8 40.5 Z"
        fill={pal.h}
        fillOpacity="0.38"
      />

      {/* Draped sleeves */}
      <path
        d="M18 40 L10.5 49 C12.5 51 16 51.5 18.5 50 L21 44 Z"
        fill={pal.p}
        stroke={OUTLINE}
        strokeWidth="2.1"
      />
      <path
        d="M39.5 39.5 L48.5 40.5 L48.5 47.5 L40 46 Z"
        fill={pal.d}
        stroke={OUTLINE}
        strokeWidth="2.1"
      />
      {/* Hand gripping staff */}
      <circle cx="49.8" cy="43.5" r="3.1" fill="#FDE2C4" stroke={OUTLINE} strokeWidth="2" />

      {/* Ornate gold robe stole & sash */}
      <rect
        x="26.2"
        y="46"
        width="6.2"
        height="13.8"
        fill={pal.d}
        stroke="#FBBF24"
        strokeWidth="1.6"
      />
      <path
        d="M15.2 49.2 Q29 52.2 43.2 49.2"
        fill="none"
        stroke="#FBBF24"
        strokeWidth="3.2"
      />
      <circle cx="29.3" cy="50.7" r="2.2" fill="#FEF08A" stroke={OUTLINE} strokeWidth="1.2" />

      {/* Face behind hat & beard */}
      <ellipse
        cx="29"
        cy="30.8"
        rx="10.2"
        ry="8.4"
        fill="#FDE2C4"
        stroke={OUTLINE}
        strokeWidth="2.2"
      />

      {/* Flowing fluffy white beard */}
      <path
        d="M17.5 32.2 C16 38.5 18.2 45.5 23.2 48.5 C25.8 50 27.6 52.2 29 53.8 C30.4 52.2 32.2 50 34.8 48.5 C39.8 45.5 42 38.5 40.5 32.2 C36.8 34.8 33.2 35.8 29 35.8 C24.8 35.8 21.2 34.8 17.5 32.2 Z"
        fill="#E2E8F0"
        stroke={OUTLINE}
        strokeWidth="2.3"
      />
      <path
        d="M19.8 34.2 C19.2 38.8 20.8 44 24.8 46.5 C26.6 47.7 28 49.4 29 50.8 C30 49.4 31.4 47.7 33.2 46.5 C37 44 38.4 38.8 38 34.2 Z"
        fill="#F8FAFC"
      />

      {/* Bushy white mustache */}
      <path
        d="M29 33.8 C26.5 32.5 22.8 33.5 21.5 36.5 C24.2 36.8 27.2 36 29 35 C30.8 36 33.8 36.8 36.5 36.5 C35.2 33.5 31.5 32.5 29 33.8 Z"
        fill="#FFFFFF"
        stroke={OUTLINE}
        strokeWidth="1.6"
      />
      {/* Friendly round nose */}
      <ellipse cx="29" cy="32.3" rx="2.7" ry="2.2" fill="#F5B895" stroke={OUTLINE} strokeWidth="1.5" />
      {/* Twinkling eyes & bushy eyebrows */}
      <circle cx="24.2" cy="29.6" r="1.9" fill={OUTLINE} />
      <circle cx="23.6" cy="29" r="0.65" fill="#FFFFFF" />
      <circle cx="33.8" cy="29.6" r="1.9" fill={OUTLINE} />
      <circle cx="33.2" cy="29" r="0.65" fill="#FFFFFF" />
      <path d="M21.4 27.3 L26.5 26.6" stroke="#FFFFFF" strokeWidth="2.1" />
      <path d="M31.5 26.6 L36.6 27.3" stroke="#FFFFFF" strokeWidth="2.1" />

      {/* Wide crooked wizard hat */}
      <g>
        {/* Hat brim */}
        <ellipse
          cx="28.8"
          cy="21.2"
          rx="18"
          ry="3.9"
          transform="rotate(-3 28.8 21.2)"
          fill={pal.d}
          stroke={OUTLINE}
          strokeWidth="2.4"
        />
        <ellipse
          cx="28.8"
          cy="20.6"
          rx="16.2"
          ry="2.8"
          transform="rotate(-3 28.8 20.6)"
          fill={pal.p}
        />
        {/* Tall bent conical crown sweeping left away from orb */}
        <path
          d="M17.2 20.5 C17.5 12.8 15.5 7.6 12.2 4.5 C22.5 4.8 34.5 9 41.2 19.9 C34 22.6 24.5 23 17.2 20.5 Z"
          fill={pal.p}
          stroke={OUTLINE}
          strokeWidth="2.4"
        />
        {/* Cone left highlight */}
        <path
          d="M19.8 19.3 C19.5 13 17.8 8.6 15.2 6.3 C20.8 6.9 25.2 9.2 27.5 13.2 C25 15.2 22.8 17.5 21.8 19.8 Z"
          fill={pal.h}
          fillOpacity="0.48"
        />
        {/* Gold curved hatband */}
        <path
          d="M17.6 18.7 Q29.5 21.6 40.6 17.9 L41.2 20 Q29.5 23.8 17.2 20.7 Z"
          fill="#FBBF24"
          stroke={OUTLINE}
          strokeWidth="1.5"
        />
        {/* Crisp 5-point gold star on hat */}
        <polygon
          points="27.8,9.8 29.1,12.8 32.3,13.1 29.9,15.2 30.6,18.2 27.8,16.6 25,18.2 25.7,15.2 23.3,13.1 26.5,12.8"
          fill="#FEF08A"
          stroke="#B45309"
          strokeWidth="0.9"
        />
      </g>
    </g>
  );
}

export const PixelAvatarIcon: React.FC<
  IconProps & { avatar: PlayerAvatar }
> = ({ className = 'h-8 w-8', avatar }) => {
  const pal = AVATAR_PALETTES[avatar.color] ?? AVATAR_PALETTES.blue;
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      {avatar.character === 'princess'
        ? renderPrincessVector(pal)
        : avatar.character === 'wizard'
        ? renderWizardVector(pal)
        : renderKnightVector(pal)}
    </svg>
  );
};

export const PlayerAvatarIcon = PixelAvatarIcon;

export const PlayerExplorerIcon: React.FC<
  IconProps & { avatar?: PlayerAvatar }
> = ({ className = 'h-7 w-7', avatar = DEFAULT_PLAYER_AVATAR }) => (
  <PixelAvatarIcon avatar={avatar} className={className} />
);

export const DoorMarkerIcon: React.FC<IconProps & { kind: 'entrance' | 'exit-locked' | 'exit-open' }> = ({
  className = 'h-7 w-7',
  kind,
}) => {
  const stroke =
    kind === 'exit-open'
      ? '#6EE7B7'
      : kind === 'exit-locked'
      ? '#94A3B8'
      : '#7DD3FC';
  const fill =
    kind === 'exit-open'
      ? '#10B981'
      : kind === 'exit-locked'
      ? '#334155'
      : '#0EA5E9';
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect x="6" y="4" width="20" height="24" rx="4" fill={fill} fillOpacity="0.35" stroke={stroke} strokeWidth="2.2" />
      <rect x="10" y="8" width="12" height="16" rx="2" fill={fill} fillOpacity="0.55" />
      {kind === 'exit-locked' ? (
        <circle cx="16" cy="16" r="2.5" fill="#E2E8F0" />
      ) : (
        <path
          d="M12 16h8m-3-3l3 3-3 3"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
};

export const KeyItemIcon: React.FC<IconProps & { color: KeyColor }> = ({
  className = 'h-6 w-6',
  color,
}) => {
  const stroke = color === 'ruby' ? '#FB7185' : '#FBBF24';
  const blade = color === 'ruby' ? '#FECDD3' : '#FDE68A';
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <circle cx="11" cy="16" r="6" fill={stroke} fillOpacity="0.22" stroke={stroke} strokeWidth="3" />
      <path
        d="M17 16h10M23 16v5M26 16v3.5"
        fill="none"
        stroke={blade}
        strokeWidth="2.8"
        strokeLinecap="round"
      />
    </svg>
  );
};

export const LockedDoorIcon: React.FC<IconProps & { color: KeyColor }> = ({
  className = 'h-7 w-7',
  color,
}) => {
  const outer = color === 'ruby' ? '#FB7185' : '#FBBF24';
  const inner = color === 'ruby' ? '#9F1239' : '#92400E';
  const keyhole = color === 'ruby' ? '#FFE4E6' : '#FEF3C7';
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect x="4" y="3" width="24" height="26" rx="4" fill={inner} stroke={outer} strokeWidth="2.6" />
      <rect x="8" y="7" width="16" height="18" rx="2" fill={outer} fillOpacity="0.28" stroke={outer} strokeWidth="1.4" />
      <circle cx="16" cy="14" r="3.2" fill={keyhole} />
      <polygon points="14,15 18,15 19,21 13,21" fill={keyhole} />
    </svg>
  );
};

export const PortalPadIcon: React.FC<IconProps & { id: PortalId }> = ({
  className = 'h-7 w-7',
  id,
}) => {
  const outer = id === 'b' ? '#FB923C' : '#C084FC';
  const inner = id === 'b' ? '#FED7AA' : '#E9D5FF';
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <circle cx="16" cy="16" r="11" fill={outer} fillOpacity="0.22" stroke={outer} strokeWidth="2.2" />
      <circle cx="16" cy="16" r="6.8" fill="none" stroke={inner} strokeWidth="1.9" strokeDasharray="5 3" />
      <circle cx="16" cy="16" r="2.8" fill={inner} />
    </svg>
  );
};

export const FloorSwitchIcon: React.FC<IconProps & { activated: boolean }> = ({
  className = 'h-6 w-6',
  activated,
}) => (
  <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
    <rect
      x="5"
      y="5"
      width="22"
      height="22"
      rx="5"
      fill={activated ? '#115E59' : '#134E4A'}
      stroke={activated ? '#5EEAD4' : '#2DD4BF'}
      strokeWidth="2.2"
    />
    <rect
      x="9.5"
      y="9.5"
      width="13"
      height="13"
      rx="3"
      fill={activated ? '#2DD4BF' : '#5EEAD4'}
      fillOpacity={activated ? 0.35 : 0.9}
    />
    {activated && (
      <path
        d="M11.5 16.5l3 3 6-6.5"
        fill="none"
        stroke="#CCFBF1"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    )}
  </svg>
);

export const GateBarrierIcon: React.FC<IconProps> = ({ className = 'h-7 w-7' }) => (
  <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
    <rect x="4" y="4" width="24" height="24" rx="4" fill="#134E4A" stroke="#2DD4BF" strokeWidth="2.4" />
    <line x1="11" y1="6" x2="11" y2="26" stroke="#99F6E4" strokeWidth="2.6" strokeLinecap="round" />
    <line x1="16" y1="6" x2="16" y2="26" stroke="#99F6E4" strokeWidth="2.6" strokeLinecap="round" />
    <line x1="21" y1="6" x2="21" y2="26" stroke="#99F6E4" strokeWidth="2.6" strokeLinecap="round" />
    <line x1="6" y1="16" x2="26" y2="16" stroke="#2DD4BF" strokeWidth="2.8" />
  </svg>
);

export const BonusCoinIcon: React.FC<IconProps> = ({ className = 'h-5 w-5' }) => (
  <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
    <circle cx="16" cy="16" r="8.5" fill="#F59E0B" stroke="#FEF08A" strokeWidth="2" />
    <circle cx="16" cy="16" r="5" fill="none" stroke="#FDE68A" strokeWidth="1.4" />
    <path d="M16 12v8" stroke="#FEF9C3" strokeWidth="1.9" strokeLinecap="round" />
  </svg>
);

export const TreasureSvgIcon: React.FC<IconProps & { kind: TreasureKind }> = ({
  className = 'h-6 w-6',
  kind,
}) => {
  switch (kind) {
    case 'gem':
      return (
        <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
          <polygon points="10,6 22,6 28,14 16,27 4,14" fill="#38BDF8" stroke="#E0F2FE" strokeWidth="2" strokeLinejoin="round" />
          <polyline points="4,14 28,14" stroke="#BAE6FD" strokeWidth="1.6" fill="none" />
          <polyline points="10,6 16,14 22,6" stroke="#E0F2FE" strokeWidth="1.6" fill="none" />
        </svg>
      );
    case 'key':
      return <KeyItemIcon color="gold" className={className} />;
    case 'crown':
      return (
        <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
          <polygon points="5,23 5,11 11,16 16,8 21,16 27,11 27,23" fill="#FBBF24" stroke="#FEF3C7" strokeWidth="2" strokeLinejoin="round" />
          <rect x="5" y="23" width="22" height="3" rx="1.5" fill="#F59E0B" />
        </svg>
      );
    case 'star':
      return (
        <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
          <polygon
            points="16,4 19.6,11.6 28,12.6 21.8,18.4 23.4,26.8 16,22.6 8.6,26.8 10.2,18.4 4,12.6 12.4,11.6"
            fill="#FDE047"
            stroke="#FEF9C3"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'coin':
      return (
        <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
          <circle cx="16" cy="16" r="11" fill="#F59E0B" stroke="#FEF08A" strokeWidth="2.4" />
          <circle cx="16" cy="16" r="7" fill="none" stroke="#FDE68A" strokeWidth="1.6" />
          <path d="M16 11v10" stroke="#FEF9C3" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      );
    case 'chest':
      return (
        <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
          <rect x="5" y="13" width="22" height="14" rx="2.5" fill="#D97706" stroke="#FDE68A" strokeWidth="2" />
          <path d="M5 14c0-5 4-8 11-8s11 3 11 8H5z" fill="#B45309" stroke="#FDE68A" strokeWidth="2" strokeLinejoin="round" />
          <rect x="13.5" y="12.5" width="5" height="6" rx="1" fill="#FDE047" />
        </svg>
      );
  }
};

export const BreakableWallIcon: React.FC<IconProps & { hits: BreakableWallHits }> = ({
  className = 'h-full w-full',
  hits,
}) => (
  <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
    {/* Neutral grey stone block base */}
    <rect x="1" y="1" width="30" height="30" rx="4" fill="#64748B" stroke="#94A3B8" strokeWidth="1.4" />
    {/* Subtle bevel shading */}
    <path d="M3 28V3h25" fill="none" stroke="#CBD5E1" strokeOpacity="0.4" strokeWidth="1.6" />
    <path d="M29 4v25H4" fill="none" stroke="#334155" strokeOpacity="0.7" strokeWidth="1.8" />
    {/* Subtle masonry mortar lines */}
    <line x1="2" y1="16" x2="30" y2="16" stroke="#475569" strokeWidth="1.2" />
    <line x1="16" y1="2" x2="16" y2="16" stroke="#475569" strokeWidth="1.2" />
    <line x1="10" y1="16" x2="10" y2="30" stroke="#475569" strokeWidth="1.2" />
    <line x1="23" y1="16" x2="23" y2="30" stroke="#475569" strokeWidth="1.2" />

    {/* Hit 1: first fracture lines radiating from center */}
    {hits >= 1 && (
      <g stroke="#0F172A" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none">
        <polyline points="16,15 13,10 15,5" />
        <polyline points="16,15 21,13 25,16" />
        <polyline points="16,15 14,21 11,26" />
      </g>
    )}

    {/* Hit 2: heavy branching cracks, center cavity, and chipped corners */}
    {hits >= 2 && (
      <g strokeLinecap="round" strokeLinejoin="round">
        <g stroke="#0F172A" strokeWidth="2.4" fill="none">
          <polyline points="13,10 8,7 4,9" />
          <polyline points="21,13 23,7 27,5" />
          <polyline points="16,16 21,21 26,25" />
          <polyline points="14,21 8,21 4,19" />
        </g>
        <polygon points="13,13 18,12 20,16 17,19 13,18" fill="#1E293B" />
        {/* Light rim highlighting deep cracks */}
        <path d="M13,13 L18,12 L20,16" fill="none" stroke="#CBD5E1" strokeOpacity="0.45" strokeWidth="0.9" />
        {/* Chipped corner notches */}
        <polygon points="1,1 7,1 1,7" fill="#0E131D" />
        <polygon points="31,31 25,31 31,25" fill="#0E131D" />
      </g>
    )}
  </svg>
);

export const PickaxeIcon: React.FC<IconProps> = ({ className = 'h-7 w-7' }) => (
  <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
    {/* Wooden handle */}
    <path
      d="M8.5 25.5 L20.5 11.5"
      stroke="#0F172A"
      strokeWidth="6.2"
      strokeLinecap="round"
    />
    <path
      d="M8.5 25.5 L20.5 11.5"
      stroke="#B45309"
      strokeWidth="3.4"
      strokeLinecap="round"
    />
    <path
      d="M9 24.8 L19.5 12.6"
      stroke="#D97706"
      strokeWidth="1.2"
      strokeLinecap="round"
    />
    {/* Forged steel pick head */}
    <path
      d="M11 8.5 Q20 4.5 27.5 14 L24.5 15.8 Q19.5 9.8 13.5 11.5 Z"
      fill="#CBD5E1"
      stroke="#0F172A"
      strokeWidth="2"
      strokeLinejoin="round"
    />
    {/* Steel edge highlight */}
    <path
      d="M13.5 9.2 Q20 6.5 25.5 12.8"
      fill="none"
      stroke="#F8FAFC"
      strokeWidth="1.3"
      strokeLinecap="round"
    />
    {/* Collar mount */}
    <circle cx="19.6" cy="12" r="2.7" fill="#FBBF24" stroke="#0F172A" strokeWidth="1.6" />
  </svg>
);


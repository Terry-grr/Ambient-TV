import React from 'react';

export interface MemoryIconDef {
  id: string;
  label: string;
  bgClass: string;
  borderClass: string;
}

export const MEMORY_ICON_DEFS: readonly MemoryIconDef[] = [
  { id: 'dog', label: 'Dog', bgClass: 'bg-amber-500/18', borderClass: 'border-amber-300/60' },
  { id: 'cat', label: 'Cat', bgClass: 'bg-orange-400/18', borderClass: 'border-orange-300/60' },
  { id: 'fox', label: 'Fox', bgClass: 'bg-orange-500/20', borderClass: 'border-orange-400/65' },
  { id: 'panda', label: 'Panda', bgClass: 'bg-slate-200/16', borderClass: 'border-slate-200/55' },
  { id: 'frog', label: 'Frog', bgClass: 'bg-emerald-500/18', borderClass: 'border-emerald-300/60' },
  { id: 'lion', label: 'Lion', bgClass: 'bg-yellow-500/18', borderClass: 'border-yellow-300/60' },
  { id: 'apple', label: 'Apple', bgClass: 'bg-rose-500/18', borderClass: 'border-rose-300/60' },
  { id: 'banana', label: 'Banana', bgClass: 'bg-yellow-400/18', borderClass: 'border-yellow-200/60' },
  { id: 'rocket', label: 'Rocket', bgClass: 'bg-sky-500/18', borderClass: 'border-sky-300/60' },
  { id: 'star', label: 'Star', bgClass: 'bg-amber-400/20', borderClass: 'border-amber-200/65' },
  { id: 'rainbow', label: 'Rainbow', bgClass: 'bg-fuchsia-500/18', borderClass: 'border-fuchsia-300/60' },
  { id: 'whale', label: 'Whale', bgClass: 'bg-cyan-500/18', borderClass: 'border-cyan-300/60' },
  { id: 'heart', label: 'Heart', bgClass: 'bg-pink-500/18', borderClass: 'border-pink-300/60' },
  { id: 'butterfly', label: 'Butterfly', bgClass: 'bg-purple-500/18', borderClass: 'border-purple-300/60' },
  { id: 'flower', label: 'Flower', bgClass: 'bg-rose-400/18', borderClass: 'border-rose-200/60' },
  { id: 'duck', label: 'Duck', bgClass: 'bg-amber-300/18', borderClass: 'border-amber-200/60' },
  { id: 'ladybug', label: 'Ladybug', bgClass: 'bg-red-500/18', borderClass: 'border-red-300/60' },
  { id: 'sun', label: 'Sun', bgClass: 'bg-orange-400/20', borderClass: 'border-amber-300/65' },
];

// Crisp inline SVG illustrations guaranteed visible on Android TV 11 WebView
// with zero emoji-font or network dependency.
export function MemoryCardIcon({ id, className }: { id: string; className?: string }) {
  const cls = className ?? 'h-3/4 w-3/4';
  switch (id) {
    case 'dog':
      return (
        <svg viewBox="0 0 64 64" className={cls} aria-hidden="true">
          <ellipse cx="14" cy="28" rx="8" ry="15" transform="rotate(-18 14 28)" fill="#92400E" />
          <ellipse cx="50" cy="28" rx="8" ry="15" transform="rotate(18 50 28)" fill="#92400E" />
          <circle cx="32" cy="34" r="19" fill="#D97706" />
          <ellipse cx="32" cy="40" rx="11" ry="9" fill="#FEF3C7" />
          <circle cx="24" cy="30" r="3.2" fill="#1F2937" />
          <circle cx="40" cy="30" r="3.2" fill="#1F2937" />
          <circle cx="25" cy="29" r="1" fill="#FFFFFF" />
          <circle cx="41" cy="29" r="1" fill="#FFFFFF" />
          <ellipse cx="32" cy="38" rx="4.2" ry="3" fill="#1F2937" />
          <path d="M27 43q5 5 10 0" stroke="#92400E" strokeWidth="2.4" fill="none" strokeLinecap="round" />
        </svg>
      );
    case 'cat':
      return (
        <svg viewBox="0 0 64 64" className={cls} aria-hidden="true">
          <polygon points="15,28 19,10 31,21" fill="#F59E0B" />
          <polygon points="49,28 45,10 33,21" fill="#F59E0B" />
          <polygon points="19,24 21,15 27,21" fill="#FDE68A" />
          <polygon points="45,24 43,15 37,21" fill="#FDE68A" />
          <circle cx="32" cy="35" r="19" fill="#FBBF24" />
          <circle cx="24" cy="33" r="3.2" fill="#1F2937" />
          <circle cx="40" cy="33" r="3.2" fill="#1F2937" />
          <polygon points="32,41 28,37 36,37" fill="#FB7185" />
          <path d="M12 37h10M13 42h9M42 37h10M42 42h9" stroke="#78350F" strokeWidth="2" strokeLinecap="round" />
          <path d="M28 43q4 3 4 0q0 3 4 0" stroke="#78350F" strokeWidth="2" fill="none" strokeLinecap="round" />
        </svg>
      );
    case 'fox':
      return (
        <svg viewBox="0 0 64 64" className={cls} aria-hidden="true">
          <polygon points="13,26 16,8 30,20" fill="#EA580C" />
          <polygon points="51,26 48,8 34,20" fill="#EA580C" />
          <polygon points="17,23 19,14 26,20" fill="#1F2937" />
          <polygon points="47,23 45,14 38,20" fill="#1F2937" />
          <polygon points="32,54 11,31 20,20 44,20 53,31" fill="#F97316" />
          <polygon points="32,54 13,34 26,34 32,42 38,34 51,34" fill="#FFF7ED" />
          <circle cx="24" cy="31" r="3" fill="#1F2937" />
          <circle cx="40" cy="31" r="3" fill="#1F2937" />
          <circle cx="32" cy="49" r="3.6" fill="#1F2937" />
        </svg>
      );
    case 'panda':
      return (
        <svg viewBox="0 0 64 64" className={cls} aria-hidden="true">
          <circle cx="17" cy="18" r="8" fill="#1F2937" />
          <circle cx="47" cy="18" r="8" fill="#1F2937" />
          <circle cx="32" cy="35" r="20" fill="#F8FAFC" />
          <ellipse cx="23" cy="32" rx="6.2" ry="7.2" transform="rotate(-14 23 32)" fill="#1F2937" />
          <ellipse cx="41" cy="32" rx="6.2" ry="7.2" transform="rotate(14 41 32)" fill="#1F2937" />
          <circle cx="23" cy="31" r="2.2" fill="#FFFFFF" />
          <circle cx="41" cy="31" r="2.2" fill="#FFFFFF" />
          <ellipse cx="32" cy="40" rx="4" ry="2.8" fill="#1F2937" />
          <path d="M27 46q5 4 10 0" stroke="#1F2937" strokeWidth="2.2" fill="none" strokeLinecap="round" />
        </svg>
      );
    case 'frog':
      return (
        <svg viewBox="0 0 64 64" className={cls} aria-hidden="true">
          <circle cx="20" cy="20" r="8" fill="#22C55E" />
          <circle cx="44" cy="20" r="8" fill="#22C55E" />
          <circle cx="20" cy="19" r="4.5" fill="#FFFFFF" />
          <circle cx="44" cy="19" r="4.5" fill="#FFFFFF" />
          <circle cx="20" cy="19" r="2.3" fill="#0F172A" />
          <circle cx="44" cy="19" r="2.3" fill="#0F172A" />
          <ellipse cx="32" cy="38" rx="22" ry="16" fill="#4ADE80" />
          <circle cx="19" cy="41" r="3.5" fill="#FB7185" opacity="0.55" />
          <circle cx="45" cy="41" r="3.5" fill="#FB7185" opacity="0.55" />
          <path d="M21 40q11 8 22 0" stroke="#14532D" strokeWidth="2.8" fill="none" strokeLinecap="round" />
        </svg>
      );
    case 'lion':
      return (
        <svg viewBox="0 0 64 64" className={cls} aria-hidden="true">
          <circle cx="32" cy="32" r="24" fill="#B45309" />
          <circle cx="32" cy="32" r="21" fill="#D97706" stroke="#92400E" strokeWidth="2" strokeDasharray="7 4" />
          <circle cx="32" cy="34" r="14" fill="#FDE047" />
          <circle cx="26" cy="31" r="2.6" fill="#1F2937" />
          <circle cx="38" cy="31" r="2.6" fill="#1F2937" />
          <polygon points="32,39 28,35 36,35" fill="#78350F" />
          <path d="M27 42q5 4 10 0" stroke="#78350F" strokeWidth="2.2" fill="none" strokeLinecap="round" />
        </svg>
      );
    case 'apple':
      return (
        <svg viewBox="0 0 64 64" className={cls} aria-hidden="true">
          <rect x="30" y="9" width="4" height="10" rx="2" fill="#78350F" />
          <ellipse cx="40" cy="14" rx="8" ry="4" transform="rotate(-24 40 14)" fill="#22C55E" />
          <path d="M32 22c-6-6-20-3-20 12 0 13 10 21 16 21 3 0 4-2 4-2s1 2 4 2c6 0 16-8 16-21 0-15-14-18-20-12z" fill="#EF4444" />
          <ellipse cx="22" cy="31" rx="3.5" ry="6" transform="rotate(20 22 31)" fill="#FCA5A5" opacity="0.7" />
        </svg>
      );
    case 'banana':
      return (
        <svg viewBox="0 0 64 64" className={cls} aria-hidden="true">
          <path d="M16 46c16 8 34-4 34-26 0-5-2-9-4-11l-5 3c3 15-8 28-23 28-4 0-6 2-6 4s2 2 4 2z" fill="#FACC15" stroke="#CA8A04" strokeWidth="2" strokeLinejoin="round" />
          <path d="M46 9l-3-2-3 4 4 2z" fill="#78350F" />
          <circle cx="13" cy="44" r="2.6" fill="#78350F" />
        </svg>
      );
    case 'rocket':
      return (
        <svg viewBox="0 0 64 64" className={cls} aria-hidden="true">
          <polygon points="32,8 21,26 43,26" fill="#EF4444" />
          <rect x="21" y="25" width="22" height="20" rx="4" fill="#E2E8F0" />
          <polygon points="21,34 11,46 21,45" fill="#EF4444" />
          <polygon points="43,34 53,46 43,45" fill="#EF4444" />
          <circle cx="32" cy="34" r="6" fill="#38BDF8" stroke="#0284C7" strokeWidth="2.5" />
          <polygon points="25,45 32,57 39,45" fill="#F97316" />
          <polygon points="28,45 32,52 36,45" fill="#FDE047" />
        </svg>
      );
    case 'star':
      return (
        <svg viewBox="0 0 64 64" className={cls} aria-hidden="true">
          <polygon
            points="32,7 39,23 56,25 43,36 47,53 32,44 17,53 21,36 8,25 25,23"
            fill="#FACC15"
            stroke="#CA8A04"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          <circle cx="26" cy="26" r="3" fill="#FEF9C3" opacity="0.85" />
        </svg>
      );
    case 'rainbow':
      return (
        <svg viewBox="0 0 64 64" className={cls} aria-hidden="true">
          <path d="M10 44a22 22 0 0 1 44 0" fill="none" stroke="#EF4444" strokeWidth="5" strokeLinecap="round" />
          <path d="M15 44a17 17 0 0 1 34 0" fill="none" stroke="#F97316" strokeWidth="5" strokeLinecap="round" />
          <path d="M20 44a12 12 0 0 1 24 0" fill="none" stroke="#FACC15" strokeWidth="5" strokeLinecap="round" />
          <path d="M25 44a7 7 0 0 1 14 0" fill="none" stroke="#22C55E" strokeWidth="5" strokeLinecap="round" />
          <circle cx="13" cy="45" r="7" fill="#F8FAFC" />
          <circle cx="51" cy="45" r="7" fill="#F8FAFC" />
        </svg>
      );
    case 'whale':
      return (
        <svg viewBox="0 0 64 64" className={cls} aria-hidden="true">
          <path d="M10 38c0-11 10-18 24-18 11 0 18 7 18 17 0 8-8 12-20 12-12 0-22-4-22-11z" fill="#0EA5E9" />
          <path d="M48 34c6-2 9-7 9-12-5 1-8 4-9 7-1-3-4-6-9-7 0 5 3 10 9 12z" fill="#0284C7" />
          <path d="M13 42c6 4 14 6 24 6" stroke="#E0F2FE" strokeWidth="4" fill="none" strokeLinecap="round" />
          <circle cx="21" cy="33" r="2.6" fill="#0F172A" />
          <path d="M28 19c0-5-4-8-7-8M31 19c0-5 4-8 7-8" stroke="#7DD3FC" strokeWidth="2.8" fill="none" strokeLinecap="round" />
        </svg>
      );
    case 'heart':
      return (
        <svg viewBox="0 0 64 64" className={cls} aria-hidden="true">
          <path
            d="M32 54C11 40 8 24 18 17c7-5 12-1 14 4 2-5 7-9 14-4 10 7 7 23-14 37z"
            fill="#F43F5E"
            stroke="#BE123C"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          <circle cx="22" cy="25" r="3.6" fill="#FFE4E6" opacity="0.8" />
        </svg>
      );
    case 'butterfly':
      return (
        <svg viewBox="0 0 64 64" className={cls} aria-hidden="true">
          <ellipse cx="20" cy="24" rx="12" ry="10" transform="rotate(-20 20 24)" fill="#A855F7" />
          <ellipse cx="44" cy="24" rx="12" ry="10" transform="rotate(20 44 24)" fill="#A855F7" />
          <ellipse cx="22" cy="40" rx="9" ry="8" transform="rotate(20 22 40)" fill="#E879F9" />
          <ellipse cx="42" cy="40" rx="9" ry="8" transform="rotate(-20 42 40)" fill="#E879F9" />
          <rect x="29" y="18" width="6" height="28" rx="3" fill="#1F2937" />
          <circle cx="19" cy="23" r="3.2" fill="#FDE047" />
          <circle cx="45" cy="23" r="3.2" fill="#FDE047" />
        </svg>
      );
    case 'flower':
      return (
        <svg viewBox="0 0 64 64" className={cls} aria-hidden="true">
          <circle cx="32" cy="18" r="10" fill="#FB7185" />
          <circle cx="45" cy="27" r="10" fill="#FB7185" />
          <circle cx="40" cy="42" r="10" fill="#FB7185" />
          <circle cx="24" cy="42" r="10" fill="#FB7185" />
          <circle cx="19" cy="27" r="10" fill="#FB7185" />
          <circle cx="32" cy="32" r="9.5" fill="#FACC15" />
        </svg>
      );
    case 'duck':
      return (
        <svg viewBox="0 0 64 64" className={cls} aria-hidden="true">
          <ellipse cx="34" cy="42" rx="17" ry="12" fill="#FACC15" />
          <circle cx="26" cy="24" r="11" fill="#FDE047" />
          <ellipse cx="14" cy="26" rx="5.5" ry="3.2" fill="#F97316" />
          <circle cx="23" cy="22" r="2.2" fill="#1F2937" />
          <path d="M29 40q7 7 14 0" stroke="#EAB308" strokeWidth="3" fill="none" strokeLinecap="round" />
        </svg>
      );
    case 'ladybug':
      return (
        <svg viewBox="0 0 64 64" className={cls} aria-hidden="true">
          <circle cx="32" cy="18" r="9" fill="#1F2937" />
          <ellipse cx="32" cy="37" rx="17" ry="19" fill="#EF4444" />
          <line x1="32" y1="18" x2="32" y2="56" stroke="#1F2937" strokeWidth="3" />
          <circle cx="23" cy="30" r="3.4" fill="#1F2937" />
          <circle cx="41" cy="30" r="3.4" fill="#1F2937" />
          <circle cx="24" cy="44" r="3.4" fill="#1F2937" />
          <circle cx="40" cy="44" r="3.4" fill="#1F2937" />
          <circle cx="28" cy="15" r="2" fill="#FFFFFF" />
          <circle cx="36" cy="15" r="2" fill="#FFFFFF" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 64 64" className={cls} aria-hidden="true">
          <circle cx="32" cy="32" r="14" fill="#FACC15" stroke="#F97316" strokeWidth="2.5" />
          <g stroke="#FB923C" strokeWidth="3.5" strokeLinecap="round">
            <line x1="32" y1="6" x2="32" y2="13" />
            <line x1="32" y1="51" x2="32" y2="58" />
            <line x1="6" y1="32" x2="13" y2="32" />
            <line x1="51" y1="32" x2="58" y2="32" />
            <line x1="14" y1="14" x2="19" y2="19" />
            <line x1="45" y1="45" x2="50" y2="50" />
            <line x1="50" y1="14" x2="45" y2="19" />
            <line x1="19" y1="45" x2="14" y2="50" />
          </g>
        </svg>
      );
  }
}

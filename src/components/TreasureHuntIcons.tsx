import React from 'react';
import type { TreasureKind } from '../utils/treasureMaze';

interface IconProps {
  className?: string;
}

export const PlayerExplorerIcon: React.FC<IconProps> = ({ className = 'h-7 w-7' }) => (
  <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
    <circle cx="16" cy="16" r="12" fill="#38BDF8" stroke="#E0F2FE" strokeWidth="2.2" />
    <circle cx="12" cy="13.5" r="2.1" fill="#0F172A" />
    <circle cx="20" cy="13.5" r="2.1" fill="#0F172A" />
    <path
      d="M11 19.5c1.6 2.3 8.4 2.3 10 0"
      fill="none"
      stroke="#0F172A"
      strokeWidth="2.2"
      strokeLinecap="round"
    />
  </svg>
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
          d={kind === 'entrance' ? 'M12 16h8m-3-3l3 3-3 3' : 'M12 16h8m-3-3l3 3-3 3'}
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
      return (
        <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
          <circle cx="11" cy="16" r="6" fill="none" stroke="#FBBF24" strokeWidth="3" />
          <path d="M17 16h10M23 16v5M26 16v3.5" fill="none" stroke="#FDE68A" strokeWidth="2.8" strokeLinecap="round" />
        </svg>
      );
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

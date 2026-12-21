import React from 'react';
import type { KeyColor, PortalId, TreasureKind } from '../utils/treasureMaze';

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

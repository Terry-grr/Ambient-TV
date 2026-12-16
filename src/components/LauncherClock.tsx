import React, { useEffect, useState } from 'react';

export function formatLauncherTime(date: Date, format: '12h' | '24h'): string {
  if (format === '24h') {
    return date.toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  }
  return date
    .toLocaleTimeString([], {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    })
    .toLowerCase();
}

interface LauncherClockProps {
  format: '12h' | '24h';
  isPageVisible?: boolean;
  className?: string;
}

export const LauncherClock: React.FC<LauncherClockProps> = React.memo(
  ({ format, isPageVisible = true, className }) => {
    const [now, setNow] = useState<Date>(() => new Date());

    useEffect(() => {
      if (!isPageVisible) return;
      setNow(new Date());
      const id = window.setInterval(() => setNow(new Date()), 15000);
      return () => window.clearInterval(id);
    }, [isPageVisible]);

    return <div className={className}>{formatLauncherTime(now, format)}</div>;
  }
);

LauncherClock.displayName = 'LauncherClock';

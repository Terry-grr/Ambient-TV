import { AppItem } from '../types/launcher';

export const DEFAULT_HOME_APP_COUNT = 5;
export const MIN_HOME_APP_COUNT = 1;
export const MAX_HOME_APP_CAP = 12;

export interface HomeRowCapacity {
  maxApps: number;
  containerClass: string;
  slotClass: string;
  innerTileWidthClass: string;
  isShrunk: boolean;
}

export function computeMaxHomeAppsForWidth(containerWidth: number): number {
  const effectiveWidth =
    containerWidth > 0
      ? containerWidth
      : typeof window !== 'undefined'
      ? Math.max(320, window.innerWidth - 64)
      : 1120;

  const isWide = effectiveWidth >= 560;
  const minSlotWidth = isWide ? 84 : 48;
  const minGap = isWide ? 8 : 6;
  const fitCount = Math.floor((effectiveWidth + minGap) / (minSlotWidth + minGap));

  return Math.max(DEFAULT_HOME_APP_COUNT, Math.min(MAX_HOME_APP_CAP, fitCount));
}

export function clampHomeAppCount(
  requestedCount: number,
  maxApps: number,
  totalApps: number
): number {
  const safeMax = Math.max(
    MIN_HOME_APP_COUNT,
    totalApps > 0 ? Math.min(maxApps, totalApps) : maxApps
  );
  if (!Number.isFinite(requestedCount)) {
    return Math.min(DEFAULT_HOME_APP_COUNT, safeMax);
  }
  return Math.max(MIN_HOME_APP_COUNT, Math.min(safeMax, Math.round(requestedCount)));
}

export function resolveHomeRowClasses(
  visibleCount: number,
  containerWidth: number
): HomeRowCapacity {
  const maxApps = computeMaxHomeAppsForWidth(containerWidth);
  const count = Math.max(MIN_HOME_APP_COUNT, visibleCount);

  if (count <= DEFAULT_HOME_APP_COUNT) {
    return {
      maxApps,
      containerClass: 'flex w-full flex-nowrap items-center justify-center gap-2 sm:gap-5',
      slotClass: 'w-[calc((100%-32px)/5)] shrink-0 grow-0 sm:w-[calc((100%-80px)/5)]',
      innerTileWidthClass: 'w-[80%]',
      isShrunk: false,
    };
  }

  if (count <= 8) {
    return {
      maxApps,
      containerClass: 'flex w-full flex-nowrap items-center justify-center gap-1.5 sm:gap-3',
      slotClass: 'min-w-0 flex-1',
      innerTileWidthClass: 'w-[88%]',
      isShrunk: true,
    };
  }

  return {
    maxApps,
    containerClass: 'flex w-full flex-nowrap items-center justify-center gap-1 sm:gap-2',
    slotClass: 'min-w-0 flex-1',
    innerTileWidthClass: 'w-[94%]',
    isShrunk: true,
  };
}

export type DrawerMoveBlockedReason = 'row-full' | 'min-one' | null;

export interface DrawerMoveTarget {
  zone: 'home' | 'installed';
  index: number;
}

export interface DrawerBrowseDpadResult {
  nextIndex: number;
  exitToMainScreenIndex?: number;
}

export function getDrawerMiddleRowIndex(
  totalApps: number,
  homeCount: number,
  cols: number
): number {
  if (totalApps <= 0 || totalApps <= homeCount) {
    return 0;
  }
  const safeHomeCount = Math.max(MIN_HOME_APP_COUNT, Math.min(homeCount, totalApps));
  const safeCols = Math.max(1, Math.floor(cols));
  const installedCount = totalApps - safeHomeCount;
  if (installedCount <= 0) {
    return 0;
  }
  const totalInstalledRows = Math.ceil(installedCount / safeCols);
  const middleInstalledRow = Math.floor((totalInstalledRows - 1) / 2);
  return Math.min(totalApps - 1, safeHomeCount + middleInstalledRow * safeCols);
}

export function computeDrawerBrowseDpadStep(params: {
  dir: 'up' | 'down' | 'left' | 'right';
  currentIndex: number;
  homeCount: number;
  totalApps: number;
  cols: number;
  stayInDrawer: boolean;
}): DrawerBrowseDpadResult {
  const { dir, currentIndex, homeCount, totalApps, cols, stayInDrawer } = params;

  if (totalApps <= 0) {
    return { nextIndex: 0 };
  }

  const safeHomeCount = Math.max(
    MIN_HOME_APP_COUNT,
    Math.min(homeCount, totalApps)
  );
  const safeCurrent = Math.max(0, Math.min(totalApps - 1, currentIndex));
  const inHomeRow = safeCurrent < safeHomeCount;
  const installedCount = Math.max(0, totalApps - safeHomeCount);

  if (dir === 'left') {
    if (inHomeRow) {
      return { nextIndex: Math.max(0, safeCurrent - 1) };
    }
    return { nextIndex: Math.max(safeHomeCount, safeCurrent - 1) };
  }

  if (dir === 'right') {
    if (inHomeRow) {
      return { nextIndex: Math.min(safeHomeCount - 1, safeCurrent + 1) };
    }
    return { nextIndex: Math.min(totalApps - 1, safeCurrent + 1) };
  }

  if (dir === 'up') {
    if (inHomeRow) {
      if (!stayInDrawer) {
        return {
          nextIndex: safeCurrent,
          exitToMainScreenIndex: safeCurrent,
        };
      }
      return { nextIndex: safeCurrent };
    }

    const posInInstalled = safeCurrent - safeHomeCount;
    if (posInInstalled >= cols) {
      return { nextIndex: safeCurrent - cols };
    }

    const firstRowCount = Math.min(cols, installedCount);
    const colFrac = firstRowCount > 1 ? posInInstalled / (firstRowCount - 1) : 0.5;
    const targetHomeIdx =
      safeHomeCount <= 1 ? 0 : Math.round(colFrac * (safeHomeCount - 1));
    return { nextIndex: targetHomeIdx };
  }

  // dir === 'down'
  if (!inHomeRow) {
    return { nextIndex: Math.min(totalApps - 1, safeCurrent + cols) };
  }

  if (installedCount <= 0) {
    return { nextIndex: safeCurrent };
  }
  const rowFrac = safeHomeCount <= 1 ? 0.5 : safeCurrent / (safeHomeCount - 1);
  const firstRowCount = Math.min(cols, installedCount);
  const installedOffset =
    firstRowCount <= 1 ? 0 : Math.round(rowFrac * (firstRowCount - 1));
  return {
    nextIndex: Math.min(totalApps - 1, safeHomeCount + installedOffset),
  };
}

export interface DrawerEditCursorStepResult {
  target: DrawerMoveTarget;
  blockedReason?: DrawerMoveBlockedReason;
}

export function computeDrawerEditCursorStep(params: {
  dir: 'up' | 'down' | 'left' | 'right';
  currentTarget: DrawerMoveTarget;
  movingIndex: number;
  homeCount: number;
  totalApps: number;
  cols: number;
  maxHomeApps: number;
}): DrawerEditCursorStepResult {
  const {
    dir,
    currentTarget,
    movingIndex,
    homeCount,
    totalApps,
    cols,
    maxHomeApps,
  } = params;

  if (totalApps <= 0) {
    return { target: { zone: 'home', index: 0 } };
  }

  const safeHomeCount = Math.max(
    MIN_HOME_APP_COUNT,
    Math.min(homeCount, totalApps)
  );
  const installedCount = Math.max(0, totalApps - safeHomeCount);
  const fromInHome = movingIndex < safeHomeCount;
  const maxHomeTarget =
    !fromInHome && safeHomeCount < maxHomeApps
      ? safeHomeCount
      : safeHomeCount - 1;

  if (dir === 'left') {
    if (currentTarget.zone === 'home') {
      return {
        target: {
          zone: 'home',
          index: Math.max(0, Math.min(maxHomeTarget, currentTarget.index - 1)),
        },
      };
    }
    if (installedCount <= 0) {
      return { target: { zone: 'installed', index: totalApps } };
    }
    return {
      target: {
        zone: 'installed',
        index: Math.max(safeHomeCount, currentTarget.index - 1),
      },
    };
  }

  if (dir === 'right') {
    if (currentTarget.zone === 'home') {
      return {
        target: {
          zone: 'home',
          index: Math.min(maxHomeTarget, Math.max(0, currentTarget.index) + 1),
        },
      };
    }
    if (installedCount <= 0) {
      return { target: { zone: 'installed', index: totalApps } };
    }
    return {
      target: {
        zone: 'installed',
        index: Math.min(totalApps - 1, currentTarget.index + 1),
      },
    };
  }

  if (dir === 'up') {
    if (currentTarget.zone === 'home') {
      return { target: currentTarget };
    }

    if (installedCount > 0) {
      const posInInstalled = Math.max(0, currentTarget.index - safeHomeCount);
      if (posInInstalled >= cols) {
        return {
          target: { zone: 'installed', index: currentTarget.index - cols },
        };
      }
      if (!fromInHome && safeHomeCount >= maxHomeApps) {
        return {
          target: currentTarget,
          blockedReason: 'row-full',
        };
      }
      const firstRowCount = Math.min(cols, installedCount);
      const colFrac =
        firstRowCount > 1 ? posInInstalled / (firstRowCount - 1) : 0.5;
      const targetHomeIdx =
        maxHomeTarget <= 0 ? 0 : Math.round(colFrac * maxHomeTarget);
      return {
        target: {
          zone: 'home',
          index: Math.max(0, Math.min(maxHomeTarget, targetHomeIdx)),
        },
      };
    }

    // Returning from empty installed drop zone back into Home Row
    return {
      target: {
        zone: 'home',
        index: Math.max(0, Math.min(maxHomeTarget, movingIndex)),
      },
    };
  }

  // dir === 'down'
  if (currentTarget.zone === 'installed') {
    if (installedCount <= 0) {
      return { target: { zone: 'installed', index: totalApps } };
    }
    return {
      target: {
        zone: 'installed',
        index: Math.min(totalApps - 1, currentTarget.index + cols),
      },
    };
  }

  // Crossing DOWN from Home Row into Installed
  if (fromInHome && safeHomeCount <= MIN_HOME_APP_COUNT) {
    return {
      target: currentTarget,
      blockedReason: 'min-one',
    };
  }

  if (installedCount <= 0) {
    return {
      target: { zone: 'installed', index: totalApps },
    };
  }

  const rowFrac =
    maxHomeTarget <= 0 ? 0.5 : Math.min(maxHomeTarget, currentTarget.index) / maxHomeTarget;
  const firstRowCount = Math.min(cols, installedCount);
  const installedOffset =
    firstRowCount <= 1 ? 0 : Math.round(rowFrac * (firstRowCount - 1));
  return {
    target: {
      zone: 'installed',
      index: Math.min(totalApps - 1, safeHomeCount + installedOffset),
    },
  };
}

export interface DrawerPlacementResult {
  nextApps: AppItem[];
  nextHomeCount: number;
  placedIndex: number;
  blockedReason: DrawerMoveBlockedReason;
}

export function applyDrawerPlacement(params: {
  apps: AppItem[];
  fromIndex: number;
  target: DrawerMoveTarget;
  homeCount: number;
  maxHomeApps: number;
}): DrawerPlacementResult {
  const { apps, fromIndex, target, homeCount, maxHomeApps } = params;
  if (apps.length === 0 || fromIndex < 0 || fromIndex >= apps.length) {
    return {
      nextApps: apps,
      nextHomeCount: homeCount,
      placedIndex: Math.max(0, fromIndex),
      blockedReason: null,
    };
  }

  const safeHomeCount = Math.max(
    MIN_HOME_APP_COUNT,
    Math.min(homeCount, apps.length)
  );
  const fromInHome = fromIndex < safeHomeCount;

  if (fromInHome && target.zone === 'home') {
    const insertAt = Math.max(0, Math.min(safeHomeCount - 1, target.index));
    if (insertAt === fromIndex) {
      return {
        nextApps: apps,
        nextHomeCount: safeHomeCount,
        placedIndex: fromIndex,
        blockedReason: null,
      };
    }
    const copy = [...apps];
    const [moved] = copy.splice(fromIndex, 1);
    copy.splice(insertAt, 0, moved);
    return {
      nextApps: copy,
      nextHomeCount: safeHomeCount,
      placedIndex: insertAt,
      blockedReason: null,
    };
  }

  if (!fromInHome && target.zone === 'installed') {
    const insertAt = Math.max(
      safeHomeCount,
      Math.min(apps.length - 1, target.index)
    );
    if (insertAt === fromIndex) {
      return {
        nextApps: apps,
        nextHomeCount: safeHomeCount,
        placedIndex: fromIndex,
        blockedReason: null,
      };
    }
    const copy = [...apps];
    const [moved] = copy.splice(fromIndex, 1);
    copy.splice(insertAt, 0, moved);
    return {
      nextApps: copy,
      nextHomeCount: safeHomeCount,
      placedIndex: insertAt,
      blockedReason: null,
    };
  }

  if (!fromInHome && target.zone === 'home') {
    if (safeHomeCount >= maxHomeApps) {
      return {
        nextApps: apps,
        nextHomeCount: safeHomeCount,
        placedIndex: fromIndex,
        blockedReason: 'row-full',
      };
    }
    const nextHomeCount = clampHomeAppCount(
      safeHomeCount + 1,
      maxHomeApps,
      apps.length
    );
    const insertAt = Math.max(0, Math.min(nextHomeCount - 1, target.index));
    const copy = [...apps];
    const [moved] = copy.splice(fromIndex, 1);
    copy.splice(insertAt, 0, moved);
    return {
      nextApps: copy,
      nextHomeCount,
      placedIndex: insertAt,
      blockedReason: null,
    };
  }

  // fromInHome && target.zone === 'installed'
  if (safeHomeCount <= MIN_HOME_APP_COUNT) {
    return {
      nextApps: apps,
      nextHomeCount: safeHomeCount,
      placedIndex: fromIndex,
      blockedReason: 'min-one',
    };
  }
  const nextHomeCount = safeHomeCount - 1;
  const copy = [...apps];
  const [moved] = copy.splice(fromIndex, 1);
  const insertAt = Math.max(
    nextHomeCount,
    Math.min(copy.length, target.index - 1)
  );
  copy.splice(insertAt, 0, moved);
  return {
    nextApps: copy,
    nextHomeCount,
    placedIndex: insertAt,
    blockedReason: null,
  };
}

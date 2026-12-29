import { WallpaperItem, WallpaperSourceId } from '../types/launcher';

export type ArchivePullSourceId =
  | 'wikimedia'
  | 'nasa'
  | 'cleveland'
  | 'polyhaven';

export interface WallpaperSourceMeta {
  id: WallpaperSourceId;
  label: string;
  shortLabel: string;
  pullable: boolean;
}

export const WALLPAPER_SOURCES: ReadonlyArray<WallpaperSourceMeta> = [
  { id: 'wikimedia', label: 'Wikimedia Commons', shortLabel: 'Wikimedia', pullable: true },
  { id: 'nasa', label: 'NASA Archive', shortLabel: 'NASA', pullable: true },
  { id: 'cleveland', label: 'Cleveland Museum', shortLabel: 'Cleveland Art', pullable: true },
  { id: 'artic', label: 'Art Institute of Chicago', shortLabel: 'Art Institute', pullable: false },
  { id: 'openverse', label: 'Openverse', shortLabel: 'Openverse', pullable: false },
  { id: 'polyhaven', label: 'Poly Haven', shortLabel: 'Poly Haven', pullable: true },
  { id: 'local', label: 'Local / Personal', shortLabel: 'Local', pullable: false },
  { id: 'custom-url', label: 'Custom URLs', shortLabel: 'Custom URLs', pullable: false },
  { id: 'other', label: 'Built-in / Other', shortLabel: 'Other', pullable: false },
];

export const WALLPAPER_SOURCE_MAP: Record<WallpaperSourceId, WallpaperSourceMeta> =
  WALLPAPER_SOURCES.reduce((acc, s) => {
    acc[s.id] = s;
    return acc;
  }, {} as Record<WallpaperSourceId, WallpaperSourceMeta>);

export function isArchivePullSource(
  sourceId: WallpaperSourceId | 'all' | undefined
): sourceId is ArchivePullSourceId {
  return (
    sourceId === 'wikimedia' ||
    sourceId === 'nasa' ||
    sourceId === 'cleveland' ||
    sourceId === 'polyhaven'
  );
}

export function getWallpaperSourceId(
  item: Pick<WallpaperItem, 'sourceType' | 'sourceUrl' | 'imageUrl' | 'creator' | 'id'>
): WallpaperSourceId {
  if (item.sourceType === 'local-album') return 'local';
  const combinedUrl = `${item.sourceUrl || ''} ${item.imageUrl || ''}`.toLowerCase();
  const creator = (item.creator || '').toLowerCase();
  const id = (item.id || '').toLowerCase();

  if (
    combinedUrl.includes('wikimedia.org') ||
    combinedUrl.includes('wikipedia.org') ||
    creator.includes('wikimedia') ||
    id.startsWith('wm-')
  ) {
    return 'wikimedia';
  }
  if (
    combinedUrl.includes('nasa.gov') ||
    creator.includes('nasa') ||
    id.startsWith('nasa-')
  ) {
    return 'nasa';
  }
  if (
    combinedUrl.includes('clevelandart.org') ||
    creator.includes('cleveland museum') ||
    id.startsWith('cma-')
  ) {
    return 'cleveland';
  }
  if (
    combinedUrl.includes('artic.edu') ||
    creator.includes('art institute of chicago') ||
    id.startsWith('aic-')
  ) {
    return 'artic';
  }
  if (
    combinedUrl.includes('polyhaven.com') ||
    creator.includes('poly haven') ||
    id.startsWith('ph-')
  ) {
    return 'polyhaven';
  }
  if (
    combinedUrl.includes('openverse.org') ||
    creator.includes('openverse') ||
    id.startsWith('ov-')
  ) {
    return 'openverse';
  }
  if (item.sourceType === 'custom-urls') return 'custom-url';
  return 'other';
}

export function getWallpaperSourceLabel(sourceId: WallpaperSourceId): string {
  return WALLPAPER_SOURCE_MAP[sourceId]?.label ?? 'Other';
}

export function getWallpaperSourceLabelForItem(
  item: Pick<WallpaperItem, 'sourceType' | 'sourceUrl' | 'imageUrl' | 'creator' | 'id'>
): string {
  return getWallpaperSourceLabel(getWallpaperSourceId(item));
}

function extractUrlFilenameStem(rawUrl: string): string {
  if (!rawUrl) return '';
  try {
    const cleaned = rawUrl.split('#')[0].split('?')[0];
    const parts = cleaned.split('/');
    const last = parts[parts.length - 1] || '';
    return decodeURIComponent(last);
  } catch {
    return '';
  }
}

export interface NormalizedNameKey {
  key: string;
  baseAlphaLength: number;
  hasNumberToken: boolean;
}

/**
 * Normalizes a wallpaper title or filename so variants that are identical except
 * for a number (e.g. "something (backplate 1)" and "something (backplate 2)",
 * "scene_01.jpg" and "scene_02.jpg", "photo-v1" and "photo-v2") collapse to the same key.
 */
export function normalizeSimilarFilename(raw: string): NormalizedNameKey | null {
  if (!raw || typeof raw !== 'string') return null;
  let text = raw.trim().toLowerCase();
  if (!text) return null;

  // Strip common image extensions & archive resize suffixes
  text = text.replace(/\.(?:jpe?g|png|webp|gif|bmp|tiff?|avif|hdr|exr)$/i, '');
  text = text.replace(/~(?:orig|large|medium|small|thumb)$/i, '');
  text = text.replace(/(?:[_-](?:8k|4k|2k|1k|hd|uhd|scaled|tonemapped|preview|thumb|large|medium|small))+$/i, '');
  text = text.replace(/^\d+px-/i, '');

  // Replace standalone/trailing numeric tokens (including Roman-style or zero-padded digits)
  let hasNumberToken = false;
  const replaced = text.replace(/\d+/g, () => {
    hasNumberToken = true;
    return '#';
  });

  // Normalize separators while keeping parentheses words meaningful and comparable
  const canonical = replaced
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .replace(/\s*-\s*/g, '-')
    .trim();

  // Measure non-numeric, non-punctuation character length to guard against generic collisions
  const baseAlpha = canonical.replace(/[^a-z]/g, '');
  if (baseAlpha.length < 6) {
    return null;
  }

  return {
    key: canonical,
    baseAlphaLength: baseAlpha.length,
    hasNumberToken,
  };
}

/**
 * Generates conservative duplicate match keys for an item from its title and URL filename.
 * Shorter stems (<10 alpha chars) are scoped to the same source to avoid unrelated collisions.
 */
export function getDuplicateMatchKeys(
  item: Pick<WallpaperItem, 'title' | 'imageUrl' | 'sourceUrl' | 'sourceType' | 'creator' | 'id'>
): string[] {
  const sourceId = getWallpaperSourceId(item);
  const candidates = [
    normalizeSimilarFilename(item.title || ''),
    normalizeSimilarFilename(extractUrlFilenameStem(item.imageUrl || '')),
  ];

  const keys = new Set<string>();
  for (const parsed of candidates) {
    if (!parsed) continue;
    if (parsed.hasNumberToken) {
      if (parsed.baseAlphaLength >= 10) {
        keys.add(`any:${parsed.key}`);
      } else {
        keys.add(`src:${sourceId}:${parsed.key}`);
      }
    } else if (parsed.baseAlphaLength >= 10) {
      // Exact same long title/filename stem within same source
      keys.add(`exact:${sourceId}:${parsed.key}`);
    }
  }
  return Array.from(keys);
}

export interface DuplicateWallpaperGroup {
  key: string;
  label: string;
  keepItem: WallpaperItem;
  items: WallpaperItem[];
}

/**
 * Groups existing curated items that share an identical normalized name/filename
 * pattern (differing only by a number, e.g. "(backplate 1)" vs "(backplate 2)").
 * Always chooses the protected/active/personal/earliest item as the recommended keep copy.
 */
export function findDuplicateWallpaperGroups(
  items: WallpaperItem[],
  protectedIds: Set<string>
): DuplicateWallpaperGroup[] {
  const parent = new Map<string, string>();
  const itemById = new Map<string, WallpaperItem>();
  const keyToItems = new Map<string, WallpaperItem[]>();

  const find = (id: string): string => {
    let cur = id;
    while (parent.get(cur) !== cur) {
      cur = parent.get(cur)!;
    }
    let x = id;
    while (parent.get(x) !== cur) {
      const next = parent.get(x)!;
      parent.set(x, cur);
      x = next;
    }
    return cur;
  };

  const union = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(rb, ra);
  };

  for (const item of items) {
    if (!item?.id) continue;
    itemById.set(item.id, item);
    parent.set(item.id, item.id);
    const keys = getDuplicateMatchKeys(item);
    for (const key of keys) {
      const list = keyToItems.get(key);
      if (list) {
        list.push(item);
        union(list[0].id, item.id);
      } else {
        keyToItems.set(key, [item]);
      }
    }
  }

  const clusters = new Map<string, WallpaperItem[]>();
  for (const item of items) {
    if (!item?.id) continue;
    const root = find(item.id);
    const list = clusters.get(root);
    if (list) {
      list.push(item);
    } else {
      clusters.set(root, [item]);
    }
  }

  const groups: DuplicateWallpaperGroup[] = [];
  for (const [root, cluster] of clusters.entries()) {
    if (cluster.length < 2) continue;

    // Prefer keeping protected/personal items first, then curated items with richer metadata
    const sorted = cluster.slice().sort((a, b) => {
      const aProt = protectedIds.has(a.id) || a.sourceType === 'local-album' ? 1 : 0;
      const bProt = protectedIds.has(b.id) || b.sourceType === 'local-album' ? 1 : 0;
      if (aProt !== bProt) return bProt - aProt;
      const aMeta = (a.description ? 1 : 0) + (a.locationLabel ? 1 : 0);
      const bMeta = (b.description ? 1 : 0) + (b.locationLabel ? 1 : 0);
      if (aMeta !== bMeta) return bMeta - aMeta;
      return a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: 'base' });
    });

    const keepItem = sorted[0];
    const displayLabel =
      normalizeSimilarFilename(keepItem.title)?.key.replace(/#/g, 'N') || keepItem.title;

    groups.push({
      key: root,
      label: displayLabel,
      keepItem,
      items: sorted,
    });
  }

  groups.sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));
  return groups;
}

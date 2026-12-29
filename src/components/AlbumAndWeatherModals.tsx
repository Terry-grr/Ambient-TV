import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Check,
  ChevronDown,
  Copy,
  Focus,
  FolderOpen,
  Image as ImageIcon,
  ImagePlus,
  Info,
  Link as LinkIcon,
  Lock,
  QrCode,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Tag,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import {
  CURATED_CATEGORIES,
  CURATED_CATEGORY_LABELS,
  WEATHER_TAG_LABELS,
  WEATHER_TAG_OPTIONS,
} from '../data/defaults';
import {
  AlbumBrowseFilter,
  CuratedCategory,
  SlideshowPoolKey,
  WallpaperItem,
  WallpaperSourceId,
  WeatherTag,
} from '../types/launcher';
import {
  getEffectiveWeatherTags,
  toggleItemWeatherTag,
} from '../services/wallpaperCatalogService';
import {
  SEARCH_ARCHIVE_SOURCES,
  SearchArchiveName,
  SearchImageResult,
  searchWidescreenPublicImages,
} from '../services/imageSearchService';
import {
  clearSavedDirectoryHandle,
  collectFolderEntriesFromHandle,
  ensureDirectoryReadPermission,
  FolderSyncEntry,
  FolderSyncProgress,
  FolderSyncResult,
  getAlbumPoolKey,
  importOrSyncLocalFolder,
  loadSavedDirectoryHandleInfo,
  LocalAlbumUploadMeta,
  LocalPhotoExtraMeta,
  normalizeAlbumName,
  pickLocalDirectoryHandle,
  resolveWallpaperThumbnailUrl,
  sanitizeWallpaperText,
  subscribeLocalPhotos,
  subscribePolyHavenCrops,
  supportsDirectoryPicker,
  syncExistingLocalPhotosMetadata,
} from '../utils/albumStorage';
import {
  formatCoordinatePairInput,
  parseCoordinatePairInput,
  suggestPhotoTitleAndLocation,
  SuggestPhotoNameTone,
} from '../utils/photoMetadata';
import {
  armTextInputBorderOnly,
  isActivelyEditingTextElement,
  isTextInputElement,
} from '../utils/tvTextInput';
import { isSafeHttpUrl } from '../utils/urlValidation';
import { resolveScaledRuntimeProfile } from '../utils/deviceTier';
import {
  recordDiagnosticEvent,
  setDiagnosticAlbumTab,
} from '../services/diagnosticsLog';
import { BlurryReviewModal } from './BlurryReviewModal';
import { DuplicateReviewModal } from './DuplicateReviewModal';
import { QrDetailModal } from './QrDetailModal';
import { QrImageSearchModal } from './QrImageSearchModal';
import { QrManageLibraryModal } from './QrManageLibraryModal';
import { QrManageSessionController } from '../hooks/useQrManageSession';
import {
  BlurryWallpaperCandidate,
  dismissSharpnessScanBanner,
  markSharpnessScanCompleted,
  readSharpnessScanState,
  scanWallpapersSharpness,
  setSharpnessScanLevel,
  SHARPNESS_LEVELS,
  SHARPNESS_PRESET_MAP,
  SharpnessLevel,
  SharpnessScanState,
} from '../utils/imageSharpness';
import {
  ArchivePullSourceId,
  DuplicateWallpaperGroup,
  findDuplicateWallpaperGroups,
  getWallpaperSourceId,
  isArchivePullSource,
  WALLPAPER_SOURCES,
  WALLPAPER_SOURCE_MAP,
} from '../utils/wallpaperSource';
import {
  isExplicitOrUnsafeCandidate,
  isSearchQueryBlocked,
} from '../utils/contentSafetyFilter';
import { Capacitor } from '@capacitor/core';
import { QrPasteModal } from './QrPasteModal';
import { QrPhotoUploadModal } from './QrPhotoUploadModal';
import {
  ConfirmPhotoDetailsHandle,
  ConfirmPhotoDetailsModal,
} from './ConfirmPhotoDetailsModal';
import { isNativeAndroidPlatform } from '../services/nativeApps';
import {
  clearAndroidSavedLocalFolder,
  consumeAndroidQrUploadedFile,
  getAndroidSavedLocalFolderInfo,
  pickAndroidLocalFolder,
  QrLocalFolderEntry,
  syncAndroidLocalFolder,
} from '../services/systemSettings';

export { QrDetailModal, QrManageLibraryModal };

export interface AlbumPickerHandle {
  moveFocus: (dir: 'up' | 'down' | 'left' | 'right') => boolean;
  activateFocused: () => boolean;
}

interface AlbumPickerModalProps {
  curatedWallpapers: WallpaperItem[];
  localWallpapers: WallpaperItem[];
  customUrlWallpapers: WallpaperItem[];
  activeWallpaperId: string;
  activeWeatherTag: WeatherTag | null;
  weatherTagsMap: Record<string, WeatherTag[]>;
  activePoolCount: number;
  refreshingCatalog: boolean;
  removedCuratedCount: number;
  restorableWallpapers: WallpaperItem[];
  lockedWallpaperIds: string[];
  isNativeAndroid?: boolean;
  onToggleImageWeatherTag: (wallpaperId: string, tag: WeatherTag) => void;
  onToggleLockWallpaper: (id: string) => void;
  onPurgeOldestWallpapers: (category?: CuratedCategory) => void;
  onRefreshCatalog: (
    category?: CuratedCategory,
    source?: ArchivePullSourceId
  ) => Promise<{
    addedCount: number;
    skippedBlurryCount: number;
    skippedDuplicateCount: number;
    uncheckedCount: number;
  } | void>;
  onRestoreSelectedWallpapers: (ids: string[]) => void;
  onClearUntickedRestorable: (untickedIds: string[]) => void;
  onSelectWallpaper: (wallpaperId: string) => void;
  onUploadFiles: (files: FileList | File[], meta?: LocalAlbumUploadMeta) => Promise<WallpaperItem[]>;
  onFolderSyncComplete: (result: FolderSyncResult) => void;
  onDeleteLocalPhoto: (id: string) => Promise<void>;
  onHideCuratedWallpaper: (id: string) => void;
  onHideCuratedWallpapersBatch?: (ids: string[]) => void;
  onClearLocalAlbum: () => Promise<void>;
  onAddCustomUrl: (url: string, title: string, creator: string, album?: string) => void;
  onAddCustomUrlBatch: (
    items: Array<{
      url: string;
      sourceUrl?: string;
      title: string;
      creator: string;
      licenseLabel?: string;
      description?: string;
      latitude?: number;
      longitude?: number;
      takenAt?: string;
    }>,
    album?: string,
    weatherTags?: WeatherTag[]
  ) => void;
  onRemoveCustomUrl: (id: string) => void;
  onUpdateWallpaperMeta: (
    wallpaperId: string,
    title: string,
    creator: string,
    album?: string,
    extra?: LocalPhotoExtraMeta
  ) => void;
  qrManageSession: QrManageSessionController;
  initialEditItemId?: string;
  closeAfterTagEditor?: boolean;
  onClose: () => void;
}

type AlbumSectionTab = 'images' | 'sources' | 'search';

type AlbumCardActionKey = 'select' | 'lock' | 'edit' | 'delete' | 'restore' | 'purge';

interface AlbumGridCardProps {
  item: WallpaperItem;
  isFocused: boolean;
  isSelected: boolean;
  isEditing: boolean;
  isActionOpen: boolean;
  isLocked: boolean;
  isBroken: boolean;
  isDeletedView?: boolean;
  actionFocusKey: AlbumCardActionKey;
  resolvedCardUrl: string;
  tagsText: string;
  setCardRef: (el: HTMLElement | null) => void;
  setActionRef: (key: AlbumCardActionKey, el: HTMLButtonElement | null) => void;
  onFocusCard: (itemId: string) => void;
  onOpenActions: (itemId: string) => void;
  onSetActionFocus: (key: AlbumCardActionKey) => void;
  onSelectWallpaper: (itemId: string) => void;
  onCloseActionsAndFocusCard: (itemId: string) => void;
  onToggleLockWallpaper: (itemId: string) => void;
  onOpenTagEditor: (item: WallpaperItem) => void;
  onDeleteCard: (item: WallpaperItem) => void;
  onRestoreCard?: (item: WallpaperItem) => void;
  onPurgeCard?: (item: WallpaperItem) => void;
  onBrokenCard: (itemId: string) => void;
}

const AlbumGridCard = React.memo<AlbumGridCardProps>(
  ({
    item,
    isFocused,
    isSelected,
    isEditing,
    isActionOpen,
    isLocked,
    isBroken,
    isDeletedView = false,
    actionFocusKey,
    resolvedCardUrl,
    tagsText,
    setCardRef,
    setActionRef,
    onFocusCard,
    onOpenActions,
    onSetActionFocus,
    onSelectWallpaper,
    onCloseActionsAndFocusCard,
    onToggleLockWallpaper,
    onOpenTagEditor,
    onDeleteCard,
    onRestoreCard,
    onPurgeCard,
    onBrokenCard,
  }) => {
    const categoryText =
      item.sourceType === 'curated' && item.category
        ? CURATED_CATEGORY_LABELS[item.category]
        : item.sourceType === 'local-album'
        ? 'Local Album'
        : 'Image URL';

    return (
      <div
        className={`group relative rounded-2xl border transition-colors focus-within:border-white focus-within:ring-2 focus-within:ring-white/80 ${
          isSelected
            ? 'border-white/65 ring-1 ring-white/35'
            : isEditing || isActionOpen
            ? 'border-white/75'
            : 'border-white/15 hover:border-white/35'
        }`}
      >
        <button
          ref={setCardRef}
          type="button"
          data-album-card={item.id}
          data-tv-focus={isFocused ? 'true' : undefined}
          tabIndex={isActionOpen ? -1 : 0}
          onFocus={() => onFocusCard(item.id)}
          onClick={() => onOpenActions(item.id)}
          aria-label={`${item.title}. ${isSelected ? 'Currently active. ' : ''}Press OK for options`}
          className="block w-full overflow-hidden rounded-2xl text-left"
        >
          <div className="relative aspect-video w-full overflow-hidden bg-black/50">
            {isBroken ? (
              <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-gradient-to-br from-[#161c28] to-[#0a0d13] p-3 text-center text-white/55">
                <ImageIcon size={20} />
                <span className="line-clamp-1 text-[11px]">{item.title}</span>
              </div>
            ) : resolvedCardUrl ? (
              <img
                src={resolvedCardUrl}
                alt={item.title}
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                onError={() => onBrokenCard(item.id)}
                style={
                  item.cropScale
                    ? { transform: `scale(${item.cropScale})` }
                    : undefined
                }
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="h-full w-full bg-gradient-to-br from-[#141925] to-[#0a0d13]" />
            )}

            {isSelected && (
              <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-lg bg-white px-2 py-0.5 text-[10px] font-semibold text-[#07080A] shadow">
                <Check size={11} strokeWidth={3} />
                Active
              </span>
            )}

            {isLocked && (
              <span className="absolute top-2 right-2 inline-flex items-center gap-1 rounded-lg bg-amber-500/90 px-2 py-0.5 text-[10px] font-semibold text-black shadow">
                <Lock size={10} strokeWidth={2.5} />
                Locked
              </span>
            )}
          </div>
          <div className="bg-black/65 px-2.5 py-1.5">
            <p className="truncate text-xs font-medium text-white sm:text-sm">
              {item.title}
            </p>
            <p className="truncate text-[11px] text-white/60">
              {categoryText}
              {item.album ? ` · ${item.album}` : ''} · {item.creator}
            </p>
            <p className="truncate text-[11px] text-white/45">
              Weather: {tagsText}
            </p>
          </div>
        </button>

        {isActionOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Actions for ${item.title}`}
            data-react-focus-managed="true"
            className="absolute inset-0 z-10 flex flex-col justify-center gap-1 overflow-hidden rounded-2xl bg-[#090C13]/94 p-2"
          >
            {isDeletedView ? (
              <>
                <button
                  ref={(el) => setActionRef('restore', el)}
                  type="button"
                  data-autofocus="true"
                  data-tv-focus={actionFocusKey === 'restore' ? 'true' : undefined}
                  onFocus={() => onSetActionFocus('restore')}
                  onClick={() => onRestoreCard?.(item)}
                  className="flex min-h-[34px] w-full items-center justify-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/20 px-2.5 text-xs font-semibold text-emerald-100 transition-colors hover:bg-emerald-500/30"
                >
                  <RotateCcw size={13} />
                  <span>Restore</span>
                </button>
                <button
                  ref={(el) => setActionRef('purge', el)}
                  type="button"
                  data-tv-focus={actionFocusKey === 'purge' ? 'true' : undefined}
                  onFocus={() => onSetActionFocus('purge')}
                  onClick={() => onPurgeCard?.(item)}
                  className="flex min-h-[34px] w-full items-center justify-center gap-1.5 rounded-xl border border-red-400/35 bg-red-500/20 px-2.5 text-xs font-semibold text-red-100 transition-colors hover:bg-red-500/35"
                >
                  <Trash2 size={13} />
                  <span>Purge</span>
                </button>
              </>
            ) : (
              <>
                <button
                  ref={(el) => setActionRef('select', el)}
                  type="button"
                  data-autofocus="true"
                  data-tv-focus={actionFocusKey === 'select' ? 'true' : undefined}
                  onFocus={() => onSetActionFocus('select')}
                  onClick={() => {
                    onSelectWallpaper(item.id);
                    onCloseActionsAndFocusCard(item.id);
                  }}
                  className={`flex min-h-[30px] w-full items-center justify-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold transition-colors ${
                    isSelected
                      ? 'bg-white text-[#07080A]'
                      : 'border border-white/20 bg-white/12 text-white hover:bg-white/20'
                  }`}
                >
                  <Check size={13} />
                  <span>{isSelected ? 'Active' : 'Set Background'}</span>
                </button>

                {item.sourceType === 'curated' && (
                  <button
                    ref={(el) => setActionRef('lock', el)}
                    type="button"
                    data-tv-focus={actionFocusKey === 'lock' ? 'true' : undefined}
                    onFocus={() => onSetActionFocus('lock')}
                    onClick={() => onToggleLockWallpaper(item.id)}
                    className={`flex min-h-[30px] w-full items-center justify-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium transition-colors ${
                      isLocked
                        ? 'border-amber-400/40 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
                        : 'border-white/20 bg-white/10 text-white hover:bg-white/20'
                    }`}
                  >
                    {isLocked ? (
                      <>
                        <Lock size={13} className="text-amber-300" />
                        <span>Locked / Kept</span>
                      </>
                    ) : (
                      <>
                        <Unlock size={13} />
                        <span>Lock / Keep</span>
                      </>
                    )}
                  </button>
                )}

                <button
                  ref={(el) => setActionRef('edit', el)}
                  type="button"
                  data-tv-focus={actionFocusKey === 'edit' ? 'true' : undefined}
                  onFocus={() => onSetActionFocus('edit')}
                  onClick={() => onOpenTagEditor(item)}
                  className="flex min-h-[30px] w-full items-center justify-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-2.5 text-xs font-medium text-white hover:bg-white/20"
                >
                  <Tag size={13} />
                  <span>Edit Tags</span>
                </button>

                <button
                  ref={(el) => setActionRef('delete', el)}
                  type="button"
                  data-tv-focus={actionFocusKey === 'delete' ? 'true' : undefined}
                  onFocus={() => onSetActionFocus('delete')}
                  onClick={() => onDeleteCard(item)}
                  className="flex min-h-[30px] w-full items-center justify-center gap-1.5 rounded-xl border border-red-400/30 bg-red-500/20 px-2.5 text-xs font-medium text-red-100 hover:bg-red-500/35"
                >
                  <Trash2 size={13} />
                  <span>Delete</span>
                </button>
              </>
            )}
          </div>
        )}
      </div>
    );
  }
);
AlbumGridCard.displayName = 'AlbumGridCard';

interface SearchGridCardProps {
  item: SearchImageResult;
  ticked: boolean;
  isFocused: boolean;
  activeSrc: string;
  useFallbackSrc: boolean;
  canFallbackToFull: boolean;
  isBroken: boolean;
  setCardRef: (el: HTMLElement | null) => void;
  onFocusCard: (itemId: string) => void;
  onToggleCard: (itemId: string) => void;
  onFallbackOrBroken: (itemId: string, tryFallback: boolean) => void;
}

const SearchGridCard = React.memo<SearchGridCardProps>(
  ({
    item,
    ticked,
    isFocused,
    activeSrc,
    useFallbackSrc,
    canFallbackToFull,
    isBroken,
    setCardRef,
    onFocusCard,
    onToggleCard,
    onFallbackOrBroken,
  }) => {
    return (
      <button
        ref={setCardRef}
        type="button"
        data-tv-focus={isFocused ? 'true' : undefined}
        onFocus={() => onFocusCard(item.id)}
        onClick={() => onToggleCard(item.id)}
        aria-pressed={ticked}
        aria-label={`${ticked ? 'Uncheck' : 'Check'} ${item.title}`}
        className={`group relative overflow-hidden rounded-2xl border text-left transition-colors ${
          ticked
            ? 'border-white bg-white/10 ring-1 ring-white/50'
            : 'border-white/12 bg-black/35 hover:border-white/30'
        }`}
      >
        <div className="relative aspect-video w-full overflow-hidden bg-gradient-to-br from-[#131926] to-[#080A0F]">
          {!isBroken && activeSrc ? (
            <img
              src={activeSrc}
              alt={item.title}
              referrerPolicy="no-referrer"
              loading="lazy"
              decoding="async"
              onError={() => onFallbackOrBroken(item.id, !useFallbackSrc && canFallbackToFull)}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-white/40">
              <ImageIcon size={24} />
            </div>
          )}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-transparent" />
          <span
            aria-hidden="true"
            className={`absolute top-2.5 right-2.5 flex h-6 w-6 items-center justify-center rounded-lg border transition-colors ${
              ticked
                ? 'border-white bg-white text-[#07080A]'
                : 'border-white/60 bg-black/55 text-transparent'
            }`}
          >
            <Check size={14} strokeWidth={2.75} />
          </span>
        </div>
        <div className="px-2.5 py-1.5">
          <div className="truncate text-xs font-medium text-white">{item.title}</div>
          <div className="mt-0.5 truncate tabular-nums text-[11px] text-white/60">
            {item.creator} · {item.width}×{item.height} · {item.licenseLabel} · {item.sourceName}
          </div>
        </div>
      </button>
    );
  }
);
SearchGridCard.displayName = 'SearchGridCard';

export const AlbumPickerModal = forwardRef<
  AlbumPickerHandle,
  AlbumPickerModalProps
>(
  (
    {
      curatedWallpapers,
      localWallpapers,
      customUrlWallpapers,
      activeWallpaperId,
      activeWeatherTag,
      weatherTagsMap,
      activePoolCount,
      refreshingCatalog,
      restorableWallpapers,
      lockedWallpaperIds,
      isNativeAndroid = false,
      onToggleImageWeatherTag,
      onToggleLockWallpaper,
      onPurgeOldestWallpapers,
      onRefreshCatalog,
      onRestoreSelectedWallpapers,
      onClearUntickedRestorable,
      onSelectWallpaper,
      onUploadFiles,
      onFolderSyncComplete,
      onDeleteLocalPhoto,
      onHideCuratedWallpaper,
      onHideCuratedWallpapersBatch,
      onClearLocalAlbum,
      onAddCustomUrl,
      onAddCustomUrlBatch,
      onRemoveCustomUrl,
      onUpdateWallpaperMeta,
      qrManageSession,
      initialEditItemId,
      closeAfterTagEditor = false,
      onClose,
    },
    ref
  ) => {
    const folderInputRef = useRef<HTMLInputElement | null>(null);
    const multiPhotoInputRef = useRef<HTMLInputElement | null>(null);
    const categoryBtnRef = useRef<HTMLButtonElement | null>(null);
    const weatherBtnRef = useRef<HTMLButtonElement | null>(null);
    const imageSourceBtnRef = useRef<HTMLButtonElement | null>(null);
    const sourceFilterBtnRef = useRef<HTMLButtonElement | null>(null);
    const bodyRef = useRef<HTMLDivElement | null>(null);
    const controlRefs = useRef<Record<string, HTMLElement | null>>({});
    const setControlRef = useCallback(
      (id: string) => (el: HTMLElement | null) => {
        controlRefs.current[id] = el;
      },
      []
    );

    const [, setCropRevision] = useState(0);
    useEffect(() => {
      const unsubCrops = subscribePolyHavenCrops(() => {
        setCropRevision((n) => n + 1);
      });
      const unsubLocal = subscribeLocalPhotos(() => {
        setCropRevision((n) => n + 1);
      });
      return () => {
        unsubCrops();
        unsubLocal();
      };
    }, []);

    const [sectionTab, setSectionTab] = useState<AlbumSectionTab>('images');
    useEffect(() => {
      setDiagnosticAlbumTab(sectionTab);
      recordDiagnosticEvent('info', 'ui', 'album_tab', { tab: sectionTab });
      return () => {
        setDiagnosticAlbumTab('none');
      };
    }, [sectionTab]);
    const [focusedId, setFocusedId] = useState<string>('ap-tab-images');
    const focusedIdRef = useRef<string>('ap-tab-images');
    focusedIdRef.current = focusedId;
    const lastScrolledFocusRef = useRef<{ tab: AlbumSectionTab; id: string } | null>(null);
    const preserveScrollTopRef = useRef<number | null>(null);
    const selectedSearchCountRef = useRef(0);
    const setFocus = useCallback((nextId: string) => {
      focusedIdRef.current = nextId;
      setFocusedId(nextId);
    }, []);

    const [browseFilter, setBrowseFilter] = useState<AlbumBrowseFilter>('all');
    const [weatherFilter, setWeatherFilter] = useState<'all' | 'matches-now' | WeatherTag>('all');
    const [imageSourceFilter, setImageSourceFilter] = useState<'all' | WallpaperSourceId>('all');
    const [openFilterMenu, setOpenFilterMenu] = useState<
      'category' | 'weather' | 'imageSource' | 'sources' | null
    >(null);
    const [filterMenuFocusedId, setFilterMenuFocusedId] = useState<string | null>(null);
    const filterMenuFocusedIdRef = useRef<string | null>(null);
    filterMenuFocusedIdRef.current = filterMenuFocusedId;
    const setFilterMenuFocus = useCallback((nextId: string | null) => {
      filterMenuFocusedIdRef.current = nextId;
      setFilterMenuFocusedId(nextId);
    }, []);
    const filterMenuControlRefs = useRef<Record<string, HTMLElement | null>>({});
    const setFilterMenuControlRef = useCallback(
      (id: string) => (el: HTMLElement | null) => {
        filterMenuControlRefs.current[id] = el;
      },
      []
    );
    const [actionCardId, setActionCardId] = useState<string | null>(null);
    const [actionFocusKey, setActionFocusKey] = useState<AlbumCardActionKey>('select');
    const actionFocusKeyRef = useRef<AlbumCardActionKey>('select');
    const setActionFocus = useCallback((next: AlbumCardActionKey) => {
      actionFocusKeyRef.current = next;
      setActionFocusKey(next);
    }, []);
    const actionControlRefs = useRef<Record<string, HTMLButtonElement | null>>({});
    const [editingTagsId, setEditingTagsId] = useState<string | null>(null);
    const [editTitle, setEditTitle] = useState('');
    const [editCreator, setEditCreator] = useState('');
    const [editAlbum, setEditAlbum] = useState('');
    const [editDescription, setEditDescription] = useState('');
    const [editLocationLabel, setEditLocationLabel] = useState('');
    const [editCoords, setEditCoords] = useState('');
    const [editCoordsError, setEditCoordsError] = useState<string | null>(null);
    const [suggestingEditName, setSuggestingEditName] = useState(false);
    const [editSuggestHint, setEditSuggestHint] = useState<{
      text: string;
      tone: SuggestPhotoNameTone;
    } | null>(null);
    const editLocationLabelRef = useRef('');
    const editingTagsIdRef = useRef<string | null>(null);
    const editSuggestAbortRef = useRef<AbortController | null>(null);
    editLocationLabelRef.current = editLocationLabel;
    editingTagsIdRef.current = editingTagsId;
    useEffect(() => {
      return () => {
        editSuggestAbortRef.current?.abort();
      };
    }, []);
    const [confirmQueue, setConfirmQueue] = useState<WallpaperItem[]>([]);
    const [brokenIds, setBrokenIds] = useState<Record<string, boolean>>({});
    const [gridCols, setGridCols] = useState<number>(() =>
      typeof window !== 'undefined' && window.innerWidth >= 640 ? 3 : 2
    );
    const [imagesScrollRow, setImagesScrollRow] = useState(0);
    const [searchScrollRow, setSearchScrollRow] = useState(0);
    const [measuredRowHeight, setMeasuredRowHeight] = useState(244);
    const preferFocusWindowRef = useRef(true);
    const imagesGridTopRef = useRef<HTMLDivElement | null>(null);
    const searchGridTopRef = useRef<HTMLDivElement | null>(null);
    const sampleGridRowRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
      if (typeof window === 'undefined') return;
      const onResize = () => {
        const nextCols = window.innerWidth >= 640 ? 3 : 2;
        setGridCols((prev) => (prev === nextCols ? prev : nextCols));
      };
      window.addEventListener('resize', onResize);
      return () => window.removeEventListener('resize', onResize);
    }, []);
    const [localAlbumInput, setLocalAlbumInput] = useState('');
    const [urlInput, setUrlInput] = useState('');
    const [titleInput, setTitleInput] = useState('');
    const [creatorInput, setCreatorInput] = useState('');
    const [urlAlbumInput, setUrlAlbumInput] = useState('');
    const [urlError, setUrlError] = useState<string | null>(null);
    const [urlPasteNotice, setUrlPasteNotice] = useState<string | null>(null);
    const [showUrlQrModal, setShowUrlQrModal] = useState(false);
    const [showPhotoQrModal, setShowPhotoQrModal] = useState(false);
    const [showSearchQrModal, setShowSearchQrModal] = useState(false);
    const [showManageQrModal, setShowManageQrModal] = useState(false);
    const [confirmingPurgeAll, setConfirmingPurgeAll] = useState(false);
    const purgeAllCancelRef = useRef<HTMLButtonElement | null>(null);
    const [scanState, setScanState] = useState<SharpnessScanState>(() =>
      readSharpnessScanState()
    );
    const [scanningSharpness, setScanningSharpness] = useState(false);
    const [scanProgress, setScanProgress] = useState<{
      checked: number;
      total: number;
      blurry: number;
    } | null>(null);
    const [sharpnessNotice, setSharpnessNotice] = useState<string | null>(null);
    const [blurryCandidates, setBlurryCandidates] = useState<
      BlurryWallpaperCandidate[] | null
    >(null);
    const [duplicateGroups, setDuplicateGroups] = useState<
      DuplicateWallpaperGroup[] | null
    >(null);
    const scanAbortRef = useRef<AbortController | null>(null);
    const sharpnessBtnRef = useRef<HTMLButtonElement | null>(null);
    const duplicatesBtnRef = useRef<HTMLButtonElement | null>(null);
    useEffect(() => {
      return () => {
        scanAbortRef.current?.abort();
        scanAbortRef.current = null;
      };
    }, []);
    const [photoQrNotice, setPhotoQrNotice] = useState<string | null>(null);
    const [uploading, setUploading] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');
    const [activeSearchQuery, setActiveSearchQuery] = useState('');
    const [selectedSearchSources, setSelectedSearchSources] = useState<SearchArchiveName[]>(
      () => SEARCH_ARCHIVE_SOURCES.map((s) => s.id)
    );
    const [activeSearchSources, setActiveSearchSources] = useState<SearchArchiveName[]>(
      () => SEARCH_ARCHIVE_SOURCES.map((s) => s.id)
    );
    const [searchAlbumInput, setSearchAlbumInput] = useState('');
    const [searchingImages, setSearchingImages] = useState(false);
    const [searchingMore, setSearchingMore] = useState(false);
    const [searchPage, setSearchPage] = useState(1);
    const [hasMoreSearchResults, setHasMoreSearchResults] = useState(false);
    const [searchError, setSearchError] = useState<string | null>(null);
    const [searchInfoNotice, setSearchInfoNotice] = useState<string | null>(null);
    const [searchResults, setSearchResults] = useState<SearchImageResult[]>([]);
    const searchResultsRef = useRef<SearchImageResult[]>([]);
    searchResultsRef.current = searchResults;
    const [selectedSearchIds, setSelectedSearchIds] = useState<Record<string, boolean>>({});
    const [fallbackPreviewIds, setFallbackPreviewIds] = useState<Record<string, boolean>>({});
    const [brokenSearchIds, setBrokenSearchIds] = useState<Record<string, boolean>>({});
    const [searchWeatherTags, setSearchWeatherTags] = useState<WeatherTag[]>(['none']);
    const customUrlAddBtnRef = useRef<HTMLButtonElement | null>(null);
    const customUrlQrBtnRef = useRef<HTMLButtonElement | null>(null);
    const localPhotoQrBtnRef = useRef<HTMLButtonElement | null>(null);
  const confirmPhotoModalRef = useRef<ConfirmPhotoDetailsHandle | null>(null);
    const searchQrBtnRef = useRef<HTMLButtonElement | null>(null);
    const managePhoneQrBtnRef = useRef<HTMLButtonElement | null>(null);
    const searchTokenRef = useRef(0);
    const searchAbortRef = useRef<AbortController | null>(null);
    useEffect(() => {
      return () => {
        searchAbortRef.current?.abort();
        searchAbortRef.current = null;
      };
    }, []);

    const focusCardById = useCallback(
      (cardId: string) => {
        preferFocusWindowRef.current = true;
        setFocus(`ap-card-${cardId}`);
      },
      [setFocus]
    );

  const IMPORT_META_PREF_KEY = 'ambient_tv_import_photo_metadata_v1';
  const [importMetadataEnabled, setImportMetadataEnabled] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(IMPORT_META_PREF_KEY);
      if (saved === 'false') return false;
      return true;
    } catch {
      return true;
    }
  });
  const [savedSyncFolderName, setSavedSyncFolderName] = useState<string | null>(null);
  const [folderSyncProgress, setFolderSyncProgress] = useState<FolderSyncProgress | null>(null);
  const [folderSyncNotice, setFolderSyncNotice] = useState<string | null>(null);
  const [folderSyncError, setFolderSyncError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (isNativeAndroidPlatform()) {
      void getAndroidSavedLocalFolderInfo().then((info) => {
        if (active && info?.folderName) {
          setSavedSyncFolderName(info.folderName);
        }
      });
    } else {
      void loadSavedDirectoryHandleInfo().then((info) => {
        if (active && info?.name) {
          setSavedSyncFolderName(info.name);
        }
      });
    }
    const handlePickerError = (ev: Event) => {
      const detail = (ev as CustomEvent<string>).detail;
      if (typeof detail === 'string' && detail.trim()) {
        setFolderSyncError(detail.trim());
      }
    };
    window.addEventListener('tv-file-picker-error', handlePickerError);
    return () => {
      active = false;
      window.removeEventListener('tv-file-picker-error', handlePickerError);
    };
  }, []);

  const TITLE_FROM_LOC_DATE_PREF_KEY = 'ambient_tv_title_from_location_date_v1';
  const [titleFromLocationDateEnabled, setTitleFromLocationDateEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem(TITLE_FROM_LOC_DATE_PREF_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const toggleImportMetadata = () => {
    setImportMetadataEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(IMPORT_META_PREF_KEY, String(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const toggleTitleFromLocationDate = () => {
    setTitleFromLocationDateEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(TITLE_FROM_LOC_DATE_PREF_KEY, String(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const formatSyncSummary = (res: FolderSyncResult): string => {
    const parts: string[] = [];
    if (res.addedItems.length > 0) parts.push(`${res.addedItems.length} added`);
    if (res.updatedItems.length > 0) parts.push(`${res.updatedItems.length} updated`);
    if ((res.geocodeFoundCount ?? 0) > 0) parts.push(`${res.geocodeFoundCount} locations found`);
    if ((res.noGpsCount ?? 0) > 0) parts.push(`${res.noGpsCount} no GPS`);
    if ((res.overriddenCount ?? 0) > 0) parts.push(`${res.overriddenCount} locked`);
    if ((res.geocodeFailedCount ?? 0) > 0) parts.push(`${res.geocodeFailedCount} lookup failed`);
    if (res.skippedCount > 0) parts.push(`${res.skippedCount} skipped`);
    if (res.backfilledCount > 0) parts.push(`${res.backfilledCount} indexed`);
    if (res.errorCount > 0) parts.push(`${res.errorCount} failed`);
    return `${res.folderName}: ${parts.length > 0 ? parts.join(' · ') : 'Up to date'}.`;
  };

  const runFolderSyncFromEntries = async (
    source: FileList | File[] | FolderSyncEntry[],
    rootFolderName?: string
  ) => {
    setUploading(true);
    setFolderSyncError(null);
    setFolderSyncNotice(null);
    setFolderSyncProgress({
      current: 0,
      total: Array.isArray(source) ? source.length : source.length,
      added: 0,
      moved: 0,
      skipped: 0,
      errors: 0,
      phase: 'scan',
    });
    try {
      const res = await importOrSyncLocalFolder(source, {
        extractMetadata: importMetadataEnabled,
        titleFromLocationDate: titleFromLocationDateEnabled,
        rootFolderName,
        onProgress: (p) => setFolderSyncProgress(p),
      });
      onFolderSyncComplete(res);
      setFolderSyncNotice(formatSyncSummary(res));
      if (res.addedItems.length > 0) {
        setConfirmQueue(res.addedItems);
      }
    } catch {
      setFolderSyncError('Could not read all files from that folder. Please try again.');
    } finally {
      setFolderSyncProgress(null);
      setUploading(false);
    }
  };

  const importNativeFolderEntries = async (
    entries: QrLocalFolderEntry[],
    folderName: string,
    nativeErrorCount = 0
  ) => {
    const fileEntries: FolderSyncEntry[] = [];
    let readErrors = nativeErrorCount;
    try {
      for (const entry of entries) {
        try {
          const url = Capacitor.convertFileSrc(entry.filePath);
          const response = await fetch(url);
          if (!response.ok) {
            readErrors++;
            continue;
          }
          const blob = await response.blob();
          const file = new File([blob], entry.fileName, {
            type: entry.mimeType || blob.type || 'application/octet-stream',
          });
          fileEntries.push({
            file,
            relativePath: entry.relativePath || `${folderName}/${entry.fileName}`,
          });
        } catch {
          readErrors++;
        } finally {
          void consumeAndroidQrUploadedFile(entry.filePath);
        }
      }
    } finally {
      // Ensure cleanup runs per entry above
    }

    if (fileEntries.length === 0) {
      setUploading(false);
      if (readErrors > 0) {
        setFolderSyncError(`Could not read ${readErrors} image file(s) from "${folderName}".`);
      } else {
        setFolderSyncNotice(`No supported images found in "${folderName}".`);
      }
      return;
    }

    await runFolderSyncFromEntries(fileEntries, folderName);
    if (readErrors > 0) {
      setFolderSyncError(`${readErrors} file(s) in "${folderName}" could not be read and were skipped.`);
    }
  };

  const triggerWebFolderInputFallback = () => {
    const probe = document.createElement('input');
    const supportsWebkitDir = 'webkitdirectory' in probe;
    if (!supportsWebkitDir) {
      setFolderSyncError(
        'Folder picking is not supported in this browser. Use Select Photos or Phone QR instead.'
      );
      return;
    }
    folderInputRef.current?.click();
  };

  const handleSelectFolderClick = async () => {
    setFolderSyncError(null);
    setFolderSyncNotice(null);
    if (isNativeAndroidPlatform()) {
      setUploading(true);
      try {
        const res = await pickAndroidLocalFolder();
        if (!res.supported) {
          setUploading(false);
          setFolderSyncError(
            res.error ||
              'No folder picker app found on this TV. Install a file manager, or use Select Photos / Phone QR.'
          );
          return;
        }
        if (res.cancelled) {
          setUploading(false);
          return;
        }
        const folderName = res.folderName || 'Selected Folder';
        if (!res.usedFileFallback) {
          setSavedSyncFolderName(folderName);
        }
        if (res.entries.length === 0) {
          setUploading(false);
          if (res.error) {
            setFolderSyncError(res.error);
          } else {
            setFolderSyncNotice(`No supported images found in "${folderName}".`);
          }
          return;
        }
        await importNativeFolderEntries(res.entries, folderName, res.errorCount || 0);
        return;
      } catch {
        setUploading(false);
        setFolderSyncError(
          'Could not open folder picker on this TV. Use Select Photos or Phone QR instead.'
        );
        return;
      }
    }

    if (supportsDirectoryPicker()) {
      try {
        const handle = await pickLocalDirectoryHandle();
        if (!handle) return;
        setSavedSyncFolderName(handle.name);
        setUploading(true);
        setFolderSyncError(null);
        const collected = await collectFolderEntriesFromHandle(handle);
        if (collected.entries.length === 0) {
          setUploading(false);
          setFolderSyncNotice(`No supported images found in "${collected.folderName}".`);
          return;
        }
        await runFolderSyncFromEntries(collected.entries, collected.folderName);
        return;
      } catch (err) {
        setUploading(false);
        const name = (err as { name?: string })?.name;
        if (name === 'AbortError') return;
        // Fall through to webkitdirectory input on WebView restrictions
      }
    }
    triggerWebFolderInputFallback();
  };

  const syncAlreadyImportedPhotos = async (label?: string) => {
    setUploading(true);
    setFolderSyncError(null);
    setFolderSyncNotice(null);
    try {
      const res = await syncExistingLocalPhotosMetadata({
        extractMetadata: importMetadataEnabled,
        folderName: label || savedSyncFolderName || 'Imported Photos',
        onProgress: (p) => setFolderSyncProgress(p),
      });
      if (res.totalScanned === 0) {
        setFolderSyncNotice('No imported photos to sync yet. Use Select Folder or Select Photos first.');
        return;
      }
      onFolderSyncComplete(res);
      const detailParts: string[] = [];
      if ((res.geocodeFoundCount ?? 0) > 0) detailParts.push(`${res.geocodeFoundCount} locations found`);
      if ((res.noGpsCount ?? 0) > 0) detailParts.push(`${res.noGpsCount} no GPS`);
      if ((res.overriddenCount ?? 0) > 0) detailParts.push(`${res.overriddenCount} locked`);
      if ((res.geocodeFailedCount ?? 0) > 0) detailParts.push(`${res.geocodeFailedCount} lookup failed`);
      if (res.errorCount > 0) detailParts.push(`${res.errorCount} failed`);
      const detailSuffix = detailParts.length > 0 ? ` · ${detailParts.join(' · ')}` : '';
      if (res.updatedItems.length > 0) {
        setFolderSyncNotice(
          `Synced ${res.totalScanned} imported ${res.totalScanned === 1 ? 'photo' : 'photos'}: ${res.updatedItems.length} updated${detailSuffix}.`
        );
      } else if (detailParts.length > 0) {
        setFolderSyncNotice(
          `Checked ${res.totalScanned} imported ${res.totalScanned === 1 ? 'photo' : 'photos'}${detailSuffix}.`
        );
      } else {
        setFolderSyncNotice(
          `All ${res.totalScanned} imported ${res.totalScanned === 1 ? 'photo is' : 'photos are'} already up to date.`
        );
      }
    } catch {
      setFolderSyncError('Could not sync imported photo metadata. Please try again.');
    } finally {
      setFolderSyncProgress(null);
      setUploading(false);
    }
  };

  const handleSyncLocalFolderClick = async () => {
    setFolderSyncError(null);
    setFolderSyncNotice(null);
    if (isNativeAndroidPlatform()) {
      setUploading(true);
      try {
        const res = await syncAndroidLocalFolder();
        if (res.needsPick) {
          await syncAlreadyImportedPhotos(savedSyncFolderName || undefined);
          return;
        }
        if (!res.supported) {
          setUploading(false);
          setFolderSyncError(
            res.error || 'Could not sync that folder on this TV. Try Select Folder again.'
          );
          return;
        }
        if (res.cancelled) {
          setUploading(false);
          return;
        }
        const folderName = res.folderName || savedSyncFolderName || 'Selected Folder';
        setSavedSyncFolderName(folderName);
        if (res.entries.length === 0) {
          setUploading(false);
          if (res.error) {
            setFolderSyncError(res.error);
          } else {
            setFolderSyncNotice(`No supported images found in "${folderName}".`);
          }
          return;
        }
        await importNativeFolderEntries(res.entries, folderName, res.errorCount || 0);
        return;
      } catch {
        setUploading(false);
        setFolderSyncError('Could not sync that folder on this TV. Try Select Folder again.');
        return;
      }
    }

    if (supportsDirectoryPicker()) {
      try {
        const saved = await loadSavedDirectoryHandleInfo();
        if (saved?.handle) {
          const granted = await ensureDirectoryReadPermission(saved.handle);
          if (!granted) {
            setFolderSyncError('Folder read permission was denied.');
            return;
          }
          setSavedSyncFolderName(saved.name);
          setUploading(true);
          setFolderSyncError(null);
          const collected = await collectFolderEntriesFromHandle(saved.handle);
          if (collected.entries.length === 0) {
            setUploading(false);
            setFolderSyncNotice(`No supported images found in "${collected.folderName}".`);
            return;
          }
          await runFolderSyncFromEntries(collected.entries, collected.folderName);
          return;
        }
      } catch (err) {
        setUploading(false);
        const name = (err as { name?: string })?.name;
        if (name === 'AbortError') return;
      }
    }
    await syncAlreadyImportedPhotos(savedSyncFolderName || undefined);
  };

  const handleFiles = async (files: File[] | FileList | null) => {
    const picked = files ? (Array.isArray(files) ? files : Array.from(files)) : [];
    if (picked.length === 0) return;
    setUploading(true);
    setFolderSyncError(null);
    setFolderSyncNotice(null);
    try {
      const cleanAlbum = normalizeAlbumName(localAlbumInput);
      const added = await onUploadFiles(picked, {
        ...(cleanAlbum ? { album: cleanAlbum } : {}),
        extractMetadata: importMetadataEnabled,
        titleFromLocationDate: titleFromLocationDateEnabled,
      });
      if (added.length > 0) {
        setConfirmQueue(added);
      } else {
        setFolderSyncNotice('No supported image files were selected.');
      }
    } catch (err) {
      setFolderSyncError(
        err instanceof Error && err.message
          ? err.message
          : 'Could not save the selected photo(s). Please try again.'
      );
    } finally {
      setUploading(false);
    }
  };

  const allCombined = useMemo(
    () => [...curatedWallpapers, ...localWallpapers, ...customUrlWallpapers],
    [curatedWallpapers, localWallpapers, customUrlWallpapers]
  );

  const weatherTagsTextById = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of allCombined) {
      map.set(
        item.id,
        getEffectiveWeatherTags(item, weatherTagsMap)
          .map((t) => WEATHER_TAG_LABELS[t])
          .join(', ')
      );
    }
    return map;
  }, [allCombined, weatherTagsMap]);

  const lockedSet = useMemo(() => new Set(lockedWallpaperIds), [lockedWallpaperIds]);

  const editingWallpaper = useMemo(
    () => (editingTagsId ? allCombined.find((w) => w.id === editingTagsId) ?? null : null),
    [editingTagsId, allCombined]
  );

  const openTagEditor = (item: WallpaperItem) => {
    editSuggestAbortRef.current?.abort();
    editSuggestAbortRef.current = null;
    setSuggestingEditName(false);
    setEditSuggestHint(null);
    setEditingTagsId(item.id);
    setEditTitle(item.title);
    setEditCreator(item.creator);
    setEditAlbum(item.album || '');
    setEditDescription(item.description || '');
    setEditLocationLabel(item.locationLabel || '');
    setEditCoords(formatCoordinatePairInput(item.latitude, item.longitude));
    setEditCoordsError(null);
  };

  const didApplyInitialEditRef = useRef<string | null>(null);
  useEffect(() => {
    if (!initialEditItemId) {
      didApplyInitialEditRef.current = null;
      return;
    }
    if (didApplyInitialEditRef.current === initialEditItemId) return;
    const target = allCombined.find((w) => w.id === initialEditItemId);
    if (!target) return;
    didApplyInitialEditRef.current = initialEditItemId;
    setSectionTab('images');
    setBrowseFilter('all');
    setWeatherFilter('all');
    openTagEditor(target);
  }, [initialEditItemId, allCombined]);

  const handleSuggestEditName = async () => {
    if (!editingWallpaper || editingWallpaper.sourceType !== 'local-album' || suggestingEditName) {
      return;
    }
    editSuggestAbortRef.current?.abort();
    const controller = new AbortController();
    editSuggestAbortRef.current = controller;
    const reqItemId = editingWallpaper.id;

    setSuggestingEditName(true);
    setEditSuggestHint(null);
    setEditCoordsError(null);

    try {
      const result = await suggestPhotoTitleAndLocation({
        locationLabel: editLocationLabel,
        coordsInput: editCoords,
        takenAt: editingWallpaper.takenAt,
        signal: controller.signal,
      });
      if (controller.signal.aborted || editingTagsIdRef.current !== reqItemId) {
        return;
      }
      if (result.coordsInvalid) {
        setEditCoordsError(result.hint);
      } else if (result.title) {
        setEditTitle(result.title);
        if (result.locationLabel && !editLocationLabelRef.current.trim()) {
          setEditLocationLabel(result.locationLabel);
        }
      }
      if (result.hint) {
        setEditSuggestHint({ text: result.hint, tone: result.tone });
      }
    } finally {
      if (editSuggestAbortRef.current === controller) {
        editSuggestAbortRef.current = null;
        setSuggestingEditName(false);
      }
    }
  };

  const closeTagEditor = () => {
    if (
      editingWallpaper &&
      (editingWallpaper.sourceType === 'local-album' ||
        editingWallpaper.sourceType === 'custom-urls')
    ) {
      const nextTitle =
        editTitle.trim() ||
        (editingWallpaper.sourceType === 'local-album'
          ? 'Local Album Photo'
          : 'Custom Backdrop');
      const nextCreator =
        editCreator.trim() ||
        (editingWallpaper.sourceType === 'local-album'
          ? 'Device Album'
          : 'Web Image');
      const nextAlbum = normalizeAlbumName(editAlbum);
      const prevAlbum = normalizeAlbumName(editingWallpaper.album);
      const isLocal = editingWallpaper.sourceType === 'local-album';

      let extraMeta: LocalPhotoExtraMeta | undefined;
      let extraChanged = false;

      if (isLocal) {
        const nextDesc = sanitizeWallpaperText(editDescription, 320);
        const prevDesc = sanitizeWallpaperText(editingWallpaper.description, 320);
        const nextLoc = sanitizeWallpaperText(editLocationLabel, 100);
        const prevLoc = sanitizeWallpaperText(editingWallpaper.locationLabel, 100);
        const parsedCoords = parseCoordinatePairInput(editCoords);

        if (parsedCoords.state === 'invalid') {
          setEditCoordsError(
            'Enter coordinates as "lat, lon" (for example, -41.2865, 174.7762) or leave blank.'
          );
          return;
        }

        const prevCoords = formatCoordinatePairInput(
          editingWallpaper.latitude,
          editingWallpaper.longitude
        );
        const nextCoordsStr =
          parsedCoords.state === 'valid'
            ? formatCoordinatePairInput(parsedCoords.latitude, parsedCoords.longitude)
            : '';

        if (nextDesc !== prevDesc || nextLoc !== prevLoc || nextCoordsStr !== prevCoords) {
          extraChanged = true;
          extraMeta = {
            description: nextDesc,
            locationLabel: nextLoc,
            latitude: parsedCoords.state === 'valid' ? parsedCoords.latitude : null,
            longitude: parsedCoords.state === 'valid' ? parsedCoords.longitude : null,
          };
        }
      }

      if (
        nextTitle !== editingWallpaper.title ||
        nextCreator !== editingWallpaper.creator ||
        nextAlbum !== prevAlbum ||
        extraChanged
      ) {
        onUpdateWallpaperMeta(
          editingWallpaper.id,
          nextTitle,
          nextCreator,
          nextAlbum || undefined,
          extraMeta
        );
      }
    }
    editSuggestAbortRef.current?.abort();
    editSuggestAbortRef.current = null;
    setSuggestingEditName(false);
    setEditSuggestHint(null);
    setEditCoordsError(null);
    setEditingTagsId(null);
    if (closeAfterTagEditor) {
      onClose();
    }
  };

  const closeTagEditorRef = useRef(closeTagEditor);
  closeTagEditorRef.current = closeTagEditor;

  const runImageSearch = useCallback(async (overrideQuery?: string, overrideSources?: SearchArchiveName[]) => {
    const q = (overrideQuery ?? searchQuery).trim();
    if (!q) {
      setSearchError('Enter a keyword or phrase (for example, aurora, autumn forest, nebula).');
      return;
    }
    const sourcesToUse = overrideSources ?? selectedSearchSources;
    if (sourcesToUse.length === 0) {
      setSearchError('Select at least one image source above before searching.');
      return;
    }
    searchAbortRef.current?.abort();
    if (isSearchQueryBlocked(q)) {
      searchTokenRef.current += 1;
      searchAbortRef.current = null;
      preserveScrollTopRef.current = bodyRef.current?.scrollTop ?? null;
      setActiveSearchQuery(q);
      setActiveSearchSources(sourcesToUse);
      setSearchingImages(false);
      setSearchingMore(false);
      setSearchPage(1);
      setHasMoreSearchResults(false);
      setSearchResults([]);
      setSelectedSearchIds({});
      setFallbackPreviewIds({});
      setBrokenSearchIds({});
      setSearchInfoNotice(null);
      setSearchError(
        'No landscape HD images (at least 1280×720 visible at 16:9) matched that search. Try broader keywords or enable more sources.'
      );
      return;
    }
    const reqId = ++searchTokenRef.current;
    const controller = new AbortController();
    searchAbortRef.current = controller;
    const probeConcurrency = resolveScaledRuntimeProfile(
      'smooth',
      Boolean(isNativeAndroid)
    ).searchProbeConcurrency;
    preserveScrollTopRef.current = bodyRef.current?.scrollTop ?? null;
    setActiveSearchQuery(q);
    setActiveSearchSources(sourcesToUse);
    setSearchingImages(true);
    setSearchingMore(false);
    setSearchPage(1);
    setHasMoreSearchResults(false);
    setSearchError(null);
    setSearchInfoNotice(null);
    setSelectedSearchIds({});
    setFallbackPreviewIds({});
    setBrokenSearchIds({});

    try {
      const res = await searchWidescreenPublicImages(q, 1, sourcesToUse, {
        signal: controller.signal,
        probeConcurrency,
      });
      if (reqId !== searchTokenRef.current || controller.signal.aborted) return;
      preserveScrollTopRef.current = bodyRef.current?.scrollTop ?? null;
      setSearchResults(res.results);
      setSearchPage(1);
      setHasMoreSearchResults(res.results.length > 0);
      if (res.results.length === 0) {
        setSearchError(
          res.failedSources.length === sourcesToUse.length
            ? 'Could not reach the selected public image archives right now. Check your Wi-Fi connection and try again.'
            : 'No landscape HD images (at least 1280×720 visible at 16:9) matched that search. Try broader keywords or enable more sources.'
        );
      } else {
        const archiveCount = res.activeSources.length;
        setSearchInfoNotice(
          `Found ${res.results.length} widescreen HD ${
            res.results.length === 1 ? 'image' : 'images'
          } across ${archiveCount} selected ${archiveCount === 1 ? 'archive' : 'archives'}. Tick images to import or load more below.`
        );
      }
    } catch {
      if (reqId !== searchTokenRef.current || controller.signal.aborted) return;
      setSearchResults([]);
      setHasMoreSearchResults(false);
      setSearchError('Search failed. Check your connection and try again.');
    } finally {
      if (reqId === searchTokenRef.current) {
        preserveScrollTopRef.current =
          bodyRef.current?.scrollTop ?? preserveScrollTopRef.current;
        setSearchingImages(false);
      }
    }
  }, [searchQuery, selectedSearchSources, isNativeAndroid]);

  const loadMoreSearchResults = useCallback(async () => {
    const q = activeSearchQuery.trim();
    if (!q || searchingImages || searchingMore || !hasMoreSearchResults || activeSearchSources.length === 0) return;

    searchAbortRef.current?.abort();
    const reqId = ++searchTokenRef.current;
    const controller = new AbortController();
    searchAbortRef.current = controller;
    const probeConcurrency = resolveScaledRuntimeProfile(
      'smooth',
      Boolean(isNativeAndroid)
    ).searchProbeConcurrency;
    const nextPage = searchPage + 1;
    preserveScrollTopRef.current = bodyRef.current?.scrollTop ?? null;
    setSearchingMore(true);
    setSearchError(null);

    try {
      const res = await searchWidescreenPublicImages(q, nextPage, activeSearchSources, {
        signal: controller.signal,
        probeConcurrency,
      });
      if (reqId !== searchTokenRef.current || controller.signal.aborted) return;

      const current = searchResultsRef.current;
      const existingUrls = new Set(current.map((item) => item.imageUrl));
      const existingIds = new Set(current.map((item) => item.id));
      const fresh = res.results.filter(
        (item) => !existingUrls.has(item.imageUrl) && !existingIds.has(item.id)
      );

      preserveScrollTopRef.current =
        bodyRef.current?.scrollTop ?? preserveScrollTopRef.current;
      if (fresh.length === 0) {
        setHasMoreSearchResults(false);
        if (focusedIdRef.current === 'ap-search-load-more') {
          const fallbackBottomId =
            selectedSearchCountRef.current > 0
              ? 'ap-search-import-bottom'
              : current.length > 0
              ? `ap-search-card-${current[current.length - 1].id}`
              : 'ap-search-select-all';
          setFocus(fallbackBottomId);
        }
        setSearchInfoNotice(
          `Showing all ${current.length} landscape HD ${
            current.length === 1 ? 'result' : 'results'
          } found for "${q}".`
        );
      } else {
        const nextTotal = current.length + fresh.length;
        setSearchResults((prev) => [...prev, ...fresh]);
        setSearchPage(nextPage);
        setHasMoreSearchResults(true);
        setSearchInfoNotice(
          `Added ${fresh.length} more · ${nextTotal} landscape HD images loaded. Existing ticks kept.`
        );
      }
    } catch {
      if (reqId !== searchTokenRef.current || controller.signal.aborted) return;
      preserveScrollTopRef.current =
        bodyRef.current?.scrollTop ?? preserveScrollTopRef.current;
      setSearchError('Could not load more results right now. Check your connection and try again.');
    } finally {
      if (reqId === searchTokenRef.current) {
        preserveScrollTopRef.current =
          bodyRef.current?.scrollTop ?? preserveScrollTopRef.current;
        setSearchingMore(false);
      }
    }
  }, [activeSearchQuery, activeSearchSources, searchingImages, searchingMore, hasMoreSearchResults, searchPage, setFocus, isNativeAndroid]);

  const toggleSearchResult = useCallback((id: string) => {
    setSelectedSearchIds((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  }, []);

  const selectedSearchItems = useMemo(
    () => searchResults.filter((item) => selectedSearchIds[item.id]),
    [searchResults, selectedSearchIds]
  );
  selectedSearchCountRef.current = selectedSearchItems.length;

  useEffect(() => {
    if (confirmingPurgeAll && (browseFilter !== 'deleted' || restorableWallpapers.length === 0)) {
      setConfirmingPurgeAll(false);
    }
  }, [confirmingPurgeAll, browseFilter, restorableWallpapers.length]);

  useEffect(() => {
    const onSubBack = (e: Event) => {
      if (
        showUrlQrModal ||
        showPhotoQrModal ||
        showSearchQrModal ||
        showManageQrModal ||
        confirmQueue.length > 0 ||
        (blurryCandidates && blurryCandidates.length > 0) ||
        (duplicateGroups && duplicateGroups.length > 0)
      )
        return;
      if (confirmingPurgeAll) {
        e.preventDefault();
        setConfirmingPurgeAll(false);
        setFocus(
          restorableWallpapers.length > 0 ? 'ap-purge-all-deleted' : 'ap-filter-category'
        );
        return;
      }
      if (editingTagsId) {
        e.preventDefault();
        const targetId = editingTagsId;
        closeTagEditorRef.current();
        if (!closeAfterTagEditor && !actionCardId) {
          focusCardById(targetId);
        }
        return;
      }
      if (openFilterMenu) {
        e.preventDefault();
        const trigger =
          openFilterMenu === 'category'
            ? categoryBtnRef.current
            : openFilterMenu === 'weather'
            ? weatherBtnRef.current
            : openFilterMenu === 'imageSource'
            ? imageSourceBtnRef.current
            : sourceFilterBtnRef.current;
        const targetFocusId =
          openFilterMenu === 'category'
            ? 'ap-filter-category'
            : openFilterMenu === 'weather'
            ? 'ap-filter-weather'
            : openFilterMenu === 'imageSource'
            ? 'ap-filter-source'
            : 'ap-search-filter-sources';
        setFilterMenuFocus(null);
        setOpenFilterMenu(null);
        setFocus(targetFocusId);
        requestAnimationFrame(() => trigger?.focus({ preventScroll: true }));
        return;
      }
      if (actionCardId) {
        e.preventDefault();
        const cardId = actionCardId;
        setActionCardId(null);
        focusCardById(cardId);
      }
    };
    window.addEventListener('tv-modal-subback', onSubBack);
    return () => window.removeEventListener('tv-modal-subback', onSubBack);
  }, [
    showUrlQrModal,
    showPhotoQrModal,
    showSearchQrModal,
    showManageQrModal,
    confirmQueue.length,
    blurryCandidates,
    duplicateGroups,
    confirmingPurgeAll,
    restorableWallpapers.length,
    editingTagsId,
    openFilterMenu,
    actionCardId,
    focusCardById,
    closeAfterTagEditor,
    setFilterMenuFocus,
    setFocus,
  ]);

  const { namedAlbums, untaggedLocalCount, untaggedUrlCount } = useMemo(() => {
    const albumMap = new Map<string, { key: string; label: string; count: number }>();
    let localUntagged = 0;
    let urlUntagged = 0;
    for (const item of localWallpapers) {
      const key = getAlbumPoolKey(item.album);
      if (key) {
        const existing = albumMap.get(key);
        if (existing) {
          existing.count += 1;
        } else {
          albumMap.set(key, {
            key,
            label: normalizeAlbumName(item.album),
            count: 1,
          });
        }
      } else {
        localUntagged += 1;
      }
    }
    for (const item of customUrlWallpapers) {
      const key = getAlbumPoolKey(item.album);
      if (key) {
        const existing = albumMap.get(key);
        if (existing) {
          existing.count += 1;
        } else {
          albumMap.set(key, {
            key,
            label: normalizeAlbumName(item.album),
            count: 1,
          });
        }
      } else {
        urlUntagged += 1;
      }
    }
    const sorted = Array.from(albumMap.values()).sort((a, b) =>
      a.label.localeCompare(b.label, undefined, { sensitivity: 'base' })
    );
    return {
      namedAlbums: sorted,
      untaggedLocalCount: localUntagged,
      untaggedUrlCount: urlUntagged,
    };
  }, [localWallpapers, customUrlWallpapers]);

  const activeAlbumFilterKey = browseFilter.startsWith('album:')
    ? browseFilter.slice('album:'.length)
    : null;

  const isDeletedFilter = browseFilter === 'deleted';

  const categoryScopedWallpapers = useMemo(() => {
    const source = isDeletedFilter ? restorableWallpapers : allCombined;
    return source.filter((item) => {
      if (!isDeletedFilter) {
        if (activeAlbumFilterKey !== null) {
          if (getAlbumPoolKey(item.album) !== activeAlbumFilterKey) return false;
        } else if (browseFilter === 'local-album') {
          if (item.sourceType !== 'local-album') return false;
        } else if (browseFilter === 'custom-urls') {
          if (item.sourceType !== 'custom-urls') return false;
        } else if (
          browseFilter !== 'all' &&
          !(item.sourceType === 'curated' && item.category === browseFilter)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [
    isDeletedFilter,
    restorableWallpapers,
    allCombined,
    browseFilter,
    activeAlbumFilterKey,
  ]);

  const imageSourceCounts = useMemo(() => {
    const counts: Record<WallpaperSourceId, number> = {
      wikimedia: 0,
      nasa: 0,
      cleveland: 0,
      artic: 0,
      openverse: 0,
      polyhaven: 0,
      local: 0,
      'custom-url': 0,
      other: 0,
    };
    for (const item of categoryScopedWallpapers) {
      counts[getWallpaperSourceId(item)] += 1;
    }
    return counts;
  }, [categoryScopedWallpapers]);

  const visibleWallpapers = useMemo(() => {
    return categoryScopedWallpapers.filter((item) => {
      if (
        imageSourceFilter !== 'all' &&
        getWallpaperSourceId(item) !== imageSourceFilter
      ) {
        return false;
      }

      if (weatherFilter === 'all') return true;
      const tags = getEffectiveWeatherTags(item, weatherTagsMap);
      if (weatherFilter === 'matches-now') {
        if (!activeWeatherTag || activeWeatherTag === 'none') return true;
        return tags.includes(activeWeatherTag) || tags.includes('none');
      }
      return tags.includes(weatherFilter);
    });
  }, [
    categoryScopedWallpapers,
    imageSourceFilter,
    weatherFilter,
    weatherTagsMap,
    activeWeatherTag,
  ]);

  const focusedCardId = focusedId.startsWith('ap-card-')
    ? focusedId.slice('ap-card-'.length)
    : null;
  const focusedSearchCardId = focusedId.startsWith('ap-search-card-')
    ? focusedId.slice('ap-search-card-'.length)
    : null;

  const visibleIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    for (let i = 0; i < visibleWallpapers.length; i += 1) {
      map.set(visibleWallpapers[i].id, i);
    }
    return map;
  }, [visibleWallpapers]);

  const searchIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    for (let i = 0; i < searchResults.length; i += 1) {
      map.set(searchResults[i].id, i);
    }
    return map;
  }, [searchResults]);

  const scrollRafRef = useRef<number | null>(null);
  useEffect(() => {
    return () => {
      if (scrollRafRef.current !== null) {
        window.cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = null;
      }
    };
  }, []);

  const handleBodyScroll = useCallback(() => {
    if (scrollRafRef.current !== null) return;
    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const bodyEl = bodyRef.current;
      if (!bodyEl) return;
      const rowStepPx = Math.max(160, measuredRowHeight + 10);
      if (sectionTab === 'images' && imagesGridTopRef.current) {
        const relY = Math.max(0, bodyEl.scrollTop - imagesGridTopRef.current.offsetTop);
        const nextRow = Math.floor(relY / rowStepPx);
        setImagesScrollRow((prev) => (prev === nextRow ? prev : nextRow));
      } else if (sectionTab === 'search' && searchGridTopRef.current) {
        const relY = Math.max(0, bodyEl.scrollTop - searchGridTopRef.current.offsetTop);
        const nextRow = Math.floor(relY / rowStepPx);
        setSearchScrollRow((prev) => (prev === nextRow ? prev : nextRow));
      }
    });
  }, [sectionTab, measuredRowHeight]);

  useEffect(() => {
    const rowEl = sampleGridRowRef.current;
    if (!rowEl || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const h = rowEl.getBoundingClientRect().height;
      if (h >= 120) {
        const rounded = Math.round(h);
        setMeasuredRowHeight((prev) => (Math.abs(prev - rounded) > 4 ? rounded : prev));
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(rowEl);
    return () => ro.disconnect();
  }, [sectionTab, gridCols, visibleWallpapers.length, searchResults.length]);

  const IMAGES_WINDOW_ROWS = 9;
  const totalImageRows = Math.ceil(visibleWallpapers.length / gridCols);
  const focusedImageRow =
    focusedCardId && visibleIndexMap.has(focusedCardId)
      ? Math.floor(visibleIndexMap.get(focusedCardId)! / gridCols)
      : -1;
  let imageWindowStartRow = Math.max(0, imagesScrollRow - 2);
  let imageWindowEndRow = Math.min(totalImageRows, imageWindowStartRow + IMAGES_WINDOW_ROWS);
  if (
    preferFocusWindowRef.current &&
    focusedImageRow >= 0 &&
    (focusedImageRow < imageWindowStartRow || focusedImageRow >= imageWindowEndRow)
  ) {
    imageWindowStartRow = Math.max(0, focusedImageRow - 3);
    imageWindowEndRow = Math.min(totalImageRows, imageWindowStartRow + IMAGES_WINDOW_ROWS);
  }
  if (imageWindowEndRow - imageWindowStartRow < IMAGES_WINDOW_ROWS) {
    imageWindowStartRow = Math.max(0, imageWindowEndRow - IMAGES_WINDOW_ROWS);
  }

  const totalSearchRows = Math.ceil(searchResults.length / gridCols);
  const focusedSearchRow =
    focusedSearchCardId && searchIndexMap.has(focusedSearchCardId)
      ? Math.floor(searchIndexMap.get(focusedSearchCardId)! / gridCols)
      : -1;
  let searchWindowStartRow = Math.max(0, searchScrollRow - 2);
  let searchWindowEndRow = Math.min(totalSearchRows, searchWindowStartRow + IMAGES_WINDOW_ROWS);
  if (
    preferFocusWindowRef.current &&
    focusedSearchRow >= 0 &&
    (focusedSearchRow < searchWindowStartRow || focusedSearchRow >= searchWindowEndRow)
  ) {
    searchWindowStartRow = Math.max(0, focusedSearchRow - 3);
    searchWindowEndRow = Math.min(totalSearchRows, searchWindowStartRow + IMAGES_WINDOW_ROWS);
  }
  if (searchWindowEndRow - searchWindowStartRow < IMAGES_WINDOW_ROWS) {
    searchWindowStartRow = Math.max(0, searchWindowEndRow - IMAGES_WINDOW_ROWS);
  }

  const poolCounts = useMemo(() => {
    const counts: Record<SlideshowPoolKey, number> = {
      nature: 0,
      landscape: 0,
      seascapes: 0,
      animals: 0,
      space: 0,
      satellite: 0,
      'classical-art': 0,
      'abstract-art': 0,
      'ink-art': 0,
      architecture: 0,
      geometric: 0,
      'local-album': untaggedLocalCount,
      'custom-urls': untaggedUrlCount,
    };
    for (const item of curatedWallpapers) {
      if (item.category) counts[item.category] += 1;
    }
    return counts;
  }, [curatedWallpapers, untaggedLocalCount, untaggedUrlCount]);

  const isPersonalAlbumOrCustomFilter =
    activeAlbumFilterKey !== null ||
    browseFilter === 'local-album' ||
    browseFilter === 'custom-urls' ||
    isDeletedFilter;

  const refreshCategory: CuratedCategory | undefined =
    !isPersonalAlbumOrCustomFilter && browseFilter !== 'all'
      ? (browseFilter as CuratedCategory)
      : undefined;

  const activePullSource: ArchivePullSourceId | undefined = isArchivePullSource(
    imageSourceFilter
  )
    ? imageSourceFilter
    : undefined;

  const isPullBlockedBySource =
    imageSourceFilter !== 'all' && !isArchivePullSource(imageSourceFilter);
  const isPullDisabled = isPersonalAlbumOrCustomFilter || isPullBlockedBySource;

  const openActionItem = useMemo(
    () =>
      actionCardId
        ? visibleWallpapers.find((w) => w.id === actionCardId) ?? null
        : null,
    [actionCardId, visibleWallpapers]
  );

  const actionOptionKeys = useMemo<AlbumCardActionKey[]>(() => {
    if (!openActionItem) return [];
    if (isDeletedFilter) return ['restore', 'purge'];
    return openActionItem.sourceType === 'curated'
      ? ['select', 'lock', 'edit', 'delete']
      : ['select', 'edit', 'delete'];
  }, [openActionItem, isDeletedFilter]);

  const selectedAlbumMeta =
    activeAlbumFilterKey !== null
      ? namedAlbums.find((a) => a.key === activeAlbumFilterKey)
      : undefined;

  const currentCategoryLabel =
    activeAlbumFilterKey !== null
      ? selectedAlbumMeta
        ? `Album: ${selectedAlbumMeta.label} (${selectedAlbumMeta.count})`
        : 'Album (0)'
      : browseFilter === 'all'
      ? `All Categories (${allCombined.length})`
      : browseFilter === 'deleted'
      ? `Deleted (${restorableWallpapers.length})`
      : browseFilter === 'local-album'
      ? `Local Photos (${localWallpapers.length})`
      : browseFilter === 'custom-urls'
      ? `Custom URLs (${customUrlWallpapers.length})`
      : `${CURATED_CATEGORY_LABELS[browseFilter as CuratedCategory]} (${
          poolCounts[browseFilter as SlideshowPoolKey]
        })`;

  const currentWeatherLabel =
    weatherFilter === 'all'
      ? 'Weather: All'
      : weatherFilter === 'matches-now'
      ? activeWeatherTag
        ? `Matches Now (${WEATHER_TAG_LABELS[activeWeatherTag]})`
        : 'Matches Now'
      : `Weather: ${WEATHER_TAG_LABELS[weatherFilter]}`;

  const currentImageSourceLabel =
    imageSourceFilter === 'all'
      ? `Source: All (${categoryScopedWallpapers.length})`
      : `${WALLPAPER_SOURCE_MAP[imageSourceFilter].shortLabel} (${
          imageSourceCounts[imageSourceFilter] ?? 0
        })`;

  const categoryOptions: Array<{ value: AlbumBrowseFilter; label: string; count: number }> = [
    { value: 'all', label: 'All Categories', count: allCombined.length },
    ...CURATED_CATEGORIES.map((cat) => ({
      value: cat,
      label: CURATED_CATEGORY_LABELS[cat],
      count: poolCounts[cat],
    })),
    { value: 'local-album', label: 'Local Photos', count: localWallpapers.length },
    { value: 'custom-urls', label: 'Custom URLs', count: customUrlWallpapers.length },
    ...namedAlbums.map((album) => ({
      value: `album:${album.key}` as AlbumBrowseFilter,
      label: `Album: ${album.label}`,
      count: album.count,
    })),
    { value: 'deleted', label: 'Deleted', count: restorableWallpapers.length },
  ];

  const weatherOptions: Array<{
    value: 'all' | 'matches-now' | WeatherTag;
    label: string;
  }> = [
    { value: 'all', label: 'Weather: All' },
    ...(activeWeatherTag
      ? [
          {
            value: 'matches-now' as const,
            label: `Matches Now (${WEATHER_TAG_LABELS[activeWeatherTag]})`,
          },
        ]
      : []),
    ...WEATHER_TAG_OPTIONS.map((opt) => ({
      value: opt.id,
      label: `Weather: ${opt.label}`,
    })),
  ];

  const imageSourceOptions = useMemo<
    Array<{ value: 'all' | WallpaperSourceId; label: string; count: number }>
  >(
    () => [
      { value: 'all', label: 'All Sources', count: categoryScopedWallpapers.length },
      ...WALLPAPER_SOURCES.filter(
        (src) => (imageSourceCounts[src.id] ?? 0) > 0 || imageSourceFilter === src.id
      ).map((src) => ({
        value: src.id,
        label: src.pullable ? src.label : `${src.label}`,
        count: imageSourceCounts[src.id] ?? 0,
      })),
    ],
    [categoryScopedWallpapers.length, imageSourceCounts, imageSourceFilter]
  );

  const topTabs: Array<{ id: AlbumSectionTab; label: string; icon: React.ComponentType<{ size?: number }> }> = [
    { id: 'images', label: `Images (${visibleWallpapers.length})`, icon: ImageIcon },
    { id: 'sources', label: 'Local & URLs', icon: LinkIcon },
    { id: 'search', label: 'Search Images', icon: Search },
  ];

  const filterMenuRows = useMemo<string[][]>(() => {
    if (!openFilterMenu) return [];
    if (openFilterMenu === 'sources') {
      return [
        ['fm-close'],
        ['fm-opt-all'],
        ...SEARCH_ARCHIVE_SOURCES.map((_, idx) => [`fm-opt-${idx}`]),
        ['fm-done'],
      ];
    }
    const opts =
      openFilterMenu === 'category'
        ? categoryOptions
        : openFilterMenu === 'weather'
        ? weatherOptions
        : imageSourceOptions;
    return [['fm-close'], ...opts.map((_, idx) => [`fm-opt-${idx}`])];
  }, [openFilterMenu, categoryOptions, weatherOptions, imageSourceOptions]);

  const cancelSharpnessScan = useCallback(() => {
    scanAbortRef.current?.abort();
    scanAbortRef.current = null;
    setScanningSharpness(false);
    setScanProgress(null);
    setSharpnessNotice('Sharpness scan cancelled.');
  }, []);

  const handleSelectSharpnessLevel = useCallback((nextLevel: SharpnessLevel) => {
    setScanState(setSharpnessScanLevel(nextLevel));
  }, []);

  const startSharpnessScan = useCallback(async () => {
    if (scanningSharpness) return;
    const activeLevel = scanState.level;
    const levelLabel = SHARPNESS_PRESET_MAP[activeLevel].label;
    // Check visible curated images, keeping locked, deleted, and personal photos untouched
    const targets = curatedWallpapers.filter((item) => !lockedSet.has(item.id));
    if (targets.length === 0) {
      setSharpnessNotice('No unlocked archive images to check.');
      return;
    }
    scanAbortRef.current?.abort();
    const controller = new AbortController();
    scanAbortRef.current = controller;
    setScanningSharpness(true);
    setSharpnessNotice(null);
    setScanProgress({ checked: 0, total: targets.length, blurry: 0 });
    try {
      const result = await scanWallpapersSharpness(targets, {
        level: activeLevel,
        signal: controller.signal,
        onProgress: (checked, total, blurry) => {
          if (!controller.signal.aborted) {
            setScanProgress({ checked, total, blurry });
          }
        },
      });
      if (result.cancelled || controller.signal.aborted) return;
      const nextScanState = markSharpnessScanCompleted(result.blurry.length, activeLevel);
      setScanState(nextScanState);
      if (result.blurry.length > 0) {
        setBlurryCandidates(result.blurry);
        setSharpnessNotice(
          `Found ${result.blurry.length} soft ${
            result.blurry.length === 1 ? 'image' : 'images'
          } (${levelLabel}) to review.`
        );
      } else if (result.uncheckedCount === targets.length) {
        setSharpnessNotice(
          'Could not check sharpness (network or cross-origin restrictions).'
        );
      } else {
        setSharpnessNotice(`All checked images look sharp (${levelLabel}).`);
      }
    } finally {
      if (scanAbortRef.current === controller) {
        scanAbortRef.current = null;
      }
      setScanningSharpness(false);
      setScanProgress(null);
    }
  }, [curatedWallpapers, lockedSet, scanningSharpness, scanState.level]);

  const duplicateProtectedIds = useMemo(() => {
    const protectedSet = new Set<string>(lockedSet);
    if (activeWallpaperId) protectedSet.add(activeWallpaperId);
    for (const item of localWallpapers) protectedSet.add(item.id);
    for (const item of customUrlWallpapers) protectedSet.add(item.id);
    return protectedSet;
  }, [lockedSet, activeWallpaperId, localWallpapers, customUrlWallpapers]);

  const handleCheckDuplicates = useCallback(() => {
    const groups = findDuplicateWallpaperGroups(allCombined, duplicateProtectedIds);
    if (groups.length === 0) {
      setSharpnessNotice('No similar-filename duplicates found.');
      return;
    }
    setSharpnessNotice(null);
    setDuplicateGroups(groups);
  }, [allCombined, duplicateProtectedIds]);

  const showOneTimeSharpnessBanner =
    sectionTab === 'images' &&
    !isDeletedFilter &&
    !isPersonalAlbumOrCustomFilter &&
    !scanState.completed &&
    !scanState.bannerDismissed &&
    !scanningSharpness;

  const hasOtherSubDialog = Boolean(
    confirmQueue.length > 0 ||
      editingTagsId ||
      showUrlQrModal ||
      showPhotoQrModal ||
      showSearchQrModal ||
      showManageQrModal ||
      (blurryCandidates && blurryCandidates.length > 0) ||
      (duplicateGroups && duplicateGroups.length > 0)
  );
  const hasSubDialog = Boolean(
    openFilterMenu || actionCardId || hasOtherSubDialog
  );

  const navigationRows = useMemo<string[][]>(() => {
    const cols = gridCols;
    const rows: string[][] = [
      ['ap-close'],
      ['ap-tab-images', 'ap-tab-sources', 'ap-tab-search'],
    ];

    if (sectionTab === 'images') {
      const filterRow = [
        'ap-filter-category',
        'ap-filter-source',
        'ap-filter-weather',
        'ap-manage-phone-qr',
      ];
      rows.push(filterRow);
      if (isDeletedFilter) {
        if (restorableWallpapers.length > 0) {
          rows.push(['ap-purge-all-deleted']);
        }
      } else if (!isPersonalAlbumOrCustomFilter) {
        rows.push([
          'ap-pull-more',
          'ap-check-duplicates',
          'ap-purge-oldest',
        ]);
        rows.push([
          ...SHARPNESS_LEVELS.map((l) => `ap-sharpness-level-${l.id}`),
          'ap-check-sharpness',
        ]);
      }
      if (showOneTimeSharpnessBanner) {
        rows.push(['ap-sharpness-banner-scan', 'ap-sharpness-banner-dismiss']);
      }
      if (scanningSharpness) {
        rows.push(['ap-sharpness-cancel']);
      }
      if (sharpnessNotice && !scanningSharpness) {
        rows.push(['ap-sharpness-notice-dismiss']);
      }
      if (isDeletedFilter && confirmingPurgeAll && restorableWallpapers.length > 0) {
        rows.push(['ap-purge-all-cancel', 'ap-purge-all-confirm']);
      }
      for (let i = 0; i < visibleWallpapers.length; i += cols) {
        rows.push(
          visibleWallpapers.slice(i, i + cols).map((w) => `ap-card-${w.id}`)
        );
      }
    } else if (sectionTab === 'sources') {
      const localBtns: string[] = [
        'ap-local-select-photos',
        'ap-local-select-folder',
        'ap-local-sync-folder',
        'ap-local-phone-qr',
      ];
      if (localWallpapers.length > 0) {
        localBtns.push('ap-local-clear');
      }
      rows.push(localBtns);
      rows.push(['ap-local-metadata-toggle', 'ap-local-title-from-location-toggle']);
      rows.push(['ap-local-album-input']);
      if (namedAlbums.length > 0) {
        for (let i = 0; i < namedAlbums.length; i += cols) {
          rows.push(
            namedAlbums.slice(i, i + cols).map((a) => `ap-local-album-pick-${a.key}`)
          );
        }
      }
      rows.push(['ap-url-input', 'ap-url-qr', 'ap-url-add']);
      if (cols >= 3) {
        rows.push([
          'ap-url-title-input',
          'ap-url-author-input',
          'ap-url-album-input',
        ]);
      } else {
        rows.push(['ap-url-title-input']);
        rows.push(['ap-url-author-input']);
        rows.push(['ap-url-album-input']);
      }
      if (namedAlbums.length > 0) {
        for (let i = 0; i < namedAlbums.length; i += cols) {
          rows.push(
            namedAlbums.slice(i, i + cols).map((a) => `ap-url-album-pick-${a.key}`)
          );
        }
      }
    } else if (sectionTab === 'search') {
      rows.push(['ap-search-input', 'ap-search-qr', 'ap-search-btn']);
      rows.push(['ap-search-filter-sources']);
      rows.push(['ap-search-album-input']);
      if (namedAlbums.length > 0) {
        for (let i = 0; i < namedAlbums.length; i += cols) {
          rows.push(
            namedAlbums.slice(i, i + cols).map((a) => `ap-search-album-pick-${a.key}`)
          );
        }
      }
      rows.push(WEATHER_TAG_OPTIONS.map((opt) => `ap-search-wtag-${opt.id}`));
      if (searchResults.length > 0) {
        const batchRow = ['ap-search-select-all'];
        if (selectedSearchItems.length > 0) {
          batchRow.push('ap-search-import');
        }
        rows.push(batchRow);
        for (let i = 0; i < searchResults.length; i += cols) {
          rows.push(
            searchResults.slice(i, i + cols).map((item) => `ap-search-card-${item.id}`)
          );
        }
        const footerRow: string[] = [];
        if (hasMoreSearchResults || searchingMore) {
          footerRow.push('ap-search-load-more');
        }
        if (selectedSearchItems.length > 0) {
          footerRow.push('ap-search-import-bottom');
        }
        if (footerRow.length > 0) {
          rows.push(footerRow);
        }
      }
    }
    return rows.filter((row) => row.length > 0);
  }, [
    gridCols,
    sectionTab,
    isDeletedFilter,
    confirmingPurgeAll,
    isPersonalAlbumOrCustomFilter,
    showOneTimeSharpnessBanner,
    scanningSharpness,
    sharpnessNotice,
    visibleWallpapers,
    restorableWallpapers.length,
    namedAlbums,
    localWallpapers.length,
    searchingMore,
    hasMoreSearchResults,
    searchResults,
    selectedSearchItems.length,
  ]);

  const navigationCoordMap = useMemo(() => {
    const map = new Map<string, { r: number; c: number }>();
    for (let r = 0; r < navigationRows.length; r += 1) {
      const row = navigationRows[r];
      for (let c = 0; c < row.length; c += 1) {
        map.set(row[c], { r, c });
      }
    }
    return map;
  }, [navigationRows]);

  useEffect(() => {
    if (hasSubDialog) return;
    const rows = navigationRows;
    const targetId = navigationCoordMap.has(focusedId) ? focusedId : `ap-tab-${sectionTab}`;
    if (targetId !== focusedId) {
      focusedIdRef.current = targetId;
      setFocusedId(targetId);
      return;
    }
    const raf = window.requestAnimationFrame(() => {
      const el = controlRefs.current[targetId];
      if (!el) return;
      if (isTextInputElement(el) && el.dataset.tvTextEditing !== 'true') {
        armTextInputBorderOnly(el);
      }
      if (document.activeElement !== el) {
        el.focus({ preventScroll: true });
      }
      if (preserveScrollTopRef.current !== null) {
        const savedTop = preserveScrollTopRef.current;
        preserveScrollTopRef.current = null;
        if (bodyRef.current) {
          bodyRef.current.scrollTop = savedTop;
        }
        lastScrolledFocusRef.current = { tab: sectionTab, id: targetId };
        return;
      }
      const prevScrolled = lastScrolledFocusRef.current;
      if (prevScrolled && prevScrolled.tab === sectionTab && prevScrolled.id === targetId) {
        return;
      }
      lastScrolledFocusRef.current = { tab: sectionTab, id: targetId };
      if (targetId === 'ap-close' || targetId.startsWith('ap-tab-')) {
        bodyRef.current?.scrollTo({
          top: 0,
          behavior: isNativeAndroid ? 'auto' : 'smooth',
        });
      } else if (
        rows.length > 2 &&
        rows[rows.length - 1]?.includes(targetId)
      ) {
        bodyRef.current?.scrollTo({
          top: bodyRef.current.scrollHeight,
          behavior: isNativeAndroid ? 'auto' : 'smooth',
        });
      } else {
        el.scrollIntoView({
          block: 'nearest',
          inline: 'nearest',
          behavior: isNativeAndroid ? 'auto' : 'smooth',
        });
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [hasSubDialog, focusedId, sectionTab, navigationRows, navigationCoordMap, isNativeAndroid]);

  useEffect(() => {
    if (!openFilterMenu || hasOtherSubDialog) return;
    const allIds = filterMenuRows.flat();
    if (allIds.length === 0) return;

    let targetId = filterMenuFocusedId;
    if (!targetId || !allIds.includes(targetId)) {
      if (openFilterMenu === 'sources') {
        targetId = 'fm-opt-all';
      } else {
        const selectedIdx =
          openFilterMenu === 'category'
            ? categoryOptions.findIndex((o) => o.value === browseFilter)
            : openFilterMenu === 'weather'
            ? weatherOptions.findIndex((o) => o.value === weatherFilter)
            : imageSourceOptions.findIndex((o) => o.value === imageSourceFilter);
        const fallbackOpt = `fm-opt-${selectedIdx >= 0 ? selectedIdx : 0}`;
        targetId = allIds.includes(fallbackOpt) ? fallbackOpt : allIds[0];
      }
    }

    if (targetId !== filterMenuFocusedId) {
      filterMenuFocusedIdRef.current = targetId;
      setFilterMenuFocusedId(targetId);
      return;
    }

    const raf = window.requestAnimationFrame(() => {
      const el = filterMenuControlRefs.current[targetId];
      if (!el) return;
      if (document.activeElement !== el) {
        el.focus({ preventScroll: true });
      }
      el.scrollIntoView({
        block: 'nearest',
        inline: 'nearest',
        behavior: isNativeAndroid ? 'auto' : 'smooth',
      });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [
    openFilterMenu,
    hasOtherSubDialog,
    filterMenuRows,
    filterMenuFocusedId,
    categoryOptions,
    weatherOptions,
    imageSourceOptions,
    browseFilter,
    weatherFilter,
    imageSourceFilter,
    isNativeAndroid,
  ]);

  useEffect(() => {
    if (!actionCardId || hasOtherSubDialog || openFilterMenu) return;
    if (actionOptionKeys.length === 0) return;

    const targetKey = actionOptionKeys.includes(actionFocusKey)
      ? actionFocusKey
      : actionOptionKeys[0];

    if (targetKey !== actionFocusKey) {
      actionFocusKeyRef.current = targetKey;
      setActionFocusKey(targetKey);
      return;
    }

    const raf = window.requestAnimationFrame(() => {
      const el = actionControlRefs.current[targetKey];
      if (el && document.activeElement !== el) {
        el.focus({ preventScroll: true });
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [
    actionCardId,
    actionFocusKey,
    actionOptionKeys,
    hasOtherSubDialog,
    openFilterMenu,
  ]);

  useImperativeHandle(
    ref,
    () => ({
      moveFocus: (dir) => {
        if (confirmQueue.length > 0) {
          return confirmPhotoModalRef.current?.moveFocus(dir) ?? true;
        }
        if (hasOtherSubDialog) return false;
        if (openFilterMenu) {
          const rows = filterMenuRows;
          if (rows.length === 0) return true;
          const curId = filterMenuFocusedIdRef.current;
          const r = curId ? rows.findIndex((row) => row.includes(curId)) : -1;
          if (r === -1) {
            if (openFilterMenu === 'sources') {
              setFilterMenuFocus('fm-opt-all');
            } else {
              const selectedIdx =
                openFilterMenu === 'category'
                  ? categoryOptions.findIndex((o) => o.value === browseFilter)
                  : openFilterMenu === 'weather'
                  ? weatherOptions.findIndex((o) => o.value === weatherFilter)
                  : imageSourceOptions.findIndex((o) => o.value === imageSourceFilter);
              const initialId = `fm-opt-${selectedIdx >= 0 ? selectedIdx : 0}`;
              setFilterMenuFocus(
                rows.some((row) => row.includes(initialId)) ? initialId : rows[0][0]
              );
            }
            return true;
          }
          if (dir === 'down' && r < rows.length - 1) {
            setFilterMenuFocus(rows[r + 1][0]);
          } else if (dir === 'up' && r > 0) {
            setFilterMenuFocus(rows[r - 1][0]);
          }
          return true;
        }
        if (actionCardId) {
          if (dir === 'up' || dir === 'down') {
            const keys = actionOptionKeys;
            if (keys.length === 0) return true;
            const curKey = actionFocusKeyRef.current;
            const idx = keys.indexOf(curKey);
            const curIdx = idx >= 0 ? idx : 0;
            const nextIdx =
              dir === 'down'
                ? Math.min(keys.length - 1, curIdx + 1)
                : Math.max(0, curIdx - 1);
            setActionFocus(keys[nextIdx]);
            return true;
          }
          if (dir === 'left' || dir === 'right') {
            const curIdx = visibleWallpapers.findIndex((w) => w.id === actionCardId);
            const targetIdx =
              curIdx >= 0
                ? dir === 'right'
                  ? Math.min(visibleWallpapers.length - 1, curIdx + 1)
                  : Math.max(0, curIdx - 1)
                : 0;
            const targetItem = visibleWallpapers[targetIdx] ?? null;
            setActionCardId(null);
            if (targetItem) {
              setFocus(`ap-card-${targetItem.id}`);
            }
            return true;
          }
          return true;
        }
        if (hasSubDialog) return false;
        preferFocusWindowRef.current = true;
        const rows = navigationRows;
        const curId = focusedIdRef.current;

        const coord = navigationCoordMap.get(curId);
        if (!coord) {
          setFocus(`ap-tab-${sectionTab}`);
          return true;
        }
        const { r, c } = coord;

        let nextId: string | null = null;
        if (dir === 'left') {
          if (c > 0) {
            nextId = rows[r][c - 1];
          }
        } else if (dir === 'right') {
          if (c < rows[r].length - 1) {
            nextId = rows[r][c + 1];
          }
        } else if (dir === 'down') {
          if (r === 0) {
            nextId = `ap-tab-${sectionTab}`;
          } else if (r === 1) {
            nextId = rows[2]?.[0] ?? null;
          } else if (r < rows.length - 1) {
            const nextRow = rows[r + 1];
            nextId = nextRow[Math.min(c, nextRow.length - 1)] ?? null;
          }
        } else if (dir === 'up') {
          if (r === 1) {
            nextId = rows[0][0] ?? null;
          } else if (r === 2) {
            nextId = `ap-tab-${sectionTab}`;
          } else if (r > 2) {
            const prevRow = rows[r - 1];
            nextId = prevRow[Math.min(c, prevRow.length - 1)] ?? null;
          }
        }

        if (nextId && nextId !== curId) {
          setFocus(nextId);
          if (nextId.startsWith('ap-tab-')) {
            const nextTab = nextId.slice('ap-tab-'.length) as AlbumSectionTab;
            if (nextTab !== sectionTab) {
              setActionCardId(null);
              setFilterMenuFocus(null);
              setOpenFilterMenu(null);
              setSectionTab(nextTab);
            }
          }
        }
        return true;
      },
      activateFocused: () => {
        if (confirmQueue.length > 0) {
          return confirmPhotoModalRef.current?.activateFocused() ?? true;
        }
        if (hasOtherSubDialog) return false;
        if (openFilterMenu) {
          const curId = filterMenuFocusedIdRef.current;
          const el = curId ? filterMenuControlRefs.current[curId] : null;
          if (!el) return false;
          el.click();
          return true;
        }
        if (actionCardId) {
          const el = actionControlRefs.current[actionFocusKeyRef.current];
          if (!el) return false;
          el.click();
          return true;
        }
        if (hasSubDialog) return false;
        const el = controlRefs.current[focusedIdRef.current];
        if (!el) return false;
        if (el instanceof HTMLInputElement) {
          return false;
        }
        el.click();
        return true;
      },
    }),
    [
      confirmQueue.length,
      hasOtherSubDialog,
      openFilterMenu,
      filterMenuRows,
      setFilterMenuFocus,
      actionCardId,
      actionOptionKeys,
      setActionFocus,
      visibleWallpapers,
      categoryOptions,
      weatherOptions,
      imageSourceOptions,
      browseFilter,
      weatherFilter,
      imageSourceFilter,
      hasSubDialog,
      navigationRows,
      navigationCoordMap,
      sectionTab,
      setFocus,
    ]
  );

  const handleAlbumCardFocus = useCallback(
    (itemId: string) => {
      setFocus(`ap-card-${itemId}`);
    },
    [setFocus]
  );

  const handleAlbumCardOpenActions = useCallback(
    (itemId: string) => {
      setFocus(`ap-card-${itemId}`);
      setActionFocus('select');
      setActionCardId(itemId);
    },
    [setFocus, setActionFocus]
  );

  const handleCloseActionsAndFocusCard = useCallback(
    (itemId: string) => {
      setActionCardId(null);
      focusCardById(itemId);
    },
    [focusCardById]
  );

  const handleDeleteAlbumCard = useCallback(
    (item: WallpaperItem) => {
      const curIdx = visibleIndexMap.get(item.id) ?? -1;
      const nextNeighbor =
        curIdx >= 0
          ? visibleWallpapers[curIdx + 1]?.id ?? visibleWallpapers[curIdx - 1]?.id ?? null
          : null;
      if (editingTagsId === item.id) setEditingTagsId(null);
      setActionCardId(null);
      if (item.sourceType === 'local-album') {
        void onDeleteLocalPhoto(item.id);
      } else if (item.sourceType === 'custom-urls') {
        onRemoveCustomUrl(item.id);
      } else {
        onHideCuratedWallpaper(item.id);
      }
      if (nextNeighbor) {
        focusCardById(nextNeighbor);
      } else {
        setFocus('ap-filter-category');
        requestAnimationFrame(() =>
          categoryBtnRef.current?.focus({ preventScroll: true })
        );
      }
    },
    [
      visibleIndexMap,
      visibleWallpapers,
      editingTagsId,
      onDeleteLocalPhoto,
      onRemoveCustomUrl,
      onHideCuratedWallpaper,
      focusCardById,
      setFocus,
    ]
  );

  const handleRestoreDeletedCard = useCallback(
    (item: WallpaperItem) => {
      const curIdx = visibleIndexMap.get(item.id) ?? -1;
      const nextNeighbor =
        curIdx >= 0
          ? visibleWallpapers[curIdx + 1]?.id ?? visibleWallpapers[curIdx - 1]?.id ?? null
          : null;
      setActionCardId(null);
      onRestoreSelectedWallpapers([item.id]);
      if (nextNeighbor) {
        focusCardById(nextNeighbor);
      } else {
        setFocus('ap-filter-category');
        requestAnimationFrame(() =>
          categoryBtnRef.current?.focus({ preventScroll: true })
        );
      }
    },
    [
      visibleIndexMap,
      visibleWallpapers,
      onRestoreSelectedWallpapers,
      focusCardById,
      setFocus,
    ]
  );

  const handlePurgeDeletedCard = useCallback(
    (item: WallpaperItem) => {
      const curIdx = visibleIndexMap.get(item.id) ?? -1;
      const nextNeighbor =
        curIdx >= 0
          ? visibleWallpapers[curIdx + 1]?.id ?? visibleWallpapers[curIdx - 1]?.id ?? null
          : null;
      setActionCardId(null);
      onClearUntickedRestorable([item.id]);
      if (nextNeighbor) {
        focusCardById(nextNeighbor);
      } else {
        setFocus('ap-filter-category');
        requestAnimationFrame(() =>
          categoryBtnRef.current?.focus({ preventScroll: true })
        );
      }
    },
    [
      visibleIndexMap,
      visibleWallpapers,
      onClearUntickedRestorable,
      focusCardById,
      setFocus,
    ]
  );

  const handleBrokenAlbumCard = useCallback((itemId: string) => {
    setBrokenIds((prev) => (prev[itemId] ? prev : { ...prev, [itemId]: true }));
  }, []);

  const setActionControlRef = useCallback(
    (key: AlbumCardActionKey, el: HTMLButtonElement | null) => {
      actionControlRefs.current[key] = el;
    },
    []
  );

  const handleSearchCardFocus = useCallback(
    (itemId: string) => {
      setFocus(`ap-search-card-${itemId}`);
    },
    [setFocus]
  );

  const handleSearchCardToggle = useCallback(
    (itemId: string) => {
      setFocus(`ap-search-card-${itemId}`);
      toggleSearchResult(itemId);
    },
    [setFocus, toggleSearchResult]
  );

  const handleSearchFallbackOrBroken = useCallback(
    (itemId: string, tryFallback: boolean) => {
      if (tryFallback) {
        setFallbackPreviewIds((prev) => (prev[itemId] ? prev : { ...prev, [itemId]: true }));
      } else {
        setBrokenSearchIds((prev) => (prev[itemId] ? prev : { ...prev, [itemId]: true }));
      }
    },
    []
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 px-3 pt-[3.5vh] pb-[3.5vh] backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="Background Album Picker"
      data-react-focus-managed="true"
    >
      <div className="tv-surface flex max-h-[93vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#0F121A]/95 shadow-2xl backdrop-blur-2xl sm:rounded-3xl">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 px-4 py-2.5 sm:px-5">
          <div className="min-w-0 flex-1">
            <h2 className="font-display truncate text-base font-semibold text-white sm:text-lg">
              Background Albums
            </h2>
            <p className="mt-0.5 truncate text-xs text-white/60">
              {allCombined.length} wallpapers · {activePoolCount} in active slideshow
            </p>
          </div>
          <button
            ref={setControlRef('ap-close')}
            type="button"
            data-dialog-close="true"
            data-tv-focus={focusedId === 'ap-close' ? 'true' : undefined}
            onFocus={() => setFocus('ap-close')}
            onClick={() => {
              setFocus('ap-close');
              onClose();
            }}
            aria-label="Close Background Albums"
            className="flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-xl text-white/75 hover:bg-white/10 hover:text-white"
          >
            <X size={18} />
          </button>
        </div>

        {/* Top Section Tabs (opens on Images so remote hits gallery in 1-2 clicks) */}
        <div
          role="tablist"
          aria-label="Album settings sections"
          className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-white/10 px-4 py-2 sm:px-5"
        >
          {topTabs.map((t) => {
            const Icon = t.icon;
            const active = sectionTab === t.id;
            const controlId = `ap-tab-${t.id}`;
            return (
              <button
                ref={setControlRef(controlId)}
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-tv-focus={focusedId === controlId ? 'true' : undefined}
                  onFocus={() => {
                    setFocus(controlId);
                    if (sectionTab !== t.id) {
                      setActionCardId(null);
                      setFilterMenuFocus(null);
                      setOpenFilterMenu(null);
                      setSectionTab(t.id);
                    }
                  }}
                  onClick={() => {
                    setFocus(controlId);
                    setActionCardId(null);
                    setFilterMenuFocus(null);
                    setOpenFilterMenu(null);
                    setSectionTab(t.id);
                  }}
                className={`inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-xl px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors sm:text-sm ${
                  active
                    ? 'bg-white font-semibold text-[#07080A]'
                    : 'bg-white/6 text-white/75 hover:bg-white/12 hover:text-white'
                }`}
              >
                <Icon size={14} />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* Scrollable Section Body */}
        <div
          ref={bodyRef}
          onScroll={handleBodyScroll}
          onWheel={() => {
            preferFocusWindowRef.current = false;
          }}
          onTouchMove={() => {
            preferFocusWindowRef.current = false;
          }}
          className="min-h-0 flex-1 overflow-y-auto"
        >
          <div className="p-3 sm:p-3.5">
          {sectionTab === 'images' && (
            <div className="space-y-2.5">
              {/* Compact 3-stop Filter Row */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  ref={(el) => {
                    categoryBtnRef.current = el;
                    controlRefs.current['ap-filter-category'] = el;
                  }}
                  type="button"
                  aria-haspopup="listbox"
                  aria-expanded={openFilterMenu === 'category'}
                  aria-label="Filter by album category"
                  data-tv-focus={focusedId === 'ap-filter-category' ? 'true' : undefined}
                  onFocus={() => setFocus('ap-filter-category')}
                  onClick={() => {
                    const selectedIdx = categoryOptions.findIndex(
                      (o) => o.value === browseFilter
                    );
                    setFilterMenuFocus(`fm-opt-${selectedIdx >= 0 ? selectedIdx : 0}`);
                    setFocus('ap-filter-category');
                    setActionCardId(null);
                    setOpenFilterMenu('category');
                  }}
                  className="inline-flex min-h-[36px] min-w-[170px] flex-1 items-center justify-between gap-2 rounded-xl border border-white/15 bg-[#161B26] px-3 text-left text-xs font-medium text-white hover:border-white/30 hover:bg-[#1C2230] sm:max-w-xs sm:text-sm"
                >
                  <span className="truncate">{currentCategoryLabel}</span>
                  <ChevronDown size={15} className="shrink-0 text-white/65" />
                </button>

                <button
                  ref={(el) => {
                    imageSourceBtnRef.current = el;
                    controlRefs.current['ap-filter-source'] = el;
                  }}
                  type="button"
                  aria-haspopup="listbox"
                  aria-expanded={openFilterMenu === 'imageSource'}
                  aria-label="Filter by image source"
                  data-tv-focus={focusedId === 'ap-filter-source' ? 'true' : undefined}
                  onFocus={() => setFocus('ap-filter-source')}
                  onClick={() => {
                    const selectedIdx = imageSourceOptions.findIndex(
                      (o) => o.value === imageSourceFilter
                    );
                    setFilterMenuFocus(`fm-opt-${selectedIdx >= 0 ? selectedIdx : 0}`);
                    setFocus('ap-filter-source');
                    setActionCardId(null);
                    setOpenFilterMenu('imageSource');
                  }}
                  className="inline-flex min-h-[36px] min-w-[155px] flex-1 items-center justify-between gap-2 rounded-xl border border-white/15 bg-[#161B26] px-3 text-left text-xs font-medium text-white hover:border-white/30 hover:bg-[#1C2230] sm:max-w-xs sm:text-sm"
                >
                  <span className="truncate">{currentImageSourceLabel}</span>
                  <ChevronDown size={15} className="shrink-0 text-white/65" />
                </button>

                <button
                  ref={(el) => {
                    weatherBtnRef.current = el;
                    controlRefs.current['ap-filter-weather'] = el;
                  }}
                  type="button"
                  aria-haspopup="listbox"
                  aria-expanded={openFilterMenu === 'weather'}
                  aria-label="Filter by weather tag"
                  data-tv-focus={focusedId === 'ap-filter-weather' ? 'true' : undefined}
                  onFocus={() => setFocus('ap-filter-weather')}
                  onClick={() => {
                    const selectedIdx = weatherOptions.findIndex(
                      (o) => o.value === weatherFilter
                    );
                    setFilterMenuFocus(`fm-opt-${selectedIdx >= 0 ? selectedIdx : 0}`);
                    setFocus('ap-filter-weather');
                    setActionCardId(null);
                    setOpenFilterMenu('weather');
                  }}
                  className="inline-flex min-h-[36px] min-w-[155px] flex-1 items-center justify-between gap-2 rounded-xl border border-white/15 bg-[#161B26] px-3 text-left text-xs font-medium text-white hover:border-white/30 hover:bg-[#1C2230] sm:max-w-xs sm:text-sm"
                >
                  <span className="truncate">{currentWeatherLabel}</span>
                  <ChevronDown size={15} className="shrink-0 text-white/65" />
                </button>

                <button
                  ref={(el) => {
                    managePhoneQrBtnRef.current = el;
                    controlRefs.current['ap-manage-phone-qr'] = el;
                  }}
                  type="button"
                  data-tv-focus={focusedId === 'ap-manage-phone-qr' ? 'true' : undefined}
                  onFocus={() => setFocus('ap-manage-phone-qr')}
                  onClick={() => {
                    setFocus('ap-manage-phone-qr');
                    setActionCardId(null);
                    setShowManageQrModal(true);
                  }}
                  className="inline-flex min-h-[36px] shrink-0 items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 text-xs font-medium whitespace-nowrap text-white hover:bg-white/18 sm:text-sm"
                >
                  <Smartphone size={14} />
                  <span>
                    {qrManageSession.session && qrManageSession.backgroundActive
                      ? 'Phone Linked'
                      : 'Manage by Phone'}
                  </span>
                  {qrManageSession.session && qrManageSession.backgroundActive && (
                    <span
                      className="h-2 w-2 rounded-full bg-emerald-400"
                      aria-hidden="true"
                    />
                  )}
                </button>
              </div>

              {isDeletedFilter ? (
                restorableWallpapers.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      ref={setControlRef('ap-purge-all-deleted')}
                      type="button"
                      data-tv-focus={focusedId === 'ap-purge-all-deleted' ? 'true' : undefined}
                      onFocus={() => setFocus('ap-purge-all-deleted')}
                      onClick={() => {
                        setActionCardId(null);
                        setConfirmingPurgeAll(true);
                        setFocus('ap-purge-all-cancel');
                        requestAnimationFrame(() =>
                          purgeAllCancelRef.current?.focus({ preventScroll: true })
                        );
                      }}
                      className="inline-flex min-h-[36px] shrink-0 items-center gap-2 rounded-xl border border-red-400/35 bg-red-500/12 px-3 text-xs font-semibold whitespace-nowrap text-red-100 transition-colors hover:bg-red-500/22 sm:text-sm"
                    >
                      <Trash2 size={14} className="text-red-300" />
                      <span className="tabular-nums">
                        Purge All ({restorableWallpapers.length})
                      </span>
                    </button>
                  </div>
                )
              ) : (
                !isPersonalAlbumOrCustomFilter && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        ref={setControlRef('ap-pull-more')}
                        type="button"
                        disabled={refreshingCatalog || isPullDisabled}
                        aria-disabled={refreshingCatalog || isPullDisabled}
                        data-tv-focus={focusedId === 'ap-pull-more' ? 'true' : undefined}
                        onFocus={() => setFocus('ap-pull-more')}
                        onClick={() => {
                          if (refreshingCatalog || isPullDisabled) return;
                          setFocus('ap-pull-more');
                          setActionCardId(null);
                          setSharpnessNotice(null);
                          void onRefreshCatalog(refreshCategory, activePullSource).then((stats) => {
                            if (!stats) return;
                            const {
                              addedCount,
                              skippedBlurryCount,
                              skippedDuplicateCount,
                            } = stats;
                            const skippedParts: string[] = [];
                            if (skippedBlurryCount > 0) {
                              skippedParts.push(`skipped ${skippedBlurryCount} blurry`);
                            }
                            if (skippedDuplicateCount > 0) {
                              skippedParts.push(
                                `skipped ${skippedDuplicateCount} similar ${
                                  skippedDuplicateCount === 1 ? 'name' : 'names'
                                }`
                              );
                            }
                            const skippedSuffix =
                              skippedParts.length > 0 ? ` · ${skippedParts.join(' · ')}` : '';
                            if (addedCount > 0) {
                              setSharpnessNotice(
                                `Added ${addedCount} new ${
                                  addedCount === 1 ? 'image' : 'images'
                                }${activePullSource ? ` from ${WALLPAPER_SOURCE_MAP[activePullSource].shortLabel}` : ''}${skippedSuffix}.`
                              );
                            } else if (skippedParts.length > 0) {
                              setSharpnessNotice(`No new images added${skippedSuffix}.`);
                            } else {
                              setSharpnessNotice(
                                activePullSource
                                  ? `No more new images found from ${WALLPAPER_SOURCE_MAP[activePullSource].shortLabel}.`
                                  : 'No more new images found.'
                              );
                            }
                          });
                        }}
                        title={
                          isPullBlockedBySource
                            ? 'Pulling is only available for Wikimedia, NASA, Cleveland Museum, and Poly Haven.'
                            : undefined
                        }
                        className={`inline-flex min-h-[36px] shrink-0 items-center gap-2 rounded-xl border px-3 text-xs font-medium whitespace-nowrap transition-colors sm:text-sm ${
                          isPullDisabled
                            ? 'cursor-not-allowed border-white/10 bg-white/[0.03] text-white/35'
                            : 'border-white/15 bg-white/8 text-white/90 hover:bg-white/15 disabled:opacity-50'
                        }`}
                      >
                        <RefreshCw
                          size={14}
                          className={refreshingCatalog ? 'animate-spin' : ''}
                        />
                        <span>
                          {refreshingCatalog
                            ? 'Pulling…'
                            : isPullBlockedBySource
                            ? `Pull N/A (${WALLPAPER_SOURCE_MAP[imageSourceFilter as WallpaperSourceId].shortLabel})`
                            : activePullSource && refreshCategory
                            ? `Pull ${CURATED_CATEGORY_LABELS[refreshCategory]} (${WALLPAPER_SOURCE_MAP[activePullSource].shortLabel})`
                            : activePullSource
                            ? `Pull from ${WALLPAPER_SOURCE_MAP[activePullSource].shortLabel}`
                            : refreshCategory
                            ? `Pull More ${CURATED_CATEGORY_LABELS[refreshCategory]} Images`
                            : 'Pull More Images'}
                        </span>
                      </button>

                      <button
                        ref={(el) => {
                          duplicatesBtnRef.current = el;
                          controlRefs.current['ap-check-duplicates'] = el;
                        }}
                        type="button"
                        data-tv-focus={focusedId === 'ap-check-duplicates' ? 'true' : undefined}
                        onFocus={() => setFocus('ap-check-duplicates')}
                        onClick={() => {
                          setFocus('ap-check-duplicates');
                          setActionCardId(null);
                          handleCheckDuplicates();
                        }}
                        className="inline-flex min-h-[36px] shrink-0 items-center gap-2 rounded-xl border border-white/15 bg-white/8 px-3 text-xs font-medium whitespace-nowrap text-white/90 transition-colors hover:bg-white/15 sm:text-sm"
                      >
                        <Copy size={14} />
                        <span>Check Duplicates</span>
                      </button>

                      <button
                        ref={setControlRef('ap-purge-oldest')}
                        type="button"
                        disabled={isPersonalAlbumOrCustomFilter}
                        aria-disabled={isPersonalAlbumOrCustomFilter}
                        data-tv-focus={focusedId === 'ap-purge-oldest' ? 'true' : undefined}
                        onFocus={() => setFocus('ap-purge-oldest')}
                        onClick={() => {
                          if (isPersonalAlbumOrCustomFilter) return;
                          setFocus('ap-purge-oldest');
                          setActionCardId(null);
                          onPurgeOldestWallpapers(refreshCategory);
                        }}
                        className={`inline-flex min-h-[36px] shrink-0 items-center gap-2 rounded-xl border px-3 text-xs font-medium whitespace-nowrap transition-colors sm:text-sm ${
                          isPersonalAlbumOrCustomFilter
                            ? 'cursor-not-allowed border-white/10 bg-white/[0.03] text-white/35'
                            : 'border-red-400/30 bg-red-500/10 text-red-100 hover:bg-red-500/20'
                        }`}
                      >
                        <Trash2
                          size={14}
                          className={isPersonalAlbumOrCustomFilter ? 'text-white/30' : 'text-red-400'}
                        />
                        <span>
                          {refreshCategory
                            ? `Purge Oldest (${CURATED_CATEGORY_LABELS[refreshCategory]})`
                            : 'Purge Oldest (All)'}
                        </span>
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-medium text-white/55 sm:text-xs">
                        Sharpness:
                      </span>
                      <div
                        role="radiogroup"
                        aria-label="Sharpness scan aggressiveness"
                        className="inline-flex items-center rounded-xl border border-white/15 bg-black/30 p-0.5"
                      >
                        {SHARPNESS_LEVELS.map((lvl) => {
                          const selected = scanState.level === lvl.id;
                          const controlId = `ap-sharpness-level-${lvl.id}`;
                          return (
                            <button
                              ref={setControlRef(controlId)}
                              key={lvl.id}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              title={lvl.description}
                              data-tv-focus={focusedId === controlId ? 'true' : undefined}
                              onFocus={() => setFocus(controlId)}
                              onClick={() => {
                                setFocus(controlId);
                                handleSelectSharpnessLevel(lvl.id);
                              }}
                              className={`min-h-[30px] whitespace-nowrap rounded-lg px-2.5 text-xs font-medium transition-colors ${
                                selected
                                  ? 'bg-white font-semibold text-[#07080A]'
                                  : 'text-white/70 hover:bg-white/10 hover:text-white'
                              }`}
                            >
                              {lvl.label}
                            </button>
                          );
                        })}
                      </div>

                      <button
                        ref={(el) => {
                          sharpnessBtnRef.current = el;
                          controlRefs.current['ap-check-sharpness'] = el;
                        }}
                        type="button"
                        disabled={scanningSharpness || isPersonalAlbumOrCustomFilter}
                        aria-disabled={scanningSharpness || isPersonalAlbumOrCustomFilter}
                        data-tv-focus={focusedId === 'ap-check-sharpness' ? 'true' : undefined}
                        onFocus={() => setFocus('ap-check-sharpness')}
                        onClick={() => {
                          if (scanningSharpness || isPersonalAlbumOrCustomFilter) return;
                          setFocus('ap-check-sharpness');
                          setActionCardId(null);
                          void startSharpnessScan();
                        }}
                        className={`inline-flex min-h-[34px] shrink-0 items-center gap-2 rounded-xl border px-3 text-xs font-medium whitespace-nowrap transition-colors sm:text-sm ${
                          isPersonalAlbumOrCustomFilter
                            ? 'cursor-not-allowed border-white/10 bg-white/[0.03] text-white/35'
                            : 'border-white/15 bg-white/8 text-white/90 hover:bg-white/15 disabled:opacity-50'
                        }`}
                      >
                        <Focus size={14} className={scanningSharpness ? 'animate-pulse' : ''} />
                        <span>
                          {scanningSharpness
                            ? 'Scanning…'
                            : scanState.completed
                            ? `Re-scan (${SHARPNESS_PRESET_MAP[scanState.level].label})`
                            : `Check Sharpness (${SHARPNESS_PRESET_MAP[scanState.level].label})`}
                        </span>
                      </button>

                      <span className="text-[11px] text-white/45">
                        {SHARPNESS_PRESET_MAP[scanState.level].description}
                      </span>
                    </div>
                  </div>
                )
              )}

              {showOneTimeSharpnessBanner && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/15 bg-white/[0.05] px-3.5 py-2.5">
                  <div className="min-w-0 flex-1 text-xs text-white/80 sm:text-sm">
                    Scan existing archive images once to find blurry photos and review them before removing.
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      ref={setControlRef('ap-sharpness-banner-scan')}
                      type="button"
                      data-tv-focus={
                        focusedId === 'ap-sharpness-banner-scan' ? 'true' : undefined
                      }
                      onFocus={() => setFocus('ap-sharpness-banner-scan')}
                      onClick={() => {
                        setActionCardId(null);
                        void startSharpnessScan();
                      }}
                      className="min-h-[34px] rounded-xl bg-white px-3.5 text-xs font-semibold text-[#07080A] hover:bg-white/90"
                    >
                      Scan Now
                    </button>
                    <button
                      ref={setControlRef('ap-sharpness-banner-dismiss')}
                      type="button"
                      data-tv-focus={
                        focusedId === 'ap-sharpness-banner-dismiss' ? 'true' : undefined
                      }
                      onFocus={() => setFocus('ap-sharpness-banner-dismiss')}
                      onClick={() => {
                        setScanState(dismissSharpnessScanBanner());
                        setFocus('ap-check-sharpness');
                      }}
                      className="min-h-[34px] rounded-xl border border-white/15 bg-white/8 px-3 text-xs font-medium text-white/80 hover:bg-white/15 hover:text-white"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              )}

              {scanningSharpness && scanProgress && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-300/25 bg-sky-950/25 px-3.5 py-2.5">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs text-sky-100 tabular-nums">
                      <span>
                        Checking {scanProgress.checked} / {scanProgress.total}…
                      </span>
                      {scanProgress.blurry > 0 && (
                        <span className="text-amber-200">
                          {scanProgress.blurry} soft found
                        </span>
                      )}
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full rounded-full bg-sky-300 transition-all duration-150"
                        style={{
                          width: `${
                            scanProgress.total > 0
                              ? Math.min(
                                  100,
                                  Math.round(
                                    (scanProgress.checked / scanProgress.total) * 100
                                  )
                                )
                              : 0
                          }%`,
                        }}
                      />
                    </div>
                  </div>
                  <button
                    ref={setControlRef('ap-sharpness-cancel')}
                    type="button"
                    data-tv-focus={focusedId === 'ap-sharpness-cancel' ? 'true' : undefined}
                    onFocus={() => setFocus('ap-sharpness-cancel')}
                    onClick={cancelSharpnessScan}
                    className="min-h-[34px] shrink-0 rounded-xl border border-white/20 bg-white/10 px-3 text-xs font-medium text-white hover:bg-white/15"
                  >
                    Cancel
                  </button>
                </div>
              )}

              {sharpnessNotice && !scanningSharpness && (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-white/12 bg-white/[0.04] px-3.5 py-2 text-xs text-white/80">
                  <span>{sharpnessNotice}</span>
                  <button
                    ref={setControlRef('ap-sharpness-notice-dismiss')}
                    type="button"
                    data-tv-focus={
                      focusedId === 'ap-sharpness-notice-dismiss' ? 'true' : undefined
                    }
                    onFocus={() => setFocus('ap-sharpness-notice-dismiss')}
                    onClick={() => {
                      setSharpnessNotice(null);
                      setFocus('ap-check-sharpness');
                    }}
                    aria-label="Dismiss sharpness notice"
                    className="flex min-h-[28px] min-w-[28px] shrink-0 items-center justify-center rounded-lg text-white/60 hover:bg-white/10 hover:text-white"
                  >
                    <X size={14} />
                  </button>
                </div>
              )}

              {isDeletedFilter && confirmingPurgeAll && restorableWallpapers.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-400/35 bg-red-950/30 px-3.5 py-2.5">
                  <p className="text-xs font-medium text-red-100 sm:text-sm">
                    Permanently purge all {restorableWallpapers.length} deleted{' '}
                    {restorableWallpapers.length === 1 ? 'image' : 'images'}?
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      ref={(el) => {
                        purgeAllCancelRef.current = el;
                        controlRefs.current['ap-purge-all-cancel'] = el;
                      }}
                      type="button"
                      data-tv-focus={focusedId === 'ap-purge-all-cancel' ? 'true' : undefined}
                      onFocus={() => setFocus('ap-purge-all-cancel')}
                      onClick={() => {
                        setConfirmingPurgeAll(false);
                        setFocus('ap-purge-all-deleted');
                      }}
                      className="min-h-[34px] rounded-xl border border-white/20 bg-white/10 px-3.5 text-xs font-semibold text-white hover:bg-white/15"
                    >
                      Cancel
                    </button>
                    <button
                      ref={setControlRef('ap-purge-all-confirm')}
                      type="button"
                      data-tv-focus={focusedId === 'ap-purge-all-confirm' ? 'true' : undefined}
                      onFocus={() => setFocus('ap-purge-all-confirm')}
                      onClick={() => {
                        const allIds = restorableWallpapers.map((w) => w.id);
                        setConfirmingPurgeAll(false);
                        setActionCardId(null);
                        onClearUntickedRestorable(allIds);
                        setFocus('ap-filter-category');
                        requestAnimationFrame(() =>
                          categoryBtnRef.current?.focus({ preventScroll: true })
                        );
                      }}
                      className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl bg-rose-500 px-3.5 text-xs font-semibold text-white hover:bg-rose-400"
                    >
                      <Trash2 size={13} />
                      <span>Purge All</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Wallpaper 16:9 Windowed Grid */}
              {visibleWallpapers.length === 0 ? (
                <div className="rounded-xl border border-dashed border-white/15 px-4 py-8 text-center text-xs text-white/60 sm:text-sm">
                  {isDeletedFilter
                    ? restorableWallpapers.length === 0
                      ? 'No deleted images to restore or purge.'
                      : 'No deleted images match this weather filter.'
                    : 'No images match these filters. Try switching category or weather filter above.'}
                </div>
              ) : (
                <div ref={imagesGridTopRef} className="space-y-2.5">
                  {imageWindowStartRow > 0 && (
                    <div
                      aria-hidden="true"
                      style={{ height: imageWindowStartRow * (measuredRowHeight + 10) }}
                    />
                  )}
                  {Array.from(
                    { length: Math.max(0, imageWindowEndRow - imageWindowStartRow) },
                    (_, offset) => {
                      const rowIndex = imageWindowStartRow + offset;
                      const sliceStart = rowIndex * gridCols;
                      const rowItems = visibleWallpapers.slice(sliceStart, sliceStart + gridCols);
                      return (
                        <div
                          key={`img-row-${rowIndex}`}
                          ref={offset === 0 ? sampleGridRowRef : undefined}
                          data-album-grid-row="true"
                          className="grid grid-cols-2 gap-2.5 sm:grid-cols-3"
                        >
                          {rowItems.map((item) => (
                            <AlbumGridCard
                              key={item.id}
                              item={item}
                              isFocused={focusedId === `ap-card-${item.id}`}
                              isSelected={!isDeletedFilter && item.id === activeWallpaperId}
                              isEditing={!isDeletedFilter && item.id === editingTagsId}
                              isActionOpen={item.id === actionCardId}
                              isLocked={!isDeletedFilter && lockedSet.has(item.id)}
                              isBroken={Boolean(brokenIds[item.id])}
                              isDeletedView={isDeletedFilter}
                              actionFocusKey={
                                item.id === actionCardId
                                  ? actionFocusKey
                                  : isDeletedFilter
                                  ? 'restore'
                                  : 'select'
                              }
                              resolvedCardUrl={resolveWallpaperThumbnailUrl(item.imageUrl)}
                              tagsText={weatherTagsTextById.get(item.id) ?? 'None'}
                              setCardRef={setControlRef(`ap-card-${item.id}`)}
                              setActionRef={setActionControlRef}
                              onFocusCard={handleAlbumCardFocus}
                              onOpenActions={handleAlbumCardOpenActions}
                              onSetActionFocus={setActionFocus}
                              onSelectWallpaper={onSelectWallpaper}
                              onCloseActionsAndFocusCard={handleCloseActionsAndFocusCard}
                              onToggleLockWallpaper={onToggleLockWallpaper}
                              onOpenTagEditor={openTagEditor}
                              onDeleteCard={handleDeleteAlbumCard}
                              onRestoreCard={handleRestoreDeletedCard}
                              onPurgeCard={handlePurgeDeletedCard}
                              onBrokenCard={handleBrokenAlbumCard}
                            />
                          ))}
                        </div>
                      );
                    }
                  )}
                  {totalImageRows - imageWindowEndRow > 0 && (
                    <div
                      aria-hidden="true"
                      style={{
                        height: (totalImageRows - imageWindowEndRow) * (measuredRowHeight + 10),
                      }}
                    />
                  )}
                </div>
              )}
            </div>
          )}

          {sectionTab === 'sources' && (
            <div className="space-y-2">
              {/* Local Device Photos */}
              <div className="rounded-xl border border-white/12 bg-white/[0.04] p-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="min-w-0 flex-1">
                    <h3 className="text-sm font-medium text-white">
                      Local Device Photos ({localWallpapers.length})
                    </h3>
                    <p className="mt-0.5 text-xs text-white/60">
                      Select photos into an optional album, or import a folder to auto-create albums from subfolder names.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      ref={setControlRef('ap-local-select-photos')}
                      type="button"
                      disabled={uploading}
                      data-tv-focus={focusedId === 'ap-local-select-photos' ? 'true' : undefined}
                      onFocus={() => setFocus('ap-local-select-photos')}
                      onClick={() => {
                        setFocus('ap-local-select-photos');
                        multiPhotoInputRef.current?.click();
                      }}
                      className="inline-flex min-h-[36px] items-center gap-2 rounded-xl bg-white px-3.5 text-xs font-semibold text-[#07080A] hover:bg-white/90 disabled:opacity-50"
                    >
                      <ImagePlus size={15} />
                      <span>{uploading ? 'Saving…' : 'Select Photos'}</span>
                    </button>

                    <button
                      ref={setControlRef('ap-local-select-folder')}
                      type="button"
                      disabled={uploading}
                      data-tv-focus={focusedId === 'ap-local-select-folder' ? 'true' : undefined}
                      onFocus={() => setFocus('ap-local-select-folder')}
                      onClick={() => {
                        setFocus('ap-local-select-folder');
                        void handleSelectFolderClick();
                      }}
                      className="inline-flex min-h-[36px] items-center gap-2 rounded-xl border border-white/20 bg-white/8 px-3.5 text-xs font-medium text-white hover:bg-white/15 disabled:opacity-50"
                    >
                      <FolderOpen size={15} />
                      <span>Select Folder</span>
                    </button>

                    <button
                      ref={setControlRef('ap-local-sync-folder')}
                      type="button"
                      disabled={uploading}
                      data-tv-focus={focusedId === 'ap-local-sync-folder' ? 'true' : undefined}
                      onFocus={() => setFocus('ap-local-sync-folder')}
                      onClick={() => {
                        setFocus('ap-local-sync-folder');
                        void handleSyncLocalFolderClick();
                      }}
                      className="inline-flex min-h-[36px] items-center gap-2 rounded-xl border border-white/20 bg-white/8 px-3.5 text-xs font-medium text-white hover:bg-white/15 disabled:opacity-50"
                    >
                      <RefreshCw size={14} />
                      <span>
                        {savedSyncFolderName
                          ? `Sync Folder (${savedSyncFolderName})`
                          : 'Sync Folder'}
                      </span>
                    </button>

                    <button
                      ref={(el) => {
                        localPhotoQrBtnRef.current = el;
                        controlRefs.current['ap-local-phone-qr'] = el;
                      }}
                      type="button"
                      disabled={uploading}
                      data-tv-focus={focusedId === 'ap-local-phone-qr' ? 'true' : undefined}
                      onFocus={() => setFocus('ap-local-phone-qr')}
                      onClick={() => {
                        setFocus('ap-local-phone-qr');
                        setPhotoQrNotice(null);
                        setShowPhotoQrModal(true);
                      }}
                      className="inline-flex min-h-[36px] shrink-0 items-center gap-2 whitespace-nowrap rounded-xl border border-white/20 bg-white/8 px-3.5 text-xs font-medium text-white hover:bg-white/15 disabled:opacity-50"
                    >
                      <QrCode size={14} />
                      <span>Phone QR</span>
                    </button>

                    {localWallpapers.length > 0 && (
                      <button
                        ref={setControlRef('ap-local-clear')}
                        type="button"
                        data-tv-focus={focusedId === 'ap-local-clear' ? 'true' : undefined}
                        onFocus={() => setFocus('ap-local-clear')}
                        onClick={() => {
                          setFocus('ap-local-select-photos');
                          setSavedSyncFolderName(null);
                          setFolderSyncNotice(null);
                          void clearSavedDirectoryHandle();
                          if (isNativeAndroidPlatform()) {
                            void clearAndroidSavedLocalFolder();
                          }
                          void onClearLocalAlbum();
                        }}
                        className="inline-flex min-h-[36px] items-center gap-2 rounded-xl border border-red-400/25 bg-red-500/10 px-3 text-xs font-medium text-red-200 hover:bg-red-500/20"
                      >
                        <Trash2 size={14} />
                        <span>Clear Local</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <button
                    ref={setControlRef('ap-local-metadata-toggle')}
                    type="button"
                    role="checkbox"
                    aria-checked={importMetadataEnabled}
                    data-tv-focus={focusedId === 'ap-local-metadata-toggle' ? 'true' : undefined}
                    onFocus={() => setFocus('ap-local-metadata-toggle')}
                    onClick={() => {
                      setFocus('ap-local-metadata-toggle');
                      toggleImportMetadata();
                    }}
                    className={`inline-flex min-h-[34px] items-center gap-2 rounded-xl border px-3 py-1.5 text-left text-xs transition-colors ${
                      importMetadataEnabled
                        ? 'border-white/30 bg-white/10 text-white'
                        : 'border-white/12 bg-black/25 text-white/60 hover:bg-white/5'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                        importMetadataEnabled
                          ? 'border-white bg-white text-[#07080A]'
                          : 'border-white/35 bg-transparent'
                      }`}
                    >
                      {importMetadataEnabled && <Check size={12} strokeWidth={3} />}
                    </span>
                    <span>Import date &amp; GPS metadata into description (offline)</span>
                  </button>
                  <button
                    ref={setControlRef('ap-local-title-from-location-toggle')}
                    type="button"
                    role="checkbox"
                    aria-checked={titleFromLocationDateEnabled}
                    data-tv-focus={
                      focusedId === 'ap-local-title-from-location-toggle' ? 'true' : undefined
                    }
                    onFocus={() => setFocus('ap-local-title-from-location-toggle')}
                    onClick={() => {
                      setFocus('ap-local-title-from-location-toggle');
                      toggleTitleFromLocationDate();
                    }}
                    title="Builds imported photo titles from the location name (looked up via OpenStreetMap when GPS is present) and capture date"
                    className={`inline-flex min-h-[34px] items-center gap-2 rounded-xl border px-3 py-1.5 text-left text-xs transition-colors ${
                      titleFromLocationDateEnabled
                        ? 'border-white/30 bg-white/10 text-white'
                        : 'border-white/12 bg-black/25 text-white/60 hover:bg-white/5'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                        titleFromLocationDateEnabled
                          ? 'border-white bg-white text-[#07080A]'
                          : 'border-white/35 bg-transparent'
                      }`}
                    >
                      {titleFromLocationDateEnabled && <Check size={12} strokeWidth={3} />}
                    </span>
                    <span>Use location &amp; date for photo title</span>
                  </button>
                  <span className="text-[11px] text-white/45">
                    Deepest subfolder name becomes the album · duplicates skipped · moved photos update automatically.
                  </span>
                </div>
                <p className="mt-1.5 text-[11px] text-amber-200/75">
                  Android tip: picking photos through Files / Documents keeps original GPS metadata (the Gallery / Photo Picker often strips location).
                </p>

                <div className="mt-2 flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-2.5">
                  <input
                    ref={setControlRef('ap-local-album-input')}
                    type="text"
                    value={localAlbumInput}
                    data-tv-focus={focusedId === 'ap-local-album-input' ? 'true' : undefined}
                    onFocus={() => setFocus('ap-local-album-input')}
                    onKeyDown={(e) => {
                      if (
                        e.key === 'Enter' &&
                        isActivelyEditingTextElement(e.currentTarget)
                      ) {
                        e.preventDefault();
                        armTextInputBorderOnly(e.currentTarget);
                      }
                    }}
                    onChange={(e) => setLocalAlbumInput(e.target.value)}
                    maxLength={48}
                    placeholder="Album (optional, e.g. Autumn, Holiday)"
                    aria-label="Local photos album name"
                    className="min-h-[36px] flex-1 rounded-xl border border-white/15 bg-black/40 px-3 text-xs text-white placeholder:text-white/40 focus:border-white/50 focus:outline-none sm:max-w-xs"
                  />
                  <p className="text-[11px] text-white/50">
                    Optional album tag groups photos under Launcher Settings &rarr; Slideshow (also pre-fills Phone QR).
                  </p>
                </div>

                {namedAlbums.length > 0 && (
                  <div className="mt-2 space-y-1">
                    <div className="text-[11px] font-medium text-white/65">
                      Quick-Pick Existing Album
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {namedAlbums.map((album) => {
                        const active = getAlbumPoolKey(localAlbumInput) === album.key;
                        const pickId = `ap-local-album-pick-${album.key}`;
                        return (
                          <button
                            key={album.key}
                            ref={setControlRef(pickId)}
                            type="button"
                            data-tv-focus={focusedId === pickId ? 'true' : undefined}
                            onFocus={() => setFocus(pickId)}
                            onClick={() => {
                              setFocus(pickId);
                              setLocalAlbumInput((prev) =>
                                getAlbumPoolKey(prev) === album.key ? '' : album.label
                              );
                            }}
                            className={`inline-flex min-h-[32px] items-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 text-xs font-medium transition-colors ${
                              active
                                ? 'bg-white font-semibold text-[#07080A]'
                                : 'border border-white/15 bg-white/5 text-white/80 hover:bg-white/12'
                            }`}
                          >
                            <span className="max-w-[160px] truncate">{album.label}</span>
                            <span
                              className={`tabular-nums text-[11px] ${
                                active ? 'text-[#07080A]/70' : 'text-white/50'
                              }`}
                            >
                              {album.count}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {folderSyncProgress && (
                  <div className="mt-2 rounded-xl border border-white/12 bg-black/30 px-3 py-2 text-xs text-white/80">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5">
                        <RefreshCw size={12} className="shrink-0 animate-spin text-white/80" />
                        <span>
                          {folderSyncProgress.phase === 'backfill'
                            ? `Indexing existing photos (${folderSyncProgress.current}/${folderSyncProgress.total})`
                            : folderSyncProgress.phase === 'geocode'
                            ? `Looking up location (${folderSyncProgress.current}/${folderSyncProgress.total})`
                            : `Scanning ${folderSyncProgress.current}/${folderSyncProgress.total}`}
                        </span>
                      </span>
                      {(folderSyncProgress.phase === 'scan' ||
                        folderSyncProgress.phase === 'geocode') && (
                        <span className="tabular-nums text-[11px] text-white/55">
                          +{folderSyncProgress.added} added · {folderSyncProgress.moved} updated
                          {(folderSyncProgress.geocoded ?? 0) > 0
                            ? ` · ${folderSyncProgress.geocoded} locations`
                            : ''}
                          {` · ${folderSyncProgress.skipped} skipped`}
                          {folderSyncProgress.errors > 0 ? ` · ${folderSyncProgress.errors} failed` : ''}
                        </span>
                      )}
                    </div>
                    {(folderSyncProgress.statusText || folderSyncProgress.currentFile) && (
                      <p className="mt-1 truncate text-[11px] text-white/55">
                        {folderSyncProgress.statusText ? `${folderSyncProgress.statusText} ` : ''}
                        {folderSyncProgress.currentFile || ''}
                      </p>
                    )}
                    {folderSyncProgress.total > 0 && (
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                        <div
                          className="h-full rounded-full bg-white transition-all duration-150"
                          style={{
                            width: `${Math.min(
                              100,
                              Math.round(
                                (folderSyncProgress.current / folderSyncProgress.total) * 100
                              )
                            )}%`,
                          }}
                        />
                      </div>
                    )}
                  </div>
                )}

                {folderSyncNotice && (
                  <p className="mt-2 text-xs text-emerald-300">{folderSyncNotice}</p>
                )}
                {folderSyncError && (
                  <p className="mt-2 text-xs text-red-300">{folderSyncError}</p>
                )}
                {photoQrNotice && (
                  <p className="mt-2 text-xs text-emerald-300">{photoQrNotice}</p>
                )}

                <input
                  ref={multiPhotoInputRef}
                  type="file"
                  accept="*/*"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    const picked = e.target.files ? Array.from(e.target.files) : [];
                    e.target.value = '';
                    if (picked.length > 0) {
                      void handleFiles(picked);
                    }
                  }}
                />
                <input
                  ref={folderInputRef}
                  type="file"
                  accept="*/*"
                  multiple
                  {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
                  className="hidden"
                  onChange={(e) => {
                    const picked = e.target.files ? Array.from(e.target.files) : [];
                    e.target.value = '';
                    if (picked.length > 0) {
                      void runFolderSyncFromEntries(picked);
                    }
                  }}
                />
              </div>

              {/* Custom Image URLs */}
              <div className="space-y-2 rounded-xl border border-white/12 bg-white/[0.04] p-2.5">
                <div>
                  <h3 className="text-sm font-medium text-white">
                    Add Custom Image URL ({customUrlWallpapers.length} saved)
                  </h3>
                  <p className="mt-0.5 text-xs text-white/60">
                    Paste a direct landscape image link. Press Back or Left/Up arrows at the start of any field to move focus cleanly.
                  </p>
                </div>

                {(() => {
                  const submitCustomUrl = () => {
                    const trimmed = urlInput.trim();
                    if (!isSafeHttpUrl(trimmed)) {
                      setUrlError('Enter a valid http:// or https:// image URL.');
                      return;
                    }
                    const cleanAlbum = normalizeAlbumName(urlAlbumInput);
                    const albumKey = getAlbumPoolKey(cleanAlbum);
                    setUrlError(null);
                    onAddCustomUrl(
                      trimmed,
                      titleInput.trim() || 'Custom Backdrop',
                      creatorInput.trim() || 'Web Image',
                      cleanAlbum || undefined
                    );
                    setUrlInput('');
                    setTitleInput('');
                    setCreatorInput('');
                    setUrlAlbumInput('');
                    setBrowseFilter(albumKey ? `album:${albumKey}` : 'custom-urls');
                    setFocus('ap-tab-images');
                    setSectionTab('images');
                  };

                  const handleUrlInputKeyDown = (
                    e: React.KeyboardEvent<HTMLInputElement>
                  ) => {
                    if (
                      e.key === 'Enter' &&
                      isActivelyEditingTextElement(e.currentTarget)
                    ) {
                      e.preventDefault();
                      armTextInputBorderOnly(e.currentTarget);
                      submitCustomUrl();
                    }
                  };

                  const handleUrlMetaKeyDown = (
                    e: React.KeyboardEvent<HTMLInputElement>
                  ) => {
                    if (
                      e.key === 'Enter' &&
                      isActivelyEditingTextElement(e.currentTarget)
                    ) {
                      e.preventDefault();
                      armTextInputBorderOnly(e.currentTarget);
                    }
                  };

                  return (
                    <>
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <input
                          ref={setControlRef('ap-url-input')}
                          type="text"
                          inputMode="url"
                          value={urlInput}
                          data-tv-focus={focusedId === 'ap-url-input' ? 'true' : undefined}
                          onFocus={() => setFocus('ap-url-input')}
                          onKeyDown={handleUrlInputKeyDown}
                          onChange={(e) => {
                            setUrlInput(e.target.value);
                            if (urlError) setUrlError(null);
                            if (urlPasteNotice) setUrlPasteNotice(null);
                          }}
                          placeholder="https://example.com/backdrop.jpg"
                          aria-label="Image URL"
                          className="min-h-[36px] flex-1 rounded-xl border border-white/15 bg-black/40 px-3 text-sm text-white placeholder:text-white/40 focus:border-white/50 focus:outline-none"
                        />
                        <button
                          ref={(el) => {
                            customUrlQrBtnRef.current = el;
                            controlRefs.current['ap-url-qr'] = el;
                          }}
                          type="button"
                          data-tv-focus={focusedId === 'ap-url-qr' ? 'true' : undefined}
                          onFocus={() => setFocus('ap-url-qr')}
                          onClick={() => {
                            setFocus('ap-url-qr');
                            setShowUrlQrModal(true);
                          }}
                          className="inline-flex min-h-[36px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-white/15 bg-white/8 px-3 text-xs font-medium text-white hover:bg-white/15"
                        >
                          <QrCode size={14} />
                          <span>Phone QR</span>
                        </button>
                        <button
                          ref={(el) => {
                            customUrlAddBtnRef.current = el;
                            controlRefs.current['ap-url-add'] = el;
                          }}
                          type="button"
                          data-tv-focus={focusedId === 'ap-url-add' ? 'true' : undefined}
                          onFocus={() => setFocus('ap-url-add')}
                          onClick={() => {
                            setFocus('ap-url-add');
                            submitCustomUrl();
                          }}
                          className="inline-flex min-h-[36px] shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-white px-3.5 text-xs font-semibold text-[#07080A] hover:bg-white/90"
                        >
                          <LinkIcon size={14} />
                          <span>Add Image URL</span>
                        </button>
                      </div>

                      {urlError && <p className="text-xs text-amber-300">{urlError}</p>}
                      {urlPasteNotice && !urlError && (
                        <p className="text-xs text-emerald-300">{urlPasteNotice}</p>
                      )}

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        <input
                          ref={setControlRef('ap-url-title-input')}
                          type="text"
                          value={titleInput}
                          data-tv-focus={focusedId === 'ap-url-title-input' ? 'true' : undefined}
                          onFocus={() => setFocus('ap-url-title-input')}
                          onKeyDown={handleUrlMetaKeyDown}
                          onChange={(e) => setTitleInput(e.target.value)}
                          maxLength={80}
                          placeholder="Title (optional)"
                          aria-label="Custom image title"
                          className="min-h-[36px] rounded-xl border border-white/15 bg-black/40 px-3 text-xs text-white placeholder:text-white/40 focus:border-white/50 focus:outline-none"
                        />
                        <input
                          ref={setControlRef('ap-url-author-input')}
                          type="text"
                          value={creatorInput}
                          data-tv-focus={focusedId === 'ap-url-author-input' ? 'true' : undefined}
                          onFocus={() => setFocus('ap-url-author-input')}
                          onKeyDown={handleUrlMetaKeyDown}
                          onChange={(e) => setCreatorInput(e.target.value)}
                          maxLength={64}
                          placeholder="Author (optional)"
                          aria-label="Custom image author"
                          className="min-h-[36px] rounded-xl border border-white/15 bg-black/40 px-3 text-xs text-white placeholder:text-white/40 focus:border-white/50 focus:outline-none"
                        />
                        <input
                          ref={setControlRef('ap-url-album-input')}
                          type="text"
                          value={urlAlbumInput}
                          data-tv-focus={focusedId === 'ap-url-album-input' ? 'true' : undefined}
                          onFocus={() => setFocus('ap-url-album-input')}
                          onKeyDown={handleUrlMetaKeyDown}
                          onChange={(e) => setUrlAlbumInput(e.target.value)}
                          maxLength={48}
                          placeholder="Album (optional, e.g. Autumn)"
                          aria-label="Custom image album"
                          className="min-h-[36px] rounded-xl border border-white/15 bg-black/40 px-3 text-xs text-white placeholder:text-white/40 focus:border-white/50 focus:outline-none"
                        />
                      </div>

                      {namedAlbums.length > 0 && (
                        <div className="space-y-1">
                          <div className="text-[11px] font-medium text-white/65">
                            Quick-Pick Existing Album
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {namedAlbums.map((album) => {
                              const active = getAlbumPoolKey(urlAlbumInput) === album.key;
                              const pickId = `ap-url-album-pick-${album.key}`;
                              return (
                                <button
                                  key={album.key}
                                  ref={setControlRef(pickId)}
                                  type="button"
                                  data-tv-focus={focusedId === pickId ? 'true' : undefined}
                                  onFocus={() => setFocus(pickId)}
                                  onClick={() => {
                                    setFocus(pickId);
                                    setUrlAlbumInput((prev) =>
                                      getAlbumPoolKey(prev) === album.key ? '' : album.label
                                    );
                                  }}
                                  className={`inline-flex min-h-[32px] items-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 text-xs font-medium transition-colors ${
                                    active
                                      ? 'bg-white font-semibold text-[#07080A]'
                                      : 'border border-white/15 bg-white/5 text-white/80 hover:bg-white/12'
                                  }`}
                                >
                                  <span className="max-w-[160px] truncate">{album.label}</span>
                                  <span
                                    className={`tabular-nums text-[11px] ${
                                      active ? 'text-[#07080A]/70' : 'text-white/50'
                                    }`}
                                  >
                                    {album.count}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            </div>
          )}

          {sectionTab === 'search' && (() => {
            const importSelectedSearchResults = () => {
              if (selectedSearchItems.length === 0) return;
              const cleanAlbum = normalizeAlbumName(searchAlbumInput);
              const albumKey = getAlbumPoolKey(cleanAlbum);
              onAddCustomUrlBatch(
                selectedSearchItems.map((item) => ({
                  url: item.imageUrl,
                  sourceUrl: item.sourceUrl,
                  title: item.title,
                  creator: item.creator,
                  licenseLabel: item.licenseLabel,
                  ...(item.description ? { description: item.description } : {}),
                  ...(typeof item.latitude === 'number' ? { latitude: item.latitude } : {}),
                  ...(typeof item.longitude === 'number' ? { longitude: item.longitude } : {}),
                  ...(item.takenAt ? { takenAt: item.takenAt } : {}),
                })),
                cleanAlbum || undefined,
                searchWeatherTags
              );
              setSelectedSearchIds({});
              setSearchResults([]);
              setActiveSearchQuery('');
              setSearchPage(1);
              setHasMoreSearchResults(false);
              setSearchInfoNotice(null);
              setSearchAlbumInput('');
              setBrowseFilter(albumKey ? `album:${albumKey}` : 'custom-urls');
              setFocus('ap-tab-images');
              setSectionTab('images');
            };

            const toggleSelectAllSearchResults = () => {
              const allTicked =
                searchResults.length > 0 &&
                searchResults.every((r) => selectedSearchIds[r.id]);
              if (allTicked) {
                setSelectedSearchIds({});
              } else {
                const next: Record<string, boolean> = {};
                for (const r of searchResults) next[r.id] = true;
                setSelectedSearchIds(next);
              }
            };

            const normalizedSearchAlbumKey = getAlbumPoolKey(searchAlbumInput);
            const allSearchTicked =
              searchResults.length > 0 &&
              searchResults.every((r) => selectedSearchIds[r.id]);

            return (
              <div className="space-y-2">
                {/* Query & Phone QR Search Bar */}
                <div className="space-y-2 rounded-xl border border-white/12 bg-white/[0.04] p-2.5">
                  <div>
                    <h3 className="font-display text-sm font-semibold text-white">
                      Search Public Image Archives (16:9 HD)
                    </h3>
                    <p className="mt-0.5 text-xs text-white/60">
                      Search Wikimedia Commons, Openverse, Poly Haven (CC0), NASA &amp; open museums directly without a TV browser, or scan Phone QR to type or pick from your phone. Filtered to landscape HD (1280×720+ at 16:9) &amp; free public-use licenses (CC0, Public Domain, CC BY / BY-SA with creator credit) · Powered by Poly Haven.
                    </p>
                  </div>

                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      ref={setControlRef('ap-search-input')}
                      type="text"
                      value={searchQuery}
                      data-tv-focus={focusedId === 'ap-search-input' ? 'true' : undefined}
                      onFocus={() => setFocus('ap-search-input')}
                      onKeyDown={(e) => {
                        if (
                          e.key === 'Enter' &&
                          isActivelyEditingTextElement(e.currentTarget)
                        ) {
                          e.preventDefault();
                          armTextInputBorderOnly(e.currentTarget);
                          void runImageSearch();
                        }
                      }}
                      onChange={(e) => {
                        setSearchQuery(e.target.value);
                        if (searchError) setSearchError(null);
                      }}
                      maxLength={100}
                      placeholder="Search keywords (e.g. aurora borealis, autumn forest)"
                      aria-label="Search public image archives"
                      className="min-h-[36px] flex-1 rounded-xl border border-white/15 bg-black/40 px-3 text-sm text-white placeholder:text-white/40 focus:border-white/50 focus:outline-none"
                    />
                    <button
                      ref={(el) => {
                        searchQrBtnRef.current = el;
                        controlRefs.current['ap-search-qr'] = el;
                      }}
                      type="button"
                      data-tv-focus={focusedId === 'ap-search-qr' ? 'true' : undefined}
                      onFocus={() => setFocus('ap-search-qr')}
                      onClick={() => {
                        setFocus('ap-search-qr');
                        setShowSearchQrModal(true);
                      }}
                      className="inline-flex min-h-[36px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-white/15 bg-white/8 px-3 text-xs font-medium text-white hover:bg-white/15"
                    >
                      <QrCode size={14} />
                      <span>Phone QR Search</span>
                    </button>
                    <button
                      ref={setControlRef('ap-search-btn')}
                      type="button"
                      disabled={searchingImages}
                      data-tv-focus={focusedId === 'ap-search-btn' ? 'true' : undefined}
                      onFocus={() => setFocus('ap-search-btn')}
                      onClick={() => {
                        setFocus('ap-search-btn');
                        void runImageSearch();
                      }}
                      className="inline-flex min-h-[36px] shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-white px-3.5 text-xs font-semibold text-[#07080A] hover:bg-white/90 disabled:opacity-50"
                    >
                      {searchingImages ? (
                        <RefreshCw size={14} className="animate-spin" />
                      ) : (
                        <Search size={14} />
                      )}
                      <span>{searchingImages ? 'Searching…' : 'Search Images'}</span>
                    </button>
                  </div>

                  {/* Compact Single-Stop Search Source Filter Button */}
                  <div className="flex flex-wrap items-center gap-2.5 border-t border-white/10 pt-2">
                    <button
                      ref={(el) => {
                        sourceFilterBtnRef.current = el;
                        controlRefs.current['ap-search-filter-sources'] = el;
                      }}
                      type="button"
                      aria-haspopup="dialog"
                      aria-expanded={openFilterMenu === 'sources'}
                      aria-label="Filter search sources"
                      data-tv-focus={
                        focusedId === 'ap-search-filter-sources' ? 'true' : undefined
                      }
                      onFocus={() => setFocus('ap-search-filter-sources')}
                      onClick={() => {
                        setFilterMenuFocus('fm-opt-all');
                        setFocus('ap-search-filter-sources');
                        setOpenFilterMenu('sources');
                      }}
                      className="inline-flex min-h-[36px] shrink-0 items-center justify-between gap-2 whitespace-nowrap rounded-xl border border-white/15 bg-[#161B26] px-3 text-xs font-medium text-white hover:border-white/30 hover:bg-[#1C2230]"
                    >
                      <SlidersHorizontal size={14} className="shrink-0 text-white/70" />
                      <span className="tabular-nums">
                        {selectedSearchSources.length === SEARCH_ARCHIVE_SOURCES.length
                          ? `Filter Sources: All (${SEARCH_ARCHIVE_SOURCES.length})`
                          : selectedSearchSources.length === 0
                          ? 'Filter Sources: None Selected'
                          : selectedSearchSources.length === 1
                          ? `Filter Sources: ${selectedSearchSources[0]}`
                          : `Filter Sources: ${selectedSearchSources.length} of ${SEARCH_ARCHIVE_SOURCES.length}`}
                      </span>
                      <ChevronDown size={14} className="shrink-0 text-white/65" />
                    </button>

                    <span className="min-w-0 flex-1 truncate text-[11px] text-white/55">
                      {selectedSearchSources.length === 0
                        ? 'Select at least one public archive to search'
                        : selectedSearchSources.join(' · ')}
                    </span>
                  </div>

                  {/* Destination Album & Weather Tags */}
                  <div className="space-y-2 border-t border-white/10 pt-2">
                    <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-2.5">
                      <input
                        ref={setControlRef('ap-search-album-input')}
                        type="text"
                        value={searchAlbumInput}
                        data-tv-focus={focusedId === 'ap-search-album-input' ? 'true' : undefined}
                        onFocus={() => setFocus('ap-search-album-input')}
                        onKeyDown={(e) => {
                          if (
                            e.key === 'Enter' &&
                            isActivelyEditingTextElement(e.currentTarget)
                          ) {
                            e.preventDefault();
                            armTextInputBorderOnly(e.currentTarget);
                          }
                        }}
                        onChange={(e) => setSearchAlbumInput(e.target.value)}
                        maxLength={48}
                        placeholder="Album name (optional, e.g. Autumn, Space)"
                        aria-label="Destination album for added search images"
                        className="min-h-[36px] flex-1 rounded-xl border border-white/15 bg-black/40 px-3 text-xs text-white placeholder:text-white/40 focus:border-white/50 focus:outline-none sm:max-w-xs"
                      />
                      <span className="text-[11px] text-white/55">
                        {normalizeAlbumName(searchAlbumInput)
                          ? `Added images will group under Album: ${normalizeAlbumName(searchAlbumInput)}`
                          : 'Optional: type a new album name or quick-pick an existing album'}
                      </span>
                    </div>

                    {namedAlbums.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-[11px] font-medium text-white/65">
                          Quick-Pick Existing Album
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {namedAlbums.map((album) => {
                            const active = normalizedSearchAlbumKey === album.key;
                            const pickId = `ap-search-album-pick-${album.key}`;
                            return (
                              <button
                                key={album.key}
                                ref={setControlRef(pickId)}
                                type="button"
                                data-tv-focus={focusedId === pickId ? 'true' : undefined}
                                onFocus={() => setFocus(pickId)}
                                onClick={() => {
                                  setFocus(pickId);
                                  setSearchAlbumInput((prev) =>
                                    getAlbumPoolKey(prev) === album.key ? '' : album.label
                                  );
                                }}
                                className={`inline-flex min-h-[32px] items-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 text-xs font-medium transition-colors ${
                                  active
                                    ? 'bg-white font-semibold text-[#07080A]'
                                    : 'border border-white/15 bg-white/5 text-white/80 hover:bg-white/12'
                                }`}
                              >
                                <span className="max-w-[160px] truncate">{album.label}</span>
                                <span
                                  className={`tabular-nums text-[11px] ${
                                    active ? 'text-[#07080A]/70' : 'text-white/50'
                                  }`}
                                >
                                  {album.count}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-white/65">
                          Weather Moods for Added Images
                        </span>
                        <span className="tabular-nums text-[11px] text-white/55">
                          {selectedSearchItems.length} of {searchResults.length} ticked
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {WEATHER_TAG_OPTIONS.map((opt) => {
                          const active = searchWeatherTags.includes(opt.id);
                          const btnId = `ap-search-wtag-${opt.id}`;
                          return (
                            <button
                              key={opt.id}
                              ref={setControlRef(btnId)}
                              type="button"
                              data-tv-focus={focusedId === btnId ? 'true' : undefined}
                              onFocus={() => setFocus(btnId)}
                              onClick={() => {
                                setFocus(btnId);
                                setSearchWeatherTags((prev) =>
                                  toggleItemWeatherTag(prev, opt.id)
                                );
                              }}
                              className={`min-h-[34px] whitespace-nowrap rounded-xl px-2.5 text-xs font-medium transition-colors ${
                                active
                                  ? 'bg-white font-semibold text-[#07080A]'
                                  : 'border border-white/15 bg-white/5 text-white/75 hover:bg-white/12'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {searchError && <p className="text-xs text-amber-300">{searchError}</p>}
                  {searchInfoNotice && !searchError && (
                    <p className="text-xs text-emerald-300">{searchInfoNotice}</p>
                  )}
                </div>

                {/* Selection Bar + 16:9 Multi-Select Results Grid + Load More */}
                {searchResults.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/25 px-3 py-2">
                      <span className="tabular-nums text-xs text-white/75">
                        {searchResults.length} landscape HD{' '}
                        {searchResults.length === 1 ? 'result' : 'results'} ·{' '}
                        {selectedSearchItems.length} selected
                        {normalizeAlbumName(searchAlbumInput)
                          ? ` · Album: ${normalizeAlbumName(searchAlbumInput)}`
                          : ''}
                      </span>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          ref={setControlRef('ap-search-select-all')}
                          type="button"
                          data-tv-focus={
                            focusedId === 'ap-search-select-all' ? 'true' : undefined
                          }
                          onFocus={() => setFocus('ap-search-select-all')}
                          onClick={() => {
                            setFocus('ap-search-select-all');
                            toggleSelectAllSearchResults();
                          }}
                          className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/15 bg-white/8 px-3 text-xs font-medium text-white hover:bg-white/15"
                        >
                          <span>{allSearchTicked ? 'Clear Ticks' : 'Select All'}</span>
                        </button>

                        {selectedSearchItems.length > 0 && (
                          <button
                            ref={setControlRef('ap-search-import')}
                            type="button"
                            data-tv-focus={
                              focusedId === 'ap-search-import' ? 'true' : undefined
                            }
                            onFocus={() => setFocus('ap-search-import')}
                            onClick={importSelectedSearchResults}
                            className="inline-flex min-h-[36px] shrink-0 items-center gap-2 whitespace-nowrap rounded-xl bg-white px-3.5 text-xs font-semibold text-[#07080A] hover:bg-white/90"
                          >
                            <Check size={14} />
                            <span className="tabular-nums">
                              Add Selected ({selectedSearchItems.length})
                            </span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Widescreen 16:9 Windowed Multi-Select Results Grid */}
                    <div ref={searchGridTopRef} className="space-y-2.5">
                      {searchWindowStartRow > 0 && (
                        <div
                          aria-hidden="true"
                          style={{ height: searchWindowStartRow * (measuredRowHeight + 10) }}
                        />
                      )}
                      {Array.from(
                        { length: Math.max(0, searchWindowEndRow - searchWindowStartRow) },
                        (_, offset) => {
                          const rowIndex = searchWindowStartRow + offset;
                          const sliceStart = rowIndex * gridCols;
                          const rowItems = searchResults.slice(sliceStart, sliceStart + gridCols);
                          return (
                            <div
                              key={`search-row-${rowIndex}`}
                              ref={offset === 0 ? sampleGridRowRef : undefined}
                              data-album-grid-row="true"
                              className="grid grid-cols-2 gap-2.5 sm:grid-cols-3"
                            >
                              {rowItems.map((item) => {
                                const resolvedPreview = resolveWallpaperThumbnailUrl(
                                  item.previewUrl
                                );
                                const resolvedFull = resolveWallpaperThumbnailUrl(
                                  item.imageUrl
                                );
                                const useFallbackSrc =
                                  Boolean(fallbackPreviewIds[item.id]) &&
                                  Boolean(resolvedFull) &&
                                  resolvedFull !== resolvedPreview;
                                const activeSrc = useFallbackSrc
                                  ? resolvedFull
                                  : resolvedPreview || resolvedFull;
                                const cardFocusId = `ap-search-card-${item.id}`;
                                return (
                                  <SearchGridCard
                                    key={item.id}
                                    item={item}
                                    ticked={Boolean(selectedSearchIds[item.id])}
                                    isFocused={focusedId === cardFocusId}
                                    activeSrc={activeSrc}
                                    useFallbackSrc={useFallbackSrc}
                                    canFallbackToFull={Boolean(
                                      resolvedFull && resolvedFull !== resolvedPreview
                                    )}
                                    isBroken={Boolean(brokenSearchIds[item.id])}
                                    setCardRef={setControlRef(cardFocusId)}
                                    onFocusCard={handleSearchCardFocus}
                                    onToggleCard={handleSearchCardToggle}
                                    onFallbackOrBroken={handleSearchFallbackOrBroken}
                                  />
                                );
                              })}
                            </div>
                          );
                        }
                      )}
                      {totalSearchRows - searchWindowEndRow > 0 && (
                        <div
                          aria-hidden="true"
                          style={{
                            height:
                              (totalSearchRows - searchWindowEndRow) *
                              (measuredRowHeight + 10),
                          }}
                        />
                      )}
                    </div>

                    {/* Bottom Pagination & Quick Add Bar */}
                    {(hasMoreSearchResults || searchingMore || selectedSearchItems.length > 0) && (
                      <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                        {(hasMoreSearchResults || searchingMore) && (
                          <button
                            ref={setControlRef('ap-search-load-more')}
                            type="button"
                            disabled={searchingMore}
                            data-tv-focus={
                              focusedId === 'ap-search-load-more' ? 'true' : undefined
                            }
                            onFocus={() => setFocus('ap-search-load-more')}
                            onClick={() => {
                              setFocus('ap-search-load-more');
                              void loadMoreSearchResults();
                            }}
                            className="inline-flex min-h-[36px] shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-white/20 bg-white/8 px-4 text-xs font-semibold text-white hover:bg-white/15 disabled:opacity-50"
                          >
                            <RefreshCw
                              size={14}
                              className={searchingMore ? 'animate-spin' : ''}
                            />
                            <span>
                              {searchingMore ? 'Loading More…' : 'More Results'}
                            </span>
                          </button>
                        )}

                        {selectedSearchItems.length > 0 && (
                          <button
                            ref={setControlRef('ap-search-import-bottom')}
                            type="button"
                            data-tv-focus={
                              focusedId === 'ap-search-import-bottom' ? 'true' : undefined
                            }
                            onFocus={() => setFocus('ap-search-import-bottom')}
                            onClick={importSelectedSearchResults}
                            className="inline-flex min-h-[36px] shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-white px-4 text-xs font-semibold text-[#07080A] hover:bg-white/90"
                          >
                            <Check size={14} />
                            <span className="tabular-nums">
                              Add Selected ({selectedSearchItems.length})
                            </span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })()}
          </div>
        </div>
      </div>

      {/* Category, Weather & Search Source Filter Popover Sub-Dialogs */}
      {openFilterMenu && (
        <div
            onClick={() => {
              const trigger =
                openFilterMenu === 'category'
                  ? categoryBtnRef.current
                  : openFilterMenu === 'weather'
                  ? weatherBtnRef.current
                  : openFilterMenu === 'imageSource'
                  ? imageSourceBtnRef.current
                  : sourceFilterBtnRef.current;
              const targetFocusId =
                openFilterMenu === 'category'
                  ? 'ap-filter-category'
                  : openFilterMenu === 'weather'
                  ? 'ap-filter-weather'
                  : openFilterMenu === 'imageSource'
                  ? 'ap-filter-source'
                  : 'ap-search-filter-sources';
              setFilterMenuFocus(null);
              setOpenFilterMenu(null);
              setFocus(targetFocusId);
              requestAnimationFrame(() => trigger?.focus({ preventScroll: true }));
            }}
            className="fixed inset-0 z-[60] flex items-center justify-center bg-black/65 p-3 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            aria-label={
              openFilterMenu === 'category'
                ? 'Select Album Category'
                : openFilterMenu === 'weather'
                ? 'Select Weather Filter'
                : openFilterMenu === 'imageSource'
                ? 'Select Image Source'
                : 'Filter Search Sources'
            }
            data-react-focus-managed="true"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="tv-surface flex max-h-[88vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-white/20 bg-[#111520]/95 shadow-2xl backdrop-blur-2xl sm:rounded-3xl"
            >
              <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 px-4 py-2.5">
                <div className="min-w-0 flex-1">
                  <h3 className="font-display truncate text-sm font-semibold text-white sm:text-base">
                    {openFilterMenu === 'category'
                      ? 'Filter by Category'
                      : openFilterMenu === 'weather'
                      ? 'Filter by Weather'
                      : openFilterMenu === 'imageSource'
                      ? 'Filter by Source'
                      : 'Filter by Search Source'}
                  </h3>
                  {openFilterMenu === 'sources' && (
                    <p className="mt-0.5 tabular-nums text-[11px] text-white/60">
                      {selectedSearchSources.length} of {SEARCH_ARCHIVE_SOURCES.length} archives active
                    </p>
                  )}
                </div>
                <button
                  ref={setFilterMenuControlRef('fm-close')}
                  type="button"
                  data-dialog-close="true"
                  data-tv-focus={filterMenuFocusedId === 'fm-close' ? 'true' : undefined}
                  onFocus={() => setFilterMenuFocus('fm-close')}
                  onClick={() => {
                    const trigger =
                      openFilterMenu === 'category'
                        ? categoryBtnRef.current
                        : openFilterMenu === 'weather'
                        ? weatherBtnRef.current
                        : openFilterMenu === 'imageSource'
                        ? imageSourceBtnRef.current
                        : sourceFilterBtnRef.current;
                    const targetFocusId =
                      openFilterMenu === 'category'
                        ? 'ap-filter-category'
                        : openFilterMenu === 'weather'
                        ? 'ap-filter-weather'
                        : openFilterMenu === 'imageSource'
                        ? 'ap-filter-source'
                        : 'ap-search-filter-sources';
                    setFilterMenuFocus(null);
                    setOpenFilterMenu(null);
                    setFocus(targetFocusId);
                    requestAnimationFrame(() => trigger?.focus({ preventScroll: true }));
                  }}
                  aria-label="Close filter dropdown"
                  className="flex min-h-[34px] min-w-[34px] shrink-0 items-center justify-center rounded-xl text-white/75 hover:bg-white/10 hover:text-white"
                >
                  <X size={17} />
                </button>
              </div>

              <div className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2.5 sm:p-3">
                {openFilterMenu === 'sources' ? (
                  <>
                    {(() => {
                      const allSourcesOn =
                        selectedSearchSources.length === SEARCH_ARCHIVE_SOURCES.length;
                      return (
                        <button
                          ref={setFilterMenuControlRef('fm-opt-all')}
                          type="button"
                          data-autofocus="true"
                          data-tv-focus={
                            filterMenuFocusedId === 'fm-opt-all' ? 'true' : undefined
                          }
                          onFocus={() => setFilterMenuFocus('fm-opt-all')}
                          onClick={() => {
                            if (searchError) setSearchError(null);
                            setSelectedSearchSources(
                              allSourcesOn ? [] : SEARCH_ARCHIVE_SOURCES.map((s) => s.id)
                            );
                          }}
                          className={`flex min-h-[36px] w-full items-center justify-between gap-2.5 rounded-xl px-3 py-1.5 text-left text-xs font-semibold transition-colors sm:text-sm ${
                            allSourcesOn
                              ? 'bg-white text-[#07080A]'
                              : 'border border-white/15 bg-white/8 text-white hover:bg-white/14'
                          }`}
                        >
                          <span className="flex items-center gap-2.5">
                            <span
                              aria-hidden="true"
                              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                                allSourcesOn
                                  ? 'border-[#07080A] bg-[#07080A]'
                                  : 'border-white/45 bg-transparent'
                              }`}
                            >
                              {allSourcesOn && (
                                <span className="h-1.5 w-1.5 rounded-full bg-white" />
                              )}
                            </span>
                            <span>{allSourcesOn ? 'Clear All Sources' : 'Select All Sources'}</span>
                          </span>
                          <span
                            className={`tabular-nums text-xs ${
                              allSourcesOn ? 'text-[#07080A]/75' : 'text-white/55'
                            }`}
                          >
                            {selectedSearchSources.length}/{SEARCH_ARCHIVE_SOURCES.length}
                          </span>
                        </button>
                      );
                    })()}

                    <div className="my-1 border-t border-white/10" />

                    {SEARCH_ARCHIVE_SOURCES.map((src, idx) => {
                      const selected = selectedSearchSources.includes(src.id);
                      const controlId = `fm-opt-${idx}`;
                      return (
                        <button
                          ref={setFilterMenuControlRef(controlId)}
                          key={src.id}
                          type="button"
                          role="menuitemcheckbox"
                          aria-checked={selected}
                          data-tv-focus={
                            filterMenuFocusedId === controlId ? 'true' : undefined
                          }
                          onFocus={() => setFilterMenuFocus(controlId)}
                          onClick={() => {
                            if (searchError) setSearchError(null);
                            setSelectedSearchSources((prev) =>
                              prev.includes(src.id)
                                ? prev.filter((item) => item !== src.id)
                                : [...prev, src.id]
                            );
                          }}
                          className={`flex min-h-[36px] w-full items-center justify-between gap-2.5 rounded-xl px-3 py-1.5 text-left text-xs transition-colors sm:text-sm ${
                            selected
                              ? 'bg-white/14 font-medium text-white ring-1 ring-white/25'
                              : 'bg-white/5 text-white/65 hover:bg-white/10 hover:text-white'
                          }`}
                        >
                          <span className="flex min-w-0 flex-1 items-center gap-2.5 truncate">
                            <span
                              aria-hidden="true"
                              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-colors ${
                                selected
                                  ? 'border-white bg-white'
                                  : 'border-white/35 bg-transparent'
                              }`}
                            >
                              {selected && (
                                <span className="h-1.5 w-1.5 rounded-full bg-[#07080A]" />
                              )}
                            </span>
                            <span className="truncate">{src.label}</span>
                          </span>
                          <span
                            className={`shrink-0 text-[11px] ${
                              selected ? 'text-white/85' : 'text-white/40'
                            }`}
                          >
                            {selected ? 'Active' : 'Off'}
                          </span>
                        </button>
                      );
                    })}

                    <div className="pt-2">
                      <button
                        ref={setFilterMenuControlRef('fm-done')}
                        type="button"
                        data-tv-focus={filterMenuFocusedId === 'fm-done' ? 'true' : undefined}
                        onFocus={() => setFilterMenuFocus('fm-done')}
                        onClick={() => {
                          setFilterMenuFocus(null);
                          setOpenFilterMenu(null);
                          setFocus('ap-search-filter-sources');
                          requestAnimationFrame(() =>
                            sourceFilterBtnRef.current?.focus({ preventScroll: true })
                          );
                        }}
                        className="flex min-h-[36px] w-full items-center justify-center rounded-xl bg-white px-4 text-xs font-semibold text-[#07080A] hover:bg-white/90 sm:text-sm"
                      >
                        Done
                      </button>
                    </div>
                  </>
                ) : openFilterMenu === 'imageSource'
                  ? imageSourceOptions.map((opt, idx) => {
                      const selected = imageSourceFilter === opt.value;
                      const controlId = `fm-opt-${idx}`;
                      return (
                        <button
                          ref={setFilterMenuControlRef(controlId)}
                          key={opt.value}
                          type="button"
                          data-autofocus={selected ? 'true' : undefined}
                          data-tv-focus={
                            filterMenuFocusedId === controlId ? 'true' : undefined
                          }
                          onFocus={() => setFilterMenuFocus(controlId)}
                          onClick={() => {
                            setImageSourceFilter(opt.value);
                            setActionCardId(null);
                            setFilterMenuFocus(null);
                            setOpenFilterMenu(null);
                            setFocus('ap-filter-source');
                            requestAnimationFrame(() =>
                              imageSourceBtnRef.current?.focus({ preventScroll: true })
                            );
                          }}
                          className={`flex min-h-[36px] w-full items-center justify-between gap-2.5 rounded-xl px-3 py-1.5 text-left text-xs transition-colors sm:text-sm ${
                            selected
                              ? 'bg-white font-semibold text-[#07080A]'
                              : 'bg-white/5 text-white/85 hover:bg-white/12 hover:text-white'
                          }`}
                        >
                          <span className="flex min-w-0 flex-1 items-center gap-2 truncate">
                            {selected && <Check size={14} strokeWidth={2.8} className="shrink-0" />}
                            <span className="truncate">{opt.label}</span>
                          </span>
                          <span
                            className={`shrink-0 text-xs tabular-nums ${
                              selected ? 'text-[#07080A]/75' : 'text-white/50'
                            }`}
                          >
                            {opt.count}
                          </span>
                        </button>
                      );
                    })
                  : openFilterMenu === 'category'
                  ? categoryOptions.map((opt, idx) => {
                      const selected = browseFilter === opt.value;
                      const controlId = `fm-opt-${idx}`;
                      return (
                        <button
                          ref={setFilterMenuControlRef(controlId)}
                          key={opt.value}
                          type="button"
                          data-autofocus={selected ? 'true' : undefined}
                          data-tv-focus={
                            filterMenuFocusedId === controlId ? 'true' : undefined
                          }
                          onFocus={() => setFilterMenuFocus(controlId)}
                          onClick={() => {
                            setBrowseFilter(opt.value);
                            setActionCardId(null);
                            setFilterMenuFocus(null);
                            setOpenFilterMenu(null);
                            setFocus('ap-filter-category');
                            requestAnimationFrame(() =>
                              categoryBtnRef.current?.focus({ preventScroll: true })
                            );
                          }}
                          className={`flex min-h-[36px] w-full items-center justify-between gap-2.5 rounded-xl px-3 py-1.5 text-left text-xs transition-colors sm:text-sm ${
                            selected
                              ? 'bg-white font-semibold text-[#07080A]'
                              : 'bg-white/5 text-white/85 hover:bg-white/12 hover:text-white'
                          }`}
                        >
                          <span className="flex min-w-0 flex-1 items-center gap-2 truncate">
                            {selected && <Check size={14} strokeWidth={2.8} className="shrink-0" />}
                            <span className="truncate">{opt.label}</span>
                          </span>
                          <span
                            className={`shrink-0 text-xs tabular-nums ${
                              selected ? 'text-[#07080A]/75' : 'text-white/50'
                            }`}
                          >
                            {opt.count}
                          </span>
                        </button>
                      );
                    })
                  : weatherOptions.map((opt, idx) => {
                      const selected = weatherFilter === opt.value;
                      const controlId = `fm-opt-${idx}`;
                      return (
                        <button
                          ref={setFilterMenuControlRef(controlId)}
                          key={opt.value}
                          type="button"
                          data-autofocus={selected ? 'true' : undefined}
                          data-tv-focus={
                            filterMenuFocusedId === controlId ? 'true' : undefined
                          }
                          onFocus={() => setFilterMenuFocus(controlId)}
                          onClick={() => {
                            setWeatherFilter(opt.value);
                            setActionCardId(null);
                            setFilterMenuFocus(null);
                            setOpenFilterMenu(null);
                            setFocus('ap-filter-weather');
                            requestAnimationFrame(() =>
                              weatherBtnRef.current?.focus({ preventScroll: true })
                            );
                          }}
                          className={`flex min-h-[36px] w-full items-center justify-between gap-2.5 rounded-xl px-3 py-1.5 text-left text-xs transition-colors sm:text-sm ${
                            selected
                              ? 'bg-white font-semibold text-[#07080A]'
                              : 'bg-white/5 text-white/85 hover:bg-white/12 hover:text-white'
                          }`}
                        >
                          <span className="flex min-w-0 flex-1 items-center gap-2 truncate">
                            {selected && <Check size={14} strokeWidth={2.8} className="shrink-0" />}
                            <span className="truncate">{opt.label}</span>
                          </span>
                        </button>
                      );
                    })}
              </div>
            </div>
          </div>
      )}

      {/* Weather Tag Editor Dialog displayed cleanly over the modal */}
      {editingWallpaper && (
        <div
          onClick={closeTagEditor}
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/65 p-3 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label={`Edit Weather Tags for ${editingWallpaper.title}`}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="tv-surface max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-white/20 bg-[#111520]/95 p-3.5 shadow-2xl backdrop-blur-2xl sm:rounded-3xl sm:p-4"
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
              <div className="w-full shrink-0 overflow-hidden rounded-2xl border border-white/15 bg-black/50 sm:w-48">
                <div className="aspect-video w-full overflow-hidden">
                  {(() => {
                    const editingDisplayUrl = resolveWallpaperThumbnailUrl(editingWallpaper.imageUrl);
                    return editingDisplayUrl ? (
                      <img
                        src={editingDisplayUrl}
                        alt={editingWallpaper.title}
                        referrerPolicy="no-referrer"
                        style={
                          editingWallpaper.cropScale
                            ? { transform: `scale(${editingWallpaper.cropScale})` }
                            : undefined
                        }
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="h-full w-full bg-gradient-to-br from-[#141925] to-[#0a0d13]" />
                    );
                  })()}
                </div>
                <div className="px-2.5 py-2">
                  <p className="truncate text-xs font-semibold text-white">
                    {(editingWallpaper.sourceType === 'local-album' ||
                      editingWallpaper.sourceType === 'custom-urls')
                      ? editTitle || editingWallpaper.title
                      : editingWallpaper.title}
                  </p>
                  <p className="truncate text-[11px] text-white/55">
                    {editingWallpaper.sourceType === 'local-album' ||
                    editingWallpaper.sourceType === 'custom-urls'
                      ? `${editCreator || editingWallpaper.creator}${
                          editAlbum.trim() ? ` · ${editAlbum.trim()}` : ''
                        }`
                      : editingWallpaper.creator}
                  </p>
                </div>
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <h3 className="text-sm font-semibold text-white">
                      Edit Background Details & Weather Tags
                    </h3>
                    <p className="mt-0.5 text-xs text-white/55">
                      Pick multiple conditions or None to show in any weather
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={closeTagEditor}
                    aria-label="Close weather tag editor"
                    className="flex min-h-[38px] min-w-[38px] shrink-0 items-center justify-center rounded-xl text-white/70 hover:bg-white/10 hover:text-white"
                  >
                    <X size={16} />
                  </button>
                </div>

                {(editingWallpaper.sourceType === 'local-album' ||
                  editingWallpaper.sourceType === 'custom-urls') && (
                  <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div>
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <label
                          htmlFor="edit-bg-title"
                          className="block text-[11px] font-medium text-white/65"
                        >
                          Title
                        </label>
                        {editingWallpaper.sourceType === 'local-album' && (
                          <button
                            type="button"
                            onClick={handleSuggestEditName}
                            disabled={suggestingEditName}
                            className="inline-flex min-h-[26px] items-center gap-1 rounded-lg border border-white/15 bg-white/8 px-2 text-[10px] font-medium text-white/85 transition-colors hover:bg-white/15 disabled:opacity-55"
                          >
                            <Sparkles size={11} />
                            <span>{suggestingEditName ? 'Looking up…' : 'Suggest Name'}</span>
                          </button>
                        )}
                      </div>
                      <input
                        id="edit-bg-title"
                        type="text"
                        value={editTitle}
                        onKeyDown={(e) => {
                          if (
                            e.key === 'Enter' &&
                            isActivelyEditingTextElement(e.currentTarget)
                          ) {
                            e.preventDefault();
                            armTextInputBorderOnly(e.currentTarget);
                          }
                        }}
                        onChange={(e) => setEditTitle(e.target.value)}
                        maxLength={80}
                        placeholder="Title"
                        className="min-h-[38px] w-full rounded-xl border border-white/15 bg-black/45 px-3 text-xs text-white placeholder:text-white/40 focus:border-white/40 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="edit-bg-creator"
                        className="mb-1 block text-[11px] font-medium text-white/65 sm:mt-[6px]"
                      >
                        Author
                      </label>
                      <input
                        id="edit-bg-creator"
                        type="text"
                        value={editCreator}
                        onKeyDown={(e) => {
                          if (
                            e.key === 'Enter' &&
                            isActivelyEditingTextElement(e.currentTarget)
                          ) {
                            e.preventDefault();
                            armTextInputBorderOnly(e.currentTarget);
                          }
                        }}
                        onChange={(e) => setEditCreator(e.target.value)}
                        maxLength={64}
                        placeholder="Author"
                        className="min-h-[38px] w-full rounded-xl border border-white/15 bg-black/45 px-3 text-xs text-white placeholder:text-white/40 focus:border-white/40 focus:outline-none"
                      />
                    </div>
                    {editingWallpaper.sourceType === 'local-album' && editSuggestHint && (
                      <p
                        className={`text-[11px] sm:col-span-2 ${
                          editSuggestHint.tone === 'ok'
                            ? 'text-emerald-300/90'
                            : editSuggestHint.tone === 'warn'
                            ? 'text-amber-300'
                            : 'text-white/60'
                        }`}
                      >
                        {editSuggestHint.text}
                      </p>
                    )}
                    <div className="sm:col-span-2">
                      <label
                        htmlFor="edit-bg-album"
                        className="mb-1 block text-[11px] font-medium text-white/65"
                      >
                        Album (optional)
                      </label>
                      <input
                        id="edit-bg-album"
                        type="text"
                        value={editAlbum}
                        onKeyDown={(e) => {
                          if (
                            e.key === 'Enter' &&
                            isActivelyEditingTextElement(e.currentTarget)
                          ) {
                            e.preventDefault();
                            armTextInputBorderOnly(e.currentTarget);
                          }
                        }}
                        onChange={(e) => setEditAlbum(e.target.value)}
                        maxLength={48}
                        placeholder="e.g. Autumn, Holiday (leave blank for untagged)"
                        className="min-h-[38px] w-full rounded-xl border border-white/15 bg-black/45 px-3 text-xs text-white placeholder:text-white/40 focus:border-white/40 focus:outline-none"
                      />
                      {namedAlbums.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {namedAlbums.map((album) => {
                            const active = getAlbumPoolKey(editAlbum) === album.key;
                            return (
                              <button
                                key={album.key}
                                type="button"
                                onClick={() =>
                                  setEditAlbum((prev) =>
                                    getAlbumPoolKey(prev) === album.key ? '' : album.label
                                  )
                                }
                                className={`inline-flex min-h-[34px] items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-[11px] font-medium transition-colors ${
                                  active
                                    ? 'bg-white font-semibold text-[#07080A]'
                                    : 'border border-white/15 bg-white/5 text-white/80 hover:bg-white/12'
                                }`}
                              >
                                <span className="max-w-[140px] truncate">{album.label}</span>
                                <span
                                  className={`tabular-nums text-[10px] ${
                                    active ? 'text-[#07080A]/70' : 'text-white/50'
                                  }`}
                                >
                                  {album.count}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {editingWallpaper.sourceType === 'local-album' && (
                      <>
                        <div className="sm:col-span-2">
                          <label
                            htmlFor="edit-bg-description"
                            className="mb-1 block text-[11px] font-medium text-white/65"
                          >
                            Description (optional)
                          </label>
                          <textarea
                            id="edit-bg-description"
                            value={editDescription}
                            onChange={(e) => setEditDescription(e.target.value)}
                            maxLength={320}
                            rows={2}
                            placeholder="Notes about this photo (shown in Artwork Details QR dialog)"
                            className="w-full resize-none rounded-xl border border-white/15 bg-black/45 px-3 py-2 text-xs text-white placeholder:text-white/40 focus:border-white/40 focus:outline-none"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="edit-bg-location"
                            className="mb-1 block text-[11px] font-medium text-white/65"
                          >
                            Location note (optional)
                          </label>
                          <input
                            id="edit-bg-location"
                            type="text"
                            value={editLocationLabel}
                            onKeyDown={(e) => {
                              if (
                                e.key === 'Enter' &&
                                isActivelyEditingTextElement(e.currentTarget)
                              ) {
                                e.preventDefault();
                                armTextInputBorderOnly(e.currentTarget);
                              }
                            }}
                            onChange={(e) => setEditLocationLabel(e.target.value)}
                            maxLength={100}
                            placeholder="e.g. Milford Sound, New Zealand"
                            className="min-h-[38px] w-full rounded-xl border border-white/15 bg-black/45 px-3 text-xs text-white placeholder:text-white/40 focus:border-white/40 focus:outline-none"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="edit-bg-coords"
                            className="mb-1 block text-[11px] font-medium text-white/65"
                          >
                            GPS coordinates (optional)
                          </label>
                          <input
                            id="edit-bg-coords"
                            type="text"
                            value={editCoords}
                            onKeyDown={(e) => {
                              if (
                                e.key === 'Enter' &&
                                isActivelyEditingTextElement(e.currentTarget)
                              ) {
                                e.preventDefault();
                                armTextInputBorderOnly(e.currentTarget);
                              }
                            }}
                            onChange={(e) => {
                              setEditCoords(e.target.value);
                              if (editCoordsError) setEditCoordsError(null);
                            }}
                            maxLength={64}
                            placeholder="-44.6414, 167.8974"
                            className={`min-h-[38px] w-full rounded-xl border bg-black/45 px-3 text-xs text-white placeholder:text-white/40 focus:outline-none ${
                              editCoordsError
                                ? 'border-amber-400/70 focus:border-amber-300'
                                : 'border-white/15 focus:border-white/40'
                            }`}
                          />
                        </div>
                        {editCoordsError ? (
                          <p className="text-[11px] text-amber-300 sm:col-span-2">
                            {editCoordsError}
                          </p>
                        ) : typeof editingWallpaper.latitude === 'number' &&
                          typeof editingWallpaper.longitude === 'number' ? (
                          <p className="text-[11px] text-emerald-300/85 sm:col-span-2">
                            {editingWallpaper.metadataDiagnostic ||
                              'GPS location detected from photo metadata.'}
                          </p>
                        ) : editingWallpaper.metadataDiagnostic ? (
                          <p
                            className={`text-[11px] sm:col-span-2 ${
                              editingWallpaper.metadataDiagnostic.startsWith('Place name detected')
                                ? 'text-emerald-300/85'
                                : editingWallpaper.metadataDiagnostic.includes('strips location') ||
                                  editingWallpaper.metadataDiagnostic.includes('zeroed out')
                                ? 'text-amber-300/90'
                                : 'text-white/55'
                            }`}
                          >
                            {editingWallpaper.metadataDiagnostic}
                          </p>
                        ) : null}
                      </>
                    )}
                  </div>
                )}

                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {WEATHER_TAG_OPTIONS.map((opt) => {
                    const currentTags = getEffectiveWeatherTags(
                      editingWallpaper,
                      weatherTagsMap
                    );
                    const selected = currentTags.includes(opt.id);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          onToggleImageWeatherTag(editingWallpaper.id, opt.id)
                        }
                        className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium transition-colors ${
                          selected
                            ? 'border-white bg-white font-semibold text-[#07080A]'
                            : 'border-white/15 bg-white/6 text-white/80 hover:bg-white/12'
                        }`}
                      >
                        {selected && <Check size={13} strokeWidth={2.5} />}
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="mt-3 flex justify-end">
                  <button
                    type="button"
                    onClick={closeTagEditor}
                    className="min-h-[34px] rounded-xl bg-white px-4 text-xs font-semibold text-[#07080A] hover:bg-white/90"
                  >
                    Done
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {showUrlQrModal && (
        <QrPasteModal
          fieldLabel="Custom Wallpaper Image URL"
          showBackdropFields
          onReceiveUrl={(receivedUrl, meta) => {
            setUrlInput(receivedUrl);
            if (meta?.title) setTitleInput(meta.title);
            if (meta?.author) setCreatorInput(meta.author);
            if (meta?.album) setUrlAlbumInput(meta.album);
            setUrlError(null);
            setUrlPasteNotice(
              'Pasted from phone — review the fields and select Add Image URL to save.'
            );
          }}
          onClose={(receivedCount = 0) => {
            setShowUrlQrModal(false);
            if (receivedCount > 0) {
              setFocus('ap-url-add');
              requestAnimationFrame(() => {
                if (
                  document.activeElement === document.body ||
                  !document.activeElement
                ) {
                  customUrlAddBtnRef.current?.focus({ preventScroll: true });
                }
              });
            } else {
              setFocus('ap-url-qr');
              requestAnimationFrame(() => {
                if (
                  document.activeElement === document.body ||
                  !document.activeElement
                ) {
                  customUrlQrBtnRef.current?.focus({ preventScroll: true });
                }
              });
            }
          }}
        />
      )}

      {showPhotoQrModal && (
        <QrPhotoUploadModal
          defaultAlbum={localAlbumInput}
          extractMetadata={importMetadataEnabled}
          titleFromLocationDate={titleFromLocationDateEnabled}
          onUploadFiles={onUploadFiles}
          onClose={(count, uploadedItems) => {
            setShowPhotoQrModal(false);
            if (count > 0) {
              setPhotoQrNotice(
                `Added ${count} ${count === 1 ? 'photo' : 'photos'} from phone.`
              );
              if (uploadedItems && uploadedItems.length > 0) {
                setConfirmQueue(uploadedItems);
              }
            }
            setFocus('ap-local-phone-qr');
            requestAnimationFrame(() => {
              if (
                document.activeElement === document.body ||
                !document.activeElement
              ) {
                localPhotoQrBtnRef.current?.focus({ preventScroll: true });
              }
            });
          }}
        />
      )}

      {confirmQueue.length > 0 && (
        <ConfirmPhotoDetailsModal
          ref={confirmPhotoModalRef}
          items={confirmQueue}
          namedAlbums={namedAlbums}
          onSaveItem={(id, nextTitle, nextCreator, nextAlbum, extra) => {
            onUpdateWallpaperMeta(id, nextTitle, nextCreator, nextAlbum, extra);
          }}
          onFinish={(confirmedCount, skippedCount) => {
            setConfirmQueue([]);
            if (confirmedCount > 0 && skippedCount > 0) {
              setFolderSyncNotice(
                `Confirmed ${confirmedCount} ${confirmedCount === 1 ? 'photo' : 'photos'} · skipped ${skippedCount}.`
              );
            } else if (confirmedCount > 0) {
              setFolderSyncNotice(
                `Confirmed details for ${confirmedCount} ${confirmedCount === 1 ? 'photo' : 'photos'}.`
              );
            } else if (skippedCount > 0) {
              setFolderSyncNotice(
                `Skipped info confirmation (${skippedCount} ${skippedCount === 1 ? 'photo' : 'photos'} saved).`
              );
            }
            requestAnimationFrame(() => {
              const targetId = controlRefs.current['ap-local-select-photos']
                ? 'ap-local-select-photos'
                : `ap-tab-${sectionTab}`;
              setFocus(targetId);
              const el = controlRefs.current[targetId];
              if (el) {
                el.focus({ preventScroll: true });
              }
            });
          }}
        />
      )}

      {showSearchQrModal && (
        <QrImageSearchModal
          defaultAlbum={searchAlbumInput}
          defaultQuery={searchQuery}
          defaultSources={selectedSearchSources}
          onReceiveSearchQuery={(
            receivedQuery,
            receivedAlbum,
            receivedTags,
            receivedSources
          ) => {
            setSectionTab('search');
            setSearchQuery(receivedQuery);
            if (receivedAlbum !== undefined) setSearchAlbumInput(receivedAlbum);
            if (receivedTags && receivedTags.length > 0) {
              setSearchWeatherTags(receivedTags);
            }
            if (receivedSources && receivedSources.length > 0) {
              setSelectedSearchSources(receivedSources);
            }
            setFocus('ap-search-btn');
            void runImageSearch(receivedQuery, receivedSources);
          }}
          onReceiveBatchItems={(items, receivedAlbum, receivedTags) => {
            const safeItems = items.filter(
              (item) =>
                !isExplicitOrUnsafeCandidate({
                  title: item.title,
                  url: item.url,
                  sourceUrl: item.sourceUrl,
                  creator: item.creator,
                })
            );
            if (safeItems.length === 0) {
              setSearchError(
                'No matching landscape HD images were imported from that selection.'
              );
              setFocus('ap-search-input');
              setSectionTab('search');
              return;
            }
            const cleanAlbum = normalizeAlbumName(receivedAlbum ?? searchAlbumInput);
            const albumKey = getAlbumPoolKey(cleanAlbum);
            onAddCustomUrlBatch(
              safeItems,
              cleanAlbum || undefined,
              receivedTags ?? searchWeatherTags
            );
            setSelectedSearchIds({});
            setSearchResults([]);
            setActiveSearchQuery('');
            setSearchPage(1);
            setHasMoreSearchResults(false);
            setSearchAlbumInput('');
            setBrowseFilter(albumKey ? `album:${albumKey}` : 'custom-urls');
            setFocus('ap-tab-images');
            setSectionTab('images');
          }}
          onClose={(lastAction) => {
            setShowSearchQrModal(false);
            if (!lastAction) {
              setFocus('ap-search-qr');
              requestAnimationFrame(() => {
                if (
                  document.activeElement === document.body ||
                  !document.activeElement
                ) {
                  searchQrBtnRef.current?.focus({ preventScroll: true });
                }
              });
            }
          }}
        />
      )}

      {showManageQrModal && (
        <QrManageLibraryModal
          controller={qrManageSession}
          initialCategoryFilter={browseFilter === 'deleted' ? 'all' : browseFilter}
          initialWeatherFilter={weatherFilter}
          onClose={() => {
            setShowManageQrModal(false);
            setFocus('ap-manage-phone-qr');
            requestAnimationFrame(() => {
              if (
                document.activeElement === document.body ||
                !document.activeElement
              ) {
                managePhoneQrBtnRef.current?.focus({ preventScroll: true });
              }
            });
          }}
        />
      )}
      {blurryCandidates && blurryCandidates.length > 0 && (
        <BlurryReviewModal
          candidates={blurryCandidates}
          activeWallpaperId={activeWallpaperId}
          totalLibraryCount={allCombined.length}
          level={scanState.level}
          onMoveSelectedToDeleted={(ids) => {
            if (onHideCuratedWallpapersBatch) {
              onHideCuratedWallpapersBatch(ids);
            } else {
              ids.forEach((id) => onHideCuratedWallpaper(id));
            }
            setBlurryCandidates(null);
            setSharpnessNotice(
              `Moved ${ids.length} blurry ${
                ids.length === 1 ? 'image' : 'images'
              } to Deleted.`
            );
            setFocus('ap-check-sharpness');
            requestAnimationFrame(() =>
              sharpnessBtnRef.current?.focus({ preventScroll: true })
            );
          }}
          onClose={() => {
            setBlurryCandidates(null);
            setFocus('ap-check-sharpness');
            requestAnimationFrame(() =>
              sharpnessBtnRef.current?.focus({ preventScroll: true })
            );
          }}
        />
      )}
      {duplicateGroups && duplicateGroups.length > 0 && (
        <DuplicateReviewModal
          groups={duplicateGroups}
          activeWallpaperId={activeWallpaperId}
          protectedIds={duplicateProtectedIds}
          totalLibraryCount={allCombined.length}
          onMoveSelectedToDeleted={(ids) => {
            if (onHideCuratedWallpapersBatch) {
              onHideCuratedWallpapersBatch(ids);
            } else {
              ids.forEach((id) => onHideCuratedWallpaper(id));
            }
            setDuplicateGroups(null);
            setSharpnessNotice(
              `Moved ${ids.length} duplicate ${
                ids.length === 1 ? 'image' : 'images'
              } to Deleted.`
            );
            setFocus('ap-check-duplicates');
            requestAnimationFrame(() =>
              duplicatesBtnRef.current?.focus({ preventScroll: true })
            );
          }}
          onClose={() => {
            setDuplicateGroups(null);
            setFocus('ap-check-duplicates');
            requestAnimationFrame(() =>
              duplicatesBtnRef.current?.focus({ preventScroll: true })
            );
          }}
        />
      )}
    </div>
  );
  }
);

AlbumPickerModal.displayName = 'AlbumPickerModal';

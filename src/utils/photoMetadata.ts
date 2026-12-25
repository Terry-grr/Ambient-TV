import exifr from 'exifr';

export type PhotoMetadataSource =
  | 'exif-gps'
  | 'xmp-gps'
  | 'xmp-place'
  | 'iptc-place'
  | 'none';

export interface PhotoMetadata {
  description?: string;
  locationLabel?: string;
  latitude?: number;
  longitude?: number;
  takenAt?: string;
  metadataSource?: PhotoMetadataSource;
  metadataDiagnostic?: string;
}

const INITIAL_HEADER_READ_BYTES = 4_194_304; // 4 MB covers large phone APP1/ICC/XMP headers
const FULL_SCAN_MAX_BYTES = 30_000_000; // 30 MB cap for HEIC/AVIF/TIFF/late XMP full reads
const FINGERPRINT_SLICE_BYTES = 65_536; // 64 KB head + 64 KB tail
const EXIFR_TIMEOUT_MS = 5000;

export function isValidCoordinates(lat?: number, lon?: number): boolean {
  if (typeof lat !== 'number' || typeof lon !== 'number') return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return false;
  // Ignore common uninitialized camera GPS sentinel (0, 0)
  if (lat === 0 && lon === 0) return false;
  return true;
}

export function buildOpenStreetMapUrl(latitude: number, longitude: number): string {
  const latStr = latitude.toFixed(5);
  const lonStr = longitude.toFixed(5);
  return `https://www.openstreetmap.org/?mlat=${latStr}&mlon=${lonStr}#map=15/${latStr}/${lonStr}`;
}

export function formatCoordinates(latitude: number, longitude: number): string {
  const latDir = latitude >= 0 ? 'N' : 'S';
  const lonDir = longitude >= 0 ? 'E' : 'W';
  return `${Math.abs(latitude).toFixed(5)}° ${latDir}, ${Math.abs(longitude).toFixed(5)}° ${lonDir}`;
}

export function parseGpsCoordinate(raw: unknown): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw;
  }
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const match = trimmed.match(/^([+-]?\d+(?:\.\d+)?)\s*°?\s*([NSEW])?$/i);
  if (!match) return undefined;
  let value = Number(match[1]);
  if (!Number.isFinite(value)) return undefined;
  const dir = match[2]?.toUpperCase();
  if (dir === 'S' || dir === 'W') value = -Math.abs(value);
  else if (dir === 'N' || dir === 'E') value = Math.abs(value);
  return value;
}

export function parseCoordinatePairInput(
  raw?: string | null
): { state: 'empty' } | { state: 'valid'; latitude: number; longitude: number } | { state: 'invalid' } {
  if (typeof raw !== 'string') return { state: 'empty' };
  const trimmed = raw.trim();
  if (!trimmed) return { state: 'empty' };

  // Support "lat, lon", "lat; lon", or "lat lon" with optional degree symbols / N/S/E/W
  const parts = trimmed.includes(',')
    ? trimmed.split(',')
    : trimmed.includes(';')
    ? trimmed.split(';')
    : trimmed.split(/\s+(?=[+-]?\d)/);
  if (parts.length !== 2) return { state: 'invalid' };

  const lat = parseGpsCoordinate(parts[0]);
  const lon = parseGpsCoordinate(parts[1]);
  if (!isValidCoordinates(lat, lon)) return { state: 'invalid' };

  return {
    state: 'valid',
    latitude: Number(lat!.toFixed(6)),
    longitude: Number(lon!.toFixed(6)),
  };
}

export function formatCoordinatePairInput(latitude?: number, longitude?: number): string {
  if (!isValidCoordinates(latitude, longitude)) return '';
  return `${latitude!.toFixed(6)}, ${longitude!.toFixed(6)}`;
}

function format12HourTime(hour24: number, minute: number): string {
  const period = hour24 >= 12 ? 'pm' : 'am';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${String(hour12).padStart(2, '0')}:${String(minute).padStart(2, '0')} ${period}`;
}

export function formatCaptureDate(raw?: string | null): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;

  // EXIF format: "YYYY:MM:DD HH:MM:SS"
  const exifMatch = trimmed.match(/^(\d{4}):(\d{2}):(\d{2})(?:\s+(\d{2}):(\d{2})(?::\d{2})?)?/);
  if (exifMatch) {
    const [, y, m, d, hh, mm] = exifMatch;
    if (y === '0000' || m === '00' || d === '00') return undefined;
    const datePart = `${d}.${m}.${y}`;
    if (hh !== undefined && mm !== undefined) {
      const h = Number(hh);
      const min = Number(mm);
      if (Number.isFinite(h) && Number.isFinite(min) && h >= 0 && h <= 23 && min >= 0 && min <= 59) {
        return `${format12HourTime(h, min)} ${datePart}`;
      }
    }
    return datePart;
  }

  // ISO format: "YYYY-MM-DD" or "YYYY-MM-DDTHH:MM:SS..."
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s]+(\d{2}):(\d{2}))?/);
  if (isoMatch) {
    const [, y, m, d, hh, mm] = isoMatch;
    const datePart = `${d}.${m}.${y}`;
    if (hh !== undefined && mm !== undefined) {
      const h = Number(hh);
      const min = Number(mm);
      if (Number.isFinite(h) && Number.isFinite(min) && h >= 0 && h <= 23 && min >= 0 && min <= 59) {
        return `${format12HourTime(h, min)} ${datePart}`;
      }
    }
    return datePart;
  }

  // Clean fallback for museum display dates (e.g. "c. 1889", "1920s")
  const cleaned = trimmed.replace(/\s+/g, ' ').slice(0, 40).trim();
  return cleaned || undefined;
}

export function buildLocalPhotoDescription(meta: PhotoMetadata): string | undefined {
  const parts: string[] = [];
  const baseDesc = typeof meta.description === 'string' ? meta.description.trim() : '';
  if (baseDesc) {
    parts.push(baseDesc);
  }
  const datePart = meta.takenAt ? `Taken: ${meta.takenAt}` : '';
  if (datePart && !baseDesc.toLowerCase().includes(meta.takenAt!.toLowerCase())) {
    parts.push(datePart);
  }
  if (isValidCoordinates(meta.latitude, meta.longitude)) {
    const coordStr = formatCoordinates(meta.latitude!, meta.longitude!);
    if (!baseDesc.includes(coordStr)) {
      parts.push(`Location: ${coordStr}`);
    }
  }
  if (parts.length === 0) return undefined;
  return parts.join(' · ').slice(0, 320);
}

const reverseGeocodeCache = new Map<string, string | null>();
const GEOCODE_MIN_INTERVAL_MS = 2000;
let lastGeocodeRequestAt = 0;
let geocodeQueueTail: Promise<void> = Promise.resolve();

export type ReverseGeocodeStatus =
  | 'cached'
  | 'found'
  | 'empty'
  | 'rate-limited'
  | 'error'
  | 'invalid'
  | 'aborted';

export interface ReverseGeocodeResult {
  locationLabel?: string;
  status: ReverseGeocodeStatus;
}

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<boolean> {
  if (ms <= 0) return Promise.resolve(!signal?.aborted);
  if (signal?.aborted) return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Resolves a human-friendly place name from GPS coordinates via OpenStreetMap Nominatim.
 * Serializes and throttles uncached network requests (default 2s spacing) so batch syncs
 * do not hit HTTP 429 rate limits. Cached lookups return immediately.
 */
export async function reverseGeocodeLocationNameDetailed(
  latitude: number,
  longitude: number,
  options?: {
    signal?: AbortSignal;
    minIntervalMs?: number;
    onWaiting?: (waitMs: number) => void;
    onRequesting?: () => void;
  }
): Promise<ReverseGeocodeResult> {
  if (!isValidCoordinates(latitude, longitude)) {
    return { status: 'invalid' };
  }
  const signal = options?.signal;
  if (signal?.aborted) {
    return { status: 'aborted' };
  }

  const cacheKey = `${latitude.toFixed(3)},${longitude.toFixed(3)}`;
  if (reverseGeocodeCache.has(cacheKey)) {
    const cached = reverseGeocodeCache.get(cacheKey);
    return { locationLabel: cached ?? undefined, status: 'cached' };
  }

  const minInterval = Math.max(0, options?.minIntervalMs ?? GEOCODE_MIN_INTERVAL_MS);

  return new Promise<ReverseGeocodeResult>((resolve) => {
    const runTask = async () => {
      try {
        if (signal?.aborted) {
          resolve({ status: 'aborted' });
          return;
        }
        if (reverseGeocodeCache.has(cacheKey)) {
          const cached = reverseGeocodeCache.get(cacheKey);
          resolve({ locationLabel: cached ?? undefined, status: 'cached' });
          return;
        }

        const elapsed = Date.now() - lastGeocodeRequestAt;
        const waitMs = lastGeocodeRequestAt > 0 ? Math.max(0, minInterval - elapsed) : 0;
        if (waitMs > 0) {
          options?.onWaiting?.(waitMs);
          const okToContinue = await sleepWithAbort(waitMs, signal);
          if (!okToContinue) {
            resolve({ status: 'aborted' });
            return;
          }
        }

        lastGeocodeRequestAt = Date.now();
        options?.onRequesting?.();

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 5000);
        const onAbort = () => controller.abort();
        signal?.addEventListener('abort', onAbort, { once: true });

        try {
          const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${latitude.toFixed(
            5
          )}&lon=${longitude.toFixed(5)}&zoom=14&accept-language=en`;
          const res = await fetch(url, {
            signal: controller.signal,
            headers: { Accept: 'application/json' },
          });
          if (res.status === 429 || res.status === 503) {
            lastGeocodeRequestAt = Date.now();
            resolve({ status: 'rate-limited' });
            return;
          }
          if (!res.ok) {
            resolve({ status: 'error' });
            return;
          }
          const data = (await res.json()) as {
            name?: string;
            address?: Record<string, string | undefined>;
          };
          const addr = data?.address || {};
          const primary =
            addr.suburb ||
            addr.neighbourhood ||
            addr.village ||
            addr.town ||
            addr.city ||
            addr.municipality ||
            addr.hamlet ||
            data?.name ||
            addr.county ||
            addr.state;
          const secondary =
            primary && addr.state && addr.state !== primary
              ? addr.state
              : primary && addr.region && addr.region !== primary
              ? addr.region
              : primary && addr.country && addr.country !== primary
              ? addr.country
              : undefined;

          const combined = [primary, secondary]
            .map((part) => (typeof part === 'string' ? part.replace(/\s+/g, ' ').trim() : ''))
            .filter(Boolean)
            .join(', ')
            .slice(0, 100)
            .trim();

          reverseGeocodeCache.set(cacheKey, combined || null);
          resolve(
            combined
              ? { locationLabel: combined, status: 'found' }
              : { status: 'empty' }
          );
        } catch {
          resolve({ status: signal?.aborted ? 'aborted' : 'error' });
        } finally {
          clearTimeout(timeout);
          signal?.removeEventListener('abort', onAbort);
        }
      } catch {
        resolve({ status: 'error' });
      }
    };

    geocodeQueueTail = geocodeQueueTail.then(runTask, runTask);
  });
}

/**
 * Resolves a human-friendly place name from GPS coordinates via OpenStreetMap Nominatim.
 * Cached by ~100m rounded coordinates, throttled to 2s between uncached requests,
 * timed out safely, and returns undefined offline.
 */
export async function reverseGeocodeLocationName(
  latitude: number,
  longitude: number,
  signal?: AbortSignal
): Promise<string | undefined> {
  const result = await reverseGeocodeLocationNameDetailed(latitude, longitude, {
    signal,
  });
  return result.locationLabel;
}

export function extractDateOnly(raw?: string | null): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;

  const dmyMatch = trimmed.match(/\b(\d{2}\.\d{2}\.\d{4})\b/);
  if (dmyMatch) return dmyMatch[1];

  const formatted = formatCaptureDate(trimmed);
  if (!formatted) return undefined;
  const formattedMatch = formatted.match(/\b(\d{2}\.\d{2}\.\d{4})\b/);
  return formattedMatch ? formattedMatch[1] : formatted;
}

export function buildLocationDateTitle(params: {
  locationName?: string;
  takenAt?: string;
  latitude?: number;
  longitude?: number;
  dateOnly?: boolean;
}): string | undefined {
  const cleanLoc =
    typeof params.locationName === 'string'
      ? params.locationName.replace(/\s+/g, ' ').trim()
      : '';
  const locPart =
    cleanLoc ||
    (isValidCoordinates(params.latitude, params.longitude)
      ? formatCoordinates(params.latitude!, params.longitude!)
      : '');
  const rawDate =
    typeof params.takenAt === 'string'
      ? params.takenAt.replace(/\s+/g, ' ').trim()
      : '';
  const datePart = params.dateOnly ? extractDateOnly(rawDate) || '' : rawDate;

  const parts: string[] = [];
  if (locPart) parts.push(locPart);
  if (datePart) parts.push(datePart);
  if (parts.length === 0) return undefined;
  return parts.join(' · ').slice(0, 80).trim();
}

export type SuggestPhotoNameTone = 'ok' | 'info' | 'warn';

export interface SuggestPhotoNameResult {
  title?: string;
  locationLabel?: string;
  hint: string;
  tone: SuggestPhotoNameTone;
  coordsInvalid?: boolean;
}

export async function suggestPhotoTitleAndLocation(params: {
  locationLabel?: string;
  coordsInput?: string;
  fallbackLatitude?: number;
  fallbackLongitude?: number;
  takenAt?: string;
  signal?: AbortSignal;
}): Promise<SuggestPhotoNameResult> {
  const manualLoc =
    typeof params.locationLabel === 'string'
      ? params.locationLabel.replace(/\s+/g, ' ').trim()
      : '';
  const hasExplicitCoordsInput = params.coordsInput !== undefined;
  const parsedCoords = parseCoordinatePairInput(params.coordsInput);
  if (parsedCoords.state === 'invalid') {
    return {
      hint: 'Enter coordinates as "lat, lon" (for example, -41.2865, 174.7762) or leave blank.',
      tone: 'warn',
      coordsInvalid: true,
    };
  }

  const lat =
    parsedCoords.state === 'valid'
      ? parsedCoords.latitude
      : !hasExplicitCoordsInput &&
        isValidCoordinates(params.fallbackLatitude, params.fallbackLongitude)
      ? params.fallbackLatitude
      : undefined;
  const lon =
    parsedCoords.state === 'valid'
      ? parsedCoords.longitude
      : !hasExplicitCoordsInput &&
        isValidCoordinates(params.fallbackLatitude, params.fallbackLongitude)
      ? params.fallbackLongitude
      : undefined;
  const hasCoords = isValidCoordinates(lat, lon);

  let resolvedLoc = manualLoc;
  let lookedUpPlace: string | undefined;
  let usedCoordFallback = false;

  if (!resolvedLoc && hasCoords) {
    lookedUpPlace = await reverseGeocodeLocationName(lat!, lon!, params.signal);
    if (params.signal?.aborted) {
      return { hint: '', tone: 'info' };
    }
    if (lookedUpPlace) {
      resolvedLoc = lookedUpPlace;
    } else {
      usedCoordFallback = true;
    }
  }

  const dateOnly = extractDateOnly(params.takenAt);
  const title = buildLocationDateTitle({
    locationName: resolvedLoc || undefined,
    takenAt: dateOnly,
    latitude: hasCoords ? lat : undefined,
    longitude: hasCoords ? lon : undefined,
    dateOnly: true,
  });

  if (!title) {
    return {
      hint: 'No location or date found — add a location note or GPS coordinates first.',
      tone: 'warn',
    };
  }

  if (lookedUpPlace) {
    return {
      title,
      locationLabel: lookedUpPlace,
      hint: dateOnly
        ? 'Suggested title and location from GPS metadata.'
        : 'Suggested location from GPS metadata (no capture date found).',
      tone: 'ok',
    };
  }

  if (usedCoordFallback) {
    return {
      title,
      hint: 'Could not look up place name — used GPS coordinates instead.',
      tone: 'info',
    };
  }

  if (manualLoc && dateOnly) {
    return {
      title,
      hint: 'Suggested title from your location note and capture date.',
      tone: 'info',
    };
  }

  if (manualLoc) {
    return {
      title,
      hint: 'Suggested title from your location note (no capture date found).',
      tone: 'info',
    };
  }

  return {
    title,
    hint: 'Suggested title from capture date (no location found).',
    tone: 'info',
  };
}

interface MetadataDiagFlags {
  format: string;
  hasExif: boolean;
  hasXmp: boolean;
  hasIptc: boolean;
  hasGpsIfd: boolean;
  hadZeroedGps: boolean;
  gpsSource?: 'exif-gps' | 'xmp-gps';
  placeSource?: 'xmp-place' | 'iptc-place';
}

function readAsciiString(
  view: DataView,
  offset: number,
  length: number
): string {
  if (offset < 0 || offset >= view.byteLength) return '';
  const end = Math.min(view.byteLength, offset + length);
  let out = '';
  for (let i = offset; i < end; i += 1) {
    const byte = view.getUint8(i);
    if (byte === 0) break;
    if (byte >= 32 && byte !== 127) {
      out += String.fromCharCode(byte);
    } else if (byte === 9 || byte === 10 || byte === 13) {
      out += ' ';
    }
  }
  return out.replace(/\s+/g, ' ').trim();
}

function formatPlaceLabel(parts: Array<unknown>): string | undefined {
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const raw of parts) {
    if (typeof raw !== 'string') continue;
    const val = raw.replace(/\s+/g, ' ').trim();
    if (!val) continue;
    const key = val.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(val);
  }
  if (cleaned.length === 0) return undefined;
  return cleaned.join(', ').slice(0, 100).trim();
}

function detectImageFormat(view: DataView, mimeType: string, fileName?: string): string {
  if (view.byteLength >= 4) {
    if (view.getUint16(0, false) === 0xffd8) return 'JPEG';
    if (view.getUint32(0, false) === 0x89504e47) return 'PNG';
    const b0 = view.getUint16(0, false);
    const b2 = view.getUint16(2, false);
    if ((b0 === 0x4949 && b2 === 0x2a00) || (b0 === 0x4d4d && b2 === 0x002a)) {
      return 'TIFF/DNG';
    }
    if (
      view.byteLength >= 16 &&
      readAsciiString(view, 0, 4) === 'RIFF' &&
      readAsciiString(view, 8, 4) === 'WEBP'
    ) {
      return 'WebP';
    }
    if (view.byteLength >= 12 && readAsciiString(view, 4, 4) === 'ftyp') {
      const brand = readAsciiString(view, 8, 4).toLowerCase();
      if (brand === 'avif' || brand === 'avis') return 'AVIF';
      if (
        brand === 'heic' ||
        brand === 'heix' ||
        brand === 'hevc' ||
        brand === 'hevx' ||
        brand === 'mif1' ||
        brand === 'msf1' ||
        brand === 'heis' ||
        brand === 'hevm'
      ) {
        return 'HEIC/HEIF';
      }
      return `ISOBMFF (${brand || 'unknown'})`;
    }
    const head3 = readAsciiString(view, 0, 3);
    if (head3 === 'GIF') return 'GIF';
    if (readAsciiString(view, 0, 2) === 'BM') return 'BMP';
  }
  const lowerMime = (mimeType || '').toLowerCase();
  if (lowerMime.includes('heic') || lowerMime.includes('heif')) return 'HEIC/HEIF';
  if (lowerMime.includes('avif')) return 'AVIF';
  if (lowerMime.includes('tiff') || lowerMime.includes('dng')) return 'TIFF/DNG';
  if (lowerMime.includes('jpeg') || lowerMime.includes('jpg')) return 'JPEG';
  if (lowerMime.includes('webp')) return 'WebP';
  if (lowerMime.includes('png')) return 'PNG';
  if (fileName) {
    const ext = fileName.split('.').pop()?.toUpperCase();
    if (ext && ext.length <= 5) return ext;
  }
  return 'Image';
}

function readRational(
  view: DataView,
  offset: number,
  littleEndian: boolean,
  signed = false
): number | null {
  if (offset < 0 || offset + 8 > view.byteLength) return null;
  const numerator = signed
    ? view.getInt32(offset, littleEndian)
    : view.getUint32(offset, littleEndian);
  const denominator = signed
    ? view.getInt32(offset + 4, littleEndian)
    : view.getUint32(offset + 4, littleEndian);
  if (denominator === 0) return null;
  const val = numerator / denominator;
  return Number.isFinite(val) ? val : null;
}

function readGpsNumericValue(
  view: DataView,
  tiffStart: number,
  entryOffset: number,
  type: number,
  valCount: number,
  littleEndian: boolean
): number | undefined {
  if (valCount === 0) return undefined;

  // Type 2 = ASCII coordinate or DMS string
  if (type === 2) {
    const str = readIfdStringEntry(view, tiffStart, entryOffset, littleEndian);
    return parseXmpCoordinate(str, true) ?? parseGpsCoordinate(str);
  }

  // Type 5 = RATIONAL, Type 10 = SRATIONAL
  if (type === 5 || type === 10) {
    const signed = type === 10;
    const relOffset = view.getUint32(entryOffset + 8, littleEndian);
    const absOffset = tiffStart + relOffset;
    if (valCount === 1) {
      const single = readRational(view, absOffset, littleEndian, signed);
      return single !== null ? single : undefined;
    }
    if (valCount >= 3) {
      return readGpsDms(view, absOffset, littleEndian, signed);
    }
    return undefined;
  }

  // Type 11 = FLOAT (4 bytes)
  if (type === 11) {
    if (valCount === 1) {
      if (entryOffset + 12 > view.byteLength) return undefined;
      const val = view.getFloat32(entryOffset + 8, littleEndian);
      return Number.isFinite(val) ? val : undefined;
    }
    if (valCount >= 3) {
      const relOffset = view.getUint32(entryOffset + 8, littleEndian);
      const absOffset = tiffStart + relOffset;
      if (absOffset < 0 || absOffset + 12 > view.byteLength) return undefined;
      const deg = view.getFloat32(absOffset, littleEndian);
      const min = view.getFloat32(absOffset + 4, littleEndian);
      const sec = view.getFloat32(absOffset + 8, littleEndian);
      if (!Number.isFinite(deg) || !Number.isFinite(min)) return undefined;
      const sVal = Number.isFinite(sec) ? sec : 0;
      const sign = deg < 0 || min < 0 || sVal < 0 ? -1 : 1;
      const dec = sign * (Math.abs(deg) + Math.abs(min) / 60 + Math.abs(sVal) / 3600);
      return Number.isFinite(dec) ? dec : undefined;
    }
    return undefined;
  }

  // Type 12 = DOUBLE (8 bytes)
  if (type === 12) {
    const relOffset = view.getUint32(entryOffset + 8, littleEndian);
    const absOffset = tiffStart + relOffset;
    if (valCount === 1) {
      if (absOffset < 0 || absOffset + 8 > view.byteLength) return undefined;
      const val = view.getFloat64(absOffset, littleEndian);
      return Number.isFinite(val) ? val : undefined;
    }
    if (valCount >= 3) {
      if (absOffset < 0 || absOffset + 24 > view.byteLength) return undefined;
      const deg = view.getFloat64(absOffset, littleEndian);
      const min = view.getFloat64(absOffset + 8, littleEndian);
      const sec = view.getFloat64(absOffset + 16, littleEndian);
      if (!Number.isFinite(deg) || !Number.isFinite(min)) return undefined;
      const sVal = Number.isFinite(sec) ? sec : 0;
      const sign = deg < 0 || min < 0 || sVal < 0 ? -1 : 1;
      const dec = sign * (Math.abs(deg) + Math.abs(min) / 60 + Math.abs(sVal) / 3600);
      return Number.isFinite(dec) ? dec : undefined;
    }
    return undefined;
  }

  return undefined;
}

function readGpsDms(
  view: DataView,
  valueOffset: number,
  littleEndian: boolean,
  signed = false
): number | undefined {
  const deg = readRational(view, valueOffset, littleEndian, signed);
  const min = readRational(view, valueOffset + 8, littleEndian, signed);
  const sec = readRational(view, valueOffset + 16, littleEndian, signed);
  if (deg === null || min === null) return undefined;
  const secVal = sec ?? 0;
  const sign = deg < 0 || min < 0 || secVal < 0 ? -1 : 1;
  const dec = sign * (Math.abs(deg) + Math.abs(min) / 60 + Math.abs(secVal) / 3600);
  return Number.isFinite(dec) ? dec : undefined;
}

function readIfdStringEntry(
  view: DataView,
  tiffStart: number,
  entryOffset: number,
  littleEndian: boolean
): string {
  const type = view.getUint16(entryOffset + 2, littleEndian);
  const count = view.getUint32(entryOffset + 4, littleEndian);
  if (count === 0) return '';
  // Type 2 = ASCII, Type 1 = BYTE, Type 7 = UNDEFINED
  if (type !== 2 && type !== 1 && type !== 7) return '';
  if (count <= 4) {
    return readAsciiString(view, entryOffset + 8, count);
  }
  const relOffset = view.getUint32(entryOffset + 8, littleEndian);
  return readAsciiString(view, tiffStart + relOffset, Math.min(count, 320));
}

function parseExifSubIfd(
  view: DataView,
  tiffStart: number,
  ifdOffset: number,
  littleEndian: boolean
): { takenAt?: string; gpsIfdOffset?: number } {
  const absOffset = tiffStart + ifdOffset;
  if (absOffset < 0 || absOffset + 2 > view.byteLength) return {};
  const count = view.getUint16(absOffset, littleEndian);
  let dateOriginal = '';
  let createDate = '';
  let gpsIfdOffset: number | undefined;
  for (let i = 0; i < count; i += 1) {
    const entryOffset = absOffset + 2 + i * 12;
    if (entryOffset + 12 > view.byteLength) break;
    const tag = view.getUint16(entryOffset, littleEndian);
    if (tag === 0x9003) {
      dateOriginal = readIfdStringEntry(view, tiffStart, entryOffset, littleEndian);
    } else if (tag === 0x9004) {
      createDate = readIfdStringEntry(view, tiffStart, entryOffset, littleEndian);
    } else if (tag === 0x8825) {
      gpsIfdOffset = view.getUint32(entryOffset + 8, littleEndian);
    }
  }
  const takenAt = formatCaptureDate(dateOriginal || createDate);
  return {
    ...(takenAt ? { takenAt } : {}),
    ...(gpsIfdOffset ? { gpsIfdOffset } : {}),
  };
}

function parseGpsIfd(
  view: DataView,
  tiffStart: number,
  ifdOffset: number,
  littleEndian: boolean,
  flags: MetadataDiagFlags
): { latitude?: number; longitude?: number; locationLabel?: string } {
  const absOffset = tiffStart + ifdOffset;
  if (absOffset < 0 || absOffset + 2 > view.byteLength) return {};
  flags.hasGpsIfd = true;
  const count = view.getUint16(absOffset, littleEndian);

  let latRef = '';
  let lonRef = '';
  let latVal: number | undefined;
  let lonVal: number | undefined;
  let areaInfo = '';

  for (let i = 0; i < count; i += 1) {
    const entryOffset = absOffset + 2 + i * 12;
    if (entryOffset + 12 > view.byteLength) break;
    const tag = view.getUint16(entryOffset, littleEndian);
    const type = view.getUint16(entryOffset + 2, littleEndian);
    const valCount = view.getUint32(entryOffset + 4, littleEndian);

    if (tag === 0x0001) {
      latRef = readIfdStringEntry(view, tiffStart, entryOffset, littleEndian).toUpperCase();
    } else if (tag === 0x0003) {
      lonRef = readIfdStringEntry(view, tiffStart, entryOffset, littleEndian).toUpperCase();
    } else if (tag === 0x0002) {
      latVal = readGpsNumericValue(view, tiffStart, entryOffset, type, valCount, littleEndian);
    } else if (tag === 0x0004) {
      lonVal = readGpsNumericValue(view, tiffStart, entryOffset, type, valCount, littleEndian);
    } else if (tag === 0x001c) {
      areaInfo = readIfdStringEntry(view, tiffStart, entryOffset, littleEndian)
        .replace(/^ASCII\s*/i, '')
        .trim();
    }
  }

  if (latVal !== undefined) {
    if (latRef.startsWith('S')) latVal = -Math.abs(latVal);
    else if (latRef.startsWith('N')) latVal = Math.abs(latVal);
  }
  if (lonVal !== undefined) {
    if (lonRef.startsWith('W')) lonVal = -Math.abs(lonVal);
    else if (lonRef.startsWith('E')) lonVal = Math.abs(lonVal);
  }

  if (latVal === 0 && lonVal === 0) {
    flags.hadZeroedGps = true;
    return areaInfo ? { locationLabel: areaInfo.slice(0, 100) } : {};
  }

  if (!isValidCoordinates(latVal, lonVal)) {
    return areaInfo ? { locationLabel: areaInfo.slice(0, 100) } : {};
  }

  flags.gpsSource = 'exif-gps';
  return {
    latitude: Number(latVal!.toFixed(6)),
    longitude: Number(lonVal!.toFixed(6)),
    ...(areaInfo ? { locationLabel: areaInfo.slice(0, 100) } : {}),
  };
}

function parseIfdDirectory(
  view: DataView,
  tiffStart: number,
  ifdOffset: number,
  littleEndian: boolean,
  flags: MetadataDiagFlags
): {
  imageDescription?: string;
  takenAt?: string;
  latitude?: number;
  longitude?: number;
  locationLabel?: string;
  nextIfdOffset: number;
} {
  const ifdAbs = tiffStart + ifdOffset;
  if (ifdAbs < 0 || ifdAbs + 2 > view.byteLength) {
    return { nextIfdOffset: 0 };
  }
  const entryCount = view.getUint16(ifdAbs, littleEndian);
  if (entryCount > 500) {
    return { nextIfdOffset: 0 };
  }

  let imageDescription = '';
  let dateTime = '';
  let exifSubIfdOffset = 0;
  let gpsIfdOffset = 0;

  for (let i = 0; i < entryCount; i += 1) {
    const entryOffset = ifdAbs + 2 + i * 12;
    if (entryOffset + 12 > view.byteLength) break;
    const tag = view.getUint16(entryOffset, littleEndian);
    if (tag === 0x010e) {
      imageDescription = readIfdStringEntry(view, tiffStart, entryOffset, littleEndian);
    } else if (tag === 0x0132) {
      dateTime = readIfdStringEntry(view, tiffStart, entryOffset, littleEndian);
    } else if (tag === 0x8769) {
      exifSubIfdOffset = view.getUint32(entryOffset + 8, littleEndian);
    } else if (tag === 0x8825) {
      gpsIfdOffset = view.getUint32(entryOffset + 8, littleEndian);
    }
  }

  const nextPtrOffset = ifdAbs + 2 + entryCount * 12;
  const nextIfdOffset =
    nextPtrOffset + 4 <= view.byteLength
      ? view.getUint32(nextPtrOffset, littleEndian)
      : 0;

  const sub = exifSubIfdOffset
    ? parseExifSubIfd(view, tiffStart, exifSubIfdOffset, littleEndian)
    : {};
  const finalGpsOffset = gpsIfdOffset || sub.gpsIfdOffset || 0;
  const gps = finalGpsOffset
    ? parseGpsIfd(view, tiffStart, finalGpsOffset, littleEndian, flags)
    : {};

  const takenAt = sub.takenAt || formatCaptureDate(dateTime);
  return {
    ...(imageDescription ? { imageDescription } : {}),
    ...(takenAt ? { takenAt } : {}),
    ...(gps.latitude !== undefined && gps.longitude !== undefined
      ? { latitude: gps.latitude, longitude: gps.longitude }
      : {}),
    ...(gps.locationLabel ? { locationLabel: gps.locationLabel } : {}),
    nextIfdOffset,
  };
}

function parseTiffExif(
  view: DataView,
  tiffStart: number,
  flags: MetadataDiagFlags
): PhotoMetadata {
  if (tiffStart < 0 || tiffStart + 8 > view.byteLength) return {};
  const byteOrder = view.getUint16(tiffStart, false);
  const littleEndian = byteOrder === 0x4949;
  if (!littleEndian && byteOrder !== 0x4d4d) return {};
  if (view.getUint16(tiffStart + 2, littleEndian) !== 42) return {};

  flags.hasExif = true;
  const firstIfdOffset = view.getUint32(tiffStart + 4, littleEndian);
  const ifd0 = parseIfdDirectory(view, tiffStart, firstIfdOffset, littleEndian, flags);

  let ifd1: ReturnType<typeof parseIfdDirectory> = { nextIfdOffset: 0 };
  if (
    ifd0.nextIfdOffset > 0 &&
    ifd0.nextIfdOffset !== firstIfdOffset &&
    ifd0.latitude === undefined
  ) {
    ifd1 = parseIfdDirectory(view, tiffStart, ifd0.nextIfdOffset, littleEndian, flags);
  }

  const latitude = ifd0.latitude ?? ifd1.latitude;
  const longitude = ifd0.longitude ?? ifd1.longitude;
  const takenAt = ifd0.takenAt || ifd1.takenAt;
  const description = ifd0.imageDescription || ifd1.imageDescription;
  const locationLabel = ifd0.locationLabel || ifd1.locationLabel;

  return {
    ...(description ? { description } : {}),
    ...(takenAt ? { takenAt } : {}),
    ...(locationLabel ? { locationLabel } : {}),
    ...(latitude !== undefined && longitude !== undefined
      ? { latitude, longitude, metadataSource: 'exif-gps' as const }
      : locationLabel
      ? { metadataSource: 'xmp-place' as const }
      : {}),
  };
}

function parseXmpCoordinate(raw: string, isLat: boolean): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;

  const decimalVal = parseGpsCoordinate(trimmed);
  if (decimalVal !== undefined) {
    const lim = isLat ? 90 : 180;
    return decimalVal >= -lim && decimalVal <= lim ? Number(decimalVal.toFixed(6)) : undefined;
  }

  // XMP EXIF DMS format: "44,38.484S" or "44,38,29.04S"
  const match = trimmed.match(/^([+-]?\d+(?:\.\d+)?),(\d+(?:\.\d+)?)(?:,(\d+(?:\.\d+)?))?([NSEW])?$/i);
  if (!match) return undefined;
  const deg = Number(match[1]);
  const min = Number(match[2]);
  const sec = match[3] !== undefined ? Number(match[3]) : 0;
  if (!Number.isFinite(deg) || !Number.isFinite(min) || !Number.isFinite(sec)) return undefined;
  let dec = Math.abs(deg) + min / 60 + sec / 3600;
  const dir = (match[4] || '').toUpperCase();
  if (deg < 0 || dir === 'S' || dir === 'W') dec = -dec;
  const lim = isLat ? 90 : 180;
  return dec >= -lim && dec <= lim ? Number(dec.toFixed(6)) : undefined;
}

function extractXmlTagOrAttr(xmpText: string, names: string[]): string | undefined {
  for (const name of names) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const attrMatch = xmpText.match(new RegExp(`${escaped}="([^"]+)"`, 'i'));
    if (attrMatch?.[1]?.trim()) return attrMatch[1].trim();
    const elemMatch = xmpText.match(new RegExp(`<${escaped}>([^<]+)<\\/${escaped}>`, 'i'));
    if (elemMatch?.[1]?.trim()) return elemMatch[1].trim();
  }
  return undefined;
}

function parseXmpMetadata(xmpText: string, flags: MetadataDiagFlags): PhotoMetadata {
  flags.hasXmp = true;
  const out: PhotoMetadata = {};
  const latAttr = extractXmlTagOrAttr(xmpText, [
    'exif:GPSLatitude',
    'exifEX:GPSLatitude',
    'gps:GPSLatitude',
  ]);
  const lonAttr = extractXmlTagOrAttr(xmpText, [
    'exif:GPSLongitude',
    'exifEX:GPSLongitude',
    'gps:GPSLongitude',
  ]);

  if (latAttr && lonAttr) {
    const lat = parseXmpCoordinate(latAttr, true);
    const lon = parseXmpCoordinate(lonAttr, false);
    if (lat === 0 && lon === 0) {
      flags.hadZeroedGps = true;
    } else if (isValidCoordinates(lat, lon)) {
      out.latitude = lat;
      out.longitude = lon;
      out.metadataSource = 'xmp-gps';
      flags.gpsSource = 'xmp-gps';
    }
  } else {
    const posAttr = extractXmlTagOrAttr(xmpText, [
      'exif:GPSPosition',
      'Composite:GPSPosition',
    ]);
    if (posAttr) {
      const parsed = parseCoordinatePairInput(posAttr);
      if (parsed.state === 'valid') {
        out.latitude = parsed.latitude;
        out.longitude = parsed.longitude;
        out.metadataSource = 'xmp-gps';
        flags.gpsSource = 'xmp-gps';
      }
    }
  }

  const subloc = extractXmlTagOrAttr(xmpText, [
    'Iptc4xmpCore:Location',
    'Iptc4xmpExt:Sublocation',
    'exif:GPSAreaInformation',
  ]);
  const city = extractXmlTagOrAttr(xmpText, ['photoshop:City', 'Iptc4xmpExt:City']);
  const state = extractXmlTagOrAttr(xmpText, [
    'photoshop:State',
    'Iptc4xmpExt:ProvinceState',
  ]);
  const country = extractXmlTagOrAttr(xmpText, [
    'photoshop:Country',
    'Iptc4xmpExt:CountryName',
  ]);
  const place = formatPlaceLabel([subloc, city, state, country]);
  if (place) {
    out.locationLabel = place;
    flags.placeSource = 'xmp-place';
    if (!out.metadataSource) {
      out.metadataSource = 'xmp-place';
    }
  }

  const dateAttr = extractXmlTagOrAttr(xmpText, [
    'exif:DateTimeOriginal',
    'photoshop:DateCreated',
    'xmp:CreateDate',
  ]);
  const takenAt = formatCaptureDate(dateAttr);
  if (takenAt) {
    out.takenAt = takenAt;
  }
  return out;
}

function parseApp13Iptc(
  view: DataView,
  dataStart: number,
  dataEnd: number,
  flags: MetadataDiagFlags
): PhotoMetadata {
  if (dataStart + 14 > dataEnd) return {};
  const sig = readAsciiString(view, dataStart, 14);
  if (!sig.startsWith('Photoshop 3.0')) return {};
  let offset = dataStart + 14;

  let subloc = '';
  let city = '';
  let state = '';
  let country = '';

  const decoder = typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8', { fatal: false }) : null;

  while (offset + 12 <= dataEnd) {
    const bim = readAsciiString(view, offset, 4);
    if (bim !== '8BIM') break;
    const resourceId = view.getUint16(offset + 4, false);
    const nameLen = view.getUint8(offset + 6);
    const nameTotal = nameLen + 1 + ((nameLen + 1) % 2);
    const sizeOffset = offset + 6 + nameTotal;
    if (sizeOffset + 4 > dataEnd) break;
    const resourceSize = view.getUint32(sizeOffset, false);
    const resStart = sizeOffset + 4;
    const resEnd = Math.min(dataEnd, resStart + resourceSize);

    if (resourceId === 0x0404) {
      flags.hasIptc = true;
      let p = resStart;
      while (p + 5 <= resEnd) {
        if (view.getUint8(p) !== 0x1c) {
          p += 1;
          continue;
        }
        const record = view.getUint8(p + 1);
        const dataset = view.getUint8(p + 2);
        const len = view.getUint16(p + 3, false);
        p += 5;
        if (len > 0 && p + len <= resEnd && record === 2) {
          const bytes = new Uint8Array(view.buffer, view.byteOffset + p, len);
          const text = decoder
            ? decoder.decode(bytes).replace(/\s+/g, ' ').trim()
            : readAsciiString(view, p, len);
          if (dataset === 92 && !subloc) subloc = text;
          else if (dataset === 90 && !city) city = text;
          else if (dataset === 95 && !state) state = text;
          else if (dataset === 101 && !country) country = text;
        }
        p += len;
      }
    }

    offset = resEnd + (resourceSize % 2);
  }

  const place = formatPlaceLabel([subloc, city, state, country]);
  if (!place) return {};
  flags.placeSource = 'iptc-place';
  return {
    locationLabel: place,
    metadataSource: 'iptc-place',
  };
}

function mergeMetadataParts(primary: PhotoMetadata, fallback: PhotoMetadata): PhotoMetadata {
  const rawDesc = primary.description || fallback.description;
  const takenAt = primary.takenAt || fallback.takenAt;
  const latitude = primary.latitude ?? fallback.latitude;
  const longitude = primary.longitude ?? fallback.longitude;
  const locationLabel = primary.locationLabel || fallback.locationLabel;
  const metadataSource =
    primary.metadataSource && primary.metadataSource !== 'none'
      ? primary.metadataSource
      : fallback.metadataSource && fallback.metadataSource !== 'none'
      ? fallback.metadataSource
      : isValidCoordinates(latitude, longitude)
      ? 'exif-gps'
      : locationLabel
      ? 'xmp-place'
      : 'none';

  const merged: PhotoMetadata = {
    ...(rawDesc ? { description: rawDesc } : {}),
    ...(takenAt ? { takenAt } : {}),
    ...(locationLabel ? { locationLabel } : {}),
    ...(isValidCoordinates(latitude, longitude) ? { latitude, longitude } : {}),
    metadataSource,
  };
  return merged;
}

function parseExifFromJpeg(view: DataView, flags: MetadataDiagFlags): PhotoMetadata {
  let exifMeta: PhotoMetadata = {};
  let xmpMeta: PhotoMetadata = {};
  let iptcMeta: PhotoMetadata = {};

  const decoder = typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8', { fatal: false }) : null;

  let offset = 2;
  while (offset + 4 <= view.byteLength) {
    if (view.getUint8(offset) !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = view.getUint8(offset + 1);
    if (marker === 0xda || marker === 0xd9) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      offset += 2;
      continue;
    }
    const segmentLength = view.getUint16(offset + 2, false);
    if (segmentLength < 2) break;
    const segmentDataStart = offset + 4;
    const segmentEnd = Math.min(view.byteLength, offset + 2 + segmentLength);

    if (marker === 0xe1 && segmentDataStart + 6 <= view.byteLength) {
      const exifHeader = readAsciiString(view, segmentDataStart, 4);
      if (
        exifHeader === 'Exif' &&
        view.getUint8(segmentDataStart + 4) === 0 &&
        view.getUint8(segmentDataStart + 5) === 0
      ) {
        const parsed = parseTiffExif(view, segmentDataStart + 6, flags);
        exifMeta = mergeMetadataParts(exifMeta, parsed);
      } else if (segmentDataStart + 29 <= segmentEnd && decoder) {
        const xmpHeader = readAsciiString(view, segmentDataStart, 35);
        if (xmpHeader.startsWith('http://ns.adobe.com/xap/1.0/')) {
          const xmpBytes = new Uint8Array(
            view.buffer,
            view.byteOffset + segmentDataStart + 29,
            Math.max(0, segmentEnd - (segmentDataStart + 29))
          );
          const xmpText = decoder.decode(xmpBytes);
          if (xmpText) {
            xmpMeta = mergeMetadataParts(xmpMeta, parseXmpMetadata(xmpText, flags));
          }
        } else if (
          xmpHeader.startsWith('http://ns.adobe.com/xmp/extension/') &&
          segmentDataStart + 75 <= segmentEnd
        ) {
          const extBytes = new Uint8Array(
            view.buffer,
            view.byteOffset + segmentDataStart + 75,
            Math.max(0, segmentEnd - (segmentDataStart + 75))
          );
          const extText = decoder.decode(extBytes);
          if (extText) {
            xmpMeta = mergeMetadataParts(xmpMeta, parseXmpMetadata(extText, flags));
          }
        }
      }
    } else if (marker === 0xed && segmentDataStart + 14 <= segmentEnd) {
      iptcMeta = mergeMetadataParts(iptcMeta, parseApp13Iptc(view, segmentDataStart, segmentEnd, flags));
    }

    offset += 2 + segmentLength;
  }

  // Fallback scan past SOS for late XMP / Google Motion Photo trailing metadata
  if (!isValidCoordinates(exifMeta.latitude, exifMeta.longitude) && !isValidCoordinates(xmpMeta.latitude, xmpMeta.longitude) && decoder) {
    const scanStart = Math.min(view.byteLength, offset);
    if (view.byteLength - scanStart > 64 && view.byteLength - scanStart <= FULL_SCAN_MAX_BYTES) {
      const tailText = decoder.decode(new Uint8Array(view.buffer, view.byteOffset + scanStart, view.byteLength - scanStart));
      const xmpIdx = tailText.indexOf('<x:xmpmeta');
      if (xmpIdx !== -1) {
        const endIdx = tailText.indexOf('</x:xmpmeta>', xmpIdx);
        if (endIdx !== -1 && endIdx - xmpIdx < 200_000) {
          const lateXmp = parseXmpMetadata(tailText.slice(xmpIdx, endIdx + 12), flags);
          xmpMeta = mergeMetadataParts(xmpMeta, lateXmp);
        }
      }
    }
  }

  return mergeMetadataParts(mergeMetadataParts(exifMeta, xmpMeta), iptcMeta);
}

function parseExifFromWebp(view: DataView, flags: MetadataDiagFlags): PhotoMetadata {
  if (view.byteLength < 16) return {};
  let exifMeta: PhotoMetadata = {};
  let xmpMeta: PhotoMetadata = {};
  const decoder = typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8', { fatal: false }) : null;
  let offset = 12;
  while (offset + 8 <= view.byteLength) {
    const chunkId = readAsciiString(view, offset, 4);
    const chunkSize = view.getUint32(offset + 4, true);
    const dataStart = offset + 8;
    const dataEnd = Math.min(view.byteLength, dataStart + chunkSize);
    if (dataStart >= view.byteLength) break;
    if (chunkId === 'EXIF') {
      const hasPrefix =
        dataStart + 6 <= view.byteLength &&
        readAsciiString(view, dataStart, 4) === 'Exif' &&
        view.getUint8(dataStart + 4) === 0 &&
        view.getUint8(dataStart + 5) === 0;
      exifMeta = mergeMetadataParts(exifMeta, parseTiffExif(view, hasPrefix ? dataStart + 6 : dataStart, flags));
    } else if (chunkId === 'XMP ' && decoder && dataEnd > dataStart) {
      const xmpText = decoder.decode(new Uint8Array(view.buffer, view.byteOffset + dataStart, dataEnd - dataStart));
      xmpMeta = mergeMetadataParts(xmpMeta, parseXmpMetadata(xmpText, flags));
    }
    offset = dataStart + chunkSize + (chunkSize % 2);
  }
  return mergeMetadataParts(exifMeta, xmpMeta);
}

function parseExifFromPng(view: DataView, flags: MetadataDiagFlags): PhotoMetadata {
  let exifMeta: PhotoMetadata = {};
  let xmpMeta: PhotoMetadata = {};
  const decoder = typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8', { fatal: false }) : null;
  let offset = 8;
  while (offset + 12 <= view.byteLength) {
    const length = view.getUint32(offset, false);
    const type = readAsciiString(view, offset + 4, 4);
    const dataStart = offset + 8;
    const dataEnd = Math.min(view.byteLength, dataStart + length);
    if (type === 'eXIf' && dataStart + 8 <= view.byteLength) {
      exifMeta = mergeMetadataParts(exifMeta, parseTiffExif(view, dataStart, flags));
    } else if (type === 'iTXt' && decoder && dataEnd > dataStart + 20) {
      const chunkText = decoder.decode(new Uint8Array(view.buffer, view.byteOffset + dataStart, dataEnd - dataStart));
      if (chunkText.includes('XML:com.adobe.xmp')) {
        const xmpStart = chunkText.indexOf('<x:xmpmeta');
        if (xmpStart !== -1) {
          xmpMeta = mergeMetadataParts(xmpMeta, parseXmpMetadata(chunkText.slice(xmpStart), flags));
        }
      }
    }
    if (type === 'IDAT' || type === 'IEND') break;
    offset = dataStart + length + 4;
  }
  return mergeMetadataParts(exifMeta, xmpMeta);
}

function parseExifFromBuffer(buffer: ArrayBuffer, flags: MetadataDiagFlags): PhotoMetadata {
  const view = new DataView(buffer);
  if (view.byteLength < 12) return {};

  if (view.getUint16(0, false) === 0xffd8) {
    return parseExifFromJpeg(view, flags);
  }

  const b0 = view.getUint16(0, false);
  const b2 = view.getUint16(2, false);
  if ((b0 === 0x4949 && b2 === 0x2a00) || (b0 === 0x4d4d && b2 === 0x002a)) {
    return parseTiffExif(view, 0, flags);
  }

  if (
    view.byteLength >= 16 &&
    readAsciiString(view, 0, 4) === 'RIFF' &&
    readAsciiString(view, 8, 4) === 'WEBP'
  ) {
    return parseExifFromWebp(view, flags);
  }

  if (view.getUint32(0, false) === 0x89504e47) {
    return parseExifFromPng(view, flags);
  }

  return {};
}

function parseExifrOutput(
  raw: Record<string, Record<string, unknown> | undefined> | null | undefined,
  flags: MetadataDiagFlags
): PhotoMetadata {
  if (!raw || typeof raw !== 'object') return {};

  const ifd0 = (raw.ifd0 ?? {}) as Record<string, unknown>;
  const ifd1 = (raw.ifd1 ?? {}) as Record<string, unknown>;
  const exif = (raw.exif ?? {}) as Record<string, unknown>;
  const gps = (raw.gps ?? {}) as Record<string, unknown>;
  const xmp = (raw.xmp ?? {}) as Record<string, unknown>;
  const iptc = (raw.iptc ?? {}) as Record<string, unknown>;

  if (Object.keys(ifd0).length > 0 || Object.keys(exif).length > 0 || Object.keys(ifd1).length > 0) {
    flags.hasExif = true;
  }
  if (Object.keys(gps).length > 0) {
    flags.hasGpsIfd = true;
  }
  if (Object.keys(xmp).length > 0) {
    flags.hasXmp = true;
  }
  if (Object.keys(iptc).length > 0) {
    flags.hasIptc = true;
  }

  let lat = typeof gps.latitude === 'number' && Number.isFinite(gps.latitude) ? gps.latitude : undefined;
  let lon = typeof gps.longitude === 'number' && Number.isFinite(gps.longitude) ? gps.longitude : undefined;

  if (lat === undefined || lon === undefined) {
    const rawLat = gps.GPSLatitude ?? ifd0.GPSLatitude ?? xmp.GPSLatitude;
    const rawLon = gps.GPSLongitude ?? ifd0.GPSLongitude ?? xmp.GPSLongitude;
    if (Array.isArray(rawLat) && rawLat.length >= 3) {
      const [d, m, s] = rawLat.map(Number);
      if (Number.isFinite(d) && Number.isFinite(m)) {
        const sVal = Number.isFinite(s) ? s : 0;
        const sign = d < 0 || m < 0 || sVal < 0 ? -1 : 1;
        lat = sign * (Math.abs(d) + Math.abs(m) / 60 + Math.abs(sVal) / 3600);
        if (String(gps.GPSLatitudeRef ?? '').toUpperCase().startsWith('S')) lat = -Math.abs(lat);
      }
    } else if (typeof rawLat === 'string') {
      lat = parseXmpCoordinate(rawLat, true);
    }
    if (Array.isArray(rawLon) && rawLon.length >= 3) {
      const [d, m, s] = rawLon.map(Number);
      if (Number.isFinite(d) && Number.isFinite(m)) {
        const sVal = Number.isFinite(s) ? s : 0;
        const sign = d < 0 || m < 0 || sVal < 0 ? -1 : 1;
        lon = sign * (Math.abs(d) + Math.abs(m) / 60 + Math.abs(sVal) / 3600);
        if (String(gps.GPSLongitudeRef ?? '').toUpperCase().startsWith('W')) lon = -Math.abs(lon);
      }
    } else if (typeof rawLon === 'string') {
      lon = parseXmpCoordinate(rawLon, false);
    }
  }

  let metadataSource: PhotoMetadataSource = 'none';
  if (lat === 0 && lon === 0) {
    flags.hadZeroedGps = true;
    lat = undefined;
    lon = undefined;
  } else if (isValidCoordinates(lat, lon)) {
    lat = Number(lat!.toFixed(6));
    lon = Number(lon!.toFixed(6));
    metadataSource =
      typeof gps.latitude === 'number' || gps.GPSLatitude !== undefined
        ? 'exif-gps'
        : 'xmp-gps';
    flags.gpsSource = metadataSource;
  } else {
    lat = undefined;
    lon = undefined;
  }

  const locationShownRaw = xmp.LocationShown;
  const locationShown = Array.isArray(locationShownRaw)
    ? (locationShownRaw[0] as Record<string, unknown> | undefined)
    : (locationShownRaw as Record<string, unknown> | undefined);

  const xmpPlace = formatPlaceLabel([
    xmp.Location,
    locationShown?.Sublocation,
    xmp.Sublocation,
    locationShown?.City,
    xmp.City,
    locationShown?.ProvinceState,
    xmp.State,
    xmp.ProvinceState,
    locationShown?.CountryName,
    xmp.Country,
    xmp.CountryName,
    typeof gps.GPSAreaInformation === 'string'
      ? gps.GPSAreaInformation.replace(/^ASCII\s*/i, '')
      : undefined,
  ]);
  const iptcPlace = formatPlaceLabel([
    iptc.Sublocation,
    iptc['Sub-location'],
    iptc.City,
    iptc.ProvinceState,
    iptc['Province-State'],
    iptc.Country,
    iptc['Country-PrimaryLocationName'],
  ]);

  let locationLabel: string | undefined;
  if (xmpPlace) {
    locationLabel = xmpPlace;
    flags.placeSource = 'xmp-place';
    if (metadataSource === 'none') metadataSource = 'xmp-place';
  } else if (iptcPlace) {
    locationLabel = iptcPlace;
    flags.placeSource = 'iptc-place';
    if (metadataSource === 'none') metadataSource = 'iptc-place';
  }

  const rawDate =
    exif.DateTimeOriginal ??
    exif.CreateDate ??
    ifd0.ModifyDate ??
    ifd0.DateTime ??
    xmp.DateCreated ??
    xmp.CreateDate ??
    iptc.DateCreated;
  const takenAt =
    typeof rawDate === 'string' ? formatCaptureDate(rawDate) : undefined;

  const rawDesc =
    ifd0.ImageDescription ??
    xmp.description ??
    xmp.Description ??
    iptc.Caption ??
    iptc['Caption-Abstract'];
  const description =
    typeof rawDesc === 'string'
      ? rawDesc.replace(/\s+/g, ' ').trim()
      : undefined;

  return {
    ...(description ? { description } : {}),
    ...(takenAt ? { takenAt } : {}),
    ...(locationLabel ? { locationLabel } : {}),
    ...(lat !== undefined && lon !== undefined ? { latitude: lat, longitude: lon } : {}),
    metadataSource,
  };
}

function buildMetadataDiagnostic(
  meta: PhotoMetadata,
  flags: MetadataDiagFlags
): string {
  if (isValidCoordinates(meta.latitude, meta.longitude)) {
    const src = flags.gpsSource === 'xmp-gps' ? 'XMP' : 'EXIF';
    return `GPS location detected from ${src} metadata (${flags.format}).`;
  }
  if (meta.locationLabel) {
    const src = flags.placeSource === 'iptc-place' ? 'IPTC' : 'XMP';
    return `Place name detected from ${src} metadata (${flags.format}, no GPS coordinates).`;
  }
  if (flags.hadZeroedGps) {
    return `Format: ${flags.format} · EXIF GPS found but zeroed out (0, 0) — Android gallery/picker often strips location. Try picking the original file from Files.`;
  }
  if (flags.hasExif && !flags.hasGpsIfd) {
    const dateNote = meta.takenAt ? ' with capture date' : '';
    return `Format: ${flags.format} · EXIF found${dateNote}, no GPS tags — Android gallery/picker often strips location. Try picking the original file from Files.`;
  }
  const foundHeaders: string[] = [];
  if (flags.hasExif) foundHeaders.push('EXIF');
  if (flags.hasXmp) foundHeaders.push('XMP');
  if (flags.hasIptc) foundHeaders.push('IPTC');
  if (foundHeaders.length > 0) {
    return `Format: ${flags.format} · ${foundHeaders.join('/')} found, no location tags in this file.`;
  }
  return `Format: ${flags.format} · No EXIF, XMP, or IPTC metadata headers found in this file.`;
}

async function runExifrWithTimeout(
  buffer: ArrayBuffer
): Promise<Record<string, Record<string, unknown> | undefined> | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const parsePromise = exifr.parse(buffer, {
      tiff: true,
      ifd1: true,
      exif: true,
      gps: true,
      xmp: true,
      iptc: true,
      multiSegment: true,
      translateKeys: true,
      translateValues: true,
      reviveValues: false,
      mergeOutput: false,
    }) as Promise<Record<string, Record<string, unknown> | undefined> | null>;
    const timeoutPromise = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), EXIFR_TIMEOUT_MS);
    });
    return await Promise.race([parsePromise, timeoutPromise]);
  } catch {
    return null;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

const SKIP_EXIF_MIME_TYPES = new Set([
  'image/gif',
  'image/svg+xml',
  'image/bmp',
  'image/x-icon',
]);

export async function extractJpegExifMetadata(blob: Blob): Promise<PhotoMetadata> {
  const fileName = 'name' in blob && typeof (blob as File).name === 'string' ? (blob as File).name : undefined;
  try {
    const type = (blob.type || '').toLowerCase();
    if (type && SKIP_EXIF_MIME_TYPES.has(type)) {
      const fmt = type.includes('gif') ? 'GIF' : type.includes('svg') ? 'SVG' : 'BMP';
      return {
        metadataSource: 'none',
        metadataDiagnostic: `Format: ${fmt} · This format does not normally store GPS metadata.`,
      };
    }

    const initialSize = Math.min(blob.size, INITIAL_HEADER_READ_BYTES);
    const initialBuffer = await blob.slice(0, initialSize).arrayBuffer();
    const initialView = new DataView(initialBuffer);
    const format = detectImageFormat(initialView, type, fileName);

    const flags: MetadataDiagFlags = {
      format,
      hasExif: false,
      hasXmp: false,
      hasIptc: false,
      hasGpsIfd: false,
      hadZeroedGps: false,
    };

    const needsFullContainerRead =
      (format === 'HEIC/HEIF' ||
        format === 'AVIF' ||
        format === 'TIFF/DNG' ||
        format.startsWith('ISOBMFF')) &&
      blob.size > initialSize &&
      blob.size <= FULL_SCAN_MAX_BYTES;

    let activeBuffer = needsFullContainerRead ? await blob.arrayBuffer() : initialBuffer;

    const mergeHybrid = (exifrPart: PhotoMetadata, customPart: PhotoMetadata): PhotoMetadata => {
      // Custom binary parser handles signed SRATIONAL DMS + GPSLatitudeRef/LongitudeRef correctly
      // (exifr can miscompute negative SRATIONAL degrees when paired with S/W ref).
      const preferCustomGps =
        customPart.metadataSource === 'exif-gps' &&
        isValidCoordinates(customPart.latitude, customPart.longitude);
      const base = preferCustomGps
        ? {
            ...exifrPart,
            latitude: customPart.latitude,
            longitude: customPart.longitude,
            metadataSource: 'exif-gps' as const,
          }
        : exifrPart;
      return mergeMetadataParts(base, customPart);
    };

    let exifrRaw = await runExifrWithTimeout(activeBuffer);
    let fromExifr = parseExifrOutput(exifrRaw, flags);
    let fromCustom = parseExifFromBuffer(activeBuffer, flags);
    let merged = mergeHybrid(fromExifr, fromCustom);

    // If initial slice missed location on a large file (e.g., late XMP / MPF), retry on full buffer
    if (
      !isValidCoordinates(merged.latitude, merged.longitude) &&
      !merged.locationLabel &&
      activeBuffer === initialBuffer &&
      blob.size > initialSize &&
      blob.size <= FULL_SCAN_MAX_BYTES
    ) {
      activeBuffer = await blob.arrayBuffer();
      exifrRaw = await runExifrWithTimeout(activeBuffer);
      fromExifr = parseExifrOutput(exifrRaw, flags);
      fromCustom = parseExifFromBuffer(activeBuffer, flags);
      merged = mergeHybrid(fromExifr, fromCustom);
    }

    const formattedDesc = buildLocalPhotoDescription(merged);
    if (formattedDesc) {
      merged.description = formattedDesc;
    }
    merged.metadataDiagnostic = buildMetadataDiagnostic(merged, flags);
    return merged;
  } catch {
    return {
      metadataSource: 'none',
      metadataDiagnostic: 'Could not read metadata from this file.',
    };
  }
}

export const extractPhotoMetadata = extractJpegExifMetadata;



function fnv1aHashBytes(bytes: Uint8Array, seed: number): number {
  let hash = seed >>> 0;
  for (let i = 0; i < bytes.length; i += 1) {
    hash ^= bytes[i];
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/**
 * Lightweight content fingerprint based on file size + head 64 KB + tail 64 KB.
 * Avoids filename collisions (e.g. IMG_0001.JPG from different cameras) while
 * staying fast on low-RAM Android TV devices.
 */
export async function computePhotoFingerprint(blob: Blob): Promise<string> {
  const size = blob.size;
  const headEnd = Math.min(size, FINGERPRINT_SLICE_BYTES);
  const tailStart = Math.max(0, size - FINGERPRINT_SLICE_BYTES);

  const [headBuf, tailBuf] = await Promise.all([
    blob.slice(0, headEnd).arrayBuffer(),
    tailStart > 0 ? blob.slice(tailStart, size).arrayBuffer() : Promise.resolve(new ArrayBuffer(0)),
  ]);

  const headBytes = new Uint8Array(headBuf);
  const tailBytes = new Uint8Array(tailBuf);

  let h1 = fnv1aHashBytes(headBytes, 0x811c9dc5);
  h1 = fnv1aHashBytes(tailBytes, h1 ^ (size & 0xffffffff));

  let h2 = fnv1aHashBytes(headBytes, 0x9e3779b1);
  h2 = fnv1aHashBytes(tailBytes, h2 ^ ((size >>> 16) & 0xffffffff));

  return `${size.toString(36)}-${h1.toString(16).padStart(8, '0')}-${h2
    .toString(16)
    .padStart(8, '0')}`;
}

import contentSafetyRules from './contentSafetyRules.json';

export interface SafetyCandidateInput {
  title?: string;
  url?: string;
  sourceUrl?: string;
  creator?: string;
  sourceName?: string;
  categories?: string;
  description?: string;
  objectName?: string;
  medium?: string;
  tags?: string[];
}

function stripAndDecodeText(raw?: string): string {
  if (!raw || typeof raw !== 'string') return '';
  let text = raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
  try {
    if (text.includes('%')) {
      text = decodeURIComponent(text);
    }
  } catch {
    // Ignore malformed percent-encoding in URLs
  }
  return text.trim();
}

function normalizeTokenText(raw?: string): string {
  const cleaned = stripAndDecodeText(raw).toLowerCase();
  if (!cleaned) return '';
  return cleaned
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[_\-/.|,;:()[\]{}#?&=+'"!]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function compileWordListRegex(terms: string[]): RegExp {
  return new RegExp(`\\b(${terms.join('|')})\\b`, 'i');
}

/**
 * Tier 1: Unconditional block terms — pornography, sexual acts, fetish, NSFW/adult hosts,
 * explicit modern slang/anatomy, naturism/nudism, and non-art glamour/erotica photography.
 * Blocked everywhere regardless of source or surrounding words.
 */
const HARD_EXPLICIT_REGEX = compileWordListRegex(contentSafetyRules.hardExplicit);

/**
 * Tier 2: General nudity, suggestive clothing, and explicit body-category terms.
 * Blocked for photographs and general uploads; allowed only when verified as
 * classical/museum fine art (painting, sculpture, statue, drawing, print) with
 * zero photographic/non-art markers.
 */
const NUDITY_OR_SUGGESTIVE_REGEX = compileWordListRegex(contentSafetyRules.nudityOrSuggestive);

/**
 * Strong signals indicating photographic media or contemporary real-person shoots.
 * Disqualifies Tier 2 classical-art exemptions so Wikimedia "nude photography"
 * or camera-shot portraits never slip through under "art" tags.
 */
const PHOTO_OR_CONTEMPORARY_SHOOT_REGEX = compileWordListRegex(
  contentSafetyRules.photoOrContemporaryShoot
);

/**
 * Indicators of classical fine art, paintings, or museum sculptures/statues.
 */
const CLASSICAL_ART_REGEX = compileWordListRegex(contentSafetyRules.classicalArt);

const PHOTO_QUERY_INTENT_REGEX = compileWordListRegex(contentSafetyRules.photoQueryIntent);

export function isClassicalArtQuery(rawQuery: string): boolean {
  const norm = normalizeTokenText(rawQuery);
  if (!norm) return false;
  return CLASSICAL_ART_REGEX.test(norm) && !PHOTO_QUERY_INTENT_REGEX.test(norm);
}

export function isSearchQueryBlocked(rawQuery: string): boolean {
  const norm = normalizeTokenText(rawQuery);
  if (!norm) return false;
  if (HARD_EXPLICIT_REGEX.test(norm)) {
    return true;
  }
  if (NUDITY_OR_SUGGESTIVE_REGEX.test(norm)) {
    return !(CLASSICAL_ART_REGEX.test(norm) && !PHOTO_QUERY_INTENT_REGEX.test(norm));
  }
  return false;
}

export function isExplicitOrUnsafeCandidate(candidate: SafetyCandidateInput): boolean {
  const combined = normalizeTokenText(
    [
      candidate.title,
      candidate.url,
      candidate.sourceUrl,
      candidate.creator,
      candidate.categories,
      candidate.description,
      candidate.objectName,
      candidate.medium,
      ...(candidate.tags ?? []),
    ]
      .filter(Boolean)
      .join(' ')
  );

  if (!combined) return false;

  // Tier 1: Always reject unconditional explicit / adult / naturism markers
  if (HARD_EXPLICIT_REGEX.test(combined)) {
    return true;
  }

  // Tier 2: Nudity / suggestive terms
  if (!NUDITY_OR_SUGGESTIVE_REGEX.test(combined)) {
    return false;
  }

  // Reject immediately if photographic or real-person shoot markers exist anywhere
  if (PHOTO_OR_CONTEMPORARY_SHOOT_REGEX.test(combined)) {
    return true;
  }

  const isTrustedMuseum =
    candidate.sourceName === 'Cleveland Museum' ||
    candidate.sourceName === 'Art Institute of Chicago';

  if (isTrustedMuseum) {
    // Allow non-photographic museum artworks (paintings, statues, drawings, prints)
    const mediumNorm = normalizeTokenText(candidate.medium);
    if (mediumNorm && /\b(photo|photograph|gelatin|silver print|c print|chromogenic|daguerreotype|albumen|tintype|ambrotype)\b/i.test(mediumNorm)) {
      return true;
    }
    return false;
  }

  // For open archives (Wikimedia Commons, Openverse, etc.), require clear classical art / statue signals
  // and no photographic markers
  return !CLASSICAL_ART_REGEX.test(combined);
}

export function buildWikimediaSafeSearchTerms(rawQuery: string): string {
  if (isClassicalArtQuery(rawQuery)) {
    return `${rawQuery} -pornography -porno -nsfw -hentai -onlyfans -playboy -fkk -naturism`;
  }
  return `${rawQuery} -nudity -nude -naked -erotic -erotica -topless -naturism -nudism -pornography -boudoir -fkk`;
}

/**
 * Feder Notes — PDF Text Normalization & Accent Span Merging
 *
 * Fixes classic LaTeX / pdfTeX (OT1) & legacy PDF font-encoding quirks where
 * accented European / Spanish characters are emitted as separate spacing
 * diacritics placed before/after base letters (often with dotless `ı` U+0131
 * or `ȷ` U+0237), e.g.:
 *   "Mag´ıster en Ingenier´ıa Civil" -> "Magíster en Ingeniería Civil"
 *   "Dise˜no Estructural y T´ecnica" -> "Diseño Estructural y Técnica"
 *   "ling¨u´ıstica" -> "lingüística"
 *   "eﬁciencia y ﬂujo" -> "eficiencia y flujo"
 */

const ACUTE_MAP = {
  a: 'á', A: 'Á',
  e: 'é', E: 'É',
  i: 'í', I: 'Í', ı: 'í',
  o: 'ó', O: 'Ó',
  u: 'ú', U: 'Ú',
  y: 'ý', Y: 'Ý',
  c: 'ć', C: 'Ć',
  n: 'ń', N: 'Ń',
  s: 'ś', S: 'Ś',
  z: 'ź', Z: 'Ź',
};

const GRAVE_MAP = {
  a: 'à', A: 'À',
  e: 'è', E: 'È',
  i: 'ì', I: 'Ì', ı: 'ì',
  o: 'ò', O: 'Ò',
  u: 'ù', U: 'Ù',
};

const TILDE_MAP = {
  n: 'ñ', N: 'Ñ',
  a: 'ã', A: 'Ã',
  o: 'õ', O: 'Õ',
};

const DIAERESIS_MAP = {
  a: 'ä', A: 'Ä',
  e: 'ë', E: 'Ë',
  i: 'ï', I: 'Ï', ı: 'ï',
  o: 'ö', O: 'Ö',
  u: 'ü', U: 'Ü',
  y: 'ÿ', Y: 'Ÿ',
};

const CIRCUMFLEX_MAP = {
  a: 'â', A: 'Â',
  e: 'ê', E: 'Ê',
  i: 'î', I: 'Î', ı: 'î',
  o: 'ô', O: 'Ô',
  u: 'û', U: 'Û',
};

const CEDILLA_MAP = {
  c: 'ç', C: 'Ç',
  s: 'ş', S: 'Ş',
  t: 'ţ', T: 'Ţ',
};

const RING_MAP = {
  a: 'å', A: 'Å',
  u: 'ů', U: 'Ů',
};

const CARON_MAP = {
  c: 'č', C: 'Č',
  s: 'š', S: 'Š',
  z: 'ž', Z: 'Ž',
  r: 'ř', R: 'Ř',
  d: 'ď', D: 'Ď',
  t: 'ť', T: 'Ť',
  n: 'ň', N: 'Ň',
  e: 'ě', E: 'Ě',
};

const MACRON_MAP = {
  a: 'ā', A: 'Ā',
  e: 'ē', E: 'Ē',
  i: 'ī', I: 'Ī', ı: 'ī',
  o: 'ō', O: 'Ō',
  u: 'ū', U: 'Ū',
};

const BREVE_MAP = {
  a: 'ă', A: 'Ă',
  e: 'ĕ', E: 'Ĕ',
  i: 'ĭ', I: 'Ĭ', ı: 'ĭ',
  o: 'ŏ', O: 'Ŏ',
  u: 'ŭ', U: 'Ŭ',
  g: 'ğ', G: 'Ğ',
};

const LIGATURE_MAP = {
  '\uFB00': 'ff',
  '\uFB01': 'fi',
  '\uFB02': 'fl',
  '\uFB03': 'ffi',
  '\uFB04': 'ffl',
  '\uFB05': 'st',
  '\uFB06': 'st',
};

const ACCENT_CHARS = new Set([
  '´', 'ˊ', '΄', '\u0301',
  '˜', '\u0303',
  '¨', '\u0308',
  'ˋ', '\u0300',
  'ˆ', '\u0302',
  '¸', '\u0327',
  'ˇ', '\u030C',
  '¯', '\u0304',
  '˚', '\u030A',
  '˘', '\u0306',
]);

function isStandaloneAccent(str) {
  if (!str) return false;
  for (const ch of str) {
    if (!ACCENT_CHARS.has(ch)) return false;
  }
  return true;
}

function endsWithAccent(str) {
  if (!str) return false;
  return ACCENT_CHARS.has(str[str.length - 1]);
}

const COMBINABLE_BASE_START_RE = /^[aAeEiIoOuUyYcCnNsSzZrRdDtTgGıȷ]/;

/**
 * Normalize PDF-extracted text so Spanish & European accented characters,
 * LaTeX OT1 dotless-i accents, combining marks, and ligatures render cleanly.
 */
export function normalizePdfText(raw, { collapseWhitespace = false } = {}) {
  if (!raw || typeof raw !== 'string') return '';
  let s = raw;

  // Strip zero-width artifacts and soft hyphens
  s = s.replace(/[\u00AD\u200B\uFEFF]/g, '');

  // Expand standard typographic ligatures (ﬁ, ﬂ, ﬀ, ﬃ, ﬄ)
  s = s.replace(/[\uFB00-\uFB06]/g, (m) => LIGATURE_MAP[m] || m);

  // Convert dotless ı/ȷ adjacent to Unicode combining marks before NFC composition
  // (Handles both standard NFD "Magı\u0301ster" and reversed "\u0301ı")
  s = s.replace(/ı([\u0300-\u036F])/g, 'i$1');
  s = s.replace(/ȷ([\u0300-\u036F])/g, 'j$1');
  s = s.replace(/\u0301ı/g, 'í');
  s = s.replace(/\u0300ı/g, 'ì');
  s = s.replace(/\u0302ı/g, 'î');
  s = s.replace(/\u0308ı/g, 'ï');

  // Compose standard Unicode combining diacritics FIRST (e.g. "i\u0301" -> "í", "n\u0303" -> "ñ")
  // so combining marks following their base letter never get mis-attached to the next letter!
  s = s.normalize('NFC');

  // 1. Pre-positioned SPACING accents BEFORE base letter (LaTeX / pdfTeX OT1 encoding)
  //    Processed BEFORE post-positioned accents so Spanish hiatus words like
  //    "pa´ıs" -> "país", "ra´ız" -> "raíz", "ba´ul" -> "baúl" combine with the right vowel!
  s = s.replace(/(?:´|ˊ|΄|\u0301)([aAeEiIoOuUyYcCnNsSzZı])/g, (_, ch) => ACUTE_MAP[ch] || ch);
  // Also handle accent separated by a single space before dotless ı or inside a word
  s = s.replace(/(?:´|ˊ|΄|\u0301)[ \t]+(ı)/g, (_, ch) => ACUTE_MAP[ch] || ch);
  s = s.replace(/([A-Za-zÀ-ÖØ-öø-ÿ])(?:´|ˊ|΄|\u0301)[ \t]+([aeiouAEIOUı])/g, (_, prev, ch) => prev + (ACUTE_MAP[ch] || ch));

  s = s.replace(/(?:˜|\u0303)([nNaAoO])/g, (_, ch) => TILDE_MAP[ch] || ch);
  s = s.replace(/([A-Za-zÀ-ÖØ-öø-ÿ])(?:˜|\u0303)[ \t]+([nNaAoO])/g, (_, prev, ch) => prev + (TILDE_MAP[ch] || ch));
  // Legacy dvips ASCII tilde inside words (e.g. "Dise~no", "Espa~nol", "a~no")
  s = s.replace(/([A-Za-zÀ-ÖØ-öø-ÿ])~([nNaAoO])(?=[A-Za-zÀ-ÖØ-öø-ÿ])/g, (_, prev, ch) => prev + (TILDE_MAP[ch] || ch));

  s = s.replace(/(?:¨|\u0308)([aAeEiIoOuUyYı])/g, (_, ch) => DIAERESIS_MAP[ch] || ch);
  s = s.replace(/([A-Za-zÀ-ÖØ-öø-ÿ])(?:¨|\u0308)[ \t]+([aAeEiIoOuUyYı])/g, (_, prev, ch) => prev + (DIAERESIS_MAP[ch] || ch));

  s = s.replace(/(?:ˋ|\u0300)([aAeEiIoOuUı])/g, (_, ch) => GRAVE_MAP[ch] || ch);
  // Single ASCII backtick before dotless ı or inside a word (never touches ``quotes'' or `code`)
  s = s.replace(/(?<!`)`(ı)/g, (_, ch) => GRAVE_MAP[ch] || ch);
  s = s.replace(/([A-Za-zÀ-ÖØ-öø-ÿ])`([aeiouAEIOUı])/g, (_, prev, ch) => prev + (GRAVE_MAP[ch] || ch));

  s = s.replace(/(?:ˆ|\u0302)([aAeEiIoOuUı])/g, (_, ch) => CIRCUMFLEX_MAP[ch] || ch);
  s = s.replace(/(?:¸|\u0327)([cCsStT])/g, (_, ch) => CEDILLA_MAP[ch] || ch);
  s = s.replace(/(?:˚|\u030A)([aAuU])/g, (_, ch) => RING_MAP[ch] || ch);
  s = s.replace(/(?:ˇ|\u030C)([cCsSzZrRdDtTnNeE])/g, (_, ch) => CARON_MAP[ch] || ch);
  s = s.replace(/(?:¯|\u0304)([aAeEiIoOuUı])/g, (_, ch) => MACRON_MAP[ch] || ch);
  s = s.replace(/(?:˘|\u0306)([aAeEiIoOuUgGı])/g, (_, ch) => BREVE_MAP[ch] || ch);

  // 2. Post-positioned spacing accents AFTER base letter (some Word/Quartz/pdfTeX streams)
  s = s.replace(/([aAeEiIoOuUyYı])[´ˊ΄]/g, (_, ch) => ACUTE_MAP[ch] || ch);
  s = s.replace(/([nNaAoO])˜/g, (_, ch) => TILDE_MAP[ch] || ch);
  s = s.replace(/([aAeEiIoOuUyYı])¨/g, (_, ch) => DIAERESIS_MAP[ch] || ch);
  s = s.replace(/([aAeEiIoOuUı])ˋ/g, (_, ch) => GRAVE_MAP[ch] || ch);
  s = s.replace(/([aAeEiIoOuUı])ˆ/g, (_, ch) => CIRCUMFLEX_MAP[ch] || ch);
  s = s.replace(/([cCsStT])¸/g, (_, ch) => CEDILLA_MAP[ch] || ch);

  // 3. Final NFC pass
  s = s.normalize('NFC');

  if (collapseWhitespace) {
    // Rejoin words broken across lines with a trailing hyphen (e.g. "estruc-\ntural" -> "estructural")
    s = s.replace(/([A-Za-zÀ-ÖØ-öø-ÿ])-\s*[\r\n]+\s*([a-zà-öø-ÿ])/g, '$1$2');
    s = s.replace(/\s+/g, ' ').trim();
  }

  return s;
}

function unionRects(a, b) {
  const minX = Math.min(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxR = Math.max(a.x + a.width, b.x + b.width);
  const maxB = Math.max(a.y + a.height, b.y + b.height);
  return { x: minX, y: minY, width: maxR - minX, height: maxB - minY };
}

function isSameVisualLine(a, b) {
  const maxFont = Math.max(a.fontSize || 10, b.fontSize || 10);
  const cyA = a.rect.y + a.rect.height * 0.5;
  const cyB = b.rect.y + b.rect.height * 0.5;
  return Math.abs(cyA - cyB) <= maxFont * 0.9;
}

function isHorizontallyClose(a, b) {
  const maxFont = Math.max(a.fontSize || 10, b.fontSize || 10);
  const gapAB = b.rect.x - (a.rect.x + a.rect.width);
  const gapBA = a.rect.x - (b.rect.x + b.rect.width);
  const gap = Math.max(gapAB, gapBA);
  return gap <= maxFont * 0.9;
}

function horizontalOverlap(a, b) {
  return Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
}

/**
 * Merge separated LaTeX accent spans (e.g., ["Mag", "´", "ıster"] or ["Mag´", "ıster"])
 * into clean normalized spans & build an accurate fullText index for search.
 */
export function mergeAndNormalizePdfTextItems(rawItems) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return { fullText: '', items: [] };
  }

  // Clone so we never mutate caller's objects
  const work = rawItems
    .filter((it) => it && it.str && (it.str.trim().length > 0 || (it.rect?.width || 0) >= 1))
    .map((it) => ({
      str: it.str,
      fontSize: it.fontSize || 10,
      hasEOL: Boolean(it.hasEOL),
      rect: { ...it.rect },
    }));

  const merged = [];
  for (let i = 0; i < work.length; i++) {
    const cur = work[i];
    const trimmed = cur.str.trim();

    // Case 1: Standalone accent span -> merge with whichever adjacent span it visually sits over
    if (trimmed && isStandaloneAccent(trimmed)) {
      const next = work[i + 1];
      const prev = merged[merged.length - 1];

      const canMergeNext = Boolean(
        next &&
          COMBINABLE_BASE_START_RE.test(next.str.trimStart()) &&
          isSameVisualLine(cur, next) &&
          isHorizontallyClose(cur, next)
      );
      const canMergePrev = Boolean(
        prev &&
          isSameVisualLine(prev, cur) &&
          isHorizontallyClose(prev, cur) &&
          normalizePdfText(prev.str + trimmed) !== prev.str + trimmed
      );

      if (canMergeNext && canMergePrev) {
        const nextStartsDotless = /^[ıȷ]/.test(next.str.trimStart());
        const overlapPrev = horizontalOverlap(cur.rect, prev.rect);
        const overlapNext = horizontalOverlap(cur.rect, next.rect);
        if (!nextStartsDotless && overlapPrev > overlapNext + 0.5) {
          prev.str = prev.str + trimmed;
          prev.rect = unionRects(prev.rect, cur.rect);
          if (cur.hasEOL) prev.hasEOL = true;
          continue;
        }
        next.str = trimmed + next.str.trimStart();
        next.rect = unionRects(cur.rect, next.rect);
        continue;
      }

      if (canMergeNext) {
        next.str = trimmed + next.str.trimStart();
        next.rect = unionRects(cur.rect, next.rect);
        continue;
      }

      if (canMergePrev) {
        prev.str = prev.str + trimmed;
        prev.rect = unionRects(prev.rect, cur.rect);
        if (cur.hasEOL) prev.hasEOL = true;
        continue;
      }
    }

    // Case 2: Previous item ended with a spacing accent (e.g. "Mag´") and current starts with base letter ("ıster")
    const prev = merged[merged.length - 1];
    if (
      prev &&
      endsWithAccent(prev.str) &&
      COMBINABLE_BASE_START_RE.test(cur.str) &&
      isSameVisualLine(prev, cur) &&
      isHorizontallyClose(prev, cur)
    ) {
      prev.str = prev.str + cur.str;
      prev.rect = unionRects(prev.rect, cur.rect);
      prev.hasEOL = cur.hasEOL;
      continue;
    }

    merged.push(cur);
  }

  // Normalize text on every span and build fullText without inserting bogus spaces inside split words
  const items = [];
  let fullText = '';

  for (let i = 0; i < merged.length; i++) {
    const it = merged[i];
    const normStr = normalizePdfText(it.str);
    if (!normStr) continue;

    if (items.length > 0) {
      const prev = items[items.length - 1];
      const maxFont = Math.max(prev.fontSize, it.fontSize);
      const minFont = Math.min(prev.fontSize, it.fontSize);
      const lineBreak =
        prev.hasEOL ||
        Math.abs((it.rect.y + it.rect.height * 0.5) - (prev.rect.y + prev.rect.height * 0.5)) > maxFont * 0.65;
      if (lineBreak) {
        fullText += '\n';
      } else {
        const gap = it.rect.x - (prev.rect.x + prev.rect.width);
        if (gap > minFont * 0.16 && !prev.str.endsWith(' ') && !normStr.startsWith(' ')) {
          fullText += ' ';
        }
      }
    }

    const start = fullText.length;
    fullText += normStr;
    const end = fullText.length;

    items.push({
      str: normStr,
      start,
      end,
      fontSize: it.fontSize,
      hasEOL: it.hasEOL,
      rect: it.rect,
    });
  }

  return { fullText, items };
}

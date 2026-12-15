/**
 * منطق مقارنة التسميع: تطبيع النص العربي ثم محاذاة الكلمات كلمة بكلمة.
 *
 * يُستخدم في موضعين:
 *  - compareRecitation: مقارنة كاملة بعد انتهاء التسميع (الملخص النهائي).
 *  - LiveAligner: محاذاة النص أثناء الكلام لكشف الآية كلمة بكلمة.
 * كلتاهما تمرّان على نفس المحاذاة (alignTail) حتى لا تختلف ألوان الكلمات
 * أثناء التسميع عن الملخص.
 *
 * تصنيف الخطأ:
 *   ok       الكلمة كما هي
 *   close    قريبة (حرف أو حرفان)
 *   tashkeel الحروف صحيحة والتشكيل مختلف
 *   bad      كلمة أخرى
 *   missing  لم تُقل
 *   extra    كلمة زائدة لم تكن في الآية
 */

const DIACRITICS =
  /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u08D3-\u08FF\u06DF-\u06E8\u06EA-\u06ED]/g;
const TATWEEL = /\u0640/g;
const NON_ARABIC = /[^\u0621-\u063A\u0641-\u064A]/g;
const NON_ARABIC_KEEP_MARKS =
  /[^\u0621-\u063A\u0641-\u064A\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u08D3-\u08FF]/g;

export const CLOSE_THRESHOLD = 0.72;

const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";

export type WordStatus = "ok" | "close" | "tashkeel" | "bad" | "missing";

export interface ExpectedWord {
  raw: string;
  norm: string;
}

export interface WordResult {
  raw: string;
  status: WordStatus;
  heard: string | null;
  similarity: number;
}

export interface ExtraWord {
  raw: string;
  afterWord: number | null;
}

export interface RecitationResult {
  words: WordResult[];
  extras: ExtraWord[];
  extraCount: number;
  counts: Record<WordStatus, number>;
  accuracy: number;
  total: number;
}

export function toArabicDigits(value: number | string): string {
  return String(value).replace(/[0-9]/g, (d) => AR_DIGITS[Number(d)]);
}

export function normalizeArabic(input: string): string {
  if (!input) return "";

  return unifyLetters(String(input).replace(TATWEEL, "").replace(DIACRITICS, "")).replace(
    NON_ARABIC,
    "",
  );
}

function unifyLetters(input: string): string {
  return input
    .replace(/[\u0622\u0623\u0625\u0671\u0672\u0673\u0675]/g, "\u0627")
    .replace(/\u06CC/g, "\u064A")
    .replace(/\u06A9/g, "\u0643")
    .replace(/\u0649/g, "\u064A")
    .replace(/\u0626/g, "\u064A")
    .replace(/\u0624/g, "\u0648")
    .replace(/\u0629/g, "\u0647")
    .replace(/\u0621/g, "");
}

const VOWELS: Record<string, string> = {
  "\u064E": "a",
  "\u064F": "u",
  "\u0650": "i",
  "\u0652": "0",
  "\u0651": "~",
  "\u064B": "an",
  "\u064C": "un",
  "\u064D": "in",
  "\u0670": "A",
  "\u06E1": "0",
  "\u06DF": "0",
};

function hasVowels(word: string): boolean {
  for (const char of word) {
    if (VOWELS[char]) return true;
  }
  return false;
}

function vowelSignature(word: string): string {
  const unified = unifyLetters(String(word).replace(TATWEEL, "")).replace(NON_ARABIC_KEEP_MARKS, "");
  let signature = "";

  for (const char of unified) {
    const vowel = VOWELS[char];
    if (vowel) signature += vowel;
    else signature += char;
  }

  return signature;
}

function isTashkeelMismatch(expectedRaw: string, heardRaw: string): boolean {
  if (!hasVowels(heardRaw)) return false;
  return vowelSignature(expectedRaw) !== vowelSignature(heardRaw);
}

export function isMarkOnly(rawToken: string): boolean {
  return normalizeArabic(rawToken).length === 0;
}

function cleanAyahText(text: string): string {
  return String(text || "")
    .replace(/[\u200A-\u200F\u202F\u205F\u2060\uFEFF]/g, "")
    .replace(/[\u06DD\u06DE\uFD3E\uFD3F]/g, " ");
}

export function tokenizeAyah(text: string): string[] {
  return cleanAyahText(text)
    .split(/\s+/)
    .filter((token) => token && !isMarkOnly(token));
}

export function buildExpectedWords(text: string): ExpectedWord[] {
  return tokenizeAyah(text).map((raw) => ({ raw, norm: normalizeArabic(raw) }));
}

export interface DisplayToken {
  raw: string;
  wordIndex: number | null;
}

export function buildDisplayTokens(text: string): DisplayToken[] {
  const tokens: DisplayToken[] = [];
  let wordIndex = 0;

  for (const raw of cleanAyahText(text).split(/\s+/)) {
    if (!raw) continue;
    if (isMarkOnly(raw)) {
      tokens.push({ raw, wordIndex: null });
    } else {
      tokens.push({ raw, wordIndex });
      wordIndex += 1;
    }
  }

  return tokens;
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const n = a.length;
  const m = b.length;
  if (!n) return m;
  if (!m) return n;

  let prev = Array.from({ length: m + 1 }, (_, j) => j);
  let cur = new Array<number>(m + 1);

  for (let i = 1; i <= n; i++) {
    cur[0] = i;
    for (let j = 1; j <= m; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1),
      );
    }
    const swap = prev;
    prev = cur;
    cur = swap;
  }

  return prev[m];
}

function similarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  return 1 - levenshtein(a, b) / Math.max(a.length, b.length);
}

type AlignOp =
  | { type: "ok" | "sub"; exp: number; heard: number }
  | { type: "missing"; exp: number }
  | { type: "extra"; heard: number };

const MATCH_BASE = 0;
const SUB_BASE = 1000;
const DEL_BASE = 1000;
const INS_BASE = 1200;

function deleteCost(index: number): number {
  return DEL_BASE - index;
}

function pairCost(expected: ExpectedWord, heard: ExpectedWord, index: number): number {
  return (expected.norm === heard.norm ? MATCH_BASE : SUB_BASE) + index;
}

function alignWords(expected: ExpectedWord[], heard: ExpectedWord[]): AlignOp[] {
  const n = expected.length;
  const m = heard.length;

  const d: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = 1; i <= n; i++) d[i][0] = d[i - 1][0] + deleteCost(i - 1);
  for (let j = 1; j <= m; j++) d[0][j] = d[0][j - 1] + INS_BASE;

  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      d[i][j] = Math.min(
        d[i - 1][j - 1] + pairCost(expected[i - 1], heard[j - 1], i - 1),
        d[i - 1][j] + deleteCost(i - 1),
        d[i][j - 1] + INS_BASE,
      );
    }
  }

  const ops: AlignOp[] = [];
  let i = n;
  let j = m;

  while (i > 0 || j > 0) {
    if (i > 0 && j > 0) {
      const pair = pairCost(expected[i - 1], heard[j - 1], i - 1);
      if (d[i][j] === d[i - 1][j - 1] + pair) {
        const exact = expected[i - 1].norm === heard[j - 1].norm;
        ops.push({ type: exact ? "ok" : "sub", exp: i - 1, heard: j - 1 });
        i--;
        j--;
        continue;
      }
    }
    if (i > 0 && d[i][j] === d[i - 1][j] + deleteCost(i - 1)) {
      ops.push({ type: "missing", exp: i - 1 });
      i--;
      continue;
    }
    ops.push({ type: "extra", heard: j - 1 });
    j--;
  }

  ops.reverse();
  return ops;
}

function emptyWord(expected: ExpectedWord): WordResult {
  return { raw: expected.raw, status: "missing", heard: null, similarity: 0 };
}

interface AlignTailResult {
  extras: ExtraWord[];
  lastOk: number;
  lastOkHeard: number;
  furthest: number;
  furthestHeard: number;
}

function alignTail(
  expected: ExpectedWord[],
  heard: ExpectedWord[],
  expBase: number,
  heardBase: number,
  words: WordResult[],
): AlignTailResult {
  const ops = alignWords(expected, heard);
  const extras: ExtraWord[] = [];
  let lastOk = -1;
  let lastOkHeard = 0;
  let furthest = -1;
  let furthestHeard = 0;
  let lastExpected = -1;

  for (const op of ops) {
    if (op.type === "ok") {
      const abs = expBase + op.exp;
      const raw = expected[op.exp].raw;
      const heardRaw = heard[op.heard].raw;
      words[abs] = {
        raw,
        status: isTashkeelMismatch(raw, heardRaw) ? "tashkeel" : "ok",
        heard: heardRaw,
        similarity: 1,
      };
      lastOk = abs;
      lastOkHeard = heardBase + op.heard + 1;
      furthest = abs;
      furthestHeard = lastOkHeard;
      lastExpected = abs;
    } else if (op.type === "sub") {
      const sim = similarity(expected[op.exp].norm, heard[op.heard].norm);
      const abs = expBase + op.exp;
      words[abs] = {
        raw: expected[op.exp].raw,
        status: sim >= CLOSE_THRESHOLD ? "close" : "bad",
        heard: heard[op.heard].raw,
        similarity: sim,
      };
      furthest = abs;
      furthestHeard = heardBase + op.heard + 1;
      lastExpected = abs;
    } else if (op.type === "missing") {
      lastExpected = expBase + op.exp;
    } else {
      extras.push({
        raw: heard[op.heard].raw,
        afterWord: lastExpected >= 0 ? lastExpected : null,
      });
      if (heardBase + op.heard + 1 > furthestHeard) furthestHeard = heardBase + op.heard + 1;
    }
  }

  // التعامل مع تقسيم كلمة واحدة إلى كلمتين أو دمج كلمتين في كلمة.
  for (const op of ops) {
    if (op.type !== "sub") continue;

    const exp = expected[op.exp];
    const current = words[expBase + op.exp];
    if (!current || current.status === "ok") continue;

    const next = heard[op.heard + 1];
    if (next && heard[op.heard].norm + next.norm === exp.norm) {
      current.status = "close";
      continue;
    }

    const after = expected[op.exp + 1];
    if (after && heard[op.heard].norm === exp.norm + after.norm) {
      current.status = "close";
      const second = words[expBase + op.exp + 1];
      if (second && second.status !== "ok") second.status = "close";
      if (expBase + op.exp + 1 > furthest) furthest = expBase + op.exp + 1;
    }
  }

  return { extras, lastOk, lastOkHeard, furthest, furthestHeard };
}

function countWords(words: WordResult[]): Record<WordStatus, number> {
  const counts: Record<WordStatus, number> = {
    ok: 0,
    close: 0,
    tashkeel: 0,
    bad: 0,
    missing: 0,
  };
  for (const word of words) counts[word.status]++;
  return counts;
}

export function compareRecitation(expectedText: string, heardText: string): RecitationResult {
  const expected = buildExpectedWords(expectedText);
  const heard = buildExpectedWords(heardText);

  const words = expected.map(emptyWord);
  const { extras } = alignTail(expected, heard, 0, 0, words);

  const counts = countWords(words);
  const total = expected.length;
  const scored = counts.ok + counts.close * 0.6 + counts.tashkeel * 0.85;
  const extraCount = extras.length;
  const denominator = total + extraCount;
  const accuracy = denominator
    ? Math.max(0, Math.min(100, Math.round((scored / denominator) * 100)))
    : 0;

  return { words, extras, extraCount, counts, accuracy, total };
}

/** نتيجة الكشف الحيّ للنص المسموع. */
export interface LiveReveal {
  words: WordResult[];
  revealed: number;
  total: number;
  done: boolean;
}

/**
 * محاذاة حية قابلة للتصحيح.
 *
 * قد يعيد Web Speech API صياغة الكلمات المؤقتة أو أجزاء سابقة من النص؛
 * لذلك لا نثبت الكلمات أثناء الجلسة. نعيد المحاذاة من البداية مع كل تحديث.
 * هذا يضمن أن تصحيح المتعرف للكلمات السابقة ينعكس فورًا على العرض.
 */
export class LiveAligner {
  private readonly expected: ExpectedWord[];
  private readonly total: number;

  constructor(expectedText: string) {
    this.expected = buildExpectedWords(expectedText);
    this.total = this.expected.length;
  }

  get size(): number {
    return this.total;
  }

  reset(): void {
    // محفوظة للتوافق مع الكود الذي يستدعي reset() عند الانتقال لآية أخرى.
  }

  update(heardText: string): LiveReveal {
    const heard = buildExpectedWords(heardText);
    const words = this.expected.map(emptyWord);

    if (this.total > 0 && heard.length > 0) {
      alignTail(this.expected, heard, 0, 0, words);
    }

    let revealed = 0;
    for (let i = 0; i < words.length; i++) {
      if (words[i].status !== "missing") revealed = i + 1;
    }

    return {
      words,
      revealed,
      total: this.total,
      done: this.total > 0 && revealed >= this.total,
    };
  }
}

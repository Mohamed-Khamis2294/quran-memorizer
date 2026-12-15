/**
 * منطق مقارنة التسميع: تطبيع النص العربي ثم محاذاة الكلمات كلمة بكلمة.
 *
 * يُستخدم في موضعين:
 *  - compareRecitation: مقارنة كاملة بعد انتهاء التسميع (الملخص النهائي).
 *  - LiveAligner: محاذاة تدريجية أثناء الكلام لكشف الآية كلمة بكلمة.
 * كلتاهما تمرّان على نفس المحاذاة (alignTail) حتى لا تختلف ألوان الكلمات
 * أثناء التسميع عن الملخص.
 *
 * تصنيف الخطأ:
 *   ok       الكلمة كما هي
 *   close    قريبة (حرف أو حرفان)
 *   tashkeel الحروف صحيحة والتشكيل مختلف (أخف من الخطأ)
 *   bad      كلمة أخرى
 *   missing  لم تُقل
 *   extra    كلمة زائدة لم تكن في الآية (تُحصى وحدها)
 */

const DIACRITICS =
  /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u08D3-\u08FF\u06DF-\u06E8\u06EA-\u06ED]/g;
const TATWEEL = /\u0640/g;
const NON_ARABIC = /[^\u0621-\u063A\u0641-\u064A]/g;
/** نفس التنظيف لكن مع الاحتفاظ بعلامات التشكيل، لمقارنة الحركات وحدها. */
const NON_ARABIC_KEEP_MARKS =
  /[^\u0621-\u063A\u0641-\u064A\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u08D3-\u08FF]/g;

/** يُعتبر النطق "قريبًا" إذا تجاوز التشابه هذه النسبة. */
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

/** كلمة زائدة قالها القارئ ولم تكن في الآية. */
export interface ExtraWord {
  raw: string;
  /** فهرس الكلمة المتوقعة التي جاءت بعدها، أو null إن جاءت في البداية. */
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

/** إزالة التشكيل والتطويل وعلامات الوقف، وتوحيد الألف والهمزات والتاء المربوطة والياء. */
export function normalizeArabic(input: string): string {
  if (!input) return "";

  return unifyLetters(String(input).replace(TATWEEL, "").replace(DIACRITICS, "")).replace(
    NON_ARABIC,
    "",
  );
}

/** توحيد صور الحروف المختلفة للرسم نفسه، مع ترك علامات التشكيل كما هي. */
function unifyLetters(input: string): string {
  return input
    .replace(/[\u0622\u0623\u0625\u0671\u0672\u0673\u0675]/g, "\u0627")
    .replace(/\u06CC/g, "\u064A") // ی (فارسية) → ي
    .replace(/\u06A9/g, "\u0643") // ک (فارسية) → ك
    .replace(/\u0649/g, "\u064A")
    .replace(/\u0626/g, "\u064A")
    .replace(/\u0624/g, "\u0648")
    .replace(/\u0629/g, "\u0647")
    .replace(/\u0621/g, "");
}

const VOWELS: Record<string, string> = {
  "\u064E": "a", // فتحة
  "\u064F": "u", // ضمة
  "\u0650": "i", // كسرة
  "\u0652": "0", // سكون
  "\u0651": "~", // شدة
  "\u064B": "an", // تنوين فتح
  "\u064C": "un", // تنوين ضم
  "\u064D": "in", // تنوين كسر
  "\u0670": "A", // ألف خنجرية
  "\u06E1": "0", // رأس خاء صغير = سكون
  "\u06DF": "0", // صفر مستدير صغير = سكون
};

function hasVowels(word: string): boolean {
  for (const char of word) {
    if (VOWELS[char]) return true;
  }
  return false;
}

/**
 * بصمة الحركات: الحروف مع حركة كل حرف، مع تجاهل العلامات الزخرفية.
 * المتعرّف على الكلام لا يخرج التشكيل غالبًا، فلا نحكم على التشكيل إلا إذا
 * أخرجه فعلًا.
 */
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

/** هل التشكيل الذي سمعه المتعرّف يخالف تشكيل الكلمة في الآية؟ */
function isTashkeelMismatch(expectedRaw: string, heardRaw: string): boolean {
  if (!hasVowels(heardRaw)) return false;
  return vowelSignature(expectedRaw) !== vowelSignature(heardRaw);
}

/** هل الرمز مجرد علامة وقف / رمز قرآني وليس كلمة؟ */
export function isMarkOnly(rawToken: string): boolean {
  return normalizeArabic(rawToken).length === 0;
}

/** تنظيف المسافات الرقيقة والرموز التي يجب أن تُعامل كمسافة. */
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

/** كلمات الآية المتوقعة (خام + مطبّع)، تُبنى مرة واحدة لكل آية. */
export function buildExpectedWords(text: string): ExpectedWord[] {
  return tokenizeAyah(text).map((raw) => ({ raw, norm: normalizeArabic(raw) }));
}

/**
 * رمز للعرض: كلمة حقيقية لها فهرس في قائمة الكلمات، أو علامة وقف تُعرض كما هي
 * حتى يبقى نص الآية أمينًا بعد كشفه.
 */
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

/**
 * تكاليف المحاذاة.
 *
 * الأساس: كلمة ناقصة أو كلمة مغايرة تساوي كلمة زائدة تقريبًا، لكن الزائدة أغلى
 * قليلًا حتى يُفضَّل اعتبار الكلمة "مغايرة" بدل "زائدة + ناقصة" عند التعادل.
 *
 * إضافةً لذلك حدّ صغير يتعلّق بموضع الكلمة في الآية، وهو الذي يمنع خطأً مهمًا:
 * لو كان المسموع أول الآية فقط، فإن محاذاته بآخرها تكلف نفس تكلفة محاذاته
 * بأولها، فيختار الخوارزم بعض الأحيان النهاية. الحدّ يجعل مطابقة الكلمات
 * الأولى أرخص دائمًا، فتُكشف الآية من أولها كما يتلو القارئ.
 */
const MATCH_BASE = 0;
const SUB_BASE = 1000;
const DEL_BASE = 1000;
const INS_BASE = 1200;

function deleteCost(index: number): number {
  // حذف الكلمات المتأخرة أرخص، فتتراكم الكلمات الناقصة في نهاية الآية لا في أولها.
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
  /** فهرس آخر كلمة مطابقة تمامًا، أو -1. */
  lastOk: number;
  /** عدد كلمات المسموع المستهلكة حتى تلك الكلمة. */
  lastOkHeard: number;
  /** فهرس أبعد كلمة تم الوصول إليها بأي مطابقة. */
  furthest: number;
  furthestHeard: number;
  /**
   * نهاية أول مقطع متصل من الكلمات الموضوعة بلا فجوة (فهرس مطلق + ١)، أو ٠.
   * هو وحده الذي يجوز تثبيته (commit): الفجوة تعني أن المتعرّف لم يضع كلمة
   * هناك، فلا يصح أن يُبنى على ما بعدها كأنه تسميع مؤكَّد من أول الآية.
   */
  prefixWords: number;
  /** عدد كلمات المسموع المستهلكة حتى نهاية ذلك المقطع. */
  prefixHeard: number;
}

/**
 * يحاذي جزءًا من المتوقّع مع جزء من المسموع ويكتب الحالات في words.
 * expBase/heardBase هما موضع الجزء داخل النص الكامل، فتكون الفهارس المُعادة مطلقة.
 */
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
  let prefixWords = 0;
  let prefixHeard = 0;
  let prefixOpen = true;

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
      if (prefixOpen) {
        prefixWords = abs + 1;
        prefixHeard = lastOkHeard;
      }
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
      if (prefixOpen) {
        prefixWords = abs + 1;
        prefixHeard = furthestHeard;
      }
    } else if (op.type === "missing") {
      lastExpected = expBase + op.exp;
      // أول فجوة تُغلق المقطع المتصل: ما بعدها لا يُثبَّت حتى تُملأ.
      prefixOpen = false;
    } else {
      extras.push({
        raw: heard[op.heard].raw,
        afterWord: lastExpected >= 0 ? lastExpected : null,
      });
      if (heardBase + op.heard + 1 > furthestHeard) furthestHeard = heardBase + op.heard + 1;
    }
  }

  // المتعرّف على الكلام يقسم أحيانًا كلمة واحدة إلى كلمتين، أو يدمج كلمتين في كلمة،
  // فتصبح الكلمة الصحيحة "خاطئة" بلا ذنب. نكشف الحالتين بدليل قاطع (تساوي مجموع
  // الكلمتين مع الكلمة المتوقعة) ونخفّضها إلى "قريبة" بدل "خاطئة".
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

  return { extras, lastOk, lastOkHeard, furthest, furthestHeard, prefixWords, prefixHeard };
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

/** يقارن كلمات الآية بما سُمع، ويعيد حالة كل كلمة ونسبة الدقة. */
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

/** نتيجة الكشف الحيّ في لحظة ما. */
export interface LiveReveal {
  words: WordResult[];
  /**
   * حدّ الكشف: كل كلمة قبل هذا الفهرس داخلة في المدى المكشوف.
   * الكلمة داخله تُعرض بحالتها، والناقصة تُعرض فجوة لا نصًّا.
   */
  revealed: number;
  /** عدد الكلمات التي وضعها المتعرّف فعلًا (غير الناقصة). */
  placed: number;
  total: number;
  done: boolean;
}

/**
 * أقصى عدد كلمات ناقصة نقبلها داخل المدى المكشوف قبل أن نتوقف عن التقدّم.
 *
 * الغرض: كلمة واحدة يضعها المتعرّف قرب آخر الآية (اسم جليل أو حرف جرّ متكرر)
 * كانت تكفي لجعل حدّ الكشف يقفز إلى نهاية الآية، فتظهر كلمات لم تُقل بعد.
 * بحدّ صغير كهذا يبقى التقدّم ملازمًا لما سُمع فعلًا، ولا يمنع فجوةً أو فجوتين
 * سبّبهما المتعرّف من إكمال الكشف.
 */
export const MAX_GAP_AHEAD = 3;

/**
 * حدّ الكشف من الحالات: نمشي على الكلمات بالترتيب، ونتقدّم فقط إذا كانت
 * الفجوة قبل الكلمة الموضوعة صغيرة، ونتوقف عند أول فجوة كبيرة.
 */
export function revealBoundary(words: WordResult[], total: number): number {
  let boundary = 0;

  for (let i = 0; i < total; i++) {
    const word = words[i];
    if (!word || word.status === "missing") continue;
    if (i - boundary > MAX_GAP_AHEAD) break;
    boundary = i + 1;
  }

  return boundary;
}

/** عدد الكلمات التي وضعها المتعرّف في مواضعها (غير الناقصة). */
export function countPlaced(words: WordResult[], total: number): number {
  let placed = 0;
  for (let i = 0; i < total; i++) {
    const word = words[i];
    if (word && word.status !== "missing") placed += 1;
  }
  return placed;
}

/**
 * أول فهرس كلمة ما زالت مخفية: فجوة داخل المدى المكشوف، أو كلمة بعده.
 * يُستخدم لزرّ «أظهر الكلمة» فيكشف الكلمة التالية المخفية وحدها.
 */
export function firstHiddenIndex(
  words: WordResult[],
  liveBoundary: number,
  total: number,
): number {
  for (let i = 0; i < total; i++) {
    const word = words[i];
    const shown = i < liveBoundary && word && word.status !== "missing";
    if (!shown) return i;
  }
  return total;
}

/**
 * ما يُعرض لكلمة واحدة في الصفحة:
 *  - حالتها إن سمعها المتعرّف في موضعها (أخضر/أحمر/قريب)،
 *  - أو "peek" إن كُشفت يدويًا بزرّ «أظهر الكلمة» أو «الآية كاملة»،
 *  - أو "missing" فتبقى فجوةً منقّطة بلا حروف،
 *  - أو null فتبقى مخفية.
 */
export function wordViewAt(
  index: number,
  words: WordResult[],
  liveBoundary: number,
  manualRevealed: number,
): WordStatus | "peek" | null {
  const word = words[index];
  const heard = Boolean(word) && word.status !== "missing";

  if (index < liveBoundary) {
    // كلمة سُمعت: تُعرض بحالتها مهما كان الكشف اليدوي، فيبقى لونها صحيحًا.
    if (heard) return word.status;
    // فجوة سمعها المتعرّف ناقصة: تبقى فجوة حتى يكشفها القارئ بيده.
    return index < manualRevealed ? "peek" : "missing";
  }

  if (index < manualRevealed) return "peek";
  return null;
}

/** أقصى عدد كلمات مسموعة نُبقيها غير معتمدة قبل أن نثبّت ما وصلنا إليه. */
const MAX_PENDING_HEARD = 48;

/**
 * محاذاة تدريجية للنص المتراكم: تُثبّت ما تأكّد من أول الآية، ولا تعيد محاذاة
 * إلا الذيل القصير الذي ما زال المتعرّف يعدّله. المحاذاة الكاملة O(n×m) لكل حدث،
 * أمّا هنا فالذيل عادةً كلمة أو كلمتان.
 */
export class LiveAligner {
  private readonly expected: ExpectedWord[];
  private readonly total: number;
  private committed = 0;
  private heardUsed = 0;
  private heardPrefix: string[] = [];
  private committedWords: WordResult[] = [];

  constructor(expectedText: string) {
    this.expected = buildExpectedWords(expectedText);
    this.total = this.expected.length;
  }

  get size(): number {
    return this.total;
  }

  reset(): void {
    this.committed = 0;
    this.heardUsed = 0;
    this.heardPrefix = [];
    this.committedWords = [];
  }

  update(heardText: string): LiveReveal {
    const heard = buildExpectedWords(heardText);

    // المتعرّف قد يعيد كتابة ما سبق أن اعتمدنا. إن تغيّر شيء منه نبدأ من جديد.
    if (heard.length < this.heardUsed) {
      this.reset();
    } else {
      for (let i = 0; i < this.heardUsed; i++) {
        if (this.heardPrefix[i] !== heard[i].norm) {
          this.reset();
          break;
        }
      }
    }

    const base = this.committed;
    const words = this.committedWords.slice();
    for (let i = base; i < this.total; i++) words.push(emptyWord(this.expected[i]));

    if (base < this.total) {
      const tail = alignTail(
        this.expected.slice(base),
        heard.slice(this.heardUsed),
        base,
        this.heardUsed,
        words,
      );

      let commitWords = -1;
      let commitHeard = 0;

      if (tail.prefixWords > 0) {
        // أول مقطع متصل بلا فجوة ثابت: ناعتمده ولا نلمسه بعد ذلك. أمّا ما بعد
        // فجوة فلا يُثبَّت، حتى لا تعلق مطابقة عابرة (كلمة مشتركة وضعها المتعرّف
        // في آخر الآية) فتظل الآية مكشوفة من آخرها بعد أن يصحّ النص.
        commitWords = tail.prefixWords;
        commitHeard = tail.prefixHeard;
      } else if (tail.furthest >= 0 && heard.length - this.heardUsed > MAX_PENDING_HEARD) {
        // خرج عن النص طويلًا: نثبّت ما وصل إليه حتى لا يكبر الذيل بلا حد.
        commitWords = tail.furthest + 1;
        commitHeard = tail.furthestHeard;
      }

      if (commitWords > 0) {
        this.committedWords = words.slice(0, commitWords);
        this.committed = commitWords;
        this.heardUsed = commitHeard;
        this.heardPrefix = heard.slice(0, commitHeard).map((word) => word.norm);
      }
    }

    // حدّ الكشف يتقدّم مع ما وُضع بالترتيب من أول الآية، لا مع أبعد كلمة
    // وُضعت في أي موضع منها. وإلا كشفت كلمة واحدة قرب النهاية بقية الآية.
    const revealed = revealBoundary(words, this.total);
    const placed = countPlaced(words, this.total);

    return {
      words,
      revealed,
      placed,
      total: this.total,
      done: this.total > 0 && revealed >= this.total,
    };
  }
}

/** أول `count` كلمة من نصّ مسموع، بتقطيع المحاذاة نفسه. */
export function firstWords(text: string, count: number): string {
  if (count <= 0) return "";
  return buildExpectedWords(text)
    .slice(0, count)
    .map((word) => word.raw)
    .join(" ");
}

/*
 * تقييد الكشف بالصوت المسموع.
 *
 * المتعرّف على الكلام قد يعيد آية كاملة محفوظة بعد كلمة واحدة، ولا شيء في
 * واجهته يدلّ على ذلك. الميزانية هنا تجعل الكشف ملازمًا لزمن الصوت الحقيقي:
 * لا تظهر كلمة لم يُنطق ما يقابلها زمنًا، ولا تظهر آية كاملة في إطار واحد.
 */
export const WORDS_PER_SECOND = 3;

/** أقصى عدد كلمات تُكشف في نتيجة واحدة، حتى لو تعطّل مقياس الصوت. */
export const MAX_NEW_WORDS_PER_RESULT = 4;

/** ميزانية الكشف (بالكلمات) من زمن الصوت المسموع بالمللي ثانية. */
export function budgetWords(voicedMs: number, wordsPerSecond = WORDS_PER_SECOND): number {
  if (!Number.isFinite(voicedMs) || voicedMs <= 0) return 0;
  return Math.floor((voicedMs / 1000) * wordsPerSecond);
}

/**
 * الكشف المعروض بعد ثلاثة قيود: ما وضعته المحاذاة، وما تسمح به ميزانية الصوت،
 * وسقف الزيادة في النتيجة الواحدة. `budget` = Infinity حين يتعطّل مقياس الصوت،
 * فيبقى سقف النتيجة الواحدة وحده يعمل.
 */
export function gatedReveal(boundary: number, budget: number, shown: number): number {
  return Math.max(0, Math.min(boundary, budget, shown + MAX_NEW_WORDS_PER_RESULT));
}

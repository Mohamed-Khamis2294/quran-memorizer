/**
 * غلاف صغير حول Web Speech API (SpeechRecognition) بلغة عربية ar-SA.
 *
 * يعطي المستمع ثلاث إشارات: بدء الاستماع، النص المتراكم حتى الآن (نهائي + مؤقت)،
 * والانتهاء مع بيان سبب الانتهاء حتى تعرف الواجهة هل أوقفها المستخدم أم توقّف
 * المتعرّف من نفسه.
 */

interface SpeechAlternative {
  transcript: string;
}

interface SpeechResult {
  readonly isFinal: boolean;
  readonly length: number;
  [index: number]: SpeechAlternative;
}

interface SpeechResultList {
  readonly length: number;
  [index: number]: SpeechResult;
}

interface SpeechResultEvent extends Event {
  readonly resultIndex: number;
  readonly results: SpeechResultList;
}

interface SpeechErrorEvent extends Event {
  readonly error: string;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onstart: (() => void) | null;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onerror: ((event: SpeechErrorEvent) => void) | null;
  onend: (() => void) | null;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

/**
 * أزمنة إعادة التشغيل.
 *
 * المتعرّف على أندرويد ينهي جلسته بعد صمت قصير، فإعادة التشغيل هي القاعدة لا
 * الاستثناء، وبعض المحرّكات ترفض بدء جلسة جديدة فورًا. لذلك: تأخير قصير يطول
 * مع كل محاولة، ومهلة تراقب جلسة بدأت ولم تعطِ نتيجة، وميزانية صمت تُنهي
 * التسميع إلى حالة «متابعة التسميع» بدل أن تتركه معلّقًا أو تعطي نتيجة ناقصة.
 */
const DEFAULT_TIMING = {
  /** تأخير إعادة التشغيل بالمللي ثانية، يتصاعد مع المحاولات المتتالية. */
  restartDelaysMs: [120, 300, 600, 1000],
  /** جلسة بدأت ولم تعطِ نتيجة خلال هذه المدة: نُجهضها ونعيد. */
  watchdogMs: 3000,
  /** لا كلمة جديدة خلال هذه المدة: نتوقف ونعرض «متابعة التسميع». */
  silenceBudgetMs: 20000,
};

export type RecorderTiming = typeof DEFAULT_TIMING;

/**
 * الأزمنة الفعّالة. الاختبارات تُقصّرها فتُصبح الدورة سريعة، والتطبيق يستخدم
 * القيم الافتراضية كما هي.
 */
export const RECORDER_TIMING: RecorderTiming = {
  restartDelaysMs: [...DEFAULT_TIMING.restartDelaysMs],
  watchdogMs: DEFAULT_TIMING.watchdogMs,
  silenceBudgetMs: DEFAULT_TIMING.silenceBudgetMs,
};

/** تسوية المسافات، فالمقارنة تجري على الكلمات لا على الفراغات. */
function squash(text: string): string {
  return String(text || "").replace(/\s+/g, " ").trim();
}

function startsWithWords(text: string[], prefix: string[]): boolean {
  if (prefix.length === 0 || prefix.length > text.length) return false;
  for (let i = 0; i < prefix.length; i++) {
    if (text[i] !== prefix[i]) return false;
  }
  return true;
}

/**
 * أطول تداخل بين آخر كلمات ما عندنا وأول كلمات المقطع الجديد.
 *
 * المتعرّف يعيد آخر عبارة قالها بعد كل إعادة تشغيل لجلسة الاستماع (وأندرويد
 * ينهي الجلسة كثيرًا). بلا هذا التداخل تُكتب العبارة مرتين، فيرى المحاذي كلمات
 * زائدة ويضطرب المؤشّر.
 */
function overlapWords(a: string[], b: string[]): number {
  const max = Math.min(a.length, b.length);
  for (let k = max; k > 0; k--) {
    let same = true;
    for (let i = 0; i < k; i++) {
      if (a[a.length - k + i] !== b[i]) {
        same = false;
        break;
      }
    }
    if (same) return k;
  }
  return 0;
}

/** مسافة ليفنشتاين على الكلمات: كم كلمة يجب تغييرها لتصل من نص إلى نص. */
function wordDistance(a: string[], b: string[]): number {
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
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    const swap = prev;
    prev = cur;
    cur = swap;
  }

  return prev[m];
}

/**
 * يدمج نص نتيجة جديدة في النص المتراكم.
 *
 * متعرّف أندرويد لا يعطي دائمًا نصًّا تراكميًّا: قد يعيد النص كله من أوله في كل
 * حدث، وقد يعطي في كل حدث مقطعًا جديدًا وحده. القاعدة هنا من شكل النص نفسه، لا
 * من نوع الجهاز، فهي واحدة على اللاب وعلى الموبايل:
 *
 *  ١) الجديد يبدأ بما عندنا  → نص تراكمي: يحلّ محلّه (وفيه تصحيح في آخره).
 *  ٢) ما عندنا يبدأ بالجديد  → نسخة أقصر من النص نفسه: نُبقي الأطول.
 *  ٣) النصان متقاربان جدًّا (نصّان طويلان بفارق كلمتين فأقل) → النص نفسه بعد
 *     تصحيح في وسطه: يحلّ محلّه، فلا نُكرّر العبارة.
 *  ٤) وإلا → مقطع جديد يُضاف، مع حذف التداخل: إن كان أوله يعيد آخر ما عندنا
 *     (وهو ما يفعله المتعرّف بعد كل إعادة تشغيل) لا نُكرّر تلك الكلمات.
 *
 * النص لا يُصفَّر بين إعادات التشغيل: كل جلسة استماع تكمل ما قبلها، والمصفوفة
 * تبدأ فارغة عند كل جلسة لأن المتعرّف نفسه يبدأ من جديد.
 *
 * بلا هذا القرار كان كل حدث يُلحق بنهاية النص، فجهاز يعيد النص كله من أوله
 * يتضاعف نصه، وجهاز يعطي مقاطع تُقرأ كأن التسميع عاد إلى البداية.
 */
export function mergeHeardText(prev: string, next: string): string {
  const a = squash(prev);
  const b = squash(next);

  if (!b) return a;
  if (!a) return b;
  if (a === b) return a;

  const aw = a.split(" ");
  const bw = b.split(" ");

  if (startsWithWords(bw, aw)) return b;
  if (startsWithWords(aw, bw)) return a;

  if (
    aw.length >= 4 &&
    bw.length >= 4 &&
    Math.abs(aw.length - bw.length) <= 2 &&
    wordDistance(aw, bw) <= 2
  ) {
    return b;
  }

  // مقطع جديد: يُضاف بعد حذف ما يعيده من آخر كلامنا.
  const overlap = overlapWords(aw, bw);
  if (overlap >= bw.length) return a;
  return overlap > 0 ? `${a} ${bw.slice(overlap).join(" ")}` : `${a} ${b}`;
}

function getCtor(): SpeechRecognitionCtor | undefined {
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

export function isSpeechSupported(): boolean {
  return typeof window !== "undefined" && Boolean(getCtor());
}

export function isSecureContextOk(): boolean {
  return typeof window !== "undefined" && window.isSecureContext;
}

/** لماذا انتهى التسجيل: بأمر المستخدم، أو من نفسه، أو أُلغي قبل أن يبدأ. */
export interface RecorderDoneMeta {
  /** انتهى بلا صوت مسموع. */
  silent: boolean;
  /** توقّف المتعرّف من نفسه (صمت طويل، انتهاء الجلسة) لا بأمر المستخدم. */
  auto: boolean;
  /** أُلغي قبل أن يبدأ الاستماع فعلًا. */
  cancelled: boolean;
}

export interface RecorderHandlers {
  onStart?: () => void;
  /** النص المتراكم كله: النهائي ثم المؤقت. */
  onPartial?: (text: string) => void;
  onDone: (text: string, meta: RecorderDoneMeta) => void;
  onError: (code: string) => void;
}

/** ما يُحصى من المتعرّف، للوحة التشخيص. */
export interface RecorderStats {
  /** عدد نتائج المتعرّف التي وصلت. */
  results: number;
}

export class RecitationRecorder {
  /** جلسة الاستماع الحالية. تبقى بين الإعادات ونعيد استخدامها إن أمكن. */
  private recognition: SpeechRecognitionLike | null = null;
  private handlers: RecorderHandlers | null = null;
  private Ctor: SpeechRecognitionCtor | null = null;
  /** النص المتراكم كما دمجناه (نهائي + مؤقت)، وهو المصدر الوحيد للنتيجة. */
  private heard = "";
  private finished = false;
  private cancelled = false;
  private stopping = false;
  /** جلسة استماع قائمة الآن (بدأت ولم تنته). */
  private sessionLive = false;
  /** كم محاولة إعادة تشغيل متتالية بلا كلمة جديدة (تحدّد التأخير). */
  private attempt = 0;
  /** وقت آخر كلمة جديدة، لميزانية الصمت. */
  private lastWordAt = 0;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  private watchdogTimer: ReturnType<typeof setTimeout> | null = null;
  private results = 0;
  private readonly timing: RecorderTiming;

  constructor(timing: Partial<RecorderTiming> = {}) {
    this.timing = {
      restartDelaysMs: timing.restartDelaysMs ?? [...RECORDER_TIMING.restartDelaysMs],
      watchdogMs: timing.watchdogMs ?? RECORDER_TIMING.watchdogMs,
      silenceBudgetMs: timing.silenceBudgetMs ?? RECORDER_TIMING.silenceBudgetMs,
    };
  }

  get active(): boolean {
    return this.sessionLive;
  }

  /** أرقام لوحة التشخيص. */
  get stats(): RecorderStats {
    return { results: this.results };
  }

  /**
   * seed: نص سُمع في جلسة سابقة، نُكمل عليه بعد أن يتوقّف المتعرّف من نفسه
   * في منتصف الآية.
   */
  start(handlers: RecorderHandlers, seed = ""): void {
    this.handlers = handlers;
    this.heard = seed;
    this.finished = false;
    this.cancelled = false;
    this.stopping = false;
    this.attempt = 0;
    this.results = 0;
    this.lastWordAt = Date.now();
    this.clearRestart();
    this.clearWatchdog();

    const Ctor = getCtor();
    if (!Ctor) {
      handlers.onError("unsupported");
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      handlers.onError("insecure-or-unsupported");
      return;
    }

    this.Ctor = Ctor;
    // محاولة جديدة من القارئ: لا نعيد استخدام كائن من محاولة سابقة.
    this.dropRecognition();

    // نطلب إذن الميكروفون أولًا حتى تكون رسالة الخطأ واضحة ومحددة، ثم نُغلق
    // المسارات فورًا: المتعرّف يفتح الميكروفون بنفسه، ولا نُبقي عليه قارئًا ثانيًا.
    navigator.mediaDevices
      .getUserMedia({ audio: true })
      .then((stream) => {
        stream.getTracks().forEach((track) => {
          try {
            track.stop();
          } catch {
            /* لا شيء */
          }
        });
        if (!this.cancelled) this.begin(handlers);
      })
      .catch((error: unknown) => {
        if (this.cancelled) return;
        this.finished = true;
        const name = error instanceof Error ? error.name : "permission";
        handlers.onError(name);
      });
  }

  /**
   * يبدأ جلسة استماع: يعيد استخدام المتعرّف نفسه إن وُجد، فمحرّك أندرويد يربط
   * مسار الصوت بالكائن القائم، وقد لا يعطي كائنًا جديدًا صوتًا أبدًا.
   */
  private begin(handlers: RecorderHandlers): void {
    let recognition = this.recognition;
    if (!recognition) {
      const Ctor = this.Ctor;
      if (!Ctor) {
        this.finished = true;
        handlers.onError("unsupported");
        return;
      }
      try {
        recognition = new Ctor();
      } catch {
        this.finished = true;
        handlers.onError("unsupported");
        return;
      }
      this.recognition = recognition;
      this.wire(recognition, handlers);
    }

    try {
      recognition.start();
    } catch {
      // المحرّك رفض هذا الكائن (غالبًا جلسته السابقة لم تُغلق بعد): نتخلّص منه
      // ونبني واحدًا جديدًا في المحاولة القادمة. أول محاولة في التسميع عطل
      // حقيقي، وما بعدها إعادة محاولة عادية.
      this.dropRecognition();
      if (this.attempt === 0) {
        this.finished = true;
        handlers.onError("start-failed");
        return;
      }
      this.scheduleRestart(handlers);
      return;
    }

    this.sessionLive = false;
    // حرس البدء: إن لم يصل onstart أصلًا فالجلسة ميتة، لا ننتظر بلا نهاية.
    this.armWatchdog(handlers);
  }

  private wire(recognition: SpeechRecognitionLike, handlers: RecorderHandlers): void {
    recognition.lang = "ar-SA";
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      this.sessionLive = true;
      handlers.onStart?.();
      // العدّ من بدء الاستماع فعلًا: جلسة بدأت ولم تعطِ نتيجة تُجهض.
      this.armWatchdog(handlers);
    };

    recognition.onresult = (event) => {
      // نص هذا الحدث كاملًا: نقرأ المصفوفة من أولها لا من resultIndex، فبعض
      // الأجهزة تعطي resultIndex = 0 في كل حدث، والقراءة من منتصفها تُسقط ما
      // قبله أو تُكرّره.
      const parts: string[] = [];
      for (let i = 0; i < event.results.length; i++) {
        parts.push(event.results[i][0]?.transcript ?? "");
      }
      const eventText = parts.join(" ");

      const before = this.heard;
      // تراكمي أم مقطع جديد؟ يحدّده شكل النص لا نوع الجهاز.
      this.heard = mergeHeardText(this.heard, eventText);
      this.results += 1;

      // كلمة جديدة تصفّر المحاولات وتُمدّد ميزانية الصمت.
      if (this.heard !== before) {
        this.lastWordAt = Date.now();
        this.attempt = 0;
      }
      // الجلسة حيّة: نُعيد تسليح الحرس، فإن صمتت بعدها بلا نتيجة نُعيدها.
      this.armWatchdog(handlers);

      handlers.onPartial?.(this.heard);
    };

    recognition.onerror = (event) => {
      const code = event?.error || "unknown";
      this.sessionLive = false;
      this.clearWatchdog();
      // "no-speech" و"aborted" ليسا عطلًا: متعرّف أندرويد ينهي الجلسة بعد
      // صمت قصير. نعيد التشغيل بدل إنهاء التسميع، إلا إذا طلب القارئ التوقف.
      if (code === "no-speech" || code === "aborted") {
        if (this.stopping || this.cancelled || this.finished) {
          this.finish(handlers, false);
          return;
        }
        this.scheduleRestart(handlers);
        return;
      }
      this.finished = true;
      this.clearRestart();
      handlers.onError(code);
    };

    recognition.onend = () => {
      this.sessionLive = false;
      this.clearWatchdog();
      if (this.finished) return;

      // انتهى بأمر القارئ («أوقف»): هذه نهاية التسميع ونُخرج النتيجة.
      if (this.stopping || this.cancelled) {
        this.finish(handlers, false);
        return;
      }

      // انتهى من نفسه في منتصف الآية (صمت، أو انتهاء جلسة المتعرّف): لا ننهي
      // التسميع، بل نعيد الاستماع ونكمل على النص الذي سُمع. وإلا توقّف التسميع
      // بعد أول كلمة وحدها.
      this.scheduleRestart(handlers);
    };
  }

  /**
   * جلسة بدأت ولم تعطِ نتيجة خلال المهلة: نُجهضها ونعيد. هذا ما يحوّل جهازًا
   * يبدأ جلسته بلا صوت (onstart بلا onresult) من انتظار لا ينتهي إلى إعادة
   * محاولة بعد ثوانٍ.
   */
  private armWatchdog(handlers: RecorderHandlers): void {
    this.clearWatchdog();
    this.watchdogTimer = setTimeout(() => {
      this.watchdogTimer = null;
      if (this.finished || this.stopping || this.cancelled) return;
      this.dropRecognition();
      this.scheduleRestart(handlers);
    }, this.timing.watchdogMs);
  }

  private clearWatchdog(): void {
    if (this.watchdogTimer !== null) {
      clearTimeout(this.watchdogTimer);
      this.watchdogTimer = null;
    }
  }

  private clearRestart(): void {
    if (this.restartTimer !== null) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
  }

  /** يتخلّى عن كائن المتعرّف الحالي (جلسة ميتة أو كائن رفض البدء). */
  private dropRecognition(): void {
    const recognition = this.recognition;
    this.recognition = null;
    this.sessionLive = false;
    if (!recognition) return;
    try {
      recognition.abort();
    } catch {
      /* لا شيء */
    }
  }

  /**
   * إعادة تشغيل مؤجلة بتأخير متصاعد.
   *
   * لا حدّ لعدد المحاولات: الحدّ هو ميزانية الصمت. إن مضت المدة بلا كلمة جديدة
   * توقّف التسميع إلى حالة «متابعة التسميع» بالنص الذي سُمع، ولا تُعطى نتيجة
   * ناقصة كأنها نتيجة تسميع.
   */
  private scheduleRestart(handlers: RecorderHandlers): void {
    if (this.finished || this.stopping || this.cancelled) return;
    if (this.restartTimer !== null) return;

    if (Date.now() - this.lastWordAt >= this.timing.silenceBudgetMs) {
      this.finish(handlers, this.heard.trim().length === 0);
      return;
    }

    const delays = this.timing.restartDelaysMs;
    const delay = delays[Math.min(this.attempt, delays.length - 1)];
    this.attempt += 1;

    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      if (this.finished || this.stopping || this.cancelled) return;
      this.begin(handlers);
    }, delay);
  }

  private finish(handlers: RecorderHandlers, silent: boolean): void {
    if (this.finished) return;
    this.finished = true;
    this.clearRestart();
    this.clearWatchdog();
    this.dropRecognition();
    // قد ينتهي المتعرّف قبل أن يرسل نتيجة نهائية، فلا نضيّع ما سمعه.
    const text = this.heard.trim();
    handlers.onDone(text, {
      silent: silent || !text,
      auto: !this.stopping,
      cancelled: false,
    });
  }

  /**
   * يبدأ آية جديدة داخل نفس جلسة الاستماع بلا إعادة تشغيل الميكروفون:
   * يمسح النص المتراكم ويبدأ من seed (بداية الآية التالية إن سُمعت).
   */
  restartText(seed = ""): void {
    this.heard = seed;
    this.stopping = false;
    this.lastWordAt = Date.now();
  }

  stop(): void {
    this.clearRestart();
    this.clearWatchdog();

    // جلسة قائمة الآن: نوقفها، وonend يُنهي التسميع بالنتيجة.
    if (this.sessionLive && this.recognition) {
      this.stopping = true;
      try {
        this.recognition.stop();
      } catch {
        /* لا شيء */
      }
      return;
    }

    // بين إعادتين (أو بعد انتهاء المحرّك): ما سُمع يُحفظ كنتيجة، لا يُرمى.
    if (this.heard.trim()) {
      this.stopping = true;
      if (this.handlers) this.finish(this.handlers, false);
      return;
    }

    // ما زلنا ننتظر إذن الميكروفون: نلغي المحاولة بهدوء.
    this.cancelled = true;
    this.dropRecognition();
    if (this.handlers && !this.finished) {
      this.finished = true;
      this.handlers.onDone("", { silent: true, auto: false, cancelled: true });
    }
  }

  dispose(): void {
    this.cancelled = true;
    this.finished = true;
    this.clearRestart();
    this.clearWatchdog();
    this.dropRecognition();
  }
}

export function micErrorMessage(code: string): string {
  switch (code) {
    case "unsupported":
      return "متصفحك لا يدعم التعرّف على الكلام. استخدم Chrome أو Edge على الكمبيوتر أو أندرويد، أو Safari على iOS 14.5 فأحدث.";
    case "insecure-or-unsupported":
      return "الصفحة لا تستطيع الوصول للميكروفون في هذه البيئة. افتح الموقع عبر https أو localhost وليس كملف محلي.";
    case "NotAllowedError":
    case "PermissionDeniedError":
    case "not-allowed":
    case "service-not-allowed":
      return "لم يُسمح بالوصول إلى الميكروفون. اضغط على أيقونة القفل بجانب العنوان ثم الميكروفون ثم السماح، وأعد المحاولة.";
    case "NotFoundError":
    case "DevicesNotFoundError":
    case "audio-capture":
      return "لم يتم العثور على ميكروفون متصل بالجهاز.";
    case "NotReadableError":
    case "TrackStartError":
      return "الميكروفون مشغول بتطبيق آخر. أغلق التطبيق الذي يستخدمه وأعد المحاولة.";
    case "network":
      return "تعذّر الوصول إلى خدمة التعرّف على الكلام (تحتاج إنترنت، وقد تحجبها بعض الشبكات). تحقق من الاتصال وأعد المحاولة.";
    case "language-not-supported":
      return "المتصفح لا يدعم التعرّف على العربية (ar-SA).";
    case "start-failed":
      return "تعذّر بدء التسجيل. أعد تحميل الصفحة وحاول مرة أخرى.";
    default:
      return `تعذّر التسجيل (${code}). تحقق من الميكروفون والاتصال ثم أعد المحاولة.`;
  }
}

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
 * كم مرة نعيد تشغيل المتعرّف من نفسه بلا كلام جديد قبل أن نعتبر الجلسة
 * منتهية. المتعرّف على أندرويد ينهي الجلسة بعد صمت قصير، فإعادة التشغيل هي
 * القاعدة لا الاستثناء؛ والحدّ يمنع حلقة لا تنتهي إذا رفض المحرّك أن يعمل.
 */
const MAX_AUTO_RESTARTS = 6;

/** مهلة قصيرة قبل إعادة التشغيل، حتى يُغلق المحرّك جلسته السابقة فعلًا. */
const RESTART_DELAY_MS = 300;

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
  private recognition: SpeechRecognitionLike | null = null;
  private handlers: RecorderHandlers | null = null;
  private Ctor: SpeechRecognitionCtor | null = null;
  /** النص المتراكم كما دمجناه (نهائي + مؤقت)، وهو المصدر الوحيد للنتيجة. */
  private heard = "";
  private finished = false;
  private cancelled = false;
  private stopping = false;
  /** جلسة استماع قائمة الآن (بدأت ولم تنته). الكائن نفسه يبقى بعدها للإعادة. */
  private sessionLive = false;
  /**
   * جيل الكائن الحالي. كل كائن متعرّف يُوسم بجيله، وكل ما يصل منه بعد أن
   * نتخلّى عنه يُهمَل: النتيجة المتأخرة من كائن مهجور لا تصل إلى معالجات
   * تسميع آخر. وإعادة الاستخدام لا تكون إلا داخل التسميع الواحد.
   */
  private gen = 0;
  /** كم مرة أعدنا تشغيل المتعرّف من نفسه بلا كلمات جديدة. */
  private autoRestarts = 0;
  /** طول النص عند آخر إعادة تشغيل، فلا يُصفَّر العدّاد إلا بنص جديد. */
  private heardMark = 0;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  private results = 0;

  get active(): boolean {
    return this.recognition !== null;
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
    // تسميع جديد من القارئ: الكائن السابق يُهمَل بجيل جديد، وإعادة الاستخدام
    // لا تكون إلا داخل التسميع الواحد.
    this.gen += 1;
    this.recognition = null;
    this.sessionLive = false;

    this.handlers = handlers;
    this.heard = seed;
    this.finished = false;
    this.cancelled = false;
    this.stopping = false;
    this.autoRestarts = 0;
    this.heardMark = seed.length;
    this.results = 0;
    this.clearRestart();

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
        if (!this.cancelled) this.begin(Ctor, handlers);
      })
      .catch((error: unknown) => {
        if (this.cancelled) return;
        this.finished = true;
        const name = error instanceof Error ? error.name : "permission";
        handlers.onError(name);
      });
  }

  private begin(Ctor: SpeechRecognitionCtor, handlers: RecorderHandlers): void {
    // نُعيد استخدام كائن المتعرّف نفسه: محرّك أندرويد يربط مسار الصوت بالكائن
    // القائم، وقد لا يعطي كائنًا جديدًا صوتًا أبدًا. كائن جديد فقط إن لم يوجد،
    // أو إن رفض البدء فتتولّى startSession إسقاطه وطلب كائن آخر.
    if (this.recognition) {
      this.startSession(this.recognition, handlers);
      return;
    }

    let recognition: SpeechRecognitionLike;
    try {
      recognition = new Ctor();
    } catch {
      this.finished = true;
      handlers.onError("unsupported");
      return;
    }

    // جيل هذا الكائن: كل ما يصل منه بعد التخلّي عنه يُهمَل.
    const myGen = ++this.gen;
    this.recognition = recognition;
    recognition.lang = "ar-SA";
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      if (myGen !== this.gen) return;
      this.sessionLive = true;
      handlers.onStart?.();
    };

    recognition.onresult = (event) => {
      if (myGen !== this.gen) return;
      // نص هذا الحدث كاملًا: نقرأ المصفوفة من أولها لا من resultIndex، فبعض
      // الأجهزة تعطي resultIndex = 0 في كل حدث، والقراءة من منتصفها تُسقط ما
      // قبله أو تُكرّره.
      const parts: string[] = [];
      for (let i = 0; i < event.results.length; i++) {
        parts.push(event.results[i][0]?.transcript ?? "");
      }
      const eventText = parts.join(" ");

      // تراكمي أم مقطع جديد؟ يحدّده شكل النص لا نوع الجهاز.
      this.heard = mergeHeardText(this.heard, eventText);
      this.results += 1;

      // نص جديد يصفّر عدّاد إعادة التشغيل: طالما الكلام يزيد فالجلسة تتقدّم.
      if (this.heard.length > this.heardMark) {
        this.heardMark = this.heard.length;
        this.autoRestarts = 0;
      }

      handlers.onPartial?.(this.heard);
    };

    recognition.onerror = (event) => {
      if (myGen !== this.gen) return;
      const code = event?.error || "unknown";
      // "no-speech" و"aborted" ليسا عطلًا: متعرّف أندرويد ينهي الجلسة بعد
      // صمت قصير. نعيد التشغيل بدل إنهاء التسميع، إلا إذا طلب القارئ التوقف.
      if (code === "no-speech" || code === "aborted") {
        // نُبقي الكائن: جلسته انتهت، والمتعرّف نفسه هو ما نُعيد تشغيله.
        this.sessionLive = false;
        if (this.stopping || this.cancelled || this.finished) {
          this.finish(handlers, false);
          return;
        }
        this.scheduleRestart(handlers);
        return;
      }
      this.recognition = null;
      this.finished = true;
      this.clearRestart();
      handlers.onError(code);
    };

    recognition.onend = () => {
      if (myGen !== this.gen) return;
      if (this.finished) return;
      // نُبقي الكائن لإعادة استخدامه: تنتهي الجلسة لا المتعرّف.
      this.sessionLive = false;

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

    this.startSession(recognition, handlers);
  }

  /** يبدأ جلسة على كائن قائم؛ إن رفضه المحرّك يُسقطه لتُبنى محاولة بكائن آخر. */
  private startSession(recognition: SpeechRecognitionLike, handlers: RecorderHandlers): void {
    try {
      recognition.start();
    } catch {
      this.recognition = null;
      // فشل إعادة تشغيل تلقائية غالبًا مؤقت (المحرّك ما زال يغلق الجلسة
      // السابقة)؛ نجرّب مرة أخرى ضمن الحدّ، ولا نُعلن عطلًا إلا في البداية.
      if (this.autoRestarts > 0) {
        this.scheduleRestart(handlers);
        return;
      }
      this.finished = true;
      handlers.onError("start-failed");
    }
  }

  private clearRestart(): void {
    if (this.restartTimer !== null) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
  }

  /** إعادة تشغيل مؤجلة قصيرة، بحدّ أعلى للمحاولات المتتالية بلا كلام جديد. */
  private scheduleRestart(handlers: RecorderHandlers): void {
    if (this.finished || this.stopping || this.cancelled) return;
    if (this.restartTimer !== null) return;

    if (this.autoRestarts >= MAX_AUTO_RESTARTS) {
      this.finish(handlers, this.heard.trim().length === 0);
      return;
    }

    const Ctor = this.Ctor;
    if (!Ctor) {
      this.finished = true;
      handlers.onError("unsupported");
      return;
    }

    this.autoRestarts += 1;
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      if (this.finished || this.stopping || this.cancelled) return;
      this.heardMark = this.heard.length;
      this.begin(Ctor, handlers);
    }, RESTART_DELAY_MS);
  }

  private finish(handlers: RecorderHandlers, silent: boolean): void {
    if (this.finished) return;
    this.finished = true;
    this.clearRestart();
    this.recognition = null;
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
  }

  stop(): void {
    this.clearRestart();
    const recognition = this.recognition;
    // جلسة قائمة الآن: نوقفها، وonend يُنهي التسميع بالنتيجة.
    if (recognition && this.sessionLive) {
      this.stopping = true;
      try {
        recognition.stop();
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
    if (this.handlers && !this.finished) {
      this.finished = true;
      this.handlers.onDone("", { silent: true, auto: false, cancelled: true });
    }
  }

  dispose(): void {
    this.gen += 1;
    this.cancelled = true;
    this.finished = true;
    this.clearRestart();
    if (this.recognition) {
      try {
        this.recognition.abort();
      } catch {
        /* لا شيء */
      }
      this.recognition = null;
    }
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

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

/** ما يُقاس عن الصوت نفسه، لا عن نصّ المتعرّف. */
export interface RecorderStats {
  /** عدد نتائج المتعرّف التي وصلت. */
  results: number;
  /** الزمن الذي سُمع فيه صوت فعلًا (مللي ثانية). */
  voicedMs: number;
  /** هل مقياس الصوت صالح؟ إن لم يكن يُلغى تقييد الكشف بالصوت ويعمل التطبيق كما كان. */
  gateUsable: boolean;
}

/*
 * مقياس الصوت: يقرأ من نفس بثّ الميكروفون الذي فُتح للإذن، ويجمع الزمن الذي
 * كان فيه صوت مسموع فعلًا. المتعرّف على الكلام قد يعيد آية كاملة بعد كلمة
 * واحدة (نصوص محفوظة)، ولا شيء في واجهته يدلّ على ذلك؛ أمّا الميكروفون فيقول
 * هل القارئ يتكلّم الآن أم لا.
 *
 * المقياس لا يلمس طريقة تشغيل المتعرّف، ولا يغيّر صوتًا مسموعًا (مخرج بمكسب صفر).
 * وإن لم يُعطِ قراءة صالحة يُطفأ التقييد وحده.
 */
const VOICE_SAMPLE_MS = 50;
const VOICE_HANGOVER_MS = 250;
const VOICE_MIN_RMS = 0.012;
const VOICE_NOISE_RATIO = 2.5;
/** إن لم يظهر أي إشارة خلال هذه المدة فالمقياس لا يعمل على هذا الجهاز. */
const VOICE_PROBE_MS = 1500;

class VoiceMeter {
  private readonly stream: MediaStream;
  private context: AudioContext | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private analyser: AnalyserNode | null = null;
  private sink: GainNode | null = null;
  private buffer: Float32Array | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private startedAt = 0;
  private noise = 0.004;
  private speechUntil = 0;
  private voiced = 0;
  private sawSignal = false;
  private dead = false;

  constructor(stream: MediaStream) {
    this.stream = stream;
  }

  get voicedMs(): number {
    return this.voiced;
  }

  get usable(): boolean {
    return this.sawSignal && !this.dead;
  }

  start(): void {
    try {
      const w = window as unknown as {
        AudioContext?: typeof AudioContext;
        webkitAudioContext?: typeof AudioContext;
      };
      const Ctx = w.AudioContext ?? w.webkitAudioContext;
      if (!Ctx || !this.stream.getAudioTracks().length) {
        this.dead = true;
        return;
      }

      const context = new Ctx();
      this.context = context;
      if (context.state === "suspended") void context.resume().catch(() => {});

      const source = context.createMediaStreamSource(this.stream);
      const analyser = context.createAnalyser();
      analyser.fftSize = 1024;
      // مخرج بمكسب صفر: يُبقي الرسم الصوتي يعمل بلا أي صدى للسمّاعة.
      const sink = context.createGain();
      sink.gain.value = 0;
      source.connect(analyser);
      analyser.connect(sink);
      sink.connect(context.destination);

      this.source = source;
      this.analyser = analyser;
      this.sink = sink;
      this.buffer = new Float32Array(analyser.fftSize);
      this.startedAt = Date.now();
      this.timer = setInterval(() => this.tick(), VOICE_SAMPLE_MS);
    } catch {
      this.dead = true;
      this.stop();
    }
  }

  private tick(): void {
    const analyser = this.analyser;
    const buffer = this.buffer;
    if (!analyser || !buffer) return;

    try {
      analyser.getFloatTimeDomainData(buffer);
    } catch {
      this.dead = true;
      return;
    }

    let sum = 0;
    let peak = 0;
    for (let i = 0; i < buffer.length; i += 1) {
      const value = buffer[i];
      sum += value * value;
      const magnitude = Math.abs(value);
      if (magnitude > peak) peak = magnitude;
    }
    const rms = Math.sqrt(sum / buffer.length);
    if (peak > 1e-6) this.sawSignal = true;

    const now = Date.now();

    // أرضية الضجيج تهبط بسرعة وترتفع ببطء، فيتبع المحيط بلا أن يبتلع الكلام.
    if (rms < this.noise) this.noise = this.noise * 0.8 + rms * 0.2;
    else this.noise = this.noise * 0.995 + rms * 0.005;

    const threshold = Math.max(VOICE_MIN_RMS, this.noise * VOICE_NOISE_RATIO);
    if (rms > threshold) this.speechUntil = now + VOICE_HANGOVER_MS;
    if (now <= this.speechUntil) this.voiced += VOICE_SAMPLE_MS;

    if (!this.sawSignal && now - this.startedAt > VOICE_PROBE_MS) this.dead = true;
  }

  stop(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    try {
      this.source?.disconnect();
      this.analyser?.disconnect();
      this.sink?.disconnect();
    } catch {
      /* لا شيء */
    }
    this.source = null;
    this.analyser = null;
    this.sink = null;
    this.buffer = null;
    const context = this.context;
    this.context = null;
    if (context && context.state !== "closed") void context.close().catch(() => {});
  }
}

export class RecitationRecorder {
  private recognition: SpeechRecognitionLike | null = null;
  private handlers: RecorderHandlers | null = null;
  private Ctor: SpeechRecognitionCtor | null = null;
  private finalText = "";
  private lastHeard = "";
  private finished = false;
  private cancelled = false;
  private stopping = false;
  /** كم مرة أعدنا تشغيل المتعرّف من نفسه بلا كلمات جديدة. */
  private autoRestarts = 0;
  /** طول النص عند آخر إعادة تشغيل، فلا يُصفَّر العدّاد إلا بنص جديد. */
  private heardMark = 0;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  private stream: MediaStream | null = null;
  private meter: VoiceMeter | null = null;
  private results = 0;
  /** لقطة أرقام المقياس قبل إغلاق الميكروفون، فتبقى بعد نهاية الجلسة. */
  private finalStats: RecorderStats | null = null;

  get active(): boolean {
    return this.recognition !== null;
  }

  /** ما قاسه مقياس الصوت حتى الآن (أو حتى نهاية الجلسة بعد إغلاقه). */
  get stats(): RecorderStats {
    if (this.meter) {
      return {
        results: this.results,
        voicedMs: this.meter.voicedMs,
        gateUsable: this.meter.usable,
      };
    }
    return this.finalStats ?? { results: this.results, voicedMs: 0, gateUsable: false };
  }

  /**
   * seed: نص سُمع في جلسة سابقة، نُكمل عليه بعد أن يتوقّف المتعرّف من نفسه
   * في منتصف الآية.
   */
  start(handlers: RecorderHandlers, seed = ""): void {
    this.handlers = handlers;
    this.finalText = seed;
    this.lastHeard = seed;
    this.finished = false;
    this.cancelled = false;
    this.stopping = false;
    this.autoRestarts = 0;
    this.heardMark = seed.length;
    this.results = 0;
    this.finalStats = null;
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

    // نطلب إذن الميكروفون أولًا حتى تكون رسالة الخطأ واضحة ومحددة، ونُبقي
    // البث مفتوحًا لمقياس الصوت (لا لتشغيل المتعرّف: هو يفتح الميكروفون بنفسه
    // كما كان دائمًا).
    navigator.mediaDevices
      .getUserMedia({ audio: true })
      .then((stream) => {
        if (this.cancelled) {
          stream.getTracks().forEach((track) => {
            try {
              track.stop();
            } catch {
              /* لا شيء */
            }
          });
          return;
        }

        this.stream = stream;
        const meter = new VoiceMeter(stream);
        meter.start();
        this.meter = meter;

        this.begin(Ctor, handlers);
      })
      .catch((error: unknown) => {
        if (this.cancelled) return;
        this.finished = true;
        const name = error instanceof Error ? error.name : "permission";
        handlers.onError(name);
      });
  }

  /** يُغلق الميكروفون ومقياس الصوت عند نهاية الجلسة فعلًا. */
  private release(): void {
    if (this.meter) {
      // نأخذ الأرقام قبل الإغلاق، فنتيجة الجلسة تحتاجها بعد إطفاء الميكروفون.
      this.finalStats = {
        results: this.results,
        voicedMs: this.meter.voicedMs,
        gateUsable: this.meter.usable,
      };
      this.meter.stop();
      this.meter = null;
    }
    const stream = this.stream;
    this.stream = null;
    stream?.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        /* لا شيء */
      }
    });
  }

  private begin(Ctor: SpeechRecognitionCtor, handlers: RecorderHandlers): void {
    let recognition: SpeechRecognitionLike;
    try {
      recognition = new Ctor();
    } catch {
      this.finished = true;
      handlers.onError("unsupported");
      return;
    }

    this.recognition = recognition;
    recognition.lang = "ar-SA";
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => handlers.onStart?.();

    recognition.onresult = (event) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const text = result[0]?.transcript ?? "";
        if (result.isFinal) this.finalText += " " + text;
        else interim += " " + text;
      }
      this.lastHeard = (this.finalText + " " + interim).trim();
      this.results += 1;

      // نص جديد يصفّر عدّاد إعادة التشغيل: طالما الكلام يزيد فالجلسة تتقدّم.
      if (this.lastHeard.length > this.heardMark) {
        this.heardMark = this.lastHeard.length;
        this.autoRestarts = 0;
      }

      handlers.onPartial?.(this.lastHeard);
    };

    recognition.onerror = (event) => {
      const code = event?.error || "unknown";
      // "no-speech" و"aborted" ليسا عطلًا: متعرّف أندرويد ينهي الجلسة بعد
      // صمت قصير. نعيد التشغيل بدل إنهاء التسميع، إلا إذا طلب القارئ التوقف.
      if (code === "no-speech" || code === "aborted") {
        this.recognition = null;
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
      this.release();
      handlers.onError(code);
    };

    recognition.onend = () => {
      if (this.finished) return;
      this.recognition = null;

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
      this.finish(handlers, this.lastHeard.trim().length === 0);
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
      this.heardMark = this.lastHeard.length;
      this.begin(Ctor, handlers);
    }, RESTART_DELAY_MS);
  }

  private finish(handlers: RecorderHandlers, silent: boolean): void {
    if (this.finished) return;
    this.finished = true;
    this.clearRestart();
    this.recognition = null;
    this.release();
    // قد ينتهي المتعرّف قبل أن يرسل نتيجة نهائية، فلا نضيّع ما سمعه.
    const text = this.finalText.trim() || this.lastHeard.trim();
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
    this.finalText = seed;
    this.lastHeard = seed;
    this.stopping = false;
  }

  stop(): void {
    const wasRestarting = this.restartTimer !== null;
    this.clearRestart();
    const recognition = this.recognition;
    if (recognition) {
      this.stopping = true;
      try {
        recognition.stop();
      } catch {
        /* لا شيء */
      }
      return;
    }

    // بين إعادتين (أو بعد انتهاء المحرّك): ما سُمع يُحفظ كنتيجة، لا يُرمى.
    if (wasRestarting && (this.finalText.trim() || this.lastHeard.trim())) {
      this.stopping = true;
      if (this.handlers) this.finish(this.handlers, false);
      return;
    }

    // ما زلنا ننتظر إذن الميكروفون: نلغي المحاولة بهدوء.
    this.cancelled = true;
    this.release();
    if (this.handlers && !this.finished) {
      this.finished = true;
      this.handlers.onDone("", { silent: true, auto: false, cancelled: true });
    }
  }

  dispose(): void {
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
    this.release();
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

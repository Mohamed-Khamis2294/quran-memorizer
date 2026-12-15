/**
 * غلاف حول Web Speech API للتسميع باللغة العربية.
 * لا نطلب getUserMedia مسبقًا؛ SpeechRecognition يطلب الإذن عند start()
 * وهذا يتجنب تأخير بدء التسجيل ومشكلات gesture على بعض متصفحات الموبايل.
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

function getCtor(): SpeechRecognitionCtor | undefined {
  if (typeof window === "undefined") return undefined;

  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };

  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

export function isSpeechSupported(): boolean {
  return Boolean(getCtor());
}

export function isSecureContextOk(): boolean {
  return typeof window !== "undefined" && window.isSecureContext;
}

export interface RecorderDoneMeta {
  silent: boolean;
  auto: boolean;
  cancelled: boolean;
}

export interface RecorderHandlers {
  onStart?: () => void;
  /** النص الكامل الحالي: النهائي + المؤقت. */
  onPartial?: (text: string) => void;
  onDone: (text: string, meta: RecorderDoneMeta) => void;
  onError: (code: string) => void;
}

export class RecitationRecorder {
  private recognition: SpeechRecognitionLike | null = null;
  private handlers: RecorderHandlers | null = null;
  private finalText = "";
  private interimText = "";
  private seedText = "";
  private resultOffset = 0;
  private latestResultCount = 0;
  private finished = true;
  private stopping = false;
  private generation = 0;

  /** true أثناء انتظار بدء المتعرف أو أثناء التسجيل. */
  get active(): boolean {
    return !this.finished;
  }

  /**
   * seed: نص من جلسة سابقة نكمل عليه عند استئناف التسميع.
   * يجب استدعاء start من تفاعل مباشر للمستخدم (ضغط زر) في المتصفح.
   */
  start(handlers: RecorderHandlers, seed = ""): void {
    this.disposeRecognition();

    const generation = ++this.generation;
    this.handlers = handlers;
    this.seedText = seed.trim();
    this.finalText = this.seedText;
    this.interimText = "";
    this.resultOffset = 0;
    this.latestResultCount = 0;
    this.finished = false;
    this.stopping = false;

    const Ctor = getCtor();
    if (!Ctor) {
      this.finished = true;
      handlers.onError("unsupported");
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

    this.recognition = recognition;
    recognition.lang = "ar-SA";
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      if (!this.isCurrent(generation, recognition)) return;
      handlers.onStart?.();
    };

    recognition.onresult = (event) => {
      if (!this.isCurrent(generation, recognition)) return;

      // نبني الجزء المتغير من نتائج المتعرف من جديد؛ لا نضيف interim
      // القديم فوق الجديد، لأن المتصفح قد يعيد صياغة النتيجة المؤقتة.
      let nextInterim = "";
      const finalParts: string[] = [];

      // نقرأ النتائج التي تخص النص الحالي فقط. النتائج الأقدم تظل موجودة
      // في SpeechRecognitionResultList، لذلك لا نعيد إضافتها عند كل تحديث.
      for (let i = this.resultOffset; i < event.results.length; i++) {
        const result = event.results[i];
        const transcript = result?.[0]?.transcript?.trim() ?? "";
        if (!transcript) continue;

        if (result.isFinal) finalParts.push(transcript);
        else nextInterim += (nextInterim ? " " : "") + transcript;
      }

      this.latestResultCount = event.results.length;
      this.finalText = [this.seedText, ...finalParts]
        .filter(Boolean)
        .join(" ")
        .trim();
      this.interimText = nextInterim.trim();
      handlers.onPartial?.(this.currentText());
    };

    recognition.onerror = (event) => {
      if (!this.isCurrent(generation, recognition)) return;

      const code = event?.error || "unknown";

      // هذه الحالات ينهي فيها المتصفح الجلسة عادةً؛ نرسل النص الذي وصلنا
      // بدل إسقاطه، مع إبقاء سبب الانتهاء واضحًا.
      if (code === "no-speech" || code === "aborted") {
        this.finish(generation, recognition, code === "no-speech");
        return;
      }

      this.finished = true;
      this.recognition = null;
      this.interimText = "";
      handlers.onError(code);
    };

    recognition.onend = () => {
      if (!this.isCurrent(generation, recognition)) return;
      this.finish(generation, recognition, !this.currentText());
    };

    try {
      // لا تضع await أو طلب إذن منفصلًا قبل هذا السطر.
      recognition.start();
    } catch {
      if (!this.isCurrent(generation, recognition)) return;
      this.finished = true;
      this.recognition = null;
      handlers.onError("start-failed");
    }
  }

  private isCurrent(
    generation: number,
    recognition: SpeechRecognitionLike,
  ): boolean {
    return (
      generation === this.generation &&
      this.recognition === recognition &&
      !this.finished
    );
  }

  private currentText(): string {
    return [this.finalText, this.interimText].filter(Boolean).join(" ").trim();
  }

  private finish(
    generation: number,
    recognition: SpeechRecognitionLike,
    silent: boolean,
  ): void {
    if (!this.isCurrent(generation, recognition)) return;

    const handlers = this.handlers;
    const text = this.currentText();

    this.finished = true;
    this.recognition = null;
    this.interimText = "";

    handlers?.onDone(text, {
      silent: silent || !text,
      auto: !this.stopping,
      cancelled: false,
    });
  }

  /**
   * يبدأ نص آية جديدة مع استمرار نفس جلسة التعرف.
   */
  restartText(seed = ""): void {
    this.seedText = seed.trim();
    this.finalText = this.seedText;
    this.interimText = "";
    // تجاهل نتائج الآية السابقة التي ما زالت محفوظة في المتعرف نفسه.
    this.resultOffset = this.latestResultCount;
    this.stopping = false;
  }

  stop(): void {
    if (this.finished) return;

    const recognition = this.recognition;

    if (!recognition) {
      this.cancelPendingStart();
      return;
    }

    this.stopping = true;

    try {
      recognition.stop();
    } catch {
      // onend قد يكون وصل بالفعل؛ لا نرسل onDone مرتين.
      if (this.isCurrent(this.generation, recognition)) {
        this.finish(this.generation, recognition, !this.currentText());
      }
    }
  }

  private cancelPendingStart(): void {
    if (this.finished) return;

    this.finished = true;
    this.generation++;
    this.handlers?.onDone("", {
      silent: true,
      auto: false,
      cancelled: true,
    });
  }

  private disposeRecognition(): void {
    const old = this.recognition;
    this.generation++;

    if (old) {
      old.onstart = null;
      old.onresult = null;
      old.onerror = null;
      old.onend = null;

      try {
        old.abort();
      } catch {
        // تجاهل أخطاء الإلغاء.
      }
    }

    this.recognition = null;
    this.finished = true;
  }

  dispose(): void {
    this.disposeRecognition();
    this.finished = true;
    this.handlers = null;
    this.interimText = "";
  }
}

export function micErrorMessage(code: string): string {
  switch (code) {
    case "unsupported":
      return "متصفحك لا يدعم التعرّف على الكلام. جرّب Chrome أو Edge على الكمبيوتر أو أندرويد، أو Safari على iOS بإصدار حديث.";
    case "insecure-or-unsupported":
      return "افتح الموقع عبر HTTPS أو localhost، وليس كملف محلي.";
    case "NotAllowedError":
    case "PermissionDeniedError":
    case "not-allowed":
    case "service-not-allowed":
      return "لم يُسمح بالوصول إلى الميكروفون. افتح إعدادات الموقع من أيقونة القفل، واسمح باستخدام الميكروفون ثم أعد المحاولة.";
    case "NotFoundError":
    case "DevicesNotFoundError":
    case "audio-capture":
      return "لم يتم العثور على ميكروفون متصل بالجهاز.";
    case "NotReadableError":
    case "TrackStartError":
      return "الميكروفون مشغول بتطبيق آخر. أغلق التطبيق الذي يستخدمه ثم أعد المحاولة.";
    case "network":
      return "تعذّر الوصول إلى خدمة التعرّف على الكلام. تحقق من الإنترنت؛ بعض المتصفحات تحتاج اتصالًا بالخدمة حتى أثناء التسجيل.";
    case "language-not-supported":
      return "المتصفح لا يدعم التعرّف على العربية في هذه البيئة.";
    case "start-failed":
      return "تعذّر بدء التسجيل. تأكد من إذن الميكروفون ثم أعد المحاولة.";
    default:
      return `تعذّر التسجيل (${code}). تحقق من الميكروفون والاتصال ثم حاول مرة أخرى.`;
  }
}

/**
 * تنظيم كشف الكلمات بمرور الوقت.
 *
 * الحاجز الأول أمام الكشف هو المطابقة: لا تتقدّم الآية إلا على كلمة طابقت ما
 * قيل بعد التطبيع (utils/recitation). هذا الملف حاجز ثانٍ خلفه: حتى الكلمات
 * المطابقة لا تظهر كلها في إطار واحد، بل بمعدل لا يزيد على ٣ كلمات في الثانية
 * من زمن الاستماع المنقضي.
 *
 * الزمن هنا زمن الحائط (performance.now عند المتصفح)، يُقاس من لحظة ضغط «سمّع»،
 * ولا علاقة له بتوقيت المتعرّف ولا بعدد نتائجه. ولا يلمس هذا الملف الميكروفون
 * بأي شكل: لا getUserMedia ولا AudioContext ولا محلّل صوت، حتى لا ينافس
 * SpeechRecognition على الجهاز.
 *
 * الوحدة خالية من أي اعتماد على المتصفح، فالزمن يُمرَّر إليها كوسيط، ويجري
 * اختبارها بساعة محاكاة.
 */

/** أقصى عدد كلمات تُكشف في الثانية الواحدة من زمن الاستماع. */
export const MAX_WORDS_PER_SECOND = 3;

/** كل كم مللي ثانية نعيد حساب ما يجوز كشفه دون انتظار نتيجة جديدة من المتعرّف. */
export const PACE_TICK_MS = 200;

export class RevealPacer {
  private readonly wordsPerSecond: number;
  private startedAt = 0;
  private base = 0;
  private running = false;

  constructor(wordsPerSecond: number = MAX_WORDS_PER_SECOND) {
    this.wordsPerSecond = wordsPerSecond > 0 ? wordsPerSecond : MAX_WORDS_PER_SECOND;
  }

  /**
   * يبدأ العدّ من لحظة الضغط على «سمّع» (أو «متابعة التسميع»).
   * baseRevealed: عدد الكلمات المكشوفة أصلًا في تلك اللحظة (صفر في البداية،
   * وما ظهر قبل التوقّف عند المتابعة).
   */
  start(nowMs: number, baseRevealed = 0): void {
    this.startedAt = nowMs;
    this.base = Math.max(0, Math.floor(baseRevealed));
    this.running = true;
  }

  stop(): void {
    this.running = false;
  }

  get active(): boolean {
    return this.running;
  }

  /** الزمن المنقضي منذ بدء الاستماع (صفر بعد التوقّف). */
  elapsedMs(nowMs: number): number {
    if (!this.running) return 0;
    return Math.max(0, nowMs - this.startedAt);
  }

  /** أقصى عدد كلمات يجوز أن تكون مكشوفة الآن. */
  budget(nowMs: number): number {
    return this.base + Math.floor((this.elapsedMs(nowMs) * this.wordsPerSecond) / 1000);
  }

  /**
   * ما يجوز كشفه فعلًا: أقلّ من حدّ المطابقة وما تسمح به الساعة.
   * بعد التوقّف يعود حدّ المطابقة وحده، بلا سقف زمني.
   */
  allowed(boundary: number, nowMs: number): number {
    const matched = Math.max(0, Math.floor(boundary));
    if (!this.running) return matched;
    return Math.min(matched, this.budget(nowMs));
  }
}

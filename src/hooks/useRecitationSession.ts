import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  LiveAligner,
  compareRecitation,
  firstHiddenIndex,
  firstWords,
  buildExpectedWords,
  revealBoundary,
  MAX_NEW_WORDS_PER_RESULT,
  type RecitationResult,
  type WordResult,
} from "../utils/recitation";
import { PACE_TICK_MS, RevealPacer } from "../utils/pacing";
import {
  RecitationRecorder,
  isSecureContextOk,
  isSpeechSupported,
  micErrorMessage,
  type RecorderDoneMeta,
} from "../utils/speech";
import { loadLiveReveal, saveLiveReveal } from "../utils/storage";

/**
 * جلسة تسميع لآية واحدة: تسمع، تكشف الكلمات تدريجيًا، وتُخرج النتيجة النهائية.
 * تعيش الحالة هنا حتى تستخدمها صفحة المصحف (لكشف الكلمات) وشريط التحكم
 * (للأزرار والملخص) معًا بلا تكرار.
 *
 * الجلسة لا تنتقل بين الآيات: كل آية تُسمّع وحدها، والانتقال للآية التالية
 * فعل من القارئ (يضغط الآية أو زر «الآية التالية»). وإن توقّف المتعرّف من
 * نفسه في منتصف الآية (صمت طويل) نحفظ ما سُمع ونعرض «متابعة التسميع».
 *
 * لا تلمس هذه الوحدة أي API للمتصفح مباشرة: التسجيل والحفظ خلف utils/speech
 * و utils/storage، والاستبدال بمحرّك نطق أصلي لا يحتاج تعديل أي مكوّن.
 */

export type RecitationPhase = "idle" | "starting" | "listening" | "finishing" | "result";

/**
 * سرعة التلاوة المفترضة عند تقييد الكشف بالصوت: ٣ كلمات في الثانية.
 * أعلى من إيقاع التلاوة المعتاد (٢–٢٫٥) حتى لا تتأخّر الكلمات عن صوته،
 * فأسوأ ما يفعله التساهل أن يتقدّم كلمة أو كلمتين عن آخر ما نطق.
 */
/** أرقام التشخيص التي تُعرض في لوحة «النص الذي سُمِع». */
export interface RecitationStats {
  /** عدد نتائج المتعرّف. */
  results: number;
  /** عدد كلمات النص المتراكم. */
  transcriptWords: number;
}

const EMPTY_STATS: RecitationStats = { results: 0, transcriptWords: 0 };

/**
 * ساعة الحائط: زمن رتيب يُقاس من لحظة الضغط على «سمّع»، لا علاقة له بتوقيت
 * المتعرّف ولا بعدد نتائجه.
 */
function nowMs(): number {
  if (typeof performance !== "undefined" && typeof performance.now === "function") {
    return performance.now();
  }
  return Date.now();
}

export interface RecitationSession {
  /** حالة كل كلمة كما وصلت المحاذاة الآن (أو كما انتهت في النتيجة). */
  words: WordResult[];
  /** عدد الكلمات المكشوفة من بداية الآية (حيًّا أو يدويًا). */
  revealed: number;
  /**
   * حدّ الكشف الحيّ وحده: الكلمات قبل هذا الفهرس دخلت المدى المكشوف بالتلاوة.
   * يُعرض كل منها بحالته، والناقصة تُعرض فجوةً لا نصًّا.
   */
  liveRevealed: number;
  /** ما كُشف يدويًا بزرّي «أظهر الكلمة» و«الآية كاملة» (يُعرض نصًّا عاديًا). */
  manualRevealed: number;
  /** عدد الكلمات التي وضعها المتعرّف فعلًا في هذه الآية. */
  recognised: number;
  /** أرقام التشخيص (عدد النتائج وعدد كلمات النص). */
  stats: RecitationStats;
  total: number;
  complete: boolean;
  phase: RecitationPhase;
  /** جلسة تسميع قائمة الآن (استماع أو نتيجة): الآية الحالية يتحكّم فيها التسميع وحده. */
  active: boolean;
  listening: boolean;
  liveEnabled: boolean;
  toggleLive: () => void;
  /** النص المتراكم أثناء الاستماع. */
  live: string;
  transcript: string;
  result: RecitationResult | null;
  /** مفتاح الآية التي تنتمي إليها النتيجة الحالية. */
  resultKey: string | null;
  /** آخر نتيجة انتهت، تبقى بعد الانتقال للآية التالية حتى يُسجَّل الخطأ. */
  lastResult: RecitationResult | null;
  lastResultKey: string | null;
  error: string | null;
  notice: string | null;
  supported: boolean;
  secure: boolean;
  canRecognize: boolean;
  start: () => void;
  stop: () => void;
  resume: () => void;
  reset: () => void;
  revealNext: () => void;
  revealAll: () => void;
  /** زر «أظهر الكلمة»: يقلب بين كشف الكلمة التالية وإخفائها. */
  peekOn: boolean;
  togglePeek: () => void;
  /** زر «الآية كاملة»: يقلب بين إظهار كل كلمات الآية وإخفائها. */
  fullOn: boolean;
  toggleFull: () => void;
  /** كم مرة استعان القارئ بالنظر في هذه الآية. */
  peeks: number;
  canPeek: boolean;
}

export function useRecitationSession(text: string, ayahKey: string): RecitationSession {
  // المحاذي يُبنى مرة واحدة لكل آية، والمفتاح يضمن إعادة البناء حتى لو تكرّر نص آية.
  const aligner = useMemo(() => new LiveAligner(text), [text, ayahKey]);
  const total = aligner.size;

  const [words, setWords] = useState<WordResult[]>([]);
  const [liveRevealed, setLiveRevealed] = useState(0);
  const [manualRevealed, setManualRevealed] = useState(0);
  const [placed, setPlaced] = useState(0);
  const [phase, setPhase] = useState<RecitationPhase>("idle");
  const [result, setResult] = useState<RecitationResult | null>(null);
  const [resultKey, setResultKey] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<RecitationResult | null>(null);
  const [lastResultKey, setLastResultKey] = useState<string | null>(null);
  const [transcript, setTranscript] = useState("");
  const [live, setLive] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [liveEnabled, setLiveEnabled] = useState(loadLiveReveal);
  const [peeks, setPeeks] = useState(0);
  const [peekOn, setPeekOn] = useState(false);
  const [fullOn, setFullOn] = useState(false);
  const [stats, setStats] = useState<RecitationStats>(EMPTY_STATS);

  const recorderRef = useRef<RecitationRecorder | null>(null);
  /**
   * الكشف المعروض الآن. يختلف عن حدّ المحاذاة: المحاذاة تقول ما سمعه المتعرّف،
   * وهذا يقول ما جاز كشفه منه، بعد تقييده بالصوت الذي سُمع فعلًا.
   */
  const displayRef = useRef(0);
  /** حدّ الكشف الذي تسمح به المحاذاة وحدها: آخر كلمة طابقت. */
  const boundaryRef = useRef(0);
  /** منظّم الكشف الزمني: ٣ كلمات في الثانية من زمن الاستماع. */
  const pacerRef = useRef(new RevealPacer());
  /** مؤقّت يُطلق الكلمات المطابقة بمرور الوقت ولو لم تصل نتيجة جديدة. */
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  /** الكلمات التي كشفها القارئ بيده («أظهر الكلمة») فتُعدّ متجاوَزة. */
  const skippedRef = useRef(0);
  /** آخر حالات الكلمات، لإعادة حساب الحدّ عند التخطّي بلا كلام جديد. */
  const wordsRef = useRef<WordResult[]>([]);
  const supported = isSpeechSupported();
  const secure = isSecureContextOk();

  /* مراجع تُقرأ من داخل أحداث المتعرّف، فتبقى محدّثة بعد أي إعادة رسم. */
  const alignerRef = useRef(aligner);
  alignerRef.current = aligner;
  const textRef = useRef(text);
  textRef.current = text;
  const ayahKeyRef = useRef(ayahKey);
  ayahKeyRef.current = ayahKey;

  const onPartialRef = useRef<(heard: string) => void>(() => {});
  const onDoneRef = useRef<(heard: string, meta: RecorderDoneMeta) => void>(() => {});
  const onErrorRef = useRef<(code: string) => void>(() => {});
  const beginRef = useRef<(seed: string) => void>(() => {});

  /**
   * تعيين الكشف المعروض (لا يقبل نقصًا ولا زيادة على عدد كلمات الآية).
   *
   * الكشف الحيّ لا يتراجع: المتعرّف قد يعيد كتابة النص فيقلّ ما يطابقه منه،
   * وإخفاء كلمات ظهرت بالفعل يجعل التسميع يبدو كأنه عاد إلى البداية. التصفير
   * الحقيقي يمرّ عبر resetAyahState لا من هنا.
   */
  const applyReveal = useCallback(
    (next: number) => {
      const clamped = Math.max(0, Math.min(total, Math.floor(next)));
      if (clamped <= displayRef.current) return;
      displayRef.current = clamped;
      setLiveRevealed(clamped);
    },
    [total],
  );

  /**
   * يكشف ما تسمح به المطابقة والساعة معًا.
   * maxNew يقيّد الزيادة في الإطار الواحد، فلا تقفز الآية دفعةً واحدة.
   */
  const applyPaced = useCallback(
    (maxNew = Number.POSITIVE_INFINITY) => {
      const allowed = pacerRef.current.allowed(boundaryRef.current, nowMs());
      applyReveal(Math.min(allowed, displayRef.current + maxNew));
    },
    [applyReveal],
  );

  const clearPaceTicker = useCallback(() => {
    if (tickRef.current !== null) {
      clearInterval(tickRef.current);
      tickRef.current = null;
    }
  }, []);

  /** يبدأ عدّ الزمن من لحظة الضغط على «سمّع» (أو «متابعة التسميع»). */
  const startPacing = useCallback(() => {
    clearPaceTicker();
    pacerRef.current.start(nowMs(), displayRef.current);
    tickRef.current = setInterval(() => {
      if (!pacerRef.current.active) return;
      applyPaced();
    }, PACE_TICK_MS);
  }, [applyPaced, clearPaceTicker]);

  /**
   * يوقف عدّ الزمن. flush: بعد «أوقف» نكشف ما طابق فعلًا ولم تلحقه الساعة،
   * فالاستماع انتهى ولم يبقَ ما يبرّر حجزه.
   */
  const stopPacing = useCallback(
    (flush: boolean) => {
      clearPaceTicker();
      pacerRef.current.stop();
      if (flush) applyReveal(boundaryRef.current);
    },
    [applyReveal, clearPaceTicker],
  );

  /** تخطّي كلمة بيد القارئ: يفتح المؤشّر لما بعدها بلا انتظار مطابقة. */
  const markSkipped = useCallback(
    (upTo: number) => {
      skippedRef.current = Math.max(skippedRef.current, upTo);
      boundaryRef.current = revealBoundary(wordsRef.current, total, skippedRef.current);
      applyPaced();
    },
    [applyPaced, total],
  );

  /** تصفير عرض الآية الحالية: كشف مخفي بالكامل (أو من بداية مُمرَّرة). */
  const resetAyahState = useCallback(
    (seed = "") => {
      stopPacing(false);
      alignerRef.current.reset();
      const initial = alignerRef.current.update(seed);
      setWords(initial.words);
      wordsRef.current = initial.words;
      displayRef.current = initial.revealed;
      boundaryRef.current = initial.revealed;
      skippedRef.current = 0;
      setLiveRevealed(initial.revealed);
      setPlaced(initial.placed);
      setManualRevealed(0);
      setResult(null);
      setResultKey(null);
      setTranscript(seed);
      setLive("");
      setError(null);
      setNotice(null);
      setPeeks(0);
      setPeekOn(false);
      setFullOn(false);
      setStats(EMPTY_STATS);
    },
    [stopPacing],
  );

  const begin = useCallback((seed: string) => {
    recorderRef.current?.dispose();
    setError(null);
    setNotice(null);

    const recorder = new RecitationRecorder();
    recorderRef.current = recorder;
    setPhase("starting");

    recorder.start(
      {
        onStart: () => setPhase("listening"),
        onPartial: (heard) => onPartialRef.current(heard),
        onDone: (heard, meta) => onDoneRef.current(heard, meta),
        onError: (code) => onErrorRef.current(code),
      },
      seed,
    );

    // العدّ الزمني يبدأ من الضغط، لا من أول نتيجة يعيدها المتعرّف.
    startPacing();
  }, [startPacing]);
  beginRef.current = begin;

  const handleDone = useCallback((heard: string, meta: RecorderDoneMeta) => {
    stopPacing(false);
    const recorder = recorderRef.current;
    const measured = recorder?.stats ?? { results: 0 };
    recorderRef.current = null;
    setLive("");
    setStats({
      results: measured.results,
      transcriptWords: buildExpectedWords(heard).length,
    });

    if (meta.cancelled) {
      setPhase("idle");
      return;
    }

    if (!heard) {
      setPhase("idle");
      setError(
        meta.silent
          ? "لم يُسجَّل أي صوت. اقترب من الميكروفون وتكلّم بوضوح ثم أعد المحاولة."
          : "لم نستخرج أي كلمات عربية من التسجيل. تأكد من الميكروفون ومن وضوح النطق ثم أعد المحاولة.",
      );
      return;
    }

    /*
     * لا نُقيّم إلا ما جاز كشفه: النص يُقصَر على عدد الكلمات التي وصل إليها
     * الكشف أثناء التلاوة. بدون ذلك يكفي نصّ من آية محفوظة يعيده المتعرّف بعد
     * كلمة واحدة ليعطي الملخص دقة كاملة عن تلاوة لم تحدث.
     */
    // ما ظهر على الشاشة هو ما يُقيَّم: النصّ يُقصَر على الكلمات التي وصلها الكشف.
    const credited = Math.max(0, Math.min(total, displayRef.current));
    applyReveal(credited);

    const next = compareRecitation(textRef.current, firstWords(heard, credited));
    if (!next.total) {
      setPhase("idle");
      setError("تعذّر تحضير كلمات الآية للمقارنة. أعد تحميل الصفحة وحاول مرة أخرى.");
      return;
    }

    // توقّف المتعرّف من نفسه (صمت) قبل نهاية الآية: لا نُنهي الجلسة ولا نُعلن
    // نتيجة ناقصة، بل نحفظ ما سُمع ونعرض «متابعة التسميع» ليكمل من حيث وقف.
    if (meta.auto && next.counts.missing > 0) {
      setPhase("idle");
      setTranscript(heard);
      setNotice("توقّف الاستماع تلقائيًا قبل نهاية الآية. اضغط «متابعة التسميع» لتكمل من حيث وقفت.");
      return;
    }

    setTranscript(heard);
    setResult(next);
    setResultKey(ayahKeyRef.current);
    setLastResult(next);
    setLastResultKey(ayahKeyRef.current);
    setNotice(null);
    setError(null);
    setPhase("result");
  }, [applyReveal, stopPacing, total]);
  onDoneRef.current = handleDone;

  const start = useCallback(() => {
    setLastResult(null);
    setLastResultKey(null);
    resetAyahState("");
    begin("");
  }, [begin, resetAyahState]);

  const stop = useCallback(() => {
    const recorder = recorderRef.current;
    if (!recorder) {
      stopPacing(false);
      setPhase("idle");
      return;
    }
    setPhase("finishing");
    // انتهى الاستماع بأمره: نكشف ما طابق فعلًا قبل حساب النتيجة، فلا تُحسب
    // كلمة قالها ناقصةً لأن سقف الساعة لم يلحقها.
    stopPacing(true);
    recorder.stop();
  }, [stopPacing]);

  const resume = useCallback(() => {
    begin(transcript);
  }, [begin, transcript]);

  const reset = useCallback(() => {
    recorderRef.current?.dispose();
    recorderRef.current = null;
    stopPacing(false);
    setLastResult(null);
    setLastResultKey(null);
    resetAyahState("");
    setPhase("idle");
  }, [resetAyahState, stopPacing]);

  // حدث صوتي جديد من المتعرّف: نكشف الكلمات في مواضعها، والآية لا تنتقل وحدها.
  onPartialRef.current = (heard: string) => {
    setLive(heard);
    // المحاذاة تعطي حدّ المطابقة وحده: آخر كلمة طابقت، وما بعد أول كلمة لم
    // تطابق يبقى خارج الحدّ مهما كتبه المتعرّف.
    const update = alignerRef.current.update(heard, skippedRef.current);
    wordsRef.current = update.words;
    boundaryRef.current = update.revealed;
    setWords(update.words);
    setPlaced(update.placed);

    const measured = recorderRef.current?.stats ?? { results: 0 };

    // الكشف = ما طابق، وبسقف النتيجة الواحدة، وبمعدل الساعة: نتيجة تحمل
    // خمسين كلمة في الثانية الأولى لا تُظهر أكثر من ثلاث كلمات.
    applyPaced(MAX_NEW_WORDS_PER_RESULT);

    setStats({
      results: measured.results,
      transcriptWords: buildExpectedWords(heard).length,
    });
  };

  onErrorRef.current = (code: string) => {
    recorderRef.current = null;
    setPhase("idle");
    setError(micErrorMessage(code));
  };

  // آية أخرى (أو لا آية مختارة): تُصفَّر الجلسة من جديد بكشف مخفي بالكامل،
  // ويتوقف أي استماع قائم كان على الآية السابقة.
  useEffect(() => {
    stopPacing(false);
    resetAyahState("");
    recorderRef.current?.dispose();
    recorderRef.current = null;
    setPhase("idle");
  }, [aligner, resetAyahState, stopPacing]);

  useEffect(
    () => () => {
      if (tickRef.current !== null) clearInterval(tickRef.current);
      tickRef.current = null;
      recorderRef.current?.dispose();
    },
    [],
  );

  const revealNext = useCallback(() => {
    // نكشف أول كلمة ما زالت مخفية: فجوة داخل المدى المكشوف أو كلمة بعده.
    const next = firstHiddenIndex(words, liveRevealed, total) + 1;
    setManualRevealed((current) => Math.min(total, Math.max(current, next)));
    // الكلمة التي تخطّاها القارئ بيده لا توقف المؤشّر بعدها.
    markSkipped(next);
    setPeeks((count) => count + 1);
  }, [liveRevealed, markSkipped, total, words]);

  const revealAll = useCallback(() => {
    setManualRevealed(total);
    setPeeks((count) => count + 1);
  }, [total]);

  const togglePeek = useCallback(() => {
    if (peekOn) {
      // إخفاء ما كُشف بيد لا ما سُمع: الكشف الحيّ يبقى كما هو.
      setPeekOn(false);
      setManualRevealed(0);
      return;
    }
    setPeekOn(true);
    setFullOn(false);
    const next = firstHiddenIndex(words, liveRevealed, total) + 1;
    setManualRevealed((current) => Math.min(total, Math.max(current, next)));
    markSkipped(next);
    setPeeks((count) => count + 1);
  }, [liveRevealed, markSkipped, peekOn, total, words]);

  const toggleFull = useCallback(() => {
    if (fullOn) {
      setFullOn(false);
      setManualRevealed(0);
      return;
    }
    setFullOn(true);
    setPeekOn(false);
    setManualRevealed(total);
    setPeeks((count) => count + 1);
  }, [fullOn, total]);

  const toggleLive = useCallback(() => {
    setLiveEnabled((previous) => {
      const next = !previous;
      saveLiveReveal(next);
      return next;
    });
  }, []);

  const revealed = result ? total : Math.min(total, Math.max(liveRevealed, manualRevealed));
  // ما وُضع فعلًا لا حدّ الكشف: فجوة في آخر الآية لا تعني أن التسميع تقدّم.
  const recognised = result
    ? result.words.reduce((count, word) => (word.status === "missing" ? count : count + 1), 0)
    : placed;
  const listening = phase === "listening" || phase === "starting" || phase === "finishing";

  return {
    words: result ? result.words : words,
    revealed,
    liveRevealed: result ? total : liveRevealed,
    manualRevealed,
    recognised,
    total,
    complete: total > 0 && revealed >= total,
    stats,
    phase,
    active: phase !== "idle",
    listening,
    liveEnabled,
    toggleLive,
    live,
    transcript,
    result,
    resultKey,
    lastResult,
    lastResultKey,
    error,
    notice,
    supported,
    secure,
    canRecognize: supported && secure,
    start,
    stop,
    resume,
    reset,
    revealNext,
    revealAll,
    peekOn,
    togglePeek,
    fullOn,
    toggleFull,
    peeks,
    canPeek: liveEnabled && revealed < total,
  };
}

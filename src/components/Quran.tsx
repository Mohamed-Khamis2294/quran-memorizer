import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BeatLoader } from "react-spinners";
import { HelpCircle, Sparkles, X } from "lucide-react";

import { getJuzStartPage, getPage, getPageOfAyah } from "../utils/http";
import { QuranReaders, surahNames } from "../utils/data";
import { toArabicDigits, wordViewAt } from "../utils/recitation";
import {
  TOTAL_PAGES,
  clampZoom,
  loadIntroSeen,
  loadMode,
  loadReadingSession,
  loadRecents,
  loadZoom,
  pushRecent,
  saveIntroSeen,
  saveMode,
  saveReadingSession,
  saveZoom,
  type ReaderMode,
  type RecentPage,
} from "../utils/storage";
import { addMistakes, type MistakeEntry } from "../utils/sessionLog";
import type { Chapter, MushafPage, PageWord } from "../utils/types";
import { useRecitationSession } from "../hooks/useRecitationSession";

import TopBar from "./TopBar";
import ModeBar from "./ModeBar";
import ListenBar from "./ListenBar";
import BottomBar from "./BottomBar";
import JumpSheet from "./JumpSheet";
import TafsirSheet from "./TafsirSheet";
import ThemeToggle from "./ThemeToggle";
import Instructions from "./Instructions";
import MushafPageView, { type WordView } from "./MushafPage";
import RecitationCheck from "./RecitationCheck";

const ZOOM_MIN = 0.5;
const ZOOM_MAX = 2.2;
const ZOOM_STEP = 0.05;

function getAudioUrl(surah: number, ayah: number, folder: string) {
  const s = surah.toString().padStart(3, "0");
  const a = ayah.toString().padStart(3, "0");
  return `https://www.everyayah.com/data/${folder}/${s}${a}.mp3`;
}

const Quran = () => {
  const initial = useMemo(() => loadReadingSession(), []);

  const [pageNumber, setPageNumber] = useState(initial.page);
  const [targetKey, setTargetKey] = useState(initial.verseKey);


  const [data, setData] = useState<MushafPage | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [reloadKey, setReloadKey] = useState(0);

  const [zoom, setZoom] = useState(loadZoom);
  const [fontPx, setFontPx] = useState(20);
  const [reader, setReader] = useState(1);
  const [mode, setMode] = useState<ReaderMode>(loadMode);
  const [recents, setRecents] = useState<RecentPage[]>(loadRecents);
  const [highlightWordId, setHighlightWordId] = useState<number | null>(null);
  const [log, setLog] = useState<MistakeEntry[]>([]);

  const [jumpOpen, setJumpOpen] = useState(false);
  const [jumpFocus, setJumpFocus] = useState<"page" | "surah">("page");
  const [tafsirKey, setTafsirKey] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [pendingVerseKey, setPendingVerseKey] = useState<string | null>(null);
  // سطر تعريفي لأول زيارة: يقول في سطر واحد ما تفعله الصفحة وكيف تبدأ.
  const [introSeen, setIntroSeen] = useState(loadIntroSeen);
  const [helpOpen, setHelpOpen] = useState(false);
  // الآية التي يسمّعها القارئ الآن. لا شيء مختار في البداية، وكل مغادرة
  // للصفحة أو عودة إليها تُرجعها إلى لا شيء: الصفحة تبدأ فاضية.
  const [reciteKey, setReciteKey] = useState<string | null>(null);
  /** تجاوز حدّ الصفحة بالتنقل: أي آية تُختار في الصفحة الجديدة (أول/آخر آية). */
  const selectOnPage = useRef<"first" | "last" | null>(null);
  /** آخر صفحة جُهّزت آيتها، حتى لا نُعيد التهيئة مع كل رسم. */
  const initialisedPage = useRef<number | null>(null);

  const verses = data?.verses ?? [];
  const verseByKey = useMemo(() => new Map(verses.map((verse) => [verse.key, verse])), [verses]);

  const targetIndex = useMemo(() => {
    const found = verses.findIndex((verse) => verse.key === targetKey);
    return found >= 0 ? found : 0;
  }, [verses, targetKey]);

  const targetVerse = verses[targetIndex] ?? null;

  // آية التسميع: مشتقة من آيات الصفحة المعروضة، فإذا غادرتها لم تعد آية مختارة.
  const reciteVerse = useMemo(
    () => (reciteKey ? (verses.find((verse) => verse.key === reciteKey) ?? null) : null),
    [verses, reciteKey],
  );
  const reciteText = useMemo(
    () => (reciteVerse ? reciteVerse.words.map((word) => word.text).join(" ") : ""),
    [reciteVerse],
  );
  const reciteIndex = useMemo(
    () => (reciteVerse ? verses.findIndex((verse) => verse.key === reciteVerse.key) : -1),
    [verses, reciteVerse],
  );

  /** اختيار آية: تصبح آية التسميع وموضع القراءة معًا. */
  const selectVerse = useCallback((verseKey: string) => {
    setHighlightWordId(null);
    setTargetKey(verseKey);
    setReciteKey(verseKey);
  }, []);

  /**
   * الانتقال للآية التالية بفعل القارئ (زر أو ضغطة)، أو لأول آية في الصفحة
   * التالية. لا انتقال تلقائي: التسميع لآية واحدة، والقارئ هو من ينتقل.
   */
  const advanceVerse = useCallback(() => {
    if (!verses.length) return;
    const from = reciteIndex >= 0 ? reciteIndex : targetIndex;
    if (from < verses.length - 1) {
      selectVerse(verses[from + 1].key);
      return;
    }
    if (pageNumber < TOTAL_PAGES) {
      setPendingVerseKey(null);
      setHighlightWordId(null);
      selectOnPage.current = "first";
      setPageNumber((current) => Math.min(TOTAL_PAGES, current + 1));
    }
  }, [pageNumber, reciteIndex, selectVerse, targetIndex, verses]);

  const session = useRecitationSession(reciteText, reciteVerse?.key ?? "none");
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const surahName = targetVerse ? (surahNames[targetVerse.surahNumber - 1]?.name ?? "") : "";

  /* ---------------------------------------------------------------- الصفحة */

  useEffect(() => {
    let cancelled = false;
    setStatus("loading");

    getPage(pageNumber)
      .then((page) => {
        if (cancelled) return;
        setData(page);
        setStatus("ready");
      })
      .catch((error) => {
        console.error(error);
        if (!cancelled) setStatus("error");
      });

    return () => {
      cancelled = true;
    };
  }, [pageNumber, reloadKey]);

  /**
   * اختيار الآية عند وصول صفحة:
   * - انتقال إلى آية محددة (بحث أو سورة): تُختار هي.
   * - تجاوز حدّ الصفحة بزر «الآية التالية/السابقة»: تُختار أول/آخر آية فيها.
   * - أي وصول آخر (قلب صفحة، عودة لصفحة، أول تحميل): لا شيء مختار، صفحة فاضية.
   */
  useEffect(() => {
    if (!data) return;
    if (pendingVerseKey && data.verses.some((verse) => verse.key === pendingVerseKey)) {
      // الصفحة تُعتبر مُهيّأة هنا أيضًا، وإلا عادت الدورة التالية فمسحت الاختيار
      // لأنها رأت صفحة لم تُهيّأ بعد.
      initialisedPage.current = data.number;
      const verse = data.verses.find((item) => item.key === pendingVerseKey) ?? null;
      setTargetKey(pendingVerseKey);
      setReciteKey(pendingVerseKey);
      setPendingVerseKey(null);
      // نُبرز أول كلمة من الآية المطلوبة فورًا: قد تكون في آخر الصفحة بعد
      // نهاية السورة السابقة، فلا يظن القارئ أن الانتقال أخطأ الصفحة.
      if (verse && data.verses[0]?.key !== verse.key) {
        setHighlightWordId(verse.words[0]?.id ?? null);
      }
      return;
    }

    if (initialisedPage.current !== data.number) {
      initialisedPage.current = data.number;
      const boundary = selectOnPage.current;
      selectOnPage.current = null;
      if (boundary) {
        const edge = boundary === "first" ? data.verses[0] : data.verses[data.verses.length - 1];
        setTargetKey(edge?.key ?? "");
        setReciteKey(edge?.key ?? null);
        return;
      }
      setTargetKey(data.verses[0]?.key ?? "");
      setReciteKey(null);
      return;
    }

    if (targetKey && data.verses.some((verse) => verse.key === targetKey)) return;
    setTargetKey(data.verses[0]?.key ?? "");
  }, [data, pendingVerseKey, targetKey]);

  // آخر ما قرأت: تُسجّل كل صفحة تُفتح، ومعها اسم سورتها.
  useEffect(() => {
    if (!data || status !== "ready") return;
    const name = data.surahStart?.name ?? surahNames[(data.verses[0]?.surahNumber ?? 1) - 1]?.name ?? "";
    setRecents(pushRecent(data.number, name || `صفحة ${data.number}`));
  }, [data, status]);

  /* ------------------------------------------------------------ التسميع */

  const handledResult = useRef<object | null>(null);

  useEffect(() => {
    const result = session.lastResult;
    const key = session.lastResultKey;
    if (!result || !key || handledResult.current === result) return;
    handledResult.current = result;

    const verse = verseByKey.get(key);
    if (!verse) return;

    setLog((previous) => addMistakes(previous, verse, result));
  }, [session.lastResult, session.lastResultKey, verseByKey]);

  /* -------------------------------------------------------------- الحفظ */

  // نحفظ الموضع فقط (الصفحة والآية)، ولا نحفظ أي علامات كلمات: العلامات
  // ملك الجلسة الحالية، فما يُقرأ اليوم لا يظهر أحمر أو أخضر غدًا.
  const saveSnapshot = useCallback(() => {
    saveReadingSession({ page: pageNumber, verseKey: targetKey, words: {} });
  }, [pageNumber, targetKey]);

  const saveRef = useRef(saveSnapshot);
  saveRef.current = saveSnapshot;

  useEffect(() => {
    const onHide = () => saveRef.current();
    window.addEventListener("pagehide", onHide);
    return () => window.removeEventListener("pagehide", onHide);
  }, []);

  const lastSave = useRef(0);
  useEffect(() => {
    const now = Date.now();
    if (now - lastSave.current < 2000) return;
    lastSave.current = now;
    saveSnapshot();
  }, [saveSnapshot, session.revealed]);

  /* -------------------------------------------------------- حالة الكلمات */

  /** حالة كلمة واحدة على الصفحة: من التسميع الحيّ للآية الحالية، أو مما حُفظ. */
  function statusOf(word: PageWord): WordView {
    if (word.kind === "end") {
      // رقم الآية يظل ظاهرًا دائمًا: المخفي هو الكلمات وحدها، فيعرف القارئ
      // أين تنتهي الآية قبل أن يتلوها.
      return "end";
    }

    if (!reciteVerse || word.verseKey !== reciteVerse.key) {
      // الآيات الأخرى لا تُلوَّن أبدًا: التسميع للآية المختارة وحدها، ولا يُرسم
      // خارجها شيء. (ما قبلها يُقرأ عاديًا، وما بعدها مخفي، في المصحف.)
      return null;
    }

    // الكشف الحيّ متوقف: الصفحة تُعرض كلها عادية، ولا داعي لأي تلوين.
    if (!session.liveEnabled) return null;

    // عدد الكلمات المكشوفة يشمل ما كشفته التلاوة وما كشفته يدويًا
    // («أظهر الكلمة» و«الآية كاملة»).
    //
    // فرق جوهري: داخل مدى التلاوة تُعرض الكلمة بحالتها كما سُمعت، فالكلمة التي
    // لم تُقل بعد تبقى فجوةً منقّطة لا نصًّا. وأما ما كشفته يدويًا فيُعرض نصًّا
    // عاديًا. بلا هذا الفرق كانت أي كلمة يضعها المتعرّف في آخر الآية تُظهر
    // كل ما قبلها نصًّا كاملًا وإن لم يكن القارئ قد تلاه.
    return wordViewAt(
      word.position - 1,
      session.words,
      session.result ? session.total : session.liveRevealed,
      session.manualRevealed,
    );
  }

  // شريط التقدم يقيس الآية الحالية وحدها، ويعدّ ما وُضع فعلًا (أو ما كُشف
  // يدويًا)، فلا يكتمل الشريط بفجوات لم تُقل.
  const progress = session.total
    ? Math.round((Math.min(session.total, Math.max(session.recognised, session.manualRevealed)) / session.total) * 100)
    : 0;

  /* ------------------------------------------------------------ التنقل */

  const goToPage = useCallback((next: number) => {
    const target = Math.min(TOTAL_PAGES, Math.max(1, next));
    setHighlightWordId(null);
    // صفحة جديدة أو عودة لصفحة: لا آية مختارة ولا كلمة مكشوفة.
    selectOnPage.current = null;
    setReciteKey(null);
    setPageNumber((current) => (current === target ? current : target));
    setJumpOpen(false);
  }, []);

  const handleNext = () => advanceVerse();

  const dismissIntro = () => {
    setIntroSeen(true);
    saveIntroSeen();
  };

  /** يبدأ تسميعًا للآية المختارة من جديد: كلماتها تُمسح وتُخفى قبل الاستماع. */
  const startRecitation = () => {
    if (!reciteVerse) return;
    if (!introSeen) dismissIntro();
    session.start();
  };

  /** الانتقال لسورة: صفحة أول آية فيها من نفس مصدر ترقيم الصفحات، والآية نفسها هدفًا. */
  const handleGoSurah = async (chapter: Chapter) => {
    try {
      const page = await getPageOfAyah(chapter.id, 1);
      setPendingVerseKey(`${chapter.id}:1`);
      setJumpOpen(false);
      setPageNumber(page);
    } catch {
      goToPage(chapter.firstPage);
    }
  };

  const handleJuz = async (juzNumber: number) => {
    if (!juzNumber) return;
    try {
      const page = await getJuzStartPage(juzNumber);
      goToPage(page);
    } catch {
      /* نبقى في الصفحة الحالية */
    }
  };

  const changeZoom = (delta: number) => {
    setZoom((previous) => {
      const next = clampZoom(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, previous + delta)));
      saveZoom(next);
      return next;
    });
  };

  const focusWord = (wordIndex: number) => {
    const word = targetVerse?.words[wordIndex];
    if (word) setHighlightWordId(word.id);
  };

  const focusMistake = (entry: MistakeEntry) => {
    if (entry.wordId) setHighlightWordId(entry.wordId);
  };

  useEffect(() => {
    if (highlightWordId === null) return;
    const element = document.querySelector(`[data-word-id="${highlightWordId}"]`);
    element?.scrollIntoView({ block: "center", behavior: "smooth" });
    const timer = window.setTimeout(() => setHighlightWordId(null), 2600);
    return () => window.clearTimeout(timer);
  }, [highlightWordId]);

  /* ------------------------------------------------------------ الاستماع */

  const folder = QuranReaders[reader - 1]?.folder ?? QuranReaders[0].folder;
  const audioUrl = targetVerse ? getAudioUrl(targetVerse.surahNumber, targetVerse.ayahNumber, folder) : "";

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!playing) {
      audio.pause();
      return;
    }
    if (!audioUrl) return;
    if (!audio.src.endsWith(audioUrl)) audio.src = audioUrl;
    void audio.play().catch(() => setPlaying(false));
  }, [audioUrl, playing]);

  // انتهاء ملف الآية: يتوقف التشغيل ولا ينتقل إلى غيرها.
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const onEnded = () => setPlaying(false);
    audio.addEventListener("ended", onEnded);
    return () => audio.removeEventListener("ended", onEnded);
  }, []);

  /**
   * وضع الاستماع: الضغط على آية يشغّلها وحدها من أولها. إن كانت هي نفسها
   * الشغّالة الآن تُعاد من البداية، وإن كانت غيرها تُبدّل وتُشغّل. الآية
   * تُشغّل حتى لو كان التشغيل موقوفًا قبلها.
   */
  const playVerse = useCallback(
    (verseKey: string) => {
      const verse = verses.find((item) => item.key === verseKey);
      if (!verse) return;
      selectVerse(verseKey);
      const audio = audioRef.current;
      const url = getAudioUrl(verse.surahNumber, verse.ayahNumber, folder);
      if (audio && audio.src.endsWith(url)) {
        audio.currentTime = 0;
      }
      setPlaying(true);
    },
    [folder, selectVerse, verses],
  );

  /** ضغطة على كلمات آية: في الاستماع تُشغّلها، وفي التسميع تختارها للتسميع. */
  const handleSelectVerse = useCallback(
    (verseKey: string) => {
      if (mode === "listen") playVerse(verseKey);
      else selectVerse(verseKey);
    },
    [mode, playVerse, selectVerse],
  );

  const changeMode = (next: ReaderMode) => {
    setMode(next);
    saveMode(next);
    if (next === "listen") {
      session.stop();
    } else {
      setPlaying(false);
      // التسميع يبدأ دائمًا والصفحة فاضية: الآية اللي كان بيسمعها مش هي اللي
      // هيسمّعها إلا لو اختارها بنفسه.
      setReciteKey(null);
    }
  };

  /* ------------------------------------------------------------ التسميع */

  const micLabel = session.listening
    ? "أوقف"
    : session.result
      ? "أعد التسميع"
      : "سمّع";

  const handleMic = () => {
    if (session.listening) session.stop();
    else startRecitation();
  };

  const tafsirVerse = tafsirKey ? verseByKey.get(tafsirKey) ?? null : null;
  const tafsirText = tafsirVerse ? tafsirVerse.words.map((word) => word.text).join(" ") : "";

  return (
    <>
      <TopBar
        surahName={surahName.replace(/^سُورَةُ\s*/, "")}
        page={pageNumber}
        fontPx={fontPx}
        onOpenJump={(focus) => {
          setJumpFocus(focus);
          setJumpOpen(true);
        }}
        onFont={(delta) => changeZoom(delta * ZOOM_STEP)}
      />

      <main className="mx-auto w-full max-w-[36rem] px-3 pb-44 pt-[4.25rem] sm:px-6">
        {/* المظهر والتعليمات ظاهرة فوق الصفحة بجانب مبدّل الوضع، لا داخل قائمة. */}
        <div className="mb-2 flex items-center gap-1.5">
          <div className="min-w-0 flex-1">
            <ModeBar mode={mode} onChange={changeMode} />
          </div>
          <ThemeToggle />
          <Instructions />
        </div>

        {mode === "listen" && (
          <ListenBar
            reader={reader}
            onReader={setReader}
            playing={playing}
            onToggle={() => setPlaying((value) => !value)}
            onPrev={() => {
              if (targetIndex > 0) selectVerse(verses[targetIndex - 1].key);
              else if (pageNumber > 1) setPageNumber(pageNumber - 1);
            }}
            onNext={advanceVerse}
            verseLabel={`${toArabicDigits(targetVerse?.ayahNumber ?? 1)} من ${toArabicDigits(verses.length)}`}
          />
        )}

        {status === "ready" && !introSeen && mode === "tashih" && (
          <div className="mb-2 flex items-start gap-2 rounded-2xl border border-emerald-700/25 bg-emerald-50/90 px-3 py-2 text-[12.5px] leading-5 text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-950/40 dark:text-emerald-100">
            <Sparkles size={15} className="mt-0.5 shrink-0 text-emerald-700 dark:text-emerald-400" />
            <p className="min-w-0 flex-1">
              الكلمات مخفية. اضغط <b>سمّع</b> واتلُ الآية: كل كلمة تنطقها صحيحة تظهر في مكانها، والخطأ يصير أحمر.
            </p>
            <button
              type="button"
              onClick={() => setHelpOpen(true)}
              className="flex shrink-0 items-center gap-1 rounded-full border border-emerald-700/30 bg-white/70 px-2 py-0.5 text-[11.5px] font-semibold text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-900/40 dark:text-emerald-100"
            >
              <HelpCircle size={12} />
              كيف يعمل؟
            </button>
            <button
              type="button"
              onClick={dismissIntro}
              aria-label="إغلاق التعريف"
              className="shrink-0 rounded-full p-1 text-emerald-800/70 dark:text-emerald-200/70"
            >
              <X size={13} />
            </button>
          </div>
        )}

        {status === "ready" && mode === "tashih" && (
          <div className="mb-2 flex items-stretch gap-2">
            <p className="min-w-0 flex-1 rounded-xl border border-stone-200/80 bg-white/70 px-3 py-1.5 text-[12px] leading-5 text-stone-600 dark:border-stone-700/70 dark:bg-[#151a18]/70 dark:text-stone-300">
              {session.listening ? (
                <>
                  <span className="ml-1 inline-block h-2 w-2 animate-pulse rounded-full bg-red-600 align-middle" />
                  يسمع الآن — اتلُ الآية، ولو وقفت على كلمة اضغط «الآية التالية» تحت.
                </>
              ) : reciteVerse ? (
                <>
                  الآية <b className="text-emerald-800 dark:text-emerald-300">{toArabicDigits(reciteVerse.ayahNumber)}</b> هي التي تسمّعها: اضغط <b className="text-emerald-800 dark:text-emerald-300">سمّع</b> واتلُها. ما قبلها ظاهر، وما بعدها مخفي.
                </>
              ) : (
                <>
                  الصفحة فاضية. اضغط كلمات الآية التي تريد تسميعها، أو اضغط <b className="text-emerald-800 dark:text-emerald-300">رقم الآية</b> للتفسير والاستماع.
                </>
              )}
            </p>
            <button
              type="button"
              onClick={session.toggleLive}
              aria-pressed={session.liveEnabled}
              title={
                session.liveEnabled
                  ? "الكشف الحيّ مفعّل: الكلمات تظهر مع تلاوتك"
                  : "الكشف الحيّ متوقف: أظهر الكلمة بيدك من الشريط السفلي"
              }
              className={`flex shrink-0 items-center gap-1 self-stretch rounded-xl border px-2.5 text-[11.5px] font-semibold leading-4 transition ${
                session.liveEnabled
                  ? "border-emerald-600/50 bg-emerald-50 text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-950/40 dark:text-emerald-200"
                  : "border-stone-300 text-stone-600 hover:bg-stone-100 dark:border-stone-600 dark:text-stone-300 dark:hover:bg-stone-800"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${session.liveEnabled ? "bg-emerald-600 dark:bg-emerald-400" : "bg-stone-400"}`}
              />
              الكشف الحيّ
            </button>
          </div>
        )}

        {status === "loading" && (
          <div className="flex h-72 items-center justify-center rounded-2xl border border-stone-200 bg-white/60 dark:border-stone-800 dark:bg-[#151a18]/60">
            <BeatLoader color="#047857" />
          </div>
        )}

        {status === "error" && (
          <div className="space-y-3 rounded-2xl border border-red-200 bg-red-50 p-6 text-center dark:border-red-900/60 dark:bg-red-950/30">
            <p className="text-red-700 dark:text-red-300">
              تعذّر تحميل الصفحة. تحقق من الاتصال بالإنترنت ثم أعد المحاولة.
            </p>
            <button
              type="button"
              onClick={() => setReloadKey((key) => key + 1)}
              className="rounded-full bg-red-600 px-4 py-1.5 text-sm text-white transition hover:bg-red-700"
            >
              إعادة المحاولة
            </button>
          </div>
        )}

        {status === "ready" && data && (
          <MushafPageView
            page={data}
            statusOf={statusOf}
            plain={mode === "listen" || !session.liveEnabled}
            zoom={zoom}
            highlightWordId={highlightWordId}
            activeVerseKey={
              // في الاستماع العلامة على الآية التي تسمعها الآن (تتبع زر السابق والتالي)،
              // وفي التسميع على الآية المختارة وحدها، وتغيب حين لا شيء مختار.
              mode === "listen" ? (targetVerse?.key ?? null) : (reciteVerse?.key ?? null)
            }
            onAyahTap={(verseKey) => setTafsirKey(verseKey)}
            onSelectVerse={handleSelectVerse}
            onFontSize={setFontPx}
          />
        )}

        {status === "ready" && mode === "tashih" && reciteVerse && (
          <RecitationCheck
            session={session}
            nextLabel={reciteIndex < verses.length - 1 ? "الآية التالية" : null}
            onNext={handleNext}
            onRetry={startRecitation}
            log={log}
            onFocusWord={focusWord}
            onFocusMistake={focusMistake}
            onClearLog={() => setLog([])}
          />
        )}
      </main>

      <audio ref={audioRef} preload="none" className="hidden" />

      <BottomBar
        mode={mode}
        page={pageNumber}
        totalPages={TOTAL_PAGES}
        juz={data?.juz ?? null}
        progress={progress}
        verseLabel={
          targetVerse
            ? `${surahName.replace(/^سُورَةُ\s*/, "")} ${toArabicDigits(targetVerse.ayahNumber)}`
            : ""
        }
        onPrev={() => {
          if (mode === "tashih") {
            const from = reciteIndex >= 0 ? reciteIndex : targetIndex;
            if (from > 0) {
              selectVerse(verses[from - 1].key);
              return;
            }
            if (pageNumber > 1) {
              setHighlightWordId(null);
              selectOnPage.current = "last";
              setPageNumber(pageNumber - 1);
            }
            return;
          }
          goToPage(pageNumber - 1);
        }}
        onNext={() => {
          if (mode === "tashih") {
            advanceVerse();
            return;
          }
          goToPage(pageNumber + 1);
        }}
        prevLabel={mode === "tashih" ? "الآية السابقة" : "السابقة"}
        nextLabel={mode === "tashih" ? "الآية التالية" : "التالية"}
        canPrev={mode === "tashih" ? true : pageNumber > 1}
        canNext={mode === "tashih" ? true : pageNumber < TOTAL_PAGES}
        micLabel={micLabel}
        listening={session.listening}
        canRecognize={session.canRecognize && Boolean(reciteVerse)}
        micTitle={session.canRecognize ? "اختر آية أولًا: اضغط على كلماتها في الصفحة" : undefined}
        onMic={handleMic}
        peekOn={session.peekOn}
        onPeek={session.togglePeek}
        fullOn={session.fullOn}
        onFull={session.toggleFull}
        revealDisabled={!reciteVerse}
      />

      <JumpSheet
        open={jumpOpen}
        focus={jumpFocus}
        currentPage={pageNumber}
        recents={recents}
        onClose={() => setJumpOpen(false)}
        onGoPage={goToPage}
        onGoSurah={(chapter) => void handleGoSurah(chapter)}
        onGoJuz={(juz) => void handleJuz(juz)}
      />

      <Instructions open={helpOpen} onClose={() => setHelpOpen(false)} />

      <TafsirSheet
        open={tafsirKey !== null}
        surahNumber={tafsirVerse?.surahNumber ?? 1}
        ayahNumber={tafsirVerse?.ayahNumber ?? 1}
        ayahText={tafsirText}
        onClose={() => setTafsirKey(null)}
        onPlay={() => {
          if (tafsirVerse) {
            setTargetKey(tafsirVerse.key);
            setPlaying(true);
            setMode("listen");
            saveMode("listen");
          }
          setTafsirKey(null);
        }}
        onMakeCurrent={() => {
          if (tafsirVerse) setTargetKey(tafsirVerse.key);
          setTafsirKey(null);
        }}
      />
    </>
  );
};

export default Quran;

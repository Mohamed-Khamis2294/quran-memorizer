import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { MushafPage, PageWord, SurahStart } from "../utils/types";
import { toArabicDigits, type WordStatus } from "../utils/recitation";

/** ما يُعرض للكلمة: حالة من التسميع، أو علامة نهاية آية، أو "نظرة" (كشف يدوي بلا تسميع)، أو لا شيء (مخفية). */
export type WordView = WordStatus | "end" | "peek" | null;

interface MushafPageViewProps {
  page: MushafPage;
  statusOf: (word: PageWord) => WordView;
  /** وضع القراءة العادية: كل الكلمات ظاهرة بلا ألوان تسميع. */
  plain: boolean;
  zoom: number;
  highlightWordId: number | null;
  /**
   * الآية التي يسمّعها القارئ الآن، أو null قبل أن يختار آية.
   * الآيات التي قبلها تُقرأ كلماتٍ عادية، وهي وحدها تكشف كلماتها مع التلاوة،
   * وما بعدها يبقى مخفيًا. وبلا اختيار تبقى الصفحة كلها بلا حبر.
   */
  activeVerseKey: string | null;
  onAyahTap: (verseKey: string, surahNumber: number, ayahNumber: number) => void;
  /** الضغط على كلمات آية يجعلها آية البدء للتسميع والاستماع. */
  onSelectVerse: (verseKey: string) => void;
  onFontSize: (px: number) => void;
}

const VIEW_CLASS: Record<Exclude<WordView, null>, string> = {
  ok: "text-emerald-800 dark:text-emerald-300",
  close:
    "text-amber-700 underline decoration-amber-500/70 decoration-dotted decoration-2 underline-offset-[6px] dark:text-amber-300 dark:decoration-amber-400/70",
  tashkeel:
    "text-emerald-700/80 underline decoration-emerald-500/50 decoration-dotted decoration-2 underline-offset-[6px] dark:text-emerald-300/80",
  bad: "rounded bg-red-100 text-red-700 underline decoration-red-500 decoration-wavy decoration-2 underline-offset-[6px] dark:bg-red-950/70 dark:text-red-300 dark:decoration-red-400",
  missing:
    "text-transparent underline decoration-red-400/80 decoration-dashed decoration-2 underline-offset-[0.18em] dark:decoration-red-500/70",
  end: "text-amber-700 dark:text-amber-400",
  peek: "text-stone-800 underline decoration-stone-400/60 decoration-dotted decoration-1 underline-offset-[6px] dark:text-amber-50 dark:decoration-stone-500/60",
};

/**
 * الكلمة قبل أن تُتلى: النص نفسه لكنه شفاف، فيبقى موضعه وعرضه كما هو
 * ولا تقفز الصفحة عند الكشف. الخط المنقّط وحده يشير إلى وجود كلمة.
 */
const HIDDEN_CLASS =
  "text-transparent underline decoration-dotted decoration-2 underline-offset-[0.28em] decoration-stone-400/45 dark:decoration-stone-500/40";

const PLAIN_CLASS = "text-stone-900 dark:text-amber-50";
const HIGHLIGHT_CLASS = "outline outline-2 outline-offset-2 outline-amber-500 rounded";

const BASE_FONT_SIZE = 20;
const MIN_FONT_SIZE = 10;
const MAX_FONT_SIZE = 34;

/** اسم السورة وبسملتها، كما يُطبعان في المصحف: سطر عنوان ثم بسملة. */
const SurahHeader = ({ start, basmala }: { start: SurahStart; basmala: boolean }) => (
  <div className="my-1 text-center text-amber-900 dark:text-amber-200">
    <div className="font-quran rounded-lg border-y border-amber-700/30 py-[0.1em] text-[0.85em] leading-[1.9] dark:border-amber-300/25">
      {start.name}
    </div>
    {basmala && (
      <p className="font-quran mt-[0.15em] text-[0.9em] leading-[1.9]">
        بِسْمِ ٱللَّهِ ٱلرَّحْمَـٰنِ ٱلرَّحِيمِ
      </p>
    )}
  </div>
);

/**
 * صفحة مصحف كاملة: كلمات مجمّعة في أسطرها المطبوعة، مبرَّرة من اليمين لليسار.
 *
 * الحجم الأساسي يُحسب ليتّسع أطول سطر داخل عرض الصفحة فقط (لا ارتفاع الشاشة)،
 * فيبقى النص بحجم مقروء وتمتد الصفحة رأسياً بالتمرير بدل أن تصغر كلها لتدخل
 * في شاشة واحدة. زر التكبير/التصغير يضرب هذا الحجم، فمن أراد الصفحة كاملة
 * على شاشته صغّر، ومن أراد خطًا أكبر كبّر.
 */
const MushafPageView = ({
  page,
  statusOf,
  plain,
  zoom,
  highlightWordId,
  activeVerseKey,
  onAyahTap,
  onSelectVerse,
  onFontSize,
}: MushafPageViewProps) => {
  const wrapRef = useRef<HTMLDivElement>(null);
  const linesRef = useRef<HTMLDivElement>(null);
  const [fitSize, setFitSize] = useState(BASE_FONT_SIZE);

  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    const lines = linesRef.current;
    if (!wrap || !lines) return;

    let frame = 0;

    const measure = () => {
      const width = lines.clientWidth;
      // نقيس أسطر المصحف وحدها، لا عناوين السور التي تُرسم بينها.
      const items = Array.from(lines.querySelectorAll<HTMLElement>(".mushaf-line"));
      if (!width || !items.length) return;

      const previousSize = wrap.style.fontSize;
      const previousWrap = lines.style.whiteSpace;

      // قياس واحد: نرسم الأسطر بعرض خط كبير جدًا، فنسبة العرض المتاح إلى أوسع
      // سطر تعطي الحجم الذي يتّسع فيه السطر كاملًا بلا التفاف.
      lines.style.whiteSpace = "nowrap";
      wrap.style.fontSize = "100px";
      let widest = 0;
      for (const item of items) {
        if (item.scrollWidth > widest) widest = item.scrollWidth;
      }
      wrap.style.fontSize = previousSize;
      lines.style.whiteSpace = previousWrap;

      if (!widest) return;
      let best = Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, (100 * width) / widest));

      // التقدير النسبي قد يترك سطرًا يتجاوز العرض بكسر بكسل فيلتف آخره؛
      // ننزل قليلًا حتى يتّسع أوسع سطر فعلًا.
      lines.style.whiteSpace = "nowrap";
      for (let step = 0; step < 80 && best > MIN_FONT_SIZE; step += 1) {
        wrap.style.fontSize = `${best}px`;
        const overflow = items.some((item) => item.scrollWidth > width);
        if (!overflow) break;
        best -= 0.4;
      }
      wrap.style.fontSize = previousSize;
      lines.style.whiteSpace = previousWrap;

      setFitSize(Math.floor(best * 10) / 10);
    };

    measure();

    // الخط يُحمَّل بعد أول قياس، وعرض السطر يتغير معه؛ نعيد القياس عند جاهزيته.
    let cancelled = false;
    const remeasure = () => {
      if (!cancelled) measure();
    };
    void document.fonts?.ready.then(remeasure);
    document.fonts?.addEventListener?.("loadingdone", remeasure);

    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    });
    observer.observe(wrap);

    return () => {
      cancelled = true;
      document.fonts?.removeEventListener?.("loadingdone", remeasure);
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [page]);

  const fontSize = Math.max(MIN_FONT_SIZE, Math.floor(fitSize * zoom));
  const headerLines = page.surahStart ? page.firstLine - 1 : 0;

  // ترتيب الآيات في هذه الصفحة: كل آية تعرف موقعها، فنعرف أي الكلمات قبل
  // الآية المختارة (تُقرأ عاديًا) وأيها بعدها (تبقى مخفية).
  const verseOrder = new Map(page.verses.map((verse, index) => [verse.key, index]));
  const activeIndex = activeVerseKey ? (verseOrder.get(activeVerseKey) ?? -1) : -1;

  useEffect(() => {
    onFontSize(fontSize);
  }, [fontSize, onFontSize]);

  return (
    <div
      ref={wrapRef}
      className="relative mx-auto w-full max-w-[36rem] rounded-[1.6rem] border border-stone-300/80 bg-[#fcf8ee] px-3 py-4 shadow-[0_1px_0_rgba(255,255,255,0.9)_inset,0_20px_45px_-30px_rgba(60,40,10,0.45)] sm:px-7 sm:py-5 dark:border-stone-700/70 dark:bg-[#141a18] dark:shadow-none"
      style={{ fontSize: `${fontSize}px` }}
    >
      <div className="pointer-events-none absolute inset-2 rounded-[1.2rem] ring-1 ring-amber-800/10 dark:ring-amber-300/10" />

      <div className="relative">
        {page.surahStart && (
          <SurahHeader start={page.surahStart} basmala={headerLines > 1 && page.surahStart.basmala} />
        )}

        <div
          ref={linesRef}
          className="font-quran text-stone-900 dark:text-amber-50"
          style={{ lineHeight: 2.1 }}
        >
          {page.lines.map((line) => {
            return (
            <div key={line.number}>
              {/* سورة تبدأ في منتصف الصفحة: اسمها وبسملتها في موضعهما لا فوق الصفحة */}
              {line.surahStart && <SurahHeader start={line.surahStart} basmala={line.surahStart.basmala} />}
            <div
              className="mushaf-line"
              style={{
                // السطر يبدأ من اليمين كما في المصحف المطبوع. لا نبرّر السطر:
                // آيات قصيرة كالفاتحة تتمدد كلماتها على عرض الشاشة إن برّرناها.
                textAlign: "right",
              }}
            >
              {line.words.map((word) => {
                const view: WordView = plain ? null : statusOf(word);
                const isHighlighted = highlightWordId !== null && word.id === highlightWordId;
                const isActive = activeIndex >= 0 && word.verseKey === activeVerseKey;
                // آية سابقة للآية المختارة: كلماتها تُقرأ عادية كما في المصحف.
                const verseIndex = verseOrder.get(word.verseKey);
                const isBefore =
                  activeIndex >= 0 && verseIndex !== undefined && verseIndex < activeIndex;

                if (word.kind === "end") {
                  return (
                    <span key={word.id} className="mx-[0.08em] inline-block align-middle">
                      <button
                        type="button"
                        onClick={() => onAyahTap(word.verseKey, word.surahNumber, word.ayahNumber)}
                        title={`الآية ${toArabicDigits(word.ayahNumber)} — التفسير والاستماع`}
                        className={`font-quran inline-flex items-center justify-center rounded-full border px-[0.3em] text-[0.58em] leading-[1.7] transition-colors ${
                          isActive
                            ? "border-emerald-700 bg-emerald-700 text-white dark:border-emerald-500 dark:bg-emerald-600"
                            : "border-amber-700/50 text-amber-800 hover:bg-amber-100 dark:border-amber-300/40 dark:text-amber-300 dark:hover:bg-amber-300/10"
                        } ${isHighlighted ? HIGHLIGHT_CLASS : ""}`}
                      >
                        {word.text}
                      </button>{" "}
                    </span>
                  );
                }

                const className = plain
                  ? PLAIN_CLASS
                  : view
                    ? VIEW_CLASS[view]
                    : isBefore
                      ? PLAIN_CLASS
                      : HIDDEN_CLASS;

                // الكلمة تُرسم نصًّا واحدًا كما هو من المصحف، بلا تقسيم ولا
                // عناصر inline-block داخلية: التقسيم كان يفصل الحركات وعلامات
                // الوقف عن حروفها فتنفصل عن الكلمة وتطفو فوق السطر عند الكشف.
                // التلوين والكشف يغيّران اللون والزخرفة فقط، فلا يتغيّر
                // موضع الكلمة ولا مقاسها ولا لفّ السطر.
                return (
                  <span
                    key={word.id}
                    onClick={() => onSelectVerse(word.verseKey)}
                    title={isActive ? "آية البدء الآن" : "اجعلها آية البدء"}
                    className={`inline cursor-pointer transition-colors hover:bg-amber-500/10 dark:hover:bg-amber-300/10`}
                    data-word-id={word.id}
                  >
                    <span className={`${className} ${isHighlighted ? HIGHLIGHT_CLASS : ""}`}>{word.text}</span>{" "}
                  </span>
                );
              })}
            </div>
            </div>
            );
          })}
        </div>
      </div>

    </div>
  );
};

export default MushafPageView;

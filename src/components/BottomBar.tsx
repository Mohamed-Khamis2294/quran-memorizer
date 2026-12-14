import { ChevronLeft, ChevronRight, Eye, EyeOff, Mic, Square } from "lucide-react";

import { toArabicDigits } from "../utils/recitation";
import type { ReaderMode } from "../utils/storage";

interface BottomBarProps {
  mode: ReaderMode;
  page: number;
  totalPages: number;
  /** رقم الجزء، يُعرض بجانب رقم الصفحة في الشريط. */
  juz?: number | null;
  progress: number;
  verseLabel: string;
  onPrev: () => void;
  onNext: () => void;
  /** عناوين أزرار التنقل: صفحة في وضع الاستماع، وآية في وضع التسميع. */
  prevLabel?: string;
  nextLabel?: string;
  canPrev?: boolean;
  canNext?: boolean;
  /* التسميع */
  micLabel: string;
  listening: boolean;
  canRecognize: boolean;
  /** سبب تعطيل زر التسميع حين يكون معطّلًا (المتصفح أو عدم اختيار آية). */
  micTitle?: string;
  onMic: () => void;
  peekOn: boolean;
  onPeek: () => void;
  fullOn: boolean;
  onFull: () => void;
  /** لا آية مختارة بعد: زرّا الكشف لا يجدان ما يكشفانه. */
  revealDisabled?: boolean;
}

/** شريط سفلي واحد: أفعال التسميع الثلاثة في وضع التسميع، والتنقل دائمًا. */
const BottomBar = ({
  mode,
  page,
  totalPages,
  juz,
  progress,
  verseLabel,
  onPrev,
  onNext,
  prevLabel = "السابقة",
  nextLabel = "التالية",
  canPrev,
  canNext,
  micLabel,
  listening,
  canRecognize,
  micTitle,
  onMic,
  peekOn,
  onPeek,
  fullOn,
  onFull,
  revealDisabled = false,
}: BottomBarProps) => {
  return (
    <div
      data-bottom-bar
      className="fixed inset-x-0 bottom-0 z-30 border-t border-stone-200 bg-[#faf8f3]/95 backdrop-blur dark:border-stone-800 dark:bg-[#0f1113]/95"
    >
      <div className="mx-auto w-full max-w-3xl px-2.5 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        {mode === "tashih" && (
          <div className="mb-2 flex items-center justify-center gap-1.5">
            <button
              type="button"
              onClick={onMic}
              disabled={!canRecognize}
              title={canRecognize ? undefined : (micTitle ?? "التعرّف على الكلام غير متاح في هذا المتصفح")}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-3 text-sm font-semibold text-white shadow-sm transition disabled:cursor-not-allowed disabled:opacity-40 ${
                listening ? "bg-red-600 hover:bg-red-700" : "bg-emerald-800 hover:bg-emerald-900 dark:bg-emerald-700"
              }`}
            >
              {listening ? (
                <>
                  <span className="h-2 w-2 animate-pulse rounded-full bg-white" />
                  <Square size={13} />
                </>
              ) : (
                <Mic size={15} />
              )}
              {micLabel}
            </button>

            <button
              type="button"
              onClick={onPeek}
              aria-pressed={peekOn}
              disabled={revealDisabled}
              title={revealDisabled ? "اختر آية من الصفحة أولًا" : undefined}
              className={`flex shrink-0 items-center justify-center gap-1 rounded-full border px-2.5 py-3 text-[12.5px] leading-4 transition disabled:cursor-not-allowed disabled:opacity-40 ${
                peekOn
                  ? "border-emerald-600/50 bg-emerald-50 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-950/40 dark:text-emerald-200"
                  : "border-stone-300 text-stone-700 hover:bg-stone-100 dark:border-stone-600 dark:text-stone-200 dark:hover:bg-stone-800"
              }`}
            >
              {peekOn ? <Eye size={14} /> : <EyeOff size={14} />}
              {peekOn ? "أخفِ الكلمة" : "أظهر الكلمة"}
            </button>

            <button
              type="button"
              onClick={onFull}
              aria-pressed={fullOn}
              disabled={revealDisabled}
              title={revealDisabled ? "اختر آية من الصفحة أولًا" : undefined}
              className={`shrink-0 rounded-full border px-2.5 py-3 text-[12.5px] leading-4 transition disabled:cursor-not-allowed disabled:opacity-40 ${
                fullOn
                  ? "border-emerald-600/50 bg-emerald-50 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-950/40 dark:text-emerald-200"
                  : "border-stone-300 text-stone-700 hover:bg-stone-100 dark:border-stone-600 dark:text-stone-200 dark:hover:bg-stone-800"
              }`}
            >
              {fullOn ? "أخفِ الآية" : "الآية كاملة"}
            </button>
          </div>
        )}

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onPrev}
            disabled={canPrev === undefined ? page <= 1 : !canPrev}
            className="flex min-h-10 shrink-0 items-center gap-0.5 rounded-full border border-stone-300 px-2 py-1.5 text-[11.5px] text-stone-700 transition hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-stone-600 dark:text-stone-200 dark:hover:bg-stone-800"
          >
            <ChevronRight size={14} />
            {prevLabel}
          </button>

          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-1.5 text-[11px] text-stone-500 dark:text-stone-400">
              <span className="min-w-0 truncate tabular-nums">
                {juz
                  ? `صفحة ${toArabicDigits(page)} · ج${toArabicDigits(juz)}`
                  : `صفحة ${toArabicDigits(page)} من ${toArabicDigits(totalPages)}`}
              </span>
              <span className="min-w-0 shrink-0 truncate">{verseLabel}</span>
            </div>
            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-stone-200 dark:bg-stone-700">
              <div
                className="h-full rounded-full bg-emerald-700 transition-all dark:bg-emerald-500"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>

          <button
            type="button"
            onClick={onNext}
            disabled={canNext === undefined ? page >= totalPages : !canNext}
            className="flex min-h-10 shrink-0 items-center gap-0.5 rounded-full bg-stone-900 px-2 py-1.5 text-[11.5px] text-white transition hover:bg-stone-800 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-stone-200 dark:text-stone-900"
          >
            {nextLabel}
            <ChevronLeft size={14} />
          </button>
        </div>
      </div>
    </div>
  );
};

export default BottomBar;

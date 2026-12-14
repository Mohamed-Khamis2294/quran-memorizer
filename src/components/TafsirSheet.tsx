import { useEffect, useState } from "react";
import { BookOpen, Play, X } from "lucide-react";

import { getTafsirAyah } from "../utils/http";
import { toArabicDigits } from "../utils/recitation";

interface TafsirSheetProps {
  open: boolean;
  surahNumber: number;
  ayahNumber: number;
  ayahText: string;
  onClose: () => void;
  onPlay: () => void;
  onMakeCurrent: () => void;
}

/**
 * تفسير آية واحدة: يُفتح بالضغط على رقم الآية في الصفحة.
 * ورقة من أسفل على الموبايل، ولوحة على الجانب على الشاشات الكبيرة.
 */
const TafsirSheet = ({
  open,
  surahNumber,
  ayahNumber,
  ayahText,
  onClose,
  onPlay,
  onMakeCurrent,
}: TafsirSheetProps) => {
  const [text, setText] = useState("");
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setState("loading");
    setText("");

    getTafsirAyah(surahNumber, ayahNumber)
      .then((value) => {
        if (cancelled) return;
        setText(value);
        setState("ready");
      })
      .catch(() => {
        if (!cancelled) setState("error");
      });

    return () => {
      cancelled = true;
    };
  }, [ayahNumber, open, surahNumber]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center lg:items-stretch lg:justify-start" role="dialog" aria-modal>
      <button type="button" aria-label="إغلاق" onClick={onClose} className="absolute inset-0 bg-stone-900/35 backdrop-blur-[1px]" />

      <div className="relative flex max-h-[80vh] w-full flex-col rounded-t-3xl border border-[var(--panel-line)] bg-[var(--panel)] shadow-2xl sm:max-w-lg sm:rounded-3xl lg:my-3 lg:ml-3 lg:max-h-[calc(100vh-1.5rem)] lg:w-[26rem] lg:rounded-3xl">
        <div className="flex items-center justify-between border-b border-[var(--panel-line)] px-4 py-2.5">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold text-stone-800 dark:text-stone-100">
            <BookOpen size={15} className="text-emerald-700 dark:text-emerald-400" />
            التفسير الميسر
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1 text-stone-500 transition hover:bg-[var(--panel-hover)] dark:text-stone-400"
          >
            <X size={16} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          <p className="font-quran text-right text-[19px] leading-[2] text-stone-900 dark:text-amber-50">
            {ayahText}
            <span className="mx-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full border border-emerald-700/60 text-[11px] text-emerald-800 dark:border-emerald-400/50 dark:text-emerald-300">
              {toArabicDigits(ayahNumber)}
            </span>
          </p>

          <div className="mt-3 border-t border-[var(--panel-line)] pt-3">
            {state === "loading" && <p className="text-[13px] text-stone-500 dark:text-stone-400">جاري تحميل التفسير…</p>}
            {state === "error" && (
              <p className="text-[13px] text-red-700 dark:text-red-300">تعذّر تحميل التفسير. تحقق من الاتصال.</p>
            )}
            {state === "ready" && (
              <p className="text-[14px] leading-[1.95] text-stone-800 dark:text-stone-200">{text}</p>
            )}
          </div>
        </div>

        <div className="flex gap-2 border-t border-[var(--panel-line)] px-3 py-2.5">
          <button
            type="button"
            onClick={onPlay}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[var(--panel-line)] bg-[var(--panel-inset)] py-2 text-[13px] text-stone-800 transition hover:bg-[var(--panel-hover)] dark:text-stone-100"
          >
            <Play size={13} />
            استماع للآية
          </button>
          <button
            type="button"
            onClick={onMakeCurrent}
            className="flex-1 rounded-xl border border-[var(--panel-line)] bg-[var(--panel-inset)] py-2 text-[13px] text-stone-800 transition hover:bg-[var(--panel-hover)] dark:text-stone-100"
          >
            اجعلها الآية الحالية
          </button>
        </div>
      </div>
    </div>
  );
};

export default TafsirSheet;

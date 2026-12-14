import { memo } from "react";
import { ChevronDown, Minus, Plus } from "lucide-react";

import { toArabicDigits } from "../utils/recitation";

interface TopBarProps {
  surahName: string;
  page: number;
  fontPx: number;
  onOpenJump: (focus: "page" | "surah") => void;
  onFont: (delta: number) => void;
}

/**
 * شريط علوي رفيع (سطر واحد): اسم السورة ورقم الصفحة — كلاهما يفتح الانتقال —
 * وعلى الطرف الآخر حجم الخط. أزرار المظهر والتعليمات تحت هذا الشريط ظاهرة
 * فوق الصفحة، فليس هناك قائمة تُخفي شيئًا.
 */
const TopBar = ({ surahName, page, fontPx, onOpenJump, onFont }: TopBarProps) => {
  return (
    <header className="fixed inset-x-0 top-0 z-40 border-b border-stone-200/70 bg-[#faf8f3]/90 backdrop-blur dark:border-stone-800/80 dark:bg-[#0f1113]/90">
      <div className="mx-auto flex h-12 w-full max-w-6xl items-center justify-between gap-2 px-2.5 sm:px-4">
        <div className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => onOpenJump("surah")}
            className="flex min-w-0 items-center gap-1 rounded-full border border-stone-200 bg-white px-2.5 py-1 text-[13px] font-semibold text-stone-800 transition hover:border-emerald-600/50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100"
          >
            <span className="truncate">{surahName || "المصحف"}</span>
            <ChevronDown size={12} className="shrink-0 text-stone-400" />
          </button>

          <button
            type="button"
            onClick={() => onOpenJump("page")}
            className="flex shrink-0 items-center gap-1 rounded-full border border-stone-200 bg-white px-2.5 py-1 text-[13px] text-stone-700 transition hover:border-emerald-600/50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200"
          >
            صفحة
            <span className="font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
              {toArabicDigits(page)}
            </span>
            <ChevronDown size={12} className="shrink-0 text-stone-400" />
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <div className="flex items-center rounded-full border border-stone-200 bg-white dark:border-stone-700 dark:bg-stone-900">
            <button
              type="button"
              aria-label="تصغير الخط"
              onClick={() => onFont(-1)}
              className="rounded-full p-2 text-stone-600 transition hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800"
            >
              <Minus size={14} />
            </button>
            <span className="min-w-6 text-center text-[11px] tabular-nums text-emerald-700 dark:text-emerald-400">
              {toArabicDigits(fontPx)}
            </span>
            <button
              type="button"
              aria-label="تكبير الخط"
              onClick={() => onFont(1)}
              className="rounded-full p-2 text-stone-600 transition hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800"
            >
              <Plus size={14} />
            </button>
          </div>
        </div>
      </div>
    </header>
  );
};

export default memo(TopBar);

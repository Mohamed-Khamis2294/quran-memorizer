import { useEffect, useMemo, useRef, useState } from "react";
import { Search, X } from "lucide-react";

import { getChapters } from "../utils/http";
import { toArabicDigits } from "../utils/recitation";
import type { Chapter } from "../utils/types";
import type { RecentPage } from "../utils/storage";

const JUZ_COUNT = 30;

/** أرقام عربية أو فارسية إلى أرقام غربية، حتى يعمل حقل الصفحة بأي كيبورد. */
function normalizeDigits(value: string): string {
  return value
    .replace(/[\u0660-\u0669]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0));
}

type Tab = "page" | "surah";

interface JumpSheetProps {
  open: boolean;
  /** التاب الذي يُفتح أولًا: صفحة من زر الصفحة، وسور من اسم السورة. */
  focus: Tab;
  currentPage: number;
  recents: RecentPage[];
  onClose: () => void;
  onGoPage: (page: number) => void;
  /** الانتقال لسورة: يُفتح صفحة أول آية فيها وتكون هي الآية الحالية. */
  onGoSurah: (chapter: Chapter) => void;
  onGoJuz: (juz: number) => void;
}

/**
 * لوحة الانتقال: تاب «صفحة» برقم صفحة فقط، وتاب «السور» بكل السور للضغط
 * عليها بلا كتابة. تظهر كورقة من أسفل على الموبايل وكبطاقة في الوسط على
 * الشاشات الكبيرة.
 */
const JumpSheet = ({
  open,
  focus,
  currentPage,
  recents,
  onClose,
  onGoPage,
  onGoSurah,
  onGoJuz,
}: JumpSheetProps) => {
  const [tab, setTab] = useState<Tab>(focus);
  const [query, setQuery] = useState("");
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setTab(focus);
    setQuery("");
    const timer = window.setTimeout(() => {
      if (focus === "page") inputRef.current?.focus();
    }, 120);
    return () => window.clearTimeout(timer);
  }, [open, focus]);

  useEffect(() => {
    if (!open || chapters.length) return;
    let cancelled = false;
    getChapters()
      .then((list) => {
        if (!cancelled) setChapters(list);
      })
      .catch(() => {
        /* القائمة تحسين؛ حقل الصفحة والأجزاء تعمل بدونها */
      });
    return () => {
      cancelled = true;
    };
  }, [open, chapters.length]);

  /** رقم الصفحة المكتوب، أو null لو المدخل ليس رقم صفحة صحيحًا. */
  const page = useMemo<number | null>(() => {
    const raw = normalizeDigits(query).trim();
    if (!/^\d{1,3}$/.test(raw)) return null;
    const value = Number(raw);
    return value >= 1 && value <= 604 ? value : null;
  }, [query]);

  const pageLabel =
    query.trim() === ""
      ? "اكتب رقم الصفحة"
      : page
        ? `اذهب إلى صفحة ${toArabicDigits(page)}`
        : "رقم الصفحة من ١ إلى ٦٠٤";

  const submitPage = () => {
    if (page) onGoPage(page);
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" role="dialog" aria-modal>
      <button type="button" aria-label="إغلاق" onClick={onClose} className="absolute inset-0 bg-stone-900/35 backdrop-blur-[1px]" />

      <div className="relative flex max-h-[85vh] w-full flex-col rounded-t-3xl border border-[var(--panel-line)] bg-[var(--panel)] shadow-2xl sm:max-w-md sm:rounded-3xl">
        <div className="flex items-center justify-between border-b border-[var(--panel-line)] px-4 py-3">
          <h2 className="text-sm font-semibold text-stone-800 dark:text-stone-100">اذهب إلى</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1 text-stone-500 transition hover:bg-[var(--panel-hover)] dark:text-stone-400"
          >
            <X size={16} />
          </button>
        </div>

        {/* تابان واضحان: صفحة برقمها، والسور بالضغط بلا كتابة */}
        <div className="px-4 pt-3">
          <div className="flex w-full rounded-full bg-stone-200/70 p-0.5 dark:bg-stone-800/80">
            {(
              [
                ["page", "صفحة"],
                ["surah", "السور"],
              ] as [Tab, string][]
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setTab(value)}
                aria-pressed={tab === value}
                className={`flex-1 rounded-full py-1.5 text-[13px] font-semibold transition ${
                  tab === value
                    ? "bg-white text-emerald-900 shadow-sm dark:bg-stone-950 dark:text-emerald-300"
                    : "text-stone-600 dark:text-stone-300"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-5 pt-3">
          {tab === "page" ? (
            <>
              <div className="flex items-center gap-2 rounded-xl border border-[var(--panel-line)] bg-[var(--panel-inset)] px-3 py-2">
                <Search size={15} className="shrink-0 text-stone-400" />
                <input
                  ref={inputRef}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") submitPage();
                  }}
                  inputMode="numeric"
                  placeholder="رقم الصفحة، من ١ إلى ٦٠٤"
                  className="min-w-0 flex-1 bg-transparent text-sm text-stone-800 outline-none placeholder:text-stone-400 dark:text-stone-100"
                />
              </div>

              <button
                type="button"
                onClick={submitPage}
                disabled={page === null}
                className="mt-2 w-full rounded-xl bg-emerald-800 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-900 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-emerald-700 dark:hover:bg-emerald-600"
              >
                {pageLabel}
              </button>

              {recents.length > 0 && (
                <>
                  <p className="mt-4 text-[11px] text-stone-500 dark:text-stone-400">آخر ما قرأت</p>
                  <div className="mt-1 divide-y divide-[var(--panel-line)]">
                    {recents.map((item) => (
                      <button
                        key={item.page}
                        type="button"
                        onClick={() => onGoPage(item.page)}
                        className="flex w-full items-center justify-between py-2 text-[13px] text-stone-700 transition hover:text-emerald-800 dark:text-stone-200 dark:hover:text-emerald-300"
                      >
                        <span className="truncate">{item.surah}</span>
                        <span className="tabular-nums text-stone-500 dark:text-stone-400">
                          صفحة {toArabicDigits(item.page)}
                        </span>
                      </button>
                    ))}
                  </div>
                </>
              )}

              <p className="mt-4 text-[11px] text-stone-500 dark:text-stone-400">الأجزاء</p>
              <div className="mt-1 grid grid-cols-6 gap-1.5">
                {Array.from({ length: JUZ_COUNT }, (_, index) => index + 1).map((juz) => (
                  <button
                    key={juz}
                    type="button"
                    onClick={() => onGoJuz(juz)}
                    className="rounded-lg border border-[var(--panel-line)] bg-[var(--panel-inset)] py-1.5 text-[12px] text-stone-700 transition hover:border-emerald-600/50 dark:text-stone-200"
                  >
                    {toArabicDigits(juz)}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              <p className="text-[11px] text-stone-500 dark:text-stone-400">
                اضغط على السورة تفتح أول آية فيها.
              </p>
              {chapters.length === 0 ? (
                <p className="mt-3 rounded-xl border border-[var(--panel-line)] bg-[var(--panel-inset)] px-3 py-2 text-[12.5px] text-stone-500 dark:text-stone-400">
                  جاري تحميل قائمة السور…
                </p>
              ) : (
                <div className="mt-1 divide-y divide-[var(--panel-line)]">
                  {chapters.map((chapter) => (
                    <button
                      key={chapter.id}
                      type="button"
                      onClick={() => onGoSurah(chapter)}
                      className={`flex w-full items-center gap-2.5 py-2.5 text-right transition ${
                        chapter.firstPage === currentPage
                          ? "text-emerald-800 dark:text-emerald-300"
                          : "text-stone-700 hover:text-emerald-800 dark:text-stone-200 dark:hover:text-emerald-300"
                      }`}
                    >
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-amber-700/40 text-[11px] tabular-nums text-amber-800 dark:border-amber-300/30 dark:text-amber-300">
                        {toArabicDigits(chapter.id)}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[13.5px] font-semibold">{chapter.name}</span>
                      <span className="shrink-0 text-[11px] tabular-nums text-stone-500 dark:text-stone-400">
                        صفحة {toArabicDigits(chapter.firstPage)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default JumpSheet;

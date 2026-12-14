import { Pause, Play, SkipBack, SkipForward } from "lucide-react";

import { QuranReaders } from "../utils/data";

interface ListenBarProps {
  reader: number;
  onReader: (reader: number) => void;
  playing: boolean;
  onToggle: () => void;
  onPrev: () => void;
  onNext: () => void;
  verseLabel: string;
}

/** شريط الاستماع: القارئ، تشغيل/إيقاف، والتنقل بين الآيات. */
const ListenBar = ({
  reader,
  onReader,
  playing,
  onToggle,
  onPrev,
  onNext,
  verseLabel,
}: ListenBarProps) => {
  return (
    <div className="mx-auto mb-2 flex w-full max-w-[36rem] items-center gap-2 rounded-2xl border border-stone-200 bg-white px-2.5 py-2 dark:border-stone-700 dark:bg-stone-900">
      <button
        type="button"
        onClick={onToggle}
        aria-label={playing ? "إيقاف" : "تشغيل"}
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-800 text-white transition hover:bg-emerald-900 dark:bg-emerald-700"
      >
        {playing ? <Pause size={15} /> : <Play size={15} />}
      </button>

      <div className="min-w-0 flex-1">
        <select
          aria-label="اختر القارئ"
          value={reader}
          onChange={(event) => onReader(Number(event.target.value))}
          className="w-full truncate bg-transparent text-[13px] font-semibold text-stone-800 outline-none dark:text-stone-100"
        >
          {QuranReaders.map((item, index) => (
            <option
              key={item.folder}
              value={index + 1}
              className="bg-[var(--panel)] text-stone-800 dark:text-stone-100"
            >
              {item.name}
            </option>
          ))}
        </select>
        <p className="text-[11px] text-stone-500 dark:text-stone-400">
          {playing ? `الآية ${verseLabel}` : "اضغط كلمات آية لتسمعها · رقم الآية للتفسير"}
        </p>
      </div>

      <div className="flex shrink-0 items-center">
        <button
          type="button"
          onClick={onPrev}
          aria-label="الآية السابقة"
          className="rounded-full p-1.5 text-stone-500 transition hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800"
        >
          <SkipForward size={15} />
        </button>
        <button
          type="button"
          onClick={onNext}
          aria-label="الآية التالية"
          className="rounded-full p-1.5 text-stone-500 transition hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800"
        >
          <SkipBack size={15} />
        </button>
      </div>
    </div>
  );
};

export default ListenBar;

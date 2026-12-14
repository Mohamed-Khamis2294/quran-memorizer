import { memo } from "react";

import type { ReaderMode } from "../utils/storage";

interface ModeBarProps {
  mode: ReaderMode;
  onChange: (mode: ReaderMode) => void;
}

/** مبدّل واحد بين التسميع والاستماع، في أول الصفحة تحت الشريط. */
const ModeBar = ({ mode, onChange }: ModeBarProps) => {
  return (
    <div className="mx-auto flex w-full max-w-[36rem] rounded-full bg-stone-200/70 p-0.5 dark:bg-stone-800/80">
      {(
        [
          ["tashih", "تسميع"],
          ["listen", "استماع"],
        ] as [ReaderMode, string][]
      ).map(([value, label]) => (
        <button
          key={value}
          type="button"
          onClick={() => onChange(value)}
          aria-pressed={mode === value}
          className={`flex-1 rounded-full py-1.5 text-[12.5px] font-semibold transition ${
            mode === value
              ? "bg-white text-emerald-900 shadow-sm dark:bg-stone-950 dark:text-emerald-300"
              : "text-stone-600 dark:text-stone-300"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
};

export default memo(ModeBar);

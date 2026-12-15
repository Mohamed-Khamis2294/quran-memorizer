import { Info, Loader2, Mic, RotateCcw, X } from "lucide-react";
import { toArabicDigits, type WordStatus } from "../utils/recitation";
import { mistakeLabel, type MistakeEntry } from "../utils/sessionLog";
import type { RecitationSession } from "../hooks/useRecitationSession";

interface RecitationCheckProps {
  session: RecitationSession;
  /** عنوان زر المتابعة: الآية التالية أو الصفحة التالية. */
  nextLabel: string | null;
  onNext: () => void;
  onRetry: () => void;
  log: MistakeEntry[];
  /** الضغط على خطأ داخل الآية: فهرس الكلمة. */
  onFocusWord: (wordIndex: number) => void;
  /** الضغط على خطأ في سجل الجلسة. */
  onFocusMistake: (entry: MistakeEntry) => void;
  onClearLog: () => void;
}

const COUNT_LABELS: Array<[WordStatus | "extra", string, string]> = [
  ["ok", "صحيحة", "text-emerald-700 dark:text-emerald-300"],
  ["close", "قريبة", "text-amber-600 dark:text-amber-300"],
  ["tashkeel", "تشكيل", "text-sky-600 dark:text-sky-300"],
  ["bad", "خاطئة", "text-red-600 dark:text-red-400"],
  ["missing", "ناقصة", "text-stone-500 dark:text-stone-400"],
  ["extra", "زائدة", "text-orange-600 dark:text-orange-300"],
];

/** بصمة البناء المعروض: اسم الملف المُجزّأ الذي حُمّل فعلًا. */
function buildTag(): string {
  if (typeof document === "undefined") return "—";
  const script = document.querySelector<HTMLScriptElement>('script[type="module"][src]');
  const src = script?.src ?? "";
  const match = src.match(/index-([A-Za-z0-9_-]+)\.js/);
  if (match) return match[1];
  return src ? "dev" : "—";
}

const BUILD_TAG = buildTag();

/**
 * النص الذي سُمِع وأرقام التشخيص تحته.
 *
 * الأرقام هنا ليست للقارئ في تلاوته، بل لتقرير يصل إلينا إن تكرّر الخطأ: أي
 * بناء يُشتغل عليه، وكم نتيجة أعاد المتعرّف، وكم كلمة في نصّه، وكم ثانية صوت
 * حقيقية سُمعت. من غيرها يبقى أي تقرير «الكلمات تظهر» تخمينًا.
 */
const RecitationLog = ({ session }: { session: RecitationSession }) => {
  const { stats } = session;
  if (!session.transcript && stats.results === 0) return null;

  const voiced = (stats.voicedMs / 1000).toFixed(1);

  return (
    <details className="text-right text-xs text-stone-500 dark:text-stone-400">
      <summary className="cursor-pointer">النص الذي سُمِع</summary>
      {session.transcript && (
        <p className="mt-1 rounded-lg bg-stone-50 p-2 text-stone-700 dark:bg-stone-800/60 dark:text-stone-200">
          {session.transcript}
        </p>
      )}
      <p className="mt-1 leading-5 text-[11px] text-stone-500 dark:text-stone-400">
        بناء {BUILD_TAG} · نتائج {toArabicDigits(stats.results)} · كلمات النص{" "}
        {toArabicDigits(stats.transcriptWords)} · صوت {toArabicDigits(voiced)} ث · تقييد
        بالصوت: {stats.gateOn ? "يعمل" : "متوقف"}
      </p>
    </details>
  );
};

/** بطاقة التسميع: الحالة أثناء الاستماع، وملخص الجلسة بعد انتهاء الآية. */
const RecitationCheck = ({
  session,
  nextLabel,
  onNext,
  onRetry,
  log,
  onFocusWord,
  onFocusMistake,
  onClearLog,
}: RecitationCheckProps) => {
  const result = session.result;
  const counts = result?.counts;
  const scoreClass = result
    ? result.accuracy >= 80
      ? "text-emerald-700 dark:text-emerald-300"
      : result.accuracy >= 50
        ? "text-amber-600 dark:text-amber-300"
        : "text-red-600 dark:text-red-400"
    : "";
  const barClass = result
    ? result.accuracy >= 80
      ? "bg-emerald-600 dark:bg-emerald-400"
      : result.accuracy >= 50
        ? "bg-amber-500"
        : "bg-red-500"
    : "";

  const mistakes = result
    ? [
        ...result.words
          .map((word, index) => ({ word, index }))
          .filter(({ word }) => word.status === "bad" || word.status === "missing" || word.status === "tashkeel"),
        ...result.extras.map((extra) => ({ word: { raw: extra.raw, heard: extra.raw, status: "extra" as const }, index: -1 })),
      ]
    : [];

  const warnings = !session.supported || !session.secure;
  const idle = !result && session.phase === "idle" && !session.error && !session.notice;

  // لا نرسم بطاقة فارغة: تظهر فقط حين يكون فيها ما يُقال (نتيجة، خطأ، تنبيه،
  // أو تنبيه دعم المتصفح)، وإلا فهي مساحة محجوزة بلا معنى تحت الصفحة.
  if (idle && !warnings && log.length === 0) return null;

  return (
    <section className="mx-auto mt-3 w-full max-w-[46rem] rounded-2xl border border-stone-200 bg-white p-4 text-center dark:border-stone-800 dark:bg-[#151a18]">
      {session.phase === "starting" && (
        <p className="flex items-center justify-center gap-2 text-sm text-stone-600 dark:text-stone-300">
          <Loader2 size={14} className="animate-spin" />
          بانتظار إذن الميكروفون… اضغط «السماح» إن ظهرت النافذة.
        </p>
      )}

      {session.phase === "listening" && (
        <p className="text-sm text-stone-600 dark:text-stone-300">
          جارٍ الاستماع… اتلُ الآية وسيظهر كل ما تقوله في مكانه. اضغط «أوقف» عند الانتهاء.
        </p>
      )}

      {session.phase === "finishing" && (
        <p className="flex items-center justify-center gap-2 text-sm text-stone-600 dark:text-stone-300">
          <Loader2 size={14} className="animate-spin" />
          جارٍ حساب النتيجة…
        </p>
      )}

      {session.error && (
        <p className="rounded-lg border border-red-300 bg-red-50 p-2 text-sm text-red-700 dark:border-red-800 dark:bg-red-950/50 dark:text-red-300">
          {session.error}
        </p>
      )}

      {session.notice && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-sm text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
          <p>{session.notice}</p>
          <button
            type="button"
            onClick={session.resume}
            className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-amber-600 px-3 py-1 text-xs text-white transition hover:bg-amber-700"
          >
            <Mic size={13} />
            متابعة التسميع
          </button>
          <div className="mt-2 text-amber-900/80 dark:text-amber-100/80">
            <RecitationLog session={session} />
          </div>
        </div>
      )}

      {!session.supported && (
        <p className="mt-2 flex items-start justify-center gap-2 text-xs text-amber-700 dark:text-amber-300">
          <Info size={14} className="mt-0.5 shrink-0" />
          متصفحك لا يدعم التعرّف على الكلام، فالكشف سيكون يدويًا بزر «أظهر الكلمة». جرّب Chrome أو Edge،
          أو Safari على iOS 14.5 فأحدث.
        </p>
      )}

      {session.supported && !session.secure && (
        <p className="mt-2 flex items-start justify-center gap-2 text-xs text-amber-700 dark:text-amber-300">
          <Info size={14} className="mt-0.5 shrink-0" />
          الميكروفون يحتاج اتصالًا آمنًا (https) أو localhost. الكشف اليدوي يعمل الآن.
        </p>
      )}

      {result && counts && (
        <div className="space-y-3">
          <div className="flex items-center justify-center gap-3">
            <span className={`text-3xl font-bold ${scoreClass}`}>{toArabicDigits(result.accuracy)}٪</span>
            <div className="min-w-0 flex-1">
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-stone-200 dark:bg-stone-700">
                <div
                  className={`h-full rounded-full transition-all ${barClass}`}
                  style={{ width: `${result.accuracy}%` }}
                />
              </div>
              <p className="mt-1 text-xs text-stone-600 dark:text-stone-400">
                دقة التسميع من {toArabicDigits(result.total)} كلمة
              </p>
            </div>
          </div>

          <div className="flex flex-wrap justify-center gap-1.5 text-xs">
            {COUNT_LABELS.map(([key, label, tone]) => {
              const value = key === "extra" ? result.extraCount : counts[key];
              return (
                <span
                  key={key}
                  className="rounded-full border border-stone-200 bg-stone-50 px-2.5 py-1 text-stone-600 dark:border-stone-700 dark:bg-stone-800/60 dark:text-stone-300"
                >
                  {label}: <b className={tone}>{toArabicDigits(value)}</b>
                </span>
              );
            })}
          </div>

          {session.peeks > 0 && (
            <p className="text-xs text-stone-500 dark:text-stone-400">
              استعنت بالنظر {toArabicDigits(session.peeks)} مرة في هذه الآية.
            </p>
          )}

          {mistakes.length > 0 && (
            <div className="space-y-1.5 text-right">
              <p className="text-xs text-stone-500 dark:text-stone-400">
                الأخطاء — اضغط على أي خطأ لرؤية موضعه في الصفحة:
              </p>
              <ul className="space-y-1">
                {mistakes.slice(0, 8).map(({ word, index }, position) => (
                  <li key={`${word.raw}-${position}`}>
                    <button
                      type="button"
                      onClick={() => onFocusWord(index)}
                      className="flex w-full items-center justify-between gap-2 rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-1.5 text-xs transition hover:border-amber-400 hover:bg-amber-50 dark:border-stone-700 dark:bg-stone-800/50 dark:hover:border-amber-500/60 dark:hover:bg-amber-500/10"
                    >
                      <span className="shrink-0 rounded bg-white px-1.5 py-0.5 text-[11px] text-stone-600 dark:bg-stone-900 dark:text-stone-300">
                        {mistakeLabel(word.status)}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-stone-700 dark:text-stone-200">
                        الصواب: <b className="font-quran">{word.raw}</b>
                        {word.heard && word.heard !== word.raw && (
                          <span className="text-stone-500 dark:text-stone-400"> · قال: {word.heard}</span>
                        )}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {nextLabel && (
              <button
                type="button"
                onClick={onNext}
                className="rounded-full bg-emerald-600 px-4 py-1.5 text-sm text-white transition hover:bg-emerald-700"
              >
                {nextLabel}
              </button>
            )}
            <button
              type="button"
              onClick={onRetry}
              className="flex items-center gap-1.5 rounded-full border border-stone-300 px-3 py-1.5 text-sm text-stone-700 transition hover:bg-stone-100 dark:border-stone-600 dark:text-stone-200 dark:hover:bg-stone-800"
            >
              <RotateCcw size={13} />
              أعد الآية
            </button>
          </div>

          <RecitationLog session={session} />
        </div>
      )}

      {log.length > 0 && (
        <details className="mt-4 border-t border-stone-200 pt-3 text-right text-xs dark:border-stone-800">
          <summary className="cursor-pointer text-stone-600 dark:text-stone-300">
            سجل أخطاء الجلسة ({toArabicDigits(log.length)})
          </summary>
          <ul className="mt-2 space-y-1">
            {log.map((entry) => (
              <li key={entry.id}>
                <button
                  type="button"
                  onClick={() => onFocusMistake(entry)}
                  className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-stone-600 transition hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800/60"
                >
                  <span className="shrink-0 text-[11px] text-stone-500 dark:text-stone-400">
                    {mistakeLabel(entry.kind)}
                  </span>
                  <span className="min-w-0 flex-1 truncate">
                    {entry.correct === "—" ? "كلمة زائدة" : entry.correct}
                    {entry.heard && entry.heard !== entry.correct && ` · قال: ${entry.heard}`}
                  </span>
                  <span className="shrink-0 font-bold text-amber-600 dark:text-amber-400">
                    ×{toArabicDigits(entry.count)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={onClearLog}
            className="mt-2 inline-flex items-center gap-1 text-[11px] text-stone-500 underline dark:text-stone-400"
          >
            <X size={11} />
            مسح السجل
          </button>
        </details>
      )}
    </section>
  );
};

export default RecitationCheck;

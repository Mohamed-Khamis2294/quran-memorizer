import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { HelpCircle, X } from "lucide-react";

const STEPS: Array<{ title: string; body: string }> = [
  {
    title: "١. اختار الوضع من فوق الصفحة",
    body: "فيه زرارين بس: «تسميع» و«استماع». تسميع يعني انت اللي بتتلو والتطبيق بيتابعك كلمة كلمة، واستماع يعني بتسمع قارئ. مفيش مستويات ولا أوضاع تانية بينهم.",
  },
  {
    title: "٢. روح لأي صفحة أو أي سورة",
    body: "اضغط على اسم السورة أو على «صفحة ٢٩٣» في الشريط العلوي، وفيه تابين: «صفحة» بتكتب فيه رقم الصفحة بس، و«السور» بتلاقي فيه ١١٤ سورة تدوس على اللي انت عايزها وتفتح أول آية فيها. وفيه كمان آخر ما قرأت والأجزاء.",
  },
  {
    title: "٣. اضغط على الآية اللي انت عايزها",
    body: "في الاستماع: اضغط كلمات أي آية تسمعها لوحدها من أولها، ولما تخلص بتقف عليها ومش بتنط للي بعدها، وكل كلمات الصفحة بتفضل ظاهرة. وفي أي وضع: اضغط رقم الآية اللي جوّا الصفحة يفتح لك تفسيرها والاستماع لها.",
  },
  {
    title: "٤. في التسميع الصفحة بتبدأ فاضية",
    body: "الكلمات مخفية وأرقام الآيات بس ظاهرة. اضغط كلمات الآية اللي عايز تسمّعها: هي دي اللي هتتلوها، والآيات اللي قبلها بتظهر كلمات عادية، واللي بعدها بتفضل مخفية.",
  },
  {
    title: "٥. اضغط «سمّع» واتلُ",
    body: "كل كلمة تنطقها صح بتظهر في مكانها بالأخضر، والغلط بيحمرّ، والكلمة اللي تعديها بتفضل فراغ بخط منقّط. ولما تخلص الآية بتلاقي ملخص الدقة تحت.",
  },
  {
    title: "٦. بعد ما تخلص آية، انت اللي بتنقل",
    body: "مفيش حاجة بتتنقل لوحدها. اضغط بصباعك على كلمات الآية اللي بعدها عشان تسمّعها، أو استخدم «الآية التالية» تحت. ولو سبت الصفحة ورجعت لها تاني، بتبدأ فاضية من جديد.",
  },
  {
    title: "٧. لو عايز تشوف، أو المتصفح مش سامعك كويس",
    body: "«أظهر الكلمة» بيوريك الكلمة اللي بعدها، و«الآية كاملة» بيوريك الآية كلها. ولو التعرّف على صوتك تعبان، اقفل «الكشف الحيّ» من الزر اللي فوق الصفحة فترجع تقرا عادي بكل الكلمات ظاهرة. وجنبه زرار المظهر (القمر) وزرار التعليمات (؟).",
  },
];

/**
 * زر صغير في الشريط العلوي يفتح تعليمات الاستخدام (ظاهر دائمًا، لا داخل قائمة).
 *
 * النافذة عمود مرن بارتفاع الشاشة: الرأس والزر السفلي ثابتان، والنص وحده
 * هو الذي يُمرَّر داخل مساحته، فيصل القارئ لآخر نقطة مهما كان طول الشاشة.
 * الارتفاع يستخدم dvh (ارتفاع الشاشة المرئي فعلًا) مع بديل vh للمتصفحات
 * الأقدم، والزر السفلي محسوب عليه هامش الأمان في هواتف الحافة.
 */
interface InstructionsProps {
  /** فتح النافذة من الخارج (مثل سطر التعريف). إن لم يُمرَّر يرسم الزر الصغير بنفسه. */
  open?: boolean;
  onClose?: () => void;
}

const Instructions = ({ open: controlledOpen, onClose }: InstructionsProps = {}) => {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen ?? internalOpen;
  const close = () => {
    setInternalOpen(false);
    onClose?.();
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  return (
    <>
      {controlledOpen === undefined && (
      <button
        type="button"
        onClick={() => setInternalOpen(true)}
        aria-label="تعليمات الاستخدام"
        title="تعليمات الاستخدام"
        className="flex h-8 w-8 items-center justify-center rounded-full border border-stone-200 text-stone-600 transition hover:bg-stone-100 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800"
      >
        <HelpCircle size={16} />
      </button>
      )}

      {open &&
        createPortal(
          <div
            dir="rtl"
            role="dialog"
            aria-modal
            aria-label="تعليمات الاستخدام"
            className="fixed inset-0 z-[60] flex items-end justify-center bg-black/45 p-3 backdrop-blur-sm sm:items-center"
            onClick={close}
          >
            <div
              className="flex max-h-[calc(100vh-1.5rem)] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-[var(--panel-line)] bg-[var(--panel)] text-right shadow-2xl"
              style={{ maxHeight: "calc(100dvh - 1.5rem)" }}
              onClick={(event) => event.stopPropagation()}
            >
              <div className="flex shrink-0 items-center justify-between border-b border-[var(--panel-line)] px-4 py-3">
                <h2 className="flex items-center gap-1.5 text-sm font-bold text-stone-800 dark:text-stone-100">
                  <HelpCircle size={16} className="text-emerald-700 dark:text-emerald-400" />
                  كيف تستخدم الصفحة
                </h2>
                <button
                  type="button"
                  onClick={close}
                  aria-label="إغلاق"
                  className="rounded-full p-1.5 text-stone-500 transition hover:bg-[var(--panel-hover)] dark:text-stone-400"
                >
                  <X size={16} />
                </button>
              </div>

              {/* النص وحده يُمرَّر: min-h-0 ضروري حتى يقبل العنصر الانكماش داخل العمود */}
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
                <p className="rounded-xl bg-emerald-50 p-2.5 text-[13px] leading-6 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
                  التطبيق فيه وضعين: «تسميع» تتلو فيه والتطبيق يتابعك كلمة كلمة، و«استماع» تسمع فيه قارئ. الخطوات بالترتيب:
                </p>

                <ol className="mt-3 space-y-3">
                  {STEPS.map((step) => (
                    <li key={step.title}>
                      <p className="text-sm font-semibold text-emerald-800 dark:text-emerald-300">{step.title}</p>
                      <p className="mt-0.5 text-sm leading-6 text-stone-600 dark:text-stone-300">{step.body}</p>
                    </li>
                  ))}
                </ol>

                <p className="mt-4 rounded-xl bg-amber-50 p-2.5 text-xs leading-5 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                  التعرّف على الكلام يحتاج Chrome أو Edge، واتصالًا آمنًا (https). الميكروفون لا يعمل على ملف محلي.
                </p>
              </div>

              <div className="shrink-0 border-t border-[var(--panel-line)] bg-[var(--panel)] px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
                <button
                  type="button"
                  onClick={close}
                  className="w-full rounded-xl bg-emerald-800 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-900 dark:bg-emerald-700 dark:hover:bg-emerald-600"
                >
                  تمام، فهمت
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
};

export default Instructions;

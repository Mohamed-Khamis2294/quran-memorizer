import { Moon, Sun } from "lucide-react";
import { memo, useEffect, useState } from "react";
import { loadTheme, saveTheme } from "../utils/storage";

/**
 * زر الوضع الليلي.
 *
 * الوضع الافتراضي فاتح دائمًا، ولا يتبدّل إلا بضغطة على هذا الزر: لا نتبع
 * تفضيل النظام هنا، لأن هذا الزر يُركَّب أول مرة عند فتح القائمة، فكان
 * أول ضغطة في الموقع تُقلب الصفحة إلى الليلي بلا طلب من القارئ.
 * الثيم المحفوظ يُطبَّق عند الإقلاع من App.
 */
const ThemeToggle = () => {
  const [isDark, setIsDark] = useState(() => loadTheme() === "dark");

  useEffect(() => {
    window.document.documentElement.classList.toggle("dark", isDark);
    saveTheme(isDark ? "dark" : "light");
  }, [isDark]);

  return (
    <button
      type="button"
      onClick={() => setIsDark((previous) => !previous)}
      aria-label={isDark ? "الوضع النهاري" : "الوضع الليلي"}
      title={isDark ? "الوضع النهاري" : "الوضع الليلي"}
      className="flex h-8 w-8 items-center justify-center rounded-full border border-stone-200 text-stone-600 transition hover:bg-stone-100 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800"
    >
      {isDark ? <Sun size={16} /> : <Moon size={16} />}
    </button>
  );
};

export default memo(ThemeToggle);

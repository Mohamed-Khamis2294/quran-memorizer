import { useLayoutEffect } from "react";

import Quran from "./components/Quran";
import { loadTheme } from "./utils/storage";

const App = () => {
  // الثيم المحفوظ يُطبَّق قبل أول رسم، فلا تومض الصفحة فاتحة ثم تصير ليلية.
  useLayoutEffect(() => {
    document.documentElement.classList.toggle("dark", loadTheme() === "dark");
  }, []);

  return (
    <div className="min-h-screen bg-[#faf8f3] text-stone-900 antialiased dark:bg-[#0f1113] dark:text-stone-100">
      <Quran />
    </div>
  );
};

export default App;

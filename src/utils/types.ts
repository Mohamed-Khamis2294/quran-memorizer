/** أنواع صفحة المصحف: كلمة، آية، سطر، صفحة. */

export interface PageWord {
  /** معرّف الكلمة من الـ API، يُستخدم مفتاحًا لحفظ ما كُشف. */
  id: number;
  /** موضع الكلمة داخل الآية، يبدأ من ١. */
  position: number;
  kind: "word" | "end";
  /** رقم السطر في صفحة المصحف المطبوعة، من ١ إلى ١٥. */
  line: number;
  text: string;
  verseKey: string;
  surahNumber: number;
  ayahNumber: number;
}

export interface PageVerse {
  /** مفتاح الآية مثل "2:255". */
  key: string;
  surahNumber: number;
  ayahNumber: number;
  /** الكلمات الحقيقية فقط، بلا علامة نهاية الآية. */
  words: PageWord[];
  /** علامة نهاية الآية (رقمها داخل زخرفة). */
  end: PageWord | null;
}

export interface MushafLine {
  number: number;
  /** كلمات السطر وعلامات نهايته بترتيب المصحف. */
  words: PageWord[];
  /** سورة تبدأ في هذا السطر (منتصف الصفحة): اسمها وبسملتها قبل أول كلمة فيه. */
  surahStart?: SurahStart | null;
}

export interface SurahStart {
  number: number;
  name: string;
  /** هل للصفحة سطر بسملة مستقل قبل الآية الأولى؟ */
  basmala: boolean;
}

export interface MushafPage {
  number: number;
  juz: number;
  verses: PageVerse[];
  lines: MushafLine[];
  /** أول وآخر سطر ظهرت فيهما كلمات على الصفحة. */
  firstLine: number;
  lastLine: number;
  surahStart: SurahStart | null;
  /** عدد الكلمات الحقيقية في الصفحة كلها. */
  totalWords: number;
}

export interface Chapter {
  id: number;
  name: string;
  firstPage: number;
  lastPage: number;
}

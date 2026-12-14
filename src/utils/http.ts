/**
 * كل ما يخرج إلى الشبكة يمر من هنا: صفحة المصحف، السور، بداية الأجزاء، والتفسير.
 * الواجهة عامة وبسيطة حتى تبقى المكوّنات بعيدة عن تفاصيل الـ API.
 */
import { surahNames } from "./data";
import type { Chapter, MushafLine, MushafPage, PageVerse, PageWord, SurahStart } from "./types";

const API = "https://api.quran.com/api/v4";
const TAFSIR_API = "https://api.alquran.cloud/v1";

/** ذاكرة داخل الجلسة: لا نعيد تحميل صفحة أو سورة أو تفسير سبق تحميله. */
const pageCache = new Map<number, MushafPage>();
const chapterCache = new Map<number, Chapter>();
const juzPageCache = new Map<number, number>();
const tafsirCache = new Map<string, string>();

interface ApiWord {
  id: number;
  position: number;
  char_type_name: string;
  line_number: number;
  text?: string;
  text_uthmani?: string;
}

interface ApiVerse {
  verse_key: string;
  verse_number: number;
  juz_number: number;
  words: ApiWord[];
}

interface ApiPageResponse {
  verses?: ApiVerse[];
}

interface ApiChapterResponse {
  chapter?: {
    id: number;
    name_arabic: string;
    pages: [number, number];
  };
}

function splitVerseKey(key: string): [number, number] {
  const [surah, ayah] = key.split(":");
  return [Number(surah), Number(ayah)];
}

/** جلب صفحة مصحف كاملة (١..٦٠٤) بكلماتها وأرقام سطورها. */
export async function getPage(pageNumber: number): Promise<MushafPage> {
  const cached = pageCache.get(pageNumber);
  if (cached) return cached;

  const res = await fetch(
    `${API}/verses/by_page/${pageNumber}?fields=text_uthmani&words=true&word_fields=line_number,text_uthmani&per_page=50`,
  );
  if (!res.ok) {
    throw new Error(`Failed to fetch page ${pageNumber}: ${res.status}`);
  }

  const json = (await res.json()) as ApiPageResponse;
  const rawVerses = json.verses ?? [];
  if (!rawVerses.length) {
    throw new Error(`Empty page ${pageNumber}`);
  }

  const verses: PageVerse[] = [];
  const lineMap = new Map<number, PageWord[]>();
  let totalWords = 0;

  for (const raw of rawVerses) {
    const [surahNumber, ayahNumber] = splitVerseKey(raw.verse_key);
    const words: PageWord[] = [];
    let end: PageWord | null = null;

    for (const rawWord of raw.words ?? []) {
      const text = (rawWord.text_uthmani ?? rawWord.text ?? "").trim();
      if (!text) continue;

      const word: PageWord = {
        id: rawWord.id,
        position: rawWord.position,
        kind: rawWord.char_type_name === "end" ? "end" : "word",
        line: rawWord.line_number,
        text,
        verseKey: raw.verse_key,
        surahNumber,
        ayahNumber,
      };

      if (word.kind === "end") {
        end = word;
      } else {
        words.push(word);
        totalWords += 1;
      }

      const lineWords = lineMap.get(word.line) ?? [];
      lineWords.push(word);
      lineMap.set(word.line, lineWords);
    }

    verses.push({ key: raw.verse_key, surahNumber, ayahNumber, words, end });
  }

  const lines: MushafLine[] = [...lineMap.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([number, words]) => ({ number, words }));

  const firstLine = lines.length ? lines[0].number : 1;
  const lastLine = lines.length ? lines[lines.length - 1].number : firstLine;

  // سورة تبدأ في منتصف الصفحة: اسمها وبسملتها يُرسمان قبل أول كلمة منها،
  // كما في المصحف المطبوع، لا فوق الصفحة كلها (الصفحة قد تبدأ بآخر السورة السابقة).
  for (let index = 1; index < verses.length; index += 1) {
    const verse = verses[index];
    if (verse.ayahNumber !== 1) continue;
    const firstWord = verse.words[0];
    if (!firstWord) continue;
    const line = lines.find((item) => item.number === firstWord.line);
    if (!line) continue;
    // اسم السورة من نفس القائمة المحلية التي يستخدمها الشريط العلوي،
    // فيظهر بالرسم نفسه (بالشكل والحركات) في الموضعين.
    let name = surahNames[verse.surahNumber - 1]?.name ?? "";
    if (!name) {
      try {
        const chapter = await getChapter(verse.surahNumber);
        name = chapter.name ? `سُورَةُ ${chapter.name}` : "";
      } catch {
        /* الاسم تحسين بصري فقط */
      }
    }
    line.surahStart = {
      number: verse.surahNumber,
      name,
      basmala: verse.surahNumber !== 1 && verse.surahNumber !== 9,
    };
  }

  let surahStart: SurahStart | null = null;
  const firstVerse = verses[0];
  if (firstVerse && firstVerse.ayahNumber === 1 && firstLine > 1) {
    let name = surahNames[firstVerse.surahNumber - 1]?.name ?? "";
    if (!name) {
      try {
        const chapter = await getChapter(firstVerse.surahNumber);
        name = chapter.name ? `سُورَةُ ${chapter.name}` : "";
      } catch {
        /* اسم السورة تحسين بصري فقط؛ الصفحة تعمل بدونه */
      }
    }
    surahStart = {
      number: firstVerse.surahNumber,
      name,
      basmala: firstVerse.surahNumber !== 1 && firstVerse.surahNumber !== 9,
    };
  }

  const page: MushafPage = {
    number: pageNumber,
    juz: rawVerses[0]?.juz_number ?? 1,
    verses,
    lines,
    firstLine,
    lastLine,
    surahStart,
    totalWords,
  };

  pageCache.set(pageNumber, page);
  return page;
}

/** بيانات سورة: اسمها وأول صفحة وآخر صفحة. */
export async function getChapter(surahNumber: number): Promise<Chapter> {
  const cached = chapterCache.get(surahNumber);
  if (cached) return cached;

  const res = await fetch(`${API}/chapters/${surahNumber}?language=ar`);
  if (!res.ok) {
    throw new Error(`Failed to fetch chapter ${surahNumber}: ${res.status}`);
  }

  const json = (await res.json()) as ApiChapterResponse;
  const raw = json.chapter;
  if (!raw) throw new Error("Empty chapter response");

  const chapter: Chapter = {
    id: raw.id,
    name: raw.name_arabic,
    firstPage: raw.pages?.[0] ?? 1,
    lastPage: raw.pages?.[1] ?? raw.pages?.[0] ?? 1,
  };

  chapterCache.set(surahNumber, chapter);
  return chapter;
}

/** أول صفحة في الجزء (١..٣٠). */
export async function getJuzStartPage(juzNumber: number): Promise<number> {
  const cached = juzPageCache.get(juzNumber);
  if (cached) return cached;

  const res = await fetch(`${API}/verses/by_juz/${juzNumber}?per_page=1&page=1&fields=page_number`);
  if (!res.ok) {
    throw new Error(`Failed to fetch juz ${juzNumber}: ${res.status}`);
  }

  const json = (await res.json()) as { verses?: { page_number?: number }[] };
  const page = json.verses?.[0]?.page_number;
  if (!page) throw new Error(`Empty juz response ${juzNumber}`);

  juzPageCache.set(juzNumber, page);
  return page;
}

/** تفسير الآية (تفسير الميسّر) من alquran.cloud. */
export async function getTafsirAyah(surahNumber: number, ayahNumber: number): Promise<string> {
  const key = `${surahNumber}:${ayahNumber}`;
  const cached = tafsirCache.get(key);
  if (cached) return cached;

  const res = await fetch(`${TAFSIR_API}/ayah/${key}/ar.muyassar`);
  if (!res.ok) {
    throw new Error(`Failed to fetch tafsir: ${res.status}`);
  }

  const json = await res.json();
  const text: string | undefined = json?.data?.text;
  if (!text) {
    throw new Error("Empty tafsir response");
  }

  tafsirCache.set(key, text);
  return text;
}

/** كل السور مرة واحدة: الاسم وأول صفحة وآخرها (تُستخدم في لوحة الانتقال). */
let chaptersCache: Chapter[] | null = null;

export async function getChapters(): Promise<Chapter[]> {
  if (chaptersCache) return chaptersCache;

  const res = await fetch(`${API}/chapters?language=ar`);
  if (!res.ok) throw new Error(`Failed to fetch chapters: ${res.status}`);

  const json = (await res.json()) as { chapters?: { id: number; name_arabic: string; pages: [number, number] }[] };
  const list = (json.chapters ?? []).map((raw) => ({
    id: raw.id,
    name: raw.name_arabic,
    firstPage: raw.pages?.[0] ?? 1,
    lastPage: raw.pages?.[1] ?? raw.pages?.[0] ?? 1,
  }));

  if (!list.length) throw new Error("Empty chapters response");
  chaptersCache = list;
  return list;
}

/**
 * رقم الصفحة التي تقع فيها آية معيّنة ("2:255").
 *
 * من نفس المصدر الذي نرسم منه الصفحات (quran.com) لا من مصدر آخر، حتى لا
 * يختلف ترقيم الصفحات بين ما نجيبه وما نعرضه: أول آية في الكهف مثلاً في
 * آخر صفحة ٢٩٣ لا في ٢٩٤، فنفس الرقم الذي يعطيه هذا الطلب هو ما يُفتح.
 */
const ayahPageCache = new Map<string, number>();

export async function getPageOfAyah(surahNumber: number, ayahNumber: number): Promise<number> {
  const key = `${surahNumber}:${ayahNumber}`;
  const cached = ayahPageCache.get(key);
  if (cached) return cached;

  const res = await fetch(`${API}/verses/by_key/${key}?fields=page_number`);
  if (!res.ok) throw new Error(`Failed to fetch ayah ${key}: ${res.status}`);

  const json = (await res.json()) as { verse?: { page_number?: number } };
  const page = json.verse?.page_number;
  if (!page) throw new Error(`No page for ayah ${key}`);

  ayahPageCache.set(key, page);
  return page;
}

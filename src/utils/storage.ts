/**
 * التخزين المحلي خلف واجهة واحدة.
 *
 * المتصفح قد يمنع localStorage (وضع خاص، WebView بلا صلاحية، ملف محلي)،
 * وفي هذه الحالة نعمل في الذاكرة بدل أن تنكسر الصفحة. من يقرأ `persistent`
 * يعرف هل ما يُحفظ سيبقى بعد إغلاق التطبيق أم لا.
 */
import type { WordStatus } from "./recitation";

export const TOTAL_PAGES = 604;

export interface KeyValueStore {
  readonly persistent: boolean;
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

const memory = new Map<string, string>();

function createStore(): KeyValueStore {
  const memoryStore: KeyValueStore = {
    persistent: false,
    get: (key) => memory.get(key) ?? null,
    set: (key, value) => {
      memory.set(key, value);
    },
    remove: (key) => {
      memory.delete(key);
    },
  };

  try {
    if (typeof window === "undefined" || !window.localStorage) return memoryStore;
    const probe = "quran-memorizer:probe";
    window.localStorage.setItem(probe, "1");
    window.localStorage.removeItem(probe);

    return {
      persistent: true,
      get: (key) => {
        try {
          return window.localStorage.getItem(key);
        } catch {
          return memory.get(key) ?? null;
        }
      },
      set: (key, value) => {
        try {
          window.localStorage.setItem(key, value);
        } catch {
          memory.set(key, value);
        }
      },
      remove: (key) => {
        try {
          window.localStorage.removeItem(key);
        } catch {
          memory.delete(key);
        }
      },
    };
  } catch {
    return memoryStore;
  }
}

export const store = createStore();

const SESSION_KEY = "quran-memorizer:session";
const ZOOM_KEY = "quran-memorizer:zoom";
const LIVE_KEY = "quran-memorizer:live-reveal";
const THEME_KEY = "quran-memorizer:theme";
const INTRO_SEEN_KEY = "quran-memorizer:intro-seen";

/** ما يُحفظ من جلسة القراءة: الصفحة، الآية التي وصل إليها، والكلمات التي كُشفت. */
export interface ReadingSession {
  page: number;
  verseKey: string;
  words: Record<string, WordStatus>;
  savedAt: number;
}

export const EMPTY_SESSION: ReadingSession = { page: 1, verseKey: "", words: {}, savedAt: 0 };

export function loadReadingSession(): ReadingSession {
  const raw = store.get(SESSION_KEY);
  if (!raw) return EMPTY_SESSION;

  try {
    const parsed = JSON.parse(raw) as Partial<ReadingSession> | null;
    if (!parsed || typeof parsed !== "object") return EMPTY_SESSION;

    const page = Math.floor(Number(parsed.page));
    const words = parsed.words;
    return {
      page: page >= 1 && page <= TOTAL_PAGES ? page : 1,
      verseKey: typeof parsed.verseKey === "string" ? parsed.verseKey : "",
      words: words && typeof words === "object" ? (words as Record<string, WordStatus>) : {},
      savedAt: Number(parsed.savedAt) || 0,
    };
  } catch {
    return EMPTY_SESSION;
  }
}

export function saveReadingSession(session: Omit<ReadingSession, "savedAt">): void {
  try {
    store.set(SESSION_KEY, JSON.stringify({ ...session, savedAt: Date.now() }));
  } catch {
    /* الحفظ ليس ضروريًا لعمل الصفحة */
  }
}

export const ZOOM_MIN = 0.7;
export const ZOOM_MAX = 2.4;

export function clampZoom(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(value * 100) / 100));
}

export function loadZoom(): number {
  return clampZoom(Number(store.get(ZOOM_KEY) ?? "1"));
}

export function saveZoom(value: number): void {
  store.set(ZOOM_KEY, String(clampZoom(value)));
}

export function loadLiveReveal(): boolean {
  return store.get(LIVE_KEY) !== "off";
}

export function saveLiveReveal(value: boolean): void {
  store.set(LIVE_KEY, value ? "on" : "off");
}


const MODE_KEY = "quran-memorizer:mode";
const RECENTS_KEY = "quran-memorizer:recents";

export type ReaderMode = "tashih" | "listen";

export function loadMode(): ReaderMode {
  return store.get(MODE_KEY) === "listen" ? "listen" : "tashih";
}

export function saveMode(value: ReaderMode): void {
  store.set(MODE_KEY, value);
}

export interface RecentPage {
  page: number;
  surah: string;
  at: number;
}

/** آخر الصفحات التي قرأها: قائمة قصيرة تُعرض في لوحة الانتقال. */
export function loadRecents(): RecentPage[] {
  const raw = store.get(RECENTS_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as RecentPage[] | null;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && Number.isFinite(item.page))
      .slice(0, 6);
  } catch {
    return [];
  }
}

export function pushRecent(page: number, surah: string): RecentPage[] {
  const next = [
    { page, surah, at: Date.now() },
    ...loadRecents().filter((item) => item.page !== page),
  ].slice(0, 6);
  store.set(RECENTS_KEY, JSON.stringify(next));
  return next;
}

export function loadTheme(): "dark" | "light" | null {
  const value = store.get(THEME_KEY);
  return value === "dark" || value === "light" ? value : null;
}

export function saveTheme(value: "dark" | "light"): void {
  store.set(THEME_KEY, value);
}

/** هل أغلق القارئ سطر التعريف الأول؟ لا يظهر مرة أخرى بعده. */
export function loadIntroSeen(): boolean {
  return store.get(INTRO_SEEN_KEY) === "yes";
}

export function saveIntroSeen(): void {
  store.set(INTRO_SEEN_KEY, "yes");
}


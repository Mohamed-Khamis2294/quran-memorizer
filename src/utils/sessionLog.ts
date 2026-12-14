/**
 * سجل أخطاء جلسة التسميع: يجمع كل خطأ مع نوعه وعدد مرات تكراره،
 * حتى يعرف القارئ أين يتعثّر فعلًا. دوال نقية بلا واجهة ولا تخزين.
 */
import type { RecitationResult, WordStatus } from "./recitation";
import type { PageVerse } from "./types";

export type MistakeKind = WordStatus | "extra";

export interface MistakeEntry {
  /** مفتاح التجميع: النوع + الكلمة الصحيحة. */
  id: string;
  kind: MistakeKind;
  /** الكلمة الصحيحة من الآية، أو "—" للكلمة الزائدة. */
  correct: string;
  /** ما سمعه المتعرّف. */
  heard: string | null;
  /** معرّف الكلمة في الصفحة، لتظليلها عند الضغط. */
  wordId: number | null;
  verseKey: string;
  count: number;
}

export function mistakeLabel(kind: MistakeKind): string {
  switch (kind) {
    case "bad":
      return "كلمة أخرى";
    case "missing":
      return "كلمة ناقصة";
    case "tashkeel":
      return "تشكيل مختلف";
    case "close":
      return "قريبة";
    case "extra":
      return "كلمة زائدة";
    default:
      return "صحيحة";
  }
}

/** يُضاف خطأ واحد إلى السجل، أو يزيد عدّاد خطأ موجود بنفس الكلمة والنوع. */
function push(
  log: MistakeEntry[],
  entry: Omit<MistakeEntry, "id" | "count">,
): MistakeEntry[] {
  const id = `${entry.kind}|${entry.correct}`;
  const index = log.findIndex((item) => item.id === id);
  if (index === -1) {
    return [...log, { ...entry, id, count: 1 }];
  }
  const next = log.slice();
  next[index] = { ...next[index], count: next[index].count + 1, heard: entry.heard ?? next[index].heard };
  return next;
}

/** يدمج نتيجة آية في سجل الجلسة. الأخطاء الوحيدة التي تُسجّل: خاطئة، ناقصة، تشكيل، وزائدة. */
export function addMistakes(
  log: MistakeEntry[],
  verse: PageVerse,
  result: RecitationResult,
): MistakeEntry[] {
  let next = log;

  result.words.forEach((word, index) => {
    if (word.status === "ok" || word.status === "close") return;
    const pageWord = verse.words[index];
    next = push(next, {
      kind: word.status,
      correct: word.raw,
      heard: word.heard,
      wordId: pageWord ? pageWord.id : null,
      verseKey: verse.key,
    });
  });

  for (const extra of result.extras) {
    next = push(next, {
      kind: "extra",
      correct: "—",
      heard: extra.raw,
      wordId: null,
      verseKey: verse.key,
    });
  }

  return next;
}

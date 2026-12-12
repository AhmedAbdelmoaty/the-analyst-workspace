import type { Language } from "./config";

/**
 * Central translation dictionary. English is the source of truth for keys;
 * every other language must provide the same keys (enforced by the type).
 */
const en = {
  "brand.name": "The Analyst",
  "brand.tagline": "AI Data Analyst",
  "language.switcherLabel": "Language",
  "hero.title": "Turn your data into decisions.",
  "hero.description":
    "Upload an Excel or CSV dataset as the starting point for dashboards and evidence-based insights.",
  "upload.title": "Drag and drop your file here",
  "upload.dropActive": "Drop the file to select it",
  "upload.or": "or",
  "upload.browse": "Browse Files",
  "upload.inputLabel": "Choose a data file",
  "upload.formatsLabel": "Supported formats",
  "file.selectedLabel": "Selected file",
  "file.replace": "Replace",
  "file.remove": "Remove",
  "error.unsupportedFormat": "This file type is not supported. Please choose an XLSX or CSV file.",
  "error.emptyFile": "This file is empty. Please choose a file that contains data.",
  "analysis.action": "Analyze Data",
  "analysis.unavailable": "Analysis is not available yet.",
} as const;

export type TranslationKey = keyof typeof en;
type Dictionary = Record<TranslationKey, string>;

const ar: Dictionary = {
  "brand.name": "The Analyst",
  "brand.tagline": "محلل البيانات بالذكاء الاصطناعي",
  "language.switcherLabel": "اللغة",
  "hero.title": "حوّل بياناتك إلى قرارات.",
  "hero.description":
    "ارفع ملف Excel أو CSV ليكون نقطة البداية للوحات المعلومات والرؤى المبنية على الأدلة.",
  "upload.title": "اسحب الملف وأفلته هنا",
  "upload.dropActive": "أفلت الملف لاختياره",
  "upload.or": "أو",
  "upload.browse": "تصفّح الملفات",
  "upload.inputLabel": "اختر ملف بيانات",
  "upload.formatsLabel": "الصيغ المدعومة",
  "file.selectedLabel": "الملف المحدد",
  "file.replace": "استبدال",
  "file.remove": "إزالة",
  "error.unsupportedFormat": "نوع الملف غير مدعوم. يرجى اختيار ملف بصيغة XLSX أو CSV.",
  "error.emptyFile": "هذا الملف فارغ. يرجى اختيار ملف يحتوي على بيانات.",
  "analysis.action": "تحليل البيانات",
  "analysis.unavailable": "التحليل غير متاح حالياً.",
};

export const translations: Record<Language, Dictionary> = { en, ar };

export function translate(language: Language, key: TranslationKey): string {
  return translations[language][key];
}

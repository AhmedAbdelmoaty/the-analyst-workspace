export const LANGUAGES = ["en", "ar"] as const;

export type Language = (typeof LANGUAGES)[number];
export type Direction = "ltr" | "rtl";

export const DEFAULT_LANGUAGE: Language = "ar";
export const LANGUAGE_STORAGE_KEY = "the-analyst.language";

interface LanguageMeta {
  /** Short code shown in the compact switcher. */
  shortLabel: string;
  /** Name of the language, written in that language. */
  nativeName: string;
  direction: Direction;
  /** Locale for Intl formatting. Arabic keeps Latin digits for business data. */
  locale: string;
}

export const LANGUAGE_META: Record<Language, LanguageMeta> = {
  en: { shortLabel: "EN", nativeName: "English", direction: "ltr", locale: "en" },
  ar: { shortLabel: "AR", nativeName: "العربية", direction: "rtl", locale: "ar-u-nu-latn" },
};

export function isLanguage(value: unknown): value is Language {
  return typeof value === "string" && (LANGUAGES as readonly string[]).includes(value);
}

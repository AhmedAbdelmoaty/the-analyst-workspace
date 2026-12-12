import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";

import {
  DEFAULT_LANGUAGE,
  LANGUAGE_META,
  LANGUAGE_STORAGE_KEY,
  isLanguage,
  type Direction,
  type Language,
} from "./config";
import { translate, type TranslationKey } from "./translations";

interface LanguageContextValue {
  /** The selected language. Pass this to future AI requests so insights match the UI. */
  language: Language;
  direction: Direction;
  locale: string;
  setLanguage: (language: Language) => void;
  t: (key: TranslationKey) => string;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

export function LanguageProvider({ children }: { children: ReactNode }) {
  // The server always renders the default language; the saved choice is applied after hydration.
  const [language, setLanguageState] = useState<Language>(DEFAULT_LANGUAGE);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
      if (isLanguage(stored)) setLanguageState(stored);
    } catch {
      // Storage can be unavailable (private mode); the default language stays.
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = LANGUAGE_META[language].direction;
  }, [language]);

  const setLanguage = useCallback((next: Language) => {
    setLanguageState(next);
    try {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, next);
    } catch {
      // Ignore: the choice still applies for this visit.
    }
  }, []);

  const value = useMemo<LanguageContextValue>(
    () => ({
      language,
      direction: LANGUAGE_META[language].direction,
      locale: LANGUAGE_META[language].locale,
      setLanguage,
      t: (key) => translate(language, key),
    }),
    [language, setLanguage],
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage(): LanguageContextValue {
  const value = useContext(LanguageContext);
  if (!value) throw new Error("useLanguage must be used inside <LanguageProvider>");
  return value;
}

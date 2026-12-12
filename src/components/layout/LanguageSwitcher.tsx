import { LANGUAGES, LANGUAGE_META } from "@/i18n/config";
import { useLanguage } from "@/i18n/LanguageProvider";
import { cn } from "@/lib/utils";

export function LanguageSwitcher() {
  const { language, setLanguage, t } = useLanguage();

  return (
    <div
      role="group"
      aria-label={t("language.switcherLabel")}
      dir="ltr"
      className="inline-flex shrink-0 items-center rounded-md border border-border bg-card p-0.5"
    >
      {LANGUAGES.map((code) => {
        const active = code === language;
        return (
          <button
            key={code}
            type="button"
            lang={code}
            aria-pressed={active}
            aria-label={LANGUAGE_META[code].nativeName}
            onClick={() => setLanguage(code)}
            className={cn(
              "h-10 min-w-11 rounded-[5px] px-2 text-xs font-semibold tracking-wide transition-colors sm:h-8",
              "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
              active
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {LANGUAGE_META[code].shortLabel}
          </button>
        );
      })}
    </div>
  );
}

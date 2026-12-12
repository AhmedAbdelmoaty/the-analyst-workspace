import { useLanguage } from "@/i18n/LanguageProvider";

import { LanguageSwitcher } from "./LanguageSwitcher";
import { PageContainer } from "./PageContainer";

export function AppHeader() {
  const { t } = useLanguage();

  return (
    <header className="border-b border-border bg-card">
      <PageContainer
        width="dashboard"
        className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2"
      >
        <div className="flex min-w-0 flex-col sm:flex-row sm:items-baseline sm:gap-2">
          <span className="truncate text-base font-semibold leading-tight text-foreground" dir="ltr">
            {t("brand.name")}
          </span>
          <span className="truncate text-xs leading-tight text-muted-foreground sm:border-s sm:border-border sm:ps-2 sm:text-sm">
            {t("brand.tagline")}
          </span>
        </div>
        <LanguageSwitcher />
      </PageContainer>
    </header>
  );
}

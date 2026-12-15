import { Sheet } from "lucide-react";
import { useLanguage } from "@/i18n/LanguageProvider";

import { LanguageSwitcher } from "./LanguageSwitcher";
import { PageContainer } from "./PageContainer";

export function AppHeader() {
  const { t } = useLanguage();

  return (
    <header className="border-b border-border bg-card">
      <PageContainer
        width="dashboard"
        className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground"><Sheet className="size-4" aria-hidden /></span>
          <span className="truncate text-base font-semibold leading-tight text-foreground" dir="ltr">
            {t("brand.name")}
          </span>
        </div>
        <LanguageSwitcher />
      </PageContainer>
    </header>
  );
}

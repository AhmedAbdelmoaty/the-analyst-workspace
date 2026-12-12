import { createFileRoute } from "@tanstack/react-router";

import { AppHeader } from "@/components/layout/AppHeader";
import { PageContainer } from "@/components/layout/PageContainer";
import { UploadWorkspace } from "@/components/upload/UploadWorkspace";
import { useLanguage } from "@/i18n/LanguageProvider";

const TITLE = "The Analyst — AI Data Analyst";
const DESCRIPTION =
  "Upload Excel or CSV datasets as the starting point for dashboards and evidence-based business insights.";

// The home route ships no og:image, so serve-time hosting can inject the
// project's social preview (explicit og:image or latest screenshot).
export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  const { t } = useLanguage();

  return (
    <div className="min-h-dvh bg-background">
      <AppHeader />
      <main>
        <PageContainer className="flex flex-col gap-4 py-4 sm:gap-6 sm:py-6">
          <div className="flex flex-col gap-2">
            <h1 className="text-2xl font-semibold leading-tight text-foreground sm:text-3xl">
              {t("hero.title")}
            </h1>
            <p className="max-w-2xl text-sm text-muted-foreground sm:text-base">
              {t("hero.description")}
            </p>
          </div>
          <UploadWorkspace />
        </PageContainer>
      </main>
    </div>
  );
}

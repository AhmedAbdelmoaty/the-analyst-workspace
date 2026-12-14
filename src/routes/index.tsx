import { createFileRoute } from "@tanstack/react-router";

import { AppHeader } from "@/components/layout/AppHeader";
import { CleanerWorkspace } from "@/components/cleaning/CleanerWorkspace";

const TITLE = "The Analyst — AI Data Cleaner";
const DESCRIPTION =
  "Clean Excel and CSV datasets with validated AI-assisted repairs and download a cleaned Excel file.";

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
  return (
    <div className="min-h-dvh bg-background">
      <AppHeader />
      <main>
        <CleanerWorkspace />
      </main>
    </div>
  );
}

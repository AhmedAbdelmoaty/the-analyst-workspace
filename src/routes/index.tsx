import { createFileRoute } from "@tanstack/react-router";

import { AppHeader } from "@/components/layout/AppHeader";
import { UploadWorkspace } from "@/components/upload/UploadWorkspace";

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
  return (
    <div className="min-h-dvh bg-background">
      <AppHeader />
      <main>
        <UploadWorkspace />
      </main>
    </div>
  );
}

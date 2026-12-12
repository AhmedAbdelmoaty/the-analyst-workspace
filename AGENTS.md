<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `get_connector_setup_url` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules (The Analyst)

- **Layers stay separate.** UI in `src/components/`, translations in `src/i18n/`, data processing in `src/data/` and `src/analysis/`, AI contracts in `src/services/ai/`. Why: the analysis engine and AI are built later without touching UI.
- **All user-facing text comes from `src/i18n/translations.ts`** via `useLanguage().t`. Never hard-code copy or duplicate a page per language. Why: one dictionary keeps English and Arabic in step.
- **Use logical CSS only** (`ms-`, `ps-`, `text-start`, `border-s`), never left/right utilities. Why: one layout serves LTR and RTL.
- **Numbers come from deterministic TypeScript in `src/analysis/`;** AI only interprets verified results and receives the selected `language`. Why: no invented figures.
- **AI calls run server-side only** (`createServerFn` + `*.server.ts`) behind the `InsightProvider` interface. Why: keys stay off the browser and providers stay swappable.
- **No mock dashboards, fake metrics or simulated AI output.** Why: the product must never show misleading results.
- **Page widths use `container-workspace` (900px) and `container-dashboard` (1440px)** from `src/styles.css`; spacing steps are 4/8/12/16/24px. Why: consistent, space-efficient layouts.
- **No Python, external servers or extra databases.** Why: the app deploys on Lovable hosting as-is.

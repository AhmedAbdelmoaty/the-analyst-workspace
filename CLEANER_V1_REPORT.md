# The Analyst — Cleaner V1 status

## Implemented

- Arabic-first Upload → Clean → Download workspace with English switching, first-use authorization for external AI processing, five real processing stages, a concise partial-cleaning state, and no visible legacy analytics or technical AI controls.
- Local XLSX/CSV ingestion scans workbook sheets and candidate headers. Recognized cleaning audit and transformation-history sheets are excluded from automatic selection. The chosen business table drives cleaning, preview, review, and export.
- Deterministic cleaning preserves the source file and identifiers; handles blank or repeated headers, blank and repeated-header rows, safe text/number/date conversion, supported category case and AI-supported spelling corrections, and explicit-rule duplicate or total repairs. Ambiguous or unusual values remain available for review.
- One bounded Groq planning call selects a validated table/header and proposes semantic repairs. Its decisions only use supported operations. Server-side errors are logged as status codes without credentials or spreadsheet contents. When planning fails, the downloadable result is marked partial.
- The previous flow rejected an AI-selected table whenever it differed from the initially highest-scored candidate, then reported AI as unavailable. The candidate is now resolved and cleaned before applying the validated plan. The exact historical provider response was not retained, so this is a confirmed failure path rather than a claim about that response.
- The download is a single-sheet XLSX containing the cleaned business data only. Its filename has one `_cleaned` suffix. Before/after preview uses original row references; review decisions update the data, counts, and export, with undo.

## Verification

| Criterion | Status | Result |
| --- | --- | --- |
| Focused cleaning, planning, and UI regressions | PASS | 14 tests pass, including re-upload of a workbook with a larger audit sheet, header and table choice, even-number median, issue-count reconciliation, manual correction/export, Arabic/English UI, authorization, partial status, and access to all 35 review items. |
| Real application-level AI workflow | PASS | In local development, an authorized upload of the previous synthetic cleaned workbook returned a valid server-side Groq plan and a full-success result. The actual business table was selected; the preview showed `Order ID`, `City`, `Quantity`, `Unit Price`, `Total`, `Date`, six data rows, and readable dates. No fresh AI request was made after this check. |
| XLSX download and reopening | PASS | The downloaded `cleaner-ai_cleaned (1).xlsx` reopened with only `Cleaned data`; seven rows including headers; `001` remained text, total `70` was numeric, and the date was a date cell. |
| Honest AI fallback | PASS | A focused UI test forces a planner failure and verifies the partial-cleaning heading while keeping download available. |
| TypeScript and production build | PASS | `bunx tsc --noEmit` and `bun run build` succeeded on this revision. |
| Production AI access | BLOCKED | Production AI remains disabled pending enforceable server-side authentication and abuse limits plus the production secret. The Cloudflare-compatible build succeeds; deployment was not attempted. |
| Broad cleaning accuracy | NOT TESTED | No large external corpus was used. No incorrect repairs were observed in focused synthetic fixtures; ambiguous dates, missing salaries/prices, unverified duplicate IDs, and unusual valid observations remain unresolved or preserved. |

## Limits and local use

File limit: 5 MB; 20 sheets; 10,000 rows and 50 columns in the selected table. Conventional tables are supported. Complex merged headers, pivot layouts, and multiple interleaved tables may require source selection or remain unsupported. Only the selected business table is exported; unrelated workbook sheets and presentation features are outside the cleaned dataset.

Run `bun install` if needed, then `bun run dev -- --host 127.0.0.1` and open `http://127.0.0.1:8080/`. Keep `GROQ_API_KEY` in ignored `.env.local`; no key or token is entered in the UI. Upload an XLSX or CSV file, authorize external processing on first use, select **تنظيف البيانات**, inspect the result, and download the XLSX. For a local sample, upload `src/test/fixtures/cleaner-ai.csv`; re-upload the exported file to verify that the business table remains selected.

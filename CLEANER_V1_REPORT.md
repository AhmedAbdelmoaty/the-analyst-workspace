# The Analyst — AI Data Cleaner V1

## Implemented

- The home page now opens only the bilingual cleaner: upload, optional context and AI disclosure, actual processing stages, optional table/review choice, and cleaned XLSX download. Legacy analytics code remains internal and is not mounted or called.
- Browser-local Excel/CSV ingestion scans every sheet for conventional tables and candidate headers, including headerless tables. Limits: **5 MB, 20 sheets, 10,000 data rows, 50 columns** per selected table.
- Conservative cleaning: generated unique headers; blank/repeated-header row exclusion; source-position audit; whitespace and supported case normalization; Arabic/Western numeric text and unambiguous dates; identifier/leading-zero preservation; ambiguous-value review; verified quantity × unit-price reconstruction; exact/repeated-key detection; subtotal and IQR anomaly flags. Exact duplicates are removed only when a unique-record rule is explicitly supplied and the duplicate rows agree.
- Groq GPT-OSS 120B receives bounded, privacy-filtered metadata through a native TanStack server function. Its strict structured plan is validated before low-risk city/department spelling repairs are applied. Mean, median, mode, constant, and fill-up/down suggestions require user review. Invalid or unavailable AI falls back to local cleaning and is disclosed.
- The XLSX contains typed **Cleaned data** and **Cleaning audit** sheets. Formula-like strings are neutralized. The original upload is never modified. The output does not preserve original formatting, formulas, charts, macros, or unrelated sheets.

## Verification and acceptance

| Criterion | Status | Evidence |
| --- | --- | --- |
| Deterministic sales, HR, property, and headerless fixtures | PASS | Five focused tests pass. Sales selects the raw sheet and row-3 header, preserves `001`, parses Arabic quantity, reconstructs `70`, and removes an exact duplicate only with an explicit unique-key rule. HR retains repeated employee records and missing salary. Property preserves ambiguous date, missing price, outlier, and distinct New Cairo. Headerless first row survives; formula injection is neutralized. |
| Deterministic versus AI-assisted category correction | PASS | Deterministic result retains `Cario`; validated AI-plan test changes it to `Cairo` while retaining `New Cairo`. Invalid column references are rejected. |
| Real application-level AI workflow | PASS | On synthetic `src/test/fixtures/cleaner-ai.csv`, the local UI invoked the server-side Groq planner and showed the cleaned result without the AI-unavailable notice. The preview contained corrected `Cairo`, preserved `New Cairo`, and reconstructed `70`. One workflow was initiated; the provider permits at most one retry. |
| Actual XLSX download and reopening | PASS | Downloaded `cleaner-ai_cleaned.xlsx` reopened with `Cleaned data` and `Cleaning audit`; six records; `001` remained text, total `70` was numeric, and the date was a Date cell. |
| TypeScript and Cloudflare production build | PASS | `bunx tsc --noEmit` and `bun run build` succeeded. |
| Production AI access | BLOCKED | AI is intentionally disabled outside same-origin loopback development. Production needs enforceable server-side authentication, abuse limits, and deployment secrets before AI can be enabled. |
| Broad cleaning accuracy | NOT TESTED | No large external corpus was used. No incorrect repairs were observed in the focused fixtures; unresolved ambiguous dates, missing salaries/prices, and unverified repeated IDs were preserved. |

## Known limits

Conventional rectangular tables are supported. Merged headers, pivot layouts, several interleaved tables without blank separation, and ambiguous headerless structures may need manual source-table selection or cannot be cleaned safely. AI receives aggregate numeric summaries except for columns with sensitive names; entered context is transmitted after basic email/phone redaction. Sensitive content should not be entered in context. Review recommendations are never applied without a user decision. Category auto-correction is limited to strongly supported city/department variants. Production AI remains unavailable pending access control.

## Local use

1. Start with `bun install` (if dependencies are absent), then `bun run dev` and open the local URL shown by Vite (normally `http://localhost:8080/`). Keep the existing server-side `GROQ_API_KEY` in ignored `.env.local`; no key or demo token is entered in the UI.
2. Upload an XLSX or CSV file, optionally describe the dataset, leave AI selected if you agree to the disclosure, and click **Clean My Data**. If several plausible source tables appear, choose one. Download the result; review or preserve ambiguous cases without blocking the download.
3. For a safe manual check, upload `src/test/fixtures/cleaner-ai.csv`. Expect six rows, `Cario` corrected to `Cairo` when AI succeeds, `New Cairo` retained, and final total `70`. Reopen the downloaded workbook to inspect both sheets.

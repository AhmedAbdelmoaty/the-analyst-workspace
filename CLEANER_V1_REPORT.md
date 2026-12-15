# The Analyst — Cleaning Agent V1 report

## Checkpoints and implementation

- Starting commit: `8d8f86797d2e43b9f89eef696daa64768997659b`. Final implementation checkpoint: `6f1f6ce` (after checkpoints `59924cc`, `7ee81b8`, `ade57b5`, and `30f009e`). These commits are local; nothing was pushed or published.
- Preserved React, TypeScript, TanStack Start, Bun, the Lovable Cloudflare build, Groq GPT-OSS 120B, local XLSX/CSV parsing, Arabic-first localization, and the existing private analytics code. The visible product remains Upload → Clean → Download.
- One structured AI planner chooses supported tables, semantics, category mappings, conditional missingness, reviewable statistical treatments, consistency checks, investigations, and bounded format interpretations. Deterministic code validates and executes decisions, verifies source references and changes, and exports only the cleaned business sheet. It never executes generated code.
- Repaired conditional blank validation, date parsing, independent duplicate groups, integer-safe recommendations, per-cell category review counts, and suspicious outlier classification. Added explicit duplicate exclusion with undo, separate compact results/review views, a repair summary, and a real indeterminate processing state.
- Validated plans are reused in the browser session by file-content hash, context, language, model, and policy version. Rejected or incomplete plans are not stored as completed work. Users can request a fresh check. Production AI remains restricted.

## Measured verification

| Criterion | Status | Result |
| --- | --- | --- |
| Real application-level AI | PASS | Four Groq HTTP 200 responses produced validated plans. The final logistics run used one request (6.552 s) and showed 243 found / 58 fixed / 185 remaining. |
| Root cause of inconsistent runs | PASS | The old 216 / 30 / 186 screenshot exactly matched deterministic fallback. A later run applied one valid plan, then its optional follow-up hit HTTP 429. The original `invalid_request` was a 4xx rejection; detailed provider reason was not retained. The old conditional validator also rejected valid blank-status groups. |
| Stable replay versus fresh generation | PASS | One fresh maintenance-ticket plan gave 6 / 3 / 3; re-uploading the same file and context replayed that plan without another Groq request and produced 6 / 3 / 3. Two genuinely fresh plans differed: the first missed ten expected blanks and gave 16 / 3 / 13. Fresh model output is not guaranteed identical. |
| Independent fixture: values and preservation | PASS | Deterministic baseline was 14 / 0 / 14. An AI-assisted download reopened as one sheet with 22 records. All 15 predefined checks passed: business headers, exact duplicate removal, conflicting record retention, category correction, distinct-zone retention, identifier/number/date types, invalid-date and blank preservation, and unchanged source file. No incorrect exported value was found in these checks. |
| Conditional missingness | PASS | The fresh plan correctly excluded ten expected open-ticket blanks and left three issues for review. The first valid plan missed those ten blanks, so semantic classification remains model-dependent. |
| Format, statistics, and duplicate safety | PASS | Focused tests cover equal day/month dates, contextual date order, numeric-separator decisions, identifier preservation, integer-safe proposals, verified reconstruction, conflicting duplicate retention, manual exclusion, undoable source state, and issue-count reconciliation. |
| Export and re-upload | PASS | The logistics download reopened with one business sheet, 486 rows including headers, 14 columns, 813 date cells and 1,929 number cells. The UI preview showed business columns rather than the prior processing log. Earlier export/re-upload fixture tests also passed. |
| Final code checks | PASS | `bunx tsc --noEmit`, 28 focused cleaning/UI tests, and `bun run build` passed. The production build used the Cloudflare module preset. |
| Live adaptive second-plan improvement | NOT TESTED | A real optional second request hit HTTP 429; focused mocked tests verify bounded replan and preservation paths. No claim of measured live improvement is made. |
| Production public AI | BLOCKED | The current server guard allows authorized same-origin loopback development only. Lovable still needs enforceable user authorization, per-user quotas/rate limits, and abuse protection before public AI access. |

Six external Groq requests were used for this task: four successful plans, one HTTP 429, and one earlier `invalid_request` 4xx. Measured successful request latencies were 6.645, 6.552, 4.462, and 3.594 seconds. Logs contain request IDs, status classes, timing, token counts, and aggregate execution counts; they do not contain keys or raw records.

## Limits and local use

The supported selected table is limited to 5 MB files, 20 sheets, and 10,000 rows × 50 columns. Complex merged or interleaved tables, reference-based repairs without an authoritative source, group-specific statistical estimates, and context-heavy anomaly corrections remain limited. Statistical estimates require review. A genuinely fresh AI plan can miss or misclassify a condition; the first independent plan falsely left ten expected blanks in review. The logistics workbook was not compared with an owner answer key, so its full cleaning accuracy is not claimed.

Start locally with `bun run dev --host 127.0.0.1 --port 8080`, then open `http://127.0.0.1:8080/`. Keep the existing `GROQ_API_KEY` only in ignored `.env.local`; complete the separate first-use privacy authorization, upload an XLSX or CSV file, choose **تنظيف البيانات**, review if needed, and download the XLSX. To reproduce the independent fixture, upload `scripts/fixtures/maintenance-tickets.csv` with the description “Maintenance service tickets. Ticket Code is unique and identifies one ticket. Closed On is expected only for closed tickets.” Then run `bun scripts/cleaner-evaluation.ts "C:\path\maintenance-tickets_cleaned.xlsx"` with the actual downloaded path. Private-LAN URLs remain blocked by design. Do not enable production AI until the server-side controls above are in place.

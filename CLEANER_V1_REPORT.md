# The Analyst — Intelligent Cleaner V1

## Implemented

- Existing TanStack Start, Bun, Cloudflare, Groq GPT-OSS 120B, XLSX/CSV parsers, and single-sheet XLSX export remain in place. The only visible product is the Arabic-first Upload → Clean → Download workspace, with English switching and a separate first-use privacy screen.
- A single structured planner chooses supported table/header, semantic category corrections, missing-value rules, statistical suggestions, consistency checks, and optional local investigations. Six bounded investigation types inspect the complete local dataset. A follow-up request occurs only when new evidence could affect a decision. Invalid structured responses or rejected operations get at most one bounded replan. No generated code or free-text rules execute.
- Deterministic execution and post-batch verification check source references, changed cells, excluded records, cell types, shape, and reconciled issue counts. Optional notes are not defects; conditional expected blanks are removed from issue counts only when the AI proposes a supported rule and the full dataset confirms it. Unknown missing values remain. Verified business context is still required before reconstructing totals or removing duplicate records.
- Category correction now supports safe categorical columns beyond city/department, with spelling/frequency safeguards. Named-month dates such as `06-Sep-2025` are parsed as dates. Suspicious cross-column relationships are review findings only. Remaining issues are grouped with safe bulk preserve/approval, individual correction, and undo.
- Groq calls remain server-side. Local AI requires a same-origin loopback request; a LAN URL is deliberately rejected. Cleaner calls have no provider retry, and the local operation budget permits at most three external requests. Production AI remains disabled.

## Verification

| Acceptance criterion | Status | Evidence |
| --- | --- | --- |
| Authorized application-level AI cleaning | PASS | One local browser workflow on synthetic `cleaner-ai.csv` completed with a validated Groq plan: `Cario` became `Cairo`, a total became numeric `70` under the supplied business rule, `New Cairo` and ID `001` were preserved. The UI showed 2 found, 2 fixed, 0 remaining. |
| Final structured schema and real AI decision | PASS | Three measured direct provider requests on synthetic metadata: HTTP 200 and valid plan; HTTP 200 but invalid structured response; HTTP 200 and valid plan. The final valid plan executed locally in 4.4 seconds, corrected one carrier spelling, preserved source/ID, and passed deterministic verification. |
| Conditional missingness | PASS | A known-result test proves pending records with consistently absent delivery dates are excluded from defects while delivered records and other required values remain reviewable. In the real direct AI sample, the model did **not** propose that rule, leaving two expected blanks unresolved; this is a measured missed classification. |
| Adaptive investigation and budget | PASS | Focused tests verify a selected local investigation leads to a second, useful plan; redundant investigation stays at one call; invalid structured output gets one bounded replan; provider `maxAttempts: 1` makes one fetch. The server also caps each local operation ID at three calls. |
| Grouped review and issue counts | PASS | Tests cover access to all 35 remaining issues, bulk preserve without falsely increasing fixed count, manual correction/export, undo, and count reconciliation. |
| XLSX export/reopen | PASS | The application download reopened with only `Cleaned data`, six records, business headers, text ID `001`, numeric total `70`, and an actual date cell. Re-upload of a cleaned workbook does not select a legacy audit sheet. |
| Focused regressions, TypeScript, production build | PASS | 23 focused tests, `bunx tsc --noEmit`, and `bun run build` passed. |
| Exact count of all development Groq requests | NOT TESTED | Three direct requests were logged. The successful browser workflow preceded request-count logging; its orchestration/provider caps bound it to 1–3 requests. Total development use was therefore 4–6 requests, within the six-request ceiling, but its exact value was not retained. |
| Final revision rerun through browser | NOT TESTED | The browser workflow preceded the last bounded verification and diagnostic refinements; final schema, execution, tests, and build were verified separately. No second browser session was used. |
| Production AI access | BLOCKED | Add enforceable server-side user authorization, per-user rate/quota limits backed by suitable supported state, and `GROQ_API_KEY` in Lovable Secrets before enabling AI publicly. The local in-memory operation counter is not a production abuse-control mechanism. No deployment or push was performed. |

## Limits and local use

Supported files: XLSX/CSV up to 5 MB, 20 sheets, and 10,000 rows × 50 columns in the selected table. Complex merged/pivot/interleaved tables may need manual selection or remain unsupported. Only the selected business table is exported. Statistical imputation needs user approval; ambiguous numbers/dates, unverified duplicates, distinct entities, and unusual values are preserved. Generic currency/unit conversion and broad domain-rule inference are not automatic. The direct AI sample shows that the model can still miss a valid conditional missingness rule.

Start with `bun install` if needed, then `bun run dev -- --host 127.0.0.1` and open `http://127.0.0.1:8080/`. Keep the existing key only in ignored `.env.local`. First-use privacy authorization is separate from the cleaning screen; accepted users upload, select **تنظيف البيانات**, and download the XLSX. A private-LAN URL is blocked by design; use a protected loopback tunnel for remote local testing. The optional `bun --env-file=.env.local scripts/cleaner-schema-check.ts` makes one real Groq request on synthetic data.

# The Analyst — Cleaning Agent V1 acceptance

The local application now supports a complete Arabic-first cleaning journey, with English switching, a three-stage workspace, and separate views for completed repairs, proposed actions and unresolved problems. The default download is a single business worksheet. Approved estimates are highlighted in Excel and have a separately downloadable location record. The original upload stays unchanged.

## Checkpoints

Started at `bee73ca19f4f4f9e20f8565dc8a77adc161e94af`. Phase 1 evidence and decision engine landed at `62cb036`. The redesigned workspace landed at `954c888`. The final correctness checkpoint is `eb6445b`, followed by the acceptance and diagnostic checkpoint. These commits are local.

## Findings and measured quality

The earlier 216 / 30 / 186 run matched deterministic fallback on its revision. Historical server logs established a valid first plan followed by a 429. The older invalid request and precise decisions behind the owner’s other totals lack sufficient diagnostic detail. On the starting revision for this goal, the logistics fallback selected the dispatch register and returned 195 / 30 / 165. The final baseline diagnostic selected the same table and retained 485 business rows, producing 194 / 30 / 164 with identical fingerprints on two executions. The earlier and current metrics reflect different validation and counting policies. The logistics workbook was handled locally without the blind answer key.

The first live equipment plan made both expected spelling/case repairs and left 11 expected blanks in review. Two later responses finished but failed the application schema. After the response instructions were shortened and the conditional evidence was ranked, a live plan recognized all 11 expected blanks and left the genuinely missing close date visible. Independent generations subsequently differed in whether they recommended or applied the spelling correction. Replay of an accepted plan gave identical values and types.

| Independent fixture and run | Deterministic baseline | Live findings | Safe automatic repairs | Export verification |
| --- | --- | --- | --- | --- |
| Equipment inspection, redesigned browser | 19 findings, 0 fixed | 10 findings, 1 fixed, 6 proposed, 3 unresolved, 11 expected blanks | 1/2. The remaining typo was proposed for approval | 24 records, one sheet, matching headers. Identifiers, impossible date, ambiguous values, sparse record, conflicting record and signed numbers survived |
| Maintenance tickets, redesigned browser | 13 findings, 0 fixed without business context | 6 findings, 3 fixed, 0 proposed, 3 unresolved, 10 expected blanks | 3/3 including explicit-key deduplication | 22 records. 15/15 expected value, cell-type and preservation checks |
| Maintenance tickets, latest fresh browser run | Same fixture | 6 findings, 2 fixed, 1 proposed, 3 unresolved, 10 expected blanks | 2/3. The zone typo was proposed instead of applied | 22 records. 14/15 checks before optional approval |

The two representative redesigned-browser runs detected 16/16 predefined defects or review-worthy ambiguities, with zero false positives among those recorded findings. They correctly executed 4/5 predefined safe automatic repairs, for 80% coverage and 4/4 observed repair precision. The later fresh maintenance run demonstrates that coverage varies. The model left a valid correction for review rather than changing a distinct label. These measurements apply to two small fixtures and do not establish accuracy on arbitrary workbooks.

Nine external requests were logged. Seven passed server-side plan validation and two failed application schema validation. Measured response latencies in request order were 4.420, 6.475, 5.753, 5.280, 5.212, 3.379, 4.033, 3.482 and 3.941 seconds. The isolated shell client could not decode the response for the 4.033-second call. The browser verified the integrated path. A second shell approach failed before making an external request.

## Acceptance

| Criterion | Status | Evidence |
| --- | --- | --- |
| Real structured AI decisions and local execution | PASS | The audited browser runs applied category repairs and conditional blank decisions. Repeated unverified asset records stayed in the workbook. The confirmed ticket key removed the exact copy and retained the conflicting record. |
| Ranked evidence and safe missing-value handling | PASS | Full-table conditional association ranks the meaningful status ahead of unrelated columns. The accepted product runs left 11 and 10 expected blanks out of review. Tests reject imputation of an incomplete row, a date, an identifier, and a fractional count. |
| Typed operations and verification | PASS | Tests cover structural and sparse ingestion, signed Arabic numbers, mixed dates, safe format interpretations, verified reconstruction, conflicting and exact duplicates, subgroup estimates, and cross-column rechecking after edits. Per-plan counts are logged for applied, proposed, preserved and rejected decisions without cell contents. |
| Adaptive subgroup reasoning in a live second request | NOT TESTED | The integration test sends a model-selected subgroup summary to a second plan, computes different median estimates locally, approves them as one group, and leaves the subgroup without adequate observations unresolved. |
| Replay and partial state | PASS | Re-uploading the equipment fixture in English after the Arabic run used zero external calls. Reopened worksheets matched after undo and replay. The rejected-response run showed partial completion with download available. |
| Workflow, outcome pages, and accessibility | PASS | Authorized synthetic upload opened directly. The stage stepper, all three result views, real preview, conditional recommendations, English/Arabic directions, and narrow viewport were exercised. The browser had reduced motion enabled and correctly suppressed motion in this test. CSS defines the moving indeterminate bar for standard motion preferences. |
| Visible animated bar with reduced motion disabled | NOT TESTED | The browser session reported an active real stage and requested reduced motion. |
| Group action, exceptions, undo and actual export | PASS | Browser approval wrote numeric 1.25 and 2.5 from one format interpretation. Undo restored both text values in a separate actual XLSX. The component test covers leaving one duplicate as an exception and undoing the group action. |
| Final focused tests and Cloudflare build | PASS | 36 focused tests, `bunx tsc --noEmit`, and `bun run build` passed. Existing Vite and TanStack deprecation notices remain. |
| Public AI on Lovable | BLOCKED | The native server function still restricts requests to same-origin loopback development. Public activation needs enforceable server-side account or demo authorization, durable per-user quotas and rate controls, abuse protection, and the key in Lovable Secrets. |

Limits include selected conventional tables only, up to 5 MB, 20 workbook sheets and 10,000 rows × 50 columns. The default export does not reproduce unrelated sheets or original workbook formatting. Arbitrary reference lookups require a trusted reference that the current workflow does not collect. Ambiguous semantic decisions, unfamiliar structures and unsupported data patterns remain subject to review. Statistical estimates require approval. No files were pushed to GitHub or published.

## Local startup and verification

Run `bun install` if dependencies are missing, then `bun run dev --host 127.0.0.1 --port 8080`. Open `http://127.0.0.1:8080/`. Leave the existing `GROQ_API_KEY` in ignored `.env.local` and authorize external processing on first use.

For the two committed synthetic fixtures only, set `$env:VITE_CLEANER_SYNTHETIC_TEST = '1'` in PowerShell before starting the same loopback command. Use no description or one of these exact verified descriptions:

- Equipment fixture `scripts/fixtures/equipment-inspections.csv`. “Synthetic equipment inspections for analysis. A completion date is expected for completed inspections only. A single asset may have multiple inspections.”
- Maintenance fixture `scripts/fixtures/maintenance-tickets.csv`. “Maintenance service tickets. Ticket Code is unique and identifies one ticket. Closed On is expected only for closed tickets.”

Check an exported file with `bun scripts/verify-equipment-output.ts "C:\path\equipment-inspections_cleaned.xlsx"` or `bun scripts/cleaner-evaluation.ts "C:\path\maintenance-tickets_cleaned.xlsx"`. Only the two recognized fixture contents and listed descriptions are pre-authorized by synthetic mode. Other files or descriptions still require the normal authorization screen.

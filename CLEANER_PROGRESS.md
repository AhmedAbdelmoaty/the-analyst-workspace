# The Analyst — cleaning progress

## Starting checkpoint

- Git HEAD: `8d8f86797d2e43b9f89eef696daa64768997659b`; working tree clean before this task.
- The locally available `Blind_Logistics_Challenge.xlsx` was read only. No answer key was opened and no workbook contents were sent externally.

## Baseline reproduction

- The deterministic candidate selector chose `Dispatch register`, header row 6, data rows 7–495, 14 columns. It excluded the overview and prior processing log from automatic selection.
- Baseline cleaning produced 485 retained rows, **216 found / 30 fixed / 186 remaining**, matching the owner's second screenshot exactly. Breakdown: 168 missing, 7 ambiguous, 4 duplicate, 26 category, 7 unusual/invalid, 4 structural findings. Eight source rows were excluded or outside the selected table; verification passed.
- This strongly indicates that the second screenshot represents deterministic-only fallback. It does **not** yet prove which AI stage failed. The first screenshot's different counts remain unexplained pending safe request-level diagnostics.
- The baseline evidence package is 16,450 characters; input size alone is not yet evidence of a provider-limit failure.
- A second deterministic run produced the same 16-character fingerprint `67bc3edf8463b7bf` and identical counts.
- The 154 blank Delivery Date cells are strongly associated with Delivery Status: Delivered 0/321 blank, In Transit 91/92 blank, Returned 35/35 blank, and Cancelled 24/24 blank. The current rule validator compares each status against *all* other statuses and requires every row in its group to be blank, so it rejects plausible expected-blank groups when several statuses legitimately share that pattern. This is a confirmed correctness defect; the intended fix must still preserve potentially exceptional rows and genuine missing dates.

## Milestone A — application-level AI diagnosis

- The application-level request to Groq returned HTTP 200 in 6.6 seconds with a valid structured plan (14 category proposals, 11 missing-value rules, 5 investigations). Prompt and completion usage were 5,610 and 2,740 tokens. The subsequent optional investigation request returned HTTP 429. The app honestly marked that run partial and kept the accepted first-stage repairs.
- An earlier local run returned `invalid_request`; the prior server did not expose enough safe diagnostics to distinguish a local size rejection from a provider 400. New diagnostics record request stage, HTTP status, safe rejection class, latency, and token counts without logging credentials or spreadsheet values.
- Exact external request count for this task is at most three so far: one successful plan, one 429 follow-up, and one earlier request that may have been rejected locally before transmission.

## Milestone B — bounded workflow and correctness

- Accepted plans are cached for the current browser operation and replayed on retry. The server still enforces a maximum of three calls per operation. Routine investigations already represented in initial evidence no longer trigger a redundant follow-up. A second request remains available for changed table selection, rejected operations, or novel decision-relevant evidence.
- Conditional missing-value rules now validate each status against a substantially observed comparison status. Multiple legitimate blank statuses can be recognized without suppressing a missing value in the observed status.
- Equal day/month dates parse correctly. Ambiguous local dates are resolved only when at least two consistent unambiguous values establish column order. Exact duplicate rows are removed per verified unique key, while conflicting rows stay for review.
- Suspicious statistical outliers remain unchanged and are kept as observations rather than counted as confirmed data defects. Category review issues are counted per affected cell so bulk and individual decisions reconcile.
- The results and review are separate compact views. The results view has a concise repair summary; the review view keeps all remaining counted issues accessible.
- Focused TypeScript check and 23 cleaning/UI tests passed. The local workbook still selected `Dispatch register` with header row 6 and 485 retained rows. Updated deterministic counts: 206 found / 30 fixed / 176 remaining. The source workbook was not modified.

## Next checks

- Completed. Local implementation checkpoints: `59924cc` (diagnosis and baseline fixes), `7ee81b8` (bounded decisions and evaluation), `ade57b5` (reviewed-outcome labels), `30f009e` (persistent result header and repair examples), and `6f1f6ce` (safe single-word category variants). No push or publication.

## Milestones C–H — final verification

- A final application-level AI plan on the logistics regression workbook returned HTTP 200 in 6.552 seconds. The app completed with 243 found / 58 fixed / 185 for review and retained 485 business rows. The actual download reopened as one `Cleaned data` sheet with 486 rows including headers, 14 columns, 813 date cells, and 1,929 number cells; the preview showed the business headers, not the prior processing log.
- A fresh independent maintenance-ticket CSV was defined before testing: 23 input records, 10 expected blank closure dates, one genuinely missing closure date, one invalid calendar date, one exact duplicate, one conflicting duplicate, two category variants, and a distinct but similar zone. Deterministic baseline: 14 found / 0 fixed / 14 for review.
- The first live AI plan for this fixture returned HTTP 200 in 4.462 seconds and produced 16 found / 3 fixed / 13 for review. It made the expected three repairs but missed the 10 expected blanks. The downloaded XLSX reopened with one business sheet, 22 data rows, correct types, and all 15 independently defined value/preservation checks passing. This run is **not** counted as perfect issue classification.
- An explicit fresh plan returned HTTP 200 in 3.594 seconds and classified the 10 expected blanks; the UI showed 6 found / 3 fixed / 3 for review. This proves that independent model generations can vary. Re-uploading the same fixture with the same context inside the session replayed the accepted plan and yielded the identical 6 / 3 / 3 result without another external request.
- The agent now offers validated date-order and numeric-separator decisions, with automatic execution only when full-column evidence is strong; otherwise it proposes review. It also prevents identifier copying and fractional statistical proposals for integer columns. Duplicate review can compare rows and explicitly exclude a record with undo. Severely incomplete records count once while their missing cells remain individually editable. The UI has separate compact result/review views and an indeterminate processing indicator.
- External AI usage for this task: six requests total. Four returned HTTP 200 with validated plans; one optional follow-up returned 429; an earlier first-run `invalid_request` was a provider-side client rejection (the bounded request was below the local 32,768-byte preflight cap). Exact earlier provider rejection details were not retained. Successful measured latencies: 6.645, 6.552, 4.462, and 3.594 seconds.
- Final `bunx tsc --noEmit` passed, 28 focused cleaning/UI tests passed, and `bun run build` passed with the Cloudflare module preset. The build emitted existing deprecation and Vite configuration warnings only.

## Remaining limits

- Fresh AI generations can disagree on optional/conditional missingness; accepted plans are stable only within the browser session cache. The model's semantic decision is not proof of correctness.
- The logistics regression workbook has no owner answer key available to this task, so its exact repair accuracy cannot be claimed. The independent fixture had no incorrect exported value in 15 checked properties, but the first AI plan had 10 false-positive missing issues.
- Statistical estimation is review-only. Group-specific statistical estimates, automatic reference lookup, complex workbook layouts, and stronger contextual anomaly decisions remain limited.
- Production AI is intentionally disabled by the loopback-only guard until Lovable has enforceable user authorization, quota/rate controls, and abuse protection. The secret remains server-side. No push or deployment occurred.

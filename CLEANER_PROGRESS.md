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

- Verify the updated real application workflow with one bounded run, inspect only safe server diagnostics, and reopen the downloaded workbook.
- Run the final production build, update the final V1 report, and perform a requirement audit. Do not push or publish.

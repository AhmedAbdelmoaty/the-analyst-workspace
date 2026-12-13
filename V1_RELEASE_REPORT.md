# The Analyst V1 release report

Starting checkpoint: `dfdbcb095846946094e640e0b8287785a247f5a2`. Final local checkpoint: the commit containing this report (`git rev-parse HEAD` at handoff). No push or publication.

## Acceptance status

| Area | Status | Evidence and limit |
| --- | --- | --- |
| Canonical results and stale insights | PASS | Dashboard starts from plan execution result; settings changes hide old insights. Sheet/file changes reset analysis state. |
| File parsing and quality | PASS | Real Arabic CSV and two-sheet XLSX fixtures; blank rows counted, malformed/empty inputs rejected. Limits: 5 MB, 10,000 rows, 50 columns, 20 sheets. |
| Deterministic analytics | PASS | Sales derived total 90 and North filter 30; HR salary average 200 and observed monthly averages 150/400 without summing; marketing spend 100 and a valid conversion rate 10%; finance revenue 300 and cost 110; aggregate margin 33.33%, North margin 20%. Invalid ratios and sums are suppressed. |
| AI planning and interpretation | PASS | One synthetic Groq plan selected revenue, cost, derived profit, category/trend/correlation; one interpretation returned five validated observations. Both used real Groq. Eight external requests total were consumed during diagnosis and verification; no further live calls made. |
| Actual application AI request | BLOCKED | The real provider workflow passed from the local verification script. The running TanStack server function and local secret visibility were verified separately without a Groq call. An end-to-end app AI request needs a new external request allowance; the eight-request limit was reached. |
| Automated dashboard and filters | PASS | Local fallback and validated AI plans select KPIs/charts. Browser upload and category filter changed displayed values; Arabic labels and mobile no-overflow check passed. Component tests verified fallback and aggregate KPIs after filtering. Two inline browser captures were inspected; no screenshots were saved to disk. |
| Security | PASS | `.env.local` is Git-ignored; the configured key is absent from public assets. The running server function denied an unauthorized call, and a temporary diagnostic confirmed key visibility after a valid token. The diagnostic was removed. The production bundle compiles AI access to an unconditional denial. Mocked tests covered bounded retries. |
| Production AI activation | BLOCKED | Requires enforceable server-side identity/access and durable abuse limits on Lovable hosting; a shared client token or per-Worker memory is insufficient. Secret configuration alone does not enable AI. |
| Final verification | PASS | Seven focused test files, 25 tests passed; `bunx tsc --noEmit` passed; `bun run build` passed for Cloudflare. A synthetic 10,000-row/50-column analysis took 613 ms locally. Build reported deprecation and bundle-size warnings. |

## Capabilities and limits

The browser keeps source rows local. Plans and AI evidence contain bounded metadata and computed results, with sheet names and category values redacted from the AI payload. Source cells are unchanged. Ambiguous dates/numbers need an explicit format choice; uncertain sums need confirmed semantics. Generic counts and detected subtotal rows do not trigger inferred quantity × unit price totals. Changed derived inputs remove stale calculated values. Aggregate derived KPIs support compatible totals, but do not produce derived chart series. Observed monthly sums and averages include sample sizes and do not claim complete periods. IQR outlier counts are unavailable when the spread is zero or observations are insufficient. Subtotals without recognizable labels, Arabic AI output, and performance on slow devices were not tested.

## Run and deploy

Locally: keep `GROQ_API_KEY` and a random `ANALYST_DEMO_ACCESS_TOKEN` in ignored `.env.local`, set `GROQ_MAX_OUTPUT_TOKENS=3072`, then run `bun run dev`. The controlled AI flow requires consent and the local demo token in the interface. Deterministic analysis works without AI.

For Lovable: configure `GROQ_API_KEY` as a Lovable Secret (and `GROQ_MAX_OUTPUT_TOKENS=3072` if overriding defaults). Before production AI can be enabled, add server-side identity/access enforcement and durable rate or budget controls compatible with Lovable's Cloudflare runtime, then verify the secret binding and complete an application-level AI request. Keep the existing production guard until those conditions pass.

Priority remaining work: production access protection; end-to-end application AI verification when a new request budget is approved; Arabic AI review and slow-device performance check.

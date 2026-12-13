# The Analyst V1 progress

- [x] P0: Keep the plan execution result and rendered dashboard on one canonical snapshot; prevent stale insights from appearing beside changed numbers.
- [x] P0: Guard AI access locally and keep production AI disabled until enforceable protection exists. Actual application AI runtime remains unverified.
- [x] P1: Improve safe data preparation, plan breadth, evidence quality, and automatic KPI/chart selection.
- [x] P1: Verify the upload-to-dashboard journey, filter change, and targeted Arabic/mobile layout. Post-fallback UI was not revisited under the two-session limit.
- [x] P2: Add known fixtures for sales, HR, marketing, finance, quality, CSV, and XLSX; run final focused checks.
- [x] Release: create an evidence-based report and local checkpoint commits; do not push or publish.

Starting HEAD: `dfdbcb095846946094e640e0b8287785a247f5a2`.

Checkpoint 1: initial dashboard renders the exact plan execution result; changed settings hide old insights and offer reanalysis. Rejected files leave active work intact; older failed requests cannot restore stale state. Local ignored demo token configured. Focused engine/plan tests and TypeScript check passed.

Checkpoint 2: row-level division cannot become an additive total. Monthly changes are explicitly observed-period comparisons; first/last observed dates no longer imply completeness. Focused engine, plan, and dashboard evidence tests passed.

Checkpoint 3: explicit number/date format selection in advanced controls; source cells stay unchanged. CSV blank rows reach the shared exclusion counter. Real CSV/XLSX fixtures, sales/HR/marketing/finance/quality tests, and known filtered sums pass. The planner now chooses up to three secondary indicators and three visualizations with strict validation. Primary cards follow those choices; the dataset counts moved into the overview. AI evidence prioritizes the planned measures and redacts sheet and category values. Focused tests and TypeScript check passed.

Checkpoint 4: aggregate ratios and differences use paired, compatible totals; aggregate KPIs recalculate with filters. AI findings select typed observations, while the UI renders factual values from deterministic evidence. Invalid trend directions are rejected. Localized AI failures, consent copy, and analysis progress were refined. Sheet changes require a fresh analysis. Mocked provider retry/security checks and focused calculation tests passed; TypeScript check passed.

Checkpoint 5: a real synthetic Groq plan and interpretation succeeded with 3,072 output tokens, selecting a revenue/cost/profit analysis and five validated findings. The first six external requests diagnosed strict-schema output budget and plan validation; the final two completed the workflow. The eight-request goal limit is reached. A conservative local fallback now derives quantity × unit price when supported. Final focused checks: 16 tests pass, TypeScript passes, Cloudflare production build passes. Desktop upload/filter and Arabic/mobile were inspected in two short browser sessions before the fallback change.

# The Analyst V1 progress

- [x] P0: Keep the plan execution result and rendered dashboard on one canonical snapshot; prevent stale insights from appearing beside changed numbers.
- [ ] P0: Verify guarded AI access and local runtime secret handling; keep production AI disabled until enforceable protection exists.
- [ ] P1: Improve safe data preparation, plan breadth, evidence quality, and automatic KPI/chart selection.
- [ ] P1: Verify the real upload-to-dashboard journey and targeted Arabic/mobile layout.
- [ ] P2: Add known fixtures for sales, HR, marketing, finance, quality, CSV, and XLSX; run final focused checks.
- [ ] Release: create an evidence-based report and local checkpoint commits; do not push or publish.

Starting HEAD: `dfdbcb095846946094e640e0b8287785a247f5a2`.

Checkpoint 1: initial dashboard renders the exact plan execution result; changed settings hide old insights and offer reanalysis. Rejected files leave active work intact; older failed requests cannot restore stale state. Local ignored demo token configured. Focused engine/plan tests and TypeScript check passed.

Checkpoint 2: row-level division cannot become an additive total. Monthly changes are explicitly observed-period comparisons; first/last observed dates no longer imply completeness. Focused engine, plan, and dashboard evidence tests passed.

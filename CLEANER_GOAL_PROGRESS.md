# Cleaner acceptance progress

Starting revision `bee73ca19f4f4f9e20f8565dc8a77adc161e94af` with a clean working tree.

| Priority | Acceptance evidence | Status |
| --- | --- | --- |
| Phase 1 baseline and diagnosis | Current logistics fallback selected Dispatch register at header row 6, retained 485 rows, and reported 195 detected / 30 fixed / 165 remaining. Fingerprint `0b0398131962f883`. Maintenance fixture fallback reported 14 / 0 / 14. | Baseline verified |
| Ranked evidence and semantic decisions | Regression ranks the relevant status after unrelated fields. The accepted equipment plan handled all 11 expected blanks, while one required blank and one impossible date remained. | PASS |
| Decision integrity and export | Tests cover different replacements, atomic failure, record exclusion, verified changes and estimate provenance. The real browser output reopened as a single business sheet with 24 records and matching headers. | PASS |
| Phase 1 live gate | Final pre-redesign equipment run returned a validated plan and correctly made 2 of 2 predefined safe semantic repairs. None of the explicitly checked valid values or records changed incorrectly. | PASS on independent fixture |
| Accepted plan replay | Deterministic replay passes locally. Browser replay with a language change is reserved for final verification. | In progress |
| Phase 2 | Dedicated fixed, proposed and unresolved views, outcome cards, animated execution stepper, bounded data/review tables, independent exclusions, bilingual copy, and atomic update/undo with refreshed export. Component groups and TypeScript verified. | Browser acceptance pending |
| Final acceptance | Verify the browser journey, export/reopen, TypeScript, focused tests, and production build. | Pending |

The current fallback count differs from the older 216 / 30 / 186 observation because the checked-in engine now parses more date formats, excludes statistical anomalies from defect totals, and counts severely incomplete rows once. Prior diagnostic logs established a valid plan followed by HTTP 429. The detailed cause of the earlier invalid request and the exact decisions behind the owner's other totals are unavailable.

## Phase 1 live evidence

Four external calls so far. The first accepted plan took 4.420 s, made two correct category repairs, and missed 11 expected blanks. The next two attempts returned HTTP 200 in 6.475 and 5.753 s with a normal finish reason but failed application schema validation. They yielded an honest partial result. The fourth call returned an accepted plan in 5.280 s after the prompt was shortened and response limits were made explicit. Its 10 detected findings included two verified repairs. The equipment baseline had 19 findings and no semantic repairs. The accepted plan recovered 100% of the two predefined safe semantic edits and both were correct. Ambiguities, the conflicting asset record, the sparse source record, and the unapproved exact duplicate were preserved. Both reopened outputs retained the original known valid values and identifiers. Fresh independent generations differed.

The current acceptance suite passed 32 focused tests and TypeScript. Final UI and delivery checks are pending. The logistics challenge remains local and its answer key was not accessed.

## Phase 2 checkpoint

Phase 1 is saved at `62cb036`. The redesigned workspace passes 34 focused tests and TypeScript. The interaction test applies an exact-duplicate group while leaving an exception, then undoes the decision. An additional ingestion probe verifies a sparse first record survives immediately below a recognised header. Synthetic mode requires an explicit development opt-in on loopback and matches fixture contents and permitted synthetic descriptions before bypassing the one-time authorization screen. Arbitrary files or descriptions still require authorization.

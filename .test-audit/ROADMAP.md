# Testing roadmap — realistic

The point is protection from bugs, regressions and silent UI breakage — not percentages. There is no
global coverage threshold and no target of 100% mutation score. Equivalent mutants are documented, not
hunted. A test exists only if it can fail for the reason its name states.

## Where we are (2026-11-28)

- 449 unit files / 5652 tests; 41 integration files / 245 tests (containers down on 2026-12-01).
- Unit coverage 92.05% lines / 87.74% branches (was 71.57 / 69.73 at the start of the hook/logic
  batches); integration raises the union further.
- Mutation ledger: 198 rows. Hooks, analysis tasks/logic, AI stages and writers, webhook routes,
  billing tasks, auth adapter, workspace resolution and the notification cache are campaign-covered.
- Persistence debt closed with three real-Postgres tests; U1 RTL/hook depth and P4 motion gates done.
- E1/V1 specs are written; execution is blocked on Doppler secrets (`GITHUB_APP_PRIVATE_KEY`), with a
  15-minute Playwright build window.
- UI: 5 jsdom/RTL files; 1 e2e spec; no visual regression coverage — colours/layout can regress silently.
- Remaining gaps: money/crypto branch depth, `src/proxy.ts` (e2e-level), thin TRPC wrappers
  (intentionally untested).

## Principles

1. Risk first: money, access/tenancy, quotas, webhooks, AI-context budgeting, then the rest.
2. One change = one test + red proof; new/strengthened test = scoped mutation run; survivors classified.
3. Do not test dead code — delete it first.
4. Do not move a test to integration just because it has mocks; the DB must be the judge.
5. UI: jsdom for behaviour (props/state → markup), Playwright for what jsdom cannot see (real CSS,
   layout, colour, animation).
6. Unit DOM environment stays **jsdom**; happy-dom was evaluated and rejected (low savings, high
   behaviour churn). Browser truth is Playwright, not another jsdom-alike.

## Phases

### M1 — mutation on risk modules (~25 files, batches of 3)

Billing (`billing.*.service/ledger/events`), users/auth (`user`, `admin-user`, `owned-subscription`,
`verify-api-key`), workspaces, webhooks (route + handlers), analysis context/staging.
Per batch: scoped Stryker per file, kill or document every survivor, archive the report, add a ledger row,
refresh the matrix. Exit when every risk file has a row and no unexplained survivor.

### M2 — mutation on the rest of the configured scope (~78 files)

Same cadence, 3 files per session. Lower value per file; stop early if a directory yields only
equivalents (record why).

### U1 — component/RTL depth

**Policy (owner, 2026-11-28):** no selective per-component RTL. A test for one feature component while
its siblings have none is noise; either a shared primitive/hook gets a jsdom test, or the user-visible
flow goes to Playwright (V1/E1). The four feature-component tests (`notifications-header`,
`repo-filters`, `invite-member-dialog`, `workspace-members-page`) were therefore deleted; hooks keep
their jsdom suites, and `tooltip` keeps its motion contract.

Remaining U1 work: primitives/hooks with real logic, then e2e flows.

### V1 — visual regression (this is how “цвета поехали” gets caught)

jsdom has no CSS engine; class assertions cannot prove colour or layout. Add Playwright screenshot tests
for 3–5 high-value surfaces (dashboard shell, settings/billing, members page, docs page, auth screen):

```
await expect(page).toHaveScreenshot("members.png", { maxDiffPixels: 40 });
```

Baselines live in the repo; run in a CI job with `playwright install --with-deps` and the bundled
browser (font/OS drift is the usual flake source — keep the surface list small and pin the runner).
Start with one page, add a surface only after the previous baseline is stable.

### E1 — e2e journeys (3–5, not per component)

Sign-in, connect a repo, billing redirect, dashboard happy path, members/invite. One spec per journey,
seeded state, no waits on animation. `CI=true` currently builds production in Playwright’s webServer —
budget 10+ minutes or run against a pre-built server.

### C1 — close untested files

Use the union of unit+integration coverage, not the unit percentage. Order: risk files with 0 covered
branches → files whose fallbacks hide failures (`?? 0` in aggregates) → the rest. Recompute the union
after each phase; never chase the global number.

## Definition of done

- Every risk file: mutation row exists; survivors killed or explained; coverage from some level.
- Every new test: red proof, `breaks when:`, correct level, no weakening.
- UI: colours/layout covered by at least one visual baseline per critical surface.
- Suites stay fast: unit under ~2 min, integration serial as today; no e2e in the unit run.
- Artifacts current: `STATUS.md`, `mutation-runs.md`, `docs/testing/TEST-MATRIX.md` regenerated from a
  full coverage run.

## Artifact hygiene

Too many markdown files is its own debt. Current split and what to do:

| File | Role | Action |
| --- | --- | --- |
| `STATUS.md` | living dashboard | keep |
| `ROADMAP.md` | this plan | keep |
| `mutation-runs.md` | mutation ledger + survivor verdicts | keep (single source) |
| `placement.md` | level decisions + auditor overrides | keep |
| `ledger.md` | 432-row file inventory (historical) | move to `archive/` after the first commit |
| `phase3.md` | change log with red/green | archive after the first commit; git history replaces it |
| `report.md` | findings, coverage tables, gaps | extract open tickets into `STATUS.md`, then archive |
| `stryker-survivors.md` | old survivor groups | **merged into `mutation-runs.md` on 2026-11-24**; deleted |
| `docs/testing/TEST-MATRIX.md` | generated matrix | keep, regenerate only; never hand-edit |

Rule going forward: one living file per purpose. New analysis goes into an existing file or a dated
section, not a new top-level `.md`.

## Non-goals

- 100% coverage or 100% mutation score.
- e2e for every component.
- Tests for dead code or for log strings nobody reads.
- Moving orchestrator tests to integration because they have mocks.

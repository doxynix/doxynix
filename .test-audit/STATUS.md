# Test cleanup — STATUS

Single checklist for the test audit. Source data lives in the sibling files:
`ROADMAP.md` (plan), `ledger.md` (historical per-file inventory), `report.md` (findings, to archive),
`phase3.md` (change log, to archive), `placement.md` (level decisions), `mutation-runs.md` (campaigns
and survivor verdicts).

## TL;DR (read this first)

- **Goal**: make tests tell the truth (fail when the behaviour regresses), remove tests that only
  decorate, cover files that have no tests, and add UI/e2e where silent breakage hides. Not chasing
  100% coverage or 100% mutation score.
- **Right now**: DXNX-315 is implemented on `test/dxnx-315-harden-test-suite`. M1 closed;
  M2 batches 1–7 plus the hooks lane are done and committed (mutation scope now 24/78, the rest is
  data/UI/formatting where the stop rule applies); U1 RTL/hook depth done; P4 motion gates in
  `check-styles`; persistence-debt integration trio done. E1/V1 remain blocked on Doppler secrets
  (`GITHUB_APP_PRIVATE_KEY`), with the specs written and the build window raised to 15 min.
- **Last finished**: the persistence-debt integration trio (real unique index, `saveResults`
  transaction, 5000-comment cap; integration 41/245), then batch 9 — `file-actions` 100%,
  `workspace-search` 93.14%, `pr-comments` 100%. Before that: batch 8 — `docs` 100%,
  `doc-sync` 100%, `fixes` 99.30%; batch 7 — `analysis-lifecycle` 100%, `pr-impact` 97.89%,
  `agent` 100%; batches 1–6 at 93–100%.
- **Numbers**: unit 440/5410, integration 41/245 (last green run), coverage 91.08% lines / 87.41% branches,
  `validate` 7/7.
- **Where to look**: this file (status), `ROADMAP.md` (plan), `mutation-runs.md` (results),
  `placement.md` (level decisions), `docs/testing/TEST-MATRIX.md` (generated per-test matrix).
- **Nothing is committed**; the tree is the state.

## Session log

- 2026-11-22: inventory of 432 test files, 83 weak verdicts, first 10 fixes, Stryker unblocked.
- 2026-11-23: placement audit, P1 (dedupe/dead mocks/gate), first context-manager campaign.
- 2026-11-24: P2 moves, P3 coverage sweep (a–g), test matrix, release prep, e2e attempt (UNVERIFIED).
- 2026-11-25: M1 batch 1 done (three files, 94–96% MSI, +34 tests); M1 batch 2 done
  (`billing.ledger` 62.50% → 100%, `billing.events` 47.59% → 94.86%, `user.service` 41.41% → 97.80%,
  +49 tests); batch 3 next.
- 2026-11-27: M1 batch 3 — `admin-user.service` 39.11% → 98.22% → **100.00%** (225 killed, +26 cases);
  `owned-subscription` issue-row/seat-sync failures pinned (+3 cases); `workspace.service` 28.35% →
  85.04% → **97.90%** (373 killed, 6 equivalents + 2 duplicate reports, 14 → 58 cases).
  M1 batch 4 — `admin-audit.service` 53.45% → **100%**, `audit.service` 31.82% → **100%**,
  `banned-email.service` 56.00% → 96.00% → **100%** (+25 cases, all three no survivors).
  M1 batch 5 — `repo.service` 59.33% → **97.61%** (5 equivalents), `github-app.service` 12.04% →
  **99.64%** (1 stale report, red-proven), `notifications.service` 67.01% → **96.45%** (7 equivalents),
  +76 cases, 0 no-coverage mutants left.
- 2026-11-28: M1 batch 6 — `onboarding.service` 34.92% → **100%** (`getOnboardingState` had no tests),
  `appearance.service` 68.75% → **93.75%** (1 measured equivalent), `analytics.service` 37.36% →
  **100%** (dashboard mapping/empty state), +16 cases.
  M1 batch 7 — `analysis-lifecycle.service` 23.79% → **100%** (269/269, +29 cases),
  `pr-impact.service` 38.95% → **97.89%** (2 measured equivalents, +10 cases), `agent.service`
  66.67% → **100%** (+5 cases).
  M1 batch 8 — `docs.service` 41.94% → **100%** (+14 cases), `doc-sync.service` 0% (no test file) →
  **100%** (+8 cases), `fixes.service` 18.31% → **99.30%** (2 timeouts, 1 equivalent, +19 cases).
  M1 batch 9 — `file-actions.service` 0% → **100%** (+10 cases, new file), `workspace-search.service`
  5.88% → **93.14%** (7 equivalents, +6 cases), `pr-comments.service` 51.68% → **100%** (+6 cases).
- 2026-11-28 (later): persistence debt — three integration files, 6 cases, all red-proven: the real
  `[githubId, workspaceId]` index (dropped → duplicate accepted), `saveResults` atomicity (premature
  write → rollback case sees DONE), the 5000 cap (lowered to 2 → ordered case truncates). Integration
  38/239 → **41/245**. Measured finding: Prisma reports a composite unique by its SQL name
  (`repos_github_id_workspace_id_key`), so `uniqueConstraint.githubId` never matches and the
  moderator sees `defaultConflict` instead.
- 2026-11-28 (last): M1 batch 10 — `analysis/services/workspace.service` 41.07% → **100%** (56/56,
  +12 cases), `admin-review.service` 68.29% → **100%** (82/82, +7 cases). M1 closed: all risk
  services 93–100% with every survivor classified.

## Goal

Remove tests that give false confidence, add tests where a real regression could pass, and keep the
suites fast. "Clean" means: every remaining test can fail for the reason its name states, every
high-risk branch is covered by some level, and no gate is silently green.

## Coverage policy (phase 2, later)

Coverage is a map, not a target. There is no threshold, and none will be added.

- Read coverage as the **union** of unit and integration. A file at 0% in the unit run that the
  integration suite exercises is not a gap (7 such files today).
- Work only on files that carry risk: money, access rules, tenancy, webhook handling, AI context
  budgeting. Generated code, `src/shared/ui/**`, config and pages stay excluded as configured.
- A branch is worth a test when the fallback hides a failure (`?? 0` in a dashboard aggregate) or when
  the failure path is the product (`P2002`, quota, policy denial) — not because a number is low.
- Mutation score is diagnostic the same way: surviving mutants are read as "untested behaviour", never
  chased to 100%. Equivalent mutants are documented, not killed.

## Definition of done

- [x] All 432 test files classified (verdict per file in `ledger.md`)
- [x] Every non-OK verdict fixed or explicitly refuted (83/83: 80 fixed, 2 refuted, 1 unverified)
- [x] Mutation testing runs and its weak asserts fixed for the sampled files
- [ ] Placement audit executed (report ready, 60 candidates; execution started)
- [ ] Stripe sandbox suite executed (needs credentials) and E2E suite executed (needs browser)
- [ ] No unrelated diff mixed into the tree (`apps/web/next.config.ts` is pre-existing)

## Current numbers

| Metric | Value |
| --- | --- |
| Unit (`apps/web`) | 440 files / 5410 tests green |
| Integration | 41 files / 245 tests green (serial) |
| `packages/cli` / `packages/shared` | 42 / 289 · 4 / 17 green |
| Ledger | 80 FIXED · 0 CONFIRMED · 1 UNVERIFIED · 2 REFUTED |
| Coverage (unit only) | 91.08% lines · 87.41% branches (statements 91.07%) |
| Branch-untouched files (unit only) | not recomputed after the hook/logic batches |
| Stryker (size-format) | 92.31% MSI (2 equivalent survivors) |
| Stryker (context-manager) | 96.42% MSI (9 equivalent + 2 unreachable survivors documented) |
| Stryker (pr-webhook-handler) | 76.85% MSI (20 unasserted diagnostic logs + 5 equivalent/unreachable documented) |
| Stryker (github webhook route) | 98.41% MSI (124 killed / 2 survived / 0 no-cov; 2 request-context `method`/`path` diagnostics documented) |
| Stryker (sync-repo-metadata) | 89.13% MSI (41 killed / 5 survived / 0 no-cov; 5 equivalent survivors in the redundant `internal` branch) |
| Stryker (verify-api-key) | 95.18% MSI (79 killed / 3 survived / 1 no-cov; 4 equivalent survivors in the duplicated checksum/payload guard) |
| Stryker (api-key.service) | 94.19% MSI (162 killed / 2 survived / 8 no-cov; 10 unreachable `payload == null` integrity-guard mutants) |
| Stryker (billing.operations) | 95.65% MSI (242 killed / 11 survived / 0 no-cov; 11 equivalent/unreachable: redundant scalar fallbacks, non-JSON branch, two regex relaxations) |
| Stryker (billing.ledger) | 100.00% MSI (16 killed / 0 survived / 0 no-cov; no survivors) |
| Stryker (billing.events) | 94.86% MSI (295 killed / 12 survived / 4 no-cov; 16 survivors: dead `idOf` checkout fallback, unasserted log payloads, equivalent risk-dispatch guards) |
| Stryker (user.service) | 97.80% MSI (222 killed / 5 survived / 0 no-cov; 5 survivors: transactional-client guard equivalent at the API boundary + unasserted diagnostic strings) |
| Stryker (admin-user.service) | 100.00% MSI (225 killed / 0 survived / 0 no-cov; three runs 39.11 → 98.22 → 100) |
| Stryker (workspace.service) | 97.90% MSI (373 killed / 8 survived / 0 no-cov; 6 equivalents + 2 duplicate-report twins; runs 28.35 → 85.04 → 97.90) |
| Stryker (admin-audit.service) | 100.00% MSI (58 killed / 0 survived / 0 no-cov; 53.45 → 100) |
| Stryker (audit.service) | 100.00% MSI (22 killed / 0 survived / 0 no-cov; 31.82 → 100) |
| Stryker (banned-email.service) | 100.00% MSI (75 killed / 0 survived / 0 no-cov; 56.00 → 96.00 → 100) |
| Stryker (repo.service) | 97.61% MSI (204 killed / 5 survived / 0 no-cov; 5 equivalents; 59.33 → 97.61) |
| Stryker (github-app.service) | 99.64% MSI (273 killed / 1 survived / 0 no-cov; 1 stale report with red-proof; 12.04 → 99.64) |
| Stryker (notifications.service) | 96.45% MSI (190 killed / 7 survived / 0 no-cov; 7 equivalents; 67.01 → 96.45) |
| Stryker (onboarding.service) | 100.00% MSI (63 killed / 0 survived / 0 no-cov; 34.92 → 100) |
| Stryker (appearance.service) | 93.75% MSI (15 killed / 1 survived / 0 no-cov; 1 measured equivalent; 68.75 → 93.75) |
| Stryker (analytics.service) | 100.00% MSI (91 killed / 0 survived / 0 no-cov; 37.36 → 100) |
| Stryker (analysis-lifecycle.service) | 100.00% MSI (269 killed / 0 survived / 0 no-cov; 23.79 → 100) |
| Stryker (pr-impact.service) | 97.89% MSI (93 killed / 2 survived / 0 no-cov; 2 measured equivalents; 38.95 → 97.89) |
| Stryker (agent.service) | 100.00% MSI (69 killed / 0 survived / 0 no-cov; 66.67 → 100) |
| Stryker (docs.service) | 100.00% MSI (124 killed / 0 survived / 0 no-cov; 41.94 → 100) |
| Stryker (doc-sync.service) | 100.00% MSI (72 killed / 0 survived / 0 no-cov; 0 → 100, file was untested) |
| Stryker (fixes.service) | 99.30% MSI (139 killed + 2 timeouts / 1 survived / 0 no-cov; 1 equivalent; 18.31 → 99.30) |
| Stryker (workspace-search.service) | 93.14% MSI (95 killed / 7 survived / 0 no-cov; 7 equivalents; 5.88 → 93.14) |
| Stryker (file-actions.service) | 100.00% MSI (35 killed / 0 survived / 0 no-cov; 0 → 100, file was untested) |
| Stryker (pr-comments.service) | 100.00% MSI (149 killed / 0 survived / 0 no-cov; 51.68 → 100) |
| Stryker (analysis workspace.service) | 100.00% MSI (56 killed / 0 survived / 0 no-cov; 41.07 → 100) |
| Stryker (admin-review.service) | 100.00% MSI (82 killed / 0 survived / 0 no-cov; 68.29 → 100) |
| Stryker (pagination) | 96.77% MSI (150 killed / 5 survived / 0 no-cov; 5 equivalents; 61.29 → 96.77) |
| Stryker (search) | 100.00% MSI (42 killed / 0 survived / 0 no-cov; 69.05 → 100) |
| Stryker (hash) | 92.59% MSI (50 killed / 4 survived / 0 no-cov; 4 equivalents; 92.59 → 92.59) |
| Stryker (email-guard) | 95.73% MSI (109 killed + 3 timeouts / 5 survived / 0 no-cov; 5 equivalents; 46.15 → 95.73) |
| Stryker (sanitize-payload) | 87.26% MSI (185 killed / 27 survived / 0 no-cov; 27 equivalents/redundant; 69.34 → 87.26) |
| Stryker (safe-json) | 100.00% MSI (25 killed / 0 survived / 0 no-cov; 92.00 → 100) |
| Stryker (handle-error) | 97.14% MSI (34 killed / 0 survived / 1 no-cov; 1 unreachable fallback; 91.43 → 97.14) |
| Stryker (admin-access) | 100.00% MSI (73 killed / 0 survived / 0 no-cov; 91.78 → 100) |
| Stryker (access-revocation) | 100.00% MSI (20 killed / 0 survived / 0 no-cov; was untested → 100) |
| Stryker (request-memo) | 88.89% MSI (16 killed / 2 survived / 0 no-cov; 2 equivalents; 83.33 → 88.89) |
| Stryker (request-context) | 93.44% MSI (114 killed / 8 survived / 0 no-cov; 8 equivalents; 50.82 → 93.44) |
| Stryker (redis) | N/A (0 mutants: the export is one `as const`, skipped by the instrumenter; 8 tests pin keys/TTLs) |
| Stryker (string-utils) | 100.00% MSI (21 killed / 0 survived / 0 no-cov; dead duplicate removed; was 72.41 with 8 no-cov) |
| Stryker (path-operations) | 100.00% MSI (17 killed / 0 survived / 0 no-cov; 100 → 100) |
| Stryker (ua-parser) | 100.00% MSI (38 killed / 0 survived / 0 no-cov; 47.37 → 100) |
| Stryker (proxy-routing) | 96.67% MSI (116 killed / 4 survived / 0 no-cov; 4 equivalents; 95.00 → 96.67) |
| Stryker (public-routes) | 100.00% MSI (19 killed / 0 survived / 0 no-cov; 68.42 → 100) |
| Stryker (safe-redirect) | 100.00% MSI (26 killed / 0 survived / 0 no-cov; 96.15 → 100) |
| Stryker (comment-to-finding) | 100.00% MSI (5 killed / 0 survived / 0 no-cov; already 100) |
| Stryker (metadata) | 100.00% MSI (50 killed / 0 survived / 0 no-cov; 56.00 → 100) |
| Stryker (docs-search) | 100.00% MSI (2 killed / 0 survived / 0 no-cov; 0 → 100, file was untested) |
| Stryker (number-utils) | 75.00% MSI (9 killed / 3 survived; 3 equivalent dead guards) |
| Stryker (avatar-utils) | 95.74% MSI (45 killed / 2 survived; 2 equivalent allowlist entries; 80.85 → 95.74) |
| Stryker (get-initials) | 90.00% MSI (27 killed / 2 survived / 1 no-cov; equivalents/unreachable; 83.33 → 90) |
| Stryker (cn) | 100.00% MSI (1 killed) |
| Stryker (github-url) | 86.57% MSI (58 killed / 9 survived; equivalents, UX-only validator; 76.12 → 86.57) |
| Stryker (scroll) | 98.53% MSI (67 killed / 1 survived; boundary equivalent; 33.82 → 98.53) |
| Stryker (search-params) | 100.00% MSI (2 killed; was untested) |
| Stryker (url-state) | 100.00% MSI (39 killed; 71.79 → 100) |
| Stryker (workspace-cookie) | 100.00% MSI (42 killed; decode fix + empty/malformed cases; was untested) |
| Placement scan | 430 files: 368 OK, 23 source-grep, 20 db-arg, 16 heavy-mock, 1 real-db |

## Plan

`ROADMAP.md` — phases M1/M2 (mutation by risk), U1 (RTL), V1 (visual regression for colours/layout),
E1 (3–5 e2e journeys), C1 (close untested files), plus the artifact-hygiene rules.

## Mutation ledger

Every scoped campaign is recorded in `mutation-runs.md`: date, test scope, subject, total/killed/
survived/no-cov, MSI and where the report lives. A row without a saved report is marked
`session record`. Integration tests are `N/A` — Stryker excludes them by design.

## Done (with evidence)

- [x] Inventory of all test files; 83 WEAK / 8 DECORATION / 1 MISPLACED found (`ledger.md`)
- [x] Weak assertions fixed across 80 files with red→green proof (`phase3.md`)
- [x] Source-grep analytics tests replaced by semgrep rule + harness tests; `security:semgrep:test` 1/1
- [x] Tautologies removed (hash-of-same-object, same-builder comparisons, `expect.any(String)` hashes)
- [x] Stryker unblocked: dead glob fixed, `coverageAnalysis: perTest`, `inPlace` + `disableTypeChecks: false`,
      `test:stryker` now points at `stryker.config.json`
- [x] Mutation-driven fixes: size-format, optimizers, date-utils, shiki (MSI 84.6→92.3 / 42.4→59.3 /
      58.1→83.7 / 51.9→63.0)
- [x] Staging service: 33 no-coverage mutants closed by `tests/integration/staging.test.ts` (10 cases)
- [x] Test double fixed: hash TTL, `ttl` command, `hgetall` wire format, `drop`/`hset` dual-map leaks
- [x] `RESEND_API_KEY` moved into `setup-env.ts` (offline `CI=true bun run test` works)
- [x] Coverage insurance: `**/*.spec.ts` excluded; `knip` ignores the semgrep fixture
- [x] `AGENTS.md` and `vitest` skill corrected (tests exist in packages; versions; Doppler exceptions)
- [x] Placement audit written (`placement.md`) with 7 auditor overrides of subagent verdicts
- [x] **P1a** — 5 dead mocks removed from `analysis.utils.test.ts` (import graph verified, 52 tests
      unchanged); 2 mocked "concurrency" cases deleted as duplicates, replacement red-proven against
      real Postgres (`billing-webhooks.test.ts:113`)
- [x] **P1b** — zero-OWNER race pinned in `workspaces.test.ts:292` (15/15). Red proof: only the
      compound mutation (Serializable + ownerCount guard removed) is deterministic; either guard alone
      masks the other, and the `breaks when:` comment says so.

- [x] **P1c** — two gate rules added (`motion-legacy-curve`, `motion-direction-reverse`),
      `motion-consumers.test.ts` deleted, `marquee.motion.test.ts` rewritten as a jsdom render test.
      Auditor re-proved the gate by injecting a legacy curve (1 violation, exit 1) and reverting.
- [x] **P2a** — `billing.reconciliation` "second run on the same day": mocked `P2002` replaced by a real
      unique-index test in `tests/integration/billing-schema.test.ts:166` (same day → P2002, different
      days → both insert). Red-proven by dropping the real index; the mocked case and its helper deleted.
- [x] **P2b** — `owned-subscription` ownership predicate moved to `tests/integration/user-admin.test.ts:162`
      (3 cases: live+subscription refuses, live+null allows, NO_SUBSCRIPTION allows). Auditor re-proved
      by dropping the `sourceSubscriptionId` filter: exactly the live+null case went red.
- [x] **P2c** — `billing.events` schedule test now asserts the task config (mocked `schedules.task` +
      import) instead of grepping the source; `review-comment` `select`-shape case deleted. Auditor
      re-proved the schedule test by changing `*/15` to `*/30` (only that test red).
- [x] **P2d** — `instrumentation-client.test.ts` no longer reads its source: init options are read from
      `sentry.init.mock.calls[0]`. Auditor checked `readFileSync` is gone and 4/4 pass; the subagent's
      red proofs (`integrations: []`, `enableLogs: false`) each turned exactly one test red.
- [x] **P2e** — `init.test.ts` analytics block is behavioural: hook registration is proven through the
      harness, triggers are read from real payloads (`task_timeout`/`manual_cancel`/`platform_failure`),
      the error text leak and `duration_ms: null` are asserted from `trackServerEvent` calls. Auditor
      re-proved the leak test by injecting `secret-marker-123` into the payload (1 failed).
- [x] **P2f** — `workspace.router` no longer reads sources: the router is introspected
      (`_def.procedures`, with `members` as a positive control); the CTA rule moved to a jsdom render
      test `features/workspace/ui/workspace-members-page.test.ts` (hobby → billing link, pro → invite,
      non-owner → no CTA). Auditor ran both files: 4/4.

- [x] **P3a** — `context-manager.ts` (live AI-context budgeting): 44-test suite written, dead
      `prepareSmartContext` deleted, scoped Stryker **40.39% → 96.09% → 96.42%** (296 killed /
      9 survived / 2 no-cov, 45 tests). Boundary token accounting and emergency-slice length are
      asserted exactly. Remaining 11 survivors closed in `mutation-runs.md`: one killed by a new
      case (`api router in a tooling directory is labelled api-evidence, not tooling-evidence`),
      the rest proved equivalent/unreachable with code evidence (`isExampleLike` is dead because
      `isDocsFile` subsumes it, the `dir !== "."` guard is redundant against a slash-free
      root-manifest list, the second `isSensitive` call is unreachable behind `:256`, and case
      folding / `trim()` are re-applied by the callees).

- [x] **P3b** — `pr-webhook-handler.ts` (PR webhook orchestrator, previously 0 tests): 16-case
      colocated suite covering the bot/draft/action filters, repo lookup shape, gate → plan feature →
      config chain, create vs update, quota reserve/release, trigger payload and the `allSettled`
      fan-out. Five red proofs (bot guard, draft guard, gate check, existing+opened skip, release in
      the catch) each turned exactly their named test red. Scoped Stryker: **76.85% MSI** (83 killed /
      25 survived / 0 no-cov); behavioural survivors closed by strengthening plus 2 extra cases
      (`ready_for_review` skip, `reopened`), the 25 remaining classified in `mutation-runs.md` as 20
      unasserted diagnostic log payloads + 5 equivalent/unreachable.

- [x] **P3c (part 1)** — `app/api/webhooks/github/route.ts` (signature verification → delivery
      idempotency → dispatch → SUCCESS/FAILED, previously 0 tests): 19-case colocated suite covering
      both 400 guards, the forged-signature 401, new-delivery PROCESSING/receive/SUCCESS, the
      SUCCESS replay, fresh-202, stale reclaim (plus a fake-clock exact five-minute boundary), the
      FAILED reprocess, the lost-duplicate 409, the non-P2002 DB error, receive-failure
      FAILED+500, the `{ secret }` constructor wiring and all six handler registrations (including
      the issue/review-comment trigger fan-out). Three red proofs each turned exactly their named
      case red (remove `verify` → invalid-signature case; remove the SUCCESS early return → replay
      case; remove `markWebhookDeliveryFailed` → receive-failure case). Scoped Stryker **98.41%
      MSI** (124 killed / 2 survived / 0 no-cov); the two survivors are request-context
      `method`/`path` diagnostics documented in `mutation-runs.md`.

- [x] **P3d** — `app/api/agent/chat/route.test.ts` keeps its 5 unit cases untouched; new
      `src/tests/integration/agent-chat-route.test.ts` (4 cases) drives the real `POST` through
      `withApiHandler` and `withAdvisoryLock` against Postgres. Only boundaries/inputs are mocked:
      `ai`, `next/headers`, `resolve-session`, `resolve-workspace`, `entitlements`, `realtime`,
      `usage`, `agent.tools`. Proves: (1) the session + user message commit inside the real
      `$transaction` — a probe inside `streamText` reads 1 row, and the session row carries `userId`
      + `New Chat` with the serialised parts; (2) the `toUIMessageStream` end handler writes the
      assistant row, retitles the session from `generateText` and publishes on realtime; (3) another
      user's client `sessionId` returns **409 `SESSION_ID_TAKEN`** and leaves zero message rows while
      the owner's session stays intact; (4) no `sessionId` writes no session/message and skips the
      title. Red proofs: deleting `chatMessage.create` → case 1 `AssertionError: expected +0 to be 1`;
      removing the P2002 branch → case 3 `AssertionError: expected null to be 'SESSION_ID_TAKEN'`.
      Measured correction: removing that branch does **not** return 500 — `normalizeError` already maps
      P2002 to `CONFLICT`, so the branch buys the machine-readable `SESSION_ID_TAKEN` code, not the
      status. The case-1 probe is issued at `streamText` time; Prisma's async scheduling means a write
      immediately *after* the call can still be observed, so the test pins "the row is committed before
      the stream is consumed", which the delete mutation proves. Stryker is `N/A` by design:
      `vitest.stryker.config.ts` excludes `src/tests/**`.

- [x] **P3e** — `server/modules/webhooks/sync-repo-metadata.ts` (repository webhook metadata sync,
      previously 0 tests / 0% unit coverage): 16-case colocated suite pinning the visibility mapping
      (public / internal / private / missing-visibility fallback / explicit-public precedence), the
      license `NOASSERTION` → name fallback and missing license, unix-seconds vs ISO `pushed_at`,
      `null` `pushed_at`, the 1000-character description truncation, the `githubId` where scope, the
      affected-row debug log, and both catch paths (Error and non-Error rejection, function resolves).
      Three red proofs: negated visibility condition → 4 red (`expected 'PUBLIC' to be 'PRIVATE'`,
      plus the full-column-set call); slice removed → truncation case red (`expected 'aaa…' to be
      'aaa…'`); try/catch removed → both rejection cases red (`promise rejected … instead of
      resolving`). Scoped Stryker **89.13% MSI** (41 killed / 5 survived / 0 no-cov); the 5 survivors
      are the redundant `visibility === "internal"` branch that re-assigns the initial `PRIVATE`,
      documented in `mutation-runs.md`.

- [x] **P3f** — `server/modules/webhooks/installation-webhook-handler.ts` (installation lifecycle
      webhook, previously 0 tests / 0% unit coverage):
      `src/tests/integration/installation-webhook-handler.test.ts` (10 cases) drives the handler against
      real Postgres. `created` rewrites accountLogin/accountAvatar/htmlUrl/repositorySelection and
      clears `isSuspended`; `suspend`/`unsuspend` flip the flag; `deleted` removes the row; a null
      account resolves without a write; an account without a `login` property resolves without a write;
      an unhandled action (`new_permissions_accepted`) writes nothing; `created` for an unknown id does
      not create; a login longer than 39 characters is truncated; a lowercase `repository_selection`
      is normalised to the enum. Only `@/server/core/app-logger` is mocked as a no-op (logger calls are
      not asserted), and the source stayed untouched. Red proofs: remove the `suspend` branch →
      `AssertionError: expected { id: 7202n, … } to match object { isSuspended: true }`; remove the
      `deleted` branch → `AssertionError: expected { id: 7204n, … } to be null`; remove the
      `account == null` guard → `promise rejected "TypeError: Cannot read properties of null (reading
      'login')" instead of resolving`; remove `.slice(0, 39)` → `AssertionError: expected
      'abcdefghijklmnopqrstuvwxyz0123456789a…' to have a length of 39 but got 42`; remove
      `.toUpperCase()` → the four `created` cases fail with `PrismaClientValidationError: Invalid
      value for argument 'repositorySelection'. Expected RepositorySelection.` (the named case is
      `normalises a lowercase repository selection to the enum value`); remove the `!("login" in
      account)` half → `promise rejected "TypeError: Cannot read properties of undefined (reading
      'slice')" instead of resolving`. Stryker is `N/A` by design: `src/tests/**` is excluded.

- [x] **P3g** — `server/modules/webhooks/repository-webhook-handler.ts` (repository lifecycle webhook,
      previously 0 tests / 0% coverage): 5-case integration suite in
      `src/tests/integration/repository-webhook-handler.test.ts` drives the handler against real
      Postgres with two workspaces sharing one `githubId` (the unique key is `[githubId, workspaceId]`).
      `deleted` removes both rows and leaves a same-workspace row for another `githubId` intact;
      `renamed`/`transferred` rewrite both rows through the real `syncRepoMetadata`; `archived` keeps
      both rows and syncs; `created` leaves both rows at the seeded baseline. Only
      `@/server/core/app-logger` is mocked as a no-op (logger payloads are not asserted), and the
      source stayed untouched. Red proofs: delete the `deleted` branch → `AssertionError: expected
      [ { …(22) }, { …(22) } ] to have a length of +0 but got 2`; drop `githubId` from the deleteMany
      `where` → the same case fails with `promise rejected "PrismaClientKnownRequestError" instead of
      resolving` (`P2025` on the decoy row); remove `"renamed"` from `syncActions` → `AssertionError:
      expected { …(22) } to match object { defaultBranch: 'trunk', …(13) }`. Stryker is `N/A` by
      design: `src/tests/**` is excluded, so no scoped mutation run applies.

- [x] **M1 batch 3a** — `users/admin-user.service.ts` (admin role/ban/delete lifecycle): three scoped
      runs, **39.11% → 98.22% → 100.00%** (225 killed / 0 survived / 0 no-cov), 24 → 50 cases. The first
      run's 98 no-coverage mutants were the then-untested `deleteUser`, `getDetail`, `revokeSession`,
      `setBanned`, `assertFreshTotp` and not-found paths; the second run's four survivors were two
      unasserted `publicMessage` strings, the `isTargetAdmin` ternary in `deleteUser` and the
      `target.role === "ADMIN"` half of the `setRole` guard — each killed by a plain-user case or the
      exact message. Report: `admin-user.service-2026-11-27.html`.
- [x] **M1 batch 3b** — `users/owned-subscription.ts` (seat sync around account deletion): not in
      Stryker's `*.service.ts` glob, so no mutation row. The seat-sync failure now asserts the exact
      `BILLING_ISSUE` write (`dedupeKey`, `details`, `kind`, `severity`, `source`, `workspaceId`), the
      non-`Error` rejection → `"unknown"` label, and that a failing issue write neither stops the next
      workspace nor removes the first log. 3 → 6 cases. The ownership predicate stays in
      `tests/integration/user-admin.test.ts` (P2b).

- [x] **M1 batch 3c** — `workspaces/workspace.service.ts` (workspace/member/invite lifecycle): three
      scoped runs, **28.35% → 85.04% → 97.90%** (373 killed / 8 survived / 0 no-cov), 14 → 58 cases.
      `acceptInvite`, `createInvite`, `previewInvite`, `listForUser` had no unit coverage at all; the
      new suite pins the sha256 token lookup, the exact expiry boundary, email binding (mismatch and
      vanished user), the single-use claim, existing-membership reuse, the seat-sync request ids,
      address normalization/hash/conflict, plan fallback to `HOBBY`, `addMember` P2002 vs P2025 vs a
      missing transactional client, and `removeMember` last-OWNER with a non-owner remaining, P2034 vs
      P2025 plus the `Serializable` option. Survivors: 6 equivalent (two error-rethrow fall-throughs,
      two data-flow dead operands, duplicate-report twins) — verdicts in `mutation-runs.md`.
      Integration still owns the transactional race (`workspaces.test.ts:295`).

- [x] **M1 batch 4a** — `audit-logs/admin-audit.service.ts` (admin audit viewer): 53.45% → **100.00%**
      (58 killed / 0 survived / 0 no-cov), 4 → 11 cases. `getDetail` and `getPayloadHtml` had no tests;
      now pinned: the `NOT_FOUND` message, `select` shapes, the skip-field strip of the payload, and the
      `highlightCode(json, "json", "dark", id)` contract (shiki mocked as a boundary).
- [x] **M1 batch 4b** — `audit-logs/audit.service.ts` (personal activity log): 31.82% → **100.00%**
      (22 killed / 0 survived / 0 no-cov), 6 → 9 cases. `getLogPayloadHtml` now proves the ownership
      scope (`where: { id, userId }`), the sanitized pretty-print and the foreign-log `NOT_FOUND`; the
      list test asserts each row is mapped, killing the `() => undefined` arrow mutant.
- [x] **M1 batch 4c** — `banned-emails/banned-email.service.ts`: 56.00% → 96.00% → **100.00%**
      (75 killed / 0 survived / 0 no-cov), 11 → 20 cases. Pinned the exact admin `select`/summary, the
      `revoked > 0` warning through the real `revokeAccessForEmail` (Better-Auth boundary mocked),
      P2002 → "This email is already blocked", P2025 → `NOT_FOUND`, the unfiltered 2-query count, the
      `MAX_PAGE * limit` cap, `(page - 1) * limit` with `limit > 1`, the capped flag and the delete
      `where`. The first run's three survivors were all search-branch gaps (unasserted query object,
      skip arithmetic collapsing at `limit = 1`, always-true capped flag).

- [x] **M1 batch 5a** — `repos/repo.service.ts`: 59.33% → **97.61%** (204 killed / 5 survived /
      0 no-cov), 53 → 86 cases. `createRepo` had no tests; now pinned: URL parse failure,
      `GitHubAuthRequiredError`, the shared Octokit mapping, the private-repo paywall *before* the
      write, the full GitHub→row mapping, topics/license fallbacks, PRIVATE visibility, P2002 with and
      without a named constraint. `delete`/`deleteByOwner` and the exact getAll/getSlim/getByOwner
      shapes are covered too. Five equivalents live in the search-filter data flow.
- [x] **M1 batch 5b** — `repos/github-app.service.ts`: 12.04% → **99.64%** (273 killed / 1 survived /
      0 no-cov), 5 → 37 cases. Covers the full install flow: hashed state + 10-minute TTL, anchored
      identifier regex, user/OWNER/token gates, 401/403 vs 500 mapping, the IDOR refusal, claim vs
      refresh vs foreign-workspace vs consumed-state, Unknown/User fallbacks, the complete create
      mapping and the sync per_page/one-read contract. The single survivor at `134:9` is a stale
      report — `if (false)` was measured red on the mismatch case.
- [x] **M1 batch 5c** — `notifications/notifications.service.ts`: 67.01% → **96.45%** (190 killed /
      7 survived / 0 no-cov), 27 → 46 cases. `deleteOne`, `markAs`, the failure paths
      (delete/feed/stats/mark-all), the exact feed/getAll shapes, and the repo/search filter edges
      (trim, both halves required, sub-2-char search). The seven survivors are the same equivalent
      search-filter shape as `repo.service`.

- [x] **M1 batch 6a** — `users/onboarding.service.ts`: 34.92% → **100.00%** (63 killed / 0 survived /
      0 no-cov), 6 → 13 cases. `getOnboardingState` had no tests; it now pins the row→state mapping,
      the `welcome → github → repo` step derivation, the `=== true` coercions, `repoCount ?? 0`, the
      not-found path, and the `select` on `completeOnboarding`. Return shapes are asserted too.
- [x] **M1 batch 6b** — `users/appearance.service.ts`: 68.75% → **93.75%** (15 killed / 1 survived /
      0 no-cov), 5 → 6 cases. The `findUnique` `select`/`where` is pinned; the single survivor
      (`??` → `&&`) is a measured equivalent — the schema's `.catch()` backfills every field.
- [x] **M1 batch 6c** — `analytics/analytics.service.ts`: 37.36% → **100.00%** (91 killed / 0 survived /
      0 no-cov), 9 → 17 cases. Covers the full dashboard row mapping (rounding, `?? 0`, languages,
      highlights, activity, risks), the zeroed dashboard, the preset window ignoring a supplied `to`,
      and the trends window (`repoId ?? null`, custom fallback, row mapping).

- [x] **M1 batch 7a** — `analysis/services/analysis-lifecycle.service.ts`: 23.79% → **100.00%**
      (269 killed / 0 survived / 0 no-cov), 14 → 43 cases. `assertRepoAccess`, `attachRunId`, `cancel`,
      `getLatest` and `saveResults` had no tests. Pins the branch cache probe, the advisory-lock key +
      `{ fresh: true }`, the exact trigger payload/ttl, cache-hit vs reservation, release-on-failure
      (including a failing release), the cancel split, the scoped 1-hour token, and the whole
      `saveResults` transaction: scoring inputs, persisted row, activation, the 3-event batch, the five
      doc upserts, and the background GitHub sync.
- [x] **M1 batch 7b** — `analysis/services/pr-impact.service.ts`: 38.95% → **97.89%** (93 killed /
      2 survived / 0 no-cov), 12 → 22 cases. `getAnalysis` was untested; the navigation-hint chain
      (file → affected node → zone → group map) is now pinned. The two survivors are measured
      equivalents: both the group branch and the final else return `"map"`.
- [x] **M1 batch 7c** — `agent/agent.service.ts`: 66.67% → **100.00%** (69 killed / 0 survived /
      0 no-cov), 12 → 17 cases. `createSession` (repo scoping, denial, repo-less) and the
      `currentRepo` miss fallback are covered.

- [x] **M1 batch 8a** — `analysis/services/docs.service.ts`: 41.94% → **100.00%** (124 killed /
      0 survived / 0 no-cov), 16 → 30 cases. Adds the path-vs-analysis document lookup, the
      `unstable_cache` key/tags, missing repo/document branches, `highlightFile` extension handling,
      the pin guards and the full create row, plus a schema round-trip (which kills the empty-schema
      mutants a `safeParse().success` check could not).
- [x] **M1 batch 8b** — `analysis/services/doc-sync.service.ts`: 0% → **100.00%** (72 killed /
      0 survived / 0 no-cov), new 8-case file. Pins the generated-file map (only non-null docs, order
      preserved), the installation gate, branch/fix creation, `applyFix` payload, `PR_OPENED`, the
      failed-PR path with a failing FAILED write, non-Error stringification and the no-fix case.
- [x] **M1 batch 8c** — `analysis/services/fixes.service.ts`: 18.31% → **99.30%** (139 killed +
      2 timeouts / 1 survived / 0 no-cov), 6 → 25 cases. Adds `applyFix` (repo/fix/client chain,
      PR_OPENED + staging clear), `getById` (cache validation), and the whole `openPullRequest`
      surface (repo/installation/staged guards, AppError rethrow, Unknown error). Survivor: the unused
      `code` of an AppError that `createFix` swallows.

- [x] **M1 batch 9a** — `analysis/services/file-actions.service.ts`: 0% → **100.00%** (35 killed /
      0 survived / 0 no-cov), new 10-case file. Pins the runtime context, the sync-meta builder, the
      cached-result render/cache key and both task wrappers + the enum schema.
- [x] **M1 batch 9b** — `analysis/services/workspace-search.service.ts`: 5.88% → **93.14%**
      (95 killed / 7 survived / 0 no-cov), 5 → 11 cases. Full pipeline: every result kind, score-0
      skips, ordering, the 20-result cap, blank/short circuit and the missing repo/structure/payload
      branches. Seven equivalents (redundant double sort, unreachable short-circuit, sentinel route).
- [x] **M1 batch 9c** — `analysis/services/pr-comments.service.ts`: 51.68% → **100.00%**
      (149 killed / 0 survived / 0 no-cov), 15 → 21 cases. Exact read/select shapes, the 5000-cap
      warning (and its absence below the cap), the PR comment body, both failure branches and the
      response schema.

- [x] **Persistence debt — integration** (the blind spot the unit batches named):
      `src/tests/integration/repo-create.test.ts` (2) seeds a same-`githubId` row with a different
      owner/name so only the `[githubId, workspaceId]` index can fail; red proof: dropping
      `repos_github_id_workspace_id_key` made the duplicate succeed (`promise resolved instead of
      rejecting`). `analysis-save-results.test.ts` (2) proves the transaction commits the analysis
      row + docs + notification together; red proof: moving the analysis update before the
      `$transaction` made the rollback case see `DONE` instead of `PENDING`.
      `pr-comments-cap.test.ts` (2) inserts 5001 real comments and asserts 5000 findings + the cap
      warning; red proof: `MAX_FIXABLE_COMMENTS = 2` made the ordered case truncate at two.
      Integration: 38/239 → **41/245**.

- [x] **M1 batch 10a** — `analysis/services/workspace.service.ts`: 41.07% → **100.00%** (56 killed /
      0 survived / 0 no-cov), 5 → 17 cases. Covers `getDetailedMetrics`, `getStructureMap`,
      `getStructureNode`, the node-context null edges, path normalisation/de-duplication, the
      findings→fixes wiring and the workspace overview/structure null branch.
- [x] **M1 batch 10b** — `analysis/admin-review.service.ts`: 68.29% → **100.00%** (82 killed /
      0 survived / 0 no-cov), 10 → 16 cases. Pins the review/fix `select` constants, every
      `buildWhereClause` branch (status, `minRiskScore: 0`, fix status, numeric vs free-text search,
      blank search) and the detail query/message.

- [x] **P4** — motion tests placement: source-grep motion tests replaced by gates/RTL.
      New `check-styles` rules: `motion-press-scale`, `motion-animate-pulse-static` (repo ui + docs
      viewer), `motion-position-transition` (shared/ui), `motion-duration-four-digit`, `overlay-no-blur`
      (sheet/dialog), plus FILE_RULEs `agent-panel-geometry`, `button-press-budget`,
      `copy-button-budget`, `repo-docs-fade-budget`, `sheet-exit-not-slower`. Deleted the duplicate
      source-grep files (`button`, `input-otp`, `copy-button`, `sidebar`, `animated-circular-progress-bar`,
      `repo-docs-content`, `sheet`, `agent`); `public-header` rewritten as a jsdom contract test with
      the motion boundary mocked; `tooltip` converted by the UI lane. Red proofs: injected
      `active:scale-95` / `transition-[left]` / `duration-1500` → 3 violations; `animate-pulse` under
      `entities/repo/ui` → violation; sheet closed duration 400 → `sheet-exit-not-slower`; revert → OK.
      Remaining for E1: the real-scroll check of `public-header` in a browser (contract test covers
      the reduced-motion branch only).

- [x] **U1 (first pass)** — RTL depth: `notifications-header`, `repo-filters`, `invite-member-dialog`
      and `workspace-members-page` were deepened (1→6, 1→6, new 7) with red proofs, and `tooltip` was
      rewritten from source-grep to a real Radix jsdom test (299/300 ms default, caller delay,
      transform-origin). **Owner decision (same day): the four component tests were deleted** — the
      repo does not maintain selective per-component RTL; UI truth is Playwright (V1/E1), and jsdom is
      kept for hooks, primitives and motion contracts. Hooks (41 cases) and `tooltip` remain.
- [x] **Accepted policy** — component-level RTL is not maintained: do not add a test for one feature
      component while its siblings have none. Either a shared primitive/hook gets a jsdom test, or the
      user-visible flow gets an e2e/visual baseline.
- [x] **M2 batch 1** — `pagination` 61.29% → **96.77%** (5 equivalents), `search` 69.05% → **100%**,
      `hash` 92.59% (4 equivalents, incl. the `length`/anchor redundancy and the unknown-hash-mode
      sentinel). Reports `pagination-b11`, `search-b11`, `hash-b11`.
- [x] **DXNX-315 / branch** — Linear issue created, branch `test/dxnx-315-harden-test-suite`, ten
      commits: CLI fix, CLI/shared test hardening, scoped mutation config, web suite, M2 batch 1,
      motion gates, dead-code refactor, docs/audit, Next config. `validate` green on the committed tree.

- [x] **M2 batch 3** — `handle-error` 91.43% → **97.14%** (1 unreachable fallback), `admin-access`
      91.78% → **100%** (six weak assertions fixed: null expiry, `<=` boundary with fake timers,
      blank-vs-format TOTP messages), new `access-revocation` suite **20/20** (swallowed storage
      failure and `revoked: true` red-proven by hand). Reports `handle-error-b13`,
      `admin-access-b13`, `access-revocation-b13`.

- [x] **U1 hooks (second pass)** — 6 hooks, 0/5/0/0/5/0 → 6/8/5/7/12/3 cases (41 total): debounce
      boundaries and cleanup, click-outside containment + enabled toggling, observer construction /
      delegation / disconnect, resize measurement + equality guard + node replacement, typewriter
      per-interval progression and completion, shortcut preference plumbing. 18 red proofs.
- [x] **M2 batches 6–7** — `proxy-routing` 95 → 96.67 (4 equivalents), `public-routes` 68.42 → 100,
      `safe-redirect` 96.15 → 100, `comment-to-finding` 100, `metadata` 56 → 100, `docs-search`
      0 → 100. Reports `*-b16`, `*-b17`.

- [x] **M2 batch 8** — shared/lib presentation surface: `scroll` 33.82 → 98.53, `url-state` 71.79 →
      100, `search-params` 0 → 100, `workspace-cookie` 0 → 100 (and **decode bug fixed**: it wrote
      `encodeURIComponent` and read the raw slice), `github-url` 76.12 → 86.57, `avatar-utils` 80.85 →
      95.74, `get-initials` 83.33 → 90, `number-utils` 75 (dead guards), `cn` 100. Reports `*-b18`.
- [x] **Router test cleanup** — deleted the four duplicated sub-router surface snapshots; rewrote
      `analysis.router.test.ts` as composition invariants (no procedure lost/shadowed, no nested
      namespace, flat `appRouter.analysis` mount). Kept `workspace.router.test.ts` (no local upgrade
      mutation + positive control). `github-url` host confusion kept and documented: it is a UI-only
      enable-check, and the test deliberately supports enterprise `github.mycorp.com`.

- [x] **FSD model batch 1 (override)** — `dashboard-parsers` 100, `git-metrics` 68.89 → **100**
      (14 unpinned color/tooltip literals), `analysis-payload` 100. These are the first campaigns
      outside the default mutate glob; each run uses an explicit `--mutate`.
- [x] **FSD model batch 2 (override)** — `realtime-parsers` 100, `node-connections` 95.56 → **100**
      (two weak assertions, one passed via `isSelfName` instead of `isSelfPath`), `pr-details`
      94.74 → **100** (empty-sha + `affectedZones` fallbacks unpinned).
- [x] **Hooks lane — `shared/lib/hooks`** — 9 suites, 79 → 83 cases. Three product defects fixed
      (`copy-to-clipboard` timer leak, `panel-layout` corrupt-JSON render crash, `auto-scroll` stale
      button) and final campaigns: `use-can-hover` 100, `use-auto-scroll` 96.30, `use-shiki-highlight`
      96.88, `use-panel-layout` 92.59, `use-appearance-preferences` 92.16, `use-copy-to-clipboard`
      88.37, `use-mounted` 83.33, `use-modifier-key` 71.43, `use-mobile` 100. Every remaining survivor
      is classified as an equivalent/unreachable in `mutation-runs.md`.
- [x] **Hooks lane — widgets** — 6 suites, 71 → 81 cases; `use-layout-hotkeys` and
      `use-github-oauth` at 100%, `use-welcome-flow` 95.00, `use-github-install` 84.00,
      `use-navigation-hotkeys` 80.70, `use-actions-hotkeys` 79.17 (`use-overlay-hotkey-scope` 100
      from the first run). Real gaps found: optional `onAction` crash, `"Key"` prefix, repeat guard,
      initial idle flags, null install URL. Remaining survivors are equivalents/dead guards in
      `mutation-runs.md`.
- [x] **`analysis/tasks`** — 8 task test files, 74 cases. The five 0% modules (`analyze-file`,
      `document-file`, `handle-task-error`, `pr-analysis-logger`, `writer.tasks`) are at **100% MSI**;
      `analyze-pr`/`analyze-repo`/`generate-fix` deepened for real branches. Fixed: `handleError`
      could leave the analysis stuck in `ANALYZING` when `fs.rm` threw. Recorded: document preview
      loses `analysisId`/`commitSha`, changelog token budget is hardcoded.
- [x] **`analysis/logic`** — 6 test files, 99 cases (`fix-generator` 71.49, `structure-context` 78.95,
      `comment-poster` 92.47, `analysis-context` 90.48, `analysis-progress` 100,
      `analyze-context-builder` 97.50). Fixed: no-op SEARCH blocks produced empty "fixes", and
      duplicate group paths inflated ranking. Remaining survivors are log strings, dead fields and
      empty-bucket defaults.
- [x] **`server/core/workspaces`** — 3 files, 33 cases; `personal-workspace` and `send-workspace-invite`
      at 100, `resolve-workspace` 90.48 (memo-key equivalents). Fixed: a Resend `{ error }` response
      was treated as a successful invite email.
- [ ] **Known, not fixed** — `server/core/auth/index.ts` magic-link send has the same unchecked
      `emails.send` result; needs a capture harness around `betterAuth` before a red-first fix.
- [ ] **Remaining risk areas** — `server/core/github/{client,content,api}`, `app/api` webhook/setup
      routes, `src/proxy.ts` (e2e-level), and the thin TRPC query wrappers (intentionally untested).
      `api-keys.utils`, `notification-filters.utils`, `usage-forecast`, `get-health-color`,
      `stat-delta`, `todo-markers`, `repo-setup-utils`, `repo-workspace-navigation`, `repo-code-view`,
      `floating-card-stats`, `file-diff`, `analysis-display`, `editor-extensions`, `history-window`,
      `tool-context`, `magic-link`, `two-factor-code`, `high-five-filters`, `notification-cache`,
      `settings/model/avatar-utils`.

## In progress

- [ ] **M2 queue (3 files per batch, serial mutation lane)** — 25/25 `.service.ts` done; 10/78
      `utils`+`shared/lib` done. Order:
      1. ~~`pagination`, `search`, `hash`~~ — done, committed
      2. ~~`email-guard`, `sanitize-payload`, `safe-json`~~ — done, committed
      3. ~~`handle-error`, `access-revocation`, `admin-access`~~ — done, committed
      4. ~~`request-memo`, `request-context`, `redis`~~ — done, committed (`redis` has 0 mutants by design)
      5. ~~`string-utils`, `path-operations`, `ua-parser`~~ — done, committed
      6. ~~`shared/lib/proxy-routing`, `public-routes`, `safe-redirect`~~ — done, committed
      7. ~~`shared/lib/comment-to-finding`, `docs-search`, `metadata`~~ — done, committed
      8. ~~hooks via RTL/jsdom~~ — done (6 hooks, 41 cases, 18 red proofs)
      9. ~~remaining `shared/lib` batch (`number-utils`, `avatar-utils`, `get-initials`, `cn`,
         `github-url`, `scroll`, `search-params`, `url-state`, `workspace-cookie`)~~ — done,
         committed; `workspace-cookie` decode bug fixed, 42/42
      **Stop rule applied**: the remaining `shared/lib` files are data/formatting/presentational
      helpers and marketing visuals where mutants are equivalents or the truth is visual (V1/E1).
      Recorded, not chased.
      Skip as data/dead: `constants`, `next.types`, `language-metadata`, `theme-transition`,
      `sitemap.utils`.
      **Stop rule**: a batch that yields only equivalents or dead code is recorded and the area is
      closed.
- [ ] **Lane rules** — Stryker is `inPlace`, so mutation is always a single lane; `test:int`
      force-resets the shared DB, so integration runs alone; V1/E1 run on a clean tree after mutation.
      Only the parent session writes `.test-audit`/`docs`.
- [ ] Nothing else running.

## Known gap from P1c

- [ ] `check-styles` globs `**/*.{ts,tsx}` only, so a legacy curve hardcoded in CSS is no longer
      caught (the deleted test also scanned `.css`). Today `src/app/globals.css` is clean, so nothing
      is slipping; add a small `.css` pass for the curve rule if CSS motion starts being edited.

## Release prep (nothing committed)

Gates after the last change: `bun run validate` **7/7 tasks green** (unit 347/3873, type-check 0, lint 0
errors, `check:styles` OK, i18n 25 pre-existing warnings, `arch:check` 0 violations / 4 known ignored),
`format:check` green, coverage 71.57% lines / 69.73% branches, `@ts-nocheck` 0, `.stryker-tmp` absent,
Playwright artifacts removed. Integration was run after the debt work: **41 files / 245 tests green**.

E2E remains **UNVERIFIED**, now with measured evidence: `playwright.config.ts` allows a 15-minute
build window; `next build --webpack` compiles in 3.8 min, then page-data collection fails with
`GITHUB_APP_PRIVATE_KEY is required and must be a valid PEM string` because `CI=true` bypasses
Doppler. The owner must run `test:e2e` with Doppler. The spec already covers the public header:
hide-on-downward-scroll, return near the top, and the reduced-motion branch asserting an identity
transform via `data-testid="public-header"`. V1 (screenshot baselines) has the same blocker.

Suggested commit split (not executed — the owner asked for no commits):

1. `fix(cli): keep slashes in branch names` — `packages/cli/src/core/git.ts` + its test.
2. `test(web): make suites catch regressions` — modified/added unit+integration tests, `memory-redis`,
   `setup-env`, `vitest.config` coverage exclude.
3. `chore(test): enable scoped mutation` — `stryker.config.json`, `package.json` scripts, `tsconfig`,
   `.gitignore`, `knip.json`, `.semgrep` rule+fixture, `.semgrepignore`, `apps/web/scripts/test-matrix.ts`.
4. `refactor(web): drop dead exports/guards` — `context-manager.ts` (`prepareSmartContext`),
   `repo-map/node-connections.ts` (redundant self-id filter).
5. `docs(skills): testing strategy` — `.agents/skills/testing`, `AGENTS.md`, `.test-audit`,
   `docs/testing/TEST-MATRIX.md`.
6. `chore(web): next.config.ts` — **pre-existing unrelated diff**, commit or discard separately.

## Findings needing a ticket (not test work)

- [ ] Concurrent membership writes can surface as `INTERNAL_SERVER_ERROR` (500) instead of `CONFLICT`:
      `workspace.service.ts:476` translates Prisma's P2034 but not the driver-adapter
      `TransactionWriteConflict` shape. Observed 1-in-3 under the new race test; it is why the loser's
      error code is not pinned.
- [ ] `repoService.createRepo`'s `uniqueConstraint: { githubId: "This repository is already added" }`
      mapping is unreachable for the real `[githubId, workspaceId]` index: Prisma reports the
      constraint by its SQL name (`repos_github_id_workspace_id_key`), so `handlePrismaError` falls
      through to `defaultConflict` ("You have already added this repository"). Measured by the new
      integration test; decide whether to keep the generic copy or match the SQL name explicitly.
- [ ] `sanitize-payload.maskSensitiveFields` is not side-effect free: the clone is shallow
      (`{ ...data }` / `[...data]`) and `traverse` assigns into nested records, so a caller's
      `input.outer.secret` is rewritten to `[ENCRYPTED_MASKED]`. The only current caller passes the
      fresh `sanitizePayload` clone, so it is latent, not a live leak.
- [ ] `email-guard.validateEmailSafety` sends an empty domain to `resolveMx("")` for `"user@"`
      instead of returning `invalid_format`, and `"a@b@c.com"` uses the *second* `@` as the domain.
      No security impact; report-only.
- [ ] Redundant code found while classifying equivalents (safe to delete, would remove mutants):
      bigint branches shadowed by `safeJsonClone`, the whole `record.data` pre-pass in
      `maskSensitiveFields`, the `googlemail.com` Set entry (rewritten before lookup), the
      unreachable `parts[0] == null` check, the no-op `includes("gh")` guard, and the redundant
      `typeof err.code === "string"` check.
- [ ] `use-resize-observer` returns a new ref callback on every render and calls
      `setSize({ height, width })` with a fresh object unconditionally. Attaching it in JSX (as
      `repo-code-tree.tsx:40` and `repo-file-tree.tsx:29` do) re-attaches each render and can loop;
      a throwaway probe hit `Maximum update depth exceeded`. React Compiler's memoisation currently
      masks it in production. Fix: equality-guard the rect `setSize` and `useCallback` the ref.
- [ ] `use-intersection-observer` captures `optionsRef.current` only at mount (`useEffect(..., [])`),
      so a changed `rootMargin`/`threshold` never takes effect while `optionsRef` is still updated
      (dead write). Either recreate the observer on option change or drop the ref.
- [ ] `use-single-key-shortcuts` only exposes the preference; the actual keyboard-dispatch rules live
      in `widgets/hotkey-manager/model/*` and `features/*-hotkeys.ts` (out of scope here). Keyboard
      coverage belongs with those hooks.

## Backlog, in priority order

- [ ] **P3 (optional)** — `proxy.ts` (request meta, bypass routes, redirect wiring; `proxy-routing`
      helpers are already tested) and the client hooks (`use-pr-details`, `use-welcome-flow`,
      `use-profile-actions`, `use-auto-scroll`)
- [ ] **P4 (planned, not started)** — motion tests placement. Ten `*.motion.test.ts` files still read
      source text; `marquee.motion.test.ts` is already the RTL reference. Integration is never the
      target (no DB/API in motion); e2e is the last resort (one spec, no browser in CI).
      1. Add gate rules to `apps/web/scripts/check-styles.ts`: `active:scale`, `zoom-in-0`,
         `animate-pulse`, `transition-[left,right,width]`, and a duration rule that catches four-digit
         values (`duration-1000+`) without banning the allowed `duration-300`.
      2. Delete the now-duplicate source-grep files: `button`, `input-otp`, `copy-button`,
         `animated-circular-progress-bar`, `sidebar`, `repo-docs-content`.
      3. Convert to jsdom/RTL (behaviour, not text): `tooltip` (300ms delay via fake timers +
         transform-origin), `agent` and `public-header` (stub `matchMedia` to reduced motion and assert
         no `y` offset / no translate class).
      4. `sheet.motion`: keep one positive assertion for the 200ms close, or move the class check onto a
         rendered panel; decide while editing.
      Acceptance: `check:styles` fails on an injected violation; each RTL test fails when the prop or
      reduced-motion branch is removed; no `*.motion.test.ts` reads source text afterwards; unit /
      type-check / lint green. Optional scoped Stryker for the two RTL component tests (mutation globs
      need `--mutate` for `shared/ui`).
- [x] **P3d** — done; see the Done entry. The unit file's 5 cases stay; the real transaction and the
      foreign-session `CONFLICT` live in `tests/integration/agent-chat-route.test.ts` (4 cases).
- [x] **P3-matrix** — `docs/testing/TEST-MATRIX.md` generated by `bun --filter @doxynix/web test:matrix`
      from a FULL coverage run + `.test-audit/mutation-runs.md`; colocated rows show source coverage and
      mutation killed/survived/no-cov, integration rows print N/A. The generator warns and marks
      coverage N/A when `coverage-summary.json` comes from a scoped run. Fixed on 2026-11-27: the script
      passed already-ROOT-relative paths into `path.relative`, so under `bun --filter` (cwd = `apps/web`)
      every path came out as `apps/web/apps/web/...`, which also broke mutation-row matching (every
      campaign printed N/A). Paths are now emitted as scanned.

## Accepted, not to be re-opened without a reason

- `billing.portal` "is exposed only through ownerProcedure" and "never logs the portal url" stay as
  source-grep: the behavioural version needs a new integration file with real OWNER/MEMBER plus a
  Stripe mock for one line of code; the logging rule has no semgrep fixture path that would work.
- `pr-impact.service` forwarding tests stay unit: the mocks are inputs, and the orchestrator's cache
  key is the assertion worth keeping.
- [ ] **P3** — 48 unused exports from `knip` (per-case judgment, not a batch)
- [ ] **P3** — coverage gaps: `context-manager.ts` (121 branches), `utils/call.ts` (107),
      webhook routes/handlers, `proxy.ts`, client hooks
- [ ] **P3** — execute stripe sandbox and e2e suites; record results in `ledger.md`

## Next session — 2026-11-30

State at pause: branch pushed, PR **#2447** open; unit **373 / 4224**, coverage **77.35 / 74.50**,
integration **41 / 245**, `validate` **7/7**. All test/doc work is committed; only `.agents/` and
`docs/superpowers/` are untracked and must stay that way.

Planned order (risk-first, each block = tests + red proof + scoped campaign):

1. `server/utils/call.ts` + `analysis/ai/*` (`ai-pipeline`, `sentinel-stage`, `mapper-stage`,
   `architect-stage`, `writer-runner`, `writer-tasks`, `tokenizer`, `safety-context`) — **unit** with
   the model boundary mocked; asserts fallback order, retries, budgets, truncation, stage I/O.
2. `billing/tasks/*` and `webhooks/{stripe,resend,github/action}` routes — **unit / route-level**;
   signatures use `billing/test-fixtures/sign.ts`.
3. `core/auth/{auth-adapter,index}` — **integration** (real Postgres) + unit for callbacks; fix the
   unchecked `emails.send` result for magic links red-first.
4. `core/github/*` and `core/trpc/{context,server}` — **unit** with Octokit/request stubs.
5. Hooks with real logic (`use-notification-actions`, `use-pr-details`, `use-profile-actions`,
   `use-repo-analysis-launch`, `use-map-layout`) — **jsdom `renderHook`**.
6. Per-language query fixtures (`extractors/queries/*`) — **unit**, one fixture per language.
7. e2e/visual block (`proxy.ts`, realtime delivery, blob upload, motion) — needs Doppler
   (`GITHUB_APP_PRIVATE_KEY`); `proxy.ts` is e2e-level, not unit.

Progress 2026-11-30: step 1 done (`call.ts` 84.04% MSI, four stages 50–86%, writers/token/safety
74–85%), step 2 done (Resend 86.96, GitHub action 94.87; billing tasks 100/100/100, `billing.view`
97.44), step 3 adapter done (`auth-adapter` 85.53 after the race fix), step 4 GitHub core done
(`github-api` 78.79, `github-content` 83.50, `github-access-token` 76.64, `github-client` 70.43) and
tRPC core done (`context` 91.23, `server` 88.89, `init` 77.17). Upload/setup routes covered; sentinel
now fails closed; client hooks with logic covered (`use-notification-actions` 86.36, `use-pr-details`
90.80, `use-profile-actions` 82.05, `use-repo-analysis-launch` 94.59); API routes `docs-chat` (83.00),
`mcp` (85.42) and `status` (95.00) covered; every language query spec has a fixture (queries dir 100%
coverage) and browser utilities are covered; auth flows (sign-in 82.35, 2FA 95.65, passkey 89.29)
and the agent surface (tools 66.11 with 100% coverage, reply task 88.20) are covered. Remaining:
realtime client handlers, deeper analysis-engine branches, e2e/visual (Doppler).

New findings (not fixed):
- `call.ts` — no `abortSignal`; 401/abort/schema errors are retried across every model; only the last
  error survives (no cause/aggregate); a stream without `finish` settles zero usage; generation still
  runs after a failed quota reservation; duplicate model lists make “fallback” the same model.
- `sentinel-stage` — **fails open**: the safety sanitizer throws on `/ignore.*instructions/` etc., and
  the catch returns `SAFE`, so the exact inputs the sentinel exists to catch are never classified.
- `mapper-stage` — the static-analysis fallback runs before `documentationInput` is built (modules
  always empty); a degraded mapper is stamped `success`.
- `writer-tasks` — architecture `promptChars` omits the risks/onboarding payloads; duplicate
  `providerOptions` key; `writer-orchestrator` builds and discards `writerErrors`; the 12-minute timer
  includes queue wait and does not cancel the admitted task.
- `safety-context` — `invalidPaths` are reported but still embedded in the XML; JSON truncation can cut
  a string literal; `tokenizer` under-counts Devanagari/Thai.
- Resend route — the “requestId is the svix-id” comment is wrong (the envelope uses the outer store).
- `auth-adapter` — `incrementOne` is still find-then-update (a guarded counter can pass a stale
  guard); `consumeOne` is now race-safe via `P2025 → null`. `user.email_hash` has two writers with
  different normalization, so an admin email update can store a hash no lookup reproduces;
  `select`/`join` are ignored (over-fetches encrypted columns); operator mapping only covers the
  subset Better Auth emits today.
- `core/github` — `getRepoTree` now only swallows 409; access-token cleanup still runs outside the row
  lock (a late 401 cleanup could wipe a peer rotation).

Level rubric: pure logic → unit; hooks/timers/DOM → jsdom; shared primitives only → RTL; DB/tenancy →
integration; signatures/auth/streaming → route-level or e2e; real CSS/layout/download → e2e.

Skip by policy: data/config (`code-samples`, `*-labels`, `date-fns-locales`, `sentry*`, `llms*.txt`),
thin TRPC query wrappers, unit tests for `proxy.ts`. Before covering a 0%-unit module, check the
integration suite (some are integration-only: `staging.service`, installation webhook).

Commands: coverage + matrix:
`CI=true bun --filter @doxynix/web test:coverage && CI=true bun --filter @doxynix/web test:matrix`.

## Not touched on purpose

- `.agents/` — the owner is replacing the `ui-taste` skill: no reads, edits, deletes, staging or
  commits anywhere under it until they say otherwise. Stage explicit paths only; never `git add -A`.
- `docs/superpowers/plans/2026-11-25-prompt-*.md` (+ `prompt-architecture-index.md`) belong to another
  AI session: do not read, edit, move or delete them. Our only file under `docs/` is the generated
  `docs/testing/TEST-MATRIX.md`.

- Unused component/icon files the owner wants to keep (`navigation-menu`, 4 brand icons,
  `metrics.ts`, `animated-circular-progress-bar`); they are restored and remain unused
- `apps/web/next.config.ts` — pre-existing unrelated change, must be split out before any commit
- `packages/cli/src/core/git.ts` — real bug fix from an earlier phase, kept as the only non-test diff

## Execution rules

One item per change, red→green proof, no mass rewrites. Every **new or strengthened test file** also gets
a scoped mutation run (`STRYKER_TEST_FILE=<test> --mutate <source>`); survivors are classified as a weak
assertion (fix it) or an equivalent mutant (document it). A test that kills no mutant is decoration.

**Defects are fixed on the spot, not just recorded.** If a test exposes a real bug or a meaningful
deficiency, the same session fixes it with a red proof. Only deliberate design decisions or fixes that
need a separate contract change are recorded here with the reason.

Never run two test suites at once on this machine
(shared `dxnx_web_test` reset + in-memory Redis on 18777). Integration runs use the isolated database
`dxnx_web_isolated_test` when another run may be active.

## Next session — 2026-12-01

State at pause: unit **436 / 5314**, coverage **90.17 / 86.60**, integration **41 / 245**,
`validate` **7/7**, ledger **178 rows**. Tree clean apart from the protected `.agents/`,
`docs/superpowers/`, `docs/assets/` and `README.md` paths.

Progress 2026-11-30 (later waves): realtime client handlers 6 at 100% MSI and three runtime payload
contracts fixed; engine branches at ~100% line/branch (artifacts 69.76, doc-sections 73.25,
fact-collector 75.79, entrypoints 82.05, structure 78.87); staging 100%, webhook push/repository/
delivery 100%, installation 93.85%, cleanup/history tasks 100%, billing.resolver 96.73%,
billing.reconciliation 94.53%.

Planned order:

1. **Money remainder** — `usage/usage.ts` (89/62), `billing.risk` (85/72),
   `checkout`/`invoices`/`plan-changes` (91/80, 91/71, 85) — unit + campaigns; then the
   `field-encryption/{cipher,rewrite,extension}` crypto pass with integration on real Postgres.
2. **Engine branch debt** — `metrics/code-metrics` (88/**33 branch**), `duplication-metrics` (95/64),
   `code-metric-scan` (94/81), then `node-explainer` (68/66), `mapper-skeleton` (79/65),
   `repo-file-scanner` (74/64), `project-result-overview` (77), `semantics` (86/83).
3. **Client logic** — `use-repo-selection` (0%), `use-map-layout` (11%, pure exports first),
   `appearance-preferences` (72/60), then the hook batch and the router-contract authz table.
4. **e2e/visual (V1/E1)** — proxy, realtime, upload, motion; needs the Doppler build
   (`GITHUB_APP_PRIVATE_KEY`).

Recorded decision: the reconciliation batch-abort on a subscription without `items` is intentional —
`fromStripeSubscription` throws `NonRetryableBillingError("SUBSCRIPTION_ITEM_MISSING")` and the run
fails whole, because the payload shape is corrupt rather than a per-record Stripe error.

Decision recorded: stay on **jsdom**. A happy-dom migration was evaluated and rejected (low runtime
savings, high churn in the hand-stubbed observers/media/canvas/location behaviour); browser truth stays
with Playwright, not a different unit environment.

## Where we are — 2026-12-12 (decision fixes)

Unit **493 files / 7470 tests**, integration **42 / 281**, coverage **97.67 / 96.31**, `validate` **7/7**,
`security:semgrep` clean, ledger **316 rows**.

Every open decision was either fixed or explicitly rejected. No prompt text was touched (the sentinel role is
being rewritten by the owner).

**Fixed**

- **`billing.admin`** — a `SUBSCRIPTION_REVIEW` issue carrying only one of `externalObjectId`/`workspaceId`
  rejected as `{resolved: true}` while nothing was recomputed. It now throws `PRECONDITION_FAILED` /
  `BILLING_SUBSCRIPTION_UNREADABLE`; the both-null case still resolves, because it was never actionable. Two
  tests that pinned the old behaviour were rewritten (red first).
- **`billing.checkout`** — if deleting the placeholder failed, the fresh `pending` row blocked the next attempt
  for the full TTL. On a failed delete the row is now marked `externalStatus: "failed"` (ignored by the
  `["complete","open","pending"]` guard) and a warning is logged if even that fails. Also pinned that the
  placeholder is **created** as `"pending"` — that is the status the concurrent-tab guard looks for.
- **`git/clone`** — a stalled transfer now aborts via git's own `http.lowSpeedLimit=1000` /
  `http.lowSpeedTime=60`. Deliberately a **stall** guard, not a total timeout: a partial clone of a large
  monorepo can legitimately exceed a minute, while a transfer below 1 KB/s for 60 s is a hang.
- **`document-file-preview`** — the preview now carries `analysisId`/`commitSha` (optional on
  `DocumentFilePreviewResult`), including through every fallback, so a preview can be traced to its analysis.
- **`fact-collector`** — deleted the dead lockfile handler. It matched `package-lock.json` / `pnpm-lock.yaml` /
  `yarn.lock` and passed the basename as a framework token, but no catalog alias contains `lock`, so it could
  only ever yield zero facts; a lockfile basename cannot identify a framework.
- **`safety-context`** — deleted the write-only strategy registry (`strategies`, `registerStrategy`,
  `setupDefaultStrategies`). Nothing read it, so the public method promised an effect it never had.
- **`fix-generator`** — `applySearchReplace` now preserves CRLF, so a one-line fix to a CRLF file is no longer a
  whole-file rewrite. Matching still runs on normalised LF.
- **Changelog budget** — `selectedTokens: 25_000` extracted to a named constant in `writer.tasks.ts` (the
  literal was never in `writer-tasks.ts`).
- **Magic-link** — already fixed before this wave (`sendMagicLink` throws on a Resend `{ error }`); an existing
  test pins it, and disabling the throw makes exactly that test red. The STATUS entry was stale.
- **Dead code removed** — the redundant second OR operand in `optimizers.ts` (every extension already comes from
  `TREE_SITTER_SUPPORTED_EXTENSIONS`) and the five unreachable signal blocks in `semantics.getStructureSeedScore`
  (its only caller returns before the seed score for every strong signal and for config).

**Rejected as not real**

- **`traverse` aliasing.** The claim was that an aliased payload (`{create: shared, update: shared}`) leaves the
  second alias in plaintext. It does not: `writePath` mutates in place and `cloneForRewrite` preserves aliasing,
  so both aliases observe the ciphertext. A test now pins that; no encryption code changed.

**Kept on purpose**

- `code-counter.ts:190-207` and the clamp tail in `project-result-overview.ts` are unreachable **with the current
  tables and caps**, but they are defensive fallbacks. Deleting them to remove two mutants would trade future
  safety for a metric.
- `billing.admin`'s `page.at(-1)?.id ?? null` stays: removing `?? null` does not type-check, and the value is
  already guaranteed.

**MSI after the fixes** (code changed, so every affected row was re-run): `semantics` 99.16, `safety-context`
98.63, `billing.admin` 98.61, `billing.checkout` 95.79, `optimizers` 94.30, `fact-collector` 91.25,
`fix-generator` 87.01.
## Where we are — 2026-12-12 (prompts, policy, resize hook)

Unit **493 files / 7463 tests**, integration **42 / 281**, coverage **97.64 / 96.26**, `validate` **7/7**,
`security:semgrep` clean, ledger **309 rows**.

| Subject | MSI before | MSI after | Survivors |
| --- | ---: | ---: | ---: |
| `ai/prompts-refactored` | 24.77% | **67.57%** | 167 → 72 |
| `engine/core/project-policy` | 92.58% | **93.59%** | 39 → 33 |
| `shared/lib/hooks/use-resizable` | 80.46% | **94.83%** | 28 → 8 |
| `analysis/tasks/handle-task-error` | — | **100.00%** | 0 (15/15) |

**The prompts module is the case where the naive answer is wrong.** Asserting the whole prompt verbatim would pin
prose and break on every copy edit while catching nothing. The 95 kills are **contract fragments only**: JSON keys
and the required output shape, XML input channels, the parsed output headings, the `<<<<<<< SEARCH` / `=======` /
`>>>>>>> REPLACE` sequence, the `</finding>\n<finding` join separators, `NodeID[`, the `[[path]]` traceability
notation, the line-anchored `# UNSAFE TRIGGERS` / `# SAFE TRIGGERS` headings (the old bare substring check was
inside `"UNSAFE TRIGGERS"`, which is exactly why it survived), the English output rule and the strict-mode
injection filter. The 70 classified are prose, grouped per template in the wave comment.

**Real prompt-quality defect found, not fixed (needs a content decision):** the `security-sentinel` role blurb in
`prompt-builder.ts` primes the model as an "Offensive Security Engineer … OWASP Top 10 … categorize findings by
severity (High, Medium, Low)", while the sentinel's task and schema are a single `SAFE | UNSAFE` prompt-injection
verdict. The role text is copied from the code-auditor role and contradicts the job. Changing prompt copy needs an
eval, not a unit test, so it is recorded rather than silently rewritten.
## Where we are — 2026-12-12 (facts, graph, safety context)

Unit **493 files / 7425 tests**, integration **42 / 281**, coverage **97.62 / 96.23**, `validate` **7/7**,
`security:semgrep` clean, ledger **305 rows**.

| Subject | MSI before | MSI after | Survivors |
| --- | ---: | ---: | ---: |
| `engine/core/fact-collector` | 75.79% | **88.84%** | 115 → 53 |
| `engine/core/graph` | 87.38% | **90.29%** | 26 → 20 |
| `ai/safety-context` | 84.81% | **91.77%** | 20 → 13, no-cov 4 → 0 |
| `logic/semantics` | — | 94.32% | 29 (all unreachable) |

`fact-collector`'s 53 equivalents are all parser-shaped — `fast-xml-parser` returns `{}` for every non-XML input,
so the object guards always pass. The manifest boundaries that were real are now pinned by hand-built fixtures
(handler gating, composer/cargo/go.mod/csproj/maven/pubspec shapes, confidence precedence).

**Three structural findings recorded (not fixed):**

1. **The lockfile handler collects nothing.** `FactCollector.manifestHandlers` matches
   `package-lock.json` / `pnpm-lock.yaml` / `yarn.lock` and passes the basename as a token, but
   `FRAMEWORK_CATALOG` has no alias containing `lock`, so every such file yields zero facts. Either the catalog
   is missing aliases (lockfile-based framework detection silently never works) or the handler is dead code.
2. **`SafetyContext.strategies` is write-only.** `registerStrategy` and `setupDefaultStrategies` fill the map and
   no method ever reads it (grep: declaration plus `set` calls only). The public `registerStrategy` therefore
   promises an effect it never has — if that is meant to be a safety feature, it is silently inert.
3. **`semantics.getStructureSeedScore` has four dead blocks.** Its only caller returns `true` before the seed
   score for any strong signal, so `+5`/`+4`/`+4`/`+3` for entrypoint/api/hotspot/finding/fact/onboarding can
   never run. This is why 29 mutants are unkillable.

**Process note:** an aborted Stryker run left `apps/web/.stryker-tmp` behind and no source mutation; the
directory was removed and the three test files re-verified before the campaigns were re-run.
## Where we are — 2026-12-11 (analysis helper bag closed)

Unit **493 files / 7394 tests**, integration **42 / 281**, coverage **97.61 / 96.22**, `validate` **7/7**,
`security:semgrep` clean, ledger **301 rows**.

| Subject | MSI before | MSI after | Survivors |
| --- | ---: | ---: | ---: |
| `analysis/analysis.mapper` | 87.06% | **98.71%** | 40 → 4 |

The mapper produces the DTO the customer reads, so the 36 kills are asserted as exact objects rather than partial
matches: findings-to-node scoping, the ten group-marker defaults, zone api/risk markers, the cache key and tags
with the `unknown` fallback, `selectPrimaryFile` scoring and tie-break, `analysisRef`, and the `scores`/`signals`
payloads. The 4 survivors are unreachable: a node group is never empty, a null `zoneId` group is always dropped
by the lookup, and `i <= changedFiles.length` reads `undefined` that the existing guard continues past.

**Today's total:** `optimizers` 59.32 → 91.53, `analysis.utils` 73.23 → 96.90, `evidence-derived` 70.23 → 97.21,
`writer-tasks` 82.72 → 96.34, `evidence-support` 92.38 → 99.05, `analysis.mapper` 87.06 → 98.71,
`writer-runner` unchanged (all survivors are log text or a `clearTimeout` on a settled promise).

**Two lessons worth carrying:**
1. **A verdict is not evidence until the mutation has been applied.** On `optimizers`, five entries the
   2026-11-22 pass had called "equivalent" were reachable and are now killed.
2. **Zero kills can be the correct answer.** `writer-runner` has nothing observable left; a test asserting the
   log string would pin a literal, not a behaviour.
## Where we are — 2026-12-11 (analysis helpers and evidence)

Unit **493 files / 7382 tests**, integration **42 / 281**, coverage **97.61 / 96.22**, `validate` **7/7**,
`security:semgrep` clean, ledger **300 rows**.

| Subject | MSI before | MSI after | Survivors |
| --- | ---: | ---: | ---: |
| `analysis/analysis.utils` | 73.23% | **96.90%** | 111 → 14, no-cov 10 → 0 |
| `engine/core/evidence-derived` | 70.23% | **97.21%** | 62 → 6, no-cov 2 → 0 |
| `engine/core/evidence-support` | 92.38% | **99.05%** | 4 → 0, covered 100% |

`analysis.utils` is the shared helper bag the whole pipeline leans on, so the 107 kills are boundary work: 15
minification rows, 6 signal-count rows, exact prompt-guidance strings, exact section renders, scoring rows and
dedupe. Its 14 equivalents are all guards already implied by their surroundings — six `?.join` calls inside
`(x ?? []).length > 0`, an empty-haystack early return the loop also answers 0 from, and four es-toolkit `order`
values that are all "not `asc`" and therefore descending.

`evidence-support` closed the route-inventory filter entirely: a route living in a test file is not an endpoint,
an rpc route carrying a method is not counted as http, two files sharing a base name keep both lookups, and a
path with no basename is not bucketed under `""`. The single remaining uncovered mutant is
`method: route.method ?? "GET"` — unreachable because the filter above guarantees a non-null method.

Still queued: `analysis/analysis.mapper` (40 survivors, 87.06%) — not yet triaged.
## Where we are — 2026-12-11 (LLM context optimiser and writer stage)

Unit **493 files / 7316 tests**, integration **42 / 281**, coverage **97.59 / 96.02**, `validate` **7/7**,
`security:semgrep` clean, ledger **297 rows**.

| Subject | MSI before | MSI after | Survivors |
| --- | ---: | ---: | ---: |
| `server/utils/optimizers` | 59.32% | **91.53%** | 73 → 20, no-cov 23 → 0 |
| `ai/writer-tasks` | 82.72% | **96.34%** | 27 → 6, no-cov 6 → 1 |
| `ai/writer-runner` | 75.86% | 75.86% | 7 (all log/no-op) |

**The optimiser lesson: a verdict is not evidence until the mutation has been applied.** Five entries the
2026-11-22 pass had called "equivalent" were reachable and are now killed — the non-TS body node types
(`.py`/`.c`/`.rb`/`.swift`), the optional chaining that matters when `getRuntime` rejects or a 5 MB input yields
a null tree, the `Date`/`RegExp` guards (a `Date` with a `text` field, a null-prototype object with `text`), and
`isAiTextLike(...)` → `true`. The old pass reasoned from the module's shape; this one applied each mutation and
watched the test.

`writer-runner` produced **zero** kills and that is the honest result: `clearTimeout` on an already-settled
promise and log text cannot change an outcome. Writing a test for the log string would pin a literal, not a
behaviour.

Recorded, not changed: the second OR operand at `optimizers.ts:63` is unreachable (all six extensions already
come from `TREE_SITTER_SUPPORTED_EXTENSIONS`).
## Where we are — 2026-12-10 (LLM limiter and doc linking)

Unit **493 files / 7280 tests**, integration **42 / 281**, coverage **97.55 / 95.90**, `validate` **7/7**,
`security:semgrep` clean, ledger **294 rows**.

| Subject | MSI before | MSI after | Survivors |
| --- | ---: | ---: | ---: |
| `ai/llm-limiter` | 71.58% | **93.99%** | 47 → 8, no-cov 5 → 3 |
| `logic/section-graph-linker` | 89.88% | 88.20% (kills 150 → **156**) | 17 → 21 |
| `logic/graph-navigator` | 95.28% | 95.28% | 19 (all inert) |

**Tenth real bug: a prose path mention never linked.** `"See the file src/app.ts."` produced no graph link,
because the capture `[^\s"'>]+` swallowed the sentence punctuation and compared `src/app.ts.` against
`src/app.ts`. Same for `,` and `)`. Trailing `[.,;:!?)\]]` is stripped now, and the case includes two marks in a
row so a single-character strip cannot pass. The linker's MSI percentage fell only because the fix added ten
mutants to the denominator: absolute kills rose 150 → 156, and every remaining survivor is a previously
classified equivalent.

**Eleventh real bug: a `null` rejection became a `TypeError`.** `llm-limiter` classified the rejection value as
`Record<string, unknown>` and read `.status` immediately, so a task rejecting with `null` surfaced
`TypeError: Cannot read properties of null` — the real rejection was lost, and the caller could not tell what
happened. `(error ?? {})` fixes it; the red test asserted exactly that `TypeError`.

**Rejected as not real:** the report also claimed the backoff could become `NaN` (`parseFloat(".")`), but
`parseGoogleRetryAfter` already returns `null` for an unparseable capture — `null ?? 15_000` holds. Recorded so
nobody "fixes" a non-bug.

`llm-limiter`'s 41 kills cover the spend invariants: the 230k sliding-window bucket, the deterministic jitter and
`reset−now` clamp, the admission log only on a retry, the 429 paths (headers as object/callable, HTTP-date
`Retry-After`, callable error objects), and the "never admitted after 14 denials" rejection. Its 62 timeouts are
timer-based and count as detected.
## Where we are — 2026-12-10 (analysis selection and fix generation)

Unit **493 files / 7263 tests**, integration **42 / 281**, coverage **97.54 / 95.86**, `validate` **7/7**,
`security:semgrep` clean, ledger **291 rows**.

| Subject | MSI before | MSI after | Survivors |
| --- | ---: | ---: | ---: |
| `logic/differential-analyzer` | 84.67% | **99.62%** | 40 → 1 |
| `logic/fix-generator` | 84.65% | 86.84% | 28 → 23, no-cov 7 |
| `logic/project-result-overview` | 74.42% | 75.35% | 29 → 27, no-cov 26 |

`differential-analyzer` decides which changed files are analysed, so its boundaries are now exact: a file with
exactly 1000 changed lines stays in, exactly 300 added lines is **not** dense, the AI dedupe key is the first 30
characters of the message, and severity maps at the CRITICAL/HIGH/MEDIUM/LOW thresholds. The near-miss that
justified the work: `meanBy([])` in es-toolkit is `0/0 = NaN`, not zero — without the empty guard a run with no
findings would report `riskScore: NaN`.

`fix-generator` could only be raised to 86.84%, and the reason is a **structural finding**: `FixRecommendation`'s
`diffs` and `description` are computed on every call and then dropped by `createFixFromAnalysis`, so 12 mutants
have no observable effect. A one-line fix to a CRLF file also returns a whole-file rewrite, because
`applySearchReplace` always normalises to LF — pinned as current behaviour, but it can ship a noisy patch.

Deleted-data candidates now stack up: `fix-generator.ts:116-121` + `:138/:143/:148/:153/:161` (built then
dropped), `fix-generator.ts:45-56` (unreachable zero-diff branch), `code-counter.ts:190-207` (unreachable
delimiter fallback). Deleting them removes unkillable mutants instead of leaving permanent gaps.

Re-run confirmations (identical survivors, existing verdicts stand, new rows only where the number moved):
`optimizers` 59.32%, `use-profile-actions` 82.05%, `use-map-layout` 89.33%, `billing.events` 94.86%,
`date-utils` 83.72%.
## Where we are — 2026-12-10 (admin money console and code metrics)

Unit **493 files / 7251 tests**, integration **42 / 281**, coverage **97.54 / 95.86**, `validate` **7/7**,
`security:semgrep` clean, ledger **288 rows**.

| Subject | MSI before | MSI after | Survivors |
| --- | ---: | ---: | ---: |
| `billing/billing.admin` | 69.76% | **98.54%** | 62 → 3 |
| `engine/metrics/code-counter` | 69.66% | **93.79%** | 38 → 7, no-cov 6 → 2 |

`billing.admin` is the operator console for billing issues, so the new cases assert every read exactly
(`select` + `where` id/`provider`/`workspaceId`) — an issue must not be healed against another workspace's row.
The note sanitizer is pinned by one note with an address and a URL and the exact redacted output: operator free
text must not carry PII or links into JSONB. The merge no longer accepts a string spread, the Stripe retrieve
keeps `{expand: ["latest_invoice"]}`, and a 50-row final page must not emit a cursor.

`code-counter` is now table-driven: 17 cases, each with a hand-computed counter object. The block-comment state
machine is pinned at the edges that actually decide a metric — a blank line inside a block, code after the
closer on the same line, a TODO before vs after the closer, and the one-line `/* note */` / `/* note */ code`
split.

Confirmed unchanged: `billing.events` (94.86%) and `date-utils` (83.72%) were campaigned earlier; the re-run
produced identical survivors, so their existing verdicts stand and no new rows were added.

**Open decision (recorded, not changed):** `billing.admin.ts:143-145` + `:209-211` — a `SUBSCRIPTION_REVIEW`
issue that has `externalObjectId` but a null `workspaceId` returns `{resolved: true}`, writes `status: RESOLVED`
and logs `billing.issue_resolved`, while `loadReviewProjection` short-circuits and nothing is recomputed. The
operator is told the heal succeeded. Either fail loudly (`PRECONDITION_FAILED`) or emit an explicit warning —
both the guard and its test change together.

**Dead code candidate:** `code-counter.ts:190-207` (`if (syntax.blockEnd)` else plus the fallback) is unreachable
with every entry in the delimiter tables; deleting it removes two permanently-no-coverage mutants.
## Where we are — 2026-12-09 (inbound webhooks and the billing catalog)

Unit **493 files / 7220 tests**, integration **42 / 281**, coverage **97.53 / 95.83**, `validate` **7/7**,
`security:semgrep` clean, ledger **286 rows**.

| Subject | MSI before | MSI after | Survivors |
| --- | ---: | ---: | ---: |
| `webhooks/issue-comment-webhook-handler` | 50.00% | **97.67%** | 27 → 2, no-cov 16 → 0 |
| `webhooks/review-comment-webhook-handler` | 41.18% | **100.00%** | 15 → 0, no-cov 5 → 0 |
| `billing/billing.catalog` | 49.09% | **100.00%** | 21 → 0, no-cov 7 → 0 |
| `core/billing/seat-preview` | 68.42% | **100.00%** | 12 → 0 |
| `billing/billing.snapshot` | 93.94% | **96.97%** | 4 → 2 |
| `users/owned-subscription` | — | **100.00%** | 0 (43/43) |

The inbound webhooks were the weakest subjects in the suite and the ones where a gap is a security bug, not a
missing assertion. What was entirely unexecuted before this wave: the **bot guard** (our own comment must not
start an analysis — otherwise a bot can loop), a comment from a *different* App bot (must still be answered), a
human account that happens to use the bot's login (must not be treated as the bot), the `created` vs `edited`
guard, an empty repository set, and the **CONFLICT on the mirror insert** — a duplicate delivery must return null
without revalidating or publishing.

`billing.catalog` decides which plan a Stripe price maps to. It now pins the full entitlement record per plan
from the plan constants (not recomputed), the empty/whitespace price guard, a missing currency rejected as a
catalog error instead of a `TypeError`, and error messages that name the rejected price/currency/interval.

**A vacuous test, caught and fixed.** The first version of the `billing.snapshot` rethrow case used a throwing
`currency` getter. It passed under every mutant, because `currency` is read in `fromStripeSubscription`'s object
literal *before* `priceKnown`'s `try`, so the `TypeError` escaped the guard entirely. Switching to `recurring`,
which is read only inside the `try`, made the mutant red. A test that cannot fail is worse than no test: it
looks like coverage.

**Equivalents recorded** (6 in total this wave): two `?? ""` fallbacks in the issue-comment handler that only feed
`repoById.get(...)` where ids are uuidv7, and two string-type checks in `billing.snapshot` that the following
`invoice.status !== "paid"` already covers.
## Where we are — 2026-12-09 (security detection and field encryption)

Unit **493 files / 7188 tests**, integration **42 / 281**, coverage **97.51 / 95.76**, `validate` **7/7**,
`security:semgrep` clean, ledger **281 rows**.

| Subject | MSI before | MSI after | Survivors |
| --- | ---: | ---: | ---: |
| `extractors/security-signals` | 95.12% | **97.56%** | 2 → 1 |
| `field-encryption/keyring` | 88.89% | **100.00%** | 1 → 0 |
| `features/auth/two-factor-code` | — | **100.00%** | 0 (1 mutant) |
| `field-encryption/traverse` | 67.74% | **90.32%** | 19 → 6, no-cov 1 → 0 |

`security-signals` pins the wasm tree lifetime: `finally { tree?.delete() }` is the only thing stopping a leak of
one tree per scanned file, and it is now asserted on the success path and on a failing query compilation. The
remaining survivor (`spec == null` with a non-null `querySource`) is unreachable: every extension in
`SECURITY_QUERY_SPECS` is also in `SPECS`.

`traverse` is the encryption/decryption walk. The new cases pin the 64-segment depth cap (a `>` vs `>=` mutant
changes the maximum depth to 63), the classification of every Prisma value kind, the root node's empty key/path,
and a cyclic walk with an exact visited set plus a **visit budget that throws** — so a mutant that keeps doing
work fails fast instead of grinding. Two mutants genuinely do no observable work (`while (stack.length >= 0)`,
an erased loop body): no callback runs, no host API is touched, so only the runner's process timeout can detect
them. A `pop` spy was considered and rejected — that couples the test to the implementation.

**Latent gap reported, not patched:** `traverse.ts:35-38` plus `rewrite.ts:42` mean an *aliased* object in a
Prisma payload (`const shared = {accessToken}; {create: shared, update: shared}`) is visited once, so only one
alias is rewritten and the other stays plaintext. Ordinary Prisma results and args are trees, so this is
unreachable today; the `seen` set is a cycle guard. Worth a decision if the traversal is ever reused for
arbitrary JSON.
## Where we are — 2026-12-09 (access and auth campaigns)

Unit **492 files / 7181 tests**, integration **42 / 281**, coverage **97.50 / 95.75**, `validate` **7/7**,
`security:semgrep` clean, ledger **277 rows**.

| Subject | MSI | Survivors |
| --- | ---: | ---: |
| `core/auth/api-key-scopes` | **100.00%** | 0 (13/13) |
| `core/auth/resolve-session` | 76.92% → **92.31%** | 6 → 2 (equivalent) |
| `entities/api-key/api-keys.utils` | **100.00%** | 0 (12/12) |
| `features/admin/next-role` | **100.00%** | 0 (7/7) |

`resolve-session` is the one that mattered: it decides whether a request is an API key, a cookie session, or
anonymous. The survivors let the token keep the `Bearer ` prefix or its surrounding whitespace, and let the
cookie lookup run with no headers at all. All are now asserted through the exact argument handed to the
verifier and to `getSession`.

**A lesson about "equivalent".** Two mutants looked like a real gap — `if (token.length > 0)` forced to `true`
would spend a verification on an empty token. It cannot happen: WHATWG `Headers` strips trailing whitespace, so
any value that still satisfies `startsWith("Bearer ")` has a non-whitespace character after the prefix. A test
was written for the empty token, proved unfalsifiable under any mutation, and was removed rather than kept as
decoration. That is the difference between covering a line and constraining a decision.

Skipped in this batch: `sign-in-guard.test.ts` and `magic-link-send.test.ts` do not have a matching colocated
source module (they exercise `server/core/auth/index.ts` and the email guard), so a scoped campaign there would
measure a 300-line auth config through two narrow test files. Left for a dedicated pass.
## Where we are — 2026-12-09 (money campaigns: subscriptions, tax, portal, ownership)

Unit **492 files / 7179 tests**, integration **42 / 281**, coverage **97.50 / 95.75**, `validate` **7/7**,
`security:semgrep` clean, ledger **273 rows**.

| Module | MSI before | MSI after | Survivors |
| --- | ---: | ---: | ---: |
| `billing.ownership` | — | **100.00%** | 64/64 |
| `billing.subscriptions` | 48.15% | **97.22%** | 138 → 9, no-cov 30 → 0 |
| `billing.tax` | 54.88% | **98.78%** | 32 → 1 |
| `billing.portal` | 84.00% | **100.00%** | 8 → 0 |

`billing.subscriptions` was the weakest module in the suite at **48%** despite 95/90 coverage. Its 30 no-coverage
mutants turned out to be unasserted by **every** colocated test file, not just the scoped one — a null
entitlement state, an unknown stored state, `CUSTOMER_MAPPING_MISSING`, the `active || trialing` activation guard
(and the negative: a paid invoice alone must not set `activatedAt`), the sticky-revival review, TEAM
preservation, and each of the seven per-limit `planStale` comparisons now have cases.

`billing.tax` matters more than its size: it decides whether a sale may start. The suite now refuses an empty
jurisdiction list (a production empty list means zero tax collected), requires both `status === "active"` **and**
a head office for readiness, treats an empty `missing_fields` as nothing missing, lists only active registrations,
returns without an issue for `total <= 0` or a null `total_taxes`, defers on `requires_location_inputs`, and
asserts the issue row whole.

**No new production bug in this wave** — every mutated decision already behaved correctly; the gaps were
assertions, not defects. One test-hygiene defect was fixed: a `tax` case silently depended on a sibling
`describe`'s mock state and threw when run alone, which would have produced a false kill.

**Nine equivalent verdicts** recorded per mutant: the `planChanged`/`planStale` cluster (forcing either writes
limit values that already equal the row), two `graceEndsAt` optional chains, `existing?.isCurrent ?? null`, and
the tax reduce sign.
## Where we are — 2026-12-08/09 (money campaigns: four modules triaged)

Unit **492 files / 7135 tests**, integration **42 / 281**, coverage **97.48 / 95.64**, `validate` **7/7**,
`security:semgrep` clean, ledger **269 rows**.

**Coverage is no longer the metric, and this wave is the proof:** four money modules at 100% line/branch
coverage started at 65–83% MSI.

| Module | MSI before | MSI after | Survivors |
| --- | ---: | ---: | ---: |
| `billing.checkout` | 74.76% | **96.12%** | 52 → 8 (all equivalent) |
| `billing.plan-changes` | 65.00% | **100.00%** | 42 → 0 |
| `billing.invoices` | 81.73% | **100.00%** | 13 → 0, no-cov 6 → 0 |
| `billing.state` | 83.45% | **98.62%** | 24 → 2 (equivalent) |
| `billing.operations` (re-run) | 95.65% | 95.74% | 11 → 11 (pre-existing sanitizer verdicts) |

**Ninth real bug fixed: a retried seat change lost its idempotency.** `changeSeats` returned
`{ changed: false }` whenever `quantity === current.quantity`, *before* `runBillingOperation`. After the webhook
projected the new quantity, a client retrying the same `requestId` got no `operationId` and no stored
`prorationBehavior` — and, worse, reusing that `requestId` with a *different* quantity skipped the request-hash
comparison entirely, so a body mismatch passed silently instead of raising `BILLING_IDEMPOTENCY_CONFLICT`. Fixed
with a read-only `lookupBillingOperation` in `billing.operations.ts` (same parse, same hash rule, same
`existingOperationState`, now shared with the insert path) and `storedProration()` so both replay branches read
the stored behaviour identically. Red proof: both new cases failed on the old code with exactly
`expected { changed: false, quantity: 1 } to deeply equal { changed: true, … }` and `promise resolved instead of
rejecting`.

**A survivor outside the reported list.** The `checkout` re-run still had two live mutants; tracing them showed
`ensureCustomer`'s `findFirst` without its `where` clause returns **another workspace's Stripe customer**. The
fixture had no foreign row, which is why the mutant lived. A case now seeds `cus_other` in a different workspace
and asserts a new customer is created; with the `where` dropped, `customers.create` is called zero times.

**Equivalent verdicts written down** (so the next campaign starts from a documented baseline): `checkout`'s
`kind` ternary is only read as `kind === "open"`, its `.catch(() => null)` chain cannot distinguish null from
undefined, and its `customerId` initialiser is overwritten before any read; `state`'s `previousStatus != null` is
redundant because `Set.has(null)` is already false, and `NO_SUBSCRIPTION` is unreachable as a target.

**Process note:** subagents prove a kill by applying the exact mutation from the dump, running only their test
file, and restoring with `git checkout`. That is faster than a Stryker round-trip and keeps the orchestrator's
campaigns serial (`inPlace`). The orchestrator re-runs the campaign afterwards to confirm the numbers.
## Where we are — 2026-12-08 (campaigns: stripe-client and github-client)

Unit **492 files / 7059 tests**, integration **42 / 281**, coverage **97.47 / 95.64**, `validate` **7/7**,
`security:semgrep` clean, ledger **264 rows**.

**The point of this day was not coverage — it was proving the previous wave's tests bite.**

- `stripe-client` — first campaign: **17 mutants, 17 killed, 100% MSI**. The namespace, the blank-key refusal
  and the client cache are all load-bearing.
- `github-client` — re-run: **70.43% → 100% MSI**, survivors **16 → 0**, no-coverage **18 → 0**. The old
  survivors sat exactly in the throttle/log/`getInstallationInfo` regions the contracts wave had covered, so
  this result is the direct proof that those tests are not decorative. Eleven survived the first pass; all
  eleven were real decisions and were killed by new cases rather than declared equivalent:
  - `retry.doNotRetry` and `userAgent` — retrying a 4xx burns quota on a request that cannot succeed, and an
    empty UA stops GitHub attributing the traffic to the app.
  - the auth error's `message` and `name` — the 401 path logs and serializes them.
  - `owner != null` — without it an unpinned lookup lets an installation outrank the user's own OAuth token.
  - the three `options?.` accesses — `resolveClientContext`'s third argument is optional; a required-options
    mutant turns a clean `GitHubAuthRequiredError` into a `TypeError`.
  - both `parseUrl` public messages — the copy the user is shown.

Both HTML reports are in `apps/web/reports/testing/mutation/` (gitignored).
## Where we are — 2026-12-07 (money, proxy and analysis contracts)

Unit **492 files / 7054 tests**, integration **42 / 281**, coverage **97.47 / 95.64**, `validate` **7/7**,
`security:semgrep` clean.

This wave was selected by *decision*, not by percentage: a candidate branch was only written if flipping it
changes something a user or an operator would notice. Candidates that were coverage artifacts were skipped and
named in the reports.

**Money and security**
- `stripe-client` (71/50 → 100/100): `providerEnvironment()` picks the Stripe idempotency-key namespace, and a
  blank key fails before a client is constructed; the module-scoped client is reused.
- `github-client` (76.59 → 100): both throttle handlers return `retryCount < 2` at 0/1/2 — the plugin reads that
  boolean even though the published signature declares `void`. Pinned that `getInstallationInfo` authenticates
  as the **system** installation (`GITHUB_SYSTEM_INSTALLATION_ID`) while querying the passed id; using the
  inspected installation's token would widen app trust.
- `billing.webhook` (92.6 → 100): a failed dedupe read yields `500 STORE_FAILED`; a failed hash-mismatch issue
  write still returns **200**, because a non-2xx would make Stripe retry a payload we will never accept.
- `app/api/proxy/route.ts` (69 → 97.4 branch): the SSRF guards are now proven fail-closed — 401 before touching
  the target, 400 on missing/unparseable URL, `isSafeIp` treats an unclassifiable address as unsafe,
  `ssrfSafeLookup` surfaces a DNS error and fails closed on an unclassifiable answer, non-GET bodies are forwarded.

**Analysis output and audit**
- `document-materialization` (88 → 100): `CONTRIBUTING`/`CHANGELOG` write to their own files; flipping either
  would overwrite the customer's `README.md`.
- `diff-node-mapper` (61 → 94 branch): arrow/function-expression take the enclosing declarator name; a grammar
  without a `name` field is attributed by type+line, never by body text; unsupported extension and >5 MB source
  bail out; a line outside every declaration does not abort the rest.
- `common-metrics` (85 → 93 branch): churn and coupling never count unselected paths; coupling additionally
  rejects commits where a `docs`/test file is a partner; a git failure yields `[]` + a warning, never a throw or
  a partial value.
- `audit.mapper` (78 → 96 branch): the human-readable target per model, every fallback chain, the unknown-model
  label, and a malformed payload degrading instead of throwing.
- `project-result-overview`: pinned the real budget contract (worst case survives as valid JSON, counts still
  describe the source, detail lists are trimmed before counts).

**Recorded, not fixed (dead code, not bugs)**
- `project-result-overview.ts:185-223` is unreachable: every string is capped before serialization, so the worst
  possible overview is 3216 chars against a 4096 limit. `architecture_style = null`, the 4096 clip, `isJson`
  and `minimalJson` never execute. Either delete them or add an invariant test on the worst case — a decision,
  not a test fix.
- `diff-node-mapper.ts:84-88` — the `seen` dedupe cannot fire; the only caller yields strictly increasing lines.

**Skipped as coverage artifacts** (named in the reports): `billing.webhook.ts:145` (`api_version ?? null`;
Prisma writes NULL either way), `route.ts:74` (the non-`Error` fallback; `ipaddr.js` only throws `Error`),
`common-metrics.ts:53-54/81-84` (emptiness guards that change only whether git is spawned and which log level
prints), `common-metrics.ts:148-149` (unreachable under `noUncheckedIndexedAccess`), `audit.mapper` fall-through
switch aliases (equivalent mutants).

# Mutation runs — ledger

One row per scoped Stryker campaign. Never edit numbers by hand: append a row from the run report and
say where the report lives. A run without a saved report is marked `session record` and cannot be
re-checked later.

MSI is Stryker's own score: `killed / total mutants` (no-coverage counts against). `N/A` means the field
was not in the report — it is never estimated.

| date | test file (scope) | subject | total | killed | survived | no-cov | MSI | report |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| 2026-11-22 | `shared/lib/size-format.test.ts` | `shared/lib/size-format.ts` | 26 | 24 | 2 | 0 | 92.31% | session record (2 equivalents: `== null`, `<= 0` at 0) |
| 2026-11-22 | `server/utils/optimizers.test.ts` | `server/utils/optimizers.ts` | 236 | 139 | 73 | N/A | 59.32% | session record (survivor groups archived at the bottom of this file) |
| 2026-11-22 | `shared/lib/date-utils.test.ts` | `shared/lib/date-utils.ts` | 86 | 72 | 5 | N/A | 83.72% | session record (5 equivalents: NaN guard behind catch, dead `weeks`) |
| 2026-11-22 | `shared/lib/shiki.test.ts` | `shared/lib/shiki.ts` | 27 | 17 | 10 | 0 | 62.96% | session record (10 equivalents: pass-through cache, lang normalisation) |
| 2026-11-22 | `server/modules/analysis/services/staging.service.test.ts` | `.../staging.service.ts` | 46 | 6 | 7 | 33 | 13.04% | session record — **unit-only; superseded** by `tests/integration/staging.test.ts` (10 cases). Stryker cannot see integration tests, so this MSI is structurally low, not a to-do. |
| 2026-11-23 | `server/modules/analysis/logic/context-manager.test.ts` | `.../context-manager.ts` | 307 | 295 | 10 | 2 | 96.09% | `apps/web/reports/testing/mutation/context-manager-2026-11-23.html`; two runs (40 then 44 tests) produced identical numbers, so the last test additions did not kill these. 12 survivor points pending verdict (L85/86, L93, L116/117, L221, L243, L253, L287, L326) |
| 2026-11-24 | `server/modules/analysis/logic/context-manager.test.ts` | `.../context-manager.ts` | 307 | 296 | 9 | 2 | 96.42% | `apps/web/reports/testing/mutation/context-manager-2026-11-24.html` (+ `.json`); survivor verdicts below — 1 killed by a new case, 9 equivalent, 2 unreachable (`L116/117` no-coverage) |
| 2026-11-24 | `server/modules/analysis/logic/pr-webhook-handler.test.ts` | `.../pr-webhook-handler.ts` | 108 | 83 | 25 | 0 | 76.85% | `apps/web/reports/testing/mutation/pr-webhook-handler-2026-11-24.html` (+ `.json`); 16 cases. Survivors: 20 diagnostic log payloads (logger mocked as a no-op input), 5 equivalent/unreachable — verdicts below. |
| 2026-11-24 | `app/api/webhooks/github/route.test.ts` | `app/api/webhooks/github/route.ts` | 126 | 124 | 2 | 0 | 98.41% | `apps/web/reports/testing/mutation/github-webhook-route-2026-11-24.html` (+ `.json`); 19 cases. 2 survivors: request-context `method`/`path` diagnostics — verdicts below. |
| 2026-11-24 | `server/modules/webhooks/sync-repo-metadata.test.ts` | `.../sync-repo-metadata.ts` | 46 | 41 | 5 | 0 | 89.13% | `apps/web/reports/testing/mutation/sync-repo-metadata-2026-11-24.html` (+ `.json`); 16 cases. 5 survivors are one redundant `else if` — verdicts below. |
| 2026-11-25 | `server/core/auth/verify-api-key.test.ts` | `server/core/auth/verify-api-key.ts` | 83 | 79 | 3 | 1 | 95.18% | `apps/web/reports/testing/mutation/verify-api-key-2026-11-25.html` (+ `.json`); 17 cases (8 before). 4 survivors are the duplicated checksum guard — verdicts below. |
| 2026-11-25 | `server/modules/api-keys/api-key.service.test.ts` | `.../api-key.service.ts` | 172 | 162 | 2 | 8 | 94.19% | `apps/web/reports/testing/mutation/api-key.service-2026-11-25.html` (+ `.json`); 38 cases (27 before). 10 survivors are the two unreachable `payload == null` integrity guards — verdicts below. |
| 2026-11-25 | `server/modules/billing/billing.operations.test.ts` | `.../billing.operations.ts` | 253 | 242 | 11 | 0 | 95.65% | `apps/web/reports/testing/mutation/billing.operations-2026-11-25.html` (+ `.json`); 26 cases (12 before). 11 survivors are redundant fallbacks, an unreachable non-JSON branch and two regex relaxations — verdicts below. |
| 2026-11-25 | `server/modules/billing/billing.ledger.test.ts` | `.../billing.ledger.ts` | 16 | 16 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/billing.ledger-2026-11-25.html` (+ `.json`); 6 cases (4 before). No survivors. |
| 2026-11-25 | `server/modules/billing/billing.events.test.ts` | `.../billing.events.ts` | 311 | 295 | 12 | 4 | 94.86% | `apps/web/reports/testing/mutation/billing.events-2026-11-25.html` (+ `.json`); 44 cases (19 before). 16 survivors: the dead `idOf` checkout fallback, two unasserted log groups, three equivalent risk-dispatch guards — verdicts below. |
| 2026-11-25 | `server/modules/users/user.service.test.ts` | `.../user.service.ts` | 227 | 222 | 5 | 0 | 97.80% | `apps/web/reports/testing/mutation/user.service-2026-11-25.html` (+ `.json`); 41 cases (19 before). 5 survivors: the transactional-client guard (equivalent at the API boundary) and three unasserted diagnostic strings — verdicts below. |
| 2026-11-27 | `server/modules/users/admin-user.service.test.ts` | `.../admin-user.service.ts` | 225 | 225 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/admin-user.service-2026-11-27.html`; 50 cases (24 before). Three runs: 39.11% → 98.22% → 100%. No survivors. |
| 2026-11-27 | `server/modules/workspaces/workspace.service.test.ts` | `.../workspace.service.ts` | 381 | 373 | 8 | 0 | 97.90% | `apps/web/reports/testing/mutation/workspace.service-2026-11-27.html`; 58 cases (14 before). Three runs: 28.35% → 85.04% → 97.90%. 8 survivors: 2 duplicate-report artifacts (identical killed twins) + 6 equivalent — verdicts below. |
| 2026-11-27 | `server/modules/audit-logs/admin-audit.service.test.ts` | `.../admin-audit.service.ts` | 58 | 58 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/admin-audit-2026-11-27.html`; 11 cases (4 before). Two runs: 53.45% → 100%. No survivors. |
| 2026-11-27 | `server/modules/audit-logs/audit.service.test.ts` | `.../audit.service.ts` | 22 | 22 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/audit-2026-11-27.html`; 9 cases (6 before). Two runs: 31.82% → 100%. No survivors. |
| 2026-11-27 | `server/modules/banned-emails/banned-email.service.test.ts` | `.../banned-email.service.ts` | 75 | 75 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/banned-email-2026-11-27.html`; 20 cases (11 before). Three runs: 56.00% → 96.00% → 100%. No survivors. |
| 2026-11-27 | `server/modules/repos/repo.service.test.ts` | `.../repo.service.ts` | 209 | 204 | 5 | 0 | 97.61% | `apps/web/reports/testing/mutation/repo-b5-2026-11-27.html`; 86 cases (53 before). Baseline 59.33% → 97.61%. 5 equivalents in the search-filter data flow — verdicts below. |
| 2026-11-27 | `server/modules/repos/github-app.service.test.ts` | `.../github-app.service.ts` | 274 | 273 | 1 | 0 | 99.64% | `apps/web/reports/testing/mutation/github-app-b5-2026-11-27.html`; 37 cases (5 before). Baseline 12.04% → 99.64%. 1 stale report at `134:9`; red-proof below. |
| 2026-11-27 | `server/modules/notifications/notifications.service.test.ts` | `.../notifications.service.ts` | 197 | 190 | 7 | 0 | 96.45% | `apps/web/reports/testing/mutation/notifications-b5-2026-11-27.html`; 46 cases (27 before). Baseline 67.01% → 96.45%. 7 equivalents in the same search-filter shape — verdicts below. |
| 2026-11-28 | `server/modules/users/onboarding.service.test.ts` | `.../onboarding.service.ts` | 63 | 63 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/onboarding-b6-2026-11-28.html`; 13 cases (6 before). Baseline 34.92% → 100%. `getOnboardingState` had no tests. No survivors. |
| 2026-11-28 | `server/modules/users/appearance.service.test.ts` | `.../appearance.service.ts` | 16 | 15 | 1 | 0 | 93.75% | `apps/web/reports/testing/mutation/appearance-b6-2026-11-28.html`; 6 cases (5 before). Baseline 68.75% → 93.75%. 1 equivalent — verdict below. |
| 2026-11-28 | `server/modules/analytics/analytics.service.test.ts` | `.../analytics.service.ts` | 91 | 91 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/analytics-b6-2026-11-28.html`; 17 cases (9 before). Baseline 37.36% → 100%. No survivors. |
| 2026-11-28 | `server/modules/analysis/services/analysis-lifecycle.service.test.ts` | `.../analysis-lifecycle.service.ts` | 269 | 269 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/lifecycle-b7-2026-11-28.html`; 43 cases (14 before). Baseline 23.79% (170 no-cov) → 100%. No survivors. |
| 2026-11-28 | `server/modules/analysis/services/pr-impact.service.test.ts` | `.../pr-impact.service.ts` | 95 | 93 | 2 | 0 | 97.89% | `apps/web/reports/testing/mutation/pr-impact-b7-2026-11-28.html`; 22 cases (12 before). Baseline 38.95% → 97.89%. 2 measured equivalents — verdict below. |
| 2026-11-28 | `server/modules/agent/agent.service.test.ts` | `.../agent.service.ts` | 69 | 69 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/agent-b7-2026-11-28.html`; 17 cases (12 before). Baseline 66.67% → 100%. No survivors. |
| 2026-11-28 | `server/modules/analysis/services/docs.service.test.ts` | `.../docs.service.ts` | 124 | 124 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/docs-b8-2026-11-28.html`; 30 cases (16 before). Baseline 41.94% → 100%. No survivors. |
| 2026-11-28 | `server/modules/analysis/services/doc-sync.service.test.ts` | `.../doc-sync.service.ts` | 72 | 72 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/doc-sync-b8-2026-11-28.html`; 8 cases (file was untested). Baseline 0% → 100%. No survivors. |
| 2026-11-28 | `server/modules/analysis/services/fixes.service.test.ts` | `.../fixes.service.ts` | 142 | 139 | 1 | 0 | 99.30% | `apps/web/reports/testing/mutation/fixes-b8-2026-11-28.html`; 25 cases (6 before). Baseline 18.31% → 99.30%. 2 timeouts count as killed; 1 equivalent — verdict below. |
| 2026-11-28 | `server/modules/analysis/services/workspace-search.service.test.ts` | `.../workspace-search.service.ts` | 102 | 95 | 7 | 0 | 93.14% | `apps/web/reports/testing/mutation/workspace-search-b9-2026-11-28.html`; 11 cases (5 before). Baseline 5.88% → 93.14%. 7 equivalents — verdicts below. |
| 2026-11-28 | `server/modules/analysis/services/file-actions.service.test.ts` | `.../file-actions.service.ts` | 35 | 35 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/file-actions-b9-2026-11-28.html`; 10 cases (file was untested). Baseline 0% → 100%. No survivors. |
| 2026-11-28 | `server/modules/analysis/services/pr-comments.service.test.ts` | `.../pr-comments.service.ts` | 149 | 149 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/pr-comments-b9-2026-11-28.html`; 21 cases (15 before). Baseline 51.68% → 100%. No survivors. |
| 2026-11-28 | `server/modules/analysis/services/workspace.service.test.ts` | `.../workspace.service.ts` | 56 | 56 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/analysis-workspace-b10-2026-11-28.html`; 17 cases (5 before). Baseline 41.07% → 100%. No survivors. |
| 2026-11-28 | `server/modules/analysis/admin-review.service.test.ts` | `.../admin-review.service.ts` | 82 | 82 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/admin-review-b10-2026-11-28.html`; 16 cases (10 before). Baseline 68.29% → 100%. No survivors. |
| 2026-11-28 | `server/utils/pagination.test.ts` | `server/utils/pagination.ts` | 155 | 150 | 5 | 0 | 96.77% | `apps/web/reports/testing/mutation/pagination-b11-2026-11-28.html`; 33 cases (26 before). Baseline 61.29% → 96.77%. 5 equivalents — verdicts below. |
| 2026-11-28 | `server/utils/search.test.ts` | `server/utils/search.ts` | 42 | 42 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/search-b11-2026-11-28.html`; 12 cases (5 before). Baseline 69.05% → 100%. No survivors. |
| 2026-11-28 | `server/utils/hash.test.ts` | `server/utils/hash.ts` | 54 | 50 | 4 | 0 | 92.59% | `apps/web/reports/testing/mutation/hash-b11-2026-11-28.html`; 18 cases (15 before). Baseline 92.59% → 92.59%. 4 equivalents — verdicts below. |
| 2026-11-28 | `server/utils/email-guard.test.ts` | `server/utils/email-guard.ts` | 117 | 109 | 5 | 0 | 95.73% | `apps/web/reports/testing/mutation/email-guard-b12-2026-11-28.html`; 26 cases (8 before). Baseline 46.15% → 95.73%. 3 timeouts count as killed; 5 equivalents — verdicts below. |
| 2026-11-28 | `server/utils/sanitize-payload.test.ts` | `server/utils/sanitize-payload.ts` | 212 | 185 | 27 | 0 | 87.26% | `apps/web/reports/testing/mutation/sanitize-payload-b12-2026-11-28.html`; 40 cases (27 before). Baseline 69.34% → 87.26%. 27 equivalents/redundant — verdicts below. |
| 2026-11-28 | `server/utils/safe-json.test.ts` | `server/utils/safe-json.ts` | 25 | 25 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/safe-json-b12-2026-11-28.html`; 5 cases (4 before). Baseline 92.00% → 100%. No survivors. |
| 2026-11-28 | `server/utils/handle-error.test.ts` | `server/utils/handle-error.ts` | 35 | 34 | 0 | 1 | 97.14% | `apps/web/reports/testing/mutation/handle-error-b13-2026-11-28.html`; 20 cases (18 before). Baseline 91.43% → 97.14%; the one no-cov is the unreachable `?? "unknown"` fallback. |
| 2026-11-28 | `server/utils/admin-access.test.ts` | `server/utils/admin-access.ts` | 73 | 73 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/admin-access-b13-2026-11-28.html`; 17 cases (15 before). Baseline 91.78% → 100%. Six weak assertions strengthened. |
| 2026-11-28 | `server/utils/access-revocation.test.ts` | `server/utils/access-revocation.ts` | 20 | 20 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/access-revocation-b13-2026-11-28.html`; 5 cases (file was untested). Baseline n/a → 100%. No survivors. |
| 2026-11-28 | `server/utils/request-memo.test.ts` | `server/utils/request-memo.ts` | 18 | 16 | 2 | 0 | 88.89% | `apps/web/reports/testing/mutation/request-memo-b14-2026-11-28.html`; 8 cases (7 before). Baseline 83.33% → 88.89%. 2 equivalents — verdicts below. |
| 2026-11-28 | `server/utils/request-context.test.ts` | `server/utils/request-context.ts` | 122 | 114 | 8 | 0 | 93.44% | `apps/web/reports/testing/mutation/request-context-b14-2026-11-28.html`; 36 cases (17 before). Baseline 50.82% → 93.44%. 8 equivalents — verdicts below. |
| 2026-11-28 | `server/utils/redis.test.ts` | `server/utils/redis.ts` | n/a | n/a | n/a | n/a | n/a | 8 cases (file was untested). Stryker instruments **0 mutants**: the export is one `as const` (`TSAsExpression`) and the instrumenter skips type nodes. The tests still pin every key/TTL; MSI is `N/A`, not zero. |
| 2026-11-28 | `server/utils/string-utils.test.ts` | `server/utils/string-utils.ts` | 21 | 21 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/string-utils-b15-2026-11-28.html`; 6 cases (file had no test). Before deleting the unused duplicate helpers: 29 mutants / 72.41% with 8 no-cov. |
| 2026-11-28 | `server/utils/path-operations.test.ts` | `server/utils/path-operations.ts` | 17 | 17 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/path-operations-b15-2026-11-28.html`; 14 cases (10 before). Baseline 100% → 100%; additions pin `normalize` equivalence and falsy filtering. |
| 2026-11-28 | `server/utils/ua-parser.test.ts` | `server/utils/ua-parser.ts` | 38 | 38 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/ua-parser-b15-2026-11-28.html`; 7 cases (2 before). Baseline 47.37% (18 killed / 15 survived / 5 no-cov) → 100%. |
| 2026-11-28 | `shared/lib/proxy-routing.test.ts` | `shared/lib/proxy-routing.ts` | 120 | 116 | 4 | 0 | 96.67% | `apps/web/reports/testing/mutation/proxy-routing-b16-2026-11-28.html`; 27 cases (25 before). Baseline 95.00% → 96.67%. 4 equivalents — verdicts below. |
| 2026-11-28 | `shared/lib/public-routes.test.ts` | `shared/lib/public-routes.ts` | 19 | 19 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/public-routes-b16-2026-11-28.html`; 4 cases (3 before). Baseline 68.42% → 100%. No survivors. |
| 2026-11-28 | `shared/lib/safe-redirect.test.ts` | `shared/lib/safe-redirect.ts` | 26 | 26 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/safe-redirect-b16-2026-11-28.html`; 14 cases (12 before). Baseline 96.15% → 100%; the catch is reachable via `new URL("//", base)`. |
| 2026-11-28 | `shared/lib/comment-to-finding.test.ts` | `shared/lib/comment-to-finding.ts` | 5 | 5 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/comment-to-finding-b17-2026-11-28.html`; 3 cases (already 100%, unchanged). |
| 2026-11-28 | `shared/lib/metadata.test.ts` | `shared/lib/metadata.ts` | 50 | 50 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/metadata-b17-2026-11-28.html`; 16 cases (12 before). Baseline 56.00% (28 killed / 6 survived / 16 no-cov) → 100%. |
| 2026-11-28 | `shared/lib/docs-search.test.ts` | `shared/lib/docs-search.ts` | 2 | 2 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/docs-search-b17-2026-11-28.html`; 1 case (file had no test). Baseline 0% → 100%. |
| 2026-11-28 | `shared/lib/number-utils.test.ts` | `shared/lib/number-utils.ts` | 12 | 9 | 3 | 0 | 75.00% | `apps/web/reports/testing/mutation/number-utils-b18-2026-11-28.html`; 1 case. 3 equivalent dead guards (subsumed by `Number.isInteger`). |
| 2026-11-28 | `shared/lib/avatar-utils.test.ts` | `shared/lib/avatar-utils.ts` | 47 | 45 | 2 | 0 | 95.74% | `apps/web/reports/testing/mutation/avatar-utils-b18-2026-11-28.html`; 10 cases. 80.85% → 95.74%; 2 equivalent allowlist entries. |
| 2026-11-28 | `shared/lib/get-initials.test.ts` | `shared/lib/get-initials.ts` | 30 | 27 | 2 | 1 | 90.00% | `apps/web/reports/testing/mutation/get-initials-b18-2026-11-28.html`; 15 cases (12 before). 83.33% → 90%; 2 equivalent + 1 unreachable. |
| 2026-11-28 | `shared/lib/cn.test.ts` | `shared/lib/cn.ts` | 1 | 1 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/cn-b18-2026-11-28.html`; 1 case. |
| 2026-11-28 | `shared/lib/github-url.test.ts` | `shared/lib/github-url.ts` | 67 | 58 | 9 | 0 | 86.57% | `apps/web/reports/testing/mutation/github-url-b18-2026-11-28.html`; 5 cases. 76.12% → 86.57%; 9 equivalents — see the UX-only host note below. |
| 2026-11-28 | `shared/lib/scroll.test.ts` | `shared/lib/scroll.ts` | 68 | 67 | 1 | 0 | 98.53% | `apps/web/reports/testing/mutation/scroll-b18-2026-11-28.html`; 16 cases (6 before). 33.82% → 98.53%; 1 equivalent (`<=` at t=0.5). |
| 2026-11-28 | `shared/lib/search-params.test.ts` | `shared/lib/search-params.ts` | 2 | 2 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/search-params-b18-2026-11-28.html`; 3 cases (file had no test). |
| 2026-11-28 | `shared/lib/url-state.test.ts` | `shared/lib/url-state.ts` | 39 | 39 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/url-state-b18-2026-11-28.html`; 16 cases (8 before). 71.79% → 100%. |
| 2026-11-28 | `shared/lib/workspace-cookie.test.ts` | `shared/lib/workspace-cookie.ts` | 42 | 42 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/workspace-cookie-b18-2026-11-28.html`; 10 cases (file had no test). Source fixed (decode) + empty/malformed cases added. |
| 2026-11-28 | `features/repo-analytics/model/dashboard-parsers.test.ts` | `.../dashboard-parsers.ts` | 7 | 7 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/dashboard-parsers-b19-2026-11-28.html`; 4 cases (already 100%). First override campaign outside the default glob. |
| 2026-11-28 | `entities/repo/model/git-metrics.test.ts` | `.../git-metrics.ts` | 45 | 45 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/git-metrics-b19-2026-11-28.html`; 6 cases (5 before). Baseline 68.89% → 100%; 14 survivors were unpinned `color`/`tooltipKey` literals. |
| 2026-11-28 | `features/repo-setup/model/analysis-payload.test.ts` | `.../analysis-payload.ts` | 14 | 14 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/analysis-payload-b19-2026-11-28.html`; 3 cases (already 100%). |
| 2026-11-28 | `features/repo-setup/model/realtime-parsers.test.ts` | `.../realtime-parsers.ts` | 4 | 4 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/realtime-parsers-b20-2026-11-28.html`; 7 cases (already 100%). |
| 2026-11-28 | `features/repo-map/model/node-connections.test.ts` | `.../node-connections.ts` | 45 | 45 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/node-connections-b20-2026-11-28.html`; 11 cases (9 before). 95.56% → 100%; two weak assertions, one of which passed for the wrong reason. |
| 2026-11-28 | `features/repo-pulls/model/pr-details.test.ts` | `.../pr-details.ts` | 38 | 38 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/pr-details-b20-2026-11-28.html`; 6 cases (5 before). 94.74% → 100%; the empty-sha and `affectedZones` fallbacks were unpinned. |
| 2026-11-28 | `shared/lib/hooks/use-auto-scroll.test.ts` | `.../use-auto-scroll.ts` | 81 | 78 | 3 | 0 | 96.30% | `apps/web/reports/testing/mutation/use-auto-scroll-h2-2026-11-28.html`; 17 cases (14 before). 88.75% → 96.30%. Defect fixed: `scrollToBottom` now clears `showScrollButton`. 3 equivalents (`passive`, `clearTimeout(null)` guard). |
| 2026-11-28 | `shared/lib/hooks/use-copy-to-clipboard.test.ts` | `.../use-copy-to-clipboard.ts` | 43 | 38 | 5 | 0 | 88.37% | `apps/web/reports/testing/mutation/use-copy-to-clipboard-h3-2026-11-28.html`; 13 cases (5 before). 80.00% → 88.37%. Defect fixed: reset timer in a ref, cleared on unmount/recopy/every failure path. 5 equivalents (SSR/`navigator` guards in jsdom, element-wise deps equality, redundant catch clear). |
| 2026-11-28 | `shared/lib/hooks/use-mobile.test.ts` | `.../use-mobile.ts` | 14 | 14 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/use-mobile-hooks-2026-11-28.html`; 5 cases. Unchanged. |
| 2026-11-28 | `shared/lib/hooks/use-modifier-key.test.ts` | `.../use-modifier-key.ts` | 14 | 10 | 4 | 0 | 71.43% | `apps/web/reports/testing/mutation/use-modifier-key-h2-2026-11-28.html`; 8 cases. 64.29% → 71.43% (SSR snapshot test). 4 equivalents: no-op `subscribe`, `typeof navigator` guards in jsdom, `() => false` vs `() => undefined` both falsy. |
| 2026-11-28 | `shared/lib/hooks/use-panel-layout.test.ts` | `.../use-panel-layout.ts` | 27 | 25 | 2 | 0 | 92.59% | `apps/web/reports/testing/mutation/use-panel-layout-h3-2026-11-28.html`; 10 cases. 76.47% → 92.59%. Defect fixed: a corrupt key is parsed and dropped before the library's render-time parse. 2 equivalents: `raw === null` and `JSON.parse(null) → null` return the same null. |
| 2026-11-28 | `shared/lib/hooks/use-shiki-highlight.test.ts` | `.../use-shiki-highlight.ts` | 64 | 62 | 2 | 0 | 96.88% | `apps/web/reports/testing/mutation/use-shiki-highlight-h2-2026-11-28.html`; 18 cases. 87.50% → 96.88% (`useShikiHtml` was untested, token-lines `enabled: false`, dark auto theme). 2 equivalents: the result key guard makes late publishes unobservable. |
| 2026-11-28 | `shared/lib/hooks/use-can-hover.test.ts` | `.../use-can-hover.ts` | 10 | 10 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/use-can-hover-h2-2026-11-28.html`; 5 cases. 80.00% → 100% (query-sensitive `matchMedia` stub pins the exact query in both subscribe and snapshot). |
| 2026-11-28 | `shared/lib/hooks/use-mounted.test.ts` | `.../use-mounted.ts` | 6 | 5 | 1 | 0 | 83.33% | `apps/web/reports/testing/mutation/use-mounted-hooks-2026-11-28.html`; 3 cases. Unchanged; 1 equivalent (no-op subscribe returning `undefined`). |
| 2026-11-28 | `shared/lib/hooks/use-appearance-preferences.test.ts` | `.../use-appearance-preferences.ts` | 51 | 47 | 4 | 0 | 92.16% | `apps/web/reports/testing/mutation/use-appearance-preferences-h2-2026-11-28.html`; 13 cases. 68.63% → 92.16%: theme-transition branch, hydrate-once guard, `publishCodeTheme` on a storage event, unrelated key with a different stored value, SSR `useCodeTheme`. 4 equivalents: unsubscribe from the listener set is unobservable after unmount, and the two `[]` deps arrays compare equal element-wise. |
| 2026-11-28 | `widgets/hotkey-manager/model/use-layout-hotkeys.test.ts` | `.../use-layout-hotkeys.ts` | 15 | 15 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/use-layout-hotkeys-h2-2026-11-28.html`; 10 cases. 73.33% → 100%: repeat guard on the command menu, `preventDefault`, and `isContentEditable` (jsdom does not implement it, so the case defines it). |
| 2026-11-28 | `widgets/hotkey-manager/model/use-actions-hotkeys.test.ts` | `.../use-actions-hotkeys.ts` | 48 | 38 | 8 | 1 | 79.17% | `apps/web/reports/testing/mutation/use-actions-hotkeys-h2-2026-11-28.html`; 13 cases. 77.08% → 79.17%: optional `onAction` (production calls the hook with no argument). Remaining: 7 dead/never-null guards, `join` with one entry, `stopPropagation` with no consumer, inert `preventDefault`, the unreachable block at `54:65`, and one module-init RuntimeError. |
| 2026-11-28 | `widgets/hotkey-manager/model/use-navigation-hotkeys.test.ts` | `.../use-navigation-hotkeys.ts` | 57 | 46 | 8 | 2 | 80.70% | `apps/web/reports/testing/mutation/use-navigation-hotkeys-h2-2026-11-28.html`; 18 cases. 77.19% → 80.70%: optional `onAction`, and `"Key"` prefix (real codes like `Help`/`Undo` have matching tails). Remaining: route-table guards that are equivalent for the current `SHORTCUTS`, dead null guards, inert `preventDefault`, two no-coverage blocks, one RuntimeError. |
| 2026-11-28 | `widgets/welcome-flow/model/use-github-install.test.ts` | `.../use-github-install.ts` | 25 | 21 | 1 | 3 | 84.00% | `apps/web/reports/testing/mutation/use-github-install-h2-2026-11-28.html`; 8 cases. 72.00% → 84.00%: initial idle state, null URL must error instead of `assign(null)`. Remaining: the `error != null` clause is equivalent at this boundary; the `.catch` body is unreachable because TanStack `refetch()` resolves failures into `{ data, error }`. |
| 2026-11-28 | `widgets/welcome-flow/model/use-github-oauth.test.ts` | `.../use-github-oauth.ts` | 23 | 23 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/use-github-oauth-h2-2026-11-28.html`; 5 cases. 91.30% → 100%: the `Welcome` namespace and initial idle state. |
| 2026-11-28 | `widgets/welcome-flow/model/use-welcome-flow.test.ts` | `.../use-welcome-flow.ts` | 120 | 114 | 5 | 1 | 95.00% | `apps/web/reports/testing/mutation/use-welcome-flow-h2-2026-11-28.html`; 27 cases. 91.67% → 95.00%: `Welcome` namespace, initial `isSaving`/`isImporting`, and saving during skip. Remaining: `owner == null` is dead (`split` never yields null), the StrictMode dedupe ref/`[]` deps are not observable in one mount, and the `?error=` effect only matters for a client-side producer that does not exist yet. |
| 2026-11-28 | `widgets/hotkey-manager/model/use-overlay-hotkey-scope.test.ts` | `.../use-overlay-hotkey-scope.ts` | 22 | 18 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/use-overlay-hotkey-scope-hooks-2026-11-28.html`; 9 cases. 4 timeouts count as detected by Stryker; no survivors. |
| 2026-11-28 | `server/modules/analysis/tasks/analyze-file.task.test.ts` | `.../analyze-file.task.ts` | 17 | 17 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/analyze-file-task-h2-2026-11-28.html`; 5 cases (was 0%, no test). Workspace-scoped repo guard, audit payload, cached preview incl. `analysisId`/`commitSha`, realtime `AUDIT`, registered task id. |
| 2026-11-28 | `server/modules/analysis/tasks/document-file.task.test.ts` | `.../document-file.task.ts` | 17 | 17 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/document-file-task-h2-2026-11-28.html`; 5 cases (was 0%, no test). Repo guard, document payload, `file-result` key + 86 400 TTL, `DOCUMENTATION` event, redis failure suppresses the event, registered task id. |
| 2026-11-28 | `server/modules/analysis/tasks/handle-task-error.test.ts` | `.../handle-task-error.ts` | 15 | 15 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/handle-task-error-2026-11-28.html`; 4 cases (was 0%, no test). FAILED row + realtime payload, non-Error is not leaked, cleanup failure is logged and no longer blocks the FAILED state. |
| 2026-11-28 | `server/modules/analysis/tasks/pr-analysis-logger.test.ts` | `.../pr-analysis-logger.ts` | 44 | 44 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/pr-analysis-logger-2026-11-28.html`; 6 cases (was 0%, no test). All twelve log methods: msg, level, phase, token budget, findings/risk, comments, quota warn, webhook identity. |
| 2026-11-28 | `server/modules/analysis/tasks/writer.tasks.test.ts` | `.../writer.tasks.ts` | 30 | 30 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/writer-tasks-2026-11-28.html`; 7 cases (was 33%). Trigger ids, positional executor arguments, architecture extras, changelog derivation, limiter pass-through. |
| 2026-11-28 | `features/notifications/model/notification-cache.test.ts` | `.../notification-cache.ts` | 94 | 94 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/notification-cache-2026-11-28.html`; 25 cases (was 25% lines / 3 of 9 functions). Every patch function: per-page matching, deletion filtering, immutable input, missing-data pass-through, unread/read/total arithmetic with clamping. |
| 2026-11-29 | `server/modules/analysis/logic/fix-generator.test.ts` | `.../fix-generator.ts` | 228 | 161 | 58 | 7 | 71.49% | `apps/web/reports/testing/mutation/fix-generator-h2-2026-11-29.html`; 24 cases (was 3). Defect fixed: a no-op SEARCH block no longer counts as a fix (it used to return success + an empty patch). Survivors: SEARCH/REPLACE regex internals, fuzzy-match fallbacks, recommendation `description` (a field nothing consumes), log payloads, defensive guards; 2 timeouts. |
| 2026-11-29 | `server/modules/analysis/logic/structure-context.test.ts` | `.../structure-context.ts` | 247 | 195 | 48 | 4 | 78.95% | `apps/web/reports/testing/mutation/structure-context-h2-2026-11-29.html`; 24 cases (was 14). Defect fixed: a path that is both evidence and an entrypoint is grouped once. Survivors: array/string defaults for buckets absent from the fixtures and defensive path guards; fields that drive ranking are pinned by group assertions. |
| 2026-11-29 | `server/modules/analysis/logic/comment-poster.test.ts` | `.../comment-poster.ts` | 239 | 221 | 18 | 0 | 92.47% | `apps/web/reports/testing/mutation/comment-poster-h2-2026-11-29.html`; 24 cases (was 4). Survivors: logger payload strings, markdown boilerplate, fence regexes whose fixture always sits at the string boundary. |
| 2026-11-29 | `server/modules/analysis/logic/analysis-context.test.ts` | `.../analysis-context.ts` | 84 | 76 | 8 | 0 | 90.48% | `apps/web/reports/testing/mutation/analysis-context-2026-11-29.html`; 13 cases (was 0%, no test). The 8 survivors are `taskLogger` message strings. |
| 2026-11-29 | `server/modules/analysis/logic/analysis-progress.test.ts` | `.../analysis-progress.ts` | 46 | 46 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/analysis-progress-2026-11-29.html`; 8 cases (was 0%, no test). |
| 2026-11-29 | `server/modules/analysis/logic/analyze-context-builder.test.ts` | `.../analyze-context-builder.ts` | 40 | 39 | 1 | 0 | 97.50% | `apps/web/reports/testing/mutation/analyze-context-builder-h2-2026-11-29.html`; 13 cases (was 0%, no test). One equivalent: `context == null` is subsumed by `structureNode == null` because the node derives from the same context. |
| 2026-11-29 | `server/core/workspaces/resolve-workspace.test.ts` | `.../resolve-workspace.ts` | 63 | 57 | 6 | 0 | 90.48% | `apps/web/reports/testing/mutation/resolve-workspace-h2-2026-11-29.html`; 17 cases (was 0%, no test). Survivors: memo-key canonicalisation (`strict`, slot name) and null checks subsumed by `z.uuid().safeParse`. |
| 2026-11-29 | `server/core/workspaces/personal-workspace.test.ts` | `.../personal-workspace.ts` | 32 | 32 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/personal-workspace-2026-11-29.html`; 10 cases (was 11%). |
| 2026-11-29 | `server/core/workspaces/send-workspace-invite.test.ts` | `.../send-workspace-invite.ts` | 38 | 38 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/send-workspace-invite-2026-11-29.html`; 6 cases (was 9%). Defect fixed: Resend resolves `{ error }` instead of throwing; the invite no longer reports success for a rejected email. |
| 2026-11-30 | `server/utils/call.test.ts` | `server/utils/call.ts` | 282 | 237 | 40 | 5 | 84.04% | `apps/web/reports/testing/mutation/call-ai-fallback-2026-11-30.html`; 38 cases (36 new). Fallback order, retry/abort, structured/stream contracts, metering lifecycle. Survivors: log strings, dead meter guards, and usage-key fields (`phase`/`taskType`) not asserted — flagged in STATUS. |
| 2026-11-30 | `analysis/ai/ai-pipeline.test.ts` | `.../ai-pipeline.ts` | 30 | 15 | 14 | 1 | 50.00% | `apps/web/reports/testing/mutation/ai-pipeline-2026-11-30.html`; 12 cases. 14 survivors are `taskLogger` message strings plus `evidence.calls ?? []` on an empty-calls fixture; orchestration/order/budget are pinned. |
| 2026-11-30 | `analysis/ai/sentinel-stage.test.ts` | `.../sentinel-stage.ts` | 22 | 19 | 3 | 0 | 86.36% | `apps/web/reports/testing/mutation/sentinel-stage-2026-11-30.html`; 9 cases. Survivors: diagnostic strings. Fail-open on sanitizer rejection is recorded in STATUS. |
| 2026-11-30 | `analysis/ai/mapper-stage.test.ts` | `.../mapper-stage.ts` | 32 | 26 | 6 | 0 | 81.25% | `apps/web/reports/testing/mutation/mapper-stage-2026-11-30.html`; 8 cases. Survivors: fallback default strings and log payloads. |
| 2026-11-30 | `analysis/ai/architect-stage.test.ts` | `.../architect-stage.ts` | 65 | 52 | 13 | 0 | 80.00% | `apps/web/reports/testing/mutation/architect-stage-2026-11-30.html`; 9 cases. Survivors: log strings and default/empty object values. |
| 2026-11-30 | `analysis/ai/writer-runner.test.ts` | `.../writer-runner.ts` | 29 | 15 | 7 | 0 | 75.86% | `apps/web/reports/testing/mutation/writer-runner-2026-11-30.html`; 10 cases. 7 timeouts count as detected; survivors are log/default objects. |
| 2026-11-30 | `analysis/ai/writer-tasks.test.ts` | `.../writer-tasks.ts` | 193 | 156 | 30 | 7 | 80.83% | `apps/web/reports/testing/mutation/writer-tasks-2026-11-30.html`; 24 cases. Defect fixed: changelog now keeps the newest 20 commits. Survivors: prompt section literals, caps and log text. |
| 2026-11-30 | `analysis/ai/tokenizer.test.ts` | `.../tokenizer.ts` | 35 | 26 | 9 | 0 | 74.29% | `apps/web/reports/testing/mutation/tokenizer-2026-11-30.html`; 9 cases. Survivors: degraded-heuristic divisors/character classes for scripts not in the fixtures. |
| 2026-11-30 | `analysis/ai/safety-context.test.ts` | `.../safety-context.ts` | 158 | 134 | 20 | 4 | 84.81% | `apps/web/reports/testing/mutation/safety-context-2026-11-30.html`; 30 cases. Survivors: escape/label string variants and truncation-branch shapes. |
| 2026-11-30 | `app/api/webhooks/resend/route.test.ts` | `.../webhooks/resend/route.ts` | 161 | 140 | 18 | 3 | 86.96% | `apps/web/reports/testing/mutation/resend-webhook-route-2026-11-30.html`; 26 cases. Defect fixed: svix 2.x verifies but returns `undefined`, so the route parses the signed raw body itself. Survivors: delivery-status/log string literals. |
| 2026-11-30 | `app/api/webhooks/github/action/route.test.ts` | `.../github/action/route.ts` | 78 | 74 | 3 | 1 | 94.87% | `apps/web/reports/testing/mutation/github-action-route-2026-11-30.html`; 23 cases. Defect fixed: empty `owner`/`name` halves are rejected. Survivors: message constants. |
| 2026-11-30 | `billing/tasks/process-stripe-event.task.test.ts` | `.../process-stripe-event.task.ts` | 9 | 9 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/process-stripe-event-task-2026-11-30.html`; 9 cases (was 0%). Registration, abort-vs-retry, dead-letter. |
| 2026-11-30 | `billing/tasks/reconcile-stripe.task.test.ts` | `.../reconcile-stripe.task.ts` | 4 | 4 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/reconcile-stripe-task-2026-11-30.html`; 5 cases (was 0%). Cron/retry/machine and delegation. |
| 2026-11-30 | `billing/tasks/sweep-stripe-events.task.test.ts` | `.../sweep-stripe-events.task.ts` | 6 | 6 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/sweep-stripe-events-task-2026-11-30.html`; 4 cases (was 50%). Window/retry and failure propagation. |
| 2026-11-30 | `billing/billing.view.test.ts` | `.../billing.view.ts` | 39 | 38 | 1 | 0 | 97.44% | `apps/web/reports/testing/mutation/billing-view-2026-11-30.html`; 15 cases (was 0%). Projection, period boundaries, plan fail-closed, numeric defaults. |
| 2026-11-30 | `server/core/auth/auth-adapter.test.ts` | `.../auth-adapter.ts` | 130 | 118 | 12 | 0 | 90.77% | `apps/web/reports/testing/mutation/auth-adapter-2026-11-30.html`; 40 cases (was 4%). Defect fixed: `sortBy` now maps to Prisma `orderBy` (latest verification token, sorted admin list). Survivors: transform defaults and the deliberately ignored `select`/`join`. |
| 2026-11-30 | `server/core/github/github-client.test.ts` | `.../github-client.ts` | 115 | 81 | 16 | 18 | 70.43% | `apps/web/reports/testing/mutation/github-client-2026-11-30.html`; 20 cases (was 8.5%, no test). No-coverage is the throttling/log adapter and `getInstallationInfo`. |
| 2026-11-30 | `server/core/github/github-access-token.test.ts` | `.../github-access-token.ts` | 107 | 82 | 25 | 0 | 76.64% | `apps/web/reports/testing/mutation/github-access-token-2026-11-30.html`; 21 cases (was 26.5%). Refresh, row lock, boundary, fatal cleanup. Survivors: token-string/date fallbacks. |
| 2026-11-30 | `server/core/github/github-content.test.ts` | `.../github-content.ts` | 103 | 86 | 17 | 0 | 83.50% | `apps/web/reports/testing/mutation/github-content-2026-11-30.html`; 21 cases (was 18.9%). Branch/file mapping and error mapping. |
| 2026-11-30 | `server/core/github/github-api.test.ts` | `.../github-api.ts` | 363 | 286 | 76 | 1 | 78.79% | `apps/web/reports/testing/mutation/github-api-2026-11-30.html`; 54 cases (was 43.1%). Defect fixed: `getRepoTree` only returns `[]` for GitHub's empty-repo 409; 404/403/429 now surface. Survivors: repo mapping defaults and log fields. |
| 2026-11-30 | `analysis/ai/tokenizer.test.ts` | `.../tokenizer.ts` | 41 | 32 | 9 | 0 | 78.05% | `apps/web/reports/testing/mutation/tokenizer-h2-2026-11-30.html`; 10 cases. Fix: Devanagari/Thai are priced as complex scripts (property escapes). Survivors: heuristic divisor constants. |
| 2026-11-30 | `analysis/ai/ai-pipeline.test.ts` | `.../ai-pipeline.ts` | 30 | 15 | 14 | 1 | 50.00% | `apps/web/reports/testing/mutation/ai-pipeline-h2-2026-11-30.html`; 12 cases + ordering test. Fix: documentation input is built before the mapper. Survivors: `taskLogger` strings and an empty-calls fixture. |
| 2026-11-30 | `analysis/ai/writer-tasks.test.ts` | `.../writer-tasks.ts` | 191 | 158 | 27 | 6 | 82.72% | `apps/web/reports/testing/mutation/writer-tasks-h2-2026-11-30.html`; 24 cases. Fixes: `promptChars` counts every embedded section; dead duplicate `providerOptions` removed. Survivors: prompt literals/caps/log text. |
| 2026-11-30 | `shared/lib/hooks/use-shiki-highlight.test.ts` | `.../use-shiki-highlight.ts` | 70 | 67 | 3 | 0 | 95.71% | `apps/web/reports/testing/mutation/use-shiki-highlight-h3-2026-11-30.html`; 19 cases. Fix: a rejecting loader settles to `html: null` instead of staying pending. |
| 2026-11-30 | `widgets/welcome-flow/model/use-github-install.test.ts` | `.../use-github-install.ts` | 31 | 25 | 3 | 3 | 80.65% | `apps/web/reports/testing/mutation/use-github-install-h3-2026-11-30.html`; 9 cases. Fix: a blank URL is a failure, not a navigation. |
| 2026-11-30 | `server/core/trpc/context.test.ts` | `.../trpc/context.ts` | 57 | 52 | 5 | 0 | 91.23% | `apps/web/reports/testing/mutation/trpc-context-2026-11-30.html`; 11 cases (was 0%). API-key vs cookie session, request store, scopes. Survivors: fallback string/date literals. |
| 2026-11-30 | `server/core/trpc/server.test.ts` | `.../trpc/server.ts` | 90 | 80 | 8 | 2 | 88.89% | `apps/web/reports/testing/mutation/trpc-server-2026-11-30.html`; 18 cases (was 10.5%). Task/RSC callers, workspace precedence. Fix: `image` null now falls back to `""`. |
| 2026-11-30 | `server/core/trpc/init.test.ts` | `.../trpc/init.ts` | 184 | 142 | 38 | 4 | 77.17% | `apps/web/reports/testing/mutation/trpc-init-2026-11-30.html`; 43 cases (was 20). Entitlement/owner/admin/2FA tiers and logger channels. Survivors: error-shape literals and unreachable guards. |
| 2026-11-30 | `analysis/ai/sentinel-stage.test.ts` | `.../sentinel-stage.ts` | 27 | 22 | 5 | 0 | 81.48% | `apps/web/reports/testing/mutation/sentinel-stage-h2-2026-11-30.html`; 9 cases. Fix: sanitizer rejection now returns UNSAFE (fail closed); a model outage still degrades to SAFE. Survivors: log strings/default literals. |
| 2026-11-30 | `app/api/blob/upload/route.test.ts` | `.../blob/upload/route.ts` | 100 | 77 | 23 | 0 | 77.00% | `apps/web/reports/testing/mutation/blob-upload-route-2026-11-30.html`; 13 cases (was 0%). Defect fixed: upstream error text is no longer returned to the client. |
| 2026-11-30 | `app/api/github/setup/route.test.ts` | `.../github/setup/route.ts` | 38 | 29 | 9 | 0 | 76.32% | `apps/web/reports/testing/mutation/github-setup-route-2026-11-30.html`; 9 cases (was 0%). Install linking, idempotent repeat, state failures. |
| 2026-11-30 | `features/notifications/model/use-notification-actions.test.ts` | `.../use-notification-actions.ts` | 110 | 95 | 14 | 1 | 86.36% | `apps/web/reports/testing/mutation/use-notification-actions-2026-11-30.html`; 19 cases (was 0%). Optimistic patches, rollback, pending ids. Fixes: stats no longer assume “read” for an item outside the snapshot; delete stats derive from list or feed. |
| 2026-11-30 | `features/repo-pulls/model/use-pr-details.test.ts` | `.../use-pr-details.ts` | 87 | 79 | 7 | 1 | 90.80% | `apps/web/reports/testing/mutation/use-pr-details-2026-11-30.html`; 17 cases (was 0%). Cursors, analytics, fix/stage. Fix: queued fixes invalidate `listFixes`. |
| 2026-11-30 | `features/settings/model/profile/use-profile-actions.test.ts` | `.../use-profile-actions.ts` | 117 | 94 | 16 | 5 | 82.05% | `apps/web/reports/testing/mutation/use-profile-actions-2026-11-30.html`; 15 cases (was 0%). Avatar compression/upload, profile/email, delete. |
| 2026-11-30 | `features/repo-setup/model/use-repo-analysis-launch.test.ts` | `.../use-repo-analysis-launch.ts` | 37 | 35 | 2 | 0 | 94.59% | `apps/web/reports/testing/mutation/use-repo-analysis-launch-2026-11-30.html`; 12 cases (was 0%). Payload, analytics, refresh. Fix: an in-flight launch cannot start a second analysis. |
| 2026-11-30 | `server/core/auth/auth-adapter.test.ts` | `.../auth-adapter.ts` | 158 | 135 | 23 | 0 | 85.44% | `apps/web/reports/testing/mutation/auth-adapter-h3-2026-11-30.html`; 42 cases. `consumeOne` is P2025-safe and `incrementOne` is a guarded `updateMany`; survivors are transform defaults and ignored `select`/`join`. |
| 2026-11-30 | `features/notifications/model/notification-cache.test.ts` | `.../notification-cache.ts` | 98 | 97 | 1 | 0 | 98.98% | `apps/web/reports/testing/mutation/notification-cache-h2-2026-11-30.html`; 25 cases. New branch: unknown read-state leaves the stats untouched. Survivor: the redundant `wasRead === isRead` early return.
| 2026-11-30 | `app/api/docs-chat/route.test.ts` | `.../docs-chat/route.ts` | 100 | 83 | 13 | 4 | 83.00% | `apps/web/reports/testing/mutation/docs-chat-route-2026-11-30.html`; 19 cases (was 0%). Schema/limits, per-IP + global limiter, model wiring, SSE frames, stream-error masking. |
| 2026-11-30 | `app/api/status/route.test.ts` | `.../status/route.ts` | 40 | 38 | 2 | 0 | 95.00% | `apps/web/reports/testing/mutation/status-route-2026-11-30.html`; 10 cases (was 0%). Fix: fetch rejection and non-JSON 200 now answer `200 {"status":"unknown"}` instead of 500. |
| 2026-11-30 | `app/api/mcp/route.test.ts` | `.../mcp/route.ts` | 48 | 41 | 7 | 0 | 85.42% | `apps/web/reports/testing/mutation/mcp-route-2026-11-30.html`; 18 cases (was 0%). Auth through the real transport, tool registry/dispatch, JSON-RPC errors. Fix: a CLI-only key now gets `403 insufficient_scope` instead of `401 invalid_token`. |
| 2026-11-30 | `shared/lib/image-compression.test.ts` | `.../image-compression.ts` | 93 | 71 | 7 | 2 | 90.32% | `apps/web/reports/testing/mutation/image-compression-2026-11-30.html`; 21 cases. Fix: the decoded bitmap is released on failure paths too. 13 timeouts count as detected (retry-loop mutants). |
| 2026-11-30 | `shared/lib/file-saver.test.ts` | `.../file-saver.ts` | 13 | 13 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/file-saver-2026-11-30.html`; 5 cases. Anchor/URL lifecycle and deferred revoke. |
| 2026-11-30 | `shared/lib/mermaid-render.test.ts` | `.../mermaid-render.ts` | 63 | 58 | 5 | 0 | 92.06% | `apps/web/reports/testing/mutation/mermaid-render-2026-11-30.html`; 16 cases. Fixes: `look: neo` is forwarded; `flowchart.curve` is no longer dropped. Survivors: config default literals. |
| 2026-11-30 | `queries/php.test.ts` | `.../queries/php.ts` | 58 | 57 | 1 | 0 | 98.28% | `apps/web/reports/testing/mutation/php-queries-h2-2026-11-30.html`; 10 cases. Fixes: class/interface/trait exports and `new Foo()` constructor call sites. Survivor: the redundant `public` visibility fallback behind the declaration arms. |
| 2026-11-30 | `features/auth/model/use-sign-in-submission.test.ts` | `.../use-sign-in-submission.ts` | 85 | 70 | 14 | 0 | 82.35% | `apps/web/reports/testing/mutation/use-sign-in-submission-2026-11-30.html`; 18 cases. Fix: a resolved `{error}` from Better Auth is no longer treated as a sent email / successful social sign-in. Survivors: toast key/string fallbacks. |
| 2026-11-30 | `features/auth/model/use-two-factor-verification.test.ts` | `.../use-two-factor-verification.ts` | 46 | 44 | 2 | 0 | 95.65% | `apps/web/reports/testing/mutation/use-two-factor-verification-2026-11-30.html`; 13 cases. TOTP/backup length, payloads, error mapping. |
| 2026-11-30 | `features/auth/model/passkey.test.ts` | `.../passkey.ts` | 28 | 25 | 3 | 0 | 89.29% | `apps/web/reports/testing/mutation/passkey-2026-11-30.html`; 9 cases. Autofill arming, success/error/cancel, pending guard. |
| 2026-11-30 | `server/modules/agent/agent.tools.test.ts` | `.../agent.tools.ts` | 416 | 275 | 141 | 0 | 66.11% | `apps/web/reports/testing/mutation/agent-tools-2026-11-30.html`; 76 cases, 100% line/branch coverage. Survivors: 113 LLM tool descriptions plus per-tool schema object literals not individually invalid-tested; no logic survivors. |
| 2026-11-30 | `agent/tasks/agent-github-reply.task.test.ts` | `.../agent-github-reply.task.ts` | 161 | 142 | 19 | 0 | 88.20% | `apps/web/reports/testing/mutation/agent-github-reply-task-2026-11-30.html`; 20 cases. Entitlement/quota skips, issue vs review paths, reactions. Survivors: log/message strings. |
| 2026-11-30 | `app/_components/realtime/deps.test.ts` | `.../realtime/deps.ts` | 3 | 3 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/realtime-deps-2026-11-30.html`; 4 cases (was 0%). Deps identity/contract. |
| 2026-11-30 | `app/_components/realtime/realtime-handlers.test.ts` | `.../realtime-handlers.ts` | 3 | 3 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/realtime-handlers-2026-11-30.html`; 9 cases. Channel/event routing matrix. |
| 2026-11-30 | `app/_components/realtime/handlers/account.test.ts` | `.../handlers/account.ts` | 7 | 7 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/realtime-account-2026-11-30.html`; 6 cases. |
| 2026-11-30 | `app/_components/realtime/handlers/agent.test.ts` | `.../handlers/agent.ts` | 3 | 3 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/realtime-agent-2026-11-30.html`; 3 cases. |
| 2026-11-30 | `app/_components/realtime/handlers/repos.test.ts` | `.../handlers/repos.ts` | 4 | 4 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/realtime-repos-2026-11-30.html`; 3 cases. |
| 2026-11-30 | `app/_components/realtime/handlers/system.test.ts` | `.../handlers/system.ts` | 4 | 4 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/realtime-system-2026-11-30.html`; 3 cases. |
| 2026-11-30 | `app/_components/realtime/handlers/notifications.test.ts` | `.../handlers/notifications.tsx` | 23 | 18 | 5 | 0 | 78.26% | `apps/web/reports/testing/mutation/realtime-notifications-h2-2026-11-30.html`; 6 cases. Survivors: toast copy/action labels and the avatar markup. |
| 2026-11-30 | `analysis/tasks/handle-task-error.test.ts` | `.../handle-task-error.ts` | 15 | 15 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/handle-task-error-h2-2026-11-30.html`; 4 cases. Fix: the FAILED payload now carries `progress: 100`, so the client parser accepts it. |
| 2026-11-30 | `engine/pipeline/artifacts.test.ts` | `.../pipeline/artifacts.ts` | 463 | 323 | 140 | 0 | 69.76% | `apps/web/reports/testing/mutation/artifacts-2026-11-30.html`; 8 cases, 100% line/branch. Survivors: 85 report-copy literals plus defensive caps (`MAX_FACTS`/`MAX_FINDINGS` unreachable). |
| 2026-11-30 | `engine/pipeline/documentation-input-sections.test.ts` | `.../documentation-input-sections.ts` | 400 | 293 | 107 | 0 | 73.25% | `apps/web/reports/testing/mutation/documentation-input-sections-2026-11-30.html`; 5 cases (new file), 100% line/branch. Survivors: section copy/unknown strings. |
| 2026-11-30 | `engine/core/fact-collector.test.ts` | `.../core/fact-collector.ts` | 475 | 360 | 115 | 0 | 75.79% | `apps/web/reports/testing/mutation/fact-collector-2026-11-30.html`; 25 cases. Survivors: framework/lockfile edge branches not asserted individually. |
| 2026-11-30 | `engine/core/entrypoints.test.ts` | `.../core/entrypoints.ts` | 39 | 32 | 7 | 0 | 82.05% | `apps/web/reports/testing/mutation/entrypoints-h2-2026-11-30.html`; 7 cases. Dead `apiOperations` branch removed; survivors are redundant predicate operands. |
| 2026-11-30 | `engine/core/structure.test.ts` | `.../core/structure.ts` | 71 | 56 | 15 | 0 | 78.87% | `apps/web/reports/testing/mutation/structure-engine-h2-2026-11-30.html`; 7 cases. Exact modularity scores (96/43/15) pinned; survivors are edge-filter duplicates and zeroed evidence maps. |
| 2026-11-30 | `analysis/services/staging.service.test.ts` | `.../staging.service.ts` | 46 | 45 | 1 | 0 | 97.83% | `apps/web/reports/testing/mutation/staging-service-2026-11-30.html`; 16 cases (was 13.04%, integration-only). Survivor: the FORBIDDEN `publicMessage` of the repo-mismatch branch, now asserted in a follow-up. |
| 2026-11-30 | `webhooks/installation-webhook-handler.test.ts` | `.../installation-webhook-handler.ts` | 65 | 61 | 4 | 0 | 93.85% | `apps/web/reports/testing/mutation/webhook-installation-2026-11-30.html`; 11 cases. Survivors: the suspend/unsuspend `appLogger.info` payload (`installationId` + copy); the `isSuspended` write itself is asserted. |
| 2026-11-30 | `webhooks/push-webhook-handler.test.ts` | `.../push-webhook-handler.ts` | 28 | 28 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/webhook-push-2026-11-30.html`; 10 cases. Per-workspace autoResync fan-out pinned. |
| 2026-11-30 | `webhooks/repository-webhook-handler.test.ts` | `.../repository-webhook-handler.ts` | 36 | 36 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/webhook-repository-2026-11-30.html`; 13 cases. |
| 2026-11-30 | `webhooks/webhook-delivery-failure.test.ts` | `.../webhook-delivery-failure.ts` | 10 | 10 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/webhook-delivery-failure-2026-11-30.html`; 5 cases. |
| 2026-11-30 | `system/tasks/cleanup-db.task.test.ts` | `.../tasks/cleanup-db.task.ts` | 28 | 28 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/cleanup-db-task-2026-11-30.html`; 10 cases. 14-day webhook cutoff and 90-day billing payload purge pinned against a frozen clock. |
| 2026-11-30 | `system/tasks/history-retention.task.test.ts` | `.../tasks/history-retention.task.ts` | 6 | 6 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/history-retention-task-2026-11-30.html`; 9 cases. Per-workspace `historyDays` cutoff pinned. |
| 2026-11-30 | `billing/billing.resolver.test.ts` | `.../billing.resolver.ts` | 153 | 148 | 5 | 0 | 96.73% | `apps/web/reports/testing/mutation/billing-resolver-2026-11-30.html`; 29 cases, 100% line/branch. Survivors are equivalent: the unexpanded-invoice `return null` falls through to `idOf(undefined)`, and the `customerIdFor` default returns `undefined` instead of `null` where both callers test `== null`. |
| 2026-11-30 | `billing/billing.reconciliation.test.ts` | `.../billing.reconciliation.ts` | 585 | 443 | 131 | 10 | 75.90% | `apps/web/reports/testing/mutation/billing-reconciliation-2026-11-30.html`; 59 cases (1 timeout). Survivors under triage; superseded by `billing-reconciliation-h2-2026-11-30.html`. |
| 2026-11-30 | `analysis/services/staging.service.test.ts` | `.../staging.service.ts` | 46 | 46 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/staging-service-h2-2026-11-30.html`; supersedes the 97.83% run — the FORBIDDEN `publicMessage` is now asserted. |
| 2026-11-30 | `billing/billing.reconciliation.test.ts` | `.../billing.reconciliation.ts` | 585 | 552 | 22 | 10 | 94.53% | `apps/web/reports/testing/mutation/billing-reconciliation-h2-2026-11-30.html`; 93 cases (+34), 1 timeout. Survivors: 10 equivalent, 12 unreachable by construction (`items: []` throws before the seat gate; the page prefetch seeds both caches), 8 telemetry-only (metric/Sentry sinks). `entitlementLimitsStale` is now a 14-row table and the ledger window is an exact instant. |
| 2026-11-30 | `utils/language-metadata*.test.ts` | `.../utils/language-metadata.ts` | 101 | 63 | 33 | 5 | 62.38% | `apps/web/reports/testing/mutation/language-metadata-h2-2026-11-30.html`; a 24.75% run on the collisions file alone was superseded. Survivors are defensive dataset-shape guards (`info == null`, `typeof info !== "object"`, an entry without `extensions`) that the real package never produces, plus `knownLanguageExtensions`. |
| 2026-11-30 | `engine/core/file-classifier.test.ts` | `.../core/file-classifier.ts` | 10 | 10 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/file-classifier-h2-2026-11-30.html`; 4 cases. The extension regex is now anchored by a multi-dot file name, and an unknown extension loses its dot. |
| 2026-11-30 | `engine/metrics/code-metrics.test.ts` | `.../metrics/code-metrics.ts` | 109 | 93 | 14 | 1 | 86.24% | `apps/web/reports/testing/mutation/code-metrics-h2-2026-11-30.html`; 10 cases, 1 timeout. Security score pinned at 0/1/3/9 issues (weight 12 and both clamps), partial-failure shape, exact repo fields, 40-file progress cadence. Survivors: 9 log-copy banners, `typeof line === "number"` (the type is `number | undefined`), the catch body that only logs, and the unreachable framework-fact projection. |
| 2026-11-30 | `engine/metrics/duplication-metrics.test.ts` | `.../metrics/duplication-metrics.ts` | 69 | 65 | 4 | 0 | 94.20% | `apps/web/reports/testing/mutation/duplication-metrics-h2-2026-11-30.html`; 9 cases. Detector options and the five-line truncation boundary pinned. Survivors: two early-guard mutants shadowed by the `sourceFiles.length === 0` guard, and `totalLines > 0` (always true for existing files). |
| 2026-11-30 | `engine/metrics/code-metric-scan.test.ts` | `.../metrics/code-metric-scan.ts` | 95 | 94 | 0 | 1 | 98.95% | `apps/web/reports/testing/mutation/code-metric-scan-h2-2026-11-30.html`; 9 cases. Percentile cap, focused-candidate filter, `maxBy` nesting, language order/tie-break and colours pinned. Remaining: the `|| "#cccccc"` arm is unreachable. |
| 2026-12-01 | `entities/repo/model/use-repo-selection.test.ts` | `.../use-repo-selection.ts` | 47 | 47 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/use-repo-selection-2026-12-01.html`; 16 cases (was 0%). Branch-switch re-seed, `selectRecommendedOnLoad` once-only, folder indeterminate toggle, and the count of selected files that still exist are all pinned. |
| 2026-12-01 | `repo-map/model/use-map-layout.test.ts` | `.../use-map-layout.ts` | 178 | 159 | 19 | 0 | 89.33% | `apps/web/reports/testing/mutation/use-map-layout-h2-2026-12-01.html`; 33 cases (69.66% before triage). Pinned: empty canvas until the first ELK result, group/standalone partitioning and dimensions, ELK engine reused, superseded-layout failure swallowed, edge label fill. Survivors: 11 ELK spacing/padding and label-background tuning constants (only real geometry can judge them), 8 equivalent guards that run before any yield. |
| 2026-12-01 | `shared/lib/appearance-preferences.test.ts` | `.../appearance-preferences.ts` | 134 | 122 | 12 | 0 | 91.04% | `apps/web/reports/testing/mutation/appearance-preferences-h2-2026-12-01.html`; 47 cases (84.33% before triage), 1 RuntimeError excluded from the denominator (`FIELDS = {}` crashes module init). Pinned: `STORAGE_KEY` literal, a stored payload round-trip, per-field `.catch` for empty strings, the exact media query, `startViewTransition` returning `undefined`/`{}`. Survivors: SSR guards shadowed by the `try`/`catch`, `JSON.parse(null)`, and the `<` escape that no default value triggers. |
| 2026-12-01 | `field-encryption/extension.test.ts` | `.../field-encryption/extension.ts` | 29 | 28 | 1 | 0 | 96.55% | `apps/web/reports/testing/mutation/field-encryption-extension-2026-12-01.html`; 15 cases, 100% line/branch. Encryption before `query`, `model == null` identity passthrough, `hasIncludeOrSelect` for include/select/neither, decrypt-error logs and keeps ciphertext. Survivor: the `[field-encryption]` log prefix, which is also duplicated by `rewrite.ts:515`. |
| 2026-12-01 | `usage/usage.test.ts` | `.../usage/usage.ts` | 88 | 72 | 16 | 0 | 81.82% | `apps/web/reports/testing/mutation/usage-service-h2-2026-12-01.html`; 16 cases, 100% line. A Prisma error with a non-P2002 code now rethrows (was a real gap). Survivors: `analysisId ?? null` in the paths that do not assert the stored id, the `bumpUsage` missing-row shapes, and log/event-literal copy. |
| 2026-12-01 | `billing/billing.risk.test.ts` | `.../billing.risk.ts` | 205 | 156 | 48 | 1 | 76.10% | `apps/web/reports/testing/mutation/billing-risk-h2-2026-12-01.html`; 44 cases, 100% line / 97% branch. The refund ledger `occurredAt` is now pinned to seconds→ms (the `/1000` mutant used to survive). Survivors: ledger-entry payload fields and details objects, log copy, and switch `case` labels that fall through to the same null. |
| 2026-12-01 | `settings/model/api-keys/use-api-key-actions.test.ts` | `.../use-api-key-actions.ts` | 28 | 28 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/use-api-key-actions-h2-2026-12-01.html`; 7 cases. Rotate now asserts both list invalidations (the dropped-invalidate mutant used to survive). |
| 2026-12-01 | `workspace/model/use-member-actions.test.ts` | `.../use-member-actions.ts` | 14 | 14 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/use-member-actions-2026-12-01.html`; 5 cases. |
| 2026-12-01 | `admin/model/use-admin-user-actions.test.ts` | `.../use-admin-user-actions.ts` | 23 | 23 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/use-admin-user-actions-2026-12-01.html`; 8 cases. Session revoke invalidates `listSessions`, not `list`. |
| 2026-12-01 | `admin/model/use-banned-email-actions.test.ts` | `.../use-banned-email-actions.ts` | 14 | 14 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/use-banned-email-actions-2026-12-01.html`; 4 cases. |
| 2026-12-01 | `agent/model/use-agent-session-actions.test.ts` | `.../use-agent-session-actions.ts` | 14 | 14 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/use-agent-session-actions-2026-12-01.html`; 5 cases. |
| 2026-12-01 | `manage-subscription/model/use-subscription-actions.test.ts` | `.../use-subscription-actions.ts` | 12 | 12 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/use-subscription-actions-2026-12-01.html`; 5 cases. A null checkout URL must not navigate. |
| 2026-12-01 | `repo-setup/model/use-repo-setup.test.ts` | `.../use-repo-setup.ts` | 9 | 9 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/use-repo-setup-2026-12-01.html`; 6 cases. |
| 2026-12-01 | `repo-setup/model/use-terminal-logs.test.ts` | `.../use-terminal-logs.ts` | 7 | 7 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/use-terminal-logs-2026-12-01.html`; 6 cases. Filter and search are independent, and counts stay unfiltered. |
| 2026-12-01 | `server/modules/router-authz.test.ts` | `.../workspaces/workspace.router.ts` | 31 | 1 | 3 | 27 | 3.23% | `apps/web/reports/testing/mutation/workspace-router-authz-2026-12-01.html`; **gate-only by design** — the table calls procedures anonymously and as a MEMBER, so the middleware rejects before any resolver body runs. The 27 no-coverage mutants are resolver/input code owned by the service tests and e2e; the MSI is not a measure of the table's value. |
| 2026-12-02 | `core/redis.test.ts` | `.../core/redis.ts` | 145 | 113 | 32 | 0 | 77.93% | `apps/web/reports/testing/mutation/redis-service-2026-12-02.html`; 26 cases, 100% line/branch. `safeRedis` fallback vs `rethrow`, `get`/`getAndDelete` stringification, pipeline `incr`+`expire`, exact `REDIS_CONFIG` keys/TTLs. Survivors under triage. |
| 2026-12-02 | `core/db.audit.test.ts` | `.../core/db.ts` | 160 | 73 | 40 | 36 | 48.99% | `apps/web/reports/testing/mutation/db-core-2026-12-02.html`; 60 cases across 7 files, 100% line / 95.7% branch. Audit row shape, exclusions, sanitisation, pool/edge logging, background-task lifecycle. 11 runtime errors and 36 no-coverage are module-init and adapter mutants. Survivors under triage. |
| 2026-12-02 | `analysis/logic/node-explainer.test.ts` | `.../logic/node-explainer.ts` | 185 | 146 | 38 | 1 | 78.92% | `apps/web/reports/testing/mutation/node-explainer-2026-12-02.html`; 32 cases, 98.4% branch. Role dispatch, summary ladder, confidence thresholds, collaborator caps. Survivors under triage. |
| 2026-12-02 | `analysis/logic/mapper-skeleton.test.ts` | `.../logic/mapper-skeleton.ts` | 288 | 218 | 70 | 0 | 75.69% | `apps/web/reports/testing/mutation/mapper-skeleton-2026-12-02.html`; 23 cases, 100% line/branch. Roles, scoring, topology caps, folder summary, module ranking. Survivors under triage. |
| 2026-12-02 | `analysis/logic/repo-file-scanner.test.ts` | `.../logic/repo-file-scanner.ts` | 131 | 79 | 47 | 3 | 61.83% | `apps/web/reports/testing/mutation/repo-file-scanner-2026-12-02.html`; 15 cases, 97% line / 90.9% branch, 2 timeouts. Size/binary gates, read failure, ordering, ratio boundary. Survivors under triage. |
| 2026-12-02 | `core/redis.test.ts` | `.../core/redis.ts` | 145 | 118 | 27 | 0 | 81.38% | `apps/web/reports/testing/mutation/redis-service-h2-2026-12-02.html`; 29 cases (77.93% before triage). Adds the `fixes.get` fallback and the `rethrow` contract for `fixes.set`/`staging.clear`. Survivors: 11 `meta` objects and 11 `msg` strings (log context only) and five `staging.getAll` guard variants whose public result is `[]` either way. |
| 2026-12-02 | `core/db*.test.ts` | `.../core/db.ts` | 160 | 131 | 29 | 0 | 81.88% | `apps/web/reports/testing/mutation/db-core-h2-2026-12-02.html`; 67 cases across six files (a comparable all-files baseline is 70.00%; the earlier 48.99% ran the audit file alone). Pins the context-error classification, the cumulative pool connect counter, and every audit pin. Survivors: dynamic-import memoisation, redundant `AuditLog` exclusion, log-level gating, and module-init adapter/Prisma-option mutants that need a live connection. |
| 2026-12-02 | `analysis/logic/node-explainer.test.ts` | `.../logic/node-explainer.ts` | 185 | 181 | 3 | 1 | 97.84% | `apps/web/reports/testing/mutation/node-explainer-h2-2026-12-02.html`; 53 cases (78.92% before triage). Role precedence, every summary branch with its negative, and each confidence signal both ways. Survivors: two equivalent drilldown/context guards the callee already satisfies, and one unreachable guard. |
| 2026-12-02 | `analysis/logic/mapper-skeleton.test.ts` | `.../logic/mapper-skeleton.ts` | 288 | 283 | 5 | 0 | 98.26% | `apps/web/reports/testing/mutation/mapper-skeleton-h2-2026-12-02.html`; 49 cases (75.69% before triage). Folder summary, file scoring with both bonuses and the 400-line cap, entrypoint kinds, every cap (36/8/8/8/12/24), topology order and payload compaction. Survivors are three guards shadowed by the next call's own null/architecture check. |
| 2026-12-02 | `analysis/logic/repo-file-scanner.test.ts` | `.../logic/repo-file-scanner.ts` | 131 | 89 | 37 | 3 | 69.47% | `apps/web/reports/testing/mutation/repo-file-scanner-h2-2026-12-02.html`; 22 cases (61.83% before triage). Dotfiles, symlinks not followed, `force` cleanup, and the `isBinaryBuffer` boundaries (diluted NUL, allowed control bytes, 1024-byte window). Survivors: 24 log/copy literals and counter-to-log branches, 2 infrastructure timeouts, and the symlink-escape rejection that the caller's glob already prevents. |
| 2026-12-03 | `analysis/tasks/init.test.ts` | `.../tasks/init.ts` | 201 | 137 | 53 | 11 | 68.16% | `apps/web/reports/testing/mutation/task-init-2026-12-03.html`; 23 cases, 100% line/branch. Survivors under triage (19 object literals = analytics payloads, 11 conditionals, 8 optional chains). |
| 2026-12-03 | `analysis/ai/writer-orchestrator.test.ts` | `.../ai/writer-orchestrator.ts` | 285 | 228 | 57 | 0 | 80.00% | `apps/web/reports/testing/mutation/writer-orchestrator-2026-12-03.html`; 22 cases, 100% line / 98.9% branch. Survivors under triage (23 conditionals, 7 literals, 6 equality). |
| 2026-12-03 | `engine/core/project-policy.test.ts` | `.../core/project-policy.ts` | 17 | 9 | 6 | 1 | 56.25% | `apps/web/reports/testing/mutation/project-policy-h2-2026-12-03.html`; **not meaningful**: the instrumenter emitted only 17 mutants for a 591-line file (it stops inside the `ProjectPolicy` object literal), so this MSI says nothing about the tests. Coverage (99.6% stmts / 96.2% branch, 127 cases) is the evidence for this module until the instrumenter issue is understood. |
| 2026-12-03 | `engine/core/graph.test.ts` | `.../core/graph.ts` | 205 | 128 | 77 | 0 | 62.44% | `apps/web/reports/testing/mutation/graph-core-2026-12-03.html`; 17 cases, 100% line / 98% branch. Survivors under triage (33 literals, 13 regexes, 10 conditionals). |
| 2026-12-03 | `engine/core/call-graph.test.ts` | `.../core/call-graph.ts` | 127 | 95 | 30 | 2 | 76.38% | `apps/web/reports/testing/mutation/call-graph-2026-12-03.html`; 25 cases, 100% line / 97.7% branch, 2 timeouts. Survivors under triage (9 conditionals, 9 literals). |
| 2026-12-03 | `analysis/tasks/init.test.ts` | `.../tasks/init.ts` | 201 | 191 | 10 | 0 | 95.02% | `apps/web/reports/testing/mutation/task-init-h2-2026-12-03.html`; 31 cases (68.16% before triage). Pins per-task id routing, the idempotency guard in all three branches, the owner-lookup query shape, and the shared middleware id. Survivors: middleware/resume debug copy, the locals key label, and `{handled:false}` → `{}` (both falsy). |
| 2026-12-03 | `analysis/ai/writer-orchestrator.test.ts` | `.../ai/writer-orchestrator.ts` | 285 | 260 | 25 | 0 | 91.23% | `apps/web/reports/testing/mutation/writer-orchestrator-h2-2026-12-03.html`; 30 cases (80.00% before triage). Pins per-writer evidence allow-lists, auth params, compaction of null/undefined leaves, edge exclusion at the `graphPartial` boundary, and swagger fence variants. Survivors: 13 compaction equivalences, log copy, and the dead `writerErrors` block. |
| 2026-12-03 | `engine/core/graph.test.ts` | `.../core/graph.ts` | 206 | 180 | 26 | 0 | 87.38% | `apps/web/reports/testing/mutation/graph-core-h3-2026-12-03.html`; 53 cases (62.44% before triage), re-run after the single-dot relative-import fix. Pins whitespace/alias classification, every extension and index candidate, tsconfig comment/trailing-comma stripping, and cycle ordering/cap. Survivors are equivalent guards (`length === 1` fall-through, `hasEdge` on a Set-backed map, zod loose shapes) and unobservable formatter assumptions. |
| 2026-12-03 | `engine/core/call-graph.test.ts` | `.../core/call-graph.ts` | 127 | 107 | 18 | 0 | 85.83% | `apps/web/reports/testing/mutation/call-graph-h2-2026-12-03.html`; 33 cases (76.38% before triage), 2 timeouts. Pins caller attribution across four grammars, `new` expressions, and malformed-match survival. Survivors: guards whose next call throws into the same catch, and two dead grammar node names. |
| 2026-12-03 | `engine/core/project-policy.test.ts` | `.../core/project-policy.ts` | 594 | 448 | 138 | 7 | 75.55% | `apps/web/reports/testing/mutation/project-policy-h3-2026-12-03.html`; 127 cases. **First real campaign for this file** after dropping `as const` (the instrumenter skipped the whole operand; see the note below). Survivors are 49 conditionals, 25 logical operators and 19 blocks in the predicate chains — the next triage target. |
| 2026-12-04 | `engine/core/project-policy.test.ts` | `.../core/project-policy.ts` | 594 | 549 | 39 | 5 | 92.58% | `apps/web/reports/testing/mutation/project-policy-h4-2026-12-04.html`; 209 cases (75.55% before triage, +82 rows). Pins `deriveGroupId` (abs/JVM/3-part/generic roots), `getGroupLabel`, every OR-chain in `isExcludedByFilePolicy`/`isPrimaryContourExcluded`/`isRuntimeSource`, the API/entrypoint/barrel boundaries, and all seven delegation wrappers both ways. Survivors: implied guards (`[2] != null ⇒ [1] != null`), `slice(0, undefined)`, empty-direction `orderBy`, and the `src` root already covered by `genericGroupRoots`. |
| 2026-12-04 | `server/utils/redis.test.ts` | `.../utils/redis.ts` | 22 | 22 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/redis-config-2026-12-04.html`; 8 cases, no changes needed. Re-run after the `as const` sweep: prefixes, bucket names, composite keys, token-bucket suffix and the 24h/1h TTLs were already pinned. |
| 2026-12-04 | `server/utils/task-config.test.ts` | `.../utils/task-config.ts` | 73 | 73 | 0 | 0 | 100.00% | `.../task-config-2026-12-04-h2.html`; 13 new cases (36.99% when attributed through the consumer task tests). The consumer tests mock `TASK_CONFIGS` wholesale, so the values never reached an assertion; the data contract pins machine, `maxDuration`, retry backoff, OOM machine, concurrency and the exact 12-id set. |
| 2026-12-04 | `shared/lib/mermaid-themes.test.ts` | `.../lib/mermaid-themes.ts` | 147 | 147 | 0 | 0 | 100.00% | `.../mermaid-themes-h2-2026-12-04.html`; 18 cases (96.60% before triage). Full 15×8 palette per theme, the key set, and the group labels/order. The literals exist only here, so pinning them is not duplication. |
| 2026-12-04 | `shared/lib/onboarding-intent.test.ts` | `.../lib/onboarding-intent.ts` | 59 | 58 | 1 | 0 | 98.31% | `.../onboarding-intent-h2-2026-12-04.html`; 14 cases. Case-insensitive lookup, no trimming, null/undefined fallbacks. Survivor: the `raw.length === 0` short-circuit, equivalent because an empty string misses the map anyway. |
| 2026-12-04 | `shared/lib/client-shiki.test.ts` | `.../lib/client-shiki.ts` | 76 | 53 | 23 | 0 | 69.74% | `.../client-shiki-h4-2026-12-04.html`; 17 cases (53.95% before triage). Both system fallbacks, the `golang` alias, the four plain pseudo-languages and the catastrophic-error path (`null`, not a rejection). Survivors: shiki registers a theme/language synchronously inside `load*`, so the loaded guard preempts the in-flight map; empty `lang` renders identically to `text`; the post-load guards are shadowed by shiki's own throw into the same `catch`. Measured, not assumed. |
| 2026-12-05 | `app/api/agent/chat/route.test.ts` | `app/api/agent/chat/route.ts` | 222 | 197 | 25 | 0 | 88.74% | `apps/web/reports/testing/mutation/agent-chat-route-2026-12-05.html`; 37 cases, 100% line / 98.2% branch. Survivors under triage (stream lifecycle and session-persistence paths). |
| 2026-12-05 | `domain/ai/ai-tools.test.ts` | `server/domain/ai/ai-tools.ts` | 232 | 166 | 45 | 21 | 71.55% | `.../ai-tools-2026-12-05.html`; 44 cases (40 at the campaign, then `getBranches` was exposed and its four cases added). The 21 no-coverage were the never-exposed `getBranches` execute body; survivors under triage. |
| 2026-12-05 | `core/auth/*.test.ts` | `.../core/auth/index.ts` | 480 | 439 | 41 | 0 | 91.46% | `.../auth-config-2026-12-05.html`; config contract over plugins, session, trusted origins, hooks and rate limits. Survivors under triage (option objects and callback branches). |
| 2026-12-05 | `core/tree-sitter/*.test.ts` | `.../core/tree-sitter/index.ts` | 843 | 138 | 704 | 1 | 16.37% | `.../tree-sitter-2026-12-05.html`; only the happy path runs because the grammar/wasm bindings are mocked. Of the 704 survivors, **692 are literals** (314 Regex, 152 StringLiteral, 146 ArrayDeclaration, 80 ObjectLiteral — the per-language registry) and only 6 are branching logic (4 conditionals, 2 arrows). The registry is data; the loader's risk is the cache/failure path, which needs a real-or-faithful grammar load rather than a larger mock. |
| 2026-12-05 | `services/markdown-to-html.test.ts` | `.../services/markdown-to-html.ts` | 130 | 110 | 14 | 1 | 88.37% | `apps/web/reports/testing/mutation/markdown-to-html-2026-12-05.html`; 25 cases (39.53% before the sanitiser cases). Survivors: `span`/`div`/`code`/`pre` additions that are already in rehype-sanitize's default schema (removing them changes nothing, proven by the existing allowed-tag test), the single-string className branch, the empty-content guard (the pipeline also returns `""`), the TOC `tight` flag, and the heading-anchor literals (4 timeouts). A probe that disables mermaid detection turns 4 tests red, so detection itself is covered. |
| 2026-12-05 | `logic/semantics.test.ts` | `.../logic/semantics.ts` | 511 | 482 | 18 | 11 | 94.32% | `.../semantics-2026-12-05.html`; 48 cases (62.23% before triage). Pins every semantic kind both ways with its precedence, the group-importance reasons and the structure-node ranking. Survivors: the 11 no-coverage are `getStructureSeedScore`, dead because its only caller returns for every signal type; the rest are copy literals and assignment variants in the same dead block. |
| 2026-12-05 | `core/api-error.test.ts` | `.../core/api-error.ts` | 384 | 336 | 47 | 0 | 87.76% | `.../api-error-2026-12-05.html`; 39 cases (63.28% before triage). Pins the status/message mapping for the Prisma codes that change what the client sees (P2002 conflict fallback, P2003, P2025, payment-required, validation aggregation) and the public/private response split. Survivors: 37 are the per-column Prisma message copy strings; the remaining 6 are fallback branches already covered by a sibling case. |
| 2026-12-05 | `logic/edge-builder.test.ts` | `.../logic/edge-builder.ts` | 278 | 236 | 29 | 5 | 87.77% | `.../edge-builder-2026-12-05.html`; 19 cases (74.82% before triage), 8 timeouts. Pins relation selection (`api`/`config`/`risk`/`focus`), duplicate weight accumulation, self-edge and out-of-graph skips, and the drilldown loops. Survivors: null/self guards that cannot be reached because every input comes from `buildGroupKeySet`/`uniq` over strings, plus empty-array declarations. |
| 2026-12-05 | `core/field-encryption/rewrite.test.ts` | `.../field-encryption/rewrite.ts` | 502 | 422 | 64 | 10 | 85.26% | `.../rewrite-2026-12-05.html`; 57 cases (82.67% before triage). Pins the write-side wrapper (encrypt + hash sibling), the filter shapes (`equals`/`in`/`not`/`not.not`/unsupported operators), the `include`/`select` read decision and the key rotation. Survivors probed afterwards: `isPlainRecord`'s guards are unreachable from both call sites (line 170 requires `node.type === "object"`, line 236 returns on `raw == null` first) and arrays are rejected by the prototype check either way; dropping the string value check in `collectTargets` is equivalent because a `string` node always holds a string; the `orderBy` guard turns the tests **red** when disabled. No unencrypted write path was found. |
| 2026-12-05 | `entities/repo/model/use-repo-actions.test.ts` | `.../use-repo-actions.ts` | 34 | 34 | 0 | 0 | 100.00% | `apps/web/reports/testing/mutation/use-repo-actions-2026-12-05.html`; mutations, exact invalidation paths, toasts and pending/error surface. |
| 2026-12-05 | `entities/repo/model/use-repo-branch.test.ts` | `.../use-repo-branch.ts` | 8 | 8 | 0 | 0 | 100.00% | `.../use-repo-branch-2026-12-05.html`. |
| 2026-12-05 | `entities/repo/model/use-repo-tree-data.test.ts` | `.../use-repo-tree-data.ts` | 4 | 4 | 0 | 0 | 100.00% | `.../use-repo-tree-data-2026-12-05.html`; branch threading, search round-trip, derived tree. |
| 2026-12-05 | `entities/repo/model/use-repo-params.test.ts` | `.../use-repo-params.ts` | 11 | 11 | 0 | 0 | 100.00% | `.../use-repo-params-2026-12-05.html`. |
| 2026-12-05 | `entities/repo/model/use-node-context.test.ts` | `.../use-node-context.ts` | 2 | 2 | 0 | 0 | 100.00% | `.../use-node-context-2026-12-05.html`. |
| 2026-12-05 | `repo-map/model/use-map-commands.test.ts` | `.../use-map-commands.ts` | 32 | 31 | 1 | 0 | 96.88% | `.../use-map-commands-2026-12-05.html`; zoom/fit/handlers. The survivor (`selected === true` degraded to `any node`) is covered: probing it turns two existing tests red. |
| 2026-12-05 | `settings/model/appearance/use-appearance-sync.test.ts` | `.../use-appearance-sync.ts` | 43 | 41 | 2 | 0 | 95.35% | `.../use-appearance-sync-2026-12-05.html`; local push debounce, cross-tab adoption, theme mirroring. Survivors: the `clearTimeout` cleanup — equivalent, because changing `preferences` re-runs the effect and its own cleanup clears the previous timer (probed green). |
| 2026-12-05 | `shortcuts/model/use-shortcuts-hotkey.test.ts` | `.../use-shortcuts-hotkey.ts` | 11 | 10 | 1 | 0 | 90.91% | `.../use-shortcuts-hotkey-2026-12-05.html`; the repeat guard is covered by the existing held-repeat test. Survivor: `enableOnFormTags: false` — the option is consumed by react-hotkeys-hook, not by our code, so a jsdom test would test the dependency. |
| 2026-12-05 | `short-links/model/use-short-links-hotkey.test.ts` | `.../use-short-links-hotkey.ts` | 10 | 9 | 1 | 0 | 90.00% | `.../use-short-links-hotkey-2026-12-05.html`; same classification for `enableOnFormTags`. |
| 2026-12-05 | `logic/differential-analyzer.test.ts` | `.../logic/differential-analyzer.ts` | 261 | 221 | 40 | 0 | 84.67% | `apps/web/reports/testing/mutation/differential-analyzer-2026-12-05.html`; 28 cases, 100% line/branch. Pins the three failure contracts: parser fault logs and rethrows, AST-mapper fault logs and continues, AST-scan fault logs and keeps the regex findings. Survivors: scoring weights and copy where only the winner is asserted — queued. |
| 2026-12-05 | `logic/graph-navigator.test.ts` | `.../logic/graph-navigator.ts` | 445 | 266 | 174 | 5 | 59.78% | `.../graph-navigator-2026-12-05.html`; 25 cases, 99.4% line / 93.8% branch, 5 no-cov. Pins neighbour ordering and the `usedBy` cap, four tie contexts where one signal flips the winner, the `-8`/`-3` penalties with the arithmetic that makes them decisive, and terminal behaviour on cycles. Survivors: 54 conditionals and 20 arithmetic ops in the scoring table (the 15-mutant cluster at line 234) where only the relative order is asserted — needs a dedicated ordering pass. |
| 2026-12-05 | `logic/fix-generator.test.ts` | `.../logic/fix-generator.ts` | 228 | 164 | 55 | 7 | 72.81% | `.../fix-generator-2026-12-05.html`; 28 cases, 2 timeouts. Pins the empty-path block, a block outside `fileContents` rejecting the whole fix, and the non-`Error` rejection paths. Survivors: patch-shape literals and five defensive guards that `FixService` cannot reach (it filters unchanged content before calling the generator). |
| 2026-12-05 | `shared/lib/docs-source.test.ts` | `.../lib/docs-source.ts` | 7 | 7 | 0 | 0 | 100.00% | `.../docs-source-2026-12-05.html`; 3 cases. |
| 2026-12-05 | `shared/lib/docs-llms.test.ts` | `.../lib/docs-llms.ts` | 5 | 5 | 0 | 0 | 100.00% | `.../docs-llms-2026-12-05.html`; 6 cases: page order/nesting, `# Title (url)` shape, empty source, missing file (`index` works from metadata, `full` rejects). |
| 2026-12-05 | `llms.txt/route.test.ts` | `app/llms.txt/route.ts` | 5 | 4 | 1 | 0 | 80.00% | `.../llms-route-2026-12-05.html`; 3 cases: status, content type, exact body, cache header. Survivor: `export const dynamic = "force-static"` — a build-time config Next reads, not observable in a unit test (and the reason a generator failure fails the build instead of returning 500). |
| 2026-12-05 | `llms-full.txt/route.test.ts` | `app/llms-full.txt/route.ts` | 5 | 4 | 1 | 0 | 80.00% | `.../llms-full-route-2026-12-05.html`; 3 cases. Same `force-static` survivor. |
| 2026-12-05 | `repos/repo.fetchers.test.ts` | `.../repos/repo.fetchers.ts` | 15 | 15 | 0 | 0 | 100.00% | `.../repo-fetchers-2026-12-05.html`; 6 cases: found returns, `null` calls `notFound()` and does not return a value, `cache()` memoises within a request (positive control included). |
| 2026-12-05 | `webhooks/stripe/route.wiring.test.ts` | `app/api/webhooks/stripe/route.ts` | 3 | 1 | 2 | 0 | 33.33% | `.../stripe-webhook-route-h2-2026-12-05.html`; the route is four lines of wiring. The runtime is pinned; the two survivors are the `scope: "stripe-webhook"` option object, which `withApiHandler` consumes internally and which cannot be observed from the route module in a unit test (a mock of `withApiHandler` does not intercept the module-scope call — attempted and dropped rather than faked). |
| 2026-12-06 | `logic/graph-navigator.test.ts` | `.../logic/graph-navigator.ts` | 445 | 381 | 62 | 2 | 85.62% | `apps/web/reports/testing/mutation/graph-navigator-2026-12-06.html`; 66 cases (59.78% before the weight pass). Every scoring weight is proven decisive on its own fixture — the 14-cap against a 28-point `firstLook`, both edge endpoints, the generic-group penalty sign, the heavy-kind bonus, and exact totals 26/48. The rest are equivalent guards (`groupMap.get` cannot miss) and copy. |
| 2026-12-06 | `logic/fix-generator.test.ts` | `.../logic/fix-generator.ts` | 228 | 191 | 28 | 7 | 84.65% | `.../fix-generator-2026-12-06.html`; 39 cases (72.81% before). Pins the exact unified-diff body (2 additions / 2 deletions), the `Original`/`AI Fixed` headers, the 250-char `failedSearchBlock` truncation, the 0-100 similarity log, and four malformed `<file>` tags. Survivors: patch-shape literals and the guards the only caller cannot reach (it filters unchanged content first). |
| 2026-12-06 | `logic/surgical-edit.test.ts` | `.../logic/surgical-edit.ts` | 269 | 187 | 69 | 9 | 71.00% | `.../surgical-edit-2026-12-06.html`; 28 cases, 4 timeouts. The module changed in this wave: an ambiguous anchor or a token-splitting match now returns `kind: "none"` instead of guessing, and the splice no longer expands `$&`. Survivors: the new bound/uniqueness helpers' defensive arms and fuzzy-window scoring literals — queued. |
| 2026-12-06 | `logic/project-result-overview.test.ts` | `.../logic/project-result-overview.ts` | 215 | 124 | 49 | 26 | 65.12% | `.../project-result-overview-2026-12-06.html`; 12 cases, 16 timeouts. Pins the text fallbacks, non-finite scores → `null`, and the empty/partial payload. The 26 no-coverage are the shrink tail at 185-223, proven unreachable without a production change (the 4096 cap is enforced earlier; a maximally escaped probe stayed at 3216 chars). |
| 2026-12-06 | `logic/section-graph-linker.test.ts` | `.../logic/section-graph-linker.ts` | 168 | 123 | 44 | 0 | 73.81% | `.../section-graph-linker-2026-12-06.html`; 14 cases, 96.96% branch. Pins exact/fragment matching, the empty word list, and graph-order emission. Survivors: 15 Regex (the mention patterns) and copy — queued. |
| 2026-12-06 | `logic/patch-healer.test.ts` | `.../logic/patch-healer.ts` | 129 | 107 | 21 | 0 | 83.59% | `.../patch-healer-2026-12-06.html`; 31 cases, 100% line/branch. Pins the `+++`/`---` skip after a hunk, malformed `@@`, the fragment snippet, and idempotent re-heal. Survivors: header literals and block-shaped guards. |
| 2026-12-06 | `logic/graph-navigator.test.ts` | `.../logic/graph-navigator.ts` | 445 | 424 | 19 | 2 | 95.28% | `.../graph-navigator-h2-2026-12-06.html`; 74 cases (85.62% before triage). Adds the marker/evidence table, child ordering with the group-before-file partition, the 10/6 caps, `dependsOn` first-five and the file-vs-group `canDrillDeeper`/description branches. The 19 survivors are equivalent: `groupMap.get` cannot miss, the early empty return makes `[0]` total, and the `?? []` / `"file"` sentinels cannot match a real id or change the branch. |
| 2026-12-06 | `logic/project-result-overview.test.ts` | `.../logic/project-result-overview.ts` | 215 | 144 | 29 | 26 | 74.42% | `.../project-result-overview-h2-2026-12-06.html`; 27 cases (65.12% before triage), 16 timeouts. Pins all 11 overview keys, the 200-char text truncation and the 3-vulnerability cap, plus the exact shrink order (findings, then purpose, then lists). The 26 no-coverage stay the proven-unreachable tail; the timeouts are the `<= 0` loop-bound mutants, which is why the bound is load-bearing. |
| 2026-12-06 | `logic/patch-healer.test.ts` | `.../logic/patch-healer.ts` | 129 | 118 | 10 | 0 | 92.19% | `.../patch-healer-h2-2026-12-06.html`; 40 cases (83.59% before triage). Pins multi-digit `@@` counts, padded added lines, exact-snapshot precedence over a substring, first-of-equal candidates, the strict >0.75 threshold, and a snippet on a patch-less file. Survivors: the `---`/`+++` skip branches are no-ops and `patch == null` scans to an empty map. |
| 2026-12-06 | `logic/surgical-edit.test.ts` | `.../logic/surgical-edit.ts` | 269 | 222 | 37 | 6 | 84.01% | `.../surgical-edit-h2-2026-12-06.html`; 43 cases (71.00% before triage), 4 timeouts. Pins both token boundaries, the indent source (first matched line, not last), the 0.75 strict threshold, first-of-equal fuzzy windows, and the empty-best-window indent fallback. Survivors: trim/sentinel mutants made redundant by the split/filter, and branches only reachable for an exactly-one-blank line that line 136 rejects anyway. |
| 2026-12-06 | `logic/section-graph-linker.test.ts` | `.../logic/section-graph-linker.ts` | 168 | 150 | 17 | 0 | 89.88% | `.../section-graph-linker-h2-2026-12-06.html`; 30 cases (73.81% before triage), 1 timeout. Pins every mention shape (component/file/`### component:`/whitespace variants), the heading-slug collapsing, single-letter exclusion, multiline content and Preamble, and the trim rules. Survivors: empty-word guards that fall through to the same `false`, and a `toLowerCase` that the `/i` patterns make redundant. |
| 2026-12-08 | `core/billing/stripe-client.test.ts` | `core/billing/stripe-client.ts` | 17 | 17 | 0 | 0 | 100.00% | `.../stripe-client-2026-12-08.html`; 5 cases (file had no test before). First campaign. Pins the idempotency namespace (`live`/`test`), the blank-key refusal before a client exists, the key plus pinned API version, and the module-scoped client reuse. |
| 2026-12-08 | `core/github/github-client*.test.ts` | `core/github/github-client.ts` | 115 | 81 → **115** | 16 → **0** | 18 → **0** | 70.43% → **100.00%** | `.../github-client-2026-12-08.html`; re-run after the contracts wave, now with the Octokit-config test included. The 16 survivors and 18 no-coverage were exactly the throttle/log/`getInstallationInfo` regions, so this is the proof that the new tests bite. Eleven still survived the first pass and every one was a real decision, not an equivalent: `retry.doNotRetry` (never retry a 4xx), `userAgent`, the auth error's message and name, `owner != null` (an unpinned lookup must not let an installation outrank the user's own token), the three `options?.` accesses (callers may pass none), and both `parseUrl` public messages. |
| 2026-12-08 | `billing/billing.checkout.test.ts` | `.../billing/billing.checkout.ts` | 206 | 154 → **198** | 52 → **8** | 0 → 0 | 74.76% → **96.12%** | First campaign. 44 survivors killed with the *decision*, not the line: 24 h / 10 min boundaries (23 h 59 m blocks, 24 h 1 m creates; 1 s and exactly-10 min placeholders block), `APP_URL` trailing-slash stripping with an exact `success_url`/`cancel_url`, workspace-scoped seat count with a foreign member excluded, newest-session ordering, the status filter, the advisory-lock key, and the leftover-placeholder record. The re-run also surfaced **two real survivors outside that list**: `ensureCustomer`'s `findFirst` losing its `where` clause returns another tenant's Stripe customer — a cross-workspace leak. The fixture had no foreign row, so the mutant lived; a new case seeds `cus_other` in another workspace and asserts `customers.create` runs. The 8 classified are the `kind` ternary (only read as `=== "open"`), the `.catch(() => null)` chain (null and undefined behave alike), and the `customerId` initialiser (overwritten before any read). |
| 2026-12-08 | `billing/billing.plan-changes.test.ts` | `.../billing/billing.plan-changes.ts` | 133 | 78 → **133** | 42 → **0** | 0 → 0 | 65.00% → **100.00%** | First campaign. All 42 survivors killed, and the triage found a **real replay bug**: the "nothing to bill" early return ran before replay detection, so a retry after the webhook projected the new quantity lost the completed operation and its stored `prorationBehavior`, and reused a request id with a different quantity without the hash conflict. Fixed by a read-only `lookupBillingOperation` (same hash rule, shared with the insert path) plus `storedProration`. The fix added 13 mutants; all killed. |
| 2026-12-08 | `billing/billing.invoices.test.ts` | `.../billing/billing.invoices.ts` | 104 | 85 → **104** | 13 → **0** | 6 → **0** | 81.73% → **100.00%** | First campaign. All 13 survivors killed and the 6 uncovered mutants covered: the optional Stripe expansions, the ledger `details` shape, the first-failure-only grace and its subscription scope, the tax-location guard, and the issue `dedupeKey`/`severity`/`source`. |
| 2026-12-08 | `billing/billing.state.test.ts` | `.../billing/billing.state.ts` | 145 | 121 → **143** | 24 → **2** | 0 → 0 | 83.45% → **98.62%** | First campaign. One table-driven case over the 7×6 state cross-product (an independently written copy of section 5 of the plan) kills the 21 `ALLOWED_TRANSITIONS` string members plus the emptied `SUSPENDED` set; a `paused` + future-`graceEndsAt` case kills the `past_due` ordering mutant. Equivalent: `previousStatus != null` (`Set.has(null)` is already false) and the `NO_SUBSCRIPTION` self-transition (`deriveAccessState` never returns that state). |
| 2026-12-08 | `billing/billing.operations.test.ts` | `.../billing/billing.operations.ts` | 258 | 242 → **247** | 11 → 11 | 0 → 0 | 95.65% → **95.74%** | Re-run after `lookupBillingOperation` was extracted for the replay fix. The five new mutants are all killed (completed, hash-conflict and no-row paths are covered through `changeSeats`). The 11 survivors are unchanged and sit in the sanitizer (`16`, `75`, `87`, `99`, `102`, `150`); their verdicts are the 2026-11-25 section below. |
| 2026-12-09 | `billing/billing.ownership.test.ts` | `.../billing/billing.ownership.ts` | 64 | 64 | 0 | 0 | 100.00% | First campaign: 64/64. Pins the ownership key derived from a Stripe object and from a webhook payload, including the shapes that must resolve to the same key so a subscription is not re-parented. |
| 2026-12-09 | `billing/billing.subscriptions.test.ts` | `.../billing/billing.subscriptions.ts` | 324 | 156 → **315** | 138 → **9** | 30 → **0** | 48.15% → **97.22%** | First campaign, and the weakest money module before it. 30 no-coverage decisions were unasserted by **every** colocated file, not just this one: a null entitlement state → `NO_SUBSCRIPTION`, an unknown stored state → `REVIEW`, `CUSTOMER_MAPPING_MISSING`, the `active || trialing` activation guard (with the negative: a paid invoice alone must not set `activatedAt`), the sticky-revival review, TEAM preservation, and each of the seven per-limit `planStale` comparisons. The 9 classified are the `planChanged`/`planStale` cluster (forcing either writes limit values that already equal the row), two `graceEndsAt` optional chains (the GRACE arm implies a non-null existing row) and `existing?.isCurrent ?? null` (null and undefined both persist as SQL NULL). |
| 2026-12-09 | `billing/billing.tax.test.ts` | `.../billing/billing.tax.ts` | 82 | 45 → **81** | 32 → **1** | 5 → **0** | 54.88% → **98.78%** | First campaign. The tax preflight decides whether a sale may start at all, so every branch was treated as money: `requiredJurisdictions()` must not return `[]` (a production empty list means zero tax collected), readiness needs both `status === "active"` **and** a head office, an empty `missing_fields` from Stripe counts as nothing missing, only active registrations are listed, `total <= 0` and a null `total_taxes` return without an issue, `requires_location_inputs` defers, and the issue row is asserted whole (`dedupeKey`/`severity`/`source`). One equivalent: the reduce flipped to subtraction yields `-sum`, and `taxAmount` is only read as `=== 0`, where sign cannot matter. Also made a pre-existing case self-contained — it silently depended on a sibling `describe`'s mock state and threw when run alone, which would have produced a false kill. |
| 2026-12-09 | `billing/billing.portal.test.ts` | `.../billing/billing.portal.ts` | 50 | 42 → **50** | 8 → **0** | 0 → 0 | 84.00% → **100.00%** | First campaign. Pins the exact `findFirst` contract (`select`/`where`) that maps a workspace to its Stripe customer, `list({ limit: 100 })`, the default-configuration preference over the first active one, and the `APP_URL` trailing-slash strip with three slashes. |
| 2026-12-09 | `core/auth/api-key-scopes.test.ts` | `.../auth/api-key-scopes.ts` | 13 | 13 | 0 | 0 | 100.00% | First campaign: 13/13. The scope check is the only thing between a `READ` key and a write endpoint, so every arm is pinned, including the wildcard and the empty-scope list. |
| 2026-12-09 | `core/auth/resolve-session.test.ts` | `.../auth/resolve-session.ts` | 26 | 20 → **24** | 6 → **2** | 0 → 0 | 76.92% → **92.31%** | First campaign. Killed: the token keeps the `Bearer ` prefix, keeps its surrounding whitespace, or is sliced with the wrong prefix length — all three are asserted by handing `verifyAndUseApiKey` an exact token (`"dxnx_valid"`) from `Bearer   dxnx_valid  `; and the cookie lookup must receive the request headers, not an empty object. The two classified are equivalent: WHATWG `Headers` trims trailing whitespace, so any value that still satisfies `startsWith("Bearer ")` has a non-whitespace character after the prefix — `token.length > 0` can never be false, and both mutants (`true`, `>= 0`) are unobservable. A test that pretended to cover the empty token was written, proved unfalsifiable, and removed. |
| 2026-12-09 | `entities/api-key/model/api-keys.utils.test.ts` | `.../model/api-keys.utils.ts` | 12 | 12 | 0 | 0 | 100.00% | First campaign: 12/12. Key formatting/masking helpers, including the prefixes that must not leak the secret. |
| 2026-12-09 | `features/admin/model/next-role.test.ts` | `.../admin/model/next-role.ts` | 7 | 7 | 0 | 0 | 100.00% | First campaign: 7/7. The role-cycle order an admin clicks through; a wrong successor silently escalates or strands a user. |
| 2026-12-09 | `engine/extractors/security-signals.test.ts` (+ `.cleanup.test.ts`) | `.../extractors/security-signals.ts` | 41 | 39 → **40** | 2 → **1** | 0 → 0 | 95.12% → **97.56%** | First campaign. The killed one is the tree lifetime: `finally { tree?.delete() }` — without it every scanned file leaks a wasm tree. A dedicated test mocks the parser boundary and asserts `delete` on both the success path and when query compilation throws. Equivalent: `spec == null` with a non-null `querySource` is unreachable — all five extensions in `SECURITY_QUERY_SPECS` exist in `SPECS`. |
| 2026-12-09 | `field-encryption/keyring.test.ts` | `.../field-encryption/keyring.ts` | 9 | 8 → **9** | 1 → **0** | 0 → 0 | 88.89% → **100.00%** | First campaign. The survivor was the remediation text: a decryption failure must name `PRISMA_FIELD_ENCRYPTION_DECRYPTION_KEYS`, otherwise the operator has no path from the error to the fix. |
| 2026-12-09 | `features/auth/model/two-factor-code.test.ts` | `.../auth/model/two-factor-code.ts` | 1 | 1 | 0 | 0 | 100.00% | First campaign: 1/1. The module is almost entirely declarative; there is nothing else to mutate, and that is fine. |
| 2026-12-09 | `field-encryption/traverse.test.ts` | `.../field-encryption/traverse.ts` | 62 | 40 → **54** | 19 → **6** | 1 → 0 | 67.74% → **90.32%** | First campaign (2 timeouts count as detected). Pins the 64-segment depth cap (`>` not `>=`), the array/null/undefined/object classification of every Prisma value kind, the root node's empty key/path, and a cyclic walk with an exact visited set plus a visit budget that throws — so a mutant that keeps doing work fails fast instead of hanging. The 6 classified are equivalents: `frame == null` is dead (the stack only holds frames and the loop guard makes an empty `pop()` unreachable), and the `undefined`/`object` guards fall through to the same `typeof` answer. Two mutants (`while (stack.length >= 0)` and an erased loop body) do no observable work at all — no callback, no host API — so only the runner's process timeout can detect them; a `pop` spy was rejected as coupling the test to the implementation. |
| 2026-12-09 | `webhooks/issue-comment-webhook-handler.test.ts` | `.../issue-comment-webhook-handler.ts` | 86 | 43 → **84** | 27 → **2** | 16 → **0** | 50.00% → **97.67%** | First campaign. All 16 no-coverage branches were unexecuted, and they are the trust boundary: the **bot guard** (our own comment must not start an analysis), a comment from a *different* App bot (must still work), a human account named like the bot (must not be treated as the bot), an empty repository set, the **CONFLICT on the mirror insert** (a duplicate delivery returns null and must not revalidate or publish), a non-duplicate insert failure (rethrows), and an unmappable mirror row (not published). Equivalent: two `?? ""` fallbacks that only feed `repoById.get(...)`; repo ids are uuidv7 keys, so neither the empty string nor any literal can match. |
| 2026-12-09 | `webhooks/review-comment-webhook-handler.test.ts` | `.../review-comment-webhook-handler.ts` | 34 | 14 → **34** | 15 → **0** | 5 → **0** | 41.18% → **100.00%** | First campaign. Bot-loop prevention (own bot ignored, another bot answered, a human with the bot's login not mistaken for it), the `created` vs `edited` guard, and the exact repository lookup (`where` by GitHub id, `select` limited to the fields the reply needs). The same behaviours are specified in `server/domain/github-mention-reply.test.ts`; they are now pinned at the module too, so a scoped campaign is meaningful. |
| 2026-12-09 | `billing/billing.catalog.test.ts` | `.../billing/billing.catalog.ts` | 55 | 27 → **55** | 21 → **0** | 7 → **0** | 49.09% → **100.00%** | First campaign. The catalog decides which plan a Stripe price maps to, so a wrong branch bills the wrong plan. Pins the full entitlement record per plan from the plan constants (not recomputed), the empty/whitespace price guard (via `vi.resetModules` + `doMock` of the env module, the `stripe-client.test.ts` idiom), a missing currency rejected as a catalog error instead of a `TypeError`, and the error name/messages naming the rejected price/currency/interval. |
| 2026-12-09 | `core/billing/seat-preview.test.ts` | `.../core/billing/seat-preview.ts` | 38 | 26 → **38** | 12 → **0** | 0 → 0 | 68.42% → **100.00%** | First campaign. Pins the tenant scope of the subscription lookup (`where`/`select`/`isCurrent`), the member count scoped to the workspace being previewed, and the "Stripe returned no line item" path: the charge is kept but no amount or period is reported, instead of a `TypeError`. |
| 2026-12-09 | `billing/billing.snapshot.test.ts` | `.../billing/billing.snapshot.ts` | 66 | 62 → **64** | 4 → **2** | 0 → 0 | 93.94% → **96.97%** | First campaign. Killed: an unpaid invoice whose `status_transitions` still carries `paid_at` must not become proof of payment, and a non-catalog failure must rethrow instead of being swallowed as "unknown price". The first attempt at the rethrow case was vacuous — a throwing `currency` getter fires in `fromStripeSubscription` *before* `priceKnown`'s `try`, so it threw under every mutant; switching to `recurring`, which is read only inside the `try`, made the mutant red. Equivalent: `typeof invoice === "string"` and its literal variant — on a string, `invoice.status` is already `undefined`, so the third condition returns null anyway. |
| 2026-12-10 | `billing/billing.admin.test.ts` | `.../billing/billing.admin.ts` | 205 | 143 → **202** | 62 → **3** | 0 → 0 | 69.76% → **98.54%** | First campaign. The admin money console: every read is asserted exactly (`select` fields plus `where` id / `provider` / `workspaceId`), so an issue cannot resolve against the wrong row; the note sanitizer (a 9-mutant regex cluster) is pinned with one note carrying `admin@example.com` and `http://…` and the exact redacted output — operator free text must not carry links or addresses into JSONB; `details: "stale"` proves the merge does not spread a string into `{0:"s",…}`; the Stripe retrieve keeps `{expand: ["latest_invoice"]}`; and a 50-row final page must not emit a cursor. The 3 classified are equivalents: `{...null}` and `{...{}}` produce the same object, `projected != null` implies `projection != null` inside the guard, and `page.at(-1)` cannot be undefined when `hasMore` means at least 51 rows. |
| 2026-12-10 | `engine/metrics/code-counter.test.ts` | `.../metrics/code-counter.ts` | 145 | 101 → **136** | 38 → **7** | 6 → **2** | 69.66% → **93.79%** | First campaign, table-driven: 17 cases, each with a hand-computed counter object. Pins the block-comment state machine (a blank line inside a block counts as both `empty` and `comments`; code after the closer on the same line is code again; TODO before and after the closer), the one-line `/* note */` vs `/* note */ code` split, extension normalisation (`c.ss` is not `css`), `//TODO` without a space, `x//TODO`, a marker before a string, the `^` anchor, and the SQL/CSS/Lua delimiter tables. The 7 classified are equivalents: an unreachable `blockStart` without `blockEnd` branch (dead code at 190-207), the `todo|fixme` hint being a pure optimisation, three `.trim()` calls after the line is already trimmed, and single delimiters being non-word characters. That dead block is a candidate for deletion rather than permanent no-coverage. |
| 2026-12-10 | `logic/differential-analyzer.test.ts` | `.../logic/differential-analyzer.ts` | 261 | 221 → **260** | 40 → **1** | 0 → 0 | 84.67% → **99.62%** | The 40 "queued" survivors are closed. Boundaries that actually decide the analysis set are pinned: a file with exactly 1000 changed lines stays in, exactly 300 added lines is **not** dense (`>` means strictly more), the AI dedupe key is the first 30 characters of the message (`slice(0, 30)`), and the AI phase maps CRITICAL/HIGH/MEDIUM/LOW at their exact thresholds. The near-miss worth remembering: `meanBy([])` in es-toolkit is `0/0 = NaN`, so removing the empty guard turns a zero-finding run into `riskScore: NaN`; the case asserts `toBe(0)`. One equivalent: `diffPayload.trim().length === 0` cannot differ from `.length === 0`, because the payload is either empty or contains the literal `<file_patch`. |
| 2026-12-10 | `logic/fix-generator.test.ts` | `.../logic/fix-generator.ts` | 228 | 191 → **196** | 28 → **23** | 7 → 7 | 84.65% → **86.84%** | The 5 killed are real patch-correctness decisions: a changed line whose own text ends in `+++`/`---` must still count (`startsWith`, not `endsWith`) — the existing suite caught one of these already; CRLF inside the SEARCH/REPLACE blocks must be normalised, because collapsing it makes the SEARCH match nothing and return the original file (the exact "no-op fix" bug class); and `<file  path=…>` with extra whitespace must still parse. The 22 classified are mostly **dead computation**: `FixRecommendation.diffs` and `.description` are built on every call and then dropped by `createFixFromAnalysis`, so 12 mutants can never be observed; plus one unreachable zero-diff branch (the caller filters identical content first). Two timeouts (`i--`, a promise executor that never resolves) do no observable work, so only the runner's timeout detects them. |
| 2026-12-10 | `logic/project-result-overview.test.ts` | `.../logic/project-result-overview.ts` | 215 | 144 → **146** | 29 → **27** | 26 → 26 | 74.42% → **75.35%** | Re-run after the worst-case budget test from the contracts wave. The two new kills are the clamping decisions the worst case makes reachable. The 26 no-coverage mutants remain the unreachable tail at 185-223 — every string is capped before serialization, so the worst possible output is 3216 characters against a 4096 limit, and the `architecture_style = null` / 4096 clip / `isJson` / `minimalJson` block never runs. That is a deletion (or an invariant test) decision, recorded in `STATUS.md`. |
| 2026-12-10 | `ai/llm-limiter.test.ts` | `.../ai/llm-limiter.ts` | 183 | 68 → **110** | 47 → **8** | 5 → **3** | 71.58% → **93.99%** | The limiter in front of every LLM call. 41 survivors killed around the invariants that control spend: the 230k-token sliding-window bucket and prefix, the backoff arithmetic (deterministic jitter, `reset−now` clamp, the exact 3599 ms of silence then `"Backing off for 4s..."`), per-request correlation ids, the admission log only on a retry, the 429 paths (status/statusCode/message, `Retry-After` seconds and HTTP dates, a callable headers carrier, a callable error object), and the "never admitted after 14 denials" rejection. **Real bug fixed:** a task rejecting with `null` hit `err.status` and surfaced `TypeError: Cannot read properties of null` instead of rethrowing the rejection — `(error ?? {})` now classifies without dereferencing. Rejected as not reproducible: the reported NaN backoff — `parseGoogleRetryAfter` already returns `null` for an unparseable capture, so `null ?? 15_000` holds. The 62 timeouts are timer-based and count as detected; not chased. |
| 2026-12-10 | `logic/section-graph-linker.test.ts` | `.../logic/section-graph-linker.ts` | 178 | 150 → **156** | 17 → **21** | 0 → 0 | 89.88% → 88.20% | **Real bug fixed:** the file/path capture `[^\s"'>]+` swallowed the sentence punctuation that follows a mention, so `"See the file src/app.ts."` never linked to the node `src/app.ts` (same for `,` and `)`). Trailing `[.,;:!?)\]]` is now stripped before comparison, and the case includes two marks in a row so a single-character strip fails. MSI percentage fell only because the fix added ten mutants to the denominator: absolute kills rose 150 → 156 and every remaining survivor is one of the previously classified equivalents (heading/word-split quantifiers, `["']?` → `[^"']?`, the three `graphNodeIds: []` re-mappings, the two word-overlap early returns). |
| 2026-12-10 | `logic/graph-navigator.test.ts` | `.../logic/graph-navigator.ts` | 445 | 424 | 19 | 2 | 95.28% | Re-run after the 12-06 scoring pass. All 19 survivors were re-examined and are inert: the fallback group label `makeStructureNodeId("", …)` resolves to the same string stored as the node label, `[0]?.node ?? null` already covers the empty list, `buildBreadcrumbs("")` emits the identical `file:` crumb, the children comparator only differs for a same-type pair, and `canDrillDeeper || file` is already true for every limited child. The 2 no-coverage are unreachable (`groupMap` keys). |
| 2026-12-11 | `server/utils/optimizers.test.ts` | `server/utils/optimizers.ts` | 236 | 139 → **215** | 73 → **20** | 23 → 0 | 59.32% → **91.53%** | The largest remaining gap, and it decides what code is sent to the LLM. **Five earlier "equivalent" verdicts were overturned by applying the mutations instead of reasoning about them:** the body node types are reachable through `.py` (`block`), `.c` (`compound_statement`), `.rb` (`do_block`) and `.swift` (`function_body`); removing the optional chaining at 147-148 is load-bearing when `getRuntime` rejects or a 5 MB input yields a null tree; the `Date`/`RegExp` guards change the output for a `Date` carrying a `text` field and for a null-prototype object with `text` (8 mutants); and `isAiTextLike(...)` → `true` is observable on the same inputs. Also killed: the licence-header regex with a multiline block after code, the truncation markers (exact output, 19 mutants), and the IP regex corpus (`255/241/123`). The 20 classified are structural: an unknown extension / null tree falls into the same `catch` fallback, log payloads, `child(childCount)` returning null, the redundant second OR operand at `:63` (all six extensions already come from `TREE_SITTER_SUPPORTED_EXTENSIONS`), and the `finally` cleanup which does not change the returned string. |
| 2026-12-11 | `ai/writer-tasks.test.ts` | `.../ai/writer-tasks.ts` | 191 | 158 → **184** | 27 → **6** | 6 → 1 | 82.72% → **96.34%** | Pins what the writer stage produces: the architecture result carrying `name: "architecture"`, commit first-line/author trimming plus the bare-`\n` body strip, PR label/author formatting with a two-row newline check, a PR without an author, a closed PR with empty or string labels, a missing PR/commit author, and an empty diff summary when `files` is absent. The 6 classified are log payloads/text plus an unreachable `?? ""` at `:244` (`split()` always yields one element). |
| 2026-12-11 | `ai/writer-runner.test.ts` | `.../ai/writer-runner.ts` | 29 | 15 | 7 | 0 | 75.86% | Re-run. Zero new kills is the correct outcome: all 7 survivors are log payloads/text, or `clearTimeout` on a promise that is already settled (a later `reject` is ignored), so no observable result changes. The 7 timeouts are counted as detected and were not chased with wall-clock assertions. |
| 2026-12-11 | `analysis.utils.test.ts` | `.../analysis.utils.ts` | 452 | 330 → **437** | 111 → **14** | 10 → 0 | 73.23% → **96.90%** | The largest gap in the analysis modules, closed table-first: 15 minification boundary rows, 6 signal-count rows, 7 exact prompt-guidance strings, 3 exact `buildContextSection` renders, 4 scoring rows, 2 dedupe rows, 1 exact markdown render and 1 node-strong qualifier row. The 14 classified are guards already implied by their surroundings — max-tracking on equal lengths, `charCodeAt(sliceSize)` being `NaN` because `sampleSlice.length === sliceSize`, six `?.join` inside `(x ?? []).length > 0`, an empty-haystack early return that the loop also returns 0 from, and four es-toolkit `order` values that are all "not `asc`" and therefore descending. Worth knowing: `isProbablyMinifiedContent` trims before measuring, so trailing padding can push the raw length over 2000 while the trimmed sample stays under — the test pins that boundary rather than calling it a bug. |
| 2026-12-11 | `engine/core/evidence-derived.test.ts` | `.../core/evidence-derived.ts` | 215 | 151 → **209** | 62 → **6** | 2 → 0 | 70.23% → **97.21%** | Pins every entrypoint decision: primary-contour hint kept vs downgraded, `inbound ≠ 0` blocking, a barrel never primary, the API-surface/hint combinations (0/0, 0/hints, >0/0), bootstrap 74 vs top-level 86, dedupe later-higher and equal-confidence ties, the `index` rules (0 exports, inbound > 0, non-primary path, `.ts.map`, `.cjs` accepted), infra secondary entrypoints and tooling with inbound > 0. Also the hotspot comparators (two asymmetric rows pinning each side), the architecture-relevant filter, an absent-graph module yielding 0 outbound, category ties independent of first-seen order, and config dedupe sorting. The classified are four `* 1` multipliers (the constant is 1 and `x / 1 === x` for `±Infinity`, `-0` and `NaN` too) and `"desc"` → `""` (es-toolkit only branches on `"asc"`). |
| 2026-12-11 | `engine/core/evidence-support.test.ts` | `.../core/evidence-support.ts` | 105 | 97 → **104** | 4 → 0 | 4 → **1** | 92.38% → **99.05%** | Closed the whole route-inventory filter: a route from a test file is not an endpoint (`isPrimaryApiSurface`), an rpc route carrying a method is not counted as http, a second file sharing a base name keeps both lookups, and a path with no basename is not bucketed under `""`. The one remaining no-coverage mutant is `method: route.method ?? "GET"` — the filter above guarantees a non-null method, so the fallback is unreachable. |
| 2026-12-11 | `analysis.mapper.test.ts` | `.../analysis.mapper.ts` | 309 | 268 → **304** | 40 → **4** | 0 → 0 | 87.06% → **98.71%** | The DTO the customer reads. Exact expected objects, not partial matches: findings-to-node scoping, group marker defaults (10 mutants), zone api/risk markers, cache key/tags with the `unknown` fallback, intensity, top-level scope, `selectPrimaryFile` scoring and tie-break (9), `analysisRef`, and the `scores`/`signals` objects. The 4 classified are unreachable: `files` is only built by pushing into a per-node group, a null `zoneId` group is always dropped by `zoneNodeById.get(null)`, and `i <= changedFiles.length` reads `undefined` that the existing `file == null` guard continues past. |
| 2026-12-11 | `engine/core/fact-collector.test.ts` | `.../core/fact-collector.ts` | 475 | 360 → **422** | 115 → **53** | 0 → 0 | 75.79% → **88.84%** | First campaign. Killed the manifest gating and parsing boundaries by hand-built fixture: handler-name gating (package/composer/pom/csproj/requirements/go.mod/cargo/pubspec), all-handlers-run, composer `require-dev`/null section, cargo anchor/`=`/quotes, commented requirements, go.mod anchor/whitespace/version gap, csproj missing `Include`/empty item group, maven half coordinates, peerDependencies, package confidence, strongest-confidence-wins, and the policy facts (Kubernetes 3-way OR, 1C `.bsl`/`.os`, empty OpenAPI `sourceFiles`). The 53 classified are parser-shaped: `fast-xml-parser` returns `{}` for every non-XML input so the object guards always pass, `addFact` tie re-adds the identical object, package.json's `dependencies`/`devDependencies` are re-read at a higher confidence, and the lockfile names match no catalog alias (see the finding below). |
| 2026-12-11 | `engine/core/graph.test.ts` | `.../core/graph.ts` | 206 | 180 → **186** | 26 → **20** | 0 → 0 | 87.38% → **90.29%** | Pins relative-import trimming, the default alias-rule fallthrough, an empty base-name bucket returning `null`, `//` after `}` in alias parsing (a `$1`→`""` mutant deletes the brace and breaks the JSON), and a target-only node named `S` beside a real cycle (a duplicate-edge throw). The 20 classified are inert: an empty rule list returns `null` either way, `normalize(join(...))` collapses slash runs, one-match `.find` returns the same element, map keys are unique so `hasEdge` is always false, and nodes without a `graphMap` entry have no outgoing edges so no cycle can use them. |
| 2026-12-11 | `ai/safety-context.test.ts` | `.../ai/safety-context.ts` | 158 | 134 → **145** | 20 → **13** | 4 → 0 | 84.81% → **91.77%** | Pins the model-facing safety contract: the default constructor and global factory still filter (`jailbreak`/`bypass` throw), the default escape context is `xml-text`, an unknown context returns raw data, truncation is exact, multi-space `prompt   injection` and `SYSTEM  PROMPT` are caught, and the warn payload carries `{msg, pattern}`. The 13 classified are the write-only `strategies` map (see below), a field initialiser overwritten by the constructor, and `includes("")` being always true. |
| 2026-12-11 | `logic/semantics.test.ts` | `.../logic/semantics.ts` | 511 | 482 | 18 | 11 | 94.32% | First campaign, and the remaining 29 are **unreachable by design**, not a test gap: `getStructureSeedScore` awards `+5` for `entrypoint`, `+4` for `api`, `+4` for `hotspot||finding` and `+3` for `fact||onboarding`, but its only caller (`shouldKeepStructurePath`, line 321) returns `true` before that for any of those signals. The 11 bodies are `NoCoverage` and the 18 guards are `signals.has("")`-equivalents, which is why no test can distinguish them. Deletion candidate: those four blocks are dead. |
| 2026-12-12 | `ai/prompts-refactored.test.ts` | `.../ai/prompts-refactored.ts` | 222 | 55 → **150** | 167 → **72** | 0 → 0 | 24.77% → **67.57%** | The one module where asserting the whole text would be wrong. 95 mutants are **contract fragments** and are pinned: JSON keys and required output shape (`modules`, `overview`, `key_decisions`, `complexity_index` 1-100, `publicExports`, `language_breakdown`, `responsibility`/`dependencies`/`external_integrations`), XML input channels (`<architect_digest>`, `<user_instructions status="SAFE">`, `<pull_requests>`, `<file path=…>`), parsed output headings (`# Public Interface & Contracts`, `## [Version_Number] - YYYY-MM-DD`), the `<<<<<<< SEARCH` / `=======` / `>>>>>>> REPLACE` sequence, the `</finding>\n<finding` join separators, `NodeID[`, the `[[path]]` traceability notation, `# UNSAFE TRIGGERS` / `# SAFE TRIGGERS` (line-anchored — the old bare `"SAFE TRIGGERS"` check was a substring of `"UNSAFE TRIGGERS"`, which is why it survived), the default English output rule, and the strict-mode injection filter. The 70 classified are prose whose wording cannot change a parsed result, listed per template in the wave comment; 2 more are equivalent (`forRole("architect", "English")` — the language argument is never consumed, so the prompt is byte-identical). |
| 2026-12-12 | `engine/core/project-policy.test.ts` | `.../core/project-policy.ts` | 593 | 549 → **555** | 39 → **33** | 5 → 5 | 92.58% → **93.59%** | Killed the six decisions where a wrong answer is expensive: `getGroupLabel("/a")` must not be empty, `isBroadGenericGroupPath("custom")` must be false while `src/apple` is true, and the `$` anchors in `isLikelyBarrelFile` and `isPrimaryEntrypoint` stop `main.ts/nested.ts` from being read as an entrypoint. The 33 classified are subsumed guards: `hasPrefix` is covered by segment membership, the polyglot-hint check is redundant because every such path is already config, and the single-segment `src` branch is unreachable behind an earlier return. |
| 2026-12-12 | `shared/lib/hooks/use-resizable.test.ts` | `.../hooks/use-resizable.ts` | 174 | 140 → **165** | 28 → **8** | 6 → 1 | 80.46% → **94.83%** | Pins the hook's observable contract: plain-panel `setWidth`, the SSR snapshot, cancelling a pending frame and detaching listeners on unmount, `localStorage["undefined"]` for an unnamed panel, out-of-band storage, the latest `onDragEnd`, a changed `cssVar`, the drag-start write, and a right-anchored `ArrowRight`. The 8 classified are dedupe-only: a redundant rAF schedule reads the latest `pointerXRef` anyway, `cancelAnimationFrame(null)` is a no-op, and the body-cursor restore also happens in the effect cleanup. |
| 2026-12-12 | `analysis/tasks/handle-task-error.test.ts` | `.../tasks/handle-task-error.ts` | 15 | 15 | 0 | 0 | 100.00% | First campaign: 15/15. Nothing to triage. |
| 2026-12-12 | `billing/billing.checkout.test.ts` | `.../billing/billing.checkout.ts` | 214 | 198 → **205** | 8 → **9** | 0 | 96.12% → **95.79%** | Re-run after the cleanup fix. The placeholder delete failure now marks the row `externalStatus: "failed"` (the `["complete","open","pending"]` guard ignores it) and logs a warning if even that fails, so a crashed request cannot block the next attempt for the TTL. One new survivor was real and is now killed: the placeholder must be **created** as `"pending"`, because that is what the concurrent-tab guard looks for — a test asserts the create args. The 9 classified are the `kind` ternary (only read as `=== "open"`), `.catch(() => null)`, the `customerId` initialiser, and the new cleanup warn text. |
| 2026-12-12 | `billing/billing.admin.test.ts` | `.../billing/billing.admin.ts` | 216 | 202 → **213** | 3 | 98.54% → **98.61%** | Re-run after the half-identified fix. A `SUBSCRIPTION_REVIEW` issue carrying only one of `externalObjectId`/`workspaceId` now rejects with `PRECONDITION_FAILED` / `BILLING_SUBSCRIPTION_UNREADABLE` instead of reporting `{resolved: true}` while nothing was recomputed. Both former tests that pinned the old behaviour were rewritten; the both-null case still resolves, because it was never actionable. |
| 2026-12-12 | `logic/fix-generator.test.ts` | `.../logic/fix-generator.ts` | 231 | 196 → **199** | 23 | 7 | 86.84% → **87.01%** | Re-run after the CRLF fix. `applySearchReplace` remembers whether the original used CRLF and restores it on the way out, so a one-line fix to a CRLF file no longer rewrites every line; matching still runs on normalised LF. The remaining 23 survivors are still the dead `FixRecommendation.diffs`/`.description` computation the caller drops. |
| 2026-12-12 | `engine/core/fact-collector.test.ts` | `.../core/fact-collector.ts` | 457 | 422 → **417** | 53 → **40** | 0 | 88.84% → **91.25%** | Re-run after deleting the dead lockfile handler. It matched `package-lock.json` / `pnpm-lock.yaml` / `yarn.lock` and passed the basename as a framework token, but `FRAMEWORK_CATALOG` has no alias containing `lock`, so it could only ever yield zero facts (and a lockfile basename cannot identify a framework). The 18 mutants it owned are gone, which is why the killed count fell and the score rose. |
| 2026-12-12 | `ai/safety-context.test.ts` | `.../ai/safety-context.ts` | 146 | 145 → **144** | 13 → **2** | 84.81% → **98.63%** | Re-run after deleting the write-only strategy registry (`strategies`, `registerStrategy`, `setupDefaultStrategies`). Nothing read the map, so `registerStrategy` promised an effect it never had; the mutants it owned were unkillable by construction. |
| 2026-12-12 | `logic/semantics.test.ts` | `.../logic/semantics.ts` | 479 | 482 → **475** | 18 → **4** | 94.32% → **99.16%** | Re-run after deleting the five dead signal blocks in `getStructureSeedScore`. Its only caller returns before the seed score for every strong signal and for config files, so `+5`/`+4`/`+4`/`+3`/`+1` could never run — that is why 29 mutants were unkillable before. |
| 2026-12-12 | `server/utils/optimizers.test.ts` | `server/utils/optimizers.ts` | 228 | 215 → **214** | 20 → **13** | 91.53% → **94.30%** | Re-run after deleting the redundant second OR operand (`[".cts", ".js", ".jsx", ".mts", ".ts", ".tsx"]`) — every extension in it already comes from `TREE_SITTER_SUPPORTED_EXTENSIONS`. |










### `context-manager.ts` survivor verdicts (2026-11-24)

Killed: `221:7 ConditionalExpression` — `stage === "writer_contributing"` mutated to `true`.
Killed by `labels an api router in a tooling directory by its api role in the writer_api stage`;
under the mutation that case is the only red test. The earlier fixture (`scripts/build.ts` in
`writer_contributing`) could not kill it because both operands are true there.

| mutant | verdict | evidence |
| --- | --- | --- |
| `85:38 BlockStatement` `isExampleLike` body → `{}` | equivalent (dead code) | Both consumers OR the helper with `ProjectPolicy.isDocsFile` (`context-manager.ts:126`, `:201`), and every path the regex matches is already a docs path: `PATH_PATTERNS.DOCS` covers `examples/`, `samples/` (`patterns.ts:85`), `example/`, `sample/` (`:86-87`), and `isDocsFile` lowercases first (`path-classify/index.ts:61-63`). Measured: 10/10 example-like paths (nested, root, upper case) returned true from `isDocsFile`. The operand can never decide the result. |
| `86:10 Regex` `(^\|\/)` → `(\/)` | equivalent | Same subsumption: the mutant can only narrow the match set, and every match it drops is docs anyway. |
| `93:7 ConditionalExpression` `dir !== "."` → `false` | equivalent | `PROJECT_POLICY_RULES.manifests.rootFiles` (`project-policy-rules.ts:176-189`) holds bare filenames only — no entry contains `/` — so a nested path can never be `includes`-equal to one and the fallthrough returns the same `false`. |
| `93:20 BlockStatement` guard body → `{}` | equivalent | Same data argument: control falls through to the identical `includes` check. |
| `116:7 ConditionalExpression` inner `isSensitive` → `false` | equivalent (defence in depth) | `buildStageContextPack` drops sensitive paths at `context-manager.ts:256` before calling `stageAllowsFile` at `:261` with the same `lowerPath`; the predicate is pure (`path-classify/index.ts:112-118`) and `stageAllowsFile` is module-private with that one call site. |
| `116:44 BlockStatement` (no coverage) | unreachable | Same branch; Stryker finds 0 covering tests, and no public input can survive `:256` and then satisfy `isSensitive` at `:116`. |
| `117:12 BooleanLiteral` `return false` → `true` (no coverage) | unreachable | Same branch, same reason. |
| `243:20 ArrayDeclaration` `[]` → `["Stryker was here"]` | equivalent | The sentinel can only change `preferredSet.has(file.path)` (`:254`) for a file literally named `Stryker was here`; every fixture and caller path is a repo-relative path. |
| `253:25 MethodExpression` `toLowerCase` → `toUpperCase` | equivalent | Every consumer normalises case itself: `path-classify/index.ts:32` (all `pathClassify` predicates), `project-policy.ts:174` and `:544`, `context-manager.ts:86` (`i` flag), `:90-98`, `:103`, `score.ts:40`. |
| `287:19 MethodExpression` `.trim()` → identity | equivalent | `CodeOptimizer.optimize` returns `this.basicClean(processed)` (`optimizers.ts:70`), and `basicClean` trims (`optimizers.ts:37-44`), so `cleanedContent` is already trimmed. |
| `326:43 MethodExpression` `toLowerCase` → `toUpperCase` | equivalent | `buildSelectionReason` only forwards to case-insensitive predicates: `isRootManifest` (`context-manager.ts:90-98`), `ProjectPolicy.isConfigFile`/`isToolingFile`/`isApiPath` (`path-classify/index.ts:32`) and `getCategories` (`project-policy.ts:174`). |

### `route.ts` survivor verdicts (2026-11-24)

Killed after strengthening (first run 86.51% MSI, 11 survived / 6 no-coverage): the `?? ""` signature
fallback (new empty-header case drives `verify` from its own second argument), the non-P2002
`Prisma` error branch (one case covers the six previously no-coverage mutants and pins the
`instanceof && code === "P2002"` narrowing plus the unexpected-error log), the five-minute boundary
(`>` → `>=`, fake clock at exactly 300 s), the `status === "PROCESSING"` guard (a fresh `FAILED` row
must be reprocessed), and the `new Webhooks({ secret })` constructor argument.

| mutant | verdict | evidence |
| --- | --- | --- |
| `77:13 StringLiteral` `method: "webhook"` → `""` | unasserted diagnostic | The field lives only in the request store, which `appLogger` merges into log metadata; the suite mocks the logger and asserts only the error line (`Unhandled API error in webhooks/github`). It cannot change the response, the delivery rows or dispatch. |
| `78:11 StringLiteral` `path: "/api/webhooks/github"` → `""` | unasserted diagnostic | Same store field and same reason; no public-interface observation exists without mocking `buildRequestStore` itself. |

### `sync-repo-metadata.ts` survivor verdicts (2026-11-24)

Killed after strengthening: `11:35` `visibility === "public"` (StringLiteral and the `ConditionalExpression`
that drops it) — a new case pins that an explicit `public` visibility wins over `private: true`. GitHub
never sends that pair, but the operands are independent fields, so the OR is real behaviour.

| mutant | verdict | evidence |
| --- | --- | --- |
| `13:16 ConditionalExpression` `repository.visibility === "internal"` → `true` | equivalent | `repoVisibility` starts as `Visibility.PRIVATE` (`:10`), and every path into this branch assigns `PRIVATE` again (`:14`). Making the condition always true changes nothing. |
| `13:16 ConditionalExpression` → `false` | equivalent | Same argument: skipping the branch leaves the initial `PRIVATE` (`:10`) in place. |
| `13:16 EqualityOperator` → `!==` | equivalent | The branch only runs when line 11 fell through, i.e. `visibility` is not `public` and `private` is truthy; it still writes `PRIVATE` whatever the comparison says. |
| `13:42 StringLiteral` `"internal"` → `""` | equivalent | No string value makes the assignment differ from the `PRIVATE` default. |
| `13:54 BlockStatement` → `{}` | equivalent | Emptying the block removes an assignment of the value already in `repoVisibility`. |

The whole `else if` is dead: `visibility` is `"public" | "private" | "internal"`, and on the only
non-public path (`private` truthy) the initial value is already `PRIVATE`, so deleting `:13-15` cannot
change the value written to the column.

### `pr-webhook-handler.ts` survivor verdicts (2026-11-24)

Killed after strengthening: the repo lookup contract (`select: { id, workspaceId }`, `where: { githubId }`), the `"prReviews"` feature name, `ready_for_review` in both the skip condition and the allowed list, `reopened` in the allowed list, the `quotaReserved` guard when the reservation itself fails, and the release `.catch` log (3 no-coverage mutants). Two cases were added beyond the required twelve: `does not re-analyze a ready-for-review PR that already has an analysis` and `starts an analysis when a PR is reopened`.

| mutant | verdict | evidence |
| --- | --- | --- |
| 20 `ObjectLiteral`/`StringLiteral` mutants on `appLogger.debug/info/warn` payloads (L22/23, 32/33, 43/44, 59/60, 81/83, 139/141, 148 ×2, 155 ×2, 159/161, 173/175) | deliberately unasserted diagnostics | The suite treats the logger as a no-op input and asserts only the `error` path (`pr_webhook_error`, `PR analysis quota release failed`). Log text is not the handler's contract; pinning every field would make copy edits break tests without a behaviour change. |
| `34:17 OptionalChaining` `entitlement?.planCode` → `entitlement.planCode` | equivalent | Real `analysisGate(null)` returns `{ allowed: false }` (`core/entitlements.ts:102-104`), and the handler returns at `pr-webhook-handler.ts:21-29` before this log. The line only runs with a non-null entitlement. |
| `138:7 OptionalChaining` `pull_request.user?.type` → `pull_request.user.type` | unreachable (defensive) | GitHub's `pull_request` payload always carries `user`; the optional chain is a guard, not a code path the webhook can produce. |
| `172:7 ConditionalExpression` `repos.length === 0` → `false` and `172:27 BlockStatement` → `{}` | equivalent | With an empty `repos`, both the guard and the skipped branch end in `Promise.allSettled([])`, which does nothing; only the `pr_webhook_repo_not_found` log differs. |
| `196:17 OptionalChaining` `repos[index]?.id` → `repos[index].id` | equivalent | `index` comes from `settled.forEach` over the same array, so the element always exists; `?.` is defensive only. |

### `verify-api-key.ts` survivor verdicts (2026-11-25)

Killed after strengthening (first run 56.63% MSI, 30 survived / 6 no-coverage): all 20 `select` booleans
(exact projection object instead of key list), the grace-window and expiry boundaries (fake clock at the
exact instant: `revokedAfter === now`, `expiresAt === now`), the last-used refresh boundary
(`now - lastUsed === 1 h` must not write), a missing row, a future expiry, an open grace window, a revoked
key without a grace window, and both retirement-failure catches (update rejects → error logged with the
message, promise still resolves `null`).

| mutant | verdict | evidence |
| --- | --- | --- |
| `25:7 ConditionalExpression` `!validateApiKeyChecksum(token)` → `false` and `25:39 BlockStatement` → `{}` | equivalent | `extractPayloadFromKey` re-runs the same checksum (`hash.ts:57-59`) and returns `null` for every token the CPU guard rejects, so line `30` returns the same `null` — only the wasted HMAC differs. |
| `30:7 ConditionalExpression` `payload == null` → `false` | equivalent (unreachable) | `extractPayloadFromKey` returns either `null` or `apiKey.slice(2, 34)` (`hash.ts:61`) of a 45-character key, so after `hash.ts:31-54` accepted the token the payload is never `null`; the branch cannot be taken. |
| `30:24 BlockStatement` (no coverage) | unreachable | Same reason: no input reaches the `return null` inside that branch, which is why Stryker finds 0 covering tests. |

### `api-key.service.ts` survivor verdicts (2026-11-25)

Killed after strengthening (first run 69.77% MSI, 26 survived / 26 no-coverage): the 11 `API_KEY_SELECT`
booleans (exact projection object), explicit `expiresAt` on create, the `P2002`-mapped conflict copy on
both the `hashedKey` target and the generic fallback, revoke/update `where` objects, the rotate prefix
slice, the rotate missing-row and retired-key `NOT_FOUND` message, touch/update zero-row and rejected
`P2025` paths, and explicit scopes on update.

| mutant | verdict | evidence |
| --- | --- | --- |
| `87:9 ConditionalExpression` `payload == null` → `false`, `87:26 BlockStatement` (no coverage), `88:26 ObjectLiteral`, `89:15 StringLiteral`, `91:24 StringLiteral` | unreachable (defensive) | `create` hashes the output of `generateApiKey()` (`api-key.service.ts:83-85`), which is `` `${prefix}${randomBytes(24).toString("base64url")}${checksum}` `` with a valid HMAC checksum (`hash.ts:25-29`); `validateApiKeyChecksum` therefore always accepts it and `extractPayloadFromKey` returns the 32-character payload (`hash.ts:57-61`). Only a mocked/hostile `hash` module could make `payload` null. |
| `191:11 ConditionalExpression` `payload == null` → `false`, `191:28 BlockStatement` (no coverage), `192:28 ObjectLiteral`, `193:17 StringLiteral`, `195:26 StringLiteral` | unreachable (defensive) | Same invariant inside `rotate`: `fullKey` comes from `generateApiKey()` (`:188`) and `extractPayloadFromKey` is called on that output (`:189`). |

### `billing.operations.ts` survivor verdicts (2026-11-25)

Killed after strengthening (first run 59.68% MSI, 61 survived / 41 no-coverage): every `canonicalJson`
type branch (SHA-256 literals for null/undefined/string/boolean/number/NaN/bigint/Date/array/nested object),
every `sanitizeBillingResult` branch (scalars, NaN, bigint, Date, arrays, the depth limit at exactly 6 and
7 levels, URL redaction under a non-sensitive key, undotted `a@b` not treated as an email), the `STARTED`
insert args and projection, non-P2002/non-Prisma insert failures, the missing-race-row rethrow, `DbNull`
for an empty result, all four `errorCodeFor` paths, the 64-character error-code slice, and the double-failure
catch (original error kept, failure write attempted once).

| mutant | verdict | evidence |
| --- | --- | --- |
| `75:7 ConditionalExpression` `typeof value === "string"` → `false`, `75:24 StringLiteral` `"string"` → `""`, `75:34 BlockStatement` → `{}` | equivalent | The fallback at `:108` is `JSON.stringify(String(value))`, which produces the same bytes as `JSON.stringify(value)` (`:76`) for every string. |
| `87:7 ConditionalExpression` `typeof value === "bigint"` → `false`, `87:24 StringLiteral` `"bigint"` → `""`, `87:34 BlockStatement` → `{}` | equivalent | The same fallback stringifies a bigint through `String(value)` first, so `10n` still canonicalises to `"10"`; the branch only avoids a `JSON.stringify(BigInt)` throw, which the fallback never reaches. |
| `99:7 ConditionalExpression` `typeof value === "object"` → `true` | unreachable | Only `function`/`symbol` reach this test; both callers pass `requestBody` assembled as plain JSON data (`billing.checkout.ts:121-126` sends `{ quantity }`, `billing.plan-changes.ts:175` the plan-change fields), and the value crosses tRPC/JSON boundaries where neither type exists. |
| `150:7 ConditionalExpression` `typeof value === "object"` → `true` | unreachable | Same argument for `sanitizeBillingValue`: every other type is handled above, so only `function`/`symbol` would change path, and operation results come from Stripe SDK objects and plain data. |
| `102:35 EqualityOperator` `<` → `<=` | equivalent | `Object.entries` keys are unique, so the comparator never receives two equal strings and `<`/`<=` order identically. |
| `16:23 Regex` `/[^\s@]@[^\s@]+\.[^\s@]+/` (local part `+` dropped) | equivalent | Unanchored: for any dotted address the character before `@` (at least one exists) satisfies the single-character local part, so match existence is unchanged. |
| `16:23 Regex` `/[^\s@]+@[^\s@]+\.[^\s@]/` (final `+` dropped) | equivalent | The trailing class only needs one character after the dot; a dotted address always has at least one, and a longer TLD still matches its first character. |

### `billing.ledger.ts` survivor verdicts (2026-11-25)

No survivors. First run 62.50% MSI (10 killed / 6 survived / 0 no-coverage): the five optional
`?? null` / `Prisma.DbNull` defaults and `skipDuplicates: true` were unasserted. Two cases closed all
six — one asserts the whole row written for an input with no optional links (`null` links,
`Prisma.DbNull` by identity, `skipDuplicates: true`), the other pins that provided links and details
are forwarded unchanged.

### `billing.events.ts` survivor verdicts (2026-11-25)

First run 47.59% MSI (148 killed / 115 survived / 48 no-coverage). Killed after strengthening: every
`parseStoredEvent` guard together with the message it reports, the `PROCESSING`/`PROCESSED` update
arguments and projections, the unowned path (entitlement upsert, issue row, alert, subscription
lookup), the skipped subscription lookup for non-subscription unknowns, checkout expiry and
status fallback, the invoice-paid ledger row plus its pre-transaction subscription read, the grace
window (event creation time, and the processing-time fallback when `created` is absent), risk-object
dispatch via early-fraud-warning, dead-letter issue/metrics/alert plus the 500-character slice and
non-Error fallback, and the sweep's exact 15/30-minute thresholds, projection, `take: 50` and
no-warning path.

| mutant | verdict | evidence |
| --- | --- | --- |
| `35:81` (function body → `{}`), `36:7` (`value == null` → `true`), `40:10` ×3, `40:27` (no coverage) | equivalent (dead fallback) | `idOf` is only called at `billing.events.ts:183` as the fallback to `ownership.customerId`. For a checkout session `resolveOwnership` sets `ownership.customerId` to `idOf(canonical.session.customer)` (`billing.resolver.ts:114-115`, `:193-199`), so the fallback only runs when both are null; `null ?? undefined` and `null ?? null` both reach `?? ""`. The string branch at `:40` is never executed, which is why Stryker finds no covering test. |
| `133:19 ObjectLiteral` + `136:10 StringLiteral` | unasserted diagnostic | `stripe_event_unowned_object` error log. The alert and the `UNOWNED_STRIPE_OBJECT` issue row are asserted; log field copy is not the handler's contract. |
| `183:27 LogicalOperator` `??` → `&&` | equivalent | Both operands are the same value on every reachable path (`billing.resolver.ts:193-199`), and `a && a` ≡ `a ?? a` for null, undefined and a string alike. |
| `261:16 ConditionalExpression → true`, `261:16 LogicalOperator` `&&` → `\|\|`, `261:43 ConditionalExpression → true` | equivalent | `resolveRiskLinks` returns an object on every path (`billing.risk.ts:71-115`), so `riskLinks != null` is always true; every non-risk canonical kind is an explicit no-op case in `applyRiskEvent` (`billing.risk.ts:278-283`), so forcing the guard true changes nothing. |
| `273:18`/`273:41`, `305:19`/`305:42` | unasserted diagnostic | `stripe_event_processed` info and `stripe_event_dead_letter` error payloads. The db writes, metrics and alerts the two functions produce are asserted instead. |

### `user.service.ts` survivor verdicts (2026-11-25)

First run 41.41% MSI (94 killed / 47 survived / 86 no-coverage). Killed after strengthening: retry
classification (P2002 and plain errors rethrown once without sleeping, three write conflicts end in
the `BAD_REQUEST` retry advice, jitter pinned to 25 ms with `Math.random() = 0.5`), the missing
`$transaction` client, the compound-key read/delete of `disconnectAccount`, unlinked provider,
unverified-email and missing-user-row decisions, `deleteAccount` (projection, workspace ids passed to
the seat sync, avatar blob deletion, blob-failure tolerance, unknown user), the `select` projections
of the session queries, plus the previously untested `getLinkedAccounts`, `getMe`, `removeAvatar` and
`updateUser`.

| mutant | verdict | evidence |
| --- | --- | --- |
| `86:7 ConditionalExpression → false`, `86:32 BlockStatement → {}` | equivalent at the API boundary | With the guard removed `db.$transaction` is undefined → `TypeError` inside the `try` → `isWriteConflict` false → `handlePrismaError` maps an unknown failure to a TRPCError `INTERNAL_SERVER_ERROR` (`handle-error.ts:17-27`). The caller observes the same code; only the message differs. |
| `89:16 StringLiteral` (guard message → `""`) | unasserted internal message | The guard's message is the only remaining difference and is never user-visible. |
| `144:14`, `280:14` (`msg` → `""`) | unasserted diagnostic | The label of the avatar-deletion failure log; its `error`, `imageKey`/`keyToDelete` and `userId` fields are asserted. |

### `admin-user.service.ts` survivor verdicts (2026-11-27)

No survivors. The first run (39.11%) had 98 no-coverage mutants across the then-untested
`deleteUser`, `getDetail`, `revokeSession`, `setBanned`, `assertFreshTotp` and the not-found paths; the
second (98.22%) left four, all killed without weakening:

- `168:22` and `332:26` — two `publicMessage` strings; the TOTP and ban-expiry cases now assert the
  exact copy instead of only the code.
- `199:22` `isTargetAdmin: target.role === "ADMIN"` in `deleteUser` — killed by deleting a plain user
  when they are the only `USER` account (count = 1).
- `361:9` `target.role === "ADMIN"` in `setRole` — killed by a USER → USER no-op, which must not trip
  the last-admin guard.

### `workspace.service.ts` survivor verdicts (2026-11-27)

First run 28.35% MSI (108 killed / 67 survived / 206 no-coverage) — `acceptInvite`, `createInvite`,
`previewInvite` and `listForUser` had no unit coverage at all. Second run 85.04% (324 killed / 56
survived): the remaining gaps were unasserted callee arguments (`select`/`include`/`where` in the
invite, member and workspace reads), two error mappings accepting any error, and the owner tally in
`removeMember`. Third run 97.90% (373 killed / 8 survived / 0 no-coverage). Killed after
strengthening: the invite hash lookup and expiry boundary (`<=` at the exact instant), email binding
(mismatch and vanished user), the replay claim, existing-membership reuse, seat-sync request ids,
create-invite normalization/hash/conflict/open-link, preview validity, plan fallback to `HOBBY` and a
null entitlement, `listForUser` order, `addMember` P2002 vs P2025 vs missing client, `removeMember`
last-OWNER with a non-owner remaining, P2034 vs P2025, and the serializable transaction argument.

| mutant | verdict | evidence |
| --- | --- | --- |
| `188`/`190` at `290:7` (`ConditionalExpression → false`) and `199`/`202` at `293:9` (`→ true`) | duplicate report | Stryker emitted each node twice with identical location, replacement and `coveredBy`; one twin of each pair is `Killed` (188, 199), the other carries a stale `Survived`. Measured for `293:9`: patching the line to `if (true)` turns the blank-address case red on `expect(prismaMock.user.findUnique).not.toHaveBeenCalled`. Two identical mutants cannot differ in behaviour. |
| `201` `293:9` `&&` → `\|\|` | equivalent | `emailHash` is derived from `email` on the next line (`:291`), and `getNormalizedHash` returns a string, so both operands are true or false together. |
| `204` `293:26` `emailHash != null` → `true` | equivalent | Same data flow: when `email != null` the hash is always non-null, so the operand never decides the branch. |
| `173` `266:11` `error instanceof AppError` → `false`, `174` `266:38` body → `{}` | equivalent | Skipping the rethrow falls through the P2002 guard (an `AppError` is not a `PrismaClientKnownRequestError`) to the final `throw error`, which rethrows the same `AppError`. |
| `369` `472:11` → `false`, `370` `472:38` body → `{}` | equivalent | `removeMember`'s catch mirrors `addMember`: the P2034 guard is false for an `AppError`, so the final `throw error` preserves it. |

### `audit-logs` and `banned-emails` survivor verdicts (2026-11-27)

No survivors in any of the three batch-4 campaigns. Killed after strengthening:

- `admin-audit.service` (53.45% → 100%): `getDetail` and `getPayloadHtml` had no tests at all — the
  not-found message, the `select`, the skip-field stripping of the payload, and the
  `highlightCode(json, "json", "dark", id)` contract are now pinned through a shiki mock.
- `audit.service` (31.82% → 100%): `getLogPayloadHtml` had no tests — the read is scoped by
  `{ id, userId }` (ownership), the sanitized payload is JSON-pretty-printed, and a foreign log
  answers NOT_FOUND without calling the highlighter. The row mapper is asserted per item, which kills
  the `() => undefined` arrow mutant.
- `banned-email.service` (56.00% → 96.00% → 100%): the exact admin `select` and summary, the
  `revoked > 0` warning through the real `revokeAccessForEmail` (auth boundary mocked), P2002 →
  "This email is already blocked" and P2025 → NOT_FOUND, the unfiltered 2-query count, the shared
  `MAX_PAGE * limit` cap, the `(page - 1) * limit` skip with `limit > 1`, the capped flag on a full
  decrypted window, and the delete `where`.

### `repo.service.ts`, `github-app.service.ts` and `notifications.service.ts` (2026-11-27)

`github-app.service` was the batch's real hole: 12.04% MSI with 187 no-coverage mutants over
`getInstallUrl`, `saveInstallation` and most of `syncInstallations`; the 5 existing cases only covered
the ownership-update shape. The new 37-case suite pins the hashed state + 10-minute TTL, the
`identifier` regex anchors, the user/OWNER/token checks, the 401/403 vs 500 GitHub mapping, the IDOR
refusal, claim/refresh/foreign-workspace/consumed-state branches, the Unknown/User fallbacks, the
full create mapping and the per_page/one-read sync contract. `repo.service` grew from 53 to 86 cases
with `createRepo` (previously 0), `delete`, `deleteByOwner`, the exact page/count/include shapes and
the P2002/P2025 mappings; `notifications.service` from 27 to 46 with `deleteOne`, `markAs`, the
failure paths, the feed shape and the repo/search filter edges.

| mutant | verdict | evidence |
| --- | --- | --- |
| `repo 51`, `repo 53`, `repo 60`, `repo 70`; `notif 30`, `32`, `39`, `46`, `47`, `49` | equivalent (data flow) | The token-search clause is only consumed when `repoSearchTerms.length > 0`, and `normalizedSearch === repoSearchTerms[0]` can only be true when the normalized input is a single token. Forcing the operator, the operand or `length === 1` therefore cannot change the emitted clause; measured for `repo 60`: patching the whole ternary condition to `true` turns the `buildWhereClause({})` cases red, while the reported mutant is the `normalizedSearch != null` operand, which is masked by the `&&`. |
| `notif 133` (`150:33 → true`) | equivalent | The spread becomes `{ search: undefined }` instead of `{}`; `getPaginationMeta` copies `undefined` to `searchQuery` either way, so the response is identical. |
| `github-app 82` (`134:9 → false`) | stale report | Measured: patching the line to `if (false)` makes `rejects a valid state that belongs to another user` fail with "promise resolved { success: true } instead of rejecting". The same location/replacement is reported twice by Stryker for other files in this repo (see workspace batch 3); the mutant is covered. |
| `repo 181` (`241:33 → true`) | equivalent | Same `search: undefined` argument as `notif 133`; the only consumer is `getPaginationMeta`, which returns the same `searchQuery`. |

### `onboarding`, `appearance` and `analytics` (2026-11-28)

`onboarding.service` was the batch's gap: `getOnboardingState` had no tests at all (29 of the 63
mutants were no-coverage), and `completeOnboarding` never had its `select`/not-found path or return
value asserted. 6 → 13 cases. `analytics.service` had only the period arithmetic and argument
recording; the large no-coverage block was the dashboard row mapping and the empty dashboard. 9 → 17
cases. `appearance.service` needed only the read's `select`/`where` pinned; 5 → 6.

| mutant | verdict | evidence |
| --- | --- | --- |
| `appearance 10` (`25:21` `??` → `&&`) | equivalent | When `getAppearance` returns `null`, `null && DEFAULT_APPEARANCE` is `null`; `{ ...null, ...patch }` spreads only the patch, and `AppearancePreferencesSchema` gives every field a `.catch(default)`, so the parsed/persisted object is identical. Measured: patching the line to `&&` leaves all 6 appearance cases green. |

### `lifecycle`, `pr-impact` and `agent` (2026-11-28)

`analysis-lifecycle.service` was the largest gap left in the repo: 23.79% MSI with 170 no-coverage
mutants, because `assertRepoAccess`, `attachRunId`, `cancel`, `getLatest` and `saveResults` had no
tests at all. 14 → 43 cases; the campaign now pins the branch cache probe (`branch ?? defaultBranch`,
the `DONE`-only lookup), the advisory-lock key and `{ fresh: true }` entitlement read, the exact
trigger payload/ttl, `quotaReserved` for cache hits, the release-on-failure path (including a release
that itself fails), the cancel cloud/mark-failed split, the 1-hour scoped token, and `saveResults`:
the workspace guard, scoring inputs, the persisted row, activation tracking, the three-event batch,
the five doc upserts in order, and the background GitHub sync. `agent.service` gained
`createSession` (repo scoping, missing repo, repo-less session) and the repo-resolution fallback;
`pr-impact.service` gained `getAnalysis` and the navigation-hint chain.

| mutant | verdict | evidence |
| --- | --- | --- |
| `pr-impact 53` (`117:11` → `false`) and `55` (`startsWith` → `endsWith`) | equivalent | Both the `"group:"` branch and the final `else` return `"map"`, and the group branch is only reachable when `primaryNodeId` starts with `group:` — which can only come from a file/node/zone id. When `primaryFile.nodeId` is set, `primaryNodeId` *is* that node, so the two branches can never disagree. Measured: replacing `startsWith` with `endsWith` leaves all 22 pr-impact cases green. |

### `docs`, `doc-sync` and `fixes` (2026-11-28)

`doc-sync.service` shipped with no test file at all (0% over 72 mutants); `fixes.service` had only
`createFix` and `getByRepository`, leaving `applyFix`, `getById` and `openPullRequest` uncovered
(18.31%); `docs.service` was mostly covered but missed the negative paths and exact read/cache args.
The batch added 39 cases: docs path-vs-analysis lookup, cache key/tags, missing repo/document,
`highlightFile`, the pin guards and full create row, plus a schema round-trip; doc-sync's
generated-file map, installation gate, PR creation, FAILED marking and both catch paths; fixes'
repo/fix/client chain, PR_OPENED + cache clear, `getById` cache validation and the whole
`openPullRequest` surface (repo/installation/staged guards, AppError rethrow, Unknown error).

| mutant | verdict | evidence |
| --- | --- | --- |
| `fixes 63` (`147:17` `"NOT_FOUND"` → `""`) | equivalent | This `AppError` is constructed inside `createFix` and immediately swallowed by its `catch`, which returns `{ error: error.message, success: false }`. The `code` never reaches the caller or the log payload (only the message does), so changing it cannot change behaviour. |
| `fixes 46`/`48` (`132:9`) | timeout, counted as killed | The gated concurrency test (both reads must be in flight) deadlocks when the `prAnalysisId == null` branch is mutated; Stryker reports a timeout rather than a kill. |

### `workspace-search`, `file-actions` and `pr-comments` (2026-11-28)

`file-actions.service` had no test file (0% over 35 mutants); `workspace-search.service` had one search
case against a 154-line pipeline (5.88% with 88 no-coverage); `pr-comments.service` was half-covered
(51.68%) with the post-refactor argument shapes and failure paths unasserted. The batch added 22 cases:
the file-action runtime context, sync-meta builder, cached-result rendering and both task wrappers;
the full search pipeline (every result kind, score 0 skips, ordering, the 20-result cap, blank/short
circuit, missing repo/structure/payload); and pr-comments' exact read/select shapes, the 5000 cap
warning, the PR comment body and both failure branches.

| mutant | verdict | evidence |
| --- | --- | --- |
| `workspace-search 5` (`23:9` `normalizedSearch == null` → `false`) | equivalent | When the normalized term is `null`, `tokenizeSearchInput` also returns `[]`, so the second operand of the `\|\|` still short-circuits into the empty result. |
| `workspace-search 71` (`104:71` `?? []` → sentinel array) | equivalent | The sentinel entry has no `method`/`path`/`sourcePath`, so every value is filtered out of the haystack and `scoreSearchMatch` returns 0 — the route is skipped exactly as with an empty list. |
| `workspace-search 101`–`106` (`150`/`151`) | equivalent | `dedupeSearchResults` already returns `orderBy(score desc, label asc)` after its `slice(0, 20)`; the service's extra `.sort` re-applies the same order. Removing it or mutating its comparator cannot change the already-ordered list. |

### `analysis workspace` and `admin-review` (2026-11-28)

The last two risk services. `analysis/services/workspace.service` was at 41.07% with
`getDetailedMetrics`, `getStructureMap` and `getStructureNode` untested and the node-context edges
(repo/structure/explain missing, file normalisation/de-duplication, findings→fixes wiring) unasserted;
5 → 17 cases. `admin-review.service` was at 68.29% because the review/fix `select` constants, the
`where` clause branches and the detail query were asserted loosely; 10 → 16 cases.

No survivors in either campaign. Nothing to classify.

### `pagination`, `search`, `hash`, `email-guard`, `sanitize-payload` (2026-11-28)

M2 batches 1–2. `pagination` and `search` were the shared list/search primitives; `hash` is the API
key integrity gate; `email-guard` and `sanitize-payload` are the two normalisation/redaction helpers
every log line and stored email passes through. No source edits; every strengthening has a red proof.

| area | survivors | verdict |
| --- | --- | --- |
| `pagination` (5) | `52:7` ×3, `52:28`, `174:11` | equivalent: `Date \| undefined` comparisons are `NaN`/`false`, both call sites coerce `null` via Zod first, and `getPaginationMeta` copies `search` unconditionally so `{ search: undefined }` equals the omitted key. |
| `hash` (4) | `34:5`, `11:19` ×2, `66:27` | equivalent: any non-45 key yields a non-8-char checksum slice, the one-sided anchors accept the same 8-char slice, and `hashValue` ignores unknown mode entries. |
| `email-guard` (5) | `23:23`, `23:35`, `55:7`, `78:5`, `10:3` | equivalent/unreachable: a trailing `@` already yields `local@`, `lastIndexOf === length+1` is impossible, `split` always returns `parts[0]`, `Set.includes` is false for non-strings, and `googlemail.com` is rewritten before the Set lookup. |
| `sanitize-payload` (27) | `50:*` (3), bigint (6), `81:24`, `128:7`, `157:24`, `179:18`, `record.data` pre-pass (14) | equivalent/redundant: the `includes("gh")` guard only skips a no-op replace, `safeJsonClone` stringifies bigint itself, the key literal is not sensitive, `null` is caught one level up, and the pre-pass duplicates the generic traversal (removal would delete 14 mutants). |

### `handle-error`, `admin-access` and `access-revocation` (2026-11-28)

M2 batch 3. `access-revocation` had no test file; `admin-access` was at 91.78% with six weak
assertions; `handle-error` had one uncovered fallback. 18/15/0 → 20/17/5 cases.

| file | survivors | verdict |
| --- | --- | --- |
| `handle-error` | `32:64` `?? "unknown"` (no coverage) | unreachable: `kind === "prisma"` is only set by `normalizeError` on a `PrismaClientKnownRequestError`, whose `code` is a required string, so the fallback cannot execute. |
| `admin-access` | 6 weak assertions → fixed | the null-expiry case (epoch would read as expired), the exact `<=` ban boundary (fake timers), and the blank-vs-format TOTP codes now assert the distinguishing message + `code`. Remaining: none. |
| `access-revocation` | none | new suite kills 20/20 on the first run; the swallowed-storage-failure and `revoked: true` writes were also red-proven by hand because the default mutators cannot express them. |

No product bug. `maskSensitiveFields` side effects and the empty-domain `validateEmailSafety` note stay
in `STATUS.md` tickets.

### `request-memo`, `request-context`, `redis` (2026-11-28)

M2 batch 4. `request-context` had 53 no-coverage mutants and 17 cases; `request-memo` was at 83.33%;
`redis.ts` had no test file and — measured — cannot be mutated at all.

| file | survivors | verdict |
| --- | --- | --- |
| `request-memo` | `8:42`, `8:63` | equivalent: `JSON.stringify(undefined)` is `undefined` and `join` renders it exactly like the empty part; the sentinel marker cannot collide because every string part is JSON-quoted (the numeric-collision test now pins the only forgeable vector). |
| `request-context` | seven `anonymizeIp` guards + `145:7` | equivalent: every value the guards filter (`null`, `undefined`, `""`, whitespace, `"unknown"`) is rejected by `ipaddr.process` and the `catch` returns `null`; an empty `trimmed` already fails `/^[\w-]+$/`. |
| `redis` | 0 mutants instrumented | the file is one `as const` export; Stryker's `TSAsExpression` skip leaves nothing to mutate. Eight tests pin keys, bucket names, token suffixing and TTLs. MSI is `N/A`, not 0. |

Red proofs include the numeric memo-key collision, the 64/65 request-id boundary, request-id
precedence, the `published: false` audit flag, the missing-`randomUUID` error, and the `fix-result`
key separator.

### `string-utils`, `path-operations`, `ua-parser` (2026-11-28)

M2 batch 5. The value here was as much deletion as testing: `string-utils` carried a stale duplicate
of `path-operations` (`uniqueNormalizedPaths`, which even called `normalize(normalize(p))`, and the
exported `uniqueObjectPaths`) with **no importers**. They were deleted before measuring, which removed
the 8 no-coverage mutants; only `hasText`/`isEmpty` remain and the file is 100%. `ua-parser` went from
47.37% (5 no-cov) to 100% by pinning the rendered strings and the browser-name-without-version case.

| area | survivors | verdict |
| --- | --- | --- |
| `path-operations` | wrapper `normalize()` in `getFileExtension`/`getFileName` | equivalent: pathe's `basename`/`extname` already split both separators and ignore `./..`, probed with Windows-style and relative paths. |
| `string-utils` | none after deletion | dead duplicate removed rather than tested. |
| `ua-parser` | none | the missing-version and trim mutants were killed by an iPhone UA without `Version/`. |

Noted, not filed: pathe keeps trailing slashes, so `uniqueStringPaths(["/a/b/", "/a/b"])` keeps two
entries; no caller passes trailing-slash repo paths today.

### `proxy-routing`, `public-routes`, `safe-redirect` (2026-11-28)

M2 batch 6, the only `shared/lib` routing files with branches (not data). `public-routes` was at
68.42% (sitemap metadata unasserted), `safe-redirect` at 96.15% with an uncovered catch, and
`proxy-routing` at 95%.

| file | survivors | verdict |
| --- | --- | --- |
| `proxy-routing` | `47:66`, `52:23`, `49:28`, `74:66` | equivalent: `protectedRoutes`/`authRoutes` are one-element arrays, so `some` ≡ `every`; the `\|\| "/"` fallback is only reached on a bare locale path and only feeds `hasPathBoundary("/dashboard" \| "/auth" \| "/docs")`, where `""` and `"/"` both fail. Both bare-locale cases are now covered. |
| `public-routes` | none | the `changeFrequency`/priority/sitemap entry for every page is pinned. |
| `safe-redirect` | none | `new URL("//", base)` and `new URL("/\\", base)` both throw, so the catch returning `FALLBACK` is real behaviour and is now red-proven. |

Observation (not asserted): `buildRateLimitBody` uses raw `startsWith("/trpc")` without the
`hasPathBoundary` guard, so `/trpcfoo` gets a tRPC-shaped envelope; unknown paths 404 anyway.

### `comment-to-finding`, `metadata`, `docs-search` (2026-11-28)

M2 batch 7. `metadata` was the real gap (56%, 16 no-coverage): the whole `buildAlternates` map, the
path branch and `createNotFoundMetadata` were unexercised, and three `toEqual` assertions were blind
to `{ alternates: undefined }` keys (switched to `toStrictEqual`). `docs-search` had no test; one case
pins the source + `{ language: "english" }`. `comment-to-finding` was already 100%.

No survivors in any of the three. Red proofs: path branch dropped, `robots` flipped to index/follow,
`x-default` pointed at the active locale instead of `DEFAULT_LOCALE`, `openGraph.url` emptied, and the
stemming language changed.

### `shared/lib` presentation and browser helpers (2026-11-28)

M2 batch 8. `scroll`, `url-state`, `workspace-cookie` and `search-params` were the real gaps (33.82%
and 71.79%, two untested); `github-url` and `avatar-utils` improved on equivalents; `cn` is a
one-liner. Two product issues were measured:

- **Fixed**: `workspace-cookie` wrote `encodeURIComponent(id)` but read the raw slice, so a non-UUID
  value round-tripped as `a%20b`. The reader now decodes, treats an empty value as absent, and falls
  back to the raw value on malformed percent-encoding. 42/42 mutants.
- **Not changed**: `github-url` accepts `github.com.evil.com` / `github.io` because
  `host.startsWith("github.")` also carries enterprise hosts (`github.mycorp.com`). It is a
  UI-only enable-check in `create-repo-dialog`, not an authorization gate, and its test deliberately
  encodes enterprise support; recorded as a smell rather than patched.

Remaining survivors: `number-utils` dead guards (subsumed by `Number.isInteger`), two redundant
`vercel-storage` allowlist entries, `get-initials` unreachable guards, nine `github-url` redundant
guards, and one `scroll` boundary (`<` vs `<=` at exactly 0.5) — all equivalent.

### FSD model batch 1 (override) — `dashboard-parsers`, `git-metrics`, `analysis-payload` (2026-11-28)

First campaigns outside the default mutate glob (explicit `--mutate`). `dashboard-parsers` and
`analysis-payload` were already 100%; `git-metrics` was 68.89% because fourteen `color`/`tooltipKey`
literals were unpinned — the existing test only ran `toMatchObject` on `items[0]`. Both fields are
user-visible (semantic icon tint, next-intl tooltip key), so a literal `id → { color, tooltipKey }`
table for all eight metrics was added; expected values are the design/i18n contract, hard-coded.

Cosmetic note: `size` uses `> 1024`, so exactly 1024 KB renders `"1024 KB"`; the test pins it as-is
because GitHub reports size in KB.

### FSD model batch 2 — `realtime-parsers`, `node-connections`, `pr-details` (2026-11-28)

`realtime-parsers` was already 100%. `node-connections` (95.56%) and `pr-details` (94.74%) each hid
two weak assertions, and one was worse than weak:

- the existing “drops the node's own path even when the id differs” case actually dropped the path via
  `isSelfName` (file nodes have `label === basename(path)`), so `isSelfPath` had no discriminating
  case. Added a real `group:` node whose multi-word label differs from the path basename.
- the second was `path !== node.id` in the navigation filter, plus `pr-details`'s empty-sha and
  `affectedZones` fallbacks (the no-data test asserted only rows 2 and 4).

All four are now red-proven; no equivalents and no product bugs.

### Shared hooks, first campaign → defect fixes (2026-11-28)

The first 16-campaign hook sweep (9 `shared/lib/hooks` + 7 widget hooks) left 79 survivors, 17
no-coverage and 2 runtime errors. The shared half was classified and re-run:

- **Real defects, fixed** (each with a red-proven test):
  - `use-copy-to-clipboard` had no timer handle: a second copy did not cancel the first reset, a timer
    could fire after unmount, and `clipboard_unavailable` never reset a true `isCopied`. Now a ref-held
    timer is cleared on unmount, before every copy and in every failure path.
  - `use-panel-layout` crashed the panel view on a corrupt key: `useDefaultLayout` calls `JSON.parse`
    during render with no catch. The storage wrapper now validates and drops the key.
  - `use-auto-scroll.scrollToBottom()` resumed following but left `showScrollButton` visible until the
    next scroll event. It now clears the flag.
- **Weak assertions, strengthened**: custom `throttleMs` (the `??` was only exercised with the default),
  `scrollToBottom` with no container, a container detached between scroll and throttle, the listener
  moving when the selector changes, initial `isCopied`, overlapping copies (only the last timer may
  win), no timer left after `clipboard_unavailable`, the exact `(hover: hover)` query in both
  `matchMedia` calls, SSR snapshots for `useModifierKey`/`useCodeTheme`, `useShikiHtml` (0% before),
  `useShikiTokenLines(..., false)`, auto theme on a dark app, theme transition only on a theme change,
  hydrate-once, a non-matching storage key while a different value is stored, and `publishCodeTheme`
  on a storage event.
- **Recorded equivalents**: SSR guards that jsdom cannot reach (`typeof window`), `typeof navigator`
  guards, `passive: true`, dependency arrays compared element-wise (a one-element constant array is
  equal to itself), no-op `subscribe` returning `undefined`, `setResult` key guards making a late
  publish unobservable, `JSON.parse(null) === null`, and the catch-path `clearResetTimer` being
  redundant with the pre-await clear.

### Widget hooks — `hotkey-manager`, `welcome-flow` (2026-11-28)

Second half of the hook sweep, re-run after classification:

- **Killed**: optional `onAction` in both hotkey hooks (production calls them with no argument, so the
  `.call` mutant was a real crash), the `"Key"` code prefix in navigation (real `KeyboardEvent.code`
  values such as `Help`/`Undo` have route-letter tails), the repeat guard on `mod+k`, `preventDefault`
  on the bound chords, `isContentEditable` (jsdom needs `isContentEditable` defined to observe it),
  initial idle flags in `use-github-install`/`use-github-oauth`/`use-welcome-flow`, the null-URL
  failure in install, both translation namespaces, and saving during skip.
- **Equivalents/unreachable**: never-null guards on constant sequences, `join(",")` with one entry,
  `stopPropagation` with no consumer above `document`, inert `preventDefault` outside forms, dead
  `owner == null` (`split` never yields null), the StrictMode dedupe ref and `[]` deps (unobservable in
  one mount), route-table conjuncts that always agree for the current `SHORTCUTS`, and the install
  `.catch` that TanStack `refetch()` never reaches because it resolves failures into `{ data, error }`.
- **Observed, not fixed**: the install `.catch` is effectively dead for network failures, and the
  welcome `?error=` effect reads `error` with `[]` deps — it works only because the error arrives via a
  full-page server redirect before mount.

### Analysis tasks — the 0% cluster (2026-11-28)

Five task modules had no test at all and were covered from scratch, then mutation-campaigned to 100%
(17/17, 17/17, 15/15, 44/44, 30/30). The three existing task tests were also deepened for real branches
(missing repo, status transitions, commit-check failures, cache hits, quota reservation, content
fetching caps, comment posting) without a second campaign.

The one product defect found and fixed: `handleError` awaited `cleanup()` (an `fs.rm` that can throw
`EBUSY`/`EACCES`) before writing `FAILED`, so a cleanup failure left the analysis stuck in `ANALYZING`
with no realtime event. Cleanup is now best-effort and logged as `TASK_CLEANUP_ERROR`; the red proof is
in `handle-task-error.test.ts`.

Recorded, not fixed: the document preview is cached without `analysisId`/`commitSha` (no consumer
today; `pinAuditToDocs` reads only the audit cache), and `writer.tasks.ts` hardcodes the changelog
`selectedTokens: 25_000` instead of deriving it from the analysis.

### Analysis logic and workspace resolution (2026-11-29)

- **`analysis/logic`** — three modules had no test at all (`analysis-context`, `analysis-progress`,
  `analyze-context-builder`) and three had thin tests. Coverage is now at the level where the remaining
  survivors are content, not branches.
- **Defects fixed** (red-proven):
  - `fix-generator`: a SEARCH block that matched nothing produced the original content, so a "fix" with
    `additions: 0, deletions: 0` passed validation and could open an empty PR. Files whose content did
    not change are now dropped; when nothing changed, generation fails.
  - `structure-context`: a path that was both evidence and an entrypoint was pushed into
    `StructureGroupEntry.paths` twice because the entrypoint loop did not dedupe, inflating
    `pathCount` used by ranking.
  - `send-workspace-invite`: Resend 6 resolves `{ data, error }` instead of throwing on API rejection,
    so an unverified domain or a bad recipient was logged as a successful send and reported
    `emailSent: true` to the invitee flow.
- **Recorded, not fixed**: the same unchecked `emails.send` pattern exists in
  `server/core/auth/index.ts` for magic links — a failed send is logged as `auth.email_sent`. It needs a
  callback-level test harness around `betterAuth` before it can be fixed red-first.
- **Equivalents**: `taskLogger` message strings (8 in `analysis-context`), recommendation
  `description` (nothing consumes the field), array/string defaults for buckets absent from the
  fixtures, and memo-key canonicalisation in `resolve-workspace`.

### AI pipeline and untrusted webhooks (2026-11-30)

Eleven campaigns covering the AI fallback layer, the four analysis stages, the writer/token/safety
cluster and two webhook routes. Three defects fixed red-first:

- Resend webhooks were **all rejected**: `svix@2.10` verifies the signature but returns `undefined`,
  so `safeParse` always failed with 400 and bounce/suppression never revoked anything. The route now
  verifies and parses the signed raw body itself.
- The changelog writer kept the **oldest** 20 commits (`compareCommits` is oldest→newest), dropping
  the newest ones; it now keeps the newest 20.
- `webhooks/github/action` accepted `ivan/` and `/repo` because the refinement only counted slashes;
  both halves must now be non-empty.

Recorded, not fixed (see STATUS findings): `call.ts` has no abort handling and no transient/terminal
classification (401/abort are retried across every model), keeps only the last error, under-counts
usage when a stream ends without `finish`, and still generates after a failed quota reservation. The
sentinel **fails open** when its sanitizer rejects prompt-injection patterns. The mapper fallback is
starved of `documentationInput` (built after the mapper) and a degraded mapper is stamped `success`.

### Billing tasks and the auth adapter (2026-11-30)

`process-stripe-event`, `reconcile-stripe` and `sweep-stripe-events` had no tests; all three are now
at 100% with registration/abort/dead-letter/cron pinned. `billing.view` is at 97.44% with the UTC month
boundaries, fail-closed plan mapping and numeric defaults pinned.

The auth adapter went from 4% to 90.77% and exposed a HIGH defect, fixed red-first: **`sortBy` was
dropped**, so `findMany({ sortBy: createdAt desc, limit: 1 })` returned an arbitrary row. Better Auth
uses exactly that for verification-token lookup and for sorted `listUsers`; the adapter now maps
`sortBy` to Prisma `orderBy`.

Recorded, not fixed: `consumeOne`/`incrementOne` are read-then-write (not atomic, so concurrent
consumes can both return the row); `user.email_hash` has two writers (the adapter normalizes
subaddresses, the field-encryption extension only lowercases), so an admin email update can store a
hash no lookup reproduces; `select`/`join` are ignored (over-fetching encrypted columns); operator
passthrough only supports the subset Better Auth emits today.

### GitHub layer and follow-up defect fixes (2026-11-30)

The four GitHub core modules are now campaign-covered: `github-api` 78.79% (363 mutants), `github-content`
83.50%, `github-access-token` 76.64%, `github-client` 70.43% (the no-coverage is the throttling/log
adapter and `getInstallationInfo`). `github-content` and `github-access-token` reach 100% line coverage.

Bug fixed: `getRepoTree` treated **every** Octokit error as an empty repository, so 404 (missing repo or
branch), 403 and 429 all became `[]` and the content layer could never surface them. It now returns `[]`
only for GitHub's empty-repo 409 and rethrows the rest.

Same-day follow-up fixes (each red-proven):

- `ai-pipeline` builds `documentationInput` **before** the mapper, so the mapper's schema-mismatch
  fallback actually has architecture modules (new `ai-pipeline.order.test.ts`).
- `writer-tasks` counts the risks/onboarding sections in `promptChars` and drops the dead duplicate
  `providerOptions` key.
- `tokenizer` prices Devanagari/Thai as complex scripts (Unicode property escapes).
- `use-shiki-highlight` settles to `html: null` when the loader rejects instead of staying pending.
- `use-github-install` treats a blank URL as a failure rather than calling `location.assign("")`.
- `auth/index` magic-link send now throws when Resend resolves `{ error }` (the invite fix's twin),
  covered by a captured-config test.
- `auth-adapter.consumeOne` maps Prisma `P2025` to `null`, so two concurrent consumers cannot both
  return the same token.

Still open by design/next step: `incrementOne` remains find-then-update; the sentinel fails open on
sanitizer rejection; a degraded mapper is stamped `success`; `user.email_hash` has two writers; the
adapter ignores `select`/`join`; `createEvidenceBlock` deliberately keeps invalid paths in the XML and
reports them; access-token cleanup runs outside the row lock.

### tRPC core, upload/setup routes and the sentinel (2026-11-30)

- `trpc/context` and `trpc/server` went from 0 / 10.5% to 100% lines; `trpc/init` to 98.8%. Surviving
  mutants are error-shape literals and the two unreachable guards (`token != null` after `split`,
  `session == null` inside `isWorkspaceMember`).
- `blob/upload` and `github/setup` got route tests. The upload route was echoing any upstream error
  message to the browser (an `ECONNREFUSED host:port` leak); it now returns a fixed public message and
  keeps the upstream text on `cause`.
- The sentinel **fails closed** when its sanitizer rejects the instructions: those are exactly the
  prompt-injection inputs the phase exists to catch. A model outage still degrades to `SAFE`.
- A task caller with a null avatar now gets `image: ""`, matching the cookie context.

### Client hooks with real logic (2026-11-30)

63 jsdom cases across four hooks. Defects fixed red-first:

- `use-notification-actions` assumed a notification was read when it was missing from the loaded list
  snapshot, so marking it read left `unread` over-counted and marking it unread incremented it.
  Missing items now leave the stats untouched until invalidation.
- `deleteOne` derived its stats delta only from the list snapshot; a notification that existed only in
  the feed therefore never decremented `total`/`unread`. The lookup now covers list and feed.
- A queued PR fix (single or bulk) never invalidated `listFixes`, so the linked-fixes panel stayed stale
  until navigation; it now invalidates the infinite query.
- `fixOne` lacked the `prAnalysisId` guard that `fixAll` has.
- `use-repo-analysis-launch.start()` had no in-flight guard: a double activation launched two analyses.
  A ref-based guard now makes the second call a no-op (the UI `disabled` state is only committed later).

Recorded: notification mutation failures still roll back silently (no toast/error field), and a profile
save still calls `authClient.updateUser({ name })` even when the name did not change.

### Remaining API routes (2026-11-30)

`docs-chat`, `mcp` and `status` are now route-covered; `search` is a three-line wiring re-export and got
one identity test instead of invented behaviour. Fixes:

- `status` broke its own documented contract: a `fetch` rejection or a non-JSON 200 escaped
  `withApiHandler` as a 500. Both now answer `200 {"status":"unknown"}`, as the public widget expects.
- `mcp` mapped a missing scope to `401 invalid_token`, indistinguishable from a revoked key. The route
  now lets `withMcpAuth` enforce `requiredScopes`, so a CLI-only key gets `403 insufficient_scope`;
  `FULL`/legacy keys keep working. The docs claimed `GET` was accepted, but the transport answers 405 —
  corrected in `content/docs/integrations/mcp.mdx`.
- The `ctxForRequest` URL test hardcoded `/` and failed when `NEXT_PUBLIC_TRPC_PREFIX` was set; it now
  derives the expectation from `TRPC_PREFIX` (verified with and without `/api/trpc`).

### Browser utilities (2026-11-30)

`image-compression` 90.32% (13 retry-loop timeouts count as detected), `file-saver` 100%,
`mermaid-render` 92.06%; `mermaid-themes` is a data map with no mutants. Fixes:

- `image-compression` leaked the decoded `ImageBitmap` whenever the canvas context was missing or the
  encoder failed or returned `null`; release now happens in a `finally`.
- `mermaid-render` silently downgraded `look: "neo"` to `classic`, and dropped `flowchart.curve`
  entirely. Both are forwarded now.

Recorded: `mermaid-themes` is typed `Record<string, …>`, so a typo in a custom theme resolves to
`undefined` and renders the bare `base` theme instead of failing; render keys rely on `Date.now()`
alone, so two renders of the same id in one millisecond collide (low severity).

### Language queries and browser utilities (2026-11-30)

- Every tree-sitter query spec now has a fixture test: 18 files / 117 cases, **100% statements,
  branches, functions and lines** for `extractors/queries`. The `index` test pins spec↔extension
  parity and compiles every symbols query; the `test-utils` test pins the parse-size guard.
- PHP defects fixed red-first: class/interface/trait declarations are reported exported, and
  `new Foo()` / `new \Foo\Bar()` now produce constructor call sites. Campaign 98.28% (one survivor:
  the `public` visibility fallback is unreachable after the declaration arms).
- Browser utilities: `image-compression` 90.32% (13 retry-loop timeouts count as detected),
  `file-saver` 100%, `mermaid-render` 92.06%; `mermaid-themes` is a data map with no mutants.
  Fixed: the decoded `ImageBitmap` is released on every failure path; `look: "neo"` is forwarded;
  `flowchart.curve` is no longer dropped.

Recorded: `mermaid-themes` is typed as `Record<string, …>`, so a typo in a custom theme renders the
bare `base` theme instead of failing; render keys rely on `Date.now()` and can collide within a
millisecond.

### Auth flows and the agent surface (2026-11-30)

- Auth client flows: sign-in 82.35% MSI, 2FA 95.65%, passkey 89.29%. The real defect was a **false
  success**: Better Auth *resolves* `{ data, error }`, but the hook only had `.catch`, so a rejected
  magic link or social sign-in still showed "check your email"/cleared loading. Both resolved-error
  paths now toast and stay retryable.
- Agent: `agent.tools` reaches 100% line/branch coverage, but MSI is 66.11% because 113 survivors are
  the LLM-facing tool descriptions and per-tool schema objects that no test invalidates individually —
  metadata, not logic. `agent-github-reply.task` is 88.20% (survivors are log strings); the mention
  producers and the task are covered end-to-end.
- Mention defects fixed: both webhook handlers and the task's prompt strip were **case-sensitive**, so
  `@Doxynix` — the casing the bot itself writes — never triggered a reply; matching and stripping are
  now case-insensitive. The issue producer also resolved the mention repo inside a `Promise.all` race;
  it now picks from the stable mirror order before publishing.

Recorded, not changed: `MUTATION_TOOLS` lists 6 names while 13 other MCP-exposed tools also mutate state;
`listNotifications` has an unbounded `limit`; the reply task uses `task()` rather than `schemaTask()` and
has no idempotency key beyond `maxAttempts: 1`.

### Realtime client and analysis-engine branches (2026-11-30)

Realtime wiring is fully covered and cache-precise: `deps`, the composed router and account/agent/repos/
system handlers are at 100% MSI; `notifications` is 78.26% (toast copy/action labels and the avatar
markup). Three runtime contract breaks were fixed:

- a **FAILED analysis never refreshed the UI**: `handleError` published `analysis-progress` without
  `progress`, so the client parser dropped it and the FAILED invalidation branch never ran. It now sends
  `progress: 100`, and the test asserts the published payload passes the client schema.
- the **completion toast never appeared**: the lifecycle published `{ id, title }` while the client
  requires `{ body, title }`. The publisher now includes `notification.body`.
- `analysis://` evidence identifiers were mangled to `analysis:/…` by `pathe.normalize`; `buildEvidence`
  now preserves that scheme.

Engine: `artifacts` 69.76%, `documentation-input-sections` 73.25%, `fact-collector` 75.79%,
`entrypoints` 82.05%, `structure` 78.87% — all at ~100% line/branch coverage. The survivors are
report-copy/unknown strings, defensive caps that cannot be reached with the current fact inventory, and
framework/lockfile edge branches that the fixtures do not assert individually. `entrypoints`' dead
`apiOperations` branch was deleted, and the modularity score is now pinned to exact values (96/43/15)
instead of ranges.

## How to add a row

```
STRYKER_TEST_FILE=<relative test path from apps/web> \
CI=true bun --filter @doxynix/web test:stryker -- --mutate "<relative source path from apps/web>"
```

Then:
1. Copy `apps/web/reports/mutation/mutation.html` to
   `apps/web/reports/testing/mutation/<source-basename>-<yyyy-mm-dd>.html` (the dir is gitignored) —
   otherwise the next run overwrites the only evidence.
2. Append a row above with the table numbers from the run.
3. For every survivor: either `killed by <test name>` after strengthening, or one line explaining why the
   mutant is equivalent. No row is "done" while survivors are unexplained.

## Not covered on purpose

- Integration and e2e tests: Stryker's config excludes `src/tests/**`, and running one test per mutant
  against Postgres would take hours. Their MSI is `N/A`, not zero.
- UI/marketing/generated files: excluded from the mutate globs.

## Archived: 2026-11-22 survivor groups

Merged from `stryker-survivors.md`. These are the raw before/after campaigns from the first day; the
per-file verdict sections above supersede them where a later run exists (staging is now covered by the
integration suite).


Команда на файл: `STRYKER_TEST_FILE=<тест> bun --filter @doxynix/web test:stryker -- --mutate <файл>`
(inPlace, `disableTypeChecks: false`, тайм-бокс 15 минут). После каждого прогона файл побайтово
восстановлен, `.stryker-tmp` и `stryker-setup-*.js` отсутствуют, `@ts-nocheck` = 0.

| файл | mutants | killed до → после | survived до → после | no cov до → после | MSI до → после |
| --- | ---: | ---: | ---: | ---: | ---: |
| `analysis/services/staging.service.ts` | 46 | 6 → 6 | 7 → 7 | 33 → 33 | 13.04% → 13.04% |
| `server/utils/optimizers.ts` | 236 | 99 → **139** | 101 → **73** | 35 → **23** | 42.37% → **59.32%** |
| `shared/lib/date-utils.ts` | 86 | 50 → **72** | 14 → **5** | 22 → **9** | 58.14% → **83.72%** |
| `shared/lib/shiki.ts` | 27 | 14 → **17** | 13 → **10** | 0 → 0 | 51.85% → **62.96%** |

## date-utils.ts — 5 оставшихся (все эквивалентные)

| строка | N | мутация | вердикт |
| --- | ---: | --- | --- |
| `:16:9`, `:16:45` | 2 | NaN-guard убран | **эквивалентный**: без guard `Temporal.Instant.fromEpochMilliseconds(NaN)` бросает, внешний `catch` возвращает тот же `defaultValue` |
| `:42:9` | 1 | `if (weeks > 0)` → `false` | **эквивалентный/мёртвый**: `Temporal.since(..., { largestUnit: "year" })` не выдаёт `weeks` (21 день приходит как `days`), ветка не исполняется |
| `:85:9`, `:85:45` | 2 | NaN-guard убран | **эквивалентный**: тот же `catch` возвращает `"—"` |

Убиты правками: дефолт `"—"` (тест без кастомного default), знак для будущих дат, ветки years/months/days/hours/minutes, `hour12: false`.

## shiki.ts — 10 оставшихся (все эквивалентные в unit-окружении)

| строка | N | вердикт |
| --- | ---: | --- |
| `:26:57` fallback `"text"` → `""` | 1 | **эквивалентный**: shiki нормализует пустой lang в тот же текстовый рендер (проверено пробником: тест `unknown === text` остаётся зелёным) |
| `:31:19` `transformers: []` | 1 | **эквивалентный**: пустой/инертный трансформер не меняет HTML |
| `:41:15`, `:41:27`, `:41:68` ключ кэша (`&&`, длина, `update("")`) | 3 | **эквивалентные в тестах**: `next/cache` в unit-окружении — pass-through, коллизия ключа не наблюдается. В проде это реальный риск; закрывается интеграционным тестом с живым Next-кэшем |
| `:45:6` префикс ключа | 1 | **эквивалентный**: префикс не наблюдаем |
| `:46:5`, `:47:19`, `:48:13`, `:48:14` `revalidate`/`tags` | 4 | **эквивалентные**: инвалидация по тегу/политика кэша не проверяются в unit |

Убиты правками: `isKnownLang` (py ≠ plain text), дефолтный `typescript`, неизвестный язык не падает.

## optimizers.ts — 73 оставшихся

| строки | N | вердикт |
| --- | ---: | --- |
| `:22-31` (`isAiTextLike`) | 11 | **эквивалентные**: Date/RegExp-гарды и `return true/false` не меняют итог — объект без text/content/output уходит в `JSON.stringify`, массив/строка обрабатываются следующими ветками |
| `:62-67` (`optimize` branch) | 9 | **слабые ассерты / частично no coverage**: `.js/.jsx/.mts/.cts` и `>=5000` не различаются; `optimizers.test.ts:54-71` не проверяет скелетон, а short-doc тест ловит только `> 5000 → true` |
| `:77:9` IP regex | 7 | **эквивалентные для текущего входа**: альтернативные классы (`25[^0-5]`, `2[^0-4]`, `\D`) всё ещё матчат `192.168.0.1`; нужен корпус граничных IP (255.x, 0.x), чтобы убить |
| `:84:25` license regex | 6 | **слабые**: тест `optimizers.test.ts:28-34` — заголовок в начале файла; `^\s*`/`\S*` и ленивые квантификаторы неразличимы, лицензия после кода не проверяется |
| `:112-115` body node types | 4 | **эквивалентные для TS-фикстуры**: мутируются типы, которых нет в тестовом теле (`function_body`, `do_block`, ...) |
| `:121:45` длина тела | 3 | **слабые**: одно тело в тесте; `true`/`>=60`/`+` дают тот же результат для него |
| `:125-134` обход/сортировка | 3 | **слабые/эквивалентные**: один диапазон; порядок сортировки не наблюдается, лишний `childCount` даёт `null` и отсекается guard |
| `:146-148` finally | 3 | **эквивалентные**: удаление tree/parser не влияет на вывод |
| `:153`, `:157`, `:159`, `:160` truncate | 18 | **слабые**: тесты `:36-52` проверяют только маркер, поэтому regex-мутации, сохраняющие маркер, проходят |
| `:90`, `:106` | 2 | **no coverage**: неизвестное расширение и `tree == null` не исполняются |
| `:170-185` (`unwrapAiText`) | 6 | **эквивалентные**: string/object-ветки дают тот же результат через `String`/`JSON.stringify` |

Убиты правками: точный вывод `redactSecrets` (IP-lookbehind, однобуквенный email, JWT-кавычка), skeletonizer (тело функции заменяется, подпись цела), short non-source документ.

## staging.service.ts — без изменений

7 survived / 33 no-coverage остаются: сервис не исполняется в тестах (`stageGeneratedFix`), план покрытия — отдельная задача (см. отчёт).

## Instrumenter caveat: `as const` hides the operand

`@stryker-mutator/instrumenter@10.1.1` lists `TSAsExpression` in `tsTypeAnnotationNodeTypes`, so
`shouldSkip()` calls `path.skip()` on the whole operand. A file ending in `} as const;` is instrumented
as if the expression were not there: `project-policy.ts` produced 17 mutants instead of 594 until the
assertion was replaced with plain `};` (object still inferred, `type-check` clean).

Measured blast radius at the time: 21 files under the `mutate` globs contain `as const` (4
`*.service.ts`, 4 under `src/server/utils`, 13 under `src/shared/lib`), and 25 more `.service.ts` files
use `as` casts that hide their operand. Their campaign MSIs are *understated*, not wrong about the code.
Re-run after removing the assertion, or upgrade the instrumenter when upstream drops `TSAsExpression`
from that list. Removing `as const` is only safe when nothing depends on the readonly/literal type —
`type-check` is the check.


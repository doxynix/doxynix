# Test matrix

Generated 2026-12-12 by `bun run test:matrix`. Do not hand-edit.

- MSI is Stryker's own score: `killed / total mutants`; no-coverage counts against it.
- Coverage is per **source file** (Vitest reports per source, not per test). `N/A` means the
  source is excluded from coverage or the matrix was built from a scoped run.
- `it blocks` counts `it(`/`test(`/`.each` calls in the file; a parameterised test expands to more
  cases at runtime, so this is a lower bound, not a test count.



## Colocated tests

| test file | subject | it blocks | lines | branches | mutants killed / survived / no-cov | total |
|---|---|---|---|---|---|---|
| `apps/web/src/app/_components/realtime-payloads.test.ts` | `apps/web/src/app/_components/realtime-payloads.ts` | 13 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/app/_components/realtime/analysis-progress.test.ts` | `apps/web/src/app/_components/realtime/analysis-progress.ts` | 3 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/app/_components/realtime/deps.test.ts` | `apps/web/src/app/_components/realtime/deps.ts` | 4 | 100.0% | 100.0% | 3 / 0 / 0 | 3 total
| `apps/web/src/app/_components/realtime/handlers/account.test.ts` | `apps/web/src/app/_components/realtime/handlers/account.ts` | 6 | 100.0% | 100.0% | 7 / 0 / 0 | 7 total
| `apps/web/src/app/_components/realtime/handlers/agent.test.ts` | `apps/web/src/app/_components/realtime/handlers/agent.ts` | 3 | 100.0% | 100.0% | 3 / 0 / 0 | 3 total
| `apps/web/src/app/_components/realtime/handlers/analysis.test.ts` | — | 5 | N/A | N/A | N/A (not run) | N/A
| `apps/web/src/app/_components/realtime/handlers/notifications.test.ts` | — | 6 | N/A | N/A | 18 / 5 / 0 | 23 total
| `apps/web/src/app/_components/realtime/handlers/repos.test.ts` | `apps/web/src/app/_components/realtime/handlers/repos.ts` | 3 | 100.0% | 100.0% | 4 / 0 / 0 | 4 total
| `apps/web/src/app/_components/realtime/handlers/system.test.ts` | `apps/web/src/app/_components/realtime/handlers/system.ts` | 3 | 100.0% | 100.0% | 4 / 0 / 0 | 4 total
| `apps/web/src/app/_components/realtime/realtime-handlers.test.ts` | `apps/web/src/app/_components/realtime/realtime-handlers.ts` | 9 | 100.0% | 100.0% | 3 / 0 / 0 | 3 total
| `apps/web/src/app/api/agent/chat/route.test.ts` | `apps/web/src/app/api/agent/chat/route.ts` | 37 | 100.0% | 98.2% | 197 / 25 / 0 | 222 total
| `apps/web/src/app/api/blob/upload/route.test.ts` | `apps/web/src/app/api/blob/upload/route.ts` | 13 | 100.0% | 91.7% | 77 / 23 / 0 | 100 total
| `apps/web/src/app/api/docs-chat/route.test.ts` | `apps/web/src/app/api/docs-chat/route.ts` | 15 | 97.3% | 95.2% | 83 / 13 / 4 | 100 total
| `apps/web/src/app/api/github/setup/route.test.ts` | `apps/web/src/app/api/github/setup/route.ts` | 9 | 100.0% | 87.5% | 29 / 9 / 0 | 38 total
| `apps/web/src/app/api/mcp/mcp-utils.test.ts` | `apps/web/src/app/api/mcp/mcp-utils.ts` | 4 | 93.3% | 87.5% | N/A (not run) | N/A
| `apps/web/src/app/api/mcp/route.test.ts` | `apps/web/src/app/api/mcp/route.ts` | 17 | 100.0% | 100.0% | 41 / 7 / 0 | 48 total
| `apps/web/src/app/api/proxy/proxy-request.schema.test.ts` | `apps/web/src/app/api/proxy/proxy-request.schema.ts` | 8 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/app/api/proxy/route.test.ts` | `apps/web/src/app/api/proxy/route.ts` | 18 | 100.0% | 97.4% | N/A (not run) | N/A
| `apps/web/src/app/api/realtime/auth/route.test.ts` | `apps/web/src/app/api/realtime/auth/route.ts` | 4 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/app/api/search/route.test.ts` | `apps/web/src/app/api/search/route.ts` | 1 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/app/api/status/route.test.ts` | `apps/web/src/app/api/status/route.ts` | 4 | 100.0% | 100.0% | 38 / 2 / 0 | 40 total
| `apps/web/src/app/api/webhooks/github/action/route.test.ts` | `apps/web/src/app/api/webhooks/github/action/route.ts` | 16 | 100.0% | 93.8% | 74 / 3 / 1 | 78 total
| `apps/web/src/app/api/webhooks/github/route.test.ts` | `apps/web/src/app/api/webhooks/github/route.ts` | 19 | 100.0% | 100.0% | 124 / 2 / 0 | 126 total
| `apps/web/src/app/api/webhooks/resend/route.test.ts` | `apps/web/src/app/api/webhooks/resend/route.ts` | 21 | 98.3% | 96.0% | 140 / 18 / 3 | 161 total
| `apps/web/src/app/api/webhooks/stripe/route.test.ts` | `apps/web/src/app/api/webhooks/stripe/route.ts` | 3 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/app/api/webhooks/stripe/route.wiring.test.ts` | — | 1 | N/A | N/A | N/A (not run) | N/A
| `apps/web/src/app/llms-full.txt/route.test.ts` | `apps/web/src/app/llms-full.txt/route.ts` | 3 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/app/llms.txt/route.test.ts` | `apps/web/src/app/llms.txt/route.ts` | 3 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/entities/api-key/model/api-keys.utils.test.ts` | `apps/web/src/entities/api-key/model/api-keys.utils.ts` | 3 | 100.0% | 100.0% | 12 / 0 / 0 | 12 total
| `apps/web/src/entities/notification/model/notification-filters.utils.test.ts` | `apps/web/src/entities/notification/model/notification-filters.utils.ts` | 5 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/entities/repo/model/editor-extensions.test.ts` | `apps/web/src/entities/repo/model/editor-extensions.ts` | 2 | N/A | N/A | N/A (not run) | N/A
| `apps/web/src/entities/repo/model/editor-language-loader.test.ts` | `apps/web/src/entities/repo/model/editor-language-loader.ts` | 3 | 100.0% | 83.3% | N/A (not run) | N/A
| `apps/web/src/entities/repo/model/editor-mode.test.ts` | `apps/web/src/entities/repo/model/editor-mode.ts` | 1 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/entities/repo/model/get-health-color.test.ts` | `apps/web/src/entities/repo/model/get-health-color.ts` | 6 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/entities/repo/model/git-metrics.test.ts` | `apps/web/src/entities/repo/model/git-metrics.ts` | 6 | 100.0% | 100.0% | 45 / 0 / 0 | 45 total
| `apps/web/src/entities/repo/model/repo-setup-utils.test.ts` | `apps/web/src/entities/repo/model/repo-setup-utils.ts` | 26 | 98.8% | 94.7% | N/A (not run) | N/A
| `apps/web/src/entities/repo/model/repo-workspace-navigation.test.ts` | `apps/web/src/entities/repo/model/repo-workspace-navigation.ts` | 10 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/entities/repo/model/stat-delta.test.ts` | `apps/web/src/entities/repo/model/stat-delta.ts` | 4 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/entities/repo/model/todo-markers.test.ts` | `apps/web/src/entities/repo/model/todo-markers.ts` | 12 | 100.0% | 88.9% | N/A (not run) | N/A
| `apps/web/src/entities/repo/model/use-node-context.test.ts` | `apps/web/src/entities/repo/model/use-node-context.ts` | 5 | 100.0% | 100.0% | 2 / 0 / 0 | 2 total
| `apps/web/src/entities/repo/model/use-repo-actions.test.ts` | `apps/web/src/entities/repo/model/use-repo-actions.ts` | 8 | 100.0% | 100.0% | 34 / 0 / 0 | 34 total
| `apps/web/src/entities/repo/model/use-repo-branch.test.ts` | `apps/web/src/entities/repo/model/use-repo-branch.ts` | 7 | 100.0% | 100.0% | 8 / 0 / 0 | 8 total
| `apps/web/src/entities/repo/model/use-repo-params.test.ts` | `apps/web/src/entities/repo/model/use-repo-params.ts` | 7 | 100.0% | 100.0% | 11 / 0 / 0 | 11 total
| `apps/web/src/entities/repo/model/use-repo-selection.test.ts` | `apps/web/src/entities/repo/model/use-repo-selection.ts` | 16 | 100.0% | 100.0% | 47 / 0 / 0 | 47 total
| `apps/web/src/entities/repo/model/use-repo-tree-data.test.ts` | `apps/web/src/entities/repo/model/use-repo-tree-data.ts` | 9 | 100.0% | 100.0% | 4 / 0 / 0 | 4 total
| `apps/web/src/features/admin/model/next-role.test.ts` | `apps/web/src/features/admin/model/next-role.ts` | 1 | 100.0% | 100.0% | 7 / 0 / 0 | 7 total
| `apps/web/src/features/admin/model/use-admin-user-actions.test.ts` | `apps/web/src/features/admin/model/use-admin-user-actions.ts` | 8 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/features/admin/model/use-banned-email-actions.test.ts` | `apps/web/src/features/admin/model/use-banned-email-actions.ts` | 4 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/features/agent/model/history-window.test.ts` | `apps/web/src/features/agent/model/history-window.ts` | 15 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/features/agent/model/tool-context.test.ts` | `apps/web/src/features/agent/model/tool-context.ts` | 11 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/features/agent/model/use-agent-session-actions.test.ts` | `apps/web/src/features/agent/model/use-agent-session-actions.ts` | 5 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/features/agent/ui/agent-stack-trace.test.ts` | — | 2 | N/A | N/A | N/A (not run) | N/A
| `apps/web/src/features/auth/model/magic-link.test.ts` | `apps/web/src/features/auth/model/magic-link.ts` | 3 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/features/auth/model/passkey.test.ts` | `apps/web/src/features/auth/model/passkey.ts` | 9 | 100.0% | 100.0% | 25 / 3 / 0 | 28 total
| `apps/web/src/features/auth/model/two-factor-code.test.ts` | `apps/web/src/features/auth/model/two-factor-code.ts` | 3 | 100.0% | 100.0% | 1 / 0 / 0 | 1 total
| `apps/web/src/features/auth/model/use-sign-in-submission.test.ts` | `apps/web/src/features/auth/model/use-sign-in-submission.ts` | 18 | 100.0% | 100.0% | 70 / 14 / 0 | 85 total
| `apps/web/src/features/auth/model/use-two-factor-verification.test.ts` | `apps/web/src/features/auth/model/use-two-factor-verification.ts` | 13 | 100.0% | 100.0% | 44 / 2 / 0 | 46 total
| `apps/web/src/features/high-five/model/high-five-filters.test.ts` | `apps/web/src/features/high-five/model/high-five-filters.ts` | 6 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/features/manage-subscription/model/usage-forecast.test.ts` | `apps/web/src/features/manage-subscription/model/usage-forecast.ts` | 12 | 98.3% | 100.0% | N/A (not run) | N/A
| `apps/web/src/features/manage-subscription/model/usage-format.test.ts` | `apps/web/src/features/manage-subscription/model/usage-format.ts` | 6 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/features/manage-subscription/model/use-subscription-actions.test.ts` | `apps/web/src/features/manage-subscription/model/use-subscription-actions.ts` | 5 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/features/notifications/model/notification-cache.test.ts` | `apps/web/src/features/notifications/model/notification-cache.ts` | 25 | 100.0% | 100.0% | 97 / 1 / 0 | 98 total
| `apps/web/src/features/notifications/model/use-notification-actions.test.ts` | `apps/web/src/features/notifications/model/use-notification-actions.ts` | 24 | 100.0% | 100.0% | 95 / 14 / 1 | 110 total
| `apps/web/src/features/repo-analytics/model/dashboard-parsers.test.ts` | `apps/web/src/features/repo-analytics/model/dashboard-parsers.ts` | 4 | N/A | N/A | 7 / 0 / 0 | 7 total
| `apps/web/src/features/repo-code-viewer/model/repo-code-view.test.ts` | `apps/web/src/features/repo-code-viewer/model/repo-code-view.ts` | 5 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/features/repo-docs-viewer/model/floating-card-stats.test.ts` | `apps/web/src/features/repo-docs-viewer/model/floating-card-stats.ts` | 4 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/features/repo-map/model/match-repo-map-nodes.test.ts` | `apps/web/src/features/repo-map/model/match-repo-map-nodes.ts` | 9 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/features/repo-map/model/node-connections.test.ts` | `apps/web/src/features/repo-map/model/node-connections.ts` | 11 | 100.0% | 100.0% | 45 / 0 / 0 | 45 total
| `apps/web/src/features/repo-map/model/repo-map-hover.test.ts` | `apps/web/src/features/repo-map/model/repo-map-hover.ts` | 11 | 96.3% | 96.7% | N/A (not run) | N/A
| `apps/web/src/features/repo-map/model/use-map-commands.test.ts` | `apps/web/src/features/repo-map/model/use-map-commands.ts` | 7 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/features/repo-map/model/use-map-layout.test.ts` | `apps/web/src/features/repo-map/model/use-map-layout.ts` | 33 | 100.0% | 96.5% | N/A (not run) | N/A
| `apps/web/src/features/repo-map/model/use-parent-groups.test.ts` | `apps/web/src/features/repo-map/model/use-parent-groups.ts` | 10 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/features/repo-map/model/use-repo-map-hotkeys.test.ts` | `apps/web/src/features/repo-map/model/use-repo-map-hotkeys.ts` | 10 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/features/repo-pulls/model/pr-details.test.ts` | `apps/web/src/features/repo-pulls/model/pr-details.ts` | 6 | 100.0% | 100.0% | 38 / 0 / 0 | 38 total
| `apps/web/src/features/repo-pulls/model/use-pr-details.test.ts` | `apps/web/src/features/repo-pulls/model/use-pr-details.ts` | 18 | 100.0% | 90.6% | 79 / 7 / 1 | 87 total
| `apps/web/src/features/repo-setup/model/analysis-display.test.ts` | `apps/web/src/features/repo-setup/model/analysis-display.ts` | 9 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/features/repo-setup/model/analysis-payload.test.ts` | `apps/web/src/features/repo-setup/model/analysis-payload.ts` | 3 | 100.0% | 100.0% | 14 / 0 / 0 | 14 total
| `apps/web/src/features/repo-setup/model/realtime-parsers.test.ts` | `apps/web/src/features/repo-setup/model/realtime-parsers.ts` | 7 | N/A | N/A | 4 / 0 / 0 | 4 total
| `apps/web/src/features/repo-setup/model/terminal-logs.test.ts` | `apps/web/src/features/repo-setup/model/terminal-logs.ts` | 17 | 100.0% | 97.4% | N/A (not run) | N/A
| `apps/web/src/features/repo-setup/model/use-repo-analysis-launch.test.ts` | `apps/web/src/features/repo-setup/model/use-repo-analysis-launch.ts` | 12 | 100.0% | 100.0% | 35 / 2 / 0 | 37 total
| `apps/web/src/features/repo-setup/model/use-repo-setup.test.ts` | `apps/web/src/features/repo-setup/model/use-repo-setup.ts` | 6 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/features/repo-setup/model/use-terminal-logs.test.ts` | `apps/web/src/features/repo-setup/model/use-terminal-logs.ts` | 6 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/features/repo/model/file-diff.test.ts` | `apps/web/src/features/repo/model/file-diff.ts` | 4 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/features/settings/model/api-keys/use-api-key-actions.test.ts` | `apps/web/src/features/settings/model/api-keys/use-api-key-actions.ts` | 7 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/features/settings/model/appearance/code-samples.test.ts` | `apps/web/src/features/settings/model/appearance/code-samples.ts` | 4 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/features/settings/model/appearance/use-appearance-sync.test.ts` | `apps/web/src/features/settings/model/appearance/use-appearance-sync.ts` | 6 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/features/settings/model/profile/avatar-utils.test.ts` | `apps/web/src/features/settings/model/profile/avatar-utils.ts` | 16 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/features/settings/model/profile/use-profile-actions.test.ts` | `apps/web/src/features/settings/model/profile/use-profile-actions.ts` | 15 | 97.0% | 75.0% | 94 / 16 / 5 | 117 total
| `apps/web/src/features/short-links/model/use-short-links-hotkey.test.ts` | `apps/web/src/features/short-links/model/use-short-links-hotkey.ts` | 5 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/features/shortcuts/model/use-shortcuts-hotkey.test.ts` | `apps/web/src/features/shortcuts/model/use-shortcuts-hotkey.ts` | 5 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/features/workspace/model/use-member-actions.test.ts` | `apps/web/src/features/workspace/model/use-member-actions.ts` | 5 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/instrumentation-client.test.ts` | `apps/web/src/instrumentation-client.ts` | 4 | N/A | N/A | N/A (not run) | N/A
| `apps/web/src/sentry.edge.config.test.ts` | — | 4 | N/A | N/A | N/A (not run) | N/A
| `apps/web/src/sentry.server.config.test.ts` | — | 4 | N/A | N/A | N/A (not run) | N/A
| `apps/web/src/server/core/ai/ai-constants.test.ts` | `apps/web/src/server/core/ai/ai-constants.ts` | 10 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/core/ai/docs-chat.prompt.test.ts` | `apps/web/src/server/core/ai/docs-chat.prompt.ts` | 4 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/core/ai/docs-chat.tool.test.ts` | `apps/web/src/server/core/ai/docs-chat.tool.ts` | 4 | 100.0% | 83.3% | N/A (not run) | N/A
| `apps/web/src/server/core/ai/schema-mismatch.test.ts` | `apps/web/src/server/core/ai/schema-mismatch.ts` | 2 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/core/api-error.test.ts` | `apps/web/src/server/core/api-error.ts` | 49 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/core/app-logger.prod.test.ts` | — | 4 | N/A | N/A | N/A (not run) | N/A
| `apps/web/src/server/core/app-logger.test.ts` | `apps/web/src/server/core/app-logger.ts` | 10 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/core/audit-filters.test.ts` | `apps/web/src/server/core/audit-filters.ts` | 8 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/core/audit-operations.test.ts` | `apps/web/src/server/core/audit-operations.ts` | 5 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/core/auth/api-key-scopes.test.ts` | `apps/web/src/server/core/auth/api-key-scopes.ts` | 6 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/core/auth/auth-adapter.test.ts` | `apps/web/src/server/core/auth/auth-adapter.ts` | 42 | 99.0% | 97.9% | 135 / 23 / 0 | 158 total
| `apps/web/src/server/core/auth/config.test.ts` | — | 28 | N/A | N/A | N/A (not run) | N/A
| `apps/web/src/server/core/auth/email.test.ts` | — | 4 | N/A | N/A | N/A (not run) | N/A
| `apps/web/src/server/core/auth/hooks.test.ts` | — | 29 | N/A | N/A | N/A (not run) | N/A
| `apps/web/src/server/core/auth/magic-link-send.test.ts` | — | 9 | N/A | N/A | N/A (not run) | N/A
| `apps/web/src/server/core/auth/resolve-session.test.ts` | `apps/web/src/server/core/auth/resolve-session.ts` | 9 | 100.0% | 91.7% | N/A (not run) | N/A
| `apps/web/src/server/core/auth/sign-in-guard.test.ts` | — | 15 | N/A | N/A | N/A (not run) | N/A
| `apps/web/src/server/core/auth/verify-api-key.test.ts` | `apps/web/src/server/core/auth/verify-api-key.ts` | 17 | 96.5% | 90.9% | 79 / 3 / 1 | 83 total
| `apps/web/src/server/core/billing/seat-preview.test.ts` | `apps/web/src/server/core/billing/seat-preview.ts` | 8 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/core/billing/seat-sync.test.ts` | `apps/web/src/server/core/billing/seat-sync.ts` | 14 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/core/billing/stripe-client.test.ts` | `apps/web/src/server/core/billing/stripe-client.ts` | 5 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/core/db.audit.test.ts` | — | 15 | N/A | N/A | N/A (not run) | N/A
| `apps/web/src/server/core/db.background.fallback.test.ts` | — | 2 | N/A | N/A | N/A (not run) | N/A
| `apps/web/src/server/core/db.background.local.test.ts` | — | 2 | N/A | N/A | N/A (not run) | N/A
| `apps/web/src/server/core/db.background.test.ts` | — | 5 | N/A | N/A | N/A (not run) | N/A
| `apps/web/src/server/core/db.pool.test.ts` | — | 6 | N/A | N/A | N/A (not run) | N/A
| `apps/web/src/server/core/db.transaction.test.ts` | — | 5 | N/A | N/A | N/A (not run) | N/A
| `apps/web/src/server/core/entitlements.test.ts` | `apps/web/src/server/core/entitlements.ts` | 23 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/core/field-encryption/cipher.test.ts` | `apps/web/src/server/core/field-encryption/cipher.ts` | 18 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/core/field-encryption/config.no-salt.test.ts` | — | 4 | N/A | N/A | N/A (not run) | N/A
| `apps/web/src/server/core/field-encryption/config.test.ts` | `apps/web/src/server/core/field-encryption/config.ts` | 7 | N/A | N/A | N/A (not run) | N/A
| `apps/web/src/server/core/field-encryption/extension.test.ts` | `apps/web/src/server/core/field-encryption/extension.ts` | 15 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/core/field-encryption/field-encryption.surface.test.ts` | — | 6 | N/A | N/A | N/A (not run) | N/A
| `apps/web/src/server/core/field-encryption/keyring.test.ts` | `apps/web/src/server/core/field-encryption/keyring.ts` | 7 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/core/field-encryption/rewrite.test.ts` | `apps/web/src/server/core/field-encryption/rewrite.ts` | 70 | 95.8% | 91.5% | N/A (not run) | N/A
| `apps/web/src/server/core/field-encryption/traverse.test.ts` | `apps/web/src/server/core/field-encryption/traverse.ts` | 8 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/core/git/clone.test.ts` | `apps/web/src/server/core/git/clone.ts` | 10 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/core/git/parse-url.test.ts` | `apps/web/src/server/core/git/parse-url.ts` | 9 | 91.1% | 88.2% | N/A (not run) | N/A
| `apps/web/src/server/core/github/github-access-token.test.ts` | `apps/web/src/server/core/github/github-access-token.ts` | 18 | 100.0% | 100.0% | 82 / 25 / 0 | 107 total
| `apps/web/src/server/core/github/github-api.test.ts` | `apps/web/src/server/core/github/github-api.ts` | 51 | 100.0% | 99.0% | 286 / 76 / 1 | 363 total
| `apps/web/src/server/core/github/github-client.octokit-config.test.ts` | — | 8 | N/A | N/A | N/A (not run) | N/A
| `apps/web/src/server/core/github/github-client.test.ts` | `apps/web/src/server/core/github/github-client.ts` | 22 | 100.0% | 100.0% | 81 / 16 / 18 | 115 total
| `apps/web/src/server/core/github/github-content.test.ts` | `apps/web/src/server/core/github/github-content.ts` | 21 | 100.0% | 100.0% | 86 / 17 / 0 | 103 total
| `apps/web/src/server/core/history/retention.test.ts` | `apps/web/src/server/core/history/retention.ts` | 10 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/core/path-classify/score.test.ts` | `apps/web/src/server/core/path-classify/score.ts` | 16 | 96.8% | 96.4% | N/A (not run) | N/A
| `apps/web/src/server/core/posthog-events.test.ts` | `apps/web/src/server/core/posthog-events.ts` | 6 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/core/posthog-server.test.ts` | `apps/web/src/server/core/posthog-server.ts` | 9 | 100.0% | 85.7% | N/A (not run) | N/A
| `apps/web/src/server/core/realtime.test.ts` | `apps/web/src/server/core/realtime.ts` | 14 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/core/redis.test.ts` | `apps/web/src/server/core/redis.ts` | 29 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/core/tree-sitter/grammars.test.ts` | — | 2 | N/A | N/A | N/A (not run) | N/A
| `apps/web/src/server/core/tree-sitter/index.test.ts` | `apps/web/src/server/core/tree-sitter/index.ts` | 12 | 100.0% | 89.5% | N/A (not run) | N/A
| `apps/web/src/server/core/tree-sitter/parse-source.test.ts` | — | 3 | N/A | N/A | N/A (not run) | N/A
| `apps/web/src/server/core/tree-sitter/query-cache.test.ts` | `apps/web/src/server/core/tree-sitter/query-cache.ts` | 5 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/core/trpc/context.test.ts` | `apps/web/src/server/core/trpc/context.ts` | 11 | 100.0% | 95.5% | 52 / 5 / 0 | 57 total
| `apps/web/src/server/core/trpc/init.test.ts` | `apps/web/src/server/core/trpc/init.ts` | 43 | 98.8% | 97.1% | 142 / 38 / 4 | 184 total
| `apps/web/src/server/core/trpc/server.test.ts` | `apps/web/src/server/core/trpc/server.ts` | 18 | 100.0% | 91.7% | 80 / 8 / 2 | 90 total
| `apps/web/src/server/core/usage/price.test.ts` | `apps/web/src/server/core/usage/price.ts` | 11 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/core/usage/usage.mapper.test.ts` | `apps/web/src/server/core/usage/usage.mapper.ts` | 5 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/core/usage/usage.test.ts` | `apps/web/src/server/core/usage/usage.ts` | 23 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/core/workspaces/personal-workspace.test.ts` | `apps/web/src/server/core/workspaces/personal-workspace.ts` | 10 | 100.0% | 100.0% | 32 / 0 / 0 | 32 total
| `apps/web/src/server/core/workspaces/resolve-workspace.test.ts` | `apps/web/src/server/core/workspaces/resolve-workspace.ts` | 17 | 100.0% | 100.0% | 57 / 6 / 0 | 63 total
| `apps/web/src/server/core/workspaces/send-workspace-invite.test.ts` | `apps/web/src/server/core/workspaces/send-workspace-invite.ts` | 6 | 100.0% | 75.0% | 38 / 0 / 0 | 38 total
| `apps/web/src/server/domain/ai/ai-tools.test.ts` | `apps/web/src/server/domain/ai/ai-tools.ts` | 35 | 97.4% | 90.0% | N/A (not run) | N/A
| `apps/web/src/server/domain/github-mention-reply.test.ts` | `apps/web/src/server/domain/github-mention-reply.ts` | 15 | 0.0% | 0.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/agent/agent-storage.test.ts` | `apps/web/src/server/modules/agent/agent-storage.ts` | 7 | 87.9% | 76.2% | N/A (not run) | N/A
| `apps/web/src/server/modules/agent/agent.mapper.test.ts` | `apps/web/src/server/modules/agent/agent.mapper.ts` | 5 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/agent/agent.service.test.ts` | `apps/web/src/server/modules/agent/agent.service.ts` | 17 | 100.0% | 100.0% | 69 / 0 / 0 | 69 total
| `apps/web/src/server/modules/agent/agent.tools.test.ts` | `apps/web/src/server/modules/agent/agent.tools.ts` | 28 | 100.0% | 100.0% | 275 / 141 / 0 | 416 total
| `apps/web/src/server/modules/agent/tasks/agent-github-reply.task.test.ts` | `apps/web/src/server/modules/agent/tasks/agent-github-reply.task.ts` | 20 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/admin-review.schemas.test.ts` | `apps/web/src/server/modules/analysis/admin-review.schemas.ts` | 5 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/admin-review.service.test.ts` | `apps/web/src/server/modules/analysis/admin-review.service.ts` | 16 | 100.0% | 100.0% | 82 / 0 / 0 | 82 total
| `apps/web/src/server/modules/analysis/ai/ai-pipeline.order.test.ts` | — | 2 | N/A | N/A | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/ai/ai-pipeline.test.ts` | `apps/web/src/server/modules/analysis/ai/ai-pipeline.ts` | 12 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/ai/architect-stage.test.ts` | `apps/web/src/server/modules/analysis/ai/architect-stage.ts` | 9 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/ai/llm-limiter.test.ts` | `apps/web/src/server/modules/analysis/ai/llm-limiter.ts` | 28 | 96.2% | 93.5% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/ai/mapper-stage.test.ts` | `apps/web/src/server/modules/analysis/ai/mapper-stage.ts` | 8 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/ai/prompts-refactored.test.ts` | `apps/web/src/server/modules/analysis/ai/prompts-refactored.ts` | 51 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/ai/safety-context.test.ts` | `apps/web/src/server/modules/analysis/ai/safety-context.ts` | 32 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/ai/sentinel-stage.test.ts` | `apps/web/src/server/modules/analysis/ai/sentinel-stage.ts` | 9 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/ai/tokenizer.test.ts` | `apps/web/src/server/modules/analysis/ai/tokenizer.ts` | 8 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/ai/writer-orchestrator.test.ts` | `apps/web/src/server/modules/analysis/ai/writer-orchestrator.ts` | 30 | 100.0% | 98.9% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/ai/writer-runner.test.ts` | `apps/web/src/server/modules/analysis/ai/writer-runner.ts` | 10 | 100.0% | 75.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/ai/writer-tasks.test.ts` | `apps/web/src/server/modules/analysis/ai/writer-tasks.ts` | 25 | 100.0% | 97.6% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/analysis-docs.router.test.ts` | `apps/web/src/server/modules/analysis/analysis-docs.router.ts` | 3 | 54.5% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/analysis-latest.schemas.test.ts` | `apps/web/src/server/modules/analysis/analysis-latest.schemas.ts` | 11 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/analysis-pr-fixes.router.test.ts` | `apps/web/src/server/modules/analysis/analysis-pr-fixes.router.ts` | 3 | 31.3% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/analysis-repo.router.test.ts` | `apps/web/src/server/modules/analysis/analysis-repo.router.ts` | 3 | 40.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/analysis.context.test.ts` | `apps/web/src/server/modules/analysis/analysis.context.ts` | 10 | 100.0% | 87.5% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/analysis.mapper.node-context.test.ts` | — | 5 | N/A | N/A | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/analysis.mapper.test.ts` | `apps/web/src/server/modules/analysis/analysis.mapper.ts` | 58 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/analysis.repository.test.ts` | `apps/web/src/server/modules/analysis/analysis.repository.ts` | 31 | 75.0% | 68.2% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/analysis.router.test.ts` | `apps/web/src/server/modules/analysis/analysis.router.ts` | 4 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/analysis.schemas.test.ts` | `apps/web/src/server/modules/analysis/analysis.schemas.ts` | 32 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/analysis.utils.test.ts` | `apps/web/src/server/modules/analysis/analysis.utils.ts` | 32 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/core/ai-result-normalize.test.ts` | `apps/web/src/server/modules/analysis/engine/core/ai-result-normalize.ts` | 25 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/core/analysis-result.schemas.test.ts` | `apps/web/src/server/modules/analysis/engine/core/analysis-result.schemas.ts` | 10 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/core/array-utils.test.ts` | `apps/web/src/server/modules/analysis/engine/core/array-utils.ts` | 5 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/core/call-graph.test.ts` | `apps/web/src/server/modules/analysis/engine/core/call-graph.ts` | 31 | 100.0% | 97.7% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/core/common.test.ts` | `apps/web/src/server/modules/analysis/engine/core/common.ts` | 7 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/core/entrypoints.test.ts` | `apps/web/src/server/modules/analysis/engine/core/entrypoints.ts` | 7 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/core/evidence-collector.test.ts` | `apps/web/src/server/modules/analysis/engine/core/evidence-collector.ts` | 13 | 100.0% | 97.4% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/core/evidence-derived.test.ts` | `apps/web/src/server/modules/analysis/engine/core/evidence-derived.ts` | 35 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/core/evidence-support.test.ts` | `apps/web/src/server/modules/analysis/engine/core/evidence-support.ts` | 14 | 100.0% | 95.8% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/core/evidence.test.ts` | `apps/web/src/server/modules/analysis/engine/core/evidence.ts` | 2 | 100.0% | 90.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/core/fact-collector.test.ts` | `apps/web/src/server/modules/analysis/engine/core/fact-collector.ts` | 43 | 100.0% | 97.1% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/core/file-classifier.test.ts` | `apps/web/src/server/modules/analysis/engine/core/file-classifier.ts` | 4 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/core/framework-catalog.test.ts` | `apps/web/src/server/modules/analysis/engine/core/framework-catalog.ts` | 11 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/core/graph.test.ts` | `apps/web/src/server/modules/analysis/engine/core/graph.ts` | 37 | 100.0% | 98.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/core/math-utils.test.ts` | `apps/web/src/server/modules/analysis/engine/core/math-utils.ts` | 6 | 100.0% | 75.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/core/metrics.schemas.test.ts` | `apps/web/src/server/modules/analysis/engine/core/metrics.schemas.ts` | 9 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/core/project-map-repair.test.ts` | `apps/web/src/server/modules/analysis/engine/core/project-map-repair.ts` | 3 | 92.3% | 82.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/core/project-policy.test.ts` | `apps/web/src/server/modules/analysis/engine/core/project-policy.ts` | 46 | 99.5% | 98.3% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/core/structure.test.ts` | `apps/web/src/server/modules/analysis/engine/core/structure.ts` | 7 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/core/symbol-index.test.ts` | `apps/web/src/server/modules/analysis/engine/core/symbol-index.ts` | 1 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/extractors/language-signals.test.ts` | `apps/web/src/server/modules/analysis/engine/extractors/language-signals.ts` | 4 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/extractors/openapi-inventory.test.ts` | `apps/web/src/server/modules/analysis/engine/extractors/openapi-inventory.ts` | 12 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/extractors/queries/bash.test.ts` | `apps/web/src/server/modules/analysis/engine/extractors/queries/bash.ts` | 4 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/extractors/queries/c-family.test.ts` | — | 6 | N/A | N/A | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/extractors/queries/captures.test.ts` | `apps/web/src/server/modules/analysis/engine/extractors/queries/captures.ts` | 1 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/extractors/queries/csharp.test.ts` | `apps/web/src/server/modules/analysis/engine/extractors/queries/csharp.ts` | 6 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/extractors/queries/go.test.ts` | `apps/web/src/server/modules/analysis/engine/extractors/queries/go.ts` | 6 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/extractors/queries/index.test.ts` | `apps/web/src/server/modules/analysis/engine/extractors/queries/index.ts` | 4 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/extractors/queries/java.test.ts` | `apps/web/src/server/modules/analysis/engine/extractors/queries/java.ts` | 6 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/extractors/queries/javascript.test.ts` | `apps/web/src/server/modules/analysis/engine/extractors/queries/javascript.ts` | 5 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/extractors/queries/lua.test.ts` | `apps/web/src/server/modules/analysis/engine/extractors/queries/lua.ts` | 4 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/extractors/queries/objc.test.ts` | `apps/web/src/server/modules/analysis/engine/extractors/queries/objc.ts` | 4 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/extractors/queries/php.test.ts` | `apps/web/src/server/modules/analysis/engine/extractors/queries/php.ts` | 10 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/extractors/queries/python.test.ts` | `apps/web/src/server/modules/analysis/engine/extractors/queries/python.ts` | 5 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/extractors/queries/remaining.test.ts` | — | 9 | N/A | N/A | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/extractors/queries/ruby.test.ts` | `apps/web/src/server/modules/analysis/engine/extractors/queries/ruby.ts` | 4 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/extractors/queries/rust.test.ts` | `apps/web/src/server/modules/analysis/engine/extractors/queries/rust.ts` | 5 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/extractors/queries/swift.test.ts` | `apps/web/src/server/modules/analysis/engine/extractors/queries/swift.ts` | 4 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/extractors/queries/test-utils.test.ts` | `apps/web/src/server/modules/analysis/engine/extractors/queries/test-utils.ts` | 2 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/extractors/queries/typescript.test.ts` | `apps/web/src/server/modules/analysis/engine/extractors/queries/typescript.ts` | 4 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/extractors/query-signals.test.ts` | `apps/web/src/server/modules/analysis/engine/extractors/query-signals.ts` | 20 | 100.0% | 89.7% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/extractors/regex-signal-specs.test.ts` | `apps/web/src/server/modules/analysis/engine/extractors/regex-signal-specs.ts` | 40 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/extractors/regex-signals.test.ts` | `apps/web/src/server/modules/analysis/engine/extractors/regex-signals.ts` | 28 | 100.0% | 94.3% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/extractors/security-signals.cleanup.test.ts` | — | 2 | N/A | N/A | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/extractors/security-signals.test.ts` | `apps/web/src/server/modules/analysis/engine/extractors/security-signals.ts` | 9 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/extractors/tree-sitter-signals.test.ts` | `apps/web/src/server/modules/analysis/engine/extractors/tree-sitter-signals.ts` | 21 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/extractors/ts-static-hints.test.ts` | `apps/web/src/server/modules/analysis/engine/extractors/ts-static-hints.ts` | 8 | 100.0% | 94.7% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/extractors/typescript-signals.test.ts` | `apps/web/src/server/modules/analysis/engine/extractors/typescript-signals.ts` | 8 | 100.0% | 90.9% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/metrics/code-counter.test.ts` | `apps/web/src/server/modules/analysis/engine/metrics/code-counter.ts` | 20 | 98.5% | 97.5% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/metrics/code-metric-formulas.test.ts` | `apps/web/src/server/modules/analysis/engine/metrics/code-metric-formulas.ts` | 9 | 97.0% | 90.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/metrics/code-metric-scan.test.ts` | `apps/web/src/server/modules/analysis/engine/metrics/code-metric-scan.ts` | 9 | 100.0% | 93.8% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/metrics/code-metrics.test.ts` | `apps/web/src/server/modules/analysis/engine/metrics/code-metrics.ts` | 10 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/metrics/common-metrics.test.ts` | `apps/web/src/server/modules/analysis/engine/metrics/common-metrics.ts` | 10 | 95.8% | 92.7% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/metrics/complexity.test.ts` | `apps/web/src/server/modules/analysis/engine/metrics/complexity.ts` | 6 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/metrics/duplication-metrics.test.ts` | `apps/web/src/server/modules/analysis/engine/metrics/duplication-metrics.ts` | 9 | 100.0% | 92.8% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/pipeline/artifacts.test.ts` | `apps/web/src/server/modules/analysis/engine/pipeline/artifacts.ts` | 8 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/pipeline/documentation-input-sections.test.ts` | `apps/web/src/server/modules/analysis/engine/pipeline/documentation-input-sections.ts` | 5 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/pipeline/documentation-input.test.ts` | `apps/web/src/server/modules/analysis/engine/pipeline/documentation-input.ts` | 1 | 91.7% | 33.3% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/pipeline/report-helpers.test.ts` | `apps/web/src/server/modules/analysis/engine/pipeline/report-helpers.ts` | 4 | 96.7% | 92.3% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/engine/pipeline/risk-model.test.ts` | `apps/web/src/server/modules/analysis/engine/pipeline/risk-model.ts` | 1 | 100.0% | 92.8% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/fixes.mapper.test.ts` | `apps/web/src/server/modules/analysis/fixes.mapper.ts` | 14 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/logic/analysis-context-memo.test.ts` | `apps/web/src/server/modules/analysis/logic/analysis-context-memo.ts` | 3 | 100.0% | 75.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/logic/analysis-context.test.ts` | `apps/web/src/server/modules/analysis/logic/analysis-context.ts` | 12 | 100.0% | 90.5% | 76 / 8 / 0 | 84 total
| `apps/web/src/server/modules/analysis/logic/analysis-progress.test.ts` | `apps/web/src/server/modules/analysis/logic/analysis-progress.ts` | 8 | 100.0% | 100.0% | 46 / 0 / 0 | 46 total
| `apps/web/src/server/modules/analysis/logic/analysis-scoring.test.ts` | `apps/web/src/server/modules/analysis/logic/analysis-scoring.ts` | 16 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/logic/analyze-context-builder.test.ts` | `apps/web/src/server/modules/analysis/logic/analyze-context-builder.ts` | 13 | 100.0% | 100.0% | 39 / 1 / 0 | 40 total
| `apps/web/src/server/modules/analysis/logic/architect-digest.test.ts` | `apps/web/src/server/modules/analysis/logic/architect-digest.ts` | 5 | 96.5% | 87.5% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/logic/brief.test.ts` | `apps/web/src/server/modules/analysis/logic/brief.ts` | 6 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/logic/comment-poster.test.ts` | `apps/web/src/server/modules/analysis/logic/comment-poster.ts` | 29 | 100.0% | 94.0% | 221 / 18 / 0 | 239 total
| `apps/web/src/server/modules/analysis/logic/context-manager.test.ts` | `apps/web/src/server/modules/analysis/logic/context-manager.ts` | 20 | 99.2% | 99.2% | 296 / 9 / 2 | 307 total
| `apps/web/src/server/modules/analysis/logic/diff-node-mapper.test.ts` | `apps/web/src/server/modules/analysis/logic/diff-node-mapper.ts` | 7 | 97.0% | 94.4% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/logic/differential-analyzer.test.ts` | `apps/web/src/server/modules/analysis/logic/differential-analyzer.ts` | 33 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/logic/doc-priority.test.ts` | `apps/web/src/server/modules/analysis/logic/doc-priority.ts` | 7 | 100.0% | 75.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/logic/doc-section-matcher.test.ts` | `apps/web/src/server/modules/analysis/logic/doc-section-matcher.ts` | 15 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/logic/document-file-preview.test.ts` | `apps/web/src/server/modules/analysis/logic/document-file-preview.ts` | 15 | 100.0% | 91.7% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/logic/document-surgical-edit.test.ts` | `apps/web/src/server/modules/analysis/logic/document-surgical-edit.ts` | 5 | 85.7% | 75.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/logic/edge-builder.test.ts` | `apps/web/src/server/modules/analysis/logic/edge-builder.ts` | 29 | 96.4% | 95.3% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/logic/fix-generator.test.ts` | `apps/web/src/server/modules/analysis/logic/fix-generator.ts` | 36 | 94.8% | 90.2% | 161 / 58 / 7 | 228 total
| `apps/web/src/server/modules/analysis/logic/git-diff-parser.test.ts` | `apps/web/src/server/modules/analysis/logic/git-diff-parser.ts` | 3 | N/A | N/A | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/logic/graph-navigator.test.ts` | `apps/web/src/server/modules/analysis/logic/graph-navigator.ts` | 39 | 99.3% | 97.3% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/logic/impact-file-mapper.test.ts` | `apps/web/src/server/modules/analysis/logic/impact-file-mapper.ts` | 19 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/logic/inspect.test.ts` | `apps/web/src/server/modules/analysis/logic/inspect.ts` | 4 | 95.0% | 96.4% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/logic/mapper-skeleton.test.ts` | `apps/web/src/server/modules/analysis/logic/mapper-skeleton.ts` | 45 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/logic/node-explainer.test.ts` | `apps/web/src/server/modules/analysis/logic/node-explainer.ts` | 38 | 98.6% | 98.4% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/logic/node-inspection.test.ts` | `apps/web/src/server/modules/analysis/logic/node-inspection.ts` | 9 | 98.5% | 97.7% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/logic/patch-healer.test.ts` | `apps/web/src/server/modules/analysis/logic/patch-healer.ts` | 40 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/logic/payload-serialization.test.ts` | `apps/web/src/server/modules/analysis/logic/payload-serialization.ts` | 15 | 100.0% | 97.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/logic/payload.test.ts` | `apps/web/src/server/modules/analysis/logic/payload.ts` | 18 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/logic/pr-body.test.ts` | `apps/web/src/server/modules/analysis/logic/pr-body.ts` | 8 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/logic/pr-webhook-handler.test.ts` | `apps/web/src/server/modules/analysis/logic/pr-webhook-handler.ts` | 16 | 100.0% | 96.3% | 83 / 25 / 0 | 108 total
| `apps/web/src/server/modules/analysis/logic/project-result-overview.test.ts` | `apps/web/src/server/modules/analysis/logic/project-result-overview.ts` | 18 | 77.8% | 89.3% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/logic/prompt-builder.test.ts` | `apps/web/src/server/modules/analysis/logic/prompt-builder.ts` | 25 | 98.8% | 93.3% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/logic/prompt-rules.test.ts` | `apps/web/src/server/modules/analysis/logic/prompt-rules.ts` | 20 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/logic/quick-file-audit.test.ts` | `apps/web/src/server/modules/analysis/logic/quick-file-audit.ts` | 9 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/logic/repo-file-action-preview.test.ts` | `apps/web/src/server/modules/analysis/logic/repo-file-action-preview.ts` | 9 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/logic/repo-file-action-state.test.ts` | `apps/web/src/server/modules/analysis/logic/repo-file-action-state.ts` | 6 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/logic/repo-file-scanner.test.ts` | `apps/web/src/server/modules/analysis/logic/repo-file-scanner.ts` | 22 | 97.0% | 90.9% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/logic/section-graph-linker.test.ts` | `apps/web/src/server/modules/analysis/logic/section-graph-linker.ts` | 32 | 100.0% | 97.1% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/logic/semantics.test.ts` | `apps/web/src/server/modules/analysis/logic/semantics.ts` | 75 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/logic/signals.test.ts` | `apps/web/src/server/modules/analysis/logic/signals.ts` | 3 | 94.9% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/logic/structure-context.test.ts` | `apps/web/src/server/modules/analysis/logic/structure-context.ts` | 19 | 98.5% | 97.0% | 195 / 48 / 4 | 247 total
| `apps/web/src/server/modules/analysis/logic/structure-shared.test.ts` | `apps/web/src/server/modules/analysis/logic/structure-shared.ts` | 8 | 95.5% | 91.7% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/logic/surgical-edit.test.ts` | `apps/web/src/server/modules/analysis/logic/surgical-edit.ts` | 43 | 100.0% | 92.8% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/logic/workspace-payload.test.ts` | `apps/web/src/server/modules/analysis/logic/workspace-payload.ts` | 13 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/services/analysis-lifecycle.save-results.test.ts` | — | 2 | N/A | N/A | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/services/analysis-lifecycle.service.test.ts` | `apps/web/src/server/modules/analysis/services/analysis-lifecycle.service.ts` | 43 | 100.0% | 97.8% | 269 / 0 / 0 | 269 total
| `apps/web/src/server/modules/analysis/services/doc-sync.service.test.ts` | `apps/web/src/server/modules/analysis/services/doc-sync.service.ts` | 8 | 100.0% | 100.0% | 72 / 0 / 0 | 72 total
| `apps/web/src/server/modules/analysis/services/docs.service.test.ts` | `apps/web/src/server/modules/analysis/services/docs.service.ts` | 30 | 100.0% | 100.0% | 124 / 0 / 0 | 124 total
| `apps/web/src/server/modules/analysis/services/document-materialization.test.ts` | `apps/web/src/server/modules/analysis/services/document-materialization.ts` | 3 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/services/file-actions.service.test.ts` | `apps/web/src/server/modules/analysis/services/file-actions.service.ts` | 10 | 100.0% | 100.0% | 35 / 0 / 0 | 35 total
| `apps/web/src/server/modules/analysis/services/fixes.service.test.ts` | `apps/web/src/server/modules/analysis/services/fixes.service.ts` | 25 | 100.0% | 100.0% | 139 / 1 / 0 | 142 total
| `apps/web/src/server/modules/analysis/services/markdown-to-html.test.ts` | `apps/web/src/server/modules/analysis/services/markdown-to-html.ts` | 25 | 100.0% | 96.2% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/services/pr-comments.service.test.ts` | `apps/web/src/server/modules/analysis/services/pr-comments.service.ts` | 21 | 100.0% | 100.0% | 149 / 0 / 0 | 149 total
| `apps/web/src/server/modules/analysis/services/pr-impact.service.test.ts` | `apps/web/src/server/modules/analysis/services/pr-impact.service.ts` | 22 | 100.0% | 100.0% | 93 / 2 / 0 | 95 total
| `apps/web/src/server/modules/analysis/services/staging.service.test.ts` | `apps/web/src/server/modules/analysis/services/staging.service.ts` | 12 | 100.0% | 100.0% | 6 / 7 / 33 | 46 total
| `apps/web/src/server/modules/analysis/services/workspace-search.service.test.ts` | `apps/web/src/server/modules/analysis/services/workspace-search.service.ts` | 11 | 100.0% | 96.5% | 95 / 7 / 0 | 102 total
| `apps/web/src/server/modules/analysis/services/workspace.service.test.ts` | `apps/web/src/server/modules/analysis/services/workspace.service.ts` | 17 | 100.0% | 100.0% | 56 / 0 / 0 | 56 total
| `apps/web/src/server/modules/analysis/tasks/analyze-file.task.test.ts` | `apps/web/src/server/modules/analysis/tasks/analyze-file.task.ts` | 5 | 100.0% | 100.0% | 17 / 0 / 0 | 17 total
| `apps/web/src/server/modules/analysis/tasks/analyze-pr.task.test.ts` | `apps/web/src/server/modules/analysis/tasks/analyze-pr.task.ts` | 19 | 97.9% | 87.1% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/tasks/analyze-repo.task.test.ts` | `apps/web/src/server/modules/analysis/tasks/analyze-repo.task.ts` | 10 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/tasks/document-file.task.test.ts` | `apps/web/src/server/modules/analysis/tasks/document-file.task.ts` | 5 | 100.0% | 100.0% | 17 / 0 / 0 | 17 total
| `apps/web/src/server/modules/analysis/tasks/generate-fix.task.test.ts` | `apps/web/src/server/modules/analysis/tasks/generate-fix.task.ts` | 9 | 100.0% | 92.8% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/tasks/handle-task-error.test.ts` | `apps/web/src/server/modules/analysis/tasks/handle-task-error.ts` | 4 | 100.0% | 83.3% | 15 / 0 / 0 | 15 total
| `apps/web/src/server/modules/analysis/tasks/init.test.ts` | `apps/web/src/server/modules/analysis/tasks/init.ts` | 31 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analysis/tasks/pr-analysis-logger.test.ts` | `apps/web/src/server/modules/analysis/tasks/pr-analysis-logger.ts` | 6 | 100.0% | 100.0% | 44 / 0 / 0 | 44 total
| `apps/web/src/server/modules/analysis/tasks/writer.tasks.test.ts` | `apps/web/src/server/modules/analysis/tasks/writer.tasks.ts` | 5 | 100.0% | 100.0% | 30 / 0 / 0 | 30 total
| `apps/web/src/server/modules/analytics/analytics.mapper.test.ts` | `apps/web/src/server/modules/analytics/analytics.mapper.ts` | 8 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analytics/analytics.schemas.test.ts` | `apps/web/src/server/modules/analytics/analytics.schemas.ts` | 15 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/analytics/analytics.service.test.ts` | `apps/web/src/server/modules/analytics/analytics.service.ts` | 17 | 100.0% | 98.5% | 91 / 0 / 0 | 91 total
| `apps/web/src/server/modules/api-keys/api-key.router.test.ts` | `apps/web/src/server/modules/api-keys/api-key.router.ts` | 2 | 40.0% | 25.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/api-keys/api-key.schemas.test.ts` | `apps/web/src/server/modules/api-keys/api-key.schemas.ts` | 2 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/api-keys/api-key.service.test.ts` | `apps/web/src/server/modules/api-keys/api-key.service.ts` | 38 | 96.5% | 90.9% | 162 / 2 / 8 | 172 total
| `apps/web/src/server/modules/audit-logs/admin-audit.schemas.test.ts` | `apps/web/src/server/modules/audit-logs/admin-audit.schemas.ts` | 5 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/audit-logs/admin-audit.service.test.ts` | `apps/web/src/server/modules/audit-logs/admin-audit.service.ts` | 11 | 100.0% | 100.0% | 58 / 0 / 0 | 58 total
| `apps/web/src/server/modules/audit-logs/audit-logs.schemas.test.ts` | `apps/web/src/server/modules/audit-logs/audit-logs.schemas.ts` | 4 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/audit-logs/audit.mapper.test.ts` | `apps/web/src/server/modules/audit-logs/audit.mapper.ts` | 28 | 100.0% | 95.9% | N/A (not run) | N/A
| `apps/web/src/server/modules/audit-logs/audit.router.test.ts` | `apps/web/src/server/modules/audit-logs/audit.router.ts` | 2 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/audit-logs/audit.service.test.ts` | `apps/web/src/server/modules/audit-logs/audit.service.ts` | 9 | 100.0% | 100.0% | 22 / 0 / 0 | 22 total
| `apps/web/src/server/modules/banned-emails/banned-email.schemas.test.ts` | `apps/web/src/server/modules/banned-emails/banned-email.schemas.ts` | 5 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/banned-emails/banned-email.service.test.ts` | `apps/web/src/server/modules/banned-emails/banned-email.service.ts` | 20 | 100.0% | 100.0% | 75 / 0 / 0 | 75 total
| `apps/web/src/server/modules/billing/billing.admin.test.ts` | `apps/web/src/server/modules/billing/billing.admin.ts` | 34 | 100.0% | 98.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/billing/billing.catalog.test.ts` | `apps/web/src/server/modules/billing/billing.catalog.ts` | 16 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/billing/billing.checkout.test.ts` | `apps/web/src/server/modules/billing/billing.checkout.ts` | 36 | 100.0% | 97.6% | N/A (not run) | N/A
| `apps/web/src/server/modules/billing/billing.events.faults.test.ts` | — | 2 | N/A | N/A | N/A (not run) | N/A
| `apps/web/src/server/modules/billing/billing.events.test.ts` | `apps/web/src/server/modules/billing/billing.events.ts` | 32 | 99.0% | 95.2% | 295 / 12 / 4 | 311 total
| `apps/web/src/server/modules/billing/billing.fixtures.test.ts` | — | 6 | N/A | N/A | N/A (not run) | N/A
| `apps/web/src/server/modules/billing/billing.invoices.test.ts` | `apps/web/src/server/modules/billing/billing.invoices.ts` | 21 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/billing/billing.ledger.test.ts` | `apps/web/src/server/modules/billing/billing.ledger.ts` | 6 | 100.0% | 100.0% | 16 / 0 / 0 | 16 total
| `apps/web/src/server/modules/billing/billing.operations.test.ts` | `apps/web/src/server/modules/billing/billing.operations.ts` | 26 | 98.2% | 97.7% | 242 / 11 / 0 | 253 total
| `apps/web/src/server/modules/billing/billing.ownership.test.ts` | `apps/web/src/server/modules/billing/billing.ownership.ts` | 12 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/billing/billing.plan-changes.test.ts` | `apps/web/src/server/modules/billing/billing.plan-changes.ts` | 29 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/billing/billing.portal.test.ts` | `apps/web/src/server/modules/billing/billing.portal.ts` | 14 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/billing/billing.reconciliation.test.ts` | `apps/web/src/server/modules/billing/billing.reconciliation.ts` | 71 | 97.6% | 96.3% | N/A (not run) | N/A
| `apps/web/src/server/modules/billing/billing.resolver.test.ts` | `apps/web/src/server/modules/billing/billing.resolver.ts` | 29 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/billing/billing.risk.test.ts` | `apps/web/src/server/modules/billing/billing.risk.ts` | 32 | 100.0% | 97.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/billing/billing.router.test.ts` | `apps/web/src/server/modules/billing/billing.router.ts` | 3 | 42.9% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/billing/billing.snapshot.test.ts` | `apps/web/src/server/modules/billing/billing.snapshot.ts` | 11 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/billing/billing.state.test.ts` | `apps/web/src/server/modules/billing/billing.state.ts` | 8 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/billing/billing.subscriptions.test.ts` | `apps/web/src/server/modules/billing/billing.subscriptions.ts` | 58 | 100.0% | 97.4% | N/A (not run) | N/A
| `apps/web/src/server/modules/billing/billing.tax.test.ts` | `apps/web/src/server/modules/billing/billing.tax.ts` | 18 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/billing/billing.view.test.ts` | `apps/web/src/server/modules/billing/billing.view.ts` | 10 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/billing/billing.webhook.test.ts` | `apps/web/src/server/modules/billing/billing.webhook.ts` | 15 | 100.0% | 95.8% | N/A (not run) | N/A
| `apps/web/src/server/modules/billing/tasks/process-stripe-event.task.test.ts` | `apps/web/src/server/modules/billing/tasks/process-stripe-event.task.ts` | 8 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/billing/tasks/reconcile-stripe.task.test.ts` | `apps/web/src/server/modules/billing/tasks/reconcile-stripe.task.ts` | 5 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/billing/tasks/sweep-stripe-events.task.test.ts` | `apps/web/src/server/modules/billing/tasks/sweep-stripe-events.task.ts` | 4 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/notifications/notification.mapper.test.ts` | `apps/web/src/server/modules/notifications/notification.mapper.ts` | 7 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/notifications/notification.schemas.test.ts` | `apps/web/src/server/modules/notifications/notification.schemas.ts` | 4 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/notifications/notifications.router.test.ts` | `apps/web/src/server/modules/notifications/notifications.router.ts` | 3 | 50.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/notifications/notifications.service.test.ts` | `apps/web/src/server/modules/notifications/notifications.service.ts` | 42 | 100.0% | 100.0% | 190 / 7 / 0 | 197 total
| `apps/web/src/server/modules/repos/github-app.service.test.ts` | `apps/web/src/server/modules/repos/github-app.service.ts` | 37 | 100.0% | 100.0% | 273 / 1 / 0 | 274 total
| `apps/web/src/server/modules/repos/github-setup-redirect.test.ts` | `apps/web/src/server/modules/repos/github-setup-redirect.ts` | 5 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/repos/repo.fetchers.test.ts` | `apps/web/src/server/modules/repos/repo.fetchers.ts` | 6 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/repos/repo.mapper.test.ts` | `apps/web/src/server/modules/repos/repo.mapper.ts` | 14 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/repos/repo.router.test.ts` | `apps/web/src/server/modules/repos/repo.router.ts` | 2 | 36.4% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/repos/repo.service.test.ts` | `apps/web/src/server/modules/repos/repo.service.ts` | 77 | 100.0% | 100.0% | 204 / 5 / 0 | 209 total
| `apps/web/src/server/modules/router-authz.test.ts` | — | 6 | N/A | N/A | 1 / 3 / 27 | 31 total
| `apps/web/src/server/modules/system/tasks/cleanup-db.task.test.ts` | `apps/web/src/server/modules/system/tasks/cleanup-db.task.ts` | 10 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/system/tasks/history-retention.task.test.ts` | `apps/web/src/server/modules/system/tasks/history-retention.task.ts` | 9 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/users/admin-user.router.test.ts` | `apps/web/src/server/modules/users/admin-user.router.ts` | 5 | 77.8% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/users/admin-user.schemas.test.ts` | `apps/web/src/server/modules/users/admin-user.schemas.ts` | 12 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/users/admin-user.service.test.ts` | `apps/web/src/server/modules/users/admin-user.service.ts` | 50 | 100.0% | 100.0% | 225 / 0 / 0 | 225 total
| `apps/web/src/server/modules/users/appearance.service.test.ts` | `apps/web/src/server/modules/users/appearance.service.ts` | 6 | 100.0% | 100.0% | 15 / 1 / 0 | 16 total
| `apps/web/src/server/modules/users/onboarding.logic.test.ts` | `apps/web/src/server/modules/users/onboarding.logic.ts` | 4 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/users/onboarding.service.test.ts` | `apps/web/src/server/modules/users/onboarding.service.ts` | 12 | 100.0% | 100.0% | 63 / 0 / 0 | 63 total
| `apps/web/src/server/modules/users/owned-subscription.test.ts` | `apps/web/src/server/modules/users/owned-subscription.ts` | 10 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/users/user.mapper.test.ts` | `apps/web/src/server/modules/users/user.mapper.ts` | 10 | 100.0% | 80.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/users/user.router.test.ts` | `apps/web/src/server/modules/users/user.router.ts` | 8 | 56.3% | 50.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/users/user.schemas.test.ts` | `apps/web/src/server/modules/users/user.schemas.ts` | 2 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/users/user.service.test.ts` | `apps/web/src/server/modules/users/user.service.ts` | 41 | 100.0% | 96.9% | 222 / 5 / 0 | 227 total
| `apps/web/src/server/modules/webhooks/installation-webhook-handler.test.ts` | `apps/web/src/server/modules/webhooks/installation-webhook-handler.ts` | 10 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/webhooks/issue-comment-webhook-handler.test.ts` | `apps/web/src/server/modules/webhooks/issue-comment-webhook-handler.ts` | 19 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/webhooks/push-webhook-handler.test.ts` | `apps/web/src/server/modules/webhooks/push-webhook-handler.ts` | 10 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/webhooks/repository-webhook-handler.test.ts` | `apps/web/src/server/modules/webhooks/repository-webhook-handler.ts` | 8 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/webhooks/review-comment-webhook-handler.test.ts` | `apps/web/src/server/modules/webhooks/review-comment-webhook-handler.ts` | 8 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/webhooks/sync-repo-metadata.test.ts` | `apps/web/src/server/modules/webhooks/sync-repo-metadata.ts` | 16 | 100.0% | 100.0% | 41 / 5 / 0 | 46 total
| `apps/web/src/server/modules/webhooks/webhook-delivery-failure.test.ts` | `apps/web/src/server/modules/webhooks/webhook-delivery-failure.ts` | 5 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/workspaces/workspace.router.test.ts` | `apps/web/src/server/modules/workspaces/workspace.router.ts` | 7 | 70.6% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/workspaces/workspace.schemas.test.ts` | `apps/web/src/server/modules/workspaces/workspace.schemas.ts` | 3 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/modules/workspaces/workspace.service.test.ts` | `apps/web/src/server/modules/workspaces/workspace.service.ts` | 58 | 100.0% | 100.0% | 373 / 8 / 0 | 381 total
| `apps/web/src/server/utils/access-revocation.test.ts` | `apps/web/src/server/utils/access-revocation.ts` | 5 | 100.0% | 100.0% | 20 / 0 / 0 | 20 total
| `apps/web/src/server/utils/admin-access.test.ts` | `apps/web/src/server/utils/admin-access.ts` | 17 | 100.0% | 100.0% | 73 / 0 / 0 | 73 total
| `apps/web/src/server/utils/call.test.ts` | `apps/web/src/server/utils/call.ts` | 36 | 97.8% | 92.5% | 237 / 40 / 5 | 282 total
| `apps/web/src/server/utils/call.usage.test.ts` | — | 2 | N/A | N/A | N/A (not run) | N/A
| `apps/web/src/server/utils/email-guard.test.ts` | `apps/web/src/server/utils/email-guard.ts` | 19 | 100.0% | 100.0% | 109 / 5 / 0 | 117 total
| `apps/web/src/server/utils/handle-error.test.ts` | `apps/web/src/server/utils/handle-error.ts` | 20 | 100.0% | 92.8% | 34 / 0 / 1 | 35 total
| `apps/web/src/server/utils/hash.test.ts` | `apps/web/src/server/utils/hash.ts` | 18 | 100.0% | 100.0% | 50 / 4 / 0 | 54 total
| `apps/web/src/server/utils/language-metadata.collisions.test.ts` | — | 2 | N/A | N/A | N/A (not run) | N/A
| `apps/web/src/server/utils/language-metadata.test.ts` | `apps/web/src/server/utils/language-metadata.ts` | 3 | 96.9% | 90.0% | N/A (not run) | N/A
| `apps/web/src/server/utils/optimizers.test.ts` | `apps/web/src/server/utils/optimizers.ts` | 45 | 100.0% | 97.6% | 139 → **215** / 73 → **20** / 23 → 0 | 236 total
| `apps/web/src/server/utils/pagination.test.ts` | `apps/web/src/server/utils/pagination.ts` | 28 | 100.0% | 100.0% | 150 / 5 / 0 | 155 total
| `apps/web/src/server/utils/path-operations.test.ts` | `apps/web/src/server/utils/path-operations.ts` | 14 | 100.0% | 100.0% | 17 / 0 / 0 | 17 total
| `apps/web/src/server/utils/redis.test.ts` | `apps/web/src/server/utils/redis.ts` | 8 | 100.0% | 100.0% | 22 / 0 / 0 | 22 total
| `apps/web/src/server/utils/request-context.test.ts` | `apps/web/src/server/utils/request-context.ts` | 36 | 100.0% | 100.0% | 114 / 8 / 0 | 122 total
| `apps/web/src/server/utils/request-memo.test.ts` | `apps/web/src/server/utils/request-memo.ts` | 8 | 100.0% | 100.0% | 16 / 2 / 0 | 18 total
| `apps/web/src/server/utils/safe-json.test.ts` | `apps/web/src/server/utils/safe-json.ts` | 5 | 100.0% | 100.0% | 25 / 0 / 0 | 25 total
| `apps/web/src/server/utils/sanitize-payload.test.ts` | `apps/web/src/server/utils/sanitize-payload.ts` | 35 | 100.0% | 100.0% | 185 / 27 / 0 | 212 total
| `apps/web/src/server/utils/search.test.ts` | `apps/web/src/server/utils/search.ts` | 12 | 100.0% | 100.0% | 42 / 0 / 0 | 42 total
| `apps/web/src/server/utils/string-utils.test.ts` | `apps/web/src/server/utils/string-utils.ts` | 6 | 100.0% | 100.0% | 21 / 0 / 0 | 21 total
| `apps/web/src/server/utils/task-config.test.ts` | `apps/web/src/server/utils/task-config.ts` | 13 | N/A | N/A | 73 / 0 / 0 | 73 total
| `apps/web/src/server/utils/task-logger.test.ts` | `apps/web/src/server/utils/task-logger.ts` | 10 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/server/utils/ua-parser.test.ts` | `apps/web/src/server/utils/ua-parser.ts` | 7 | N/A | N/A | 38 / 0 / 0 | 38 total
| `apps/web/src/server/utils/with-api-handler.prod.test.ts` | — | 6 | N/A | N/A | N/A (not run) | N/A
| `apps/web/src/server/utils/with-api-handler.test.ts` | `apps/web/src/server/utils/with-api-handler.ts` | 11 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/shared/config/locales.test.ts` | `apps/web/src/shared/config/locales.ts` | 10 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/shared/config/motion.test.ts` | `apps/web/src/shared/config/motion.ts` | 11 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/shared/config/sentry-replay.test.ts` | `apps/web/src/shared/config/sentry-replay.ts` | 2 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/shared/config/short-links.test.ts` | `apps/web/src/shared/config/short-links.ts` | 2 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/shared/config/shortcuts.test.ts` | `apps/web/src/shared/config/shortcuts.ts` | 17 | 96.8% | 83.3% | N/A (not run) | N/A
| `apps/web/src/shared/i18n/resolve-request-locale.test.ts` | `apps/web/src/shared/i18n/resolve-request-locale.ts` | 12 | N/A | N/A | N/A (not run) | N/A
| `apps/web/src/shared/i18n/use-error-message.test.ts` | `apps/web/src/shared/i18n/use-error-message.ts` | 7 | N/A | N/A | N/A (not run) | N/A
| `apps/web/src/shared/lib/appearance-preferences.test.ts` | `apps/web/src/shared/lib/appearance-preferences.ts` | 47 | 100.0% | 100.0% | 122 / 12 / 0 | 134 total
| `apps/web/src/shared/lib/appearance-preferences.themes.test.ts` | — | 2 | N/A | N/A | N/A (not run) | N/A
| `apps/web/src/shared/lib/avatar-utils.test.ts` | `apps/web/src/shared/lib/avatar-utils.ts` | 10 | 100.0% | 100.0% | 45 / 2 / 0 | 47 total
| `apps/web/src/shared/lib/client-shiki.test.ts` | `apps/web/src/shared/lib/client-shiki.ts` | 14 | 100.0% | 100.0% | 53 / 23 / 0 | 76 total
| `apps/web/src/shared/lib/cn.test.ts` | `apps/web/src/shared/lib/cn.ts` | 1 | 100.0% | 100.0% | 1 / 0 / 0 | 1 total
| `apps/web/src/shared/lib/comment-to-finding.test.ts` | `apps/web/src/shared/lib/comment-to-finding.ts` | 3 | 100.0% | 100.0% | 5 / 0 / 0 | 5 total
| `apps/web/src/shared/lib/cookies.test.ts` | `apps/web/src/shared/lib/cookies.ts` | 11 | 100.0% | 92.3% | N/A (not run) | N/A
| `apps/web/src/shared/lib/date-utils.test.ts` | `apps/web/src/shared/lib/date-utils.ts` | 15 | 88.6% | 95.8% | 72 / 5 / N/A | 86 total
| `apps/web/src/shared/lib/default-name.test.ts` | `apps/web/src/shared/lib/default-name.ts` | 9 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/shared/lib/docs-integrity.test.ts` | — | 4 | N/A | N/A | N/A (not run) | N/A
| `apps/web/src/shared/lib/docs-llms.test.ts` | `apps/web/src/shared/lib/docs-llms.ts` | 6 | 100.0% | 100.0% | 5 / 0 / 0 | 5 total
| `apps/web/src/shared/lib/docs-metadata.test.ts` | `apps/web/src/shared/lib/docs-metadata.ts` | 4 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/shared/lib/docs-search.test.ts` | `apps/web/src/shared/lib/docs-search.ts` | 1 | 100.0% | 100.0% | 2 / 0 / 0 | 2 total
| `apps/web/src/shared/lib/docs-source.test.ts` | `apps/web/src/shared/lib/docs-source.ts` | 3 | 100.0% | 100.0% | 7 / 0 / 0 | 7 total
| `apps/web/src/shared/lib/file-saver.test.ts` | `apps/web/src/shared/lib/file-saver.ts` | 5 | 100.0% | 100.0% | 13 / 0 / 0 | 13 total
| `apps/web/src/shared/lib/get-initials.test.ts` | `apps/web/src/shared/lib/get-initials.ts` | 15 | 92.8% | 90.9% | 27 / 2 / 1 | 30 total
| `apps/web/src/shared/lib/github-url.test.ts` | `apps/web/src/shared/lib/github-url.ts` | 5 | 100.0% | 100.0% | 58 / 9 / 0 | 67 total
| `apps/web/src/shared/lib/hooks/use-appearance-preferences.test.ts` | `apps/web/src/shared/lib/hooks/use-appearance-preferences.ts` | 13 | 100.0% | 100.0% | 47 / 4 / 0 | 51 total
| `apps/web/src/shared/lib/hooks/use-auto-scroll.test.ts` | `apps/web/src/shared/lib/hooks/use-auto-scroll.ts` | 17 | 100.0% | 100.0% | 78 / 3 / 0 | 81 total
| `apps/web/src/shared/lib/hooks/use-can-hover.test.ts` | `apps/web/src/shared/lib/hooks/use-can-hover.ts` | 5 | 100.0% | 100.0% | 10 / 0 / 0 | 10 total
| `apps/web/src/shared/lib/hooks/use-click-outside.test.ts` | `apps/web/src/shared/lib/hooks/use-click-outside.ts` | 8 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/shared/lib/hooks/use-copy-to-clipboard.test.ts` | `apps/web/src/shared/lib/hooks/use-copy-to-clipboard.ts` | 12 | 100.0% | 100.0% | 38 / 5 / 0 | 43 total
| `apps/web/src/shared/lib/hooks/use-debounce.test.ts` | `apps/web/src/shared/lib/hooks/use-debounce.ts` | 6 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/shared/lib/hooks/use-intersection-observer.test.ts` | `apps/web/src/shared/lib/hooks/use-intersection-observer.ts` | 5 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/shared/lib/hooks/use-mobile.test.ts` | `apps/web/src/shared/lib/hooks/use-mobile.ts` | 5 | 100.0% | 100.0% | 14 / 0 / 0 | 14 total
| `apps/web/src/shared/lib/hooks/use-modifier-key.test.ts` | `apps/web/src/shared/lib/hooks/use-modifier-key.ts` | 8 | 100.0% | 100.0% | 10 / 4 / 0 | 14 total
| `apps/web/src/shared/lib/hooks/use-mounted.test.ts` | `apps/web/src/shared/lib/hooks/use-mounted.ts` | 3 | 100.0% | 100.0% | 5 / 1 / 0 | 6 total
| `apps/web/src/shared/lib/hooks/use-panel-layout.test.ts` | `apps/web/src/shared/lib/hooks/use-panel-layout.ts` | 10 | 100.0% | 100.0% | 25 / 2 / 0 | 27 total
| `apps/web/src/shared/lib/hooks/use-resizable.test.ts` | `apps/web/src/shared/lib/hooks/use-resizable.ts` | 49 | 99.2% | 96.4% | 140 → **165** / 28 → **8** / 6 → 1 | 174 total
| `apps/web/src/shared/lib/hooks/use-resize-observer.test.ts` | `apps/web/src/shared/lib/hooks/use-resize-observer.ts` | 7 | 94.7% | 87.5% | N/A (not run) | N/A
| `apps/web/src/shared/lib/hooks/use-shiki-highlight.test.ts` | `apps/web/src/shared/lib/hooks/use-shiki-highlight.ts` | 19 | 100.0% | 96.0% | 67 / 3 / 0 | 70 total
| `apps/web/src/shared/lib/hooks/use-single-key-shortcuts.test.ts` | `apps/web/src/shared/lib/hooks/use-single-key-shortcuts.ts` | 3 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/shared/lib/hooks/use-spin-delay.test.ts` | `apps/web/src/shared/lib/hooks/use-spin-delay.ts` | 6 | 95.5% | 92.3% | N/A (not run) | N/A
| `apps/web/src/shared/lib/hooks/use-typewriter.test.ts` | `apps/web/src/shared/lib/hooks/use-typewriter.ts` | 12 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/shared/lib/image-compression.test.ts` | `apps/web/src/shared/lib/image-compression.ts` | 21 | 98.3% | 95.5% | 71 / 7 / 2 | 93 total
| `apps/web/src/shared/lib/mermaid-preprocess.test.ts` | `apps/web/src/shared/lib/mermaid-preprocess.ts` | 6 | 88.0% | 81.3% | N/A (not run) | N/A
| `apps/web/src/shared/lib/mermaid-render.test.ts` | `apps/web/src/shared/lib/mermaid-render.ts` | 16 | 100.0% | 100.0% | 58 / 5 / 0 | 63 total
| `apps/web/src/shared/lib/mermaid-themes.test.ts` | `apps/web/src/shared/lib/mermaid-themes.ts` | 4 | 100.0% | 100.0% | 147 / 0 / 0 | 147 total
| `apps/web/src/shared/lib/metadata.test.ts` | `apps/web/src/shared/lib/metadata.ts` | 11 | 100.0% | 100.0% | 50 / 0 / 0 | 50 total
| `apps/web/src/shared/lib/navigation-utils.test.ts` | `apps/web/src/shared/lib/navigation-utils.ts` | 13 | 95.5% | 95.0% | N/A (not run) | N/A
| `apps/web/src/shared/lib/number-utils.test.ts` | `apps/web/src/shared/lib/number-utils.ts` | 1 | 100.0% | 100.0% | 9 / 3 / 0 | 12 total
| `apps/web/src/shared/lib/onboarding-intent.test.ts` | `apps/web/src/shared/lib/onboarding-intent.ts` | 14 | 100.0% | 100.0% | 58 / 1 / 0 | 59 total
| `apps/web/src/shared/lib/pagination.test.ts` | `apps/web/src/shared/lib/pagination.ts` | 10 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/shared/lib/posthog-client.test.ts` | `apps/web/src/shared/lib/posthog-client.ts` | 9 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/shared/lib/proxy-routing.test.ts` | `apps/web/src/shared/lib/proxy-routing.ts` | 27 | 100.0% | 100.0% | 116 / 4 / 0 | 120 total
| `apps/web/src/shared/lib/public-routes.test.ts` | `apps/web/src/shared/lib/public-routes.ts` | 4 | 100.0% | 100.0% | 19 / 0 / 0 | 19 total
| `apps/web/src/shared/lib/safe-redirect.test.ts` | `apps/web/src/shared/lib/safe-redirect.ts` | 5 | 100.0% | 100.0% | 26 / 0 / 0 | 26 total
| `apps/web/src/shared/lib/scroll.test.ts` | `apps/web/src/shared/lib/scroll.ts` | 16 | 100.0% | 100.0% | 67 / 1 / 0 | 68 total
| `apps/web/src/shared/lib/search-params.test.ts` | `apps/web/src/shared/lib/search-params.ts` | 3 | 100.0% | 100.0% | 2 / 0 / 0 | 2 total
| `apps/web/src/shared/lib/shiki.test.ts` | `apps/web/src/shared/lib/shiki.ts` | 10 | 100.0% | 100.0% | 17 / 10 / 0 | 27 total
| `apps/web/src/shared/lib/sitemap.utils.test.ts` | `apps/web/src/shared/lib/sitemap.utils.ts` | 7 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/shared/lib/size-format.test.ts` | `apps/web/src/shared/lib/size-format.ts` | 4 | 100.0% | 100.0% | 24 / 2 / 0 | 26 total
| `apps/web/src/shared/lib/theme-transition.test.ts` | `apps/web/src/shared/lib/theme-transition.ts` | 6 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/shared/lib/url-state.test.ts` | `apps/web/src/shared/lib/url-state.ts` | 16 | 100.0% | 100.0% | 39 / 0 / 0 | 39 total
| `apps/web/src/shared/lib/workspace-cookie.test.ts` | `apps/web/src/shared/lib/workspace-cookie.ts` | 10 | 100.0% | 100.0% | 42 / 0 / 0 | 42 total
| `apps/web/src/shared/ui/core/tooltip.motion.test.ts` | — | 3 | N/A | N/A | N/A (not run) | N/A
| `apps/web/src/shared/ui/visuals/marquee.motion.test.ts` | — | 2 | N/A | N/A | N/A (not run) | N/A
| `apps/web/src/shared/ui/visuals/text-animate.variants.test.ts` | `apps/web/src/shared/ui/visuals/text-animate.variants.ts` | 7 | N/A | N/A | N/A (not run) | N/A
| `apps/web/src/widgets/dashboard/model/date-range.test.ts` | `apps/web/src/widgets/dashboard/model/date-range.ts` | 18 | 95.0% | 88.9% | N/A (not run) | N/A
| `apps/web/src/widgets/dashboard/model/get-started-steps.test.ts` | `apps/web/src/widgets/dashboard/model/get-started-steps.ts` | 6 | 100.0% | 100.0% | N/A (not run) | N/A
| `apps/web/src/widgets/dashboard/model/get-stats.test.ts` | `apps/web/src/widgets/dashboard/model/get-stats.ts` | 9 | 100.0% | 83.3% | N/A (not run) | N/A
| `apps/web/src/widgets/hotkey-manager/model/use-actions-hotkeys.test.ts` | `apps/web/src/widgets/hotkey-manager/model/use-actions-hotkeys.ts` | 13 | 95.8% | 83.3% | 38 / 8 / 1 | 48 total
| `apps/web/src/widgets/hotkey-manager/model/use-layout-hotkeys.test.ts` | `apps/web/src/widgets/hotkey-manager/model/use-layout-hotkeys.ts` | 10 | 100.0% | 100.0% | 15 / 0 / 0 | 15 total
| `apps/web/src/widgets/hotkey-manager/model/use-navigation-hotkeys.test.ts` | `apps/web/src/widgets/hotkey-manager/model/use-navigation-hotkeys.ts` | 18 | 93.3% | 88.9% | 46 / 8 / 2 | 57 total
| `apps/web/src/widgets/hotkey-manager/model/use-overlay-hotkey-scope.test.ts` | `apps/web/src/widgets/hotkey-manager/model/use-overlay-hotkey-scope.ts` | 6 | 100.0% | 100.0% | 18 / 0 / 0 | 22 total
| `apps/web/src/widgets/public-header/ui/public-header-wrapper.motion.test.ts` | — | 2 | N/A | N/A | N/A (not run) | N/A
| `apps/web/src/widgets/welcome-flow/model/use-github-install.test.ts` | `apps/web/src/widgets/welcome-flow/model/use-github-install.ts` | 9 | 88.2% | 100.0% | 25 / 3 / 3 | 31 total
| `apps/web/src/widgets/welcome-flow/model/use-github-oauth.test.ts` | `apps/web/src/widgets/welcome-flow/model/use-github-oauth.ts` | 5 | 100.0% | 100.0% | 23 / 0 / 0 | 23 total
| `apps/web/src/widgets/welcome-flow/model/use-welcome-flow.test.ts` | `apps/web/src/widgets/welcome-flow/model/use-welcome-flow.ts` | 27 | 98.6% | 96.2% | 114 / 5 / 1 | 120 total

## Integration / e2e / stripe

Stryker excludes `src/tests/**`, so mutation is `N/A` by design; these suites cover behaviour that
unit tests cannot prove, and their coverage is measured through the source files they exercise.

| suite | it blocks |
|---|---|
| `apps/web/src/tests/integration/account-row-lock.test.ts` | 4 |
| `apps/web/src/tests/integration/admin-audit.test.ts` | 8 |
| `apps/web/src/tests/integration/admin-review.test.ts` | 7 |
| `apps/web/src/tests/integration/admin-user-service.test.ts` | 19 |
| `apps/web/src/tests/integration/agent-chat-route.test.ts` | 4 |
| `apps/web/src/tests/integration/analysis-pr-impact.test.ts` | 11 |
| `apps/web/src/tests/integration/analysis-repository.test.ts` | 36 |
| `apps/web/src/tests/integration/analysis-save-results.test.ts` | 2 |
| `apps/web/src/tests/integration/analytics-trends.test.ts` | 4 |
| `apps/web/src/tests/integration/api-key-pagination.test.ts` | 3 |
| `apps/web/src/tests/integration/audit-pagination.test.ts` | 1 |
| `apps/web/src/tests/integration/banned-email.test.ts` | 17 |
| `apps/web/src/tests/integration/billing-checkout-race.test.ts` | 2 |
| `apps/web/src/tests/integration/billing-grace.test.ts` | 1 |
| `apps/web/src/tests/integration/billing-idempotency.test.ts` | 4 |
| `apps/web/src/tests/integration/billing-ledger.test.ts` | 7 |
| `apps/web/src/tests/integration/billing-purge.test.ts` | 3 |
| `apps/web/src/tests/integration/billing-schema.test.ts` | 10 |
| `apps/web/src/tests/integration/billing-sweep.test.ts` | 2 |
| `apps/web/src/tests/integration/billing-webhooks.test.ts` | 3 |
| `apps/web/src/tests/integration/business-constraints.test.ts` | 4 |
| `apps/web/src/tests/integration/capped-count.test.ts` | 3 |
| `apps/web/src/tests/integration/concurrency.test.ts` | 2 |
| `apps/web/src/tests/integration/dashboard-stats.test.ts` | 9 |
| `apps/web/src/tests/integration/docs-per-type.test.ts` | 8 |
| `apps/web/src/tests/integration/entitlements.test.ts` | 8 |
| `apps/web/src/tests/integration/index-usage.test.ts` | 4 |
| `apps/web/src/tests/integration/installation-webhook-handler.test.ts` | 10 |
| `apps/web/src/tests/integration/pr-comments-cap.test.ts` | 2 |
| `apps/web/src/tests/integration/property.test.ts` | 3 |
| `apps/web/src/tests/integration/repo-create.test.ts` | 2 |
| `apps/web/src/tests/integration/repos.test.ts` | 6 |
| `apps/web/src/tests/integration/repository-webhook-handler.test.ts` | 5 |
| `apps/web/src/tests/integration/security-complex.test.ts` | 3 |
| `apps/web/src/tests/integration/security-fields.test.ts` | 3 |
| `apps/web/src/tests/integration/staging.test.ts` | 10 |
| `apps/web/src/tests/integration/tenancy-isolation.test.ts` | 7 |
| `apps/web/src/tests/integration/user-accounts-retry.test.ts` | 4 |
| `apps/web/src/tests/integration/user-accounts.test.ts` | 10 |
| `apps/web/src/tests/integration/user-admin.test.ts` | 8 |
| `apps/web/src/tests/integration/workspaces-schema.test.ts` | 7 |
| `apps/web/src/tests/integration/workspaces.test.ts` | 15 |
| `apps/web/src/tests/memory-redis.test.ts` | 8 |
| `apps/web/src/tests/stripe/test-clocks.test.ts` | 8 |

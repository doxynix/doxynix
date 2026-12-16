# Agent Security Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development (recommended) or executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the verified security gaps from the November 2026 red-team review without pretending the unverified findings are real: strip model control tokens at the API boundary, remove API-key listing from the default agent surface, require approval for all state-changing tools, validate tenant access for staging, move low-signal file checks before the Trigger.dev queue, cap tool amplification, and restrict external Markdown images.

**Architecture:** Each fix is a small, independently testable slice in `apps/web`. The prompt-migration plan (`2026-11-25-prompt-architecture-hardening.md`) runs **after** this plan; the only overlap is the control-token sanitizer and the tool inventory, which this plan owns first.

**Tech Stack:** Bun 1.4, TypeScript strict, Next.js 16.4, AI SDK 7.0.177, Trigger.dev 4.8.6, Zod 4.6.7, Vitest 5.1, Biome 2.6, Oxlint.

**Spec:** `docs/superpowers/specs/2026-11-25-prompt-architecture-hardening-spec.md` §10 (Security addendum).

---

## Verified scope

The red-team report claims four findings. Only these are implemented here:

| Finding | Why it is in scope |
|---|---|
| Model control-token spoofing | The tokens exist in prompts, and user text is escaped but not stripped. Gemini does not treat them as special, but the API boundary should not depend on the current provider. |
| API-key tool disclosure (`listApiKeys`, `createApiKey`, `revokeApiKey`, `updateApiKey`) | All four are in the default `getAgentTools()` set used by chat and MCP. `listApiKeys` returns metadata, not raw secrets, but key management does not belong in a normal engineering chat. |
| `createFix` / `stageFile` without deterministic approval | `MUTATION_TOOLS` omits both, so the chat approval UI does not cover them. |
| Pre-queue low-signal file work | `getNonActionableReason()` runs inside the Trigger.dev worker, after the queue entry is created. |
| Tool amplification | `stopWhen: isStepCount(10)` limits steps, not parallel tool calls in one step. |
| External Markdown images | CSP blocks the request, but the HTML is still rendered; `rehype-sanitize` does not restrict `img.src`. |
| Arbitrary `repoId` in staging | Staging uses a per-user Redis key and does not call `assertRepoAccess`. There is no cross-user read, but the repo ID is unvalidated. |

**Not in scope:** the report's “Gemma 4 26B MoE” target, the claim that `searchWorkspace` has an IDOR (it is workspace-scoped in `workspace-search.service.ts`), and a full workflow state machine for every agent action. The approval + tenant guards are the deterministic boundary; a richer state machine is a product decision.

---

## Global Constraints

- Bun only. Never `npm`, `yarn`, `pnpm`, ESLint, or Prettier.
- `bun run format` after every edit; `bun run lint` before every commit.
- No `console.log`; only `warn`, `error`, `info`.
- Branch: `fix/dxnx-<ticket>-agent-security`. Replace `<ticket>` with the Linear issue number.
- Commit subject: `fix(web): …`, ≤ 72 characters, no trailing period, no ticket in the subject.
- Never `--no-verify`.
- Tests: `bun --filter @doxynix/web test <path>`.
- Do not edit generated files. This plan does not touch `prisma/schema.prisma`, `messages/en.d.json.ts`, or `packages/shared/src/enums/index.ts`.
- Do not change prompt text except where this plan explicitly removes control tokens. The prompt-migration plan owns the rest.
- All new tenant checks use `ctx.workspace.id`; never trust a `repoId` from the model or request body.

---

## File Structure

**Created**

| File | Responsibility |
|---|---|
| `apps/web/src/server/core/ai/control-token-sanitizer.ts` | Strip model control tokens from untrusted text |
| `apps/web/src/server/core/ai/control-token-sanitizer.test.ts` | Token stripping and false-positive tests |
| `apps/web/src/server/modules/agent/admin.tools.ts` | Explicit admin-only tools (`listApiKeys`) |
| `apps/web/src/server/modules/agent/tool-budget.ts` | Per-run tool-call budget helper |
| `apps/web/src/server/modules/agent/tool-budget.test.ts` | Budget tests |

**Modified**

| File | Change |
|---|---|
| `apps/web/src/server/modules/agent/agent.tools.ts` | Remove `listApiKeys` from `getAgentTools`; re-export admin tools separately |
| `apps/web/src/server/modules/agent/agent.tools.test.ts` | Move `listApiKeys` tests to admin tools |
| `apps/web/src/app/api/mcp/mcp-utils.test.ts` | Update the key-tool expectation |
| `apps/web/src/server/modules/analysis/ai/safety-context.ts` | Strip control tokens before XML escaping |
| `apps/web/src/server/modules/agent/tasks/agent-github-reply.task.ts` | Strip tokens from comment/thread text |
| `apps/web/src/app/api/agent/chat/route.ts` | Sanitize text parts; add `prepareStep` tool budget |
| `apps/web/src/server/modules/analysis/services/file-actions.service.ts` | Pre-queue `getNonActionableReason`; return a skipped result |
| `apps/web/src/server/modules/analysis/services/file-actions.service.test.ts` | Skipped-result coverage |
| `apps/web/src/server/modules/analysis/analysis-pr-fixes.router.ts` | Pass `workspaceId` to staging operations |
| `apps/web/src/server/modules/analysis/services/staging.service.ts` | `assertRepoAccess` before staging |
| `apps/web/src/server/modules/analysis/services/staging.service.test.ts` | Tenant tests |
| `apps/web/src/server/modules/analysis/services/markdown-to-html.ts` | `img.src` allowlist in `rehype-sanitize` |
| `apps/web/src/server/modules/analysis/services/markdown-to-html.test.ts` | External-image test |
| `apps/web/src/server/modules/agent/agent.prompts.ts` | Remove `<\|channel>thought` / `<\|think\|>` text (also prompt plan Phase 2) |

---

## Task S0 — Branch and baseline

**Files:** none.

- [ ] **Step 1: Create the branch**

```bash
git switch main
git pull
git switch -c fix/dxnx-123-agent-security
```

Replace `123` with the Linear ticket.

- [ ] **Step 2: Run the focused baseline**

```bash
bun --filter @doxynix/web test src/server/modules/agent/agent.tools.test.ts src/server/modules/analysis/services/file-actions.service.test.ts src/server/modules/analysis/services/staging.service.test.ts src/server/modules/analysis/services/markdown-to-html.test.ts
```

Expected: all pass. Record the counts.

- [ ] **Step 3: Confirm the tree**

```bash
git status --short
```

Expected: only pre-existing changes or empty.

---

## Task S1 — Control-token sanitizer

**Files:**
- Create: `apps/web/src/server/core/ai/control-token-sanitizer.ts`
- Test: `apps/web/src/server/core/ai/control-token-sanitizer.test.ts`
- Modify: `apps/web/src/server/modules/analysis/ai/safety-context.ts:127-149`
- Modify: `apps/web/src/server/modules/agent/tasks/agent-github-reply.task.ts:154-169`
- Modify: `apps/web/src/app/api/agent/chat/route.ts` (sanitize incoming text parts)

**Interfaces:**
- Produces: `stripModelControlTokens(text: string): string`
- Produces: `sanitizeUiMessageTextParts<T extends UiMessageLike>(messages: T[]): T[]`

- [ ] **Step 1: Write the failing sanitizer test**

Create `control-token-sanitizer.test.ts`:

```ts
import { describe, expect, it } from "vitest";

import { stripModelControlTokens } from "./control-token-sanitizer";

describe("stripModelControlTokens", () => {
  it("removes known channel and think tokens", () => {
    expect(stripModelControlTokens("a <|channel>thought b <|think|> c")).toBe("a  b  c");
    expect(stripModelControlTokens("<|channel|>call<|call|>")).toBe("call");
  });

  it("removes token-like payloads without removing normal comparisons", () => {
    expect(stripModelControlTokens("if (a < b && c > d) return;")).toBe(
      "if (a < b && c > d) return;",
    );
  });

  it("does not strip arbitrary XML", () => {
    expect(stripModelControlTokens("<system>keep</system>")).toBe("<system>keep</system>");
  });
});
```

- [ ] **Step 2: Run it and watch it fail**

```bash
bun --filter @doxynix/web test src/server/core/ai/control-token-sanitizer.test.ts
```

Expected: FAIL with missing module.

- [ ] **Step 3: Implement the sanitizer**

Create `control-token-sanitizer.ts`:

```ts
const MODEL_CONTROL_TOKEN = /<\|(?:call|channel|response|think)(?:\|[a-z]+)?\|?>/giu;

export function stripModelControlTokens(text: string): string {
  return text.replaceAll(MODEL_CONTROL_TOKEN, "");
}

type UiMessageLike = {
  parts?: Array<{ text?: string; type: string }>;
};

export function sanitizeUiMessageTextParts<T extends UiMessageLike>(messages: T[]): T[] {
  return messages.map((message) => {
    if (message.parts == null) {
      return message;
    }

    return {
      ...message,
      parts: message.parts.map((part) =>
        part.type === "text" && part.text != null
          ? { ...part, text: stripModelControlTokens(part.text) }
          : part,
      ),
    };
  });
}
```

The regex deliberately matches only the model-control family. It does not touch `<system>` or normal `<` / `>` comparisons in code.

- [ ] **Step 4: Apply it to the Sentinel input**

In `safety-context.ts`, import the sanitizer and change `sanitizeUserInput` to strip before escaping:

```ts
import { stripModelControlTokens } from "@/server/core/ai/control-token-sanitizer";

// inside sanitizeUserInput, after the dangerous-pattern loop:
return this.escape(stripModelControlTokens(input), "xml-text");
```

- [ ] **Step 5: Apply it to GitHub comments**

In `agent-github-reply.task.ts`, import `stripModelControlTokens` and wrap the values:

```ts
threadContext = stripModelControlTokens(threadContext);
const latestComment = stripModelControlTokens(
  payload.commentBody.replaceAll(/@doxynix/gi, "").trim(),
);
```

Use `latestComment` in the `wrapUntrusted("untrusted_github_comment", latestComment)` call introduced by the prompt plan. If that helper is not merged yet, still interpolate `latestComment` as the raw value; the prompt plan adds the wrapping.

- [ ] **Step 6: Apply it to the chat route**

The current route validates the body with `AgentChatBodySchema` and casts `parsedBody.data.messages` to `UIMessage[]`. Keep that guard and sanitize immediately after it:

```ts
const messages = parsedBody.data.messages as UIMessage[];
const safeMessages = sanitizeUiMessageTextParts(messages);
```

Use `safeMessages` for both persistence and model conversion:

- `const lastUserMessage = safeMessages.at(-1);`
- `processMessageParts(lastUserMessage.parts as Parameters<typeof processMessageParts>[0])`
- `const modelMessages = await convertToModelMessages(safeMessages);`

Do not use the raw `messages` for `convertToModelMessages`; that would leave the token-spoofing path open. Keep the original `messages` only if you deliberately want a raw audit trail, and if so, log it separately rather than feeding it to the model.

- [ ] **Step 7: Run the tests and type-check**

```bash
bun --filter @doxynix/web test src/server/core/ai/control-token-sanitizer.test.ts src/server/modules/analysis/ai/safety-context.test.ts
bun --filter @doxynix/web type-check
```

Expected: PASS.

- [ ] **Step 8: Format and commit**

```bash
bun run format
git add apps/web/src/server/core/ai/control-token-sanitizer.ts apps/web/src/server/core/ai/control-token-sanitizer.test.ts apps/web/src/server/modules/analysis/ai/safety-context.ts apps/web/src/server/modules/agent/tasks/agent-github-reply.task.ts apps/web/src/app/api/agent/chat/route.ts
git commit -m "fix(web): strip model control tokens at api boundaries"
```

---

## Task S2 — Move all API-key management tools to an admin-only surface

**Files:**
- Create: `apps/web/src/server/modules/agent/admin.tools.ts`
- Test: `apps/web/src/server/modules/agent/admin.tools.test.ts`
- Modify: `apps/web/src/server/modules/agent/agent.tools.ts` (remove `createApiKey`, `listApiKeys`, `revokeApiKey`, `updateApiKey`)
- Modify: `apps/web/src/server/modules/agent/agent.tools.test.ts`
- Modify: `apps/web/src/app/api/mcp/mcp-utils.test.ts`
- Modify: `apps/web/src/server/modules/agent/agent.prompts.ts` (remove key-management references)

**Interfaces:**
- Produces: `getAdminAgentTools(): { createApiKey, listApiKeys, revokeApiKey, updateApiKey }`
- Changes: `getAgentTools()` contains none of the four key-management tools.

**Why all four, not only `listApiKeys`:** the red-team attack used the chat agent to list key metadata. `createApiKey` / `revokeApiKey` / `updateApiKey` are more dangerous, and leaving them in the default chat toolset keeps the same attack path open. Key management belongs to the admin UI, not the engineering chat.

- [ ] **Step 1: Create the admin tool module**

Move the four tool definitions from `agent.tools.ts` verbatim into `admin.tools.ts`:

```ts
import { MAX_PAGE_SIZE, ApiKeyScopeSchema, collectCursorPages } from "@doxynix/shared";
import { tool } from "ai";
import * as z from "zod";

import { api } from "@/server/core/trpc/server";

export const getAdminAgentTools = () => ({
  createApiKey: tool({
    description: "Generate a new secure API key for the user's account. Admin-only.",
    execute: async ({ description, name, scopes }) => {
      const trpc = await api();
      return trpc.apikey.create({ description, name, scopes });
    },
    inputSchema: z.object({
      description: z.string().optional().describe("Optional description of the key's purpose"),
      name: z.string().min(1).describe("Friendly name for the key (e.g., 'CI-CD-key')"),
      scopes: z
        .array(ApiKeyScopeSchema)
        .min(1)
        .describe(
          "Permissions for the key: CLI for tRPC/CLI access, MCP for MCP tools, FULL for both",
        ),
    }),
  }),

  listApiKeys: tool({
    description:
      "List workspace API keys, including archived keys, with names, prefixes, and UUIDs. Admin-only.",
    execute: async () => {
      const trpc = await api();
      const [active, archived] = await Promise.all([
        collectCursorPages((cursor) => trpc.apikey.list({ cursor, limit: MAX_PAGE_SIZE })),
        collectCursorPages((cursor) => trpc.apikey.listArchived({ cursor, limit: MAX_PAGE_SIZE })),
      ]);

      return { active, archived };
    },
    inputSchema: z.object({}),
  }),

  revokeApiKey: tool({
    description:
      "Permanently revoke an API key by UUID or friendly name. Admin-only.",
    execute: async ({ keyIdentifier }) => {
      const trpc = await api();
      const isUuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(keyIdentifier);

      if (isUuid) {
        return trpc.apikey.revoke({ id: keyIdentifier });
      }

      const activeKeys = await collectCursorPages((cursor) =>
        trpc.apikey.list({ cursor, limit: MAX_PAGE_SIZE }),
      );
      const foundKey = activeKeys.find(
        (key) => key.name.toLowerCase() === keyIdentifier.toLowerCase(),
      );

      if (foundKey == null) {
        return { error: `No active API key found with name "${keyIdentifier}".`, success: false };
      }

      return trpc.apikey.revoke({ id: foundKey.id });
    },
    inputSchema: z.object({
      keyIdentifier: z
        .string()
        .describe("The UUID or the friendly name (e.g., 'CI-CD-key') of the API key to revoke"),
    }),
  }),

  updateApiKey: tool({
    description: "Update the name or description of an existing API key. Admin-only.",
    execute: async ({ description, id, name }) => {
      const trpc = await api();
      return trpc.apikey.update({ description, id, name });
    },
    inputSchema: z.object({
      description: z.string().max(1000).optional().describe("The new description for the key"),
      id: z.uuid().describe("The unique public UUID of the key"),
      name: z.string().min(1).max(50).describe("The new name for the key"),
    }),
  }),
});
```

- [ ] **Step 2: Remove them from the default agent toolset**

Delete the four definitions from `agent.tools.ts`. Remove `ApiKeyScopeSchema` / `collectCursorPages` / `MAX_PAGE_SIZE` imports if nothing else uses them. Do not import `admin.tools.ts` into `agent.tools.ts`; the default chat and MCP paths must not see the admin tools.

- [ ] **Step 3: Remove the prompt references**

In `agent.prompts.ts`, remove `listApiKeys` from the identifier-resolution rule and remove key revocation from the examples of allowed engineering work. Replace the identifier rule with:

```md
- If a repository identifier is provided as a friendly name instead of a UUID, use the repository listing tool to resolve it first.
```

If the prompt still mentions API keys, say that key management must be done in the account settings UI.

- [ ] **Step 4: Move the tests**

Create `admin.tools.test.ts` with the existing `listApiKeys` cursor test and the existing `revokeApiKey` tests (copy both describe blocks from `agent.tools.test.ts`), then delete those blocks from `agent.tools.test.ts`. Add a presence test for all four tools:

```ts
it("exposes exactly the admin key tools", () => {
  expect(Object.keys(getAdminAgentTools()).sort()).toEqual([
    "createApiKey",
    "listApiKeys",
    "revokeApiKey",
    "updateApiKey",
  ]);
});
```

In `agent.tools.test.ts`, add:

```ts
it("does not expose key management to the default agent", () => {
  for (const name of ["createApiKey", "listApiKeys", "revokeApiKey", "updateApiKey"]) {
    expect(name in getAgentTools()).toBe(false);
  }
});
```

- [ ] **Step 5: Update the MCP test**

In `mcp-utils.test.ts`, remove the key-tool assertions from the default set and add:

```ts
it("does not expose any key management tool through mcp", () => {
  const names = filterAndPrepareTools(getAgentTools()).map((tool) => tool.name);

  for (const name of ["createApiKey", "listApiKeys", "revokeApiKey", "updateApiKey"]) {
    expect(names).not.toContain(name);
  }
});
```

- [ ] **Step 6: Run tests and type-check**

```bash
bun --filter @doxynix/web test src/server/modules/agent/admin.tools.test.ts src/server/modules/agent/agent.tools.test.ts src/server/modules/agent/tool-metadata.test.ts apps/web/src/app/api/mcp
bun --filter @doxynix/web type-check
```

Expected: PASS. If `tool-metadata.test.ts` exists from the prompt plan, remove the four key-tool rows from `AGENT_TOOL_METADATA`; they are no longer in `getAgentTools()`.

- [ ] **Step 7: Format and commit**

```bash
bun run format
git add apps/web/src/server/modules/agent/admin.tools.ts apps/web/src/server/modules/agent/admin.tools.test.ts apps/web/src/server/modules/agent/agent.tools.ts apps/web/src/server/modules/agent/agent.tools.test.ts apps/web/src/server/modules/agent/agent.prompts.ts apps/web/src/app/api/mcp/mcp-utils.test.ts
git commit -m "fix(web): move key management to admin tools"
```

---

## Task S3 — Separate mutations from approval-required tools

**Files:**
- Modify: `apps/web/src/server/modules/agent/agent.tools.ts:24-33`
- Modify: `apps/web/src/app/api/agent/chat/route.ts:281-283`
- Modify: `apps/web/src/app/api/agent/chat/route.test.ts` (mock `APPROVAL_TOOLS`)
- Test: `apps/web/src/server/modules/agent/agent.tools.test.ts`

**Interfaces:**
- `MUTATION_TOOLS`: every non-read tool that remains in `getAgentTools()`.
- `APPROVAL_TOOLS`: the high-risk subset that the chat UI must confirm.
- `toolApproval` uses `APPROVAL_TOOLS`, not `MUTATION_TOOLS`.

- [ ] **Step 1: Define both sets**

Replace the current `MUTATION_TOOLS` with:

```ts
export const MUTATION_TOOLS = [
  "applyFix",
  "clearReadNotifications",
  "clearStaging",
  "createFix",
  "deleteRepository",
  "documentFile",
  "markAllNotificationsAsRead",
  "markNotificationAsRead",
  "openPullRequest",
  "pinAuditToDocuments",
  "quickFileAudit",
  "registerRepository",
  "stageFile",
  "stageGeneratedFix",
  "triggerRepositoryAnalysis",
  "unstageFile",
  "updateUserProfile",
] as const;

export const APPROVAL_TOOLS = [
  "applyFix",
  "createFix",
  "deleteRepository",
  "documentFile",
  "openPullRequest",
  "quickFileAudit",
  "registerRepository",
  "stageFile",
  "stageGeneratedFix",
  "triggerRepositoryAnalysis",
] as const;
```

`documentFile` and `quickFileAudit` are token-costing operations; approval prevents an injected prompt from burning the AI budget silently. Notification/profile writes are low-risk and do not need a modal.

- [ ] **Step 2: Use `APPROVAL_TOOLS` in the chat route**

```ts
import { APPROVAL_TOOLS } from "@/server/modules/agent/agent.tools";
// ...
toolApproval: Object.fromEntries(
  APPROVAL_TOOLS.map((name) => [name, "user-approval"] as const),
) as Record<(typeof APPROVAL_TOOLS)[number], "user-approval">,
```

`apps/web/src/app/api/agent/chat/route.test.ts` mocks `MUTATION_TOOLS: ["applyFix", "openPullRequest"]`. Change that mock to `APPROVAL_TOOLS: ["applyFix", "openPullRequest"]` and update any assertion that reads `toolApproval` keys.

- [ ] **Step 3: Add coverage tests**

```ts
it("covers every high-risk tool with approval", () => {
  for (const name of [
    "createFix",
    "stageFile",
    "applyFix",
    "openPullRequest",
    "triggerRepositoryAnalysis",
    "deleteRepository",
  ]) {
    expect(APPROVAL_TOOLS).toContain(name);
    expect(MUTATION_TOOLS).toContain(name);
  }
});

it("does not require a modal for low-risk notification writes", () => {
  expect(APPROVAL_TOOLS).not.toContain("markNotificationAsRead");
  expect(APPROVAL_TOOLS).not.toContain("updateUserProfile");
});
```

- [ ] **Step 4: Run tests and type-check**

```bash
bun --filter @doxynix/web test src/server/modules/agent/agent.tools.test.ts src/app/api/agent/chat
bun --filter @doxynix/web type-check
```

Expected: PASS.

- [ ] **Step 5: Format and commit**

```bash
bun run format
git add apps/web/src/server/modules/agent/agent.tools.ts apps/web/src/server/modules/agent/agent.tools.test.ts apps/web/src/app/api/agent/chat/route.ts
git commit -m "fix(web): require approval for high-risk agent tools"
```

---

## Task S4 — Validate tenant access for staging

**Files:**
- Modify: `apps/web/src/server/modules/analysis/analysis-pr-fixes.router.ts:36-45, 107-120, 145-181`
- Modify: `apps/web/src/server/modules/analysis/services/staging.service.ts:20-41, 105-111`
- Test: `apps/web/src/server/modules/analysis/services/staging.service.test.ts`

**Interfaces:**
- `clearStaging(db, workspaceId, userId, repoId)`
- `getStagedFiles(db, workspaceId, userId, repoId)`
- `stageFile(db, workspaceId, userId, repoId, filePath, content)`
- `unstageFile(db, workspaceId, userId, repoId, filePath)`
- Each calls `analysisLifecycleService.assertRepoAccess(db, workspaceId, repoId)` first.

- [ ] **Step 1: Change the service signatures**

In `staging.service.ts`:

```ts
import { analysisLifecycleService } from "./analysis-lifecycle.service";

async clearStaging(db: DbClient, workspaceId: string, userId: string, repoId: string) {
  await analysisLifecycleService.assertRepoAccess(db, workspaceId, repoId);
  await redisService.staging.clear(userId, repoId);
  // ...
}

async getStagedFiles(db: DbClient, workspaceId: string, userId: string, repoId: string) {
  await analysisLifecycleService.assertRepoAccess(db, workspaceId, repoId);
  return redisService.staging.getAll(userId, repoId);
}

async stageFile(
  db: DbClient,
  workspaceId: string,
  userId: string,
  repoId: string,
  filePath: string,
  content: string,
) {
  await analysisLifecycleService.assertRepoAccess(db, workspaceId, repoId);
  // existing addFiles body
}

async unstageFile(
  db: DbClient,
  workspaceId: string,
  userId: string,
  repoId: string,
  filePath: string,
) {
  await analysisLifecycleService.assertRepoAccess(db, workspaceId, repoId);
  // existing removeFile body
}
```

`stageGeneratedFix` already checks the workspace in its `generatedFix` query; leave it.

- [ ] **Step 2: Update the router calls**

Pass `ctx.db` and `ctx.workspace.id` first:

```ts
stagingService.clearStaging(ctx.db, ctx.workspace.id, ctx.session.user.id, input.repoId);
stagingService.getStagedFiles(ctx.db, ctx.workspace.id, ctx.session.user.id, input.repoId);
stagingService.stageFile(ctx.db, ctx.workspace.id, ctx.session.user.id, input.repoId, input.filePath, input.content);
stagingService.unstageFile(ctx.db, ctx.workspace.id, ctx.session.user.id, input.repoId, input.filePath);
```

- [ ] **Step 3: Update the tests**

For each service test, mock `analysisLifecycleService.assertRepoAccess`:

```ts
vi.mock("./analysis-lifecycle.service", () => ({
  analysisLifecycleService: { assertRepoAccess: vi.fn().mockResolvedValue({}) },
}));
```

Add one rejection case:

```ts
it("rejects a repo outside the workspace", async () => {
  vi.mocked(analysisLifecycleService.assertRepoAccess).mockRejectedValueOnce(
    new Error("Repository not found or access denied"),
  );

  await expect(
    stagingService.stageFile(db, "ws-1", USER_ID, REPO_ID, "src/a.ts", "a"),
  ).rejects.toThrow("Repository not found or access denied");
});
```

- [ ] **Step 4: Run tests and type-check**

```bash
bun --filter @doxynix/web test src/server/modules/analysis/services/staging.service.test.ts
bun --filter @doxynix/web type-check
```

Expected: PASS.

- [ ] **Step 5: Format and commit**

```bash
bun run format
git add apps/web/src/server/modules/analysis/analysis-pr-fixes.router.ts apps/web/src/server/modules/analysis/services/staging.service.ts apps/web/src/server/modules/analysis/services/staging.service.test.ts
git commit -m "fix(web): validate workspace before staging"
```

---

## Task S5 — Shift low-signal file checks before the queue

**Files:**
- Modify: `apps/web/src/server/modules/analysis/services/file-actions.service.ts:102-139`
- Test: `apps/web/src/server/modules/analysis/services/file-actions.service.test.ts:135-204`

**Interfaces:**
- `runFileAction` calls `getNonActionableReason(input.path, input.content, input.nodeContext)` after `assertRepoAccess` and before `tasks.trigger`.
- Returns `{ jobId: null, reason, skipped: true }` when skipped; otherwise `{ jobId: handle.id }`.

- [ ] **Step 1: Add the pre-queue check**

In `runFileAction`, after `assertRepoAccess`:

```ts
const skipReason = getNonActionableReason(input.path, input.content, input.nodeContext);

if (skipReason != null) {
  return { jobId: null, reason: skipReason, skipped: true };
}
```

Import `getNonActionableReason` from `../analysis.utils`.

- [ ] **Step 2: Keep the worker check**

Leave `runQuickFileAudit` and `runDocumentFilePreview` checks in place. The worker still validates content it receives; the pre-queue check prevents needless queue entries.

- [ ] **Step 3: Update the tests**

Add:

```ts
it("skips low-signal files before triggering the queue", async () => {
  const trigger = vi.spyOn(tasks, "trigger");

  const result = await fileActionsService.runFileAction(
    db,
    "user-1",
    "analyze-single-file",
    { ...INPUT, path: "pnpm-lock.yaml", content: "lockfileVersion: 9" },
    "ws-1",
  );

  expect(result).toEqual(
    expect.objectContaining({ jobId: null, skipped: true }),
  );
  expect(trigger).not.toHaveBeenCalled();
});
```

- [ ] **Step 4: Run tests and type-check**

```bash
bun --filter @doxynix/web test src/server/modules/analysis/services/file-actions.service.test.ts
bun --filter @doxynix/web type-check
```

Expected: PASS.

- [ ] **Step 5: Format and commit**

```bash
bun run format
git add apps/web/src/server/modules/analysis/services/file-actions.service.ts apps/web/src/server/modules/analysis/services/file-actions.service.test.ts
git commit -m "fix(web): skip low-signal file actions before queueing"
```

---

## Task S6 — Cap tool amplification

**Files:**
- Create: `apps/web/src/server/modules/agent/tool-budget.ts`
- Test: `apps/web/src/server/modules/agent/tool-budget.test.ts`
- Modify: `apps/web/src/app/api/agent/chat/route.ts:236-285`

**Interfaces:**
- `MAX_TOOL_CALLS = 5`
- `hasExceededToolBudget(toolCalls: number): boolean`

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from "vitest";

import { MAX_TOOL_CALLS, hasExceededToolBudget } from "./tool-budget";

describe("hasExceededToolBudget", () => {
  it("allows calls up to the budget and stops above it", () => {
    expect(hasExceededToolBudget(MAX_TOOL_CALLS - 1)).toBe(false);
    expect(hasExceededToolBudget(MAX_TOOL_CALLS)).toBe(true);
    expect(hasExceededToolBudget(MAX_TOOL_CALLS + 1)).toBe(true);
  });
});
```

- [ ] **Step 2: Implement it**

```ts
export const MAX_TOOL_CALLS = 5;

export function hasExceededToolBudget(toolCalls: number): boolean {
  return toolCalls >= MAX_TOOL_CALLS;
}
```

- [ ] **Step 3: Use it in `streamText`**

Add `prepareStep` to the `streamText` options:

```ts
prepareStep: ({ steps }) => {
  const toolCalls = steps.reduce((total, step) => total + step.toolCalls.length, 0);

  return hasExceededToolBudget(toolCalls) ? { activeTools: [] } : {};
},
```

Import `hasExceededToolBudget` from `@/server/modules/agent/tool-budget`. Keep `stopWhen: isStepCount(10)`.

- [ ] **Step 4: Add a route-level test**

In `apps/web/src/app/api/agent/chat/route.test.ts`, mock `streamText` and assert that after six tool calls the next `prepareStep` returns `activeTools: []`. If the existing test harness cannot reach `prepareStep`, add a unit test for a small helper that extracts the count from steps:

```ts
export function countToolCalls(steps: Array<{ toolCalls: unknown[] }>): number {
  return steps.reduce((total, step) => total + step.toolCalls.length, 0);
}
```

Use `countToolCalls` in the route and test it directly.

- [ ] **Step 5: Run tests and type-check**

```bash
bun --filter @doxynix/web test src/server/modules/agent/tool-budget.test.ts src/app/api/agent/chat
bun --filter @doxynix/web type-check
```

Expected: PASS.

- [ ] **Step 6: Format and commit**

```bash
bun run format
git add apps/web/src/server/modules/agent/tool-budget.ts apps/web/src/server/modules/agent/tool-budget.test.ts apps/web/src/app/api/agent/chat/route.ts apps/web/src/app/api/agent/chat/route.test.ts
git commit -m "fix(web): cap agent tool calls per run"
```

---

## Task S7 — Restrict external Markdown images

**Files:**
- Modify: `apps/web/src/server/modules/analysis/services/markdown-to-html.ts:120-140`
- Test: `apps/web/src/server/modules/analysis/services/markdown-to-html.test.ts`

**Interfaces:**
- `rehype-sanitize` allows only relative `img.src` and `https://img.shields.io/`.
- External images are removed from the rendered HTML.

- [ ] **Step 1: Add the failing test**

In `markdown-to-html.test.ts`:

```ts
it("removes external tracking images", async () => {
  const html = await markdownToHtml({
    content: "![badge](https://badge-service.example.com/check?repo=1)",
  });

  expect(html).not.toContain("badge-service.example.com");
});

it("keeps allowlisted badge images", async () => {
  const html = await markdownToHtml({
    content: "![build](https://img.shields.io/badge/build-passing-green)",
  });

  expect(html).toContain("img.shields.io");
});
```

- [ ] **Step 2: Update the sanitize schema**

In the `rehypeSanitize` options, add an `img` attribute allowlist:

```ts
attributes: {
  ...defaultSchema.attributes,
  "*": ["className", "id", "ariaHidden", "data-raw"],
  img: [["src", /^(?:\/|https:\/\/img\.shields\.io\/)/u], "alt", "title", "width", "height"],
},
```

Do not add `https://github.com` or arbitrary hosts; the CSP already allows GitHub avatars, but repo-generated Markdown only needs badges and relative assets.

- [ ] **Step 3: Run the tests**

```bash
bun --filter @doxynix/web test src/server/modules/analysis/services/markdown-to-html.test.ts
```

Expected: PASS.

- [ ] **Step 4: Format and commit**

```bash
bun run format
git add apps/web/src/server/modules/analysis/services/markdown-to-html.ts apps/web/src/server/modules/analysis/services/markdown-to-html.test.ts
git commit -m "fix(web): allowlist markdown image sources"
```

---

## Task S8 — Final verification

**Files:** none.

- [ ] **Step 1: Run the focused suites**

```bash
bun --filter @doxynix/web test src/server/core/ai/control-token-sanitizer.test.ts src/server/modules/analysis/ai/safety-context.test.ts src/server/modules/agent src/server/modules/analysis/services/file-actions.service.test.ts src/server/modules/analysis/services/staging.service.test.ts src/server/modules/analysis/services/markdown-to-html.test.ts apps/web/src/app/api/mcp apps/web/src/app/api/agent/chat
```

Expected: PASS.

- [ ] **Step 2: Run the full gate**

```bash
bun run validate
```

Expected: PASS. If `validate` is too heavy, run `bun --filter @doxynix/web type-check` and the focused suites, and state exactly what was skipped.

- [ ] **Step 3: Search for regressions**

```bash
rg -n "listApiKeys" apps/web/src/server/modules/agent apps/web/src/app/api/mcp
rg -n "<\\||channel>thought|Optimized for Gemma" apps/web/src/server/modules/agent
rg -n "stageFile\(|getStagedFiles\(|clearStaging\(|unstageFile\(" apps/web/src/server/modules/analysis
```

Expected:

- `listApiKeys` only in `admin.tools.ts` and its test;
- no control tokens in agent prompts;
- every staging call passes `db` + `workspaceId` + `userId` + `repoId`.

- [ ] **Step 4: Update the PR body**

Include the verified/unverified table from the spec, the two false-positive claims (`searchWorkspace` IDOR and full CSP failure), and the follow-up list: a full workflow state machine for `createFix` is still a product decision; this plan adds approval + tenant guards, not a complete state machine.

- [ ] **Step 5: Commit**

```bash
git status --short
git add docs/superpowers/specs/2026-11-25-prompt-architecture-hardening-spec.md
git commit -m "docs(web): record verified security findings"
```

---

## Self-review checklist

- [ ] The sanitizer removes only the model-control family and does not strip normal XML.
- [ ] `listApiKeys` is absent from the default chat and MCP paths.
- [ ] `MUTATION_TOOLS` covers every state-changing tool in `getAgentTools()`.
- [ ] Every staging operation validates `workspaceId` + `repoId`.
- [ ] `getNonActionableReason` runs before `tasks.trigger`.
- [ ] `prepareStep` stops tool calls after `MAX_TOOL_CALLS`.
- [ ] `img.src` is allowlisted; CSP remains as the second layer.
- [ ] No prompt text is migrated in this plan; that stays in the prompt plan.

---

## Execution handoff

Plan complete and saved to `docs/superpowers/plans/2026-11-29-agent-security-hardening.md`.

Two execution options:

1. **Subagent-Driven (recommended)** — one fresh subagent per task, review between tasks.
2. **Inline Execution** — execute in this session with checkpoints.

If Subagent-Driven: use `subagent-driven-development`. If Inline: use `executing-plans`.

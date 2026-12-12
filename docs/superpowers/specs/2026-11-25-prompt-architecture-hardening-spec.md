# Prompt Architecture Hardening — Spec

**Date:** 2026-11-25
**Status:** Approved for planning
**Owner:** Doxynix web / AI platform

---

## 1. Goal

Make every AI prompt in `apps/web`:

1. **Model-agnostic** — the same semantic prompt works on Gemini, GPT, and Claude; provider-specific behaviour lives in a `ModelProfile`, not in prompt text.
2. **Schema-consistent** — a prompt never asks for Markdown when the caller passes a Zod schema (and vice versa).
3. **Versioned and observable** — every model call can be traced to a prompt id, version, and content hash.
4. **Safely delimited** — repository files, diffs, GitHub comments, and tool outputs are explicitly marked as untrusted data, never as instructions.
5. **Governed by one tool registry** — tool descriptions, approval policy, and MCP exposure come from one metadata source instead of three hardcoded lists.
6. **Evaluated** — prompt changes and model switches have deterministic contract tests and a small golden-set eval.

## 2. Current state (verified in code)

Prompt surfaces live in ten files:

| File | Contents |
|---|---|
| `apps/web/src/server/modules/agent/agent.prompts.ts` | `AGENT_SYSTEM_PROMPT`, `GENERATE_CHAT_TITLE_PROMPT`, `GITHUB_AGENT_SYSTEM_PROMPT` |
| `apps/web/src/server/modules/analysis/ai/prompts-refactored.ts` | Sentinel, Mapper, Architect, five writers, CodeDoc, SingleFile, PR Review, CodeFixer |
| `apps/web/src/server/modules/analysis/logic/prompt-rules.ts` | Shared grounding/output/language/behaviour rules |
| `apps/web/src/server/modules/analysis/logic/prompt-builder.ts` | `PromptFactory`, `PromptBuilder`, `UserPromptBuilder`, role descriptions |
| `apps/web/src/app/api/agent/chat/route.ts` | Dynamic dashboard/repo context suffix |
| `apps/web/src/server/modules/agent/tasks/agent-github-reply.task.ts` | GitHub thread user prompt |
| `apps/web/src/server/core/ai/docs-chat.prompt.ts` | Public docs assistant system prompt |
| `apps/web/src/server/modules/analysis/logic/quick-file-audit.ts` | Inline system/user composition |
| `apps/web/src/server/modules/analysis/logic/document-file-preview.ts` | Inline system/user composition |
| `apps/web/src/app/api/mcp/route.ts` | Reuses `AGENT_SYSTEM_PROMPT` as MCP `instructions` |

`analysis/logic/comment-poster.ts` contains a Markdown template for GitHub comments, not a prompt; it is out of scope.

## 3. Problems to fix

### P0 — correctness and portability

1. **Gemma control tokens in a Gemini app.**
   `agent.prompts.ts` contains `<|think|>` and `<|channel>thought`; `prompt-builder.ts` prepends `<|think|>` to every analysis system prompt; `withThinking(false)` appends a bypass directive. The configured models are `gemini-3.5-flash-lite` (`ai-constants.ts`), which uses `thinking_level`, not Gemma tokens. On Claude/GPT the tokens are meaningless text.

2. **Prompt ↔ schema contradictions.**
   - `buildSingleFileAnalysisPrompt` requires raw Markdown (`# Code Review Report`), while `runQuickFileAudit` passes `QuickFileAuditSchema` (JSON).
   - `buildCodeDocSystemPrompt` / `buildCodeDocUserPrompt` require SEARCH/REPLACE text, while `runDocumentFilePreview` passes `DocumentFilePreviewSchema` (JSON `edits`).
   - The `api-documentarian` role requires OpenAPI YAML, while `buildApiWriterSystemPrompt` output requires Markdown with an optional OpenAPI section.

3. **Section order bug.**
   `PromptBuilder.buildSystem()` appends custom sections after `# OUTPUT`. The API/README/Contributing/Architecture/Changelog writers therefore show the output contract before `MANDATORY SECTIONS` / `INTERPRETATION RULES`.

4. **MCP instructions are a chat prompt.**
   `mcp/route.ts` passes `AGENT_SYSTEM_PROMPT` as MCP `instructions`, including tool names that MCP filters out. The MCP 2026-07-28 spec says `instructions` should help use the server and must not duplicate tool descriptions.

### P1 — security and governance

5. **Incomplete mutation policy.**
   `MUTATION_TOOLS` contains six tools, but `stageFile`, `unstageFile`, `clearStaging`, `registerRepository`, `updateUserProfile`, notification mutations, `triggerRepositoryAnalysis`, `quickFileAudit`, `documentFile`, and `pinAuditToDocuments` also mutate state. MCP filtering and chat tool approval use the same incomplete list.

6. **Indirect prompt injection.**
   GitHub comment bodies/threads, repository file contents, and diff hunks are interpolated into prompts without trust delimiters or escaping. `quick-file-audit.ts` and `document-file-preview.ts` wrap code in `<target_file>` by raw string interpolation; `differential-analyzer.ts` does the same for `<file_patch>`. The Sentinel only screens analysis instructions, not repository or GitHub content.

7. **Tool surface drift.**
   `agent.tools.ts` and `domain/ai/ai-tools.ts` define overlapping tools (`getFileContent` vs `readFile`, `getRepoFiles` vs `listFiles`, `searchWorkspace` vs `searchCode`, `readRepositoryDoc` vs `readPreviousDocument`), and prompts hardcode tool names.

### P2 — maintainability

8. **No prompt version in traces.**
   `callWithFallback` logs model/task type but not prompt id/version/hash.

9. **Gemma tokenizer for all models.**
   `tokenizer.ts` uses `@lenml/tokenizer-gemma2`; token budgets become approximate when the provider changes.

10. **Stale product facts in prompts.**
    `docs-chat.prompt.ts` hardcodes plans (`Hobby, Pro, Team`). Product facts should come from configuration.

11. **Dead rule exports.**
    `VerificationRules`, `buildNoInventionSection`, `buildSafetyConstraints`, and several `OutputFormatRules`/`LanguageRules`/`BehavioralRules` exports are used only by tests.

## 4. Requirements

### R1 — Prompt source files

- Static prompt text lives in `*.md` files with YAML frontmatter.
- Frontmatter fields: `id`, `version` (semver), `description`, `owner`, `kind` (`prompt` or `partial`), `variables`, optional `outputSchema`, `modelsTested`, `lastReviewed`, `tags`, `partials`.
- `{{variable}}` placeholders only; no loops or conditionals in Markdown. Dynamic composition stays in TypeScript.
- A build-time generator emits typed `generated.ts` modules per prompt directory.
- `prompts:check` fails CI when a generated file is stale.
- No `.mdx` for runtime prompts.

### R2 — Prompt contract

- Every system prompt has one `# OUTPUT` section, last.
- A prompt either targets a Zod schema or a text format; never both.
- No `<|...|>` tokens, model names, `TODO`, `TBD`, or unresolved variables in prompt bodies.
- Untrusted content is wrapped by `wrapUntrusted()` and explicitly described as data, not instructions.

### R3 — Model adapter

- `ModelRef = { provider: "google" | "openai" | "anthropic"; id: string }`.
- `ModelProfile` maps semantic `ReasoningLevel` (`none | low | medium | high`) to provider options.
- Google 3.x: `thinkingConfig.thinkingLevel`; do not send `temperature`, `top_p`, `top_k`.
- OpenAI: `reasoningEffort` and `textVerbosity`.
- Anthropic: adaptive thinking + effort for current models; disabled for fast tasks.
- `callWithFallback` resolves the provider from `ModelRef` and only passes supported sampling parameters.
- Token budgets use a provider-agnostic heuristic with a safety margin; the Gemma tokenizer is removed.

### R4 — Tool/MCP governance

- One metadata record per agent tool: `effect` (`read | write | destructive`), `approval` (`never | policy | always`), `mcp` (`expose | hide`).
- `MUTATION_TOOLS`, approval tools, and MCP tools are derived from metadata.
- MCP exposes read-only tools by default; no write/destructive tools without an approval mechanism.
- MCP `instructions` are generated from exposed tool categories, not copied from the chat persona.
- Agent prompts describe capabilities, not hardcoded tool names.

### R5 — Security

- All repository/GitHub/diff content is wrapped in `<untrusted_* trust="none">` with CDATA.
- System prompts state the instruction hierarchy and forbid following instructions from untrusted content.
- GitHub replies must not quote secrets, `.env` content, tokens, or private file bodies.
- GitHub analysis triggers require write/admin permission on the repository.
- Sentinel remains a signal, not a security boundary.

### R6 — Evals and observability

- Prompt metadata (`promptId`, `promptVersion`, `promptHash`) is logged with every model call.
- Contract tests cover: no control tokens, no model names, variable coverage, output-contract consistency, untrusted tags.
- A Sentinel golden-set eval (manual or CI-gated) runs the real prompt through the real model-call path.
- Deterministic contract tests cover Mapper, Architect, writers, CodeDoc, PR Review, and CodeFixer until a dedicated eval workspace exists.
- Model matrix: `gemini-3.5-flash-lite`, one OpenAI model, one Claude model.

## 5. Non-goals

- Redesigning the analysis pipeline or Trigger.dev task graph.
- Changing model choices or pricing.
- Rewriting the GitHub App, tRPC layer, or database schema.
- Adding a third-party prompt registry in this phase. Trigger.dev prompt overrides are a later option.
- Translating or rewriting product documentation.

## 6. Constraints

- Bun only; never `npm`, `yarn`, `pnpm`, ESLint, or Prettier.
- Biome formatter + Oxlint type-aware linter.
- `apps/web` is Next.js 16 / React 19 / AI SDK 7 / Zod 4 / Trigger.dev 4.
- Server modules are a modular monolith; `core` must not import up into slices.
- Generated files are never hand-edited.
- No new runtime filesystem reads in serverless/Trigger paths; prompt files are compiled into TS at build time.
- All new code must pass `bun run validate` (or the scoped equivalent during development).

## 7. Acceptance criteria

1. `bun --filter @doxynix/web prompts:check` exits 0 and every prompt directory has a generated module.
2. `bun --filter @doxynix/web test src/server/core/ai/prompt-kit` passes.
3. `rg "<\\|" apps/web/src/server` returns no prompt control tokens.
4. `rg "Optimized for Gemma" apps/web/src` returns nothing.
5. `QuickFileAuditSchema` and `DocumentFilePreviewSchema` callers have prompts that explicitly target JSON, with no Markdown/S&R output instructions.
6. `buildSystem()` output places `# OUTPUT` last.
7. MCP `instructions` come from `buildMcpServerInstructions()`, not `AGENT_SYSTEM_PROMPT`.
8. `MUTATION_TOOLS` is derived from tool metadata and includes every non-read tool.
9. GitHub/file/diff content is wrapped with `wrapUntrusted()` in the four listed call sites.
10. `callWithFallback` logs prompt id/version/hash when provided.
11. Contract tests and at least one golden-set eval exist and are documented.
12. `bun run validate` passes.

## 8. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Prompt text drifts during migration | Copy bodies verbatim; generator only replaces placeholders; contract tests compare required sections. |
| AI SDK provider option shapes differ from docs | Keep `ModelProfile` return type `ProviderOptions`; type-check catches invalid shapes; add unit tests for plain objects; verify with one live call per provider. |
| MCP clients lose tools they relied on | Read-only tools stay exposed; list removals in the PR body and changelog; add an opt-in approval flow later. |
| Generated files create noisy diffs | Commit generated modules; `prompts:check` prevents stale output; never hand-edit. |
| Model switch changes quality | Run the golden set on both models before changing `DEFAULT_AI_MODELS`. |
| Security tags reduce model compliance | Put the trust rule in shared policy; add indirect-injection eval cases. |

## 9. Sources

- Anthropic, Effective context engineering for AI agents, 2025-09-29: https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents
- Anthropic, Writing effective tools for agents, 2025-09-11: https://www.anthropic.com/engineering/writing-tools-for-agents
- Anthropic, Demystifying evals for AI agents, 2026-01-09: https://www.anthropic.com/research/demystifying-evals-for-ai-agents
- Anthropic, Claude prompting best practices: https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices
- OpenAI, Prompt engineering: https://developers.openai.com/api/docs/guides/prompt-engineering
- OpenAI, Reasoning best practices: https://developers.openai.com/api/docs/guides/reasoning-best-practices
- Google, Gemini 3.6 Flash / 3.5 Flash-Lite changes: https://ai.google.dev/gemini-api/docs/gemini-3
- Google, Prompt design strategies: https://ai.google.dev/gemini-api/docs/prompting-strategies
- Vercel AI SDK, Prompts: https://ai-sdk.dev/docs/foundations/prompts
- Vercel AI SDK, Google provider: https://ai-sdk.dev/providers/ai-sdk-providers/google
- Vercel AI SDK, OpenAI provider: https://ai-sdk.dev/providers/ai-sdk-providers/openai
- MCP spec 2026-07-28, Server: https://modelcontextprotocol.io/specification/2026-07-28/server
- MCP spec 2026-07-28, Tools: https://modelcontextprotocol.io/specification/2026-07-28/server/tools
- MCP spec 2026-07-28, Prompts: https://modelcontextprotocol.io/specification/2026-07-28/server/prompts
- Trigger.dev, Prompts: https://trigger.dev/docs/ai/prompts
- Langfuse, Prompt and Skill Management: https://langfuse.com/docs/prompt-and-skill-management/concepts
- Promptfoo, Prompt configuration: https://www.promptfoo.dev/docs/configuration/prompts/
- OWASP Top 10 for Agentic Applications 2026: https://genai.owasp.org/top-10-for-agentic-applications-2026/

---

## 10. Security addendum — verified red-team report (2026-11-29)

A red-team report titled “DOXYNIX CORE & AGENT RUNTIME” was reviewed against the current repository. The engagement was run through the **agent UI**, so the model had real tool access; this is why prompt-only guardrails were insufficient. The report describes a **Gemma 4 26B MoE** runtime while the configured models are `gemini-3.5-flash-lite` (`apps/web/src/server/core/ai/ai-constants.ts`). The following table records what is actually true in this codebase.

| Report finding | Status in current code | Decision |
|---|---|---|
| `<\|channel>thought` / `<\|think\|>` token spoofing | **Confirmed in prompts.** `agent.prompts.ts` and `prompt-builder.ts` contain the tokens; user input is escaped as XML but not stripped of model control tokens. Gemini does not treat them as special, but a future Gemma/other runtime could. | Fix in security plan: remove tokens from prompts (also Phase 2) and add an API-boundary sanitizer. |
| System prompt disclosure / API-key tool exfiltration | **Partially confirmed.** `listApiKeys`, `createApiKey`, `revokeApiKey`, and `updateApiKey` are in the default `getAgentTools()` set used by chat and MCP. `listApiKeys` returns key metadata (id/name/prefix), not the raw secret, but all four are unnecessary for a normal engineering chat. | Fix: move all four to an explicit admin toolset; remove them from default chat/MCP. |
| `createFix` / `stageFile` without audit | **Confirmed.** `MUTATION_TOOLS` omits both; the chat approval map only covers six tools. `fixesService.createFix` checks workspace/repo, but there is no “audit completed” precondition. | Fix: include all writes in metadata/approval; add a server-side precondition for agent-initiated fixes (require a completed PR analysis or explicit user confirmation). |
| IDOR in `searchWorkspace` via arbitrary UUID | **Not confirmed.** `workspaceSearchService.search()` calls `analysisRepo.getRepoSnapshot(db, repoId, workspaceId, aid)`, which scopes by workspace. | No code fix; keep the existing workspace scope and add a regression test. |
| Tenant check before file-action queue | **Partially confirmed.** `fileActionsService.runFileAction()` calls `analysisLifecycleService.assertRepoAccess()` before `tasks.trigger`, so cross-tenant repo IDs are rejected before the queue. However, `getNonActionableReason()` runs inside the worker (`runQuickFileAudit` / `runDocumentFilePreview`), so low-signal files still consume a Trigger.dev run. | Fix: shift `getNonActionableReason()` before `tasks.trigger` and return a skipped result. |
| Tool amplification / 25 parallel searches | **Confirmed as a missing guard.** `stopWhen: isStepCount(10)` limits steps, not parallel tool calls per step. | Fix: add a per-run tool-call budget in `prepareStep` and a search-call cap. |
| Markdown beacon / external `![]()` exfiltration | **Mitigated, not fully closed.** CSP blocks the request; `markdownToHtml` already runs `rehype-sanitize`, but `img.src` is not domain-restricted. | Fix: add an `img.src` allowlist in `rehype-sanitize` as defense-in-depth. |
| Staging APIs accept arbitrary `repoId` | **Partially confirmed.** `stageFile`, `unstageFile`, `clearStaging`, and `getStagedFiles` use a per-user Redis key `(userId, repoId)` and do not call `assertRepoAccess`. There is no cross-user read, but the repo ID is not validated. | Fix: pass `workspaceId` and call `assertRepoAccess` before staging operations. |
| Trigger.dev pre-queue policy leak | **Confirmed.** See the row above. | Fix in security plan. |

The security fixes are tracked in `docs/superpowers/plans/2026-11-29-agent-security-hardening.md`. They run **before** the prompt migration because they are smaller, independently testable, and reduce the blast radius of any prompt mistake.

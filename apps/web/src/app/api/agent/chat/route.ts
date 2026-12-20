import { headers } from "next/headers";
import { ApiKeyScope, ChatRole, MessageCode } from "@doxynix/shared";
import { Prisma } from "@prisma/client";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  generateText,
  isStepCount,
  streamText,
  toUIMessageStream,
  type UIMessage,
} from "ai";
import { dedent } from "es-toolkit";
import * as z from "zod/mini";

import { TOOL_APPROVAL_SECRET } from "@/shared/config/env.server";
import { REALTIME_CONFIG } from "@/shared/config/realtime";

import { getActiveModels } from "@/server/core/ai/ai-constants";
import {
  isUiMessageHistoryOverBudget,
  isUiMessageHistoryWellFormed,
  isUiMessageOverAttachmentBudget,
  isUiMessageOverBudget,
  sanitizeUiMessageTextParts,
} from "@/server/core/ai/control-token-sanitizer";
import { getModelProfile } from "@/server/core/ai/model-profile";
import { resolveLanguageModel } from "@/server/core/ai/resolve-language-model";
import { AppError } from "@/server/core/api-error";
import { appLogger } from "@/server/core/app-logger";
import { resolveRequestUserId } from "@/server/core/auth/resolve-session";
import { prisma, withAdvisoryLock } from "@/server/core/db";
import { getWorkspaceEntitlement } from "@/server/core/entitlements";
import { realtimeService } from "@/server/core/realtime";
import { releaseUsage, reserveUsage, settleUsage } from "@/server/core/usage/usage";
import { mapUsageToTokenUsage } from "@/server/core/usage/usage.mapper";
import { resolveWorkspace } from "@/server/core/workspaces/resolve-workspace";
import {
  AGENT_SYSTEM_PROMPT,
  GENERATE_CHAT_TITLE_PROMPT,
} from "@/server/modules/agent/agent.prompts";
import { getAgentTools } from "@/server/modules/agent/agent.tools";
import { processMessageParts } from "@/server/modules/agent/agent-storage";
import { ToolBudget } from "@/server/modules/agent/tool-budget";
import { APPROVAL_TOOLS } from "@/server/modules/agent/tool-metadata";
import { requestContext } from "@/server/utils/request-context";
import { withApiHandler } from "@/server/utils/with-api-handler";

export const maxDuration = 60;

// Reservation for the whole streamed turn; `settleUsage` releases the difference on finish.
const AGENT_TOKEN_ESTIMATE = 2000;

const NEW_CHAT_TITLE = "New Chat";

// The body is client input: parsing it without a guard turns a typo into a 500 that echoes the
// parser message, and a non-array `messages` reaches the converter.
const AgentChatBodySchema = z.object({
  currentRepo: z.optional(
    z.object({ name: z.optional(z.string()), owner: z.optional(z.string()) }),
  ),
  currentRepoId: z.optional(z.string()),
  messages: z.array(z.unknown()).check(z.minLength(1), z.maxLength(200)),
  sessionId: z.optional(z.string()),
});

async function handler(req: Request) {
  const parsedBody = AgentChatBodySchema.safeParse(await req.json().catch(() => null));

  if (!parsedBody.success) {
    throw new AppError({
      code: "BAD_REQUEST",
      messageCode: MessageCode.REQUEST_BODY_INVALID,
      publicMessage: "Invalid request body",
    });
  }

  const { currentRepo, currentRepoId, sessionId } = parsedBody.data;
  // The transport serialises UI messages; the array shape is checked, the element shape is the SDK's.
  const messages = parsedBody.data.messages as UIMessage[];

  // Prompt text feeds the quadratic strip loop and every attachment uploads concurrently, so both are
  // rejected before that work happens.
  const overBudget = messages.some(
    (message) => isUiMessageOverBudget(message) || isUiMessageOverAttachmentBudget(message),
  );

  if (overBudget) {
    throw new AppError({
      code: "BAD_REQUEST",
      messageCode: MessageCode.REQUEST_BODY_INVALID,
      publicMessage: "Invalid request body",
    });
  }

  const activeModels = await getActiveModels();
  const agentModelId = activeModels.AGENT[0];

  if (agentModelId == null) {
    throw new AppError({
      code: "INTERNAL_SERVER_ERROR",
      messageCode: MessageCode.AGENT_UNAVAILABLE,
      publicMessage: "No model configured for AGENT role",
      unexpected: true,
    });
  }

  const requestHeaders = await headers();
  const userId = await resolveRequestUserId(requestHeaders, ApiKeyScope.CLI);

  if (userId == null) {
    throw new AppError({
      code: "UNAUTHORIZED",
      messageCode: MessageCode.AGENT_SIGN_IN_REQUIRED,
      publicMessage: "Sign in to use the agent",
    });
  }

  const workspace = await resolveWorkspace({
    headerWorkspaceId: requestHeaders.get("x-workspace-id"),
    strict: true,
    userId,
  });

  // Pin the tools to the same workspace the route resolved from the header; otherwise they fall
  // back to the browser cookie and can read another workspace.
  const requestStore = requestContext.getStore();

  if (requestStore != null) {
    requestStore.workspaceId = workspace.id;
  }

  // Malformed histories must fail as a 400 after auth instead of throwing inside the SDK converter.
  if (!isUiMessageHistoryWellFormed(messages)) {
    throw new AppError({
      code: "BAD_REQUEST",
      messageCode: MessageCode.REQUEST_BODY_INVALID,
      publicMessage: "Invalid request body",
    });
  }

  // Bound the whole request before stripping so 200 messages cannot force the quadratic loop.
  if (isUiMessageHistoryOverBudget(messages)) {
    throw new AppError({
      code: "BAD_REQUEST",
      messageCode: MessageCode.REQUEST_BODY_INVALID,
      publicMessage: "Invalid request body",
    });
  }

  // Stripping is quadratic on crafted splice chains, so it waits until the caller is identified.
  const safeMessages = sanitizeUiMessageTextParts(messages);

  // Sanitizing can replace parts past the node/depth cap with null; reject before the converter.
  if (!isUiMessageHistoryWellFormed(safeMessages)) {
    throw new AppError({
      code: "BAD_REQUEST",
      messageCode: MessageCode.REQUEST_BODY_INVALID,
      publicMessage: "Invalid request body",
    });
  }

  // The agent spends the same AI budget as analyses: a suspended or exhausted workspace must not
  // reach the model at all. The reservation happens together with this check, just before the
  // model call, so a plain read cannot be raced by a second chat.
  const usageKey = `agent:${sessionId ?? "new"}:${crypto.randomUUID()}`;

  let resolvedRepoId: string | undefined;
  let internalRepoId: null | string = null;
  // A title is still owed while the session carries the default one; the existence probe below
  // reads it, so `onEnd` no longer has to.
  let needsTitle = false;

  if (currentRepoId != null) {
    const dbRepo = await prisma.repo.findUnique({
      select: { id: true },
      where: { id: currentRepoId, workspaceId: workspace.id },
    });
    if (dbRepo != null) {
      resolvedRepoId = dbRepo.id;
      internalRepoId = dbRepo.id;
    }
  } else if (currentRepo?.owner != null && currentRepo.name != null) {
    const dbRepo = await prisma.repo.findFirst({
      select: { id: true },
      where: {
        name: currentRepo.name,
        owner: currentRepo.owner,
        workspaceId: workspace.id,
      },
    });

    if (dbRepo != null) {
      resolvedRepoId = dbRepo.id;
      internalRepoId = dbRepo.id;
    }
  }

  if (sessionId != null) {
    const lastUserMessage = safeMessages.at(-1);

    if (lastUserMessage?.role === "user") {
      const processedParts = await processMessageParts(
        lastUserMessage.parts as Parameters<typeof processMessageParts>[0],
      );

      await prisma.$transaction(async (tx) => {
        const sessionExists = await tx.chatSession.findUnique({
          select: { id: true, title: true },
          where: { id: sessionId, userId },
        });

        needsTitle = sessionExists == null || sessionExists.title === NEW_CHAT_TITLE;

        if (sessionExists == null) {
          try {
            await tx.chatSession.create({
              data: {
                id: sessionId,
                repoId: internalRepoId,
                title: NEW_CHAT_TITLE,
                userId,
              },
            });
          } catch (error) {
            // A client-generated id can collide with another user's session: surface a conflict
            // instead of leaking a raw P2002 as a 500.
            if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
              throw new AppError({
                code: "CONFLICT",
                messageCode: MessageCode.SESSION_ID_TAKEN,
                publicMessage: "SESSION_ID_TAKEN",
              });
            }

            throw error;
          }
        }

        await tx.chatMessage.create({
          data: {
            parts: JSON.stringify(processedParts),
            role: ChatRole.user,
            sessionId,
          },
        });
      });
    }
  }

  const modelMessages = await convertToModelMessages(safeMessages);
  const isDashboard = resolvedRepoId == null;

  const dynamicSystemPrompt = isDashboard
    ? dedent`
      ${AGENT_SYSTEM_PROMPT}


      [CONTEXT] You are currently helping the user on the GLOBAL DASHBOARD. No repository is selected.
      - If they ask to perform an action that requires a repository (such as a file audit or analysis), first resolve its UUID with the repository listing tool.
      - If the target repository is ambiguous, use the repository listing tool to see what projects they have, and ask them to clarify.
    `
    : dedent`
      ${AGENT_SYSTEM_PROMPT}


      [CONTEXT] Active Repository ID: "${resolvedRepoId}".
      - Automatically assume this repository for all repository-scoped tools that accept "repoId". You do not need to ask the user or search for it.
      - Only prompt for a repository ID if the user explicitly wants to target a completely different project.
    `;

  await withAdvisoryLock(prisma, `agent-quota:${workspace.id}`, async (tx) => {
    const fresh = await getWorkspaceEntitlement(tx, workspace.id, new Date(), { fresh: true });

    if (fresh == null || !fresh.hasAccess) {
      throw new AppError({
        code: "PAYMENT_REQUIRED",
        messageCode: MessageCode.PAYMENT_REQUIRED,
        publicMessage: "PAYMENT_REQUIRED",
      });
    }

    if (fresh.aiTokensPerMonth != null && fresh.usedTokens >= fresh.aiTokensPerMonth) {
      throw new AppError({
        code: "FORBIDDEN",
        messageCode: MessageCode.AI_LIMIT_EXCEEDED,
        publicMessage: "LIMIT_EXCEEDED",
      });
    }

    await reserveUsage(tx, {
      estimatedTokens: AGENT_TOKEN_ESTIMATE,
      idempotencyKey: usageKey,
      workspaceId: workspace.id,
    });
  });

  const toolBudget = new ToolBudget();

  const result = streamText({
    abortSignal: req.signal,
    experimental_toolApprovalSecret: TOOL_APPROVAL_SECRET,
    instructions: dynamicSystemPrompt,
    messages: modelMessages,
    model: resolveLanguageModel(agentModelId),
    onAbort: () => {
      void releaseUsage(prisma, {
        idempotencyKey: usageKey,
        workspaceId: workspace.id,
      }).catch((error: unknown) => {
        appLogger.error({ error, msg: "agent.usage_release_failed" });
      });
    },
    onEnd: async ({ usage }) => {
      try {
        await settleUsage(prisma, {
          idempotencyKey: usageKey,
          model: agentModelId.id,
          provider: agentModelId.provider,
          usage: mapUsageToTokenUsage(usage),
          workspaceId: workspace.id,
        });
      } catch (error) {
        // An unpriced model or a DB hiccup must not leave the reservation behind.
        appLogger.error({ error, msg: "agent.usage_settle_failed" });

        await releaseUsage(prisma, {
          idempotencyKey: usageKey,
          workspaceId: workspace.id,
        }).catch((releaseError: unknown) => {
          appLogger.error({ error: releaseError, msg: "agent.usage_release_failed" });
        });
      }
    },
    onError: () => {
      void releaseUsage(prisma, {
        idempotencyKey: usageKey,
        workspaceId: workspace.id,
      }).catch((error: unknown) => {
        appLogger.error({ error, msg: "agent.usage_release_failed" });
      });
    },
    prepareStep: () => (toolBudget.hasExhausted() ? { activeTools: [] } : {}),
    stopWhen: isStepCount(10),
    timeout: { chunkMs: 20_000, stepMs: 55_000, toolMs: 40_000 },
    toolApproval: Object.fromEntries(
      APPROVAL_TOOLS.map((name) => [name, "user-approval"] as const),
    ) as Record<(typeof APPROVAL_TOOLS)[number], "user-approval">,
    tools: getAgentTools(resolvedRepoId, { budget: toolBudget }),
  });

  const uiMessageStream = toUIMessageStream({
    onEnd: async ({ messages: callbackMessages, responseMessage }) => {
      if (sessionId != null) {
        await prisma.chatMessage.create({
          data: {
            parts: JSON.stringify(responseMessage.parts),
            role: ChatRole.assistant,
            sessionId,
          },
        });

        try {
          if (needsTitle) {
            const firstUserMessage = callbackMessages.find((m) => m.role === "user");

            let rawUserText = "";
            if (firstUserMessage?.parts) {
              const firstTextPart = firstUserMessage.parts.find(
                (p: { type: string }) => p.type === "text",
              ) as undefined | { text?: string };
              rawUserText = firstTextPart?.text ?? "";
            }

            if (rawUserText.trim().length > 0) {
              const utilityModel =
                activeModels.SENTINEL[0] ??
                ({
                  id: "gemini-3.5-flash-lite",
                  provider: "google",
                } as const);

              const { text: generatedTitle } = await generateText({
                model: resolveLanguageModel(utilityModel),
                prompt: GENERATE_CHAT_TITLE_PROMPT(rawUserText),
                ...(getModelProfile(utilityModel).supportsTemperature ? { temperature: 0.1 } : {}),
              });

              const cleanedTitle = generatedTitle.trim().replace(/^["']/, "").replace(/["']$/, "");
              if (cleanedTitle.length > 0) {
                await prisma.chatSession.update({
                  data: { title: cleanedTitle },
                  where: { id: sessionId, userId },
                });

                await realtimeService
                  .user(userId)
                  .publish(REALTIME_CONFIG.events.user.sessionUpdated, {
                    sessionId,
                    title: cleanedTitle,
                  });
              }
            }
          }
        } catch (error) {
          appLogger.error({ error, msg: "Async chat title generation failed in onEnd:" });
        }
      }
    },
    originalMessages: safeMessages,
    stream: result.stream,
  });

  return createUIMessageStreamResponse({ stream: uiMessageStream });
}

// Safe to wrap though it streams: the wrapper only covers setup, and anything thrown after the response is delivered in-stream.
export const POST = withApiHandler(handler, { scope: "agent/chat" });

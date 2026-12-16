import { ApiKeyScope } from "@doxynix/shared";
import type { ToolExecutionOptions } from "ai";
import { createMcpHandler, withMcpAuth } from "mcp-handler";

import { APP_VERSION } from "@/shared/config/env.server";

import { appLogger } from "@/server/core/app-logger";
import { hasApiKeyScope } from "@/server/core/auth/api-key-scopes";
import { verifyAndUseApiKey } from "@/server/core/auth/verify-api-key";
import { getAgentTools } from "@/server/modules/agent/agent.tools";
import { buildMcpServerInstructions } from "@/server/modules/agent/mcp-instructions";

import { filterAndPrepareTools } from "./mcp-utils";

type GenericExecuteFn = (
  args: Record<string, unknown>,
  context: ToolExecutionOptions<unknown>,
) => Promise<unknown>;

const handler = createMcpHandler(
  (server) => {
    const preparedTools = filterAndPrepareTools(getAgentTools());

    for (const tool of preparedTools) {
      server.registerTool(
        tool.name,
        { description: tool.description, inputSchema: tool.inputSchema, title: tool.name },
        async (args) => {
          try {
            const parsedArgs = tool.inputSchema.parse(args);
            const dummyContext: ToolExecutionOptions<unknown> = {
              context: undefined,
              messages: [],
              toolCallId: `mcp-${tool.name}-${Date.now()}`,
            };
            const execute = tool.execute as GenericExecuteFn;
            const result = await execute(parsedArgs, dummyContext);

            return {
              content: [
                {
                  text: typeof result === "string" ? result : JSON.stringify(result),
                  type: "text",
                },
              ],
            };
          } catch (error) {
            const err = error instanceof Error ? error : new Error(String(error));
            appLogger.error({
              error: { message: err.message, stack: err.stack },
              msg: "MCP Tool execution failed",
              tool: tool.name,
            });
            return {
              content: [
                {
                  text: "An internal server error occurred while executing this tool.",
                  type: "text",
                },
              ],
              isError: true,
            };
          }
        },
      );
    }
  },
  {
    instructions: buildMcpServerInstructions(),
    serverInfo: { name: "Doxynix", version: APP_VERSION },
    verboseLogs: true,
  },
);

const withMcpAuthHandler = withMcpAuth(
  handler,
  async (_request, bearer) => {
    if (bearer == null) {
      throw new Error("Unauthorized: Missing API Key.");
    }
    const keyRecord = await verifyAndUseApiKey(bearer);
    if (keyRecord == null) {
      throw new Error("Unauthorized: Invalid or revoked Doxynix API Key.");
    }
    const hasMcpScope = hasApiKeyScope(keyRecord.scopes, ApiKeyScope.MCP);

    return {
      clientId: String(keyRecord.userId),
      scopes: hasMcpScope ? [...new Set([...keyRecord.scopes, ApiKeyScope.MCP])] : keyRecord.scopes,
      token: bearer,
    };
  },
  { required: true, requiredScopes: [ApiKeyScope.MCP] },
);

export { withMcpAuthHandler as GET, withMcpAuthHandler as POST };

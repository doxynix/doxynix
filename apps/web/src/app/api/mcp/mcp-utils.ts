import type { FlexibleSchema, Tool } from "ai";
import * as z from "zod";

import { appLogger } from "@/server/core/app-logger";
import { MCP_TOOLS } from "@/server/modules/agent/tool-metadata";

export type RawTool = {
  execute: unknown;
  // AI SDK also admits StandardSchemaV1 schemas and description factories; this module only uses .parse and real Zod objects, so both stay wide and are narrowed below.
  description?: Tool["description"];
  inputSchema: FlexibleSchema<unknown>;
};

const isFunction = (value: unknown): value is (...args: unknown[]) => unknown =>
  typeof value === "function";

const EXPOSED_TOOLS = new Set<string>(MCP_TOOLS);

// The MCP registry wants a literal and has no chat context; every getAgentTools() tool passes one, so the factory branch is a guard.
const resolveDescription = (description: Tool["description"]): string =>
  typeof description === "string" ? description : "";

export function filterAndPrepareTools(agentTools: Record<string, RawTool>) {
  const validTools: Array<{
    name: string;
    description: string;
    inputSchema: z.ZodObject;
    execute: (...args: unknown[]) => unknown;
  }> = [];

  for (const [name, toolObj] of Object.entries(agentTools)) {
    if (!isFunction(toolObj.execute)) {
      continue;
    }

    if (!EXPOSED_TOOLS.has(name)) {
      appLogger.debug({ msg: "Skipping tool not exposed through MCP", tool: name });
      continue;
    }

    if (!(toolObj.inputSchema instanceof z.ZodObject)) {
      continue;
    }

    validTools.push({
      description: resolveDescription(toolObj.description),
      execute: toolObj.execute,
      inputSchema: toolObj.inputSchema,
      name,
    });
  }

  return validTools;
}

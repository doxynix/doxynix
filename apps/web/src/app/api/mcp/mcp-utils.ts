import type { FlexibleSchema, Tool } from "ai";
import * as z from "zod";

import { appLogger } from "@/server/core/app-logger";
import { MUTATION_TOOLS } from "@/server/modules/agent/agent.tools";

export type RawTool = {
  execute: unknown;
  // AI SDK also admits StandardSchemaV1 schemas and description factories; this module only uses .parse and real Zod objects, so both stay wide and are narrowed below.
  description?: Tool["description"];
  inputSchema: FlexibleSchema<unknown>;
};

const isFunction = (value: unknown): value is (...args: unknown[]) => unknown =>
  typeof value === "function";

// Key management stays out of MCP even if the admin registry is ever wired in: an MCP-scoped key
// must not mint or rewrite a FULL-scoped key and reach the CLI surface through it.
const KEY_MANAGEMENT_TOOLS: ReadonlySet<string> = new Set([
  "createApiKey",
  "listApiKeys",
  "revokeApiKey",
  "updateApiKey",
]);

const isWithheldFromMcp = (name: string): boolean =>
  (MUTATION_TOOLS as readonly string[]).includes(name) || KEY_MANAGEMENT_TOOLS.has(name);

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

    if (isWithheldFromMcp(name)) {
      appLogger.debug({ msg: "Skipping withheld tool in MCP registration", tool: name });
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

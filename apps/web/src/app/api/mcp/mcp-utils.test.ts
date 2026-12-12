import { describe, expect, it, vi } from "vitest";
import * as z from "zod";

import { getAdminAgentTools } from "@/server/modules/agent/admin.tools";
import { getAgentTools, MUTATION_TOOLS } from "@/server/modules/agent/agent.tools";

import { filterAndPrepareTools } from "./mcp-utils";

vi.mock("@/server/core/app-logger", () => ({ appLogger: { debug: vi.fn() } }));

describe("filterAndPrepareTools", () => {
  it("should drop tools whose input schema is not a ZodObject", () => {
    const mockRawTools = {
      badSchema: { execute: () => {}, inputSchema: z.string() },
      safeTool: { execute: () => {}, inputSchema: z.object({ id: z.string() }) },
    };

    const result = filterAndPrepareTools(mockRawTools);

    expect(result).toHaveLength(1);
    expect(result[0]!.name).toBe("safeTool");
  });

  it("should drop mutation tools, which need user approval in the agent", () => {
    for (const name of MUTATION_TOOLS) {
      const result = filterAndPrepareTools({
        [name]: { execute: () => {}, inputSchema: z.object({}) },
      });

      expect(result).toEqual([]);
    }
  });

  it("should keep a tool whose name merely looks like a mutation tool", () => {
    const result = filterAndPrepareTools({
      applyFixPreview: { execute: () => {}, inputSchema: z.object({}) },
    });

    expect(result).toHaveLength(1);
    expect(result[0]!.name).toBe("applyFixPreview");
  });

  // An MCP-scoped key that could mint a FULL key would reach the CLI surface through it.
  it("does not expose any key management tool through mcp", () => {
    const names = filterAndPrepareTools(getAgentTools()).map((tool) => tool.name);

    for (const name of ["createApiKey", "listApiKeys", "revokeApiKey", "updateApiKey"]) {
      expect(names).not.toContain(name);
    }
  });

  // Wiring the admin registry into MCP must stay safe: key management is withheld by name, not only
  // because it is absent from getAgentTools().
  it("withholds every admin key tool if the admin registry is wired into mcp", () => {
    const adminTools = Object.fromEntries(
      Object.keys(getAdminAgentTools()).map((name) => [
        name,
        { execute: () => {}, inputSchema: z.object({}) },
      ]),
    );

    expect(filterAndPrepareTools(adminTools)).toEqual([]);
  });
});

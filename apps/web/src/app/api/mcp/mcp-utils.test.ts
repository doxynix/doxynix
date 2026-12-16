import { describe, expect, it, vi } from "vitest";
import * as z from "zod";

import { getAdminAgentTools } from "@/server/modules/agent/admin.tools";
import { getAgentTools } from "@/server/modules/agent/agent.tools";
import { MCP_TOOLS, MUTATION_TOOLS } from "@/server/modules/agent/tool-metadata";

import { filterAndPrepareTools } from "./mcp-utils";

vi.mock("@/server/core/app-logger", () => ({ appLogger: { debug: vi.fn() } }));

describe("filterAndPrepareTools", () => {
  it("should drop tools whose input schema is not a ZodObject", () => {
    const mockRawTools = {
      getFileContent: { execute: () => {}, inputSchema: z.string() },
      listRepositories: { execute: () => {}, inputSchema: z.object({ id: z.string() }) },
    };

    const result = filterAndPrepareTools(mockRawTools);

    expect(result).toHaveLength(1);
    expect(result[0]!.name).toBe("listRepositories");
  });

  it("should drop every mutation tool", () => {
    for (const name of MUTATION_TOOLS) {
      const result = filterAndPrepareTools({
        [name]: { execute: () => {}, inputSchema: z.object({}) },
      });

      expect(result).toEqual([]);
    }
  });

  it("keeps exposed read tools and drops mutation tools", () => {
    const result = filterAndPrepareTools({
      getFileContent: { execute: () => {}, inputSchema: z.object({}) },
      stageFile: { execute: () => {}, inputSchema: z.object({}) },
    });

    expect(result.map((tool) => tool.name)).toEqual(["getFileContent"]);
  });

  it("keeps every tool listed in MCP_TOOLS", () => {
    for (const name of MCP_TOOLS) {
      const result = filterAndPrepareTools({
        [name]: { execute: () => {}, inputSchema: z.object({}) },
      });

      expect(result.map((tool) => tool.name)).toEqual([name]);
    }
  });

  it("drops tools that are not listed in MCP_TOOLS", () => {
    const result = filterAndPrepareTools({
      applyFixPreview: { execute: () => {}, inputSchema: z.object({}) },
    });

    expect(result).toEqual([]);
  });

  // An MCP-scoped key that could mint a FULL key would reach the CLI surface through it.
  it("does not expose any key management tool through mcp", () => {
    const names = filterAndPrepareTools(getAgentTools()).map((tool) => tool.name);

    for (const name of ["createApiKey", "listApiKeys", "revokeApiKey", "updateApiKey"]) {
      expect(names).not.toContain(name);
    }
  });

  // Wiring the admin registry into MCP must stay safe: only MCP_TOOLS survive, and key tools are not in it.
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

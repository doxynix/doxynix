import { describe, expect, it } from "vitest";

import { buildMcpServerInstructions } from "./mcp-instructions";
import { MCP_TOOLS, MUTATION_TOOLS } from "./tool-metadata";

describe("buildMcpServerInstructions", () => {
  it("lists exposed read-only tools and omits mutation tools", () => {
    const instructions = buildMcpServerInstructions();

    expect(instructions).toContain("read-only");
    expect(instructions).toContain("getFileContent");
    expect(instructions).not.toContain("deleteRepository");
    expect(instructions).not.toContain("stageFile");
    expect(instructions).not.toContain("<|");
  });

  it("lists every exposed MCP tool and none of the mutation or admin key tools", () => {
    const instructions = buildMcpServerInstructions();

    for (const name of MCP_TOOLS) {
      expect(instructions).toContain(name);
    }
    for (const name of MUTATION_TOOLS) {
      expect(instructions).not.toContain(name);
    }
    for (const name of ["createApiKey", "listApiKeys", "revokeApiKey", "updateApiKey"]) {
      expect(instructions).not.toContain(name);
    }
  });
});

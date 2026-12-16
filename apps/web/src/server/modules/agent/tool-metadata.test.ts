import { describe, expect, it, vi } from "vitest";

const { apiMock } = vi.hoisted(() => ({
  apiMock: vi.fn(),
}));

vi.mock("@/server/core/trpc/server", () => ({ api: apiMock }));

import { getAgentTools } from "./agent.tools";
import { AGENT_TOOL_METADATA, APPROVAL_TOOLS, MCP_TOOLS, MUTATION_TOOLS } from "./tool-metadata";

describe("agent tool metadata", () => {
  it("covers every registered tool", () => {
    const registered = Object.keys(getAgentTools()).sort();
    const metadata = Object.keys(AGENT_TOOL_METADATA).sort();

    expect(metadata).toEqual(registered);
  });

  it("never exposes a mutation through MCP", () => {
    for (const name of MCP_TOOLS) {
      expect(AGENT_TOOL_METADATA[name as keyof typeof AGENT_TOOL_METADATA].effect).toBe("read");
    }
  });

  it("keeps MCP exposure and mutation policy in agreement", () => {
    const readTools = Object.keys(getAgentTools())
      .filter(
        (name) => AGENT_TOOL_METADATA[name as keyof typeof AGENT_TOOL_METADATA].effect === "read",
      )
      .sort();

    expect([...MCP_TOOLS].sort()).toEqual(readTools);
    expect([...MUTATION_TOOLS].sort()).toEqual(
      Object.keys(getAgentTools())
        .filter((name) => !readTools.includes(name))
        .sort(),
    );
  });

  it("derives mutation and approval sets", () => {
    expect(MUTATION_TOOLS).toContain("stageFile");
    expect(MUTATION_TOOLS).toContain("deleteRepository");
    expect(APPROVAL_TOOLS).toContain("deleteRepository");
    expect(APPROVAL_TOOLS).toContain("stageFile");
    expect(APPROVAL_TOOLS).toContain("createFix");
    expect(APPROVAL_TOOLS).not.toContain("markNotificationAsRead");
  });
});

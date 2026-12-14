import { describe, expect, it } from "vitest";

import { toPromptIdentifier } from "../src/server/core/ai/prompt-kit/prompt-generator";

describe("prompt generator identifiers", () => {
  it("is stable for the migrated ids", () => {
    expect(toPromptIdentifier("analysis.sentinel.system")).toBe("analysisSentinelSystem");
    expect(toPromptIdentifier("agent.title")).toBe("agentTitle");
    expect(toPromptIdentifier("docs-chat.system")).toBe("docsChatSystem");
  });
});

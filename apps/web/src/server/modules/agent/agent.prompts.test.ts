import { describe, expect, it } from "vitest";

import {
  AGENT_SYSTEM_PROMPT,
  GENERATE_CHAT_TITLE_PROMPT,
  GITHUB_AGENT_SYSTEM_PROMPT,
} from "./agent.prompts";

const FORBIDDEN_PROMPT_PATTERNS = ["<|", "channel>thought", "Optimized for Gemma"];

describe("agent prompts", () => {
  it("contains no model control tokens in the default system prompt", () => {
    // breaks when: a model control token or Gemma-specific instruction is reintroduced
    for (const pattern of FORBIDDEN_PROMPT_PATTERNS) {
      expect(AGENT_SYSTEM_PROMPT).not.toContain(pattern);
    }
    expect(AGENT_SYSTEM_PROMPT).toContain("<safety_guardrails>");
    expect(AGENT_SYSTEM_PROMPT).toContain("<tool_usage_policy>");
  });

  it("contains no model control tokens in the GitHub system prompt", () => {
    // breaks when: a model control token or Gemma-specific instruction is reintroduced
    for (const pattern of FORBIDDEN_PROMPT_PATTERNS) {
      expect(GITHUB_AGENT_SYSTEM_PROMPT).not.toContain(pattern);
    }
    expect(GITHUB_AGENT_SYSTEM_PROMPT).toContain("<safety_guardrails>");
    expect(GITHUB_AGENT_SYSTEM_PROMPT).toContain("<tool_usage_policy>");
  });

  it("contains no model control tokens in the rendered chat title prompt", () => {
    // breaks when: a model control token or Gemma-specific instruction is reintroduced
    const rendered = GENERATE_CHAT_TITLE_PROMPT("audit this repository");
    for (const pattern of FORBIDDEN_PROMPT_PATTERNS) {
      expect(rendered).not.toContain(pattern);
    }
    expect(rendered).toContain("audit this repository");
  });
});

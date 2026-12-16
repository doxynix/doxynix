import { describe, expect, it } from "vitest";

import {
  AGENT_SYSTEM_PROMPT,
  GENERATE_CHAT_TITLE_PROMPT,
  GITHUB_AGENT_SYSTEM_PROMPT,
} from "./agent.prompts";

const FORBIDDEN_PROMPT_PATTERNS = ["<|", "channel>thought", "Optimized for Gemma"];

describe("agent prompts", () => {
  it("does not contain model-specific control tokens", () => {
    // breaks when: a model control token or Gemma-specific instruction is reintroduced
    for (const pattern of FORBIDDEN_PROMPT_PATTERNS) {
      expect(AGENT_SYSTEM_PROMPT).not.toContain(pattern);
      expect(GITHUB_AGENT_SYSTEM_PROMPT).not.toContain(pattern);
      expect(GENERATE_CHAT_TITLE_PROMPT("hello")).not.toContain(pattern);
    }
  });

  it("does not name a model family", () => {
    // breaks when: a prompt starts targeting a specific model family
    expect(AGENT_SYSTEM_PROMPT).not.toMatch(/gemma|gemini|claude|gpt/iu);
    expect(GITHUB_AGENT_SYSTEM_PROMPT).not.toMatch(/gemma|gemini|claude|gpt/iu);
  });

  it("keeps the security policies and tool policy headings intact", () => {
    // breaks when: a safety policy or tool policy section is dropped or renamed
    for (const prompt of [AGENT_SYSTEM_PROMPT, GITHUB_AGENT_SYSTEM_PROMPT]) {
      expect(prompt).toContain("<safety_guardrails>");
      expect(prompt).toContain("</safety_guardrails>");
      expect(prompt).toContain("# TOOL USAGE POLICY");
    }
  });

  it("states the untrusted-content policy", () => {
    // breaks when: the untrusted-content policy is removed from either system prompt
    expect(AGENT_SYSTEM_PROMPT).toContain("<untrusted_content_policy>");
    expect(AGENT_SYSTEM_PROMPT).toContain("</untrusted_content_policy>");
    expect(GITHUB_AGENT_SYSTEM_PROMPT).toContain("<untrusted_content_policy>");
    expect(GITHUB_AGENT_SYSTEM_PROMPT).toContain("</untrusted_content_policy>");
  });

  it("does not hardcode a tool inventory", () => {
    // breaks when: a prompt hardcodes tool names instead of describing capabilities
    expect(AGENT_SYSTEM_PROMPT).not.toContain("searchWorkspace");
    expect(AGENT_SYSTEM_PROMPT).not.toContain("stageGeneratedFix");
    expect(GITHUB_AGENT_SYSTEM_PROMPT).not.toContain("readPreviousDocument");
  });

  it("renders the title variable", () => {
    // breaks when: the title template stops interpolating userMessage
    const rendered = GENERATE_CHAT_TITLE_PROMPT("check the staging audit");
    expect(rendered).toContain("check the staging audit");
    expect(rendered).not.toContain("{{userMessage}}");
  });
});

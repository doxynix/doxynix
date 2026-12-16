import { describe, expect, it } from "vitest";

import {
  buildAnalysisSystemPrompt,
  buildApiWriterSystemPrompt,
  buildArchitectureWriterSystemPrompt,
  buildChangelogWriterSystemPrompt,
  buildCodeDocSystemPrompt,
  buildCodeFixerSystemPrompt,
  buildContributingWriterSystemPrompt,
  buildMapperSystemPrompt,
  buildPrReviewSystemPrompt,
  buildReadmeWriterSystemPrompt,
  buildSentinelSystemPrompt,
  buildSingleFileAnalysisPrompt,
} from "./prompts-refactored";

const SYSTEM_PROMPTS = {
  analysis: buildAnalysisSystemPrompt,
  api: buildApiWriterSystemPrompt,
  architecture: buildArchitectureWriterSystemPrompt,
  changelog: buildChangelogWriterSystemPrompt,
  codeDoc: buildCodeDocSystemPrompt,
  codeFixer: buildCodeFixerSystemPrompt,
  contributing: buildContributingWriterSystemPrompt,
  mapper: buildMapperSystemPrompt,
  prReview: buildPrReviewSystemPrompt,
  readme: buildReadmeWriterSystemPrompt,
  sentinel: buildSentinelSystemPrompt,
  singleFile: buildSingleFileAnalysisPrompt,
};

describe("analysis prompt contracts", () => {
  it("never contains model-specific control tokens", () => {
    for (const build of Object.values(SYSTEM_PROMPTS)) {
      expect(build()).not.toContain("<|");
    }
  });

  it("never names a model family", () => {
    for (const build of Object.values(SYSTEM_PROMPTS)) {
      expect(build()).not.toMatch(/gemma|gemini|claude|gpt/iu);
    }
  });

  it("keeps exactly one output section", () => {
    for (const build of Object.values(SYSTEM_PROMPTS)) {
      const outputCount = build().match(/^# OUTPUT$/gmu)?.length ?? 0;
      expect(outputCount).toBe(1);
    }
  });

  it("puts the output section last", () => {
    const sectionHeadings = [
      "# ROLE",
      "# TASK",
      "# CONSTRAINTS",
      "# GROUNDING",
      "# STRATEGY",
      "# QUALITY STANDARDS",
      "# LANGUAGE CONFIGURATION",
    ];

    for (const build of Object.values(SYSTEM_PROMPTS)) {
      const output = build();
      const outputIndex = output.lastIndexOf("# OUTPUT");
      const tail = output.slice(outputIndex + "# OUTPUT".length);

      for (const heading of sectionHeadings) {
        expect(tail).not.toContain(heading);
      }
    }
  });
});

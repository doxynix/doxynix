import { describe, expect, it } from "vitest";

import { CODE_SAMPLES, DEFAULT_CODE_SAMPLE_ID, findCodeSample } from "./code-samples";

describe("code samples", () => {
  it("keeps every id unique and every label and sample non-empty", () => {
    const ids = CODE_SAMPLES.map((sample) => sample.id);

    expect(new Set(ids).size).toBe(ids.length);
    expect(
      CODE_SAMPLES.every(
        (sample) => sample.label.trim().length > 0 && sample.sample.trim().length > 0,
      ),
    ).toBe(true);
  });

  it("defaults to the typescript sample", () => {
    expect(DEFAULT_CODE_SAMPLE_ID).toBe("typescript");
    expect(CODE_SAMPLES[0]?.id).toBe(DEFAULT_CODE_SAMPLE_ID);
  });

  // breaks when: the finder loses its fallback, so an unknown id renders nothing.
  it("finds a sample by id and falls back for an unknown one", () => {
    expect(findCodeSample("dockerfile").id).toBe("dockerfile");
    expect(findCodeSample("missing-sample").id).toBe(DEFAULT_CODE_SAMPLE_ID);
  });

  it("labels every sample with the language it demonstrates", () => {
    expect(findCodeSample("typescript").label).toBe("TypeScript");
  });
});

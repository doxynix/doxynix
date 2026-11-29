import { describe, expect, it } from "vitest";

import { mermaidThemes, themeGroups } from "@/shared/lib/mermaid-themes";

const REQUIRED_VARIABLES = [
  "background",
  "lineColor",
  "primaryBorderColor",
  "primaryColor",
  "primaryTextColor",
  "secondaryColor",
  "tertiaryColor",
  "textColor",
] as const;

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

const groupedThemes = themeGroups.flatMap((group) => group.themes);
const paletteNames = Object.keys(mermaidThemes);

describe("shared/lib/mermaid-themes", () => {
  it("groups only themes that exist in the palette", () => {
    expect(groupedThemes.filter((theme) => !paletteNames.includes(theme))).toEqual([]);
  });

  it("places every palette theme in exactly one group", () => {
    expect([...groupedThemes].sort()).toEqual([...paletteNames].sort());
  });

  it("never lists the same theme in two groups", () => {
    expect(new Set(groupedThemes).size).toBe(groupedThemes.length);
  });

  it("defines every required theme variable as a hex colour", () => {
    const incomplete = paletteNames.flatMap((name) => {
      const variables: Record<string, string> = mermaidThemes[name] ?? {};
      const missing = REQUIRED_VARIABLES.filter((key) => !HEX_COLOR.test(variables[key] ?? ""));

      return missing.map((key) => `${name}.${key}`);
    });

    expect(incomplete).toEqual([]);
  });
});

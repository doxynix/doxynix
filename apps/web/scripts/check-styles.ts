import { Glob } from "bun";

import { relative } from "pathe";

const ROOT = new URL("../src", import.meta.url).pathname;

const MARKETING = (file: string) =>
  file.startsWith("widgets/landing/") ||
  file.startsWith("widgets/welcome-flow/") ||
  file.startsWith("shared/ui/visuals/") ||
  file.includes("(public)") ||
  file.startsWith("features/auth/") ||
  file.endsWith("not-found.tsx") ||
  file.endsWith("opengraph-image.tsx");

const PAGE_TITLE = /text-(?:2xl|3xl|4xl|5xl|6xl|metric)/;
const ALLOWED_Z = new Set(["z-0", "z-10", "z-20", "z-50", "z-100", "z-[9999]"]);

type Rule = {
  accept?: (value: string) => boolean;
  id: string;
  message: string;
  pattern: RegExp;
  skipFile?: (file: string) => boolean;
  skipLine?: (line: string) => boolean;
};

const RULES: readonly Rule[] = [
  {
    id: "arbitrary-font-size",
    message: "Use text-2xs / text-xs / text-sm / text-base / text-lg / text-xl / text-metric.",
    pattern: /text-\[[^\]]+\]/g,
  },
  {
    id: "raw-palette",
    message: "Use semantic tokens (success, warning, destructive, info, brand-*, chart-*).",
    pattern:
      /\b(?:bg|text|border|from|to|via|ring|fill|stroke)-(?:zinc|slate|gray|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-[0-9]{2,3}\b/g,
  },
  {
    id: "tracking",
    message: "Letter spacing comes from the type scale. Do not add tracking utilities.",
    pattern: /(?:[a-z0-9-]+:)*tracking-(?:tighter|tight|normal|wide|wider|widest|\[[^\]]+\])/g,
  },
  {
    id: "arbitrary-radius",
    message: "Use a radius token. Literal px/rem radii are not part of the scale.",
    pattern: /rounded-\[[0-9.]+(?:px|rem|em)\]/g,
  },
  {
    id: "shadow-outside-landing",
    message:
      "Only landing visuals may use shadows. Product surfaces separate with border and tone.",
    pattern: /\bshadow-(?:sm|md|lg|xl|2xl|inner)\b/g,
    skipFile: (file) =>
      file.startsWith("widgets/landing/") || file.startsWith("shared/ui/visuals/"),
  },
  {
    accept: (value) => ALLOWED_Z.has(value),
    id: "z-index",
    message: "Use z-0 / z-10 / z-20 / z-50 / z-100; z-[9999] is reserved for the agent handle.",
    pattern: /\bz-(?:\[[^\]]+\]|[0-9]+)(?![\w-])/g,
  },
  {
    id: "display-size",
    message: "text-4xl–text-6xl are marketing display sizes; product UI stops at text-3xl.",
    pattern: /\btext-(?:4xl|5xl|6xl)\b/g,
    skipFile: MARKETING,
  },
  {
    id: "font-weight",
    message: "700 is reserved for page titles. Use font-semibold in cards, rows and alerts.",
    pattern: /\bfont-bold\b/g,
    skipFile: MARKETING,
    skipLine: (line) => PAGE_TITLE.test(line) || line.includes("<h1"),
  },
  {
    id: "uppercase",
    message: "Do not uppercase labels; only brand abbreviations are allowed.",
    pattern: /\buppercase\b/g,
    skipFile: (file) => MARKETING(file) || file.endsWith(".test.ts") || file.endsWith(".test.tsx"),
  },
  {
    id: "gap-scale",
    message: "Use gap-1/2/3/4/6/8 in product layout.",
    pattern: /\bgap-(?:5|10|12)\b/g,
    skipFile: MARKETING,
  },
  {
    id: "motion-transition-all",
    message: "Name the animated properties; never transition-all in shared/ui.",
    pattern: /\btransition-all\b/g,
    skipFile: (file) => !file.startsWith("shared/ui/") || file.includes(".test."),
  },
  {
    id: "motion-ease-in",
    message: "Use the ease-out curves; ease-in reads as sluggish on the web.",
    pattern: /\bease-in\b(?!-out)/g,
    skipFile: (file) => !file.startsWith("shared/ui/") || file.includes(".test."),
  },
  {
    id: "motion-scale-zero",
    message: "Enter from a visible scale; scale-0 collapses the element.",
    pattern: /\bscale-0\b/g,
    skipFile: (file) => !file.startsWith("shared/ui/") || file.includes(".test."),
  },
  {
    id: "motion-press-scale",
    message: "Press states do not scale; use tone or elevation instead.",
    pattern: /\bactive:scale-[\w[\].,%-]+/g,
    skipFile: (file) => file.includes(".test."),
  },
  {
    id: "motion-animate-pulse-static",
    message: "Static icons and cards never pulse; reserve pulse for live status only.",
    pattern: /\banimate-pulse\b/g,
    skipFile: (file) =>
      !(file.startsWith("entities/repo/ui/") || file.startsWith("features/repo-docs-viewer/ui/")) ||
      file.includes(".test."),
  },
  {
    id: "motion-position-transition",
    message: "Do not animate left/right/top/bottom; animate transform instead.",
    pattern: /transition-\[[^\]]*\b(?:left|right|top|bottom)\b[^\]]*\]/g,
    skipFile: (file) => !file.startsWith("shared/ui/") || file.includes(".test."),
  },
  {
    id: "motion-duration-four-digit",
    message: "Four-digit durations are never UI motion.",
    pattern: /\bduration-[1-9]\d{3}\b/g,
    skipFile: (file) => MARKETING(file) || file.includes(".test."),
    skipLine: (line) => line.includes("animate-caret-blink"),
  },
  {
    id: "overlay-no-blur",
    message: "Overlays use the scrim token, not backdrop blur.",
    pattern: /\bbackdrop-blur(?:-\w+)?\b/g,
    skipFile: (file) =>
      !(file === "shared/ui/core/sheet.tsx" || file === "shared/ui/core/dialog.tsx"),
  },
  {
    id: "motion-duration",
    message: "UI motion stays at or below 300ms.",
    pattern: /duration-[4-9]\d\d\b/g,
    skipFile: (file) => !file.startsWith("shared/ui/") || file.includes(".test."),
  },
  {
    id: "motion-legacy-curve",
    message:
      "Use the ease-out token or cubic-bezier(0.23, 1, 0.32, 1); the legacy curves read sluggish.",
    pattern: /cubic-bezier\(\s*(?:0\.4,\s*0,\s*(?:0\.2|1)|0\.25,\s*0\.8,\s*0\.25),\s*1\s*\)/g,
  },
  {
    id: "motion-direction-reverse",
    message: "There is no direction utility; write [animation-direction:reverse].",
    pattern: /direction-\[reverse\]/g,
    skipFile: (file) => file.includes(".test."),
  },
  {
    id: "motion-transition-all-plain",
    message: 'Never transition: "all"; name the properties.',
    pattern: /transition:\s*["'`]all\b/g,
    skipFile: (file) => !file.startsWith("shared/ui/") || file.includes(".test."),
  },
  {
    id: "repo-map-node-ease-in-out",
    message: "Repo map nodes dim over 150ms; duration-300 ease-in-out is the old hover.",
    pattern: /duration-300 ease-in-out/g,
    skipFile: (file) => file !== "features/repo-map/ui/repo-node.tsx",
  },
  {
    id: "repo-map-dead-transition",
    message: "The dead opacity transition was removed from the repo map.",
    pattern: /className=\{cn\("transition-opacity duration-300"\)\}/g,
    skipFile: (file) => file !== "features/repo-map/ui/repo-map.tsx",
  },
];

const CHART_FILES = new Set([
  "features/repo-analytics/ui/repo-trends-chart.tsx",
  "features/manage-subscription/ui/usage-forecast-chart.tsx",
  "entities/repo/ui/repo-quality-radar.tsx",
  "entities/repo/ui/repo-complexity-scatter-chart.tsx",
]);

const HOVER_CURVE = "cubic-bezier(0.23, 1, 0.32, 1)";

type FileRule = {
  id: string;
  message: string;
  /** true = violation */
  test: (file: string, content: string) => boolean;
};

const FILE_RULES: readonly FileRule[] = [
  {
    id: "chart-mount-animation",
    message: "Dashboard charts render without a mount animation (isAnimationActive={false}).",
    test: (file, content) => {
      if (!CHART_FILES.has(file)) {
        return false;
      }
      const series = content.match(/<(Area|Radar|Scatter)\b/g) ?? [];
      const disabled = content.match(/isAnimationActive=\{false\}/g) ?? [];
      return series.length > 0 && disabled.length !== series.length;
    },
  },
  {
    id: "marketing-chart-animation",
    message: "The landing analytics chart stays animated; do not disable it.",
    test: (file, content) =>
      file === "widgets/landing/ui/analytics-chart.tsx" &&
      content.includes("isAnimationActive={false}"),
  },
  {
    id: "repo-map-hover-transition",
    message: `Repo map edges dim over 120ms on ${HOVER_CURVE}.`,
    test: (file, content) =>
      [
        "features/repo-map/model/use-map-layout.ts",
        "features/repo-map/model/repo-map-hover.ts",
      ].includes(file) && !content.includes(`transition: "opacity 120ms ${HOVER_CURVE}"`),
  },
  {
    id: "repo-map-node-transition",
    message: "Repo map nodes dim with transition-opacity duration-150.",
    test: (file, content) =>
      file === "features/repo-map/ui/repo-node.tsx" &&
      !content.includes("transition-opacity duration-150"),
  },
  {
    id: "exit-frame-pinned",
    message: "Pin the final frame of every exit animation (fill-mode-forwards) in shared/ui.",
    test: (file, content) => {
      if (!file.startsWith("shared/ui/") || file.includes(".test.")) {
        return false;
      }
      const exits = content.match(/\banimate-out\b/g)?.length ?? 0;
      const pinned = content.match(/\bfill-mode-forwards\b/g)?.length ?? 0;
      return exits > pinned;
    },
  },
  {
    id: "agent-panel-geometry",
    message: "The agent panel never tweens layout offsets; snap geometry through style.",
    test: (file, content) =>
      file === "features/agent/ui/agent.tsx" &&
      (/(?:animate|initial)=\{\{\s*(?:bottom|top|left|right):/.test(content) ||
        /duration:\s*0\.45/.test(content)),
  },
  {
    id: "button-press-budget",
    message: "Button feedback stays at or below 160ms.",
    test: (file, content) =>
      file === "shared/ui/core/button.tsx" &&
      [...content.matchAll(/duration-(\d+)/g)].some((match) => Number(match[1]) > 160),
  },
  {
    id: "copy-button-budget",
    message: "Copy-button feedback stays at or below 300ms.",
    test: (file, content) =>
      file === "shared/ui/kit/copy-button.tsx" &&
      [...content.matchAll(/duration-(\d+)/g)].some((match) => Number(match[1]) > 300),
  },
  {
    id: "repo-docs-fade-budget",
    message: "Doc and diagram fades stay at or below 200ms.",
    test: (file, content) =>
      ["features/repo-docs-viewer/ui/repo-docs-content.tsx", "shared/ui/core/mermaid.tsx"].includes(
        file,
      ) && [...content.matchAll(/duration-(\d+)/g)].some((match) => Number(match[1]) > 200),
  },
  {
    id: "sheet-exit-not-slower",
    message: "A sheet must close at least as fast as it opens.",
    test: (file, content) => {
      if (file !== "shared/ui/core/sheet.tsx") {
        return false;
      }
      const opened = [...content.matchAll(/data-\[state=open\]:duration-(\d+)/g)].map((match) =>
        Number(match[1]),
      );
      const closed = [...content.matchAll(/data-\[state=closed\]:duration-(\d+)/g)].map((match) =>
        Number(match[1]),
      );
      return opened.some((value) => !closed.some((exit) => exit <= value));
    },
  },
];

type Violation = {
  file: string;
  line: number;
  rule: string;
  message: string;
  value: string;
};

const violations: Violation[] = [];

for await (const entry of new Glob("**/*.{ts,tsx}").scan({ cwd: ROOT })) {
  const path = `${ROOT}/${entry}`;
  const file = relative(ROOT, path);
  const content = await Bun.file(path).text();
  const lines = content.split("\n");

  for (const rule of FILE_RULES) {
    if (rule.test(file, content)) {
      violations.push({ file, line: 1, message: rule.message, rule: rule.id, value: "" });
    }
  }

  lines.forEach((line, index) => {
    const trimmed = line.trim();
    if (trimmed.startsWith("//") || trimmed.startsWith("*") || line.includes("style-ok")) {
      return;
    }

    for (const rule of RULES) {
      if (rule.skipFile?.(file) === true || rule.skipLine?.(line) === true) {
        continue;
      }

      rule.pattern.lastIndex = 0;
      const matches = [...line.matchAll(rule.pattern)];

      for (const match of matches) {
        if (rule.accept?.(match[0]) === true) {
          continue;
        }

        violations.push({
          file,
          line: index + 1,
          message: rule.message,
          rule: rule.id,
          value: match[0],
        });
      }
    }
  });
}

if (violations.length === 0) {
  console.log("check-styles: OK");
  process.exit(0);
}

for (const violation of violations) {
  console.error(
    `${violation.file}:${violation.line}  ${violation.rule}  ${violation.value}\n  ${violation.message}`,
  );
}

console.error(`\ncheck-styles: ${violations.length} violation(s)`);
process.exit(1);

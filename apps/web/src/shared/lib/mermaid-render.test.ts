// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { renderMermaidChart } from "@/shared/lib/mermaid-render";

const mermaidMock = vi.hoisted(() => ({
  initialize: vi.fn(),
  render: vi.fn(),
}));

const moduleLoads = vi.hoisted(() => ({ count: 0 }));

vi.mock("mermaid", () => {
  moduleLoads.count++;

  return { default: mermaidMock };
});

const RENDER_TIME = 1_700_000_000_000;

function createTarget(): HTMLElement {
  const target = document.createElement("div");
  document.body.append(target);

  return target;
}

function render(configString: string, id = "chart", chart = "graph TD; A-->B") {
  return renderMermaidChart({ chart, configString, id, target: createTarget() });
}

function initializedConfig(): Record<string, unknown> {
  return mermaidMock.initialize.mock.calls[0]?.[0] as Record<string, unknown>;
}

beforeEach(() => {
  mermaidMock.initialize.mockReset();
  mermaidMock.render.mockReset();
  mermaidMock.render.mockResolvedValue({ svg: "<svg>rendered</svg>" });
  vi.spyOn(Date, "now").mockReturnValue(RENDER_TIME);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("shared/lib/mermaid-render:renderMermaidChart", () => {
  it("loads mermaid only when a chart is actually rendered", async () => {
    vi.resetModules();
    const loadsBefore = moduleLoads.count;
    const subject = await import("@/shared/lib/mermaid-render");

    expect(moduleLoads.count).toBe(loadsBefore);
    await subject.renderMermaidChart({
      chart: "graph TD; A-->B",
      configString: "{}",
      id: "lazy",
      target: createTarget(),
    });
    expect(moduleLoads.count).toBe(loadsBefore + 1);
  });

  it("initialises mermaid with the documented defaults", async () => {
    const svg = await render("{}");

    expect(svg).toBe("<svg>rendered</svg>");
    expect(initializedConfig()).toEqual({
      fontFamily: "Inter, sans-serif",
      fontSize: 14,
      logLevel: "error",
      securityLevel: "strict",
      startOnLoad: false,
      theme: "default",
    });
  });

  it("switches to the dark theme when darkMode is set and no theme was chosen", async () => {
    await render('{"darkMode":true}');

    expect(initializedConfig().theme).toBe("dark");
  });

  it("treats an explicit default theme as overridable by darkMode", async () => {
    await render('{"darkMode":true,"theme":"default"}');

    expect(initializedConfig().theme).toBe("dark");
  });

  it("keeps an explicitly chosen builtin theme even in dark mode", async () => {
    await render('{"darkMode":true,"theme":"forest"}');

    expect(initializedConfig().theme).toBe("forest");
  });

  it("renders a custom theme on the base theme with its palette merged in", async () => {
    await render('{"theme":"ocean","themeVariables":{"background":"#123456"}}');

    const config = initializedConfig();

    expect(config.theme).toBe("base");
    expect(config.themeVariables).toEqual({
      background: "#123456",
      lineColor: "#0369a1",
      primaryBorderColor: "#0284c7",
      primaryColor: "#0ea5e9",
      primaryTextColor: "#ffffff",
      secondaryColor: "#bae6fd",
      tertiaryColor: "#eff6ff",
      textColor: "#1e40af",
    });
  });

  it("passes builtin theme variables through without a palette merge", async () => {
    await render('{"theme":"forest","themeVariables":{"primaryColor":"#111111"}}');

    expect(initializedConfig().themeVariables).toEqual({ primaryColor: "#111111" });
  });

  it("forwards a flowchart padding override", async () => {
    await render('{"flowchart":{"padding":42}}');

    expect(initializedConfig().flowchart).toEqual({ padding: 42 });
  });

  it("ignores the retired v12 look option", async () => {
    await render('{"look":"handDrawn"}');

    expect(initializedConfig()).not.toHaveProperty("look");
  });

  it("ignores the retired v12 htmlLabels option", async () => {
    await render('{"flowchart":{"htmlLabels":true}}');

    expect(initializedConfig()).not.toHaveProperty("htmlLabels");
  });

  it("forwards a flowchart curve override", async () => {
    await render('{"flowchart":{"curve":"cardinal"}}');

    expect(initializedConfig().flowchart).toEqual({ curve: "cardinal" });
  });

  it("renders the trimmed chart under an id-derived, timestamped key", async () => {
    const target = createTarget();

    await renderMermaidChart({
      chart: "  graph TD; A-->B\n",
      configString: "{}",
      id: "diagram-7",
      target,
    });

    expect(mermaidMock.render).toHaveBeenCalledWith(
      "mermaid-diagram-7-1700000000000",
      "graph TD; A-->B",
      target,
    );
  });

  it("derives a distinct render key for each render", async () => {
    const timestamps = [RENDER_TIME, RENDER_TIME + 1];
    vi.mocked(Date.now).mockImplementation(() => timestamps.shift() ?? RENDER_TIME);

    await render("{}", "diagram-7");
    await render("{}", "diagram-7");

    const renderKeys = mermaidMock.render.mock.calls.map(([key]) => key);
    expect(new Set(renderKeys).size).toBe(2);
  });

  it("hands mermaid an empty target and clears it again afterwards", async () => {
    const target = createTarget();
    target.innerHTML = '<span id="stale">old diagram</span>';
    let markupDuringRender = "unobserved";

    mermaidMock.render.mockImplementation(async (_key, _chart, element: HTMLElement) => {
      markupDuringRender = element.innerHTML;

      return { svg: "<svg>fresh</svg>" };
    });

    const svg = await renderMermaidChart({
      chart: "graph TD",
      configString: "{}",
      id: "x",
      target,
    });

    expect(markupDuringRender).toBe("");
    expect(svg).toBe("<svg>fresh</svg>");
    expect(target.innerHTML).toBe("");
  });

  it("propagates a render failure after removing stale markup", async () => {
    const target = createTarget();
    target.innerHTML = '<span id="stale">old diagram</span>';
    mermaidMock.render.mockRejectedValue(new Error("Parse error on line 1"));

    await expect(
      renderMermaidChart({ chart: "graph TD", configString: "{}", id: "x", target }),
    ).rejects.toThrow(/Parse error on line 1/);
    expect(target.innerHTML).toBe("");
  });

  it("rejects malformed config JSON before initializing mermaid", async () => {
    await expect(render("{not json")).rejects.toBeInstanceOf(SyntaxError);
    expect(mermaidMock.initialize).not.toHaveBeenCalled();
    expect(mermaidMock.render).not.toHaveBeenCalled();
  });
});

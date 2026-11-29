// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";

import { saveFile } from "@/shared/lib/file-saver";

type ObjectUrlSpies = {
  create: ReturnType<typeof vi.fn<(blob: Blob) => string>>;
  revoke: ReturnType<typeof vi.fn<(url: string) => void>>;
};

function defineUrlMethod(name: "createObjectURL" | "revokeObjectURL", value: unknown): void {
  Object.defineProperty(URL, name, { configurable: true, value, writable: true });
}

function installObjectUrls(): ObjectUrlSpies {
  let counter = 0;
  const create = vi.fn(() => `blob:mock-${++counter}`);
  const revoke = vi.fn();

  defineUrlMethod("createObjectURL", create);
  defineUrlMethod("revokeObjectURL", revoke);

  return { create, revoke };
}

type ClickedAnchor = {
  attached: boolean;
  display: string;
  download: string | null;
  href: string | null;
};

function captureClickedAnchor(): ClickedAnchor {
  const captured: ClickedAnchor = { attached: false, display: "", download: null, href: null };

  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {
    const anchor = document.querySelector("a");
    captured.attached = anchor?.isConnected ?? false;
    captured.download = anchor?.getAttribute("download") ?? null;
    captured.href = anchor?.getAttribute("href") ?? null;
    captured.display = anchor?.style.display ?? "";
  });

  return captured;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
  Reflect.deleteProperty(URL, "createObjectURL");
  Reflect.deleteProperty(URL, "revokeObjectURL");
});

describe("saveFile", () => {
  it("downloads the given blob under the requested file name", () => {
    const { create } = installObjectUrls();
    const anchor = captureClickedAnchor();
    const blob = new Blob(["title,body"], { type: "text/csv" });

    saveFile(blob, "report.csv");

    expect(create).toHaveBeenCalledWith(blob);
    expect(anchor.href).toBe("blob:mock-1");
    expect(anchor.download).toBe("report.csv");
    expect(anchor.display).toBe("none");
  });

  it("attaches the anchor before clicking it and removes it afterwards", () => {
    installObjectUrls();
    const anchor = captureClickedAnchor();

    saveFile(new Blob(["x"]), "notes.txt");

    expect(anchor.attached).toBe(true);
    expect(document.body.querySelector("a")).toBeNull();
  });

  it("revokes the object URL only after the current task finishes", async () => {
    const { revoke } = installObjectUrls();
    captureClickedAnchor();

    saveFile(new Blob(["x"]), "notes.txt");
    expect(revoke).not.toHaveBeenCalled();

    await Promise.resolve();
    expect(revoke).toHaveBeenCalledWith("blob:mock-1");
  });

  it("allocates a fresh object URL per download and revokes each one", async () => {
    const { create, revoke } = installObjectUrls();
    captureClickedAnchor();

    saveFile(new Blob(["one"]), "one.txt");
    saveFile(new Blob(["two"]), "two.txt");
    await Promise.resolve();

    expect(create).toHaveBeenCalledTimes(2);
    expect(revoke.mock.calls.map(([url]) => url)).toEqual(["blob:mock-1", "blob:mock-2"]);
  });

  it("does nothing when window is unavailable during server side rendering", () => {
    const { create } = installObjectUrls();
    vi.stubGlobal("window", undefined);

    expect(() => saveFile(new Blob(["x"]), "notes.txt")).not.toThrow();
    expect(create).not.toHaveBeenCalled();
  });
});

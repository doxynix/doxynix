// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  compressImage,
  compressWithRetries,
  computeTargetDimensions,
  shouldRetryCompression,
} from "@/shared/lib/image-compression";

type Bitmap = {
  close?: ReturnType<typeof vi.fn>;
  height: number;
  width: number;
};

type EncodeCall = { quality: number | undefined; type: string | undefined };

function defineUrlMethod(name: "createObjectURL" | "revokeObjectURL", value: unknown): void {
  Object.defineProperty(URL, name, { configurable: true, value, writable: true });
}

function installObjectUrls() {
  let counter = 0;
  const create = vi.fn(() => `blob:image-${++counter}`);
  const revoke = vi.fn();

  defineUrlMethod("createObjectURL", create);
  defineUrlMethod("revokeObjectURL", revoke);

  return { create, revoke };
}

function stubImageBitmap(bitmap: Bitmap) {
  const createImageBitmap = vi.fn(async () => bitmap);
  vi.stubGlobal("createImageBitmap", createImageBitmap);

  return createImageBitmap;
}

function stubFallbackImage(outcome: "error" | "load", size = { height: 600, width: 1200 }) {
  const requestedSource = { value: "" };

  class FakeImage {
    height = size.height;
    width = size.width;
    onerror: (() => void) | null = null;
    onload: (() => void) | null = null;

    get src() {
      return requestedSource.value;
    }

    set src(value: string) {
      requestedSource.value = value;
      queueMicrotask(() => {
        if (outcome === "load") {
          this.onload?.();
        } else {
          this.onerror?.();
        }
      });
    }
  }

  vi.stubGlobal("Image", FakeImage);

  return requestedSource;
}

function stubCanvas(
  produce: (call: EncodeCall) => Blob | null,
  options: { context?: boolean } = {},
) {
  const canvases: HTMLCanvasElement[] = [];
  const drawImage = vi.fn();
  const encodeCalls: EncodeCall[] = [];

  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    canvases.push(this);

    return options.context === false
      ? null
      : ({ drawImage } as unknown as CanvasRenderingContext2D);
  });

  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (
    this: HTMLCanvasElement,
    callback: BlobCallback,
    type?: string,
    quality?: number,
  ) {
    const call = { quality, type };
    encodeCalls.push(call);
    callback(produce(call));
  });

  return { canvases, drawImage, encodeCalls };
}

function stubOffscreenCanvas(produce: () => Blob) {
  const canvases: { height: number; width: number }[] = [];
  const drawImage = vi.fn();
  const convertToBlob = vi.fn(async () => produce());

  class FakeOffscreenCanvas {
    readonly height: number;
    readonly width: number;

    constructor(width: number, height: number) {
      this.width = width;
      this.height = height;
      canvases.push(this);
    }

    getContext() {
      return { drawImage };
    }

    convertToBlob = convertToBlob;
  }

  vi.stubGlobal("OffscreenCanvas", FakeOffscreenCanvas);

  return { canvases, convertToBlob, drawImage };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(URL, "createObjectURL");
  Reflect.deleteProperty(URL, "revokeObjectURL");
});

describe("shared/lib/image-compression:computeTargetDimensions", () => {
  it("downscales large images to fit the max dimension", () => {
    expect(computeTargetDimensions(2000, 1000, 512)).toEqual({ height: 256, width: 512 });
  });

  it("never upscales images smaller than the max dimension", () => {
    expect(computeTargetDimensions(100, 100, 512)).toEqual({ height: 100, width: 100 });
  });

  it("keeps a minimum size of 1px", () => {
    expect(computeTargetDimensions(3, 2000, 512)).toEqual({ height: 512, width: 1 });
  });

  it("scales by the larger dimension", () => {
    expect(computeTargetDimensions(500, 1000, 250)).toEqual({ height: 250, width: 125 });
  });
});

describe("shared/lib/image-compression:shouldRetryCompression", () => {
  it("retries while the blob is too large", () => {
    expect(shouldRetryCompression(100, 50, 0.8, 0)).toBe(true);
  });

  it("stops once the blob fits", () => {
    expect(shouldRetryCompression(40, 50, 0.8, 0)).toBe(false);
  });

  it("stops at the quality floor", () => {
    expect(shouldRetryCompression(100, 50, 0.4, 0)).toBe(false);
  });

  it("stops after two attempts", () => {
    expect(shouldRetryCompression(100, 50, 0.8, 2)).toBe(false);
  });
});

describe("shared/lib/image-compression:compressWithRetries", () => {
  it("encodes once when the first attempt already fits", async () => {
    const toBlob = vi.fn(async () => ({ size: 10 }) as Blob);

    const blob = await compressWithRetries(toBlob, 0.8, 50);

    expect(toBlob).toHaveBeenCalledTimes(1);
    expect(toBlob).toHaveBeenCalledWith(0.8);
    expect(blob.size).toBe(10);
  });

  it("reduces quality until the blob fits", async () => {
    const sizesByQuality: Record<number, number> = { 0.6: 40, 0.8: 80 };
    const toBlob = vi.fn(
      async (quality: number) =>
        ({ size: sizesByQuality[Number(quality.toFixed(2))] ?? 0 }) as Blob,
    );

    const blob = await compressWithRetries(toBlob, 0.8, 50);

    const qualities = (toBlob.mock.calls as number[][]).map((call) => Number(call[0]!.toFixed(2)));
    expect(qualities).toEqual([0.8, 0.6]);
    expect(blob.size).toBe(40);
  });

  it("stops after the quality floor or attempt limit", async () => {
    const toBlob = vi.fn(async () => ({ size: 100 }) as Blob);

    const blob = await compressWithRetries(toBlob, 0.8, 50);

    const qualities = (toBlob.mock.calls as number[][]).map((call) => Number(call[0]!.toFixed(2)));
    expect(qualities).toEqual([0.8, 0.6, 0.4]);
    expect(blob.size).toBe(100);
  });
});

describe("shared/lib/image-compression:compressImage", () => {
  it("encodes a downscaled canvas with the documented defaults", async () => {
    const file = new Blob(["pixels"], { type: "image/png" });
    const bitmap = { close: vi.fn(), height: 1000, width: 2000 };
    const createImageBitmap = stubImageBitmap(bitmap);
    const encoded = new Blob(["out"], { type: "image/webp" });
    const { canvases, drawImage, encodeCalls } = stubCanvas(() => encoded);

    const result = await compressImage(file);

    expect(createImageBitmap).toHaveBeenCalledWith(file);
    expect(canvases[0]?.width).toBe(512);
    expect(canvases[0]?.height).toBe(256);
    expect(drawImage).toHaveBeenCalledWith(bitmap, 0, 0, 512, 256);
    expect(encodeCalls).toEqual([{ quality: 0.8, type: "image/webp" }]);
    expect(result).toBe(encoded);
    expect(result.type).toBe("image/webp");
  });

  it("forwards the requested type, quality and max dimension to the encoder", async () => {
    const bitmap = { close: vi.fn(), height: 400, width: 800 };
    stubImageBitmap(bitmap);
    const encoded = new Blob(["jpeg"], { type: "image/jpeg" });
    const { canvases, encodeCalls } = stubCanvas(() => encoded);

    const result = await compressImage(new Blob(["pixels"]), {
      fileType: "image/jpeg",
      initialQuality: 0.5,
      maxSizeMB: 2,
      maxWidthOrHeight: 100,
    });

    expect(canvases[0]?.width).toBe(100);
    expect(canvases[0]?.height).toBe(50);
    expect(encodeCalls).toEqual([{ quality: 0.5, type: "image/jpeg" }]);
    expect(result.type).toBe("image/jpeg");
  });

  it("re-encodes at a lower quality when the blob exceeds maxSizeMB", async () => {
    stubImageBitmap({ close: vi.fn(), height: 400, width: 800 });
    const oversized = new Blob(["x".repeat(200)], { type: "image/webp" });
    const fitting = new Blob(["x".repeat(50)], { type: "image/webp" });
    const produced = [oversized, fitting];
    let call = 0;
    const { encodeCalls } = stubCanvas(() => produced[call++] ?? oversized);

    const result = await compressImage(new Blob(["pixels"]), { maxSizeMB: 0.0001 });

    expect(encodeCalls.map((entry) => Number(entry.quality?.toFixed(2)))).toEqual([0.8, 0.6]);
    expect(result).toBe(fitting);
  });

  it("prefers OffscreenCanvas and never touches the document canvas", async () => {
    const bitmap = { close: vi.fn(), height: 800, width: 800 };
    stubImageBitmap(bitmap);
    const encoded = new Blob(["offscreen"], { type: "image/webp" });
    const { canvases, convertToBlob, drawImage } = stubOffscreenCanvas(() => encoded);
    const createElement = vi.spyOn(document, "createElement");

    const result = await compressImage(new Blob(["pixels"]), { maxWidthOrHeight: 200 });

    expect(canvases[0]?.width).toBe(200);
    expect(canvases[0]?.height).toBe(200);
    expect(drawImage).toHaveBeenCalledWith(bitmap, 0, 0, 200, 200);
    expect(convertToBlob).toHaveBeenCalledWith({ quality: 0.8, type: "image/webp" });
    expect(createElement).not.toHaveBeenCalled();
    expect(result).toBe(encoded);
  });

  it("decodes through an Image when createImageBitmap is unavailable", async () => {
    vi.stubGlobal("createImageBitmap", undefined);
    const { create, revoke } = installObjectUrls();
    const source = stubFallbackImage("load");
    stubCanvas(() => new Blob(["out"], { type: "image/webp" }));

    const result = await compressImage(new Blob(["pixels"]));

    expect(create).toHaveBeenCalledTimes(1);
    expect(source.value).toBe("blob:image-1");
    expect(revoke).toHaveBeenCalledWith("blob:image-1");
    expect(result.type).toBe("image/webp");
  });

  it("decodes through an Image when createImageBitmap rejects", async () => {
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(async () => {
        throw new Error("unsupported image");
      }),
    );
    const { create, revoke } = installObjectUrls();
    const source = stubFallbackImage("load", { height: 600, width: 300 });
    const { canvases } = stubCanvas(() => new Blob(["out"], { type: "image/webp" }));

    await compressImage(new Blob(["pixels"]));

    expect(create).toHaveBeenCalledTimes(1);
    expect(source.value).toBe("blob:image-1");
    expect(revoke).toHaveBeenCalledWith("blob:image-1");
    expect(canvases[0]?.width).toBe(256);
    expect(canvases[0]?.height).toBe(512);
  });

  it("releases the object URL and fails when the image cannot be decoded", async () => {
    vi.stubGlobal("createImageBitmap", undefined);
    const { revoke } = installObjectUrls();
    stubFallbackImage("error");

    await expect(compressImage(new Blob(["pixels"]))).rejects.toThrow(/Failed to decode image/);
    expect(revoke).toHaveBeenCalledWith("blob:image-1");
  });

  it("closes the decoded bitmap once the blob is encoded", async () => {
    const bitmap = { close: vi.fn(), height: 400, width: 800 };
    stubImageBitmap(bitmap);
    stubCanvas(() => new Blob(["out"], { type: "image/webp" }));

    await compressImage(new Blob(["pixels"]));

    expect(bitmap.close).toHaveBeenCalledTimes(1);
  });

  it("closes the decoded bitmap even when the canvas has no 2D context", async () => {
    const bitmap = { close: vi.fn(), height: 400, width: 800 };
    stubImageBitmap(bitmap);
    stubCanvas(() => new Blob(["out"]), { context: false });

    await expect(compressImage(new Blob(["pixels"]))).rejects.toThrow(
      /Failed to acquire Canvas 2D context/,
    );
    expect(bitmap.close).toHaveBeenCalledTimes(1);
  });

  it("closes the decoded bitmap when the canvas encoder yields no blob", async () => {
    const bitmap = { close: vi.fn(), height: 400, width: 800 };
    stubImageBitmap(bitmap);
    stubCanvas(() => null);

    await expect(compressImage(new Blob(["pixels"]))).rejects.toThrow(
      /HTMLCanvasElement toBlob returned null/,
    );
    expect(bitmap.close).toHaveBeenCalledTimes(1);
  });
});

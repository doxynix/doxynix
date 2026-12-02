import { access, chmod, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";

import fg from "fast-glob";
import { join } from "pathe";
import { describe, expect, it } from "vitest";

import {
  cleanup,
  isBinaryBuffer,
  isBinaryFileQuick,
  readAndFilterFiles,
} from "./repo-file-scanner";

const MAX_TEXT_FILE_SIZE = 10 * 1024 * 1024;

async function withRoot(run: (root: string) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), "doxynix-scan-"));
  try {
    await run(root);
  } finally {
    await chmod(root, 0o755).catch(() => undefined);
    await rm(root, { force: true, recursive: true });
  }
}

function byteBuffer(fill: number, length = 32) {
  return new Uint8Array(length).fill(fill);
}

describe("isBinaryBuffer", () => {
  it("treats an empty buffer as text", () => {
    expect(isBinaryBuffer(byteBuffer(0, 0))).toBe(false);
  });

  it("treats printable text and whitespace control bytes as text", () => {
    expect(isBinaryBuffer(new TextEncoder().encode("hello world"))).toBe(false);
    expect(isBinaryBuffer(new Uint8Array([0x09, 0x0a, 0x0d, 0x41, 0x20]))).toBe(false);
  });

  // breaks when: the suspicious-byte ratio stops comparing against 10% (or uses >= instead of >)
  it("flags a buffer whose suspicious byte ratio is above ten percent", () => {
    expect(isBinaryBuffer(byteBuffer(0x01, 10))).toBe(true);
    expect(isBinaryBuffer(new Uint8Array([0x01, ...byteBuffer(0x41, 9)]))).toBe(false);
  });

  it("counts DEL and low control bytes as suspicious but ignores high bytes", () => {
    expect(isBinaryBuffer(byteBuffer(0x7f, 10))).toBe(true);
    expect(isBinaryBuffer(byteBuffer(0xff, 10))).toBe(false);
  });

  it("returns true as soon as it meets a NUL byte", () => {
    expect(isBinaryBuffer(new Uint8Array([0x41, 0x00, 0x41]))).toBe(true);
  });

  // breaks when: the NUL check stops short-circuiting and lets the ratio dilute it
  it("treats a single NUL byte as binary even when it is under ten percent", () => {
    const buffer = byteBuffer(0x41, 32);
    buffer[0] = 0x00;

    expect(isBinaryBuffer(buffer)).toBe(true);
  });

  it("allows the boundary control bytes BEL and SO", () => {
    expect(isBinaryBuffer(byteBuffer(0x07, 10))).toBe(false);
    expect(isBinaryBuffer(byteBuffer(0x0e, 10))).toBe(false);
  });

  it("does not inspect bytes past the one-kilobyte window", () => {
    const buffer = byteBuffer(0x41, 1025);
    buffer[1024] = 0x00;

    expect(isBinaryBuffer(buffer)).toBe(false);
  });
});

describe("isBinaryFileQuick", () => {
  it("propagates the open error for a missing file", async () => {
    await withRoot(async (root) => {
      await expect(isBinaryFileQuick(join(root, "missing.ts"))).rejects.toThrow("ENOENT");
    });
  });
});

describe("readAndFilterFiles", () => {
  it("throws when the patterns match nothing at all", async () => {
    await withRoot(async (root) => {
      await expect(readAndFilterFiles(root, ["**/*"])).rejects.toThrow(
        "No valid files found to analyze in the specified path",
      );
    });
  });

  it("throws when every matched file is binary", async () => {
    await withRoot(async (root) => {
      await writeFile(join(root, "image.bin"), Buffer.from([0x00, 0x7f, 0xff, 0x00]));

      await expect(readAndFilterFiles(root, ["**/*"])).rejects.toThrow(
        "No valid text files found to analyze",
      );
    });
  });

  it("skips sensitive paths while returning the rest", async () => {
    await withRoot(async (root) => {
      await writeFile(join(root, ".env"), "API_KEY=placeholder\n");
      await writeFile(join(root, "app.ts"), "export const a = 1;\n");

      const files = await readAndFilterFiles(root, ["**/*"]);

      expect(files.map((file) => file.path)).toEqual(["app.ts"]);
      expect(files[0]?.content).toBe("export const a = 1;\n");
    });
  });

  it("skips files larger than ten megabytes", async () => {
    await withRoot(async (root) => {
      await writeFile(join(root, "large.txt"), Buffer.alloc(MAX_TEXT_FILE_SIZE + 1, 0x61));
      await writeFile(join(root, "small.txt"), "small\n");

      const files = await readAndFilterFiles(root, ["**/*"]);

      expect(files.map((file) => file.path)).toEqual(["small.txt"]);
    });
  });

  it("keeps a file that is exactly ten megabytes", async () => {
    await withRoot(async (root) => {
      await writeFile(join(root, "exact.txt"), Buffer.alloc(MAX_TEXT_FILE_SIZE, 0x61));

      const files = await readAndFilterFiles(root, ["**/*"]);

      expect(files.map((file) => file.path)).toEqual(["exact.txt"]);
    });
  });

  // breaks when: a read failure stops being swallowed and takes down the whole scan
  it("skips a file that cannot be read and keeps scanning", async () => {
    await withRoot(async (root) => {
      const locked = join(root, "locked.ts");
      await writeFile(locked, "export const locked = 1;\n");
      await chmod(locked, 0o000);
      await writeFile(join(root, "app.ts"), "export const a = 1;\n");

      const files = await readAndFilterFiles(root, ["**/*"]);

      expect(files.map((file) => file.path)).toEqual(["app.ts"]);
    });
  });

  it("keeps text assets and generated files because only sensitivity, size and bytes filter", async () => {
    await withRoot(async (root) => {
      await writeFile(join(root, "bundle.min.js"), "const a=1;\n");
      await writeFile(join(root, "icon.svg"), "<svg></svg>\n");
      await writeFile(join(root, "photo.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00]));

      const files = await readAndFilterFiles(root, ["**/*"]);

      expect(files.map((file) => file.path).sort()).toEqual(["bundle.min.js", "icon.svg"]);
    });
  });

  it("returns files in the glob order without sorting them", async () => {
    await withRoot(async (root) => {
      await writeFile(join(root, "a.ts"), "a\n");
      await writeFile(join(root, "b.ts"), "b\n");
      await writeFile(join(root, "c.ts"), "c\n");

      const resolvedBase = await realpath(root);
      const entries = await fg(["**/*"], {
        absolute: false,
        cwd: resolvedBase,
        dot: true,
        followSymbolicLinks: false,
        onlyFiles: true,
      });
      const files = await readAndFilterFiles(root, ["**/*"]);

      expect(files.map((file) => file.path)).toEqual(entries);
    });
  });

  it("only reads the requested patterns", async () => {
    await withRoot(async (root) => {
      await writeFile(join(root, "keep.ts"), "keep\n");
      await writeFile(join(root, "skip.md"), "skip\n");

      const files = await readAndFilterFiles(root, ["*.ts"]);

      expect(files.map((file) => file.path)).toEqual(["keep.ts"]);
    });
  });

  it("includes non-sensitive dotfiles", async () => {
    await withRoot(async (root) => {
      await writeFile(join(root, ".hidden.ts"), "hidden\n");
      await writeFile(join(root, "app.ts"), "app\n");

      const files = await readAndFilterFiles(root, ["**/*"]);

      expect(files.map((file) => file.path).sort()).toEqual([".hidden.ts", "app.ts"]);
    });
  });

  it("does not follow symbolic links", async () => {
    await withRoot(async (root) => {
      await writeFile(join(root, "real.ts"), "real\n");
      await symlink(join(root, "real.ts"), join(root, "link.ts"));

      const files = await readAndFilterFiles(root, ["**/*"]);

      expect(files.map((file) => file.path)).toEqual(["real.ts"]);
    });
  });
});

describe("cleanup", () => {
  it("ignores a directory that is already gone", async () => {
    await withRoot(async (root) => {
      await expect(cleanup(join(root, "missing"))).resolves.toBeUndefined();
    });
  });

  it("removes a temporary directory and ignores binary content while reading text files", async () => {
    await withRoot(async (root) => {
      const textPath = join(root, "notes.txt");
      const binaryPath = join(root, "image.bin");

      await writeFile(textPath, "safe text\nsecond line\n");
      await writeFile(binaryPath, Buffer.from([0x00, 0x7f, 0xff, 0x00]));

      const files = await readAndFilterFiles(root, ["**/*"]);
      expect(files.map((file) => file.path)).toContain("notes.txt");
      expect(files.map((file) => file.path)).not.toContain("image.bin");

      await cleanup(root);
      await expect(access(root)).rejects.toThrow("ENOENT");
    });
  });
});

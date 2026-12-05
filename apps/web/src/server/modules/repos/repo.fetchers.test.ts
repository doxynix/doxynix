import type * as ReactModule from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const NOT_FOUND = Object.assign(new Error("NEXT_NOT_FOUND"), { digest: "NEXT_NOT_FOUND" });

const mocks = vi.hoisted(() => ({
  api: vi.fn(),
  getByName: vi.fn(),
  getByOwner: vi.fn(),
  notFound: vi.fn(),
  stores: [] as Array<{ clear: () => void }>,
}));

// react.cache is a passthrough outside a render; this stands in for the per-request cache.
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();

  return {
    ...actual,
    cache: <Args extends unknown[], Result>(fn: (...args: Args) => Result) => {
      const store = new Map<string, { value: Result } | { error: unknown }>();
      mocks.stores.push(store);

      return (...args: Args) => {
        const key = JSON.stringify(args);
        const hit = store.get(key);

        if (hit != null) {
          if ("error" in hit) {
            throw hit.error;
          }

          return hit.value;
        }

        try {
          const value = fn(...args);
          store.set(key, { value });
          return value;
        } catch (error) {
          store.set(key, { error });
          throw error;
        }
      };
    },
  };
});

vi.mock("next/navigation", () => ({ notFound: mocks.notFound }));
vi.mock("@/server/core/trpc/server", () => ({ api: mocks.api }));

import { repoFetchers } from "./repo.fetchers";

beforeEach(() => {
  vi.clearAllMocks();
  for (const store of mocks.stores) {
    store.clear();
  }

  mocks.api.mockResolvedValue({
    repo: { getByName: mocks.getByName, getByOwner: mocks.getByOwner },
  });
  mocks.notFound.mockImplementation(() => {
    throw NOT_FOUND;
  });
});

describe("repoFetchers", () => {
  it("returns the owner the server proxy resolved", async () => {
    const owner = { id: "owner_1", login: "acme" };
    mocks.getByOwner.mockResolvedValue(owner);

    await expect(repoFetchers.getOwnerOrNotFound("acme")).resolves.toBe(owner);
    expect(mocks.getByOwner).toHaveBeenCalledWith({ owner: "acme" });
    expect(mocks.notFound).not.toHaveBeenCalled();
  });

  it("delegates to notFound instead of returning an unknown owner", async () => {
    mocks.getByOwner.mockResolvedValue(null);

    await expect(repoFetchers.getOwnerOrNotFound("ghost")).rejects.toBe(NOT_FOUND);
    expect(mocks.notFound).toHaveBeenCalledTimes(1);
    expect(mocks.getByOwner).toHaveBeenCalledWith({ owner: "ghost" });
  });

  it("returns the repo the server proxy resolved", async () => {
    const repo = { id: "repo_1", name: "doxynix" };
    mocks.getByName.mockResolvedValue(repo);

    await expect(repoFetchers.getRepoOrNotFound("acme", "doxynix")).resolves.toBe(repo);
    expect(mocks.getByName).toHaveBeenCalledWith({ name: "doxynix", owner: "acme" });
    expect(mocks.notFound).not.toHaveBeenCalled();
  });

  it("delegates to notFound instead of returning an unknown repo", async () => {
    mocks.getByName.mockResolvedValue(null);

    await expect(repoFetchers.getRepoOrNotFound("acme", "ghost")).rejects.toBe(NOT_FOUND);
    expect(mocks.notFound).toHaveBeenCalledTimes(1);
    expect(mocks.getByName).toHaveBeenCalledWith({ name: "ghost", owner: "acme" });
  });

  it("fetches an owner once for two lookups of the same owner within a request", async () => {
    const owner = { id: "owner_1", login: "acme" };
    mocks.getByOwner.mockResolvedValue(owner);

    const [first, second] = await Promise.all([
      repoFetchers.getOwnerOrNotFound("acme"),
      repoFetchers.getOwnerOrNotFound("acme"),
    ]);

    expect(first).toBe(owner);
    expect(second).toBe(owner);
    expect(mocks.api).toHaveBeenCalledTimes(1);
    expect(mocks.getByOwner).toHaveBeenCalledTimes(1);
  });

  it("fetches again for a different owner", async () => {
    mocks.getByOwner.mockImplementation(async ({ owner }: { owner: string }) => ({ owner }));

    await repoFetchers.getOwnerOrNotFound("acme");
    await repoFetchers.getOwnerOrNotFound("other");

    expect(mocks.getByOwner).toHaveBeenCalledTimes(2);
    expect(mocks.api).toHaveBeenCalledTimes(2);
  });
});

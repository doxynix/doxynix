import { expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ docsSearchGet: vi.fn() }));

vi.mock("@/shared/lib/docs-search", () => ({
  docsSearch: { GET: mocks.docsSearchGet },
}));

import { GET } from "./route";

// breaks when: the route stops exporting the docs search handler as GET, or wraps it and
// rewrites the request/response instead of acting as a pure mount point.
it("mounts the docs search handler at /api/search without touching the exchange", async () => {
  const response = Response.json({
    results: [
      { description: "Create and scope API keys.", title: "API keys", url: "/docs/api-keys" },
    ],
  });
  mocks.docsSearchGet.mockResolvedValue(response);

  const request = new Request("http://localhost:3000/api/search?query=api+keys&locale=en");
  const result = await GET(request);

  expect(GET).toBe(mocks.docsSearchGet);
  expect(mocks.docsSearchGet).toHaveBeenCalledTimes(1);
  expect(mocks.docsSearchGet).toHaveBeenCalledWith(request);
  expect(result).toBe(response);
  await expect(result.json()).resolves.toEqual({
    results: [
      { description: "Create and scope API keys.", title: "API keys", url: "/docs/api-keys" },
    ],
  });
});

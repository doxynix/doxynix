// @vitest-environment jsdom
import { createElement, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { RouterOutput } from "@/shared/api/trpc";

import type { PRNumber } from "@/entities/pr/model/pr.types";

import { usePrDetails } from "./use-pr-details";

const mocks = vi.hoisted(() => ({
  createFix: vi.fn(),
  fixAllComments: vi.fn(),
  getComments: vi.fn(),
  listFixes: vi.fn(),
  stageGeneratedFix: vi.fn(),
  toast: { error: vi.fn(), success: vi.fn() },
  track: vi.fn(),
}));

vi.mock("@/shared/api/trpc", async () => {
  const { skipToken } = await import("@tanstack/react-query");

  type Handler = typeof mocks.getComments;

  const infinite = (path: string[], handler: Handler) => ({
    infiniteQueryKey: (input: unknown) => [path, { input, type: "infinite" }],
    infiniteQueryOptions: (input: unknown, options: Record<string, unknown> = {}) => {
      const cursor = (input as { cursor?: unknown } | undefined)?.cursor;

      return {
        ...options,
        initialPageParam: cursor,
        queryFn:
          input === skipToken
            ? skipToken
            : (context: { pageParam?: unknown }) =>
                handler(
                  context.pageParam == null
                    ? input
                    : { ...(input as object), cursor: context.pageParam },
                  context.pageParam,
                ),
        queryKey: [path, { type: "infinite" }],
      };
    },
    pathFilter: () => ({ queryKey: [path] }),
  });

  const mutation = (path: string[], handler: Handler) => ({
    mutationKey: () => [path],
    mutationOptions: (options: Record<string, unknown> = {}) => ({
      ...options,
      mutationFn: handler,
      mutationKey: [path],
    }),
  });

  return {
    useTRPC: () => ({
      analysis: {
        createFix: mutation(["analysis", "createFix"], mocks.createFix),
        fixAllComments: mutation(["analysis", "fixAllComments"], mocks.fixAllComments),
        getComments: infinite(["analysis", "getComments"], mocks.getComments),
        getStagedFiles: {
          pathFilter: () => ({ queryKey: [["analysis", "getStagedFiles"]] }),
          queryFilter: (input: unknown) => ({
            queryKey: [["analysis", "getStagedFiles"], { input, type: "query" }],
          }),
        },
        listFixes: infinite(["analysis", "listFixes"], mocks.listFixes),
        stageGeneratedFix: mutation(["analysis", "stageGeneratedFix"], mocks.stageGeneratedFix),
      },
    }),
  };
});

vi.mock("@/shared/lib/posthog-client", () => ({ trackClientEvent: mocks.track }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("sonner", () => ({ toast: mocks.toast }));

const prAnalysisId = "3f1c2b9e-4a52-4c1e-9a8f-1e2d3c4b5a60";
const repoId = "8b7a6c5d-4e3f-4a2b-9c1d-0e9f8a7b6c5d";
const commentsCursor = "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d";

type CommentsPage = RouterOutput["analysis"]["getComments"];
type FixesPage = RouterOutput["analysis"]["listFixes"];
type RenderedComment = CommentsPage["renderedComments"][number];
type FixSummary = FixesPage["items"][number];

const comment = (id: string, overrides: Partial<RenderedComment> = {}): RenderedComment => ({
  bodyHtml: "<p>Unchecked index access</p>",
  filePath: "src/core/retry.ts",
  findingType: "BUG",
  id,
  line: 12,
  riskLevel: 3,
  ...overrides,
});

const fix = (id: string, overrides: Partial<FixSummary> = {}): FixSummary => ({
  githubPrNumber: 41,
  githubPrUrl: "https://github.com/acme/widgets/pull/41",
  id,
  status: "COMPLETED",
  title: "Harden the retry loop",
  ...overrides,
});

const commentsPage = (
  items: RenderedComment[],
  options: { nextCursor?: string; total?: number | null } = {},
): CommentsPage => ({
  meta: { hasNextPage: options.nextCursor != null, nextCursor: options.nextCursor },
  renderedComments: items,
  total: options.total === undefined ? items.length : options.total,
});

const fixesPage = (items: FixSummary[], nextCursor?: string): FixesPage => ({
  items,
  meta: { hasNextPage: nextCursor != null, nextCursor },
});

const analysisOf = ({ prNumber = 87, riskScore = 3 } = {}): PRNumber =>
  ({ analysis: { id: prAnalysisId, prNumber, riskScore } }) as unknown as PRNumber;

const impactOf = ({ findings = 4, riskScore = 7 } = {}): PRNumber =>
  ({ analysis: { riskScore }, summary: { findings } }) as unknown as PRNumber;

const noAnalysis = null as unknown as PRNumber;

// TanStack appends the mutation context as a second argument, so only the variables are under test.
const sentPayload = (fn: typeof mocks.getComments, call = 0) => fn.mock.calls[call]?.[0];

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });

  return { promise, reject, resolve };
}

function renderDetails({
  analysis = analysisOf(),
  impact = impactOf(),
  retry = false,
}: {
  analysis?: PRNumber;
  impact?: PRNumber;
  retry?: number | boolean;
} = {}) {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false }, queries: { retry, retryDelay: 0 } },
  });

  const view = renderHook(() => usePrDetails({ analysis, impact, repoId }), {
    wrapper: ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client }, children),
  });

  return { client, ...view };
}

describe("usePrDetails", () => {
  beforeEach(() => {
    mocks.createFix.mockReset();
    mocks.fixAllComments.mockReset();
    mocks.getComments.mockReset();
    mocks.listFixes.mockReset();
    mocks.stageGeneratedFix.mockReset();
    mocks.toast.error.mockReset();
    mocks.toast.success.mockReset();
    mocks.track.mockReset();

    mocks.getComments.mockResolvedValue(
      commentsPage([comment("comment-one"), comment("comment-two")]),
    );
    mocks.listFixes.mockResolvedValue(fixesPage([]));
  });

  it("does not fetch comments or fixes without an analysis id", async () => {
    const { result } = renderDetails({ analysis: noAnalysis, impact: noAnalysis });
    await act(async () => {});

    expect(mocks.getComments).not.toHaveBeenCalled();
    expect(mocks.listFixes).not.toHaveBeenCalled();
    expect(result.current.comments).toEqual([]);
    expect(result.current.fixes).toEqual([]);
    expect(result.current.commentsTotal).toBeNull();
    expect(result.current.hasNextCommentsPage).toBe(false);
    expect(result.current.hasNextFixesPage).toBe(false);
    expect(result.current.isCommentsLoading).toBe(false);
    expect(mocks.track).not.toHaveBeenCalled();
  });

  it("requests the first comments and fixes page for the analysis", async () => {
    const { result } = renderDetails();

    await waitFor(() => expect(result.current.comments).toHaveLength(2));

    expect(sentPayload(mocks.getComments)).toEqual({ analysisId: prAnalysisId, limit: 100 });
    expect(sentPayload(mocks.listFixes)).toEqual({ limit: 20, prAnalysisId });
    expect(result.current.isCommentsLoading).toBe(false);
  });

  it("flattens the rendered comments and fixes and exposes the total from the first page", async () => {
    mocks.listFixes.mockResolvedValue(
      fixesPage([fix("fix-one"), fix("fix-two", { githubPrUrl: null })]),
    );
    const { result } = renderDetails();

    await waitFor(() => expect(result.current.fixes).toHaveLength(2));

    expect(result.current.comments.map((entry) => entry.id)).toEqual([
      "comment-one",
      "comment-two",
    ]);
    expect(result.current.fixes.map((entry) => entry.id)).toEqual(["fix-one", "fix-two"]);
    expect(result.current.commentsTotal).toBe(2);
  });

  it("appends the next comments page with the cursor and clears hasNextPage at the end", async () => {
    mocks.getComments
      .mockResolvedValueOnce(commentsPage([comment("comment-one")], { nextCursor: commentsCursor }))
      .mockResolvedValueOnce(commentsPage([comment("comment-two")]));
    const { result } = renderDetails();

    await waitFor(() => expect(result.current.comments).toHaveLength(1));
    expect(result.current.hasNextCommentsPage).toBe(true);

    await act(async () => {
      await result.current.fetchNextCommentsPage();
    });

    expect(sentPayload(mocks.getComments, 1)).toEqual({
      analysisId: prAnalysisId,
      cursor: commentsCursor,
      limit: 100,
    });
    await waitFor(() =>
      expect(result.current.comments.map((entry) => entry.id)).toEqual([
        "comment-one",
        "comment-two",
      ]),
    );
    expect(result.current.hasNextCommentsPage).toBe(false);
  });

  it("appends the next fixes page with the cursor and clears hasNextPage at the end", async () => {
    mocks.listFixes
      .mockResolvedValueOnce(fixesPage([fix("fix-one")], commentsCursor))
      .mockResolvedValueOnce(fixesPage([fix("fix-two")]));
    const { result } = renderDetails();

    await waitFor(() => expect(result.current.fixes).toHaveLength(1));
    expect(result.current.hasNextFixesPage).toBe(true);

    await act(async () => {
      await result.current.fetchNextFixesPage();
    });

    expect(sentPayload(mocks.listFixes, 1)).toEqual({
      cursor: commentsCursor,
      limit: 20,
      prAnalysisId,
    });
    await waitFor(() =>
      expect(result.current.fixes.map((entry) => entry.id)).toEqual(["fix-one", "fix-two"]),
    );
    expect(result.current.hasNextFixesPage).toBe(false);
  });

  it("reports loading until the first comments page resolves", async () => {
    const request = deferred<CommentsPage>();
    mocks.getComments.mockReturnValue(request.promise);
    const { result } = renderDetails();

    expect(result.current.isCommentsLoading).toBe(true);

    await act(async () => {
      request.resolve(commentsPage([comment("comment-one")]));
    });

    await waitFor(() => expect(result.current.isCommentsLoading).toBe(false));
    expect(result.current.comments).toHaveLength(1);
  });

  it("exposes an empty state when the analysis has no comments or fixes", async () => {
    mocks.getComments.mockResolvedValue(commentsPage([], { total: null }));
    const { result } = renderDetails();

    await waitFor(() => expect(mocks.getComments).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(result.current.isCommentsLoading).toBe(false));

    expect(result.current.comments).toEqual([]);
    expect(result.current.fixes).toEqual([]);
    expect(result.current.commentsTotal).toBeNull();
  });

  // breaks when: the failed query stops settling, or comments are read from a throwing accessor.
  it("keeps an empty result and ends loading when the comments request fails", async () => {
    mocks.getComments.mockRejectedValue(new Error("comments unavailable"));
    const { result } = renderDetails();

    expect(result.current.isCommentsLoading).toBe(true);
    await waitFor(() => expect(result.current.isCommentsLoading).toBe(false));

    expect(result.current.comments).toEqual([]);
    expect(result.current.hasNextCommentsPage).toBe(false);
  });

  it("retries a failed comments page when the query client allows it", async () => {
    mocks.getComments
      .mockRejectedValueOnce(new Error("transient"))
      .mockResolvedValueOnce(commentsPage([comment("comment-one")]));
    const { result } = renderDetails({ retry: 1 });

    await waitFor(() => expect(result.current.comments).toHaveLength(1));
    expect(mocks.getComments).toHaveBeenCalledTimes(2);
  });

  it("tracks the findings view with the impact risk score and the PR number", async () => {
    renderDetails({
      analysis: analysisOf({ prNumber: 87, riskScore: 3 }),
      impact: impactOf({ findings: 4, riskScore: 7 }),
    });

    await waitFor(() => expect(mocks.track).toHaveBeenCalledTimes(1));

    expect(mocks.track).toHaveBeenCalledWith("pr_findings_viewed", {
      findings_count: 4,
      pr_analysis_id: prAnalysisId,
      pr_number: 87,
      repo_id: repoId,
      risk_score: 7,
    });
  });

  it("queues a single fix with the mapped finding and announces it", async () => {
    mocks.createFix.mockResolvedValue({ fixId: "fix-three", success: true });
    const { client, result } = renderDetails({ impact: impactOf({ findings: 5 }) });
    const invalidate = vi.spyOn(client, "invalidateQueries").mockResolvedValue(undefined);

    await waitFor(() => expect(result.current.comments).toHaveLength(2));

    await act(async () => {
      result.current.fixOne(
        comment("comment-one", {
          bodyHtml: "<p>Unchecked index access</p>",
          findingType: "SECURITY",
          line: 55,
        }),
      );
    });

    expect(sentPayload(mocks.createFix)).toEqual({
      findings: [
        {
          file: "src/core/retry.ts",
          line: 55,
          suggestion: "<p>Unchecked index access</p>",
          type: "security",
        },
      ],
      prAnalysisId,
      repoId,
    });
    expect(mocks.toast.success).toHaveBeenCalledWith("repo_pull_fix_queued", {
      description: "repo_pull_fix_queued_desc",
    });
    expect(mocks.track).toHaveBeenCalledWith("fix_requested", {
      findings_count: 5,
      fix_id: "fix-three",
      repo_id: repoId,
    });
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: [
        ["analysis", "listFixes"],
        { input: { limit: 20, prAnalysisId }, type: "infinite" },
      ],
    });
    expect(result.current.isFixing).toBe(false);
  });

  it("stays quiet when the server reports success without a fix id", async () => {
    mocks.createFix.mockResolvedValue({ success: true });
    const { result } = renderDetails();

    await waitFor(() => expect(result.current.comments).toHaveLength(2));

    await act(async () => {
      result.current.fixOne(comment("comment-one"));
    });

    await waitFor(() => expect(mocks.createFix).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(result.current.isFixing).toBe(false));
    expect(mocks.toast.success).not.toHaveBeenCalled();
    expect(mocks.track.mock.calls.map(([event]) => event)).toEqual(["pr_findings_viewed"]);
  });

  it("reports the server message when queueing a fix fails", async () => {
    mocks.createFix.mockRejectedValue(new Error("quota exhausted"));
    const { result } = renderDetails();

    await waitFor(() => expect(result.current.comments).toHaveLength(2));

    await act(async () => {
      result.current.fixOne(comment("comment-one"));
    });

    await waitFor(() =>
      expect(mocks.toast.error).toHaveBeenCalledWith("repo_pull_fix_error", {
        description: "quota exhausted",
      }),
    );
    expect(result.current.isFixing).toBe(false);
  });

  it("reports isFixing while a fix request is in flight", async () => {
    const request = deferred<{ fixId: string; success: boolean }>();
    mocks.createFix.mockReturnValue(request.promise);
    const { result } = renderDetails();

    await waitFor(() => expect(result.current.comments).toHaveLength(2));

    act(() => {
      result.current.fixOne(comment("comment-one"));
    });
    await waitFor(() => expect(result.current.isFixing).toBe(true));

    await act(async () => {
      request.resolve({ fixId: "fix-four", success: true });
    });

    await waitFor(() => expect(result.current.isFixing).toBe(false));
  });

  it("does not request a bulk fix without an analysis id", async () => {
    const { result } = renderDetails({ analysis: noAnalysis, impact: noAnalysis });

    await act(async () => {
      result.current.fixAll();
    });

    expect(mocks.fixAllComments).not.toHaveBeenCalled();
  });

  it("does not request a single fix without an analysis id", async () => {
    const { result } = renderDetails({ analysis: noAnalysis, impact: noAnalysis });

    await act(async () => {
      result.current.fixOne(comment("comment-one"));
    });

    expect(mocks.createFix).not.toHaveBeenCalled();
  });

  it("queues a bulk fix for the analysis and announces the queued fix", async () => {
    mocks.fixAllComments.mockResolvedValue({ fixId: "fix-five", success: true });
    const { result } = renderDetails();

    await act(async () => {
      result.current.fixAll();
    });

    expect(sentPayload(mocks.fixAllComments)).toEqual({ prAnalysisId });
    expect(mocks.toast.success).toHaveBeenCalledWith("repo_pull_fix_queued", {
      description: "repo_pull_fix_queued_desc",
    });
    expect(mocks.track).toHaveBeenCalledWith("fix_requested", {
      findings_count: 4,
      fix_id: "fix-five",
      repo_id: repoId,
    });
  });

  it("delegates staging to the stage hook and reports its pending state", async () => {
    const request = deferred<{ stagedCount: number; stagedFilesAdded: number; success: boolean }>();
    mocks.stageGeneratedFix.mockReturnValue(request.promise);
    const { client, result } = renderDetails();
    const invalidate = vi.spyOn(client, "invalidateQueries").mockResolvedValue(undefined);

    expect(result.current.isStaging).toBe(false);

    act(() => {
      result.current.stageFix("fix-six");
    });

    await waitFor(() => expect(result.current.isStaging).toBe(true));
    expect(sentPayload(mocks.stageGeneratedFix)).toEqual({ fixId: "fix-six", repoId });

    await act(async () => {
      request.resolve({ stagedCount: 5, stagedFilesAdded: 2, success: true });
    });

    await waitFor(() => expect(result.current.isStaging).toBe(false));
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: [["analysis", "getStagedFiles"], { input: { repoId }, type: "query" }],
    });
  });
});

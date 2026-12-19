"use client";
import { type ComponentType, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import type { DocType } from "@doxynix/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { uniqBy } from "es-toolkit";
import {
  BookOpen,
  Download,
  FileText,
  GitBranchPlus,
  HistoryIcon,
  Layers,
  Terminal,
  Users2,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { parseAsString, useQueryState } from "nuqs";
import { toast } from "sonner";

import { useTRPC } from "@/shared/api/trpc";
import { useErrorMessage } from "@/shared/i18n/use-error-message";
import { formatFullDate } from "@/shared/lib/date-utils";
import { saveFile } from "@/shared/lib/file-saver";
import { useIntersectionObserver } from "@/shared/lib/hooks/use-intersection-observer";
import { trackClientEvent } from "@/shared/lib/posthog-client";
import { AppBadge } from "@/shared/ui/core/badge";
import { AppButton } from "@/shared/ui/core/button";
import { ScrollArea } from "@/shared/ui/core/scroll-area";
import { Spinner } from "@/shared/ui/core/spinner";
import { Tabs, TabsContent } from "@/shared/ui/core/tabs";
import { AppTooltip } from "@/shared/ui/kit/app-tooltip";
import { CopyButton } from "@/shared/ui/kit/copy-button";
import { LoadingButton } from "@/shared/ui/kit/loading-button";

import type { AvailableDocs, RepoNodeContext } from "@/entities/repo/model/repo.types";
import { useRepoParams } from "@/entities/repo/model/use-repo-params";

import { RepoDocsContent } from "./repo-docs-content";
import { RepoDocsTabs } from "./repo-docs-tabs";

const DOC_ICONS: Record<string, ComponentType<{ className?: string }>> = {
  API: Terminal,
  ARCHITECTURE: Layers,
  CHANGELOG: HistoryIcon,
  CODE_DOC: FileText,
  CONTRIBUTING: Users2,
  README: BookOpen,
};

type DocLabelKey =
  | "repo_docs_api_reference"
  | "repo_docs_architecture"
  | "repo_docs_history"
  | "repo_docs_how_to_guides"
  | "repo_docs_overview";

const DOC_LABEL_KEYS: Record<string, DocLabelKey> = {
  API: "repo_docs_api_reference",
  ARCHITECTURE: "repo_docs_architecture",
  CHANGELOG: "repo_docs_history",
  CONTRIBUTING: "repo_docs_how_to_guides",
  README: "repo_docs_overview",
};

type Props = {
  activeTab: DocType;
  availableDocs: AvailableDocs;
  nodeContext: RepoNodeContext;
  onTabChange: (type: DocType) => void;
  repoId: string;
};

function RepoSwaggerLoading() {
  const t = useTranslations("Dashboard");
  return (
    <div className="flex h-40 w-full items-center justify-center gap-2">
      <Spinner />
      <span>{t("repo_docs_loading_console")}</span>
    </div>
  );
}

const RepoSwagger = dynamic(
  () => import("@/entities/repo/ui/repo-swagger").then((m) => m.RepoSwagger),
  {
    loading: () => <RepoSwaggerLoading />,
    ssr: false,
  },
);

export function RepoDocs({
  activeTab,
  availableDocs,
  nodeContext,
  onTabChange,
  repoId,
}: Readonly<Props>) {
  const trpc = useTRPC();
  const t = useTranslations("Dashboard");
  const errorMessage = useErrorMessage();
  const [apiMode, setApiMode] = useState<"md" | "swagger">("md");
  const [activePath] = useQueryState("path", parseAsString);
  const { aid } = useRepoParams();
  const { data: metrics } = useQuery(
    trpc.analysis.getDetailedMetrics.queryOptions({
      aid: aid ?? undefined,
      repoId,
    }),
  );

  const { data: docContent, isLoading: isDocLoading } = useQuery(
    trpc.analysis.getDocumentContent.queryOptions({
      aid: aid ?? undefined,
      path: activeTab === "CODE_DOC" ? (activePath ?? undefined) : undefined,
      repoId,
      type: activeTab,
    }),
  );

  const queryClient = useQueryClient();

  const stageMutation = useMutation(
    trpc.analysis.stageFile.mutationOptions({
      onError: (error) => {
        toast.error(errorMessage(error));
      },
      onSuccess: (data) => {
        void queryClient.invalidateQueries(trpc.analysis.getStagedFiles.queryFilter({ repoId }));
        toast.success(t("repo_docs_staged", { count: data.stagedCount }));
      },
    }),
  );

  const headings = (() => {
    if (typeof window === "undefined" || docContent?.html == null) {
      return [];
    }

    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(docContent.html, "text/html");
      const headingElements = Array.from(doc.querySelectorAll("h2, h3"));

      return headingElements.map((el) => {
        const level = el.tagName.toLowerCase() === "h2" ? 2 : 3;
        const id = el.id;

        let text = el.textContent;

        text = text ? text.replace(/#$/, "").trim() : "";

        return { id, level, text };
      });
    } catch (error) {
      console.error("DOMParser failed:", error);
      return [];
    }
  })();
  const headingIdKey = headings.map((heading) => heading.id).join("\u0000");

  const [activeHeadingId, setActiveHeadingId] = useState<string>("");

  const { observe, unobserve } = useIntersectionObserver(
    (entries) => {
      const visibleEntry = entries.find((entry) => entry.isIntersecting);
      if (visibleEntry) {
        setActiveHeadingId(visibleEntry.target.id);
      }
    },
    {
      rootMargin: "-40px 0px -75% 0px",
      threshold: 0,
    },
  );

  useEffect(() => {
    if (docContent?.html == null) {
      return;
    }

    const headingElements = headingIdKey
      .split("\u0000")
      .filter((id) => id !== "")
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => el !== null);

    headingElements.forEach(observe);
    return () => headingElements.forEach(unobserve);
  }, [docContent, headingIdKey, observe, unobserve]);

  const handleDownload = () => {
    if (docContent?.raw == null) {
      return;
    }

    const blob = new Blob([docContent.raw], { type: "text/markdown;charset=utf-8" });
    const fileName = `${activeTab}.md`;
    saveFile(blob, fileName);
    trackClientEvent("doc_downloaded", { doc_type: activeTab, repo_id: repoId });
  };

  const tabItems = availableDocs
    .map((doc) => {
      const icon = DOC_ICONS[doc.type];
      if (icon == null) {
        return null;
      }
      return {
        icon,
        id: doc.id,
        status: doc.status,
        value: doc.type,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  const uniqueDocsToRender = uniqBy(availableDocs, (doc) => doc.type);

  return (
    <Tabs
      className="flex h-[var(--repo-workspace-height)] w-full flex-row gap-8"
      onValueChange={(value) => {
        const nextType = value as DocType;
        trackClientEvent("doc_viewed", { doc_type: nextType, repo_id: repoId });
        onTabChange(nextType);
      }}
      orientation="vertical"
      value={activeTab}
    >
      <RepoDocsTabs
        activeHeadingId={activeHeadingId}
        activeTab={activeTab}
        availableDocs={availableDocs}
        headings={headings}
        items={tabItems}
      />

      <div className="relative flex min-h-0 flex-1 flex-col rounded-xl border bg-card">
        {uniqueDocsToRender.map((doc) => {
          const isCurrentApiSwagger = Boolean(
            doc.type === "API" && apiMode === "swagger" && metrics?.reference.swagger != null,
          );

          const isSwaggerReady = isCurrentApiSwagger && metrics?.reference.swagger != null;
          const isMarkdownReady = !isCurrentApiSwagger && docContent?.raw != null;
          const isReadyToStage = isSwaggerReady || isMarkdownReady;

          const isActive = doc.type === activeTab;
          const isCodeDoc = doc.type === "CODE_DOC";

          const activeDocPath = isCodeDoc ? (docContent?.sourcePath ?? activePath) : undefined;

          const fileName =
            activeDocPath != null
              ? (activeDocPath.split("/").pop() ?? t("repo_docs_file_audit"))
              : t("repo_docs_file_audit");

          const docLabelKey = DOC_LABEL_KEYS[doc.type];
          const cardTitle = isCodeDoc
            ? t("repo_docs_audit_card_title", { name: fileName })
            : docLabelKey != null
              ? t(docLabelKey)
              : doc.type.toLowerCase().replace("_", " ");

          return (
            <TabsContent
              className="mt-0 flex min-h-0 flex-1 flex-col outline-hidden focus-visible:ring-2 focus-visible:ring-ring/80 data-[state=inactive]:hidden"
              key={doc.type}
              value={doc.type}
            >
              <div className="flex-none px-8 pt-8 md:px-12">
                <div className="mb-6 flex items-center justify-between border-b pb-6">
                  <div className="flex items-center gap-4">
                    <div className="rounded-md p-2">
                      {(() => {
                        const Icon = DOC_ICONS[doc.type];
                        if (Icon == null) {
                          return null;
                        }
                        return <Icon className="size-6" />;
                      })()}
                    </div>
                    <div className="flex flex-col gap-1">
                      <div className="flex items-center gap-3">
                        <h2 className="font-bold text-2xl">
                          {doc.type === "API" && apiMode === "swagger"
                            ? t("repo_docs_interactive_console")
                            : cardTitle}
                        </h2>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-muted-foreground text-xs">
                        <span>{t("repo_docs_version", { version: doc.version.slice(0, 7) })}</span>
                        <span>
                          {t("repo_docs_updated", { date: formatFullDate(doc.updatedAt) })}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {isActive && (
                      <>
                        <AppTooltip content={t("repo_docs_add_to_draft")}>
                          <LoadingButton
                            aria-label={t("repo_docs_add_to_draft")}
                            disabled={stageMutation.isPending || !isReadyToStage}
                            isLoading={stageMutation.isPending}
                            onClick={() => {
                              if (isCurrentApiSwagger) {
                                const swaggerContent = metrics?.reference.swagger;
                                if (swaggerContent == null) {
                                  return;
                                }

                                stageMutation.mutate({
                                  content: swaggerContent,
                                  filePath: "docs/openapi.yaml",
                                  repoId,
                                });
                              } else {
                                const markdownContent = docContent?.raw;
                                const materializedPath = docContent?.materializedPath;
                                if (markdownContent == null || materializedPath == null) {
                                  return;
                                }

                                stageMutation.mutate({
                                  content: markdownContent,
                                  filePath: materializedPath,
                                  repoId,
                                });
                              }
                            }}
                            size="icon"
                            variant="ghost"
                          >
                            <GitBranchPlus />
                          </LoadingButton>
                        </AppTooltip>
                        {!isCurrentApiSwagger && (
                          <>
                            <AppTooltip content={t("repo_docs_download_file")}>
                              <AppButton
                                aria-label={t("repo_docs_download_file")}
                                disabled={isDocLoading}
                                onClick={handleDownload}
                                size="icon"
                                variant="ghost"
                              >
                                <Download className="size-3" />
                              </AppButton>
                            </AppTooltip>
                            <CopyButton
                              className="size-8 px-3 opacity-100"
                              disabled={isDocLoading}
                              onCopy={() =>
                                trackClientEvent("doc_copied", {
                                  doc_type: doc.type,
                                  repo_id: repoId,
                                })
                              }
                              tooltipText={t("repo_docs_copy_file")}
                              value={docContent?.raw ?? ""}
                            />
                          </>
                        )}
                      </>
                    )}

                    {doc.type === "API" && metrics?.reference.swagger != null && (
                      <div className="flex gap-1 rounded-lg border p-1">
                        <AppButton
                          className="h-7 px-3 text-xs"
                          onClick={() => setApiMode("md")}
                          size="sm"
                          variant={apiMode === "md" ? "secondary" : "ghost"}
                        >
                          <FileText className="mr-1.5 size-3" /> {t("repo_docs_docs")}
                        </AppButton>
                        <AppButton
                          className="h-7 px-3 text-xs"
                          onClick={() => setApiMode("swagger")}
                          size="sm"
                          variant={apiMode === "swagger" ? "secondary" : "ghost"}
                        >
                          <Terminal className="mr-1.5 size-3" /> {t("repo_docs_console")}
                        </AppButton>
                      </div>
                    )}
                  </div>
                </div>

                {nodeContext != null && nodeContext.related.docs.length > 0 && (
                  <div className="mb-6 flex flex-col gap-3 rounded-lg border p-4">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="font-medium text-sm">{nodeContext.node.label}</p>
                        <p className="text-muted-foreground text-xs">{nodeContext.explain.role}</p>
                      </div>
                      <AppBadge variant="outline">
                        {t("repo_docs_related_sections", {
                          count: nodeContext.related.docs.length,
                        })}
                      </AppBadge>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {nodeContext.related.docs
                        .filter((relatedDoc) => relatedDoc.docType === activeTab)
                        .slice(0, 6)
                        .map((relatedDoc) => (
                          <AppBadge
                            key={relatedDoc.id}
                            variant="secondary"
                          >
                            {relatedDoc.title}
                          </AppBadge>
                        ))}
                    </div>
                  </div>
                )}
              </div>

              {isCurrentApiSwagger ? (
                <div className="relative flex min-h-0 w-full flex-1 flex-col px-8 pb-8 md:px-12">
                  <RepoSwagger spec={metrics?.reference.swagger ?? ""} />
                </div>
              ) : (
                <ScrollArea className="w-full flex-1">
                  <div className="px-8 pb-12 md:px-12">
                    <RepoDocsContent
                      data={isActive ? docContent : undefined}
                      isLoading={isActive ? isDocLoading : false}
                      repoId={repoId}
                    />
                  </div>
                </ScrollArea>
              )}
            </TabsContent>
          );
        })}
      </div>
    </Tabs>
  );
}

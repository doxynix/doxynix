"use client";
import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { EditorView } from "@uiw/react-codemirror";
import {
  Check,
  Download,
  Edit3,
  FileChartLine,
  FileIcon,
  FileText,
  GitCompare,
  Save,
  Sparkles,
  Undo2,
  X,
} from "lucide-react";
import { useTranslations } from "next-intl";
import type { TreeApi } from "react-arborist";
import { toast } from "sonner";

import { useTRPC } from "@/shared/api/trpc";
import { useErrorMessage } from "@/shared/i18n/use-error-message";
import { authClient } from "@/shared/lib/auth-client";
import { saveFile } from "@/shared/lib/file-saver";
import { useTypewriter } from "@/shared/lib/hooks/use-typewriter";
import { AppButton } from "@/shared/ui/core/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/shared/ui/core/dropdown-menu";
import { Skeleton } from "@/shared/ui/core/skeleton";
import { GitHubIcon } from "@/shared/ui/icons/github-icon";
import { ActionErrorAlert } from "@/shared/ui/kit/action-error-alert";
import { AppBreadcrumbs } from "@/shared/ui/kit/app-breadcrumbs";
import { SkeletonText } from "@/shared/ui/kit/app-skeleton";
import { CopyButton } from "@/shared/ui/kit/copy-button";
import { LoadingButton } from "@/shared/ui/kit/loading-button";

import type { RepoCodeMode } from "@/entities/repo/model/editor-mode";
import type { EditorStats } from "@/entities/repo/model/editor-stats.types";
import type { FileContent, UiRepoDetailed } from "@/entities/repo/model/repo.types";
import type { FileNode } from "@/entities/repo/model/repo-setup.types";
import { useRepoBranch } from "@/entities/repo/model/use-repo-branch";
import { RepoStatusBar } from "@/entities/repo/ui/repo-status-bar";

import {
  getFileActionSkipReason,
  isBusy,
  type PendingAction,
  shouldShowAuditPanel,
} from "../model/repo-code-view";
import { RepoCodeActionButton } from "./repo-code-action-button";
import { RepoSearchPanel } from "./repo-code-search-panel";
import { CodeSkeleton } from "./repo-code-skeleton";

const Editor = dynamic(
  () => import("@/entities/repo/ui/repo-code-editor").then((m) => m.RepoCodeEditor),
  {
    loading: () => <CodeSkeleton />,
    ssr: false,
  },
);

type Props = {
  fileData: FileContent;
  path: string;
  repo: UiRepoDetailed;
  repoId: string;
  stagedContent?: string;
  treeApi: TreeApi<FileNode> | undefined;
};

export function RepoCodeBrowser({
  fileData,
  path,
  repo,
  repoId,
  stagedContent,
  treeApi,
}: Readonly<Props>) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const tCommon = useTranslations("Common");
  const t = useTranslations("Dashboard");
  const { data: session } = authClient.useSession();
  const userId = session?.user.id;
  const errorMessage = useErrorMessage();
  const savedContent = stagedContent ?? fileData.content;
  const isStaged = stagedContent != null;

  const [mode, setMode] = useState<RepoCodeMode>("view");
  const [view, setView] = useState<EditorView | null>(null);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const [pending, setPending] = useState<PendingAction>(null);
  const [actionError, setActionError] = useState<unknown>(null);
  const [showDiff, setShowDiff] = useState(false);
  const [isDiffDismissed, setIsDiffDismissed] = useState(false);
  const [showStagedDiff, setShowStagedDiff] = useState(false);
  const [isAuditDismissed, setIsAuditDismissed] = useState(false);
  const [shouldAnimate, setShouldAnimate] = useState(false);

  const [localContent, setLocalContent] = useState(savedContent);
  const [prevPath, setPrevPath] = useState(path);
  const [prevExternalContent, setPrevExternalContent] = useState(savedContent);
  const { branch } = useRepoBranch(repo);

  const [editorStats, setEditorStats] = useState<EditorStats>({
    col: 1,
    currentMatch: 0,
    errors: 0,
    isDirty: false,
    line: 1,
    totalLines: 1,
    totalMatches: 0,
  });

  const { data: auditResult } = useQuery(
    trpc.analysis.getFileActionResult.queryOptions(
      { action: "quick-file-audit", path },
      { enabled: !!path && userId != null },
    ),
  );

  const { data: documentResult } = useQuery(
    trpc.analysis.getFileActionResult.queryOptions(
      { action: "document-file-preview", path },
      { enabled: !!path && userId != null },
    ),
  );

  const typedAuditHtml = useTypewriter(auditResult?.html ?? "", 3);
  const displayHtml = shouldAnimate ? typedAuditHtml : (auditResult?.html ?? "");

  if (path !== prevPath || savedContent !== prevExternalContent) {
    const pathChanged = path !== prevPath;
    setPrevPath(path);
    setPrevExternalContent(savedContent);
    setLocalContent(savedContent);
    setMode("view");
    setActionError(null);
    setIsAuditDismissed(false);
    setIsDiffDismissed(!pathChanged);
    setShowDiff(false);
    setShowStagedDiff(false);
    setShouldAnimate(false);
    setPending(null);
  }

  const isAuditLoaded = auditResult?.action === "quick-file-audit" && auditResult.path === path;
  const isDocumentLoaded =
    documentResult?.action === "document-file-preview" && documentResult.path === path;

  if (pending === "audit" && isAuditLoaded) {
    setPending(null);
  }

  if (pending === "document" && isDocumentLoaded) {
    setPending(null);
  }

  if (!showDiff && isDocumentLoaded && !isDiffDismissed) {
    setShowDiff(true);
  }

  const auditMutation = useMutation(
    trpc.analysis.quickFileAudit.mutationOptions({
      onError: (error) => {
        setPending(null);
        setActionError(error);
      },
      onMutate: () => {
        setActionError(null);
      },
      onSuccess: (result) => {
        const skipReason = getFileActionSkipReason(result);
        if (skipReason != null) {
          setPending(null);
          toast.warning(skipReason);
          return;
        }
        toast.info(t("repo_code_audit_started"));
      },
    }),
  );

  const documentMutation = useMutation(
    trpc.analysis.documentFile.mutationOptions({
      onError: (error) => {
        setPending(null);
        setActionError(error);
      },
      onMutate: () => {
        setActionError(null);
      },
      onSuccess: (result) => {
        const skipReason = getFileActionSkipReason(result);
        if (skipReason != null) {
          setPending(null);
          toast.warning(skipReason);
          return;
        }
        toast.info(t("repo_code_docgen_started"));
      },
    }),
  );

  const stageMutation = useMutation(
    trpc.analysis.stageFile.mutationOptions({
      onError: (error) => {
        toast.error(errorMessage(error));
      },
      onSuccess: (data) => {
        setMode("view");
        setIsDiffDismissed(true);
        void queryClient.invalidateQueries(trpc.analysis.getStagedFiles.queryFilter({ repoId }));
        toast.success(t("repo_code_stage_success", { count: data.stagedCount }));
      },
    }),
  );

  const unstageMutation = useMutation(
    trpc.analysis.unstageFile.mutationOptions({
      onError: (error) => {
        toast.error(errorMessage(error));
      },
      onSuccess: () => {
        setLocalContent(fileData.content);
        setMode("view");
        setIsDiffDismissed(true);
        setShowStagedDiff(false);
        void queryClient.invalidateQueries(trpc.analysis.getStagedFiles.queryFilter({ repoId }));
        toast.success(t("repo_code_unstage_success"));
      },
    }),
  );

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.code === "KeyF") {
        const activeElement = document.activeElement;
        const isFocusInside = containerRef.current?.contains(activeElement) === true;
        // The read-only editor is not always focusable, so Ctrl+F must also work when the page
        // itself has focus — but never while the user is typing in another field.
        const isEditingElsewhere =
          !isFocusInside &&
          activeElement instanceof HTMLElement &&
          (activeElement.isContentEditable ||
            activeElement.tagName === "INPUT" ||
            activeElement.tagName === "TEXTAREA" ||
            activeElement.tagName === "SELECT");

        if (isFocusInside || !isEditingElsewhere) {
          e.preventDefault();
          e.stopPropagation();
          setIsSearchOpen(true);
        }
      }

      if (e.key === "Escape" && isSearchOpen) {
        setIsSearchOpen(false);
        view?.focus();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isSearchOpen, view]);

  const pathParts = path.split("/");

  const handleFolderClick = (index: number) => {
    const targetPath = pathParts.slice(0, index + 1).join("/");
    const isFile = index === pathParts.length - 1;

    if (!isFile && treeApi) {
      treeApi.openParents(targetPath);
      treeApi.open(targetPath);

      void treeApi.scrollTo(targetPath, "smart");
    }
  };

  const handleDownload = () => {
    const fileName = path.split("/").pop() ?? "file.txt";

    saveFile(new Blob([localContent], { type: "text/plain;charset=utf-8" }), fileName);
  };

  const handleAudit = () => {
    setIsAuditDismissed(false);
    setPending("audit");
    setShouldAnimate(true);
    auditMutation.mutate({ branch, content: localContent, path, repoId });
  };

  const handleDocument = () => {
    setPending("document");
    setIsDiffDismissed(false);
    setShowDiff(false);
    setShowStagedDiff(false);
    documentMutation.mutate({ branch, content: localContent, path, repoId });
  };

  const handleAcceptDiff = (): void => {
    if (documentResult != null) {
      const proposedContent: string = documentResult.content;

      stageMutation.mutate({
        content: proposedContent,
        filePath: path,
        repoId: repoId,
      });

      setLocalContent(proposedContent);

      setIsDiffDismissed(true);
      setShowDiff(false);
    }
  };

  const handleDiscardDiff = () => {
    setIsDiffDismissed(true);
    setShowDiff(false);
  };

  const handleSave = () => {
    stageMutation.mutate({ content: localContent, filePath: path, repoId });
  };

  const handleUnstage = () => {
    unstageMutation.mutate({ filePath: path, repoId });
  };

  const handleToggleStagedDiff = (next: boolean) => {
    if (next) {
      setIsDiffDismissed(true);
      setShowDiff(false);
    }
    setShowStagedDiff(next);
  };

  const pinMutation = useMutation(
    trpc.analysis.pinAuditToDocs.mutationOptions({
      onError: (err) => toast.error(errorMessage(err)),
      onSuccess: () => {
        toast.success(t("repo_code_pin_success"));
      },
    }),
  );

  const VIEW_ACTIONS = [
    {
      icon: Download,
      onClick: handleDownload,
      tooltipText: t("repo_code_action_download"),
    },
    {
      disabled: isBusy(pending) || auditMutation.isPending,
      icon: Sparkles,
      isLoading: auditMutation.isPending,
      onClick: handleAudit,
      tooltipText: t("repo_code_action_audit"),
    },
    {
      icon: Edit3,
      onClick: () => {
        setMode("edit");
        setShowDiff(false);
        setShowStagedDiff(false);
      },
      tooltipText: t("repo_code_action_edit"),
    },
    {
      disabled: isBusy(pending) || documentMutation.isPending,
      icon: FileText,
      isLoading: documentMutation.isPending,
      onClick: handleDocument,
      tooltipText: t("repo_code_action_document"),
    },
    {
      icon: FileChartLine,
      onClick: () => setIsAuditDismissed(false),
      tooltipText: t("repo_code_action_show_docs"),
    },
    {
      hidden: fileData.meta.url == null,
      href: fileData.meta.url ?? undefined,
      icon: GitHubIcon,
      tooltipText: t("repo_code_action_open_github"),
    },
  ];

  const EDIT_ACTIONS = [
    {
      disabled: stageMutation.isPending,
      hideTooltip: true,
      icon: X,
      label: tCommon("cancel"),
      onClick: () => {
        setLocalContent(savedContent);
        setMode("view");
      },
      tooltipText: t("repo_code_action_discard"),
    },
    {
      disabled: !editorStats.isDirty || stageMutation.isPending,
      hideTooltip: true,
      icon: Save,
      isLoading: stageMutation.isPending,
      label: t("repo_code_action_save_changes"),
      onClick: handleSave,
      tooltipText: t("repo_code_action_save_to_repo"),
      variant: "outline" as const,
    },
  ];

  const breadcrumbItems = pathParts.map((part, i) => ({
    className: i === pathParts.length - 1 ? "max-w-50" : "max-w-30",
    label: encodeURIComponent(part),
    onClick: () => handleFolderClick(i),
  }));

  const showAuditPanel = shouldShowAuditPanel({
    isAuditDismissed,
    isAuditLoaded,
    pending,
  });

  return (
    <div
      className="flex h-full flex-col bg-background"
      ref={containerRef}
    >
      <div className="flex flex-col justify-between gap-4 border-border border-b px-4 py-2">
        <div className="flex items-center gap-2 overflow-hidden">
          <FileIcon className="text-muted-foreground" />
          <AppBreadcrumbs
            className="min-w-0 overflow-hidden text-2xs"
            items={breadcrumbItems}
            listClassName="sm:gap-1"
          />
          <CopyButton
            className="shrink-0 opacity-100"
            tooltipText={t("repo_code_copy_path")}
            value={path}
          />
          {isStaged && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <AppButton
                  aria-label={t("repo_pr_draft_staged_label")}
                  className="h-6 shrink-0 gap-1 rounded-full px-2 text-2xs"
                  size="sm"
                  variant="outline"
                >
                  <GitCompare className="size-3" />
                  {t("repo_pr_draft_staged_label")}
                </AppButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuCheckboxItem
                  checked={showStagedDiff}
                  onCheckedChange={(checked) => handleToggleStagedDiff(checked)}
                >
                  <GitCompare />
                  {t("repo_code_compare_github")}
                </DropdownMenuCheckboxItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  disabled={unstageMutation.isPending}
                  onSelect={handleUnstage}
                  variant="destructive"
                >
                  <Undo2 />
                  {t("repo_pr_draft_unstage_aria")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>

        <div className="flex items-center justify-end gap-2">
          {mode === "view" ? (
            <>
              {VIEW_ACTIONS.map(({ icon: Icon, ...action }) => (
                <RepoCodeActionButton
                  className="size-8"
                  key={action.tooltipText}
                  {...action}
                >
                  <Icon className="size-3" />
                </RepoCodeActionButton>
              ))}
              <CopyButton
                className="size-8 px-3 opacity-100"
                tooltipText={t("repo_code_copy_file")}
                value={localContent}
              />
            </>
          ) : (
            EDIT_ACTIONS.map(({ icon: Icon, label, ...action }) => (
              <RepoCodeActionButton
                key={label}
                {...action}
              >
                <Icon className="size-3" />
                {label}
              </RepoCodeActionButton>
            ))
          )}
        </div>
      </div>

      {actionError != null && (
        <ActionErrorAlert
          className="mx-4 mt-3"
          error={actionError}
          onDismiss={() => setActionError(null)}
        />
      )}

      {isSearchOpen && view && (
        <RepoSearchPanel
          onClose={() => setIsSearchOpen(false)}
          stats={editorStats}
          view={view}
        />
      )}

      {showAuditPanel && (
        <div className="fade-in slide-in-from-right-4 absolute top-20 right-6 z-50 w-96 animate-in rounded-xl border border-border bg-popover p-4">
          <div className="mb-3 flex items-center justify-between border-b pb-2">
            <h3 className="flex items-center gap-1 font-semibold text-xs">
              <Sparkles />
              {t("repo_code_audit_title")}
            </h3>
            <AppButton
              aria-label={tCommon("close")}
              onClick={() => setIsAuditDismissed(true)}
              size="icon"
              variant="ghost"
            >
              <X />
            </AppButton>
          </div>

          {pending === "audit" ? (
            <div className="flex flex-col gap-3 py-2">
              <SkeletonText
                lines={1}
                widths={["w-1/3"]}
              />
              <SkeletonText
                lines={3}
                widths={["w-full", "w-5/6", "w-4/5"]}
              />
              <div className="pt-2">
                <SkeletonText
                  lines={1}
                  widths={["w-1/4"]}
                />
                <SkeletonText
                  className="mt-2"
                  lines={2}
                  widths={["w-11/12", "w-9/12"]}
                />
              </div>
              <div className="mt-4 flex items-center gap-1 border-t pt-3">
                <Skeleton className="h-8 w-full rounded-xl" />
              </div>
            </div>
          ) : (
            <>
              <article
                aria-live="polite"
                className="prose dark:prose-invert max-h-120 overflow-y-auto text-foreground text-xs"
                dangerouslySetInnerHTML={{ __html: displayHtml }}
              />
              <div className="mt-4 flex items-center gap-1 border-t pt-3">
                <LoadingButton
                  className="w-full"
                  isLoading={pinMutation.isPending}
                  onClick={() => pinMutation.mutate({ path, repoId })}
                  size="sm"
                  variant="outline"
                >
                  <Save className="size-3" />
                  {t("repo_code_pin_to_docs")}
                </LoadingButton>
              </div>
            </>
          )}
        </div>
      )}

      {showDiff && (
        <div className="slide-in-from-top-1 flex animate-in items-center justify-between border-b px-4 py-2">
          <div className="flex items-center gap-2">
            <Sparkles />
            <div className="flex flex-col">
              <span className="font-semibold text-2xs">{t("repo_code_doc_preview")}</span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <AppButton
              onClick={handleDiscardDiff}
              size="sm"
              variant="ghost"
            >
              <X className="mr-1 h-3 w-3" />
              {tCommon("discard")}
            </AppButton>
            <LoadingButton
              aria-label={tCommon("accept_changes")}
              isLoading={stageMutation.isPending}
              onClick={handleAcceptDiff}
              size="sm"
              variant="default"
            >
              <Check className="size-3.5" />
            </LoadingButton>
          </div>
        </div>
      )}

      <div className="relative flex-1 overflow-hidden">
        <Editor
          diff={
            showDiff && documentResult?.content != null
              ? { originalValue: savedContent }
              : showStagedDiff && isStaged
                ? { originalValue: fileData.content }
                : undefined
          }
          initialValue={savedContent}
          mode={mode}
          onChange={setLocalContent}
          onStats={setEditorStats}
          onViewCreated={setView}
          path={path}
          value={
            showDiff && documentResult?.content != null ? documentResult.content : localContent
          }
        />
      </div>

      <RepoStatusBar
        meta={fileData.meta}
        mode={mode}
        stats={editorStats}
      />
    </div>
  );
}

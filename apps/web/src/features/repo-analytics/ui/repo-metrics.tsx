"use client";
import { useEffect, useState } from "react";
import { skipToken, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { useTRPC } from "@/shared/api/trpc";
import { useErrorMessage } from "@/shared/i18n/use-error-message";

import type { RepoMetricsItem } from "@/entities/repo/model/repo.types";
import {
  ArchitectureAndDataFlowCard,
  ReferenceAndRoutesCard,
  RisksCard,
  SecurityOverviewCard,
} from "@/entities/repo/ui/repo-analytics-cards";
import {
  DomainIntelligenceSection,
  PerformanceAndScalingSection,
  RefactoringBacklogSection,
  SnapshotsSection,
  TechDebtAndComplexitySection,
} from "@/entities/repo/ui/repo-analytics-sections";

type Props = { data: NonNullable<RepoMetricsItem>; repoId: string };

export function RepoMetrics({ data, repoId }: Readonly<Props>) {
  const trpc = useTRPC();
  const { architecture, domain, onboarding, quality, recommendations, reference, risks, security } =
    data;
  const queryClient = useQueryClient();
  const t = useTranslations("Dashboard");
  const errorMessage = useErrorMessage();

  const [runningFixId, setRunningFixId] = useState<null | string>(null);

  const createFixMutation = useMutation(
    trpc.analysis.createFix.mutationOptions({
      onError: (err) => {
        toast.error(errorMessage(err));
      },
      onSuccess: (res) => {
        if (res.success === true && res.fixId != null) {
          toast.info(t("repo_fix_started"));
          setRunningFixId(res.fixId);
        }
      },
    }),
  );

  const { data: fixStatus } = useQuery(
    trpc.analysis.getById.queryOptions(runningFixId ? { fixId: runningFixId } : skipToken, {
      refetchInterval: (query) => {
        if (query.state.data?.resultJson == null) {
          return 2000;
        }
        return false;
      },
    }),
  );

  const stageGeneratedFixMutation = useMutation(
    trpc.analysis.stageGeneratedFix.mutationOptions({
      onError: (err) => {
        toast.error(errorMessage(err));
        setRunningFixId(null);
      },
      onSuccess: (res) => {
        if (res.success) {
          toast.success(t("repo_fix_staged", { count: res.stagedCount }));
          setRunningFixId(null);
          void queryClient.invalidateQueries(trpc.analysis.getStagedFiles.queryFilter({ repoId }));
        }
      },
    }),
  );

  useEffect(() => {
    if (runningFixId != null && fixStatus?.resultJson != null) {
      stageGeneratedFixMutation.mutate({ fixId: runningFixId, repoId });
    }
  }, [fixStatus, runningFixId, repoId, stageGeneratedFixMutation]);

  const handleTriggerFix = (
    filePath: string,
    finding: {
      line?: null | number;
      message?: null | string;
      suggestion?: string;
      type?: null | string;
    },
  ) => {
    createFixMutation.mutate({
      fileContents: { [filePath]: "" },
      findings: [
        {
          file: filePath,
          line: finding.line ?? 1,
          suggestion: finding.suggestion ?? finding.message ?? undefined,
          type: finding.type ?? "security",
        },
      ],
      repoId,
    });
  };

  return (
    <div className="flex flex-col gap-8">
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <ArchitectureAndDataFlowCard reference={reference} />
        <SecurityOverviewCard
          onTriggerFix={handleTriggerFix}
          runningFixId={runningFixId}
          security={security}
        />
      </section>

      <SnapshotsSection
        architecture={architecture}
        onboarding={onboarding}
        quality={quality}
      />

      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <ReferenceAndRoutesCard architecture={architecture} />
        <DomainIntelligenceSection domain={domain} />
        <RisksCard risks={risks} />
      </section>

      <TechDebtAndComplexitySection
        architecture={architecture}
        recommendations={recommendations}
      />

      <RefactoringBacklogSection
        onTriggerFix={handleTriggerFix}
        recommendations={recommendations}
        runningFixId={runningFixId}
      />

      <PerformanceAndScalingSection
        onTriggerFix={handleTriggerFix}
        recommendations={recommendations}
        runningFixId={runningFixId}
      />
    </div>
  );
}

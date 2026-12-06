import type { RepoId, WorkspaceId } from "@doxynix/shared";
import { uniq } from "es-toolkit";
import { normalize } from "pathe";

import type { DbClient } from "@/server/core/db";

import { analysisMapper } from "../analysis.mapper";
import { analysisRepo, loadDocumentsPerType } from "../analysis.repository";
import { createAnalyzeContextBuilder } from "../logic/analyze-context-builder";
import { buildInteractiveBriefNodePayload } from "../logic/brief";
import { matchDocSections } from "../logic/doc-section-matcher";
import type { RepoNodeContextPayload, RepoWorkspacePayload } from "../logic/workspace.types";
import { buildWorkspacePayload } from "../logic/workspace-payload";

export const workspaceService = {
  async getDetailedMetrics(db: DbClient, repoId: string, workspaceId: string, aid?: string) {
    const analysis = await analysisRepo.getAnalysisPayloadForRepo(db, repoId, workspaceId, aid);
    if (analysis == null) {
      return null;
    }
    return analysisMapper.toDetailedMetrics(analysis);
  },

  async getNodeContext(
    db: DbClient,
    repoId: string,
    nodeId: string,
    workspaceId: string,
    aid?: string,
  ): Promise<null | RepoNodeContextPayload> {
    const repo = await analysisRepo.getRepoSnapshot(db, repoId, workspaceId, aid);
    if (repo == null) {
      return null;
    }
    const analyzeContext = createAnalyzeContextBuilder(repo);
    const structureNode = analyzeContext.getStructureNode(nodeId);
    const explain = analyzeContext.getNodeExplain(nodeId);

    if (structureNode == null || explain == null) {
      return null;
    }

    const relatedFiles = uniq(
      [
        structureNode.node.path,
        ...structureNode.node.previewPaths,
        ...structureNode.inspect.samplePaths,
        ...explain.sourcePaths,
      ].map((path) => normalize(path)),
    );

    const [docs, findings] = await Promise.all([
      this.loadRelatedDocSections(
        db,
        repoId,
        workspaceId,
        nodeId,
        structureNode.node.label,
        relatedFiles,
        analyzeContext,
        aid,
      ),
      analysisRepo.loadRelatedPrFindings(db, repoId, workspaceId, relatedFiles),
    ]);

    const fixes = await analysisRepo.loadRelatedFixes(
      db,
      findings.map((finding) => finding.prAnalysisId),
      workspaceId,
    );

    return {
      ...buildInteractiveBriefNodePayload(
        analysisMapper.toInteractiveBriefNodePayloadInput({ explain, structureNode }),
      ),
      related: {
        docs,
        files: relatedFiles,
        findings,
        fixes,
      },
    };
  },

  async getStructureMap(db: DbClient, repoId: RepoId, workspaceId: WorkspaceId, aid?: string) {
    const repo = await analysisRepo.getRepoSnapshot(db, repoId, workspaceId, aid);
    if (repo == null) {
      return null;
    }
    const analyzeContext = createAnalyzeContextBuilder(repo);
    return analyzeContext.getStructureMap();
  },

  async getStructureNode(
    db: DbClient,
    repoId: RepoId,
    nodeId: string,
    workspaceId: WorkspaceId,
    aid?: string,
  ) {
    const repo = await analysisRepo.getRepoSnapshot(db, repoId, workspaceId, aid);
    if (repo == null) {
      return null;
    }
    const analyzeContext = createAnalyzeContextBuilder(repo);
    return analyzeContext.getStructureNode(nodeId);
  },

  async getWorkspace(
    db: DbClient,
    repoId: string,
    workspaceId: string,
    aid?: string,
  ): Promise<null | RepoWorkspacePayload> {
    const repo = await analysisRepo.getRepoSnapshot(db, repoId, workspaceId, aid);
    if (repo == null) {
      return null;
    }
    const documents = await loadDocumentsPerType(db, repoId, workspaceId, { aid, perType: 1 });
    const analyzeContext = createAnalyzeContextBuilder(repo);
    const overview = analysisMapper.toOverview({ ...repo, documents });
    const structure = analyzeContext.getStructureMap();

    if (overview == null || structure == null) {
      return null;
    }

    return buildWorkspacePayload({ overview, structure });
  },

  async loadRelatedDocSections(
    db: DbClient,
    repoId: string,
    workspaceId: string,
    nodeId: string,
    nodeLabel: string,
    relatedFiles: string[],
    analyzeContext: ReturnType<typeof createAnalyzeContextBuilder>,
    aid?: string,
  ) {
    const docs = await analysisRepo.loadLatestDocumentsWithContent(db, repoId, workspaceId, aid);

    return matchDocSections({
      docs,
      graph: analyzeContext.getStructureMap()?.graph ?? null,
      nodeId,
      nodeLabel,
      relatedFiles,
    });
  },
};

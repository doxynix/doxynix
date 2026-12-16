import { dedent, escape } from "es-toolkit";

import { wrapUntrusted } from "@/server/core/ai/untrusted-content";
import { SafetyContext } from "@/server/modules/analysis/ai/safety-context";
import { UserPromptBuilder } from "@/server/modules/analysis/logic/prompt-builder";

import { renderAnalysisArchitectSystem } from "./prompts/architect/generated";
import { renderAnalysisCodeDocSystem } from "./prompts/code-doc/generated";
import { analysisCodeFixerSystem } from "./prompts/code-fixer/generated";
import { analysisMapperSystem } from "./prompts/mapper/generated";
import { renderAnalysisReviewPrSystem } from "./prompts/review/pr/generated";
import { renderAnalysisReviewSingleFileSystem } from "./prompts/review/single-file/generated";
import { analysisSentinelSystem } from "./prompts/sentinel/generated";
import { renderAnalysisWriterApiSystem } from "./prompts/writers/api/generated";
import { renderAnalysisWriterArchitectureSystem } from "./prompts/writers/architecture/generated";
import { renderAnalysisWriterChangelogSystem } from "./prompts/writers/changelog/generated";
import { renderAnalysisWriterContributingSystem } from "./prompts/writers/contributing/generated";
import { renderAnalysisWriterReadmeSystem } from "./prompts/writers/readme/generated";

const safety = new SafetyContext("strict");

export function buildSentinelSystemPrompt(): string {
  return analysisSentinelSystem.template;
}

export function buildSentinelUserPrompt(instructions: string): string {
  return new UserPromptBuilder()
    .addHeading(3, "INPUT_TO_ANALYZE")
    .addRaw(`"${safety.sanitizeUserInput(instructions)}"`)
    .build();
}

export function buildMapperSystemPrompt(): string {
  return analysisMapperSystem.template;
}

export function buildMapperUserPrompt(skeletonJson: string): string {
  return new UserPromptBuilder()
    .addHeading(1, "INPUT — STRUCTURED_REPOSITORY_SKELETON")
    .addRaw(
      dedent`
      Below is the structured data of the repository. It includes file paths, dependency metrics,
      and code previews. Use this as your primary evidence for mapping.
    `,
    )
    .addXmlSection("structured_skeleton", skeletonJson)
    .build();
}

export function buildAnalysisSystemPrompt(targetLanguage: string = "English"): string {
  return renderAnalysisArchitectSystem({ targetLanguage });
}

export function buildAnalysisUserPrompt(
  architectDigestJson: string,
  codeSnippetXml: string,
  instructions: string,
  sentinelStatus: "SAFE" | "UNSAFE",
): string {
  return new UserPromptBuilder()
    .addHeading(1, "INPUT DATA")
    .addXmlSection("architect_digest", architectDigestJson)
    .addXmlSection("user_instructions", instructions, { status: sentinelStatus })
    .addRaw(codeSnippetXml)
    .build();
}

export function buildApiWriterSystemPrompt(targetLanguage: string = "English"): string {
  return renderAnalysisWriterApiSystem({ targetLanguage });
}

export function buildApiWriterUserPrompt(
  apiReferenceSectionJson: string,
  engineeringDossierJson: string,
  apiFilesContext: string,
  allowedPathsJson: string,
): string {
  return new UserPromptBuilder()
    .addHeading(1, "INPUT")
    .addXmlSection("allowed_repository_paths", allowedPathsJson)
    .addXmlSection("api_reference_section", apiReferenceSectionJson)
    .addXmlSection("engineering_dossier", engineeringDossierJson)
    .addXmlSection("api_context", apiFilesContext)
    .build();
}

export function buildReadmeWriterSystemPrompt(targetLanguage: string = "English"): string {
  return renderAnalysisWriterReadmeSystem({ targetLanguage });
}

export function buildReadmeWriterUserPrompt(
  readmeSectionsJson: string,
  engineeringDossierJson: string,
  supportingContext: string,
  allowedPathsJson: string,
): string {
  return new UserPromptBuilder()
    .addHeading(1, "INPUT ANALYSIS")
    .addXmlSection("primary_readme_sections", readmeSectionsJson)
    .addHeading(3, "Allowed repository paths (only cite these)")
    .addXmlSection("allowed_repository_paths", allowedPathsJson)
    .addXmlSection("engineering_dossier", engineeringDossierJson)
    .addHeading(3, "Configs")
    .addXmlSection("supporting_context", supportingContext)
    .build();
}

export function buildContributingWriterSystemPrompt(targetLanguage: string = "English"): string {
  return renderAnalysisWriterContributingSystem({ targetLanguage });
}

export function buildContributingWriterUserPrompt(
  analysisJson: string,
  engineeringDossierJson: string,
  configFilesContext: string,
  allowedPathsJson: string,
): string {
  return new UserPromptBuilder()
    .addHeading(1, "CONTEXT")
    .addRaw(`Analysis: ${safety.prepareJsonForPrompt(JSON.parse(analysisJson))}`)
    .addXmlSection("engineering_dossier", engineeringDossierJson)
    .addRaw(`Configs: ${configFilesContext}`)
    .addHeading(3, "Allowed repository paths")
    .addXmlSection("allowed_repository_paths", allowedPathsJson)
    .build();
}

export function buildChangelogWriterSystemPrompt(targetLanguage: string = "English"): string {
  return renderAnalysisWriterChangelogSystem({ targetLanguage });
}

export function buildChangelogWriterUserPrompt(params: {
  analysisDeltaJson: string;
  commitsJson: string;
  pullRequestsJson: string;
}): string {
  const builder = new UserPromptBuilder().addHeading(1, "INPUT CONTEXT");

  return builder
    .addXmlSection("git_commits", params.commitsJson)
    .addXmlSection("pull_requests", params.pullRequestsJson)
    .addXmlSection("static_analysis_delta", params.analysisDeltaJson)
    .build();
}

export function buildCodeDocSystemPrompt(targetLanguage: string = "English"): string {
  return renderAnalysisCodeDocSystem({ targetLanguage });
}

export function buildCodeDocUserPrompt(filePath: string, content: string): string {
  return new UserPromptBuilder()
    .addHeading(1, "TARGET FILE TO DOCUMENT")
    .addRaw(
      "Analyze the original source code below. Return the structured edits required by the schema:",
    )
    .addXmlSection("file", content, { path: escape(filePath) })
    .build();
}

export function buildArchitectureWriterSystemPrompt(targetLanguage: string = "English"): string {
  return renderAnalysisWriterArchitectureSystem({ targetLanguage });
}

export function buildArchitectureWriterUserPrompt(
  architectureSectionJson: string,
  risksSectionJson: string,
  onboardingSectionJson: string,
  moduleDependencyContextJson: string,
  engineeringDossierJson: string,
  architectureContext: string,
  allowedPathsJson: string,
): string {
  return new UserPromptBuilder()
    .addHeading(1, "INPUT DATA")
    .addXmlSection("allowed_repository_paths", allowedPathsJson)
    .addXmlSection("architecture_section", architectureSectionJson)
    .addXmlSection("risks_section", risksSectionJson)
    .addXmlSection("onboarding_section", onboardingSectionJson)
    .addXmlSection("module_dependency_context", moduleDependencyContextJson)
    .addXmlSection("engineering_dossier", engineeringDossierJson)
    .addXmlSection("architecture_context", architectureContext)
    .build();
}

export function buildSingleFileAnalysisPrompt(language: string = "English"): string {
  return renderAnalysisReviewSingleFileSystem({ targetLanguage: language });
}

export function buildPrReviewSystemPrompt(targetLanguage: string = "English"): string {
  return renderAnalysisReviewPrSystem({ targetLanguage });
}

export function buildPrReviewUserPrompt(params: {
  diffPayload: string;
  projectOverviewJson: string;
}): string {
  return new UserPromptBuilder()
    .addHeading(1, "PROJECT ARCHITECTURAL BLUEPRINT")
    .addRaw(
      dedent`
      Below is the high-level design of the repository. Use this to understand the architectural patterns,
      database models, and constraints before reviewing the code changes.
    `,
    )
    .addXmlSection("project_blueprint", params.projectOverviewJson)
    .addHeading(1, "PULL REQUEST DIFF TO REVIEW")
    .addRaw("Analyze the changed files and the raw unified diff chunks below:")
    .addXmlSection("pr_diff", params.diffPayload)
    .build();
}

type FindingInputForPrompt = {
  file: string;
  line: number;
  suggestion?: string;
  type: string;
};

export function buildCodeFixerSystemPrompt(_targetLanguage: string = "English"): string {
  return analysisCodeFixerSystem.template;
}

export function buildCodeFixerUserPrompt(
  findings: FindingInputForPrompt[],
  fileContents: Record<string, string>,
): string {
  const builder = new UserPromptBuilder()
    .addHeading(1, "INPUT CONTEXT FOR AUTOMATED REFACTORING")
    .addRaw(
      "Below are the findings detected during static analysis and the original file contents. Use them to generate the fixes.",
    );

  const findingsXml = findings
    .map(
      (f, i) => dedent`
      <finding id="${i + 1}" file="${escape(f.file)}" line="${f.line}" type="${escape(f.type)}">
        <suggestion>${escape(f.suggestion ?? "Apply idiomatic refactoring.")}</suggestion>
      </finding>
    `,
    )
    .join("\n");
  builder.addXmlSection("findings_to_fix", findingsXml);

  const filesXml = Object.entries(fileContents)
    .map(([path, content]) => wrapUntrusted("untrusted_file_to_fix", content, { path }))
    .join("\n");
  builder.addRaw(`<file_contents>\n${filesXml}\n</file_contents>`);

  return builder.build();
}

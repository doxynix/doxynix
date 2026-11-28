// Semgrep rule fixtures for dxnx-analytics-no-pii. `ruleid` lines must match, `ok` lines must not.
declare const trackServerEvent: (
  name: string,
  props: Record<string, unknown>,
  userId: string,
) => void;
declare const userId: string;
declare const error: unknown;
declare const errorMessage: string;
declare const currentSha: string;
declare const filePath: string;
declare const stackTrace: string;
declare const repoName: string;
declare const content: string;
declare const diff: string;
declare const owner: string;
declare const path: string;

// ruleid: dxnx-analytics-no-pii
trackServerEvent("camel_error_shorthand", { errorMessage }, userId);
// ruleid: dxnx-analytics-no-pii
trackServerEvent("snake_error_message", { error_message: errorMessage }, userId);
// ruleid: dxnx-analytics-no-pii
trackServerEvent("snake_error_msg", { error_msg: errorMessage }, userId);
// ruleid: dxnx-analytics-no-pii
trackServerEvent("error_value", { detail: errorMessage }, userId);
// ruleid: dxnx-analytics-no-pii
trackServerEvent("camel_sha_shorthand", { currentSha }, userId);
// ruleid: dxnx-analytics-no-pii
trackServerEvent("snake_sha", { current_sha: currentSha }, userId);
// ruleid: dxnx-analytics-no-pii
trackServerEvent("camel_path_shorthand", { filePath }, userId);
// ruleid: dxnx-analytics-no-pii
trackServerEvent("snake_path", { file_path: filePath }, userId);
// ruleid: dxnx-analytics-no-pii
trackServerEvent("camel_stack", { stack: stackTrace }, userId);
// ruleid: dxnx-analytics-no-pii
trackServerEvent("snake_stack", { stack_trace: stackTrace }, userId);
// ruleid: dxnx-analytics-no-pii
trackServerEvent("snake_clone_path", { temp_clone_path: path }, userId);
// ruleid: dxnx-analytics-no-pii
trackServerEvent("clone_path", { clone_path: path }, userId);
// ruleid: dxnx-analytics-no-pii
trackServerEvent("trace", { trace: stackTrace }, userId);
// ruleid: dxnx-analytics-no-pii
trackServerEvent("camel_repo", { repoName }, userId);
// ruleid: dxnx-analytics-no-pii
trackServerEvent("snake_repo", { repo_name: repoName }, userId);
// ruleid: dxnx-analytics-no-pii
trackServerEvent("owner", { owner }, userId);
// ruleid: dxnx-analytics-no-pii
trackServerEvent("content", { content }, userId);
// ruleid: dxnx-analytics-no-pii
trackServerEvent("diff", { diff }, userId);
// ruleid: dxnx-analytics-no-pii
trackServerEvent("path", { path }, userId);

// ok: dxnx-analytics-no-pii
trackServerEvent("aggregate", { duration_ms: 1, findings_count: 2 }, userId);
// ok: dxnx-analytics-no-pii
trackServerEvent("boolean", { is_unexpected: !(error instanceof Error) }, userId);
// ok: dxnx-analytics-no-pii
trackServerEvent("reason", { reason: "sha_match" }, userId);
// ok: dxnx-analytics-no-pii
trackServerEvent("ids", { analysis_id: "a", repo_id: "r", fix_id: "f" }, userId);
// ok: dxnx-analytics-no-pii
trackServerEvent(
  "counts",
  { selected_files_count: 1, language: "en", source: "task", stage: "run" },
  userId,
);

export type ToolEffect = "destructive" | "read" | "write";
export type ToolExposure = "expose" | "hide";
export type ToolApproval = "always" | "never" | "policy";

// Key management is not listed here; it lives in admin.tools.ts and never enters this registry.
export const AGENT_TOOL_METADATA = {
  applyFix: { approval: "always", effect: "write", mcp: "hide" },
  clearReadNotifications: { approval: "never", effect: "write", mcp: "hide" },
  clearStaging: { approval: "never", effect: "write", mcp: "hide" },
  createFix: { approval: "always", effect: "write", mcp: "hide" },
  deleteRepository: { approval: "always", effect: "destructive", mcp: "hide" },
  documentFile: { approval: "always", effect: "write", mcp: "hide" },
  getAnalysisComments: { approval: "never", effect: "read", mcp: "expose" },
  getBranches: { approval: "never", effect: "read", mcp: "expose" },
  getFileActionResult: { approval: "never", effect: "read", mcp: "expose" },
  getFileContent: { approval: "never", effect: "read", mcp: "expose" },
  getGeneratedFixDetails: { approval: "never", effect: "read", mcp: "expose" },
  getLatestAnalysis: { approval: "never", effect: "read", mcp: "expose" },
  getNotificationStats: { approval: "never", effect: "read", mcp: "expose" },
  getRepoAnalytics: { approval: "never", effect: "read", mcp: "expose" },
  getRepoFiles: { approval: "never", effect: "read", mcp: "expose" },
  getStagedFiles: { approval: "never", effect: "read", mcp: "expose" },
  listNotifications: { approval: "never", effect: "read", mcp: "expose" },
  listRepositories: { approval: "never", effect: "read", mcp: "expose" },
  listUnimportedGithubRepos: { approval: "never", effect: "read", mcp: "expose" },
  markAllNotificationsAsRead: { approval: "never", effect: "write", mcp: "hide" },
  markNotificationAsRead: { approval: "never", effect: "write", mcp: "hide" },
  openPullRequest: { approval: "always", effect: "write", mcp: "hide" },
  pinAuditToDocuments: { approval: "never", effect: "write", mcp: "hide" },
  quickFileAudit: { approval: "always", effect: "write", mcp: "hide" },
  readRepositoryDoc: { approval: "never", effect: "read", mcp: "expose" },
  registerRepository: { approval: "always", effect: "write", mcp: "hide" },
  searchWorkspace: { approval: "never", effect: "read", mcp: "expose" },
  stageFile: { approval: "always", effect: "write", mcp: "hide" },
  stageGeneratedFix: { approval: "always", effect: "write", mcp: "hide" },
  triggerRepositoryAnalysis: { approval: "always", effect: "write", mcp: "hide" },
  unstageFile: { approval: "never", effect: "write", mcp: "hide" },
  updateUserProfile: { approval: "never", effect: "write", mcp: "hide" },
} as const satisfies Record<
  string,
  { approval: ToolApproval; effect: ToolEffect; mcp: ToolExposure }
>;

// Every non-read tool is withheld from MCP: without an interactive chat nothing can confirm a write.
export const MUTATION_TOOLS = Object.entries(AGENT_TOOL_METADATA)
  .filter(([, meta]) => meta.effect !== "read")
  .map(([name]) => name);

// High-risk writes the chat UI confirms: destructive, publishing or token-costing.
export const APPROVAL_TOOLS = Object.entries(AGENT_TOOL_METADATA)
  .filter(([, meta]) => meta.approval === "always")
  .map(([name]) => name);

export const MCP_TOOLS = Object.entries(AGENT_TOOL_METADATA)
  .filter(([, meta]) => meta.mcp === "expose")
  .map(([name]) => name);

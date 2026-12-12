export type PendingAction = "audit" | "document" | null;

type AuditPanelInput = {
  isAuditDismissed: boolean;
  isAuditLoaded: boolean;
  pending: PendingAction;
};

export const isBusy = (pending: PendingAction) => pending !== null;

export type FileActionOutcome = { jobId: null; reason: string } | { jobId: string };

export const getFileActionSkipReason = (result: FileActionOutcome): null | string =>
  result.jobId == null ? result.reason : null;

export const shouldShowAuditPanel = ({
  isAuditDismissed,
  isAuditLoaded,
  pending,
}: AuditPanelInput) => !isAuditDismissed && (pending === "audit" || isAuditLoaded);

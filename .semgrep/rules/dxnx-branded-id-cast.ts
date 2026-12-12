// Semgrep fixture for dxnx-branded-id-cast. `ruleid` lines must match, `ok` lines must not.
import type { RepoId, UserId, WorkspaceId } from "../../packages/shared/src/types/brand";

declare const plain: string;
declare const userId: UserId;
declare const workspaceId: WorkspaceId;
declare function takesRepo(value: RepoId): void;
declare function takesString(value: string): void;
declare function takesUser(value: UserId): void;
declare function takesWorkspace(value: WorkspaceId): void;

// ruleid: dxnx-branded-id-cast
takesUser(plain as UserId);
// ruleid: dxnx-branded-id-cast
takesWorkspace(plain as WorkspaceId);
// ruleid: dxnx-branded-id-cast
takesRepo(plain as RepoId);

// ok: dxnx-branded-id-cast
takesUser(userId);
// ok: dxnx-branded-id-cast
takesWorkspace(workspaceId);
// ok: dxnx-branded-id-cast
takesString(workspaceId);

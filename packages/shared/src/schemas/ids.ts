import * as z from "zod";

import type { ApiKeyId, NotificationId, RepoId, UserId, WorkspaceId } from "../types/brand";

// Input is a validated uuid string; output is the branded id the services accept. Call sites pass a
// plain string and never cast.
export const UserIdSchema = z.uuid().transform((value) => value as UserId);
export const WorkspaceIdSchema = z.uuid().transform((value) => value as WorkspaceId);
export const RepoIdSchema = z.uuid().transform((value) => value as RepoId);
export const ApiKeyIdSchema = z.uuid().transform((value) => value as ApiKeyId);
export const NotificationIdSchema = z.uuid().transform((value) => value as NotificationId);

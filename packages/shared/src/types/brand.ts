declare const brand: unique symbol;

/**
 * `T` tagged with a compile-time identity. A `UserId` is still a `string` at every boundary (Prisma,
 * HTTP, Redis), but the compiler refuses to mix it with a `WorkspaceId`.
 */
export type Brand<T, B extends string> = T & { readonly [brand]: B };

export type ApiKeyId = Brand<string, "ApiKeyId">;
export type NotificationId = Brand<string, "NotificationId">;
export type RepoId = Brand<string, "RepoId">;
export type UserId = Brand<string, "UserId">;
export type WorkspaceId = Brand<string, "WorkspaceId">;

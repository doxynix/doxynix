import type { NextRequest } from "next/server";
import type { UserId } from "@doxynix/shared";

import { auth } from "@/server/core/auth";
import { verifyAndUseApiKey } from "@/server/core/auth/verify-api-key";
import { buildRequestStore, requestContext } from "@/server/utils/request-context";

import { prisma } from "../db";
import { redisClient } from "../redis";

type Props = {
  req: NextRequest;
};

export async function createContext({ req }: Props) {
  let store = requestContext.getStore();

  store ??= buildRequestStore({
    method: req.method,
    path: req.nextUrl.pathname,
    req,
  });

  let sessionContext: NonNullable<typeof auth.$Infer.Session> | null = null;
  let apiKeyScopes: string[] | undefined;
  let apiKeyWorkspaceId: string | undefined;

  const authHeader = req.headers.get("authorization");
  if (typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
    const token = authHeader.split(" ")[1];

    if (token != null) {
      const keyRecord = await verifyAndUseApiKey(token);

      if (keyRecord != null) {
        apiKeyScopes = keyRecord.scopes;
        apiKeyWorkspaceId = keyRecord.workspaceId;
        const now = new Date();
        sessionContext = {
          session: {
            createdAt: now,
            expiresAt: new Date(Date.now() + 1000 * 60 * 60 * 24),
            id: "api-key",
            // better-auth requires `token` and both timestamps; an API key has no real session row, so these are synthetic but well-formed.
            token: "api-key",
            updatedAt: now,
            userId: keyRecord.user.id,
          },
          user: {
            banned: keyRecord.user.banned,
            createdAt: keyRecord.user.createdAt,
            // `email`/`name`/`image` are nullable columns but better-auth types them as `string`; these are the same fallbacks as the task runner's synthetic session in `core/trpc/server.ts`.
            email: keyRecord.user.email ?? "",
            emailVerified: keyRecord.user.emailVerified,
            id: keyRecord.user.id,
            image: keyRecord.user.image ?? "",
            name: keyRecord.user.name ?? "User",
            role: keyRecord.user.role,
            twoFactorEnabled: keyRecord.user.twoFactorEnabled,
            updatedAt: keyRecord.user.updatedAt,
          },
        };
      }
    }
  }

  sessionContext ??= await auth.api.getSession({
    headers: req.headers,
  });

  if (sessionContext?.user != null) {
    store.apiKeyScopes = apiKeyScopes;
    store.userId = sessionContext.user.id;
    store.userRole = sessionContext.user.role;
  }

  return {
    ...(apiKeyScopes != null && { apiKeyScopes }),
    ...(apiKeyWorkspaceId != null && { apiKeyWorkspaceId }),
    prisma,
    redis: redisClient,
    req,
    requestInfo: store,
    session:
      sessionContext == null
        ? sessionContext
        : {
            ...sessionContext,
            user: { ...sessionContext.user, id: sessionContext.user.id as UserId },
          },
  };
}

export type Context = Awaited<ReturnType<typeof createContext>>;

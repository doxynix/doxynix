// Caller context for router wiring tests. Every field is a distinct sentinel so a swap between
// two same-typed positional arguments (`userId` vs `workspaceId`, `id` vs `actorId`) shows up.
export const ACTOR_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a01";
export const TARGET_USER_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a02";
export const WORKSPACE_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a03";
export const REPO_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a04";
export const ANALYSIS_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a05";
export const SESSION_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a06";
export const FIX_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a07";
export const PR_ANALYSIS_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a08";
export const CURSOR_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a09";
export const NOTIFICATION_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a0a";

type WiringContextOptions = {
  prisma: Record<string, unknown>;
  redis?: Record<string, unknown>;
  role?: "ADMIN" | "USER";
  sessionId?: string;
  twoFactorEnabled?: boolean;
};

export function wiringContext(options: WiringContextOptions) {
  return {
    db: options.prisma,
    prisma: options.prisma,
    redis: options.redis ?? {},
    req: new Request("https://doxynix.test/api/trpc"),
    requestInfo: { requestId: "req-wiring" },
    session: {
      session: { id: options.sessionId ?? SESSION_ID },
      user: {
        banned: false,
        id: ACTOR_ID,
        name: "Actor",
        role: options.role ?? "USER",
        twoFactorEnabled: options.twoFactorEnabled ?? false,
      },
    },
  };
}

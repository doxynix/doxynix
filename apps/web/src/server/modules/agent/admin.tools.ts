import { ApiKeyScopeSchema, collectCursorPages, MAX_PAGE_SIZE } from "@doxynix/shared";
import { tool } from "ai";
import * as z from "zod";

import { api } from "@/server/core/trpc/server";

export const getAdminAgentTools = () => ({
  createApiKey: tool({
    description: "Generate a new secure API key for the user's account. Admin-only.",
    execute: async ({ description, name, scopes }) => {
      const trpc = await api();
      return trpc.apikey.create({ description, name, scopes });
    },
    inputSchema: z.object({
      description: z.string().optional().describe("Optional description of the key's purpose"),
      name: z.string().min(1).describe("Friendly name for the key (e.g., 'CI-CD-key')"),
      scopes: z
        .array(ApiKeyScopeSchema)
        .min(1)
        .describe(
          "Permissions for the key: CLI for tRPC/CLI access, MCP for MCP tools, FULL for both",
        ),
    }),
  }),

  listApiKeys: tool({
    description:
      "List workspace API keys, including archived keys, with names, prefixes, and UUIDs. Admin-only.",
    execute: async () => {
      const trpc = await api();
      const [active, archived] = await Promise.all([
        collectCursorPages((cursor) => trpc.apikey.list({ cursor, limit: MAX_PAGE_SIZE })),
        collectCursorPages((cursor) => trpc.apikey.listArchived({ cursor, limit: MAX_PAGE_SIZE })),
      ]);

      return { active, archived };
    },
    inputSchema: z.object({}),
  }),

  revokeApiKey: tool({
    description: "Permanently revoke an API key by UUID or friendly name. Admin-only.",
    execute: async ({ keyIdentifier }) => {
      const trpc = await api();
      const isUuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(keyIdentifier);

      if (isUuid) {
        return trpc.apikey.revoke({ id: keyIdentifier });
      }

      const activeKeys = await collectCursorPages((cursor) =>
        trpc.apikey.list({ cursor, limit: MAX_PAGE_SIZE }),
      );
      const foundKey = activeKeys.find(
        (key) => key.name.toLowerCase() === keyIdentifier.toLowerCase(),
      );

      if (foundKey == null) {
        return { error: `No active API key found with name "${keyIdentifier}".`, success: false };
      }

      return trpc.apikey.revoke({ id: foundKey.id });
    },
    inputSchema: z.object({
      keyIdentifier: z
        .string()
        .describe("The UUID or the friendly name (e.g., 'CI-CD-key') of the API key to revoke"),
    }),
  }),

  updateApiKey: tool({
    description: "Update the name or description of an existing API key. Admin-only.",
    execute: async ({ description, id, name }) => {
      const trpc = await api();
      return trpc.apikey.update({ description, id, name });
    },
    inputSchema: z.object({
      description: z.string().max(1000).optional().describe("The new description for the key"),
      id: z.uuid().describe("The unique public UUID of the key"),
      name: z.string().min(1).max(50).describe("The new name for the key"),
    }),
  }),
});

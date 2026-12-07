import type { ChatMessage } from "@prisma/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { appLogger } from "@/server/core/app-logger";

import { agentMapper } from "./agent.mapper";

const UUID_A = "018f0000-0000-7000-8000-0000000000a1";

function makeMessage(overrides?: Partial<ChatMessage>): ChatMessage {
  return {
    createdAt: new Date("2026-03-01T12:00:00Z"),
    id: UUID_A,
    parts: JSON.stringify([{ text: "hello", type: "text" }]),
    role: "user",
    sessionId: "018f0000-0000-7000-8000-0000000000bb",
    ...overrides,
  };
}

describe("agentMapper.toSessionMessage", () => {
  it("projects only the four wire fields and deserialises parts", () => {
    const result = agentMapper.toSessionMessage(makeMessage());

    expect(result).toStrictEqual({
      createdAt: new Date("2026-03-01T12:00:00Z"),
      id: UUID_A,
      parts: [{ text: "hello", type: "text" }],
      role: "user",
    });
    expect(Object.keys(result).sort()).toStrictEqual(["createdAt", "id", "parts", "role"]);
  });

  it("keeps the assistant role and an empty parts array", () => {
    expect(
      agentMapper.toSessionMessage(makeMessage({ parts: "[]", role: "assistant" })),
    ).toStrictEqual({
      createdAt: new Date("2026-03-01T12:00:00Z"),
      id: UUID_A,
      parts: [],
      role: "assistant",
    });
  });

  it("logs and yields empty parts instead of throwing on unparseable parts", () => {
    const mapped = agentMapper.toSessionMessage(makeMessage({ parts: "{not json" }));

    expect(mapped.parts).toEqual([]);
    expect(mapped.id).toBe(UUID_A);
  });

  it("yields empty parts when the parsed payload is not an array", () => {
    expect(
      agentMapper.toSessionMessage(makeMessage({ parts: JSON.stringify({ text: "hello" }) })),
    ).toStrictEqual({
      createdAt: new Date("2026-03-01T12:00:00Z"),
      id: UUID_A,
      parts: [],
      role: "user",
    });
  });

  describe("when parsing throws a value that is not an Error", () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("logs the stringified value instead of reading a message property", () => {
      const warn = vi.spyOn(appLogger, "warn").mockImplementation(() => {});
      const failure = { toString: () => "disk failure" };
      const badParts = {
        toString(): never {
          throw failure;
        },
      } as unknown as string;

      const mapped = agentMapper.toSessionMessage(makeMessage({ parts: badParts }));

      expect(mapped.parts).toEqual([]);
      expect(warn).toHaveBeenCalledWith({
        error: "disk failure",
        id: UUID_A,
        msg: "Unparseable chat message parts",
      });
    });
  });
});

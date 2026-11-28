import { Redis } from "@upstash/redis";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { type MemoryRedisHandle, startMemoryRedis } from "./memory-redis";

describe("memory redis", () => {
  let handle: MemoryRedisHandle;
  let redis: Redis;

  beforeAll(async () => {
    handle = await startMemoryRedis(18_778);
    redis = new Redis({ token: "memory-redis-token", url: handle.url });
  });

  afterAll(async () => {
    await handle.close();
  });

  it("stores hash fields", async () => {
    await redis.hset("hash:basic", { alpha: "1", beta: "2" });
    await expect(redis.hlen("hash:basic")).resolves.toBe(2);
  });

  it("expires a hash and reports its ttl", async () => {
    await redis.hset("hash:ttl", { alpha: "1" });
    await expect(redis.expire("hash:ttl", 2)).resolves.toBe(1);
    const ttl = await redis.ttl("hash:ttl");
    expect(ttl).toBeGreaterThanOrEqual(1);
    expect(ttl).toBeLessThanOrEqual(2);
  });

  it("reports -2 for a missing key and -1 for a key without expiry", async () => {
    await expect(redis.ttl("hash:missing")).resolves.toBe(-2);

    await redis.hset("hash:persistent", { alpha: "1" });
    await expect(redis.ttl("hash:persistent")).resolves.toBe(-1);
  });

  it("deletes a hash when the ttl is not positive", async () => {
    await redis.hset("hash:dropped", { alpha: "1" });
    // `Redis.expire` filters falsy args, so a literal 0 goes out as `EXPIRE key`; posting the raw
    // command keeps the zero case honest, and a negative ttl covers the same branch via the client.
    const response = await fetch(handle.url, {
      body: JSON.stringify(["EXPIRE", "hash:dropped", 0]),
      method: "POST",
    });

    await expect(response.json()).resolves.toEqual({ result: 1 });
    await expect(redis.hlen("hash:dropped")).resolves.toBe(0);
    await expect(redis.ttl("hash:dropped")).resolves.toBe(-2);

    await redis.hset("hash:negative", { alpha: "1" });
    await expect(redis.expire("hash:negative", -1)).resolves.toBe(1);
    await expect(redis.hlen("hash:negative")).resolves.toBe(0);
  });

  it("keeps string expiry working", async () => {
    await redis.set("string:ex", "value", { ex: 60 });
    const ttl = await redis.ttl("string:ex");
    expect(ttl).toBeGreaterThanOrEqual(59);
    expect(ttl).toBeLessThanOrEqual(60);
  });

  it("hides an expired hash from hgetall", async () => {
    await redis.hset("hash:elapsed", { alpha: "1" });
    await expect(redis.expire("hash:elapsed", 1)).resolves.toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 1100));

    await expect(redis.hgetall("hash:elapsed")).resolves.toBeNull();
    await expect(redis.ttl("hash:elapsed")).resolves.toBe(-2);
  });

  it("reads hash fields back as an object", async () => {
    await redis.hset("hash:read", { alpha: "a", beta: "b" });

    await expect(redis.hgetall("hash:read")).resolves.toEqual({ alpha: "a", beta: "b" });
  });

  it("replaces a same-named string when a hash is written over it", async () => {
    await redis.set("key:collision", "value");
    await redis.hset("key:collision", { alpha: "1" });

    await expect(redis.del("key:collision")).resolves.toBe(1);
    await expect(redis.hlen("key:collision")).resolves.toBe(0);
    await expect(redis.ttl("key:collision")).resolves.toBe(-2);
  });
});

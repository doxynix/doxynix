import { randomBytes } from "node:crypto";

import { MEMORY_REDIS_PORT } from "./memory-redis";

if (typeof window !== "undefined" && typeof window.matchMedia !== "function") {
  window.matchMedia = (query: string) =>
    ({
      addEventListener: () => undefined,
      dispatchEvent: () => false,
      matches: false,
      media: query,
      onchange: null,
      removeEventListener: () => undefined,
    }) as unknown as MediaQueryList;
}

const scheme = "k1";
const cipher = "aesgcm256";
const key = randomBytes(32).toString("base64url");

process.env.PRISMA_FIELD_ENCRYPTION_KEY = `${scheme}.${cipher}.${key}`;
// Same override as global-setup: a worker may start with the inherited URL rather than that one.
if (process.env.TEST_REAL_REDIS !== "1") {
  process.env.UPSTASH_REDIS_REST_URL = `http://127.0.0.1:${MEMORY_REDIS_PORT}`;
}
process.env.UPSTASH_REDIS_REST_TOKEN ??= "memory-redis-token";
process.env.STRIPE_API_KEY ??= "sk_test_placeholder";
process.env.STRIPE_WEBHOOK_SECRET ??= "whsec_placeholder";
process.env.STRIPE_PRICE_PRO_MONTHLY_USD ??= "price_placeholder_pro_monthly_usd";
process.env.STRIPE_LIVEMODE ??= "false";
process.env.STRIPE_TAX_REQUIRED_JURISDICTIONS ??= "";
process.env.NEXT_PUBLIC_APP_URL ??= "http://localhost:3000";
process.env.ABLY_API_KEY ??= "local.test:abcdefghijklmnopqrstuvwxyz012345";
process.env.LOG_SALT_SECRET ??= "test-log-salt-secret";
process.env.API_KEY_CHECKSUM_SECRET ??= "test-api-key-checksum-secret";
process.env.API_KEY_PEPPER ??= "test-api-key-pepper";
process.env.RESEND_API_KEY ??= "test-resend-key";

import * as Crypto from "expo-crypto";

// Hermes may not expose Web Crypto; the shared packages use crypto.randomUUID / getRandomValues.
const g = globalThis as unknown as { crypto?: Partial<Crypto> & Record<string, unknown> };
if (!g.crypto) g.crypto = {};
if (typeof g.crypto.getRandomValues !== "function") g.crypto.getRandomValues = Crypto.getRandomValues as never;
if (typeof g.crypto.randomUUID !== "function") g.crypto.randomUUID = Crypto.randomUUID as never;

import { generateKeyPairSync, verify as nodeVerify } from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifyDiscordSignature } from "../src/discord/verify";
import { createGitHubAppJwt } from "../src/github/auth";
import worker from "../src/index";
import type { Env } from "../src/types";

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

describe("cryptographic verification (Ed25519 & GitHub App RS256)", () => {
  it("verifies real Ed25519 Discord signatures and rejects tampered payloads", async () => {
    const pair = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, [
      "sign",
      "verify",
    ])) as CryptoKeyPair;
    const pubRaw = new Uint8Array(
      (await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer,
    );
    const pubHex = bytesToHex(pubRaw);

    const ts = "1700000000";
    const body = JSON.stringify({ type: 1 });
    const sigBuf = await crypto.subtle.sign(
      "Ed25519",
      pair.privateKey,
      new TextEncoder().encode(ts + body),
    );
    const sigHex = bytesToHex(new Uint8Array(sigBuf));

    expect(await verifyDiscordSignature(pubHex, sigHex, ts, body)).toBe(true);
    expect(await verifyDiscordSignature(pubHex, sigHex, ts, '{"type":2}')).toBe(false);
    expect(await verifyDiscordSignature(pubHex, "00".repeat(64), ts, body)).toBe(false);

    // End-to-end check on worker.fetch for /interactions and /health
    const env = { DISCORD_PUBLIC_KEY: pubHex } as Env;
    const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;

    const health = await worker.fetch(new Request("https://bot.test/health"), env, ctx);
    expect(health.status).toBe(200);

    const pongResp = await worker.fetch(
      new Request("https://bot.test/interactions", {
        method: "POST",
        headers: {
          "X-Signature-Ed25519": sigHex,
          "X-Signature-Timestamp": ts,
        },
        body,
      }),
      env,
      ctx,
    );
    expect(pongResp.status).toBe(200);
    expect(await pongResp.json()).toEqual({ type: 1 });

    const unauthorized = await worker.fetch(
      new Request("https://bot.test/interactions", { method: "POST", body }),
      env,
      ctx,
    );
    expect(unauthorized.status).toBe(401);
  });

  it("signs valid RS256 GitHub App JWTs from both PKCS#1 and PKCS#8 RSA keys", async () => {
    const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const pkcs1Pem = privateKey.export({ type: "pkcs1", format: "pem" }).toString();
    const pkcs8Pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    expect(pkcs1Pem).toContain("BEGIN RSA PRIVATE KEY");
    expect(pkcs8Pem).toContain("BEGIN PRIVATE KEY");

    for (const pem of [pkcs1Pem, pkcs8Pem]) {
      const jwt = await createGitHubAppJwt("123456", pem);
      const parts = jwt.split(".");
      expect(parts).toHaveLength(3);
      const signingInput = `${parts[0]}.${parts[1]}`;
      const sigBytes = Buffer.from(parts[2]!, "base64url");
      const ok = nodeVerify("RSA-SHA256", Buffer.from(signingInput), publicKey, sigBytes);
      expect(ok).toBe(true);
    }
  });
});

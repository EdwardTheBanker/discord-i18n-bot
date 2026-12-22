import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearMemoryCache,
  enqueueApprovedSuggestion,
  getApprovedQueueIds,
  getCatalog,
  getShoutoutQueue,
  getSuggestion,
  getTranslatorStats,
  putSuggestion,
} from "../src/catalog/store";
import { handleInternalRequest, verifyHmacRequest } from "../src/internal/routes";
import type { Env, SuggestionRecord } from "../src/types";

class MemoryKv {
  private readonly store = new Map<string, string>();
  async get(key: string, type?: string): Promise<unknown> {
    const raw = this.store.get(key);
    if (raw === undefined) return null;
    return type === "json" ? JSON.parse(raw) : raw;
  }
  async put(key: string, value: string): Promise<void> {
    this.store.set(key, value);
  }
  async delete(key: string): Promise<void> {
    this.store.delete(key);
  }
}

async function signBody(secret: string, ts: string, rawBody: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${ts}.${rawBody}`));
  const hex = Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
  return `sha256=${hex}`;
}

function makeEnv(kv = new MemoryKv()): Env {
  return {
    I18N_KV: kv as unknown as KVNamespace,
    DISCORD_PUBLIC_KEY: "",
    DISCORD_APP_ID: "app",
    DISCORD_BOT_TOKEN: "bot-token",
    GITHUB_APP_ID: "1",
    GITHUB_APP_PRIVATE_KEY: "",
    GITHUB_INSTALLATION_ID: "1",
    CALLBACK_SECRET: "super-secret-hmac",
    GITHUB_REPO: "irori-app/irori",
    DISCORD_DEFAULT_CHANNEL_ID: "chan-translations",
  };
}

afterEach(() => {
  clearMemoryCache();
  vi.restoreAllMocks();
});

describe("internal HMAC routes", () => {
  it("verifies valid HMAC and rejects tampered or expired requests", async () => {
    const now = 1_700_000_000;
    const body = '{"ok":true}';
    const sig = await signBody("secret", String(now), body);

    expect(await verifyHmacRequest("secret", String(now), sig, body, now + 10)).toBe(true);
    expect(await verifyHmacRequest("secret", String(now), sig, '{"ok":false}', now + 10)).toBe(false);
    expect(await verifyHmacRequest("secret", String(now), sig, body, now + 301)).toBe(false);
  });

  it("syncs catalog bundles into KV via /internal/sync-catalog", async () => {
    const env = makeEnv();
    const payload = JSON.stringify({
      locale: "pt_BR",
      sha: "abc1234",
      generated_at: "2026-12-21T15:00:00Z",
      count: 1,
      entries: [
        {
          id: "0123456789ab",
          c: "ui",
          k: "ui.actions.add",
          ctx: "Actions",
          e: "Add an action…",
          v: "Adicionar uma ação…",
        },
      ],
    });
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = await signBody(env.CALLBACK_SECRET, ts, payload);
    const req = new Request("https://worker.test/internal/sync-catalog", {
      method: "POST",
      headers: { "X-Irori-Timestamp": ts, "X-Irori-Signature": sig },
      body: payload,
    });

    const resp = await handleInternalRequest(req, env, "/internal/sync-catalog");
    expect(resp.status).toBe(200);
    const cat = await getCatalog(env, "pt_BR");
    expect(cat?.bundle.count).toBe(1);
    expect(cat?.byId.get("0123456789ab")?.k).toBe("ui.actions.add");
  });

  it("updates suggestion record and edits Discord card on /internal/apply-result", async () => {
    const env = makeEnv();
    const record: SuggestionRecord = {
      id: "sug123",
      locale: "pt_BR",
      crate: "ui",
      key: "ui.actions.add",
      entryId: "0123456789ab",
      context: "Actions",
      en: "Add an action…",
      current: "Adicionar uma ação…",
      suggested: "Nova ação…",
      reason: "",
      authorId: "111",
      authorName: "alice",
      channelId: "chan-translations",
      messageId: "msg-999",
      status: "applying",
      reviewerId: "222",
      reviewerName: "edward",
      createdAt: "2026-12-21T15:00:00Z",
      updatedAt: "2026-12-21T15:00:00Z",
    };
    await putSuggestion(env, record);

    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      return new Response(null, { status: 204 });
    });

    const payload = JSON.stringify({
      suggestion_id: "sug123",
      locale: "pt_BR",
      status: "applied",
      pr_number: 55,
      pr_url: "https://github.com/irori-app/irori/pull/55",
      commit_sha: "deadbeef",
      error: null,
      run_url: "https://github.com/irori-app/irori/actions/runs/1",
    });
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = await signBody(env.CALLBACK_SECRET, ts, payload);
    const req = new Request("https://worker.test/internal/apply-result", {
      method: "POST",
      headers: { "X-Irori-Timestamp": ts, "X-Irori-Signature": sig },
      body: payload,
    });

    const resp = await handleInternalRequest(req, env, "/internal/apply-result");
    expect(resp.status).toBe(200);
    const updated = await getSuggestion(env, "sug123");
    expect(updated?.status).toBe("applied");
    expect(updated?.prNumber).toBe(55);
    expect(updated?.credited).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toContain("/channels/chan-translations/messages/msg-999");
    expect(init?.method).toBe("DELETE");
    expect((await getTranslatorStats(env))["111"]?.count).toBe(1);
    expect((await getShoutoutQueue(env)).totalCount).toBe(1);
  });

  it("posts merge notice with explicit user mentions only", async () => {
    const env = makeEnv();
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ id: "msg-1", channel_id: "chan-translations" }), {
        status: 200,
      }),
    );
    const payload = JSON.stringify({
      locale: "pt_BR",
      slug: "pt-br",
      count: 3,
      contributors: [{ id: "111", name: "alice" }],
      pr_number: 55,
      pr_url: "https://github.com/irori-app/irori/pull/55",
    });
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = await signBody(env.CALLBACK_SECRET, ts, payload);
    const req = new Request("https://worker.test/internal/pr-merged", {
      method: "POST",
      headers: { "X-Irori-Timestamp": ts, "X-Irori-Signature": sig },
      body: payload,
    });

    const resp = await handleInternalRequest(req, env, "/internal/pr-merged");
    expect(resp.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const sentBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(sentBody.allowed_mentions).toEqual({ parse: [], users: ["111"] });
    expect(sentBody.content).toContain("#55");
  });

  it("claims queued approved suggestions in batch and applies batch results to all cards", async () => {
    const env = makeEnv();
    for (const [id, key, val] of [
      ["s1", "game.menu.shortcuts", "Atalhos"],
      ["s2", "game.menu.rerun_setup", "Refazer configuração"],
    ] as const) {
      await putSuggestion(env, {
        id,
        locale: "pt_BR",
        crate: "feature-game",
        key,
        entryId: id + "entry",
        context: "Menu",
        en: key,
        current: key,
        suggested: val,
        reason: "",
        authorId: "111",
        authorName: "w2eye",
        channelId: "chan-translations",
        messageId: "msg-" + id,
        status: "applying",
        reviewerId: "222",
        reviewerName: "edward",
        createdAt: "2026-12-21T20:00:00Z",
        updatedAt: "2026-12-21T20:00:00Z",
      });
      await enqueueApprovedSuggestion(env, "pt_BR", id);
    }

    const ts = String(Math.floor(Date.now() / 1000));
    const claimBody = JSON.stringify({ locale: "pt_BR" });
    const claimResp = await handleInternalRequest(
      new Request("https://worker.test/internal/claim-batch", {
        method: "POST",
        headers: {
          "X-Irori-Timestamp": ts,
          "X-Irori-Signature": await signBody(env.CALLBACK_SECRET, ts, claimBody),
        },
        body: claimBody,
      }),
      env,
      "/internal/claim-batch",
    );
    expect(claimResp.status).toBe(200);
    const claimed = (await claimResp.json()) as { items: Array<{ suggestion_id: string }> };
    expect(claimed.items.map((i) => i.suggestion_id)).toEqual(["s1", "s2"]);

    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(
      async () => new Response(null, { status: 204 }),
    );

    const resultBody = JSON.stringify({
      locale: "pt_BR",
      pr_number: 924,
      pr_url: "https://github.com/irori-app/irori/pull/924",
      commit_sha: "abc123",
      results: [
        { suggestion_id: "s1", status: "applied" },
        { suggestion_id: "s2", status: "applied" },
      ],
    });
    const resResp = await handleInternalRequest(
      new Request("https://worker.test/internal/apply-batch-result", {
        method: "POST",
        headers: {
          "X-Irori-Timestamp": ts,
          "X-Irori-Signature": await signBody(env.CALLBACK_SECRET, ts, resultBody),
        },
        body: resultBody,
      }),
      env,
      "/internal/apply-batch-result",
    );
    expect(resResp.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls.every(([, init]) => init?.method === "DELETE")).toBe(true);
    expect((await getSuggestion(env, "s1"))?.status).toBe("applied");
    expect((await getSuggestion(env, "s2"))?.prNumber).toBe(924);
    expect(await getApprovedQueueIds(env, "pt_BR")).toEqual([]);
    expect((await getTranslatorStats(env))["111"]?.count).toBe(2);
    expect((await getShoutoutQueue(env)).totalCount).toBe(2);
  });
});

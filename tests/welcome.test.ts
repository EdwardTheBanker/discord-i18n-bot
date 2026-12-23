import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearMemoryCache,
  getWelcomeBaselineIso,
  getWelcomeVariantIndex,
  getWelcomeWatcherStatus,
  setWelcomeVariantIndex,
} from "../src/catalog/store";
import type { DiscordGuildMember, Env } from "../src/types";
import {
  buildMemberWelcomeMessage,
  checkAndWelcomeNewMembers,
  WELCOME_MESSAGE_COUNT,
} from "../src/welcome";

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
  async list(options?: {
    prefix?: string;
  }): Promise<{ keys: Array<{ name: string }>; list_complete: boolean; cursor?: string }> {
    const prefix = options?.prefix ?? "";
    const keys = Array.from(this.store.keys())
      .filter((k) => k.startsWith(prefix))
      .map((name) => ({ name }));
    return { keys, list_complete: true };
  }
}

function makeEnv(): Env {
  return {
    I18N_KV: new MemoryKv() as unknown as KVNamespace,
    DISCORD_PUBLIC_KEY: "",
    DISCORD_APP_ID: "app",
    DISCORD_BOT_TOKEN: "bot-token",
    CALLBACK_SECRET: "secret",
    GITHUB_REPO: "irori-app/irori",
    GUILD_ID: "1577766842548883587",
    DISCORD_DEFAULT_CHANNEL_ID: "1577768174143803463",
    GENERAL_CHANNEL_ID: "1577768492592005331",
  };
}

afterEach(() => {
  clearMemoryCache();
  vi.restoreAllMocks();
});

describe("member welcome watcher (REST polling)", () => {
  it("provides 10 unique, human welcomes with zero channel links or translation pitches", () => {
    const seen = new Set<string>();
    for (let i = 0; i < WELCOME_MESSAGE_COUNT; i += 1) {
      const msg = buildMemberWelcomeMessage("1234567890", i);
      const text = msg.content ?? "";
      expect(text).toContain("<@1234567890>");
      expect(text).not.toContain("<#");
      expect(text.toLowerCase()).not.toContain("translat");
      expect(text).not.toContain("—");
      expect(msg.allowed_mentions).toEqual({ parse: [], users: ["1234567890"] });
      seen.add(text);
    }
    expect(seen.size).toBe(10);
    // Wraps cleanly around index 10 -> 0
    expect(buildMemberWelcomeMessage("1234567890", 10).content).toBe(
      buildMemberWelcomeMessage("1234567890", 0).content,
    );
  });

  it("initializes baseline without spamming existing members, then cycles sequentially through variants", async () => {
    const env = makeEnv();
    const members: DiscordGuildMember[] = [
      { user: { id: "1001", username: "existing_user" }, joined_at: "2026-12-20T10:00:00Z" },
      { user: { id: "1002", username: "some_bot", bot: true }, joined_at: "2026-12-23T12:00:00Z" },
    ];

    const postedBodies: Array<Record<string, unknown>> = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
      if (String(url).includes("/members")) {
        return new Response(JSON.stringify(members), { status: 200 });
      }
      postedBodies.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ id: "msg-welcome", channel_id: "1577768492592005331" }), {
        status: 200,
      });
    });

    // Tick 1: initializes baseline, sends 0 messages
    const init = await checkAndWelcomeNewMembers(env, "2026-12-23T12:00:00Z");
    expect(init).toEqual({ ok: true, initialized: true, welcomed: 0 });
    expect(postedBodies).toHaveLength(0);
    expect(await getWelcomeBaselineIso(env)).toBe("2026-12-23T12:00:00Z");
    expect((await getWelcomeWatcherStatus(env))?.ok).toBe(true);

    // Start at variant 9 to also verify wrap 9 -> 0 -> 1
    await setWelcomeVariantIndex(env, 9);

    // Add 2 new humans and 1 new bot after baseline
    members.push(
      { user: { id: "2001", username: "new_bot", bot: true }, joined_at: "2026-12-23T12:00:30Z" },
      { user: { id: "2002", username: "youssef" }, joined_at: "2026-12-23T12:00:45Z" },
      { user: { id: "2003", username: "darky" }, joined_at: "2026-12-23T12:00:55Z" },
    );

    // Tick 2: welcomes ONLY the 2 new humans with variants 9 and 0
    const second = await checkAndWelcomeNewMembers(env, "2026-12-23T12:01:00Z");
    expect(second).toEqual({ ok: true, welcomed: 2 });
    expect(postedBodies).toHaveLength(2);
    expect(postedBodies[0]?.content).toBe(buildMemberWelcomeMessage("2002", 9).content);
    expect(postedBodies[1]?.content).toBe(buildMemberWelcomeMessage("2003", 0).content);
    expect(await getWelcomeVariantIndex(env)).toBe(1);

    // Tick 3: same members are NOT welcomed again
    const third = await checkAndWelcomeNewMembers(env, "2026-12-23T12:02:00Z");
    expect(third).toEqual({ ok: true, welcomed: 0 });
    expect(postedBodies).toHaveLength(2);
  });

  it("records error status cleanly when Discord returns 403 (missing SERVER MEMBERS INTENT)", async () => {
    const env = makeEnv();
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response('{"message":"Missing Access","code":50001}', { status: 403 }),
    );

    const res = await checkAndWelcomeNewMembers(env, "2026-12-23T12:00:00Z");
    expect(res.ok).toBe(false);
    expect(res.welcomed).toBe(0);
    const status = await getWelcomeWatcherStatus(env);
    expect(status?.ok).toBe(false);
    expect(status?.lastError).toContain("403");
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearMemoryCache,
  getShoutoutQueue,
  getStickyPanelMessageId,
  getTranslatorStats,
  putTranslatorStats,
  setStickyPanelMessageId,
  setWelcomePanelMessageId,
} from "../src/catalog/store";
import {
  buildGeneralShoutout,
  buildLeaderboardPanel,
  buildRejectionDm,
  buildWelcomePanel,
} from "../src/discord/embeds";
import {
  flushGeneralShoutoutIfReady,
  maybeClearStickyPanel,
  recordApprovedSuggestions,
  refreshWelcomePanelIfOutdated,
} from "../src/recognition";
import type { Env, SuggestionRecord } from "../src/types";
import { getUiCopy } from "../src/ui-copy";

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
    GITHUB_TOKEN: "ghp_test",
    CALLBACK_SECRET: "secret",
    GITHUB_REPO: "irori-app/irori",
    GUILD_ID: "1577766842548883587",
    DISCORD_DEFAULT_CHANNEL_ID: "1577768174143803463",
    GENERAL_CHANNEL_ID: "1577768492592005331",
    TRANSLATOR_ROLE_ID: "1577767624152973452",
    TRANSLATOR_ROLE_MIN_APPROVED: "5",
    SHOUTOUT_DEBOUNCE_MINUTES: "15",
    SHOUTOUT_COOLDOWN_HOURS: "6",
  };
}

function makeSuggestion(id: string, locale: "pt_BR" | "es" = "pt_BR", overrides: Partial<SuggestionRecord> = {}): SuggestionRecord {
  return {
    id,
    locale,
    crate: "ui",
    key: `ui.item.${id}`,
    entryId: `entry-${id}`,
    context: "Menu",
    en: "Save",
    current: "Save",
    suggested: "Salvar",
    reason: "",
    authorId: "701084178112053288",
    authorName: "w2eye",
    channelId: "1577768174143803463",
    messageId: `msg-${id}`,
    status: "applied",
    createdAt: "2026-12-22T10:00:00Z",
    updatedAt: "2026-12-22T10:00:00Z",
    ...overrides,
  };
}

afterEach(() => {
  clearMemoryCache();
  vi.restoreAllMocks();
});

describe("recognition, role milestone, shout-outs, and clean queue", () => {
  it("counts unique approvals, grants Translator role at 5 edits, and updates pinned panel", async () => {
    const env = makeEnv();
    await setWelcomePanelMessageId(env, "1577768174143803463", "msg-welcome");

    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      return new Response(JSON.stringify({ id: "msg-welcome", channel_id: "1577768174143803463" }), {
        status: 200,
      });
    });

    // First 4 approvals -> no role granted yet
    await recordApprovedSuggestions(
      env,
      [makeSuggestion("1"), makeSuggestion("2"), makeSuggestion("3"), makeSuggestion("4")],
      "2026-12-22T10:00:00Z",
    );
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("/roles/"))).toBe(false);

    // 5th approval (plus an already-credited duplicate that must be ignored) -> grants role ONCE
    await recordApprovedSuggestions(
      env,
      [
        makeSuggestion("5"),
        makeSuggestion("4", "pt_BR", { credited: true }),
      ],
      "2026-12-22T10:02:00Z",
    );
    const roleCalls = fetchMock.mock.calls.filter(([url]) => String(url).includes("/roles/"));
    expect(roleCalls).toHaveLength(1);
    expect(String(roleCalls[0]?.[0])).toContain(
      "/guilds/1577766842548883587/members/701084178112053288/roles/1577767624152973452",
    );

    const stats = await getTranslatorStats(env);
    expect(stats["701084178112053288"]?.count).toBe(5);
    expect(stats["701084178112053288"]?.roleGranted).toBe(true);

    // 6th approval -> does NOT call role endpoint again
    await recordApprovedSuggestions(env, [makeSuggestion("6", "es")], "2026-12-22T10:03:00Z");
    expect(fetchMock.mock.calls.filter(([url]) => String(url).includes("/roles/"))).toHaveLength(1);

    const panel = buildWelcomePanel(getUiCopy("en"), "1577768148306755694");
    const desc = panel.embeds?.[0]?.description ?? "";
    expect(desc).toContain("1️⃣ Click **Translate**");
    expect(desc).toContain("Use **Language** anytime");
    expect(desc).toContain("Leave `{name}` as is");
    expect(desc).toContain("<#1577768148306755694>");
    expect(desc).not.toContain("brackets");
    expect(desc).not.toContain("labels");
    expect(desc).not.toContain("Top Translators");
    const buttons = panel.components?.[0]?.components ?? [];
    expect(buttons[0]).toMatchObject({ label: "🌍 Translate" });
    expect(buttons[1]).toMatchObject({ label: "🌐 Language" });

    const board = buildLeaderboardPanel(
      await getTranslatorStats(env),
      5,
      "2026-12-22T10:03:00Z",
    );
    expect(board.embeds?.[0]?.title).toBe("🏆 Top Translators December");
    expect(board.embeds?.[0]?.description).toContain("🥇 **@w2eye** 🌍 · **6**");
  });

  it("resets monthly leaderboard on month rollover while preserving all-time roleGranted and supports legacy Dec records", async () => {
    const env = makeEnv();
    env.BUG_REPORTS_CHANNEL_ID = "1577768148306755694";
    await setWelcomePanelMessageId(env, "1577768174143803463", "msg-welcome");

    // Pre-migration legacy record from December 2026 without `monthly` field
    await putTranslatorStats(env, {
      "380015337783164939": {
        userId: "380015337783164939",
        username: "ilgrinch0564",
        count: 14,
        locales: ["it"],
        roleGranted: true,
        updatedAt: "2026-12-22T12:48:00Z",
      },
    });

    // In December 2026 -> legacy record still displays with 14
    const decBoard = buildLeaderboardPanel(
      await getTranslatorStats(env),
      5,
      "2026-12-23T10:00:00Z",
    );
    expect(decBoard.embeds?.[0]?.title).toBe("🏆 Top Translators December");
    expect(decBoard.embeds?.[0]?.description).toContain("🥇 **@ilgrinch0564** 🌍 · **14**");

    // In January 2027 -> leaderboard starts fresh while all-time roleGranted stays intact
    const janEmpty = buildLeaderboardPanel(
      await getTranslatorStats(env),
      5,
      "2027-01-01T00:05:00Z",
    );
    expect(janEmpty.embeds?.[0]?.title).toBe("🏆 Top Translators January");
    expect(janEmpty.embeds?.[0]?.description).toContain("Be the first this month!");

    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      return new Response(JSON.stringify({ id: "msg-board-1", channel_id: "1577768174143803463" }), {
        status: 200,
      });
    });

    // First cron tick edits welcome guide (PATCH) and posts dedicated leaderboard (POST)
    expect(await refreshWelcomePanelIfOutdated(env, "2027-01-01T00:15:00Z")).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe("PATCH");
    expect(fetchMock.mock.calls[1]?.[1]?.method).toBe("POST");

    // Repeat tick in the same month is a no-op
    expect(await refreshWelcomePanelIfOutdated(env, "2027-01-01T00:30:00Z")).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Next approval in Jan 2027 shows monthly=1 while all-time count=15 and roleGranted=true
    await recordApprovedSuggestions(
      env,
      [
        makeSuggestion("jan1", "es", {
          authorId: "380015337783164939",
          authorName: "ilgrinch0564",
        }),
      ],
      "2027-01-02T12:00:00Z",
    );
    const updatedStats = await getTranslatorStats(env);
    expect(updatedStats["380015337783164939"]?.count).toBe(15);
    expect(updatedStats["380015337783164939"]?.roleGranted).toBe(true);
    expect(updatedStats["380015337783164939"]?.monthly).toEqual({
      month: "2027-01",
      count: 1,
      locales: ["es"],
    });
    const janBoard = buildLeaderboardPanel(updatedStats, 5, "2027-01-02T12:00:00Z");
    expect(janBoard.embeds?.[0]?.title).toBe("🏆 Top Translators January");
    expect(janBoard.embeds?.[0]?.description).toContain("🥇 **@ilgrinch0564** 🌍 · **1**");
  });

  it("enforces 15-minute debounce and 6-hour cooldown on #general shout-outs", async () => {
    const env = makeEnv();
    const t0 = Date.parse("2026-12-22T10:00:00Z");

    vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      return new Response(JSON.stringify({ id: "msg-gen", channel_id: "1577768492592005331" }), {
        status: 200,
      });
    });

    await recordApprovedSuggestions(
      env,
      [makeSuggestion("1"), makeSuggestion("2")],
      new Date(t0).toISOString(),
    );

    // 10 min later -> debounce holds it
    expect(await flushGeneralShoutoutIfReady(env, t0 + 10 * 60_000)).toEqual({
      sent: false,
      reason: "debounce_active",
    });

    // 16 min later -> sends!
    const sent = await flushGeneralShoutoutIfReady(env, t0 + 16 * 60_000);
    expect(sent).toEqual({ sent: true, count: 2 });
    const afterFirst = await getShoutoutQueue(env);
    expect(afterFirst.totalCount).toBe(0);
    expect(afterFirst.variantIndex).toBe(1);

    // Another approval 1 hour later -> held by 6h cooldown even after 15m debounce
    const t2 = t0 + 60 * 60_000;
    await recordApprovedSuggestions(env, [makeSuggestion("3", "es")], new Date(t2).toISOString());
    expect(await flushGeneralShoutoutIfReady(env, t2 + 20 * 60_000)).toEqual({
      sent: false,
      reason: "cooldown_active",
    });

    // 7 hours after first shout-out -> sends next rotating variant
    expect(await flushGeneralShoutoutIfReady(env, t0 + 7 * 3_600_000)).toEqual({
      sent: true,
      count: 1,
    });
  });

  it("formats playful shout-out with safe user mentions and friendly rejection DM", () => {
    const shoutout = buildGeneralShoutout(
      {
        totalCount: 5,
        authors: {
          "111": { userId: "111", username: "w2eye", count: 4, locales: ["pt_BR"] },
          "222": { userId: "222", username: "maria", count: 1, locales: ["es"] },
        },
        locales: ["pt_BR", "es"],
        newlyGrantedRoleUserIds: ["111"],
        variantIndex: 0,
      },
      "1577768174143803463",
    );
    expect(shoutout.content).toContain("Fresh translations just landed!");
    expect(shoutout.content).toContain("<@111>");
    expect(shoutout.content).toContain("<@222>");
    expect(shoutout.content).toContain("5 phrases");
    expect(shoutout.content).toContain("Welcome our newest 🌍 Translator");
    expect(shoutout.content).toContain("<#1577768174143803463>");
    expect(shoutout.allowed_mentions).toEqual({ parse: [], users: ["111", "222"] });

    const dm = buildRejectionDm(
      makeSuggestion("99", "pt_BR", { rejectReason: "Try a shorter label" }),
      "1577768174143803463",
    );
    expect(dm.content).toContain("Try a shorter label");
    expect(dm.content).toContain("<#1577768174143803463>");
  });

  it("deletes sticky panel when the channel queue becomes empty", async () => {
    const env = makeEnv();
    await setStickyPanelMessageId(env, "1577768174143803463", "msg-sticky");
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 204 }));

    await maybeClearStickyPanel(env, "1577768174143803463");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe("DELETE");
    expect(await getStickyPanelMessageId(env, "1577768174143803463")).toBeNull();
  });
});

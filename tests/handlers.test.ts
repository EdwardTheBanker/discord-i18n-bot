import { afterEach, describe, expect, it, vi } from "vitest";
import { clearMemoryCache, getSuggestion, putCatalog } from "../src/catalog/store";
import { MISSING_LANGUAGE_VALUE } from "../src/discord/embeds";
import { extractModalFields, handleInteraction } from "../src/discord/handlers";
import * as githubClient from "../src/github/client";
import type { DiscordInteraction, DiscordModalTopComponent, Env } from "../src/types";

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
    COOLDOWN_SECONDS: "30",
    DISCORD_DEFAULT_CHANNEL_ID: "chan-translations",
    IDEAS_CHANNEL_ID: "chan-ideas",
    REVIEWER_ROLE_IDS: "role-reviewer",
  };
}

function makeCtx(): { ctx: ExecutionContext; pending: Promise<unknown>[] } {
  const pending: Promise<unknown>[] = [];
  const ctx = {
    waitUntil(promise: Promise<unknown>) {
      pending.push(promise);
    },
    passThroughOnException() {},
  } as unknown as ExecutionContext;
  return { ctx, pending };
}

async function seedPtBr(env: Env): Promise<void> {
  await putCatalog(env, {
    locale: "pt_BR",
    sha: "abc1234",
    generated_at: "2026-12-21T15:00:00Z",
    count: 2,
    entries: [
      {
        id: "111111111111",
        c: "ui",
        k: "ui.actions.failed",
        ctx: "Actions",
        e: "Couldn’t run {name}",
        v: "Não foi possível executar {name}",
      },
      {
        id: "222222222222",
        c: "ui",
        k: "ui.backups.cancel",
        ctx: "Backups",
        e: "Cancel",
        v: "Cancelar",
        dup: true,
      },
    ],
  });
}

afterEach(() => {
  clearMemoryCache();
  vi.restoreAllMocks();
});

describe("Discord interaction flows (v3 streamlined UX)", () => {
  it("parses both Label (type 18) and legacy ActionRow (type 1) modal submissions", () => {
    const parsed = extractModalFields([
      { type: 18, component: { type: 3, custom_id: "locale", values: ["pt_BR"] } },
      { type: 18, component: { type: 4, custom_id: "query", value: "backup" } },
      { type: 1, components: [{ type: 4, custom_id: "reason", value: "clearer" }] },
    ]);
    expect(parsed.selects.locale).toEqual(["pt_BR"]);
    expect(parsed.text.query).toBe("backup");
    expect(parsed.text.reason).toBe("clearer");
  });

  it("opens unified search modal with inline language select for en-US users and handles missing language", async () => {
    const env = makeEnv();
    const { ctx } = makeCtx();

    const first = await handleInteraction(
      env,
      {
        id: "1",
        application_id: "app",
        type: 3,
        token: "t",
        locale: "en-US",
        member: { user: { id: "u2", username: "amyaaal" }, roles: [], permissions: "0" },
        data: { custom_id: "panel:suggest" },
      },
      ctx,
    );
    expect(first.type).toBe(9);
    const modal = first.data as { custom_id: string; components: DiscordModalTopComponent[] };
    expect(modal.custom_id).toBe("modal:search:__pick__");
    expect(modal.components.some((c) => c.type === 18 && c.component.type === 3)).toBe(true);

    // Selecting "My language isn't listed" directs contributor to #ideas
    const missing = await handleInteraction(
      env,
      {
        id: "2",
        application_id: "app",
        type: 5,
        token: "t",
        locale: "en-US",
        member: { user: { id: "u2", username: "amyaaal" }, roles: [], permissions: "0" },
        data: {
          custom_id: "modal:search:__pick__",
          components: [
            { type: 18, component: { type: 3, custom_id: "locale", values: [MISSING_LANGUAGE_VALUE] } },
            { type: 18, component: { type: 4, custom_id: "query", value: "play" } },
          ],
        },
      },
      ctx,
    );
    expect(missing.type).toBe(4);
    expect((missing.data as { content: string }).content).toContain("<#chan-ideas>");
  });

  it("opens editor modal with read-only TextDisplay directly from search:pick and /translate", async () => {
    const env = makeEnv();
    await seedPtBr(env);
    const { ctx } = makeCtx();

    const fromPick = await handleInteraction(
      env,
      {
        id: "10",
        application_id: "app",
        type: 3,
        token: "t",
        locale: "pt-BR",
        member: { user: { id: "u1", username: "maria" }, roles: [], permissions: "0" },
        data: { custom_id: "search:pick:pt_BR", values: ["111111111111"] },
      },
      ctx,
    );
    expect(fromPick.type).toBe(9);
    const modal = fromPick.data as { custom_id: string; components: DiscordModalTopComponent[] };
    expect(modal.custom_id).toBe("modal:suggest:pt_BR:111111111111");
    expect(modal.components[0]?.type).toBe(10);
    expect((modal.components[0] as { content: string }).content).toContain("Couldn’t run {name}");

    const fromSlash = await handleInteraction(
      env,
      {
        id: "11",
        application_id: "app",
        type: 2,
        token: "t",
        locale: "pt-BR",
        member: { user: { id: "u1", username: "maria" }, roles: [], permissions: "0" },
        data: { name: "translate", options: [{ name: "text", type: 3, value: "111111111111" }] },
      },
      ctx,
    );
    expect(fromSlash.type).toBe(9);
  });

  it("offers 1-click auto-fix when {name} is translated to {nome} and submits directly", async () => {
    const env = makeEnv();
    await seedPtBr(env);
    const { ctx, pending } = makeCtx();

    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(
      async () =>
        new Response(JSON.stringify({ id: "msg-card-fix", channel_id: "chan-translations" }), {
          status: 200,
        }),
    );

    const submitErr = await handleInteraction(
      env,
      {
        id: "3",
        application_id: "app",
        type: 5,
        token: "t",
        locale: "pt-BR",
        member: { user: { id: "u1", username: "maria" }, roles: [], permissions: "0" },
        data: {
          custom_id: "modal:suggest:pt_BR:111111111111",
          components: [
            { type: 18, component: { type: 4, custom_id: "value", value: "Falha ao abrir {nome}" } },
            { type: 18, component: { type: 4, custom_id: "reason", value: "Mais curto" } },
          ],
        },
      },
      ctx,
    );

    expect(submitErr.type).toBe(4);
    const errData = submitErr.data as {
      components: Array<{ components: Array<{ custom_id: string; label: string }> }>;
    };
    const autoFixBtn = errData.components[0]?.components[0];
    expect(autoFixBtn?.custom_id.startsWith("draft:autofix:")).toBe(true);
    expect(autoFixBtn?.label).toContain("{name}");

    const fixedResp = await handleInteraction(
      env,
      {
        id: "4",
        application_id: "app",
        type: 3,
        token: "t",
        locale: "pt-BR",
        member: { user: { id: "u1", username: "maria" }, roles: [], permissions: "0" },
        data: { custom_id: autoFixBtn!.custom_id },
      },
      ctx,
    );
    await Promise.all(pending);

    expect(fixedResp.type).toBe(4);
    expect(fetchMock).toHaveBeenCalled();
    const postedCardBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(JSON.stringify(postedCardBody)).toContain("+ Falha ao abrir {name}");
  });

  it("allows author to edit/cancel own pending suggestion and dispatches PR on reviewer approval", async () => {
    const env = makeEnv();
    await seedPtBr(env);
    const { ctx, pending } = makeCtx();

    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(
      async () =>
        new Response(JSON.stringify({ id: "msg-card-1", channel_id: "chan-translations" }), {
          status: 200,
        }),
    );
    const dispatchMock = vi
      .spyOn(githubClient, "triggerApplyDispatch")
      .mockResolvedValue(undefined);

    const submitOk = await handleInteraction(
      env,
      {
        id: "5",
        application_id: "app",
        type: 5,
        token: "t",
        locale: "pt-BR",
        member: { user: { id: "u1", username: "maria" }, roles: [], permissions: "0" },
        data: {
          custom_id: "modal:suggest:pt_BR:111111111111",
          components: [
            { type: 18, component: { type: 4, custom_id: "value", value: "Falha ao executar {name}" } },
          ],
        },
      },
      ctx,
    );
    await Promise.all(pending);

    const confirmData = submitOk.data as {
      components: Array<{ components: Array<{ custom_id: string }> }>;
    };
    const editMineId = confirmData.components[0]?.components[1]?.custom_id ?? "";
    const cancelMineId = confirmData.components[0]?.components[2]?.custom_id ?? "";
    expect(editMineId.startsWith("author:edit:")).toBe(true);
    expect(cancelMineId.startsWith("author:cancel:")).toBe(true);

    const suggestionId = editMineId.split(":")[2]!;

    // Another contributor opening the same entry sees the inline pending notice inside TextDisplay
    const secondUserModal = await handleInteraction(
      env,
      {
        id: "5b",
        application_id: "app",
        type: 3,
        token: "t",
        locale: "pt-BR",
        member: { user: { id: "u2", username: "joao" }, roles: [], permissions: "0" },
        data: { custom_id: "search:pick:pt_BR", values: ["111111111111"] },
      },
      ctx,
    );
    expect(secondUserModal.type).toBe(9);
    const secondModalTop = (secondUserModal.data as { components: DiscordModalTopComponent[] })
      .components[0] as { content: string };
    expect(secondModalTop.content).toContain("Já existe sugestão pendente de @maria");

    // Another user cannot edit maria's suggestion
    const otherDenied = await handleInteraction(
      env,
      {
        id: "6",
        application_id: "app",
        type: 3,
        token: "t",
        member: { user: { id: "u999", username: "intruder" }, roles: [], permissions: "0" },
        data: { custom_id: editMineId },
      },
      ctx,
    );
    expect(otherDenied.type).toBe(4);
    expect((otherDenied.data as { content: string }).content).toContain("🔒");

    // Author edits own pending suggestion in place
    const edited = await handleInteraction(
      env,
      {
        id: "7",
        application_id: "app",
        type: 5,
        token: "t",
        locale: "pt-BR",
        member: { user: { id: "u1", username: "maria" }, roles: [], permissions: "0" },
        data: {
          custom_id: `modal:author_edit:${suggestionId}`,
          components: [
            { type: 18, component: { type: 4, custom_id: "value", value: "Erro ao iniciar {name}" } },
          ],
        },
      },
      ctx,
    );
    expect(edited.type).toBe(4);
    expect((await getSuggestion(env, suggestionId))?.suggested).toBe("Erro ao iniciar {name}");

    // Reviewer approves -> immediately deletes card from channel and dispatches GitHub workflow
    const approveInteraction: DiscordInteraction = {
      id: "8",
      application_id: "app",
      type: 3,
      token: "t",
      member: { user: { id: "rev1", username: "edward" }, roles: ["role-reviewer"], permissions: "0" },
      data: { custom_id: `rev:approve:${suggestionId}` },
    };
    const approved = await handleInteraction(env, approveInteraction, ctx);
    expect(approved.type).toBe(4);
    expect((approved.data as { content: string }).content).toContain("Approved");
    expect(
      fetchMock.mock.calls.some(
        ([url, init]) =>
          String(url).includes("/channels/chan-translations/messages/msg-card-1") &&
          init?.method === "DELETE",
      ),
    ).toBe(true);
    await Promise.all(pending);

    expect(dispatchMock).toHaveBeenCalledTimes(1);
    expect(dispatchMock.mock.calls[0]?.[1]?.value).toBe("Erro ao iniciar {name}");

    // Author can no longer cancel once status is applying
    const cancelTooLate = await handleInteraction(
      env,
      {
        id: "9",
        application_id: "app",
        type: 3,
        token: "t",
        member: { user: { id: "u1", username: "maria" }, roles: [], permissions: "0" },
        data: { custom_id: cancelMineId },
      },
      ctx,
    );
    expect(cancelTooLate.type).toBe(4);
    expect((cancelTooLate.data as { content: string }).content).toContain("🔒");
    expect(fetchMock).toHaveBeenCalled();
  });

  it("allows author to delete own pending card directly via the card's 🗑️ button and blocks others", async () => {
    const env = makeEnv();
    await seedPtBr(env);
    const { ctx, pending } = makeCtx();

    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(
      async () =>
        new Response(JSON.stringify({ id: "msg-card-del", channel_id: "chan-translations" }), {
          status: 200,
        }),
    );

    const submitOk = await handleInteraction(
      env,
      {
        id: "20",
        application_id: "app",
        type: 5,
        token: "t",
        locale: "pt-BR",
        member: { user: { id: "u1", username: "maria" }, roles: [], permissions: "0" },
        data: {
          custom_id: "modal:suggest:pt_BR:111111111111",
          components: [
            { type: 18, component: { type: 4, custom_id: "value", value: "Falha ao abrir {name}" } },
          ],
        },
      },
      ctx,
    );
    await Promise.all(pending);

    const postedCard = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    const cardCancelBtn = postedCard.components[0].components[3];
    expect(cardCancelBtn.custom_id.startsWith("author:card_cancel:")).toBe(true);
    const suggestionId = cardCancelBtn.custom_id.split(":")[2]!;

    // Another member cannot delete maria's card
    const denied = await handleInteraction(
      env,
      {
        id: "21",
        application_id: "app",
        type: 3,
        token: "t",
        member: { user: { id: "u999", username: "other" }, roles: [], permissions: "0" },
        data: { custom_id: cardCancelBtn.custom_id },
      },
      ctx,
    );
    expect(denied.type).toBe(4);
    expect((denied.data as { content: string }).content).toContain("🔒");

    // Author deletes own pending card from the public card button
    const deleted = await handleInteraction(
      env,
      {
        id: "22",
        application_id: "app",
        type: 3,
        token: "t",
        locale: "pt-BR",
        member: { user: { id: "u1", username: "maria" }, roles: [], permissions: "0" },
        data: { custom_id: cardCancelBtn.custom_id },
      },
      ctx,
    );
    expect(deleted.type).toBe(4);
    expect((deleted.data as { content: string }).content).toContain("cancelada");
    expect((await getSuggestion(env, suggestionId))?.status).toBe("rejected");
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === "DELETE")).toBe(true);
  });

  it("posts leaderboard above and pinned translation guide below on /translate-setup (deferred)", async () => {
    const env = makeEnv();
    const { ctx, pending } = makeCtx();

    let count = 0;
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      count += 1;
      return new Response(JSON.stringify({ id: `msg-setup-${count}`, channel_id: "chan-translations" }), {
        status: 200,
      });
    });

    const resp = await handleInteraction(
      env,
      {
        id: "setup-1",
        application_id: "app",
        type: 2,
        token: "t",
        channel_id: "chan-translations",
        member: { user: { id: "admin1", username: "edward" }, roles: [], permissions: "8" },
        data: { name: "translate-setup" },
      },
      ctx,
    );

    expect(resp.type).toBe(5);
    await Promise.all(pending);

    const postCalls = fetchMock.mock.calls.filter(([, init]) => init?.method === "POST");
    expect(postCalls).toHaveLength(2);
    const firstBody = JSON.parse(String(postCalls[0]?.[1]?.body));
    const secondBody = JSON.parse(String(postCalls[1]?.[1]?.body));
    expect(firstBody.embeds[0].title).toContain("Top Translators");
    expect(secondBody.embeds[0].title).toContain("Help translate Irori");

    // Pin targets the second message (the guide below the leaderboard)
    const pinCall = fetchMock.mock.calls.find(([, init]) => init?.method === "PUT");
    expect(String(pinCall?.[0])).toContain("/pins/msg-setup-2");
    // Final deferred ephemeral reply via webhook PATCH
    const webhookEdit = fetchMock.mock.calls.find(([url, init]) =>
      String(url).includes("/webhooks/app/t/messages/@original") && init?.method === "PATCH",
    );
    expect(webhookEdit).toBeDefined();
  });

  it("deletes card immediately on Edit & Approve and reposts an error card if dispatch fails", async () => {
    const env = makeEnv();
    await seedPtBr(env);
    const { ctx, pending } = makeCtx();

    let postCount = 0;
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      if (init?.method === "DELETE") {
        return new Response(null, { status: 204 });
      }
      postCount += 1;
      return new Response(
        JSON.stringify({ id: `msg-card-edit-${postCount}`, channel_id: "chan-translations" }),
        { status: 200 },
      );
    });
    vi.spyOn(githubClient, "triggerApplyDispatch").mockRejectedValue(new Error("GitHub 502"));

    await handleInteraction(
      env,
      {
        id: "30",
        application_id: "app",
        type: 5,
        token: "t",
        locale: "pt-BR",
        member: { user: { id: "u1", username: "maria" }, roles: [], permissions: "0" },
        data: {
          custom_id: "modal:suggest:pt_BR:111111111111",
          components: [
            { type: 18, component: { type: 4, custom_id: "value", value: "Erro ao abrir {name}" } },
          ],
        },
      },
      ctx,
    );
    await Promise.all(pending);

    const postedCard = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    const approveBtnId: string = postedCard.components[0].components[0].custom_id;
    const suggestionId = approveBtnId.split(":")[2]!;

    const editApproveResp = await handleInteraction(
      env,
      {
        id: "31",
        application_id: "app",
        type: 5,
        token: "t",
        member: { user: { id: "rev1", username: "edward" }, roles: ["role-reviewer"], permissions: "0" },
        data: {
          custom_id: `modal:rev_edit:${suggestionId}`,
          components: [
            { type: 18, component: { type: 4, custom_id: "value", value: "Falha em {name}" } },
          ],
        },
      },
      ctx,
    );
    expect(editApproveResp.type).toBe(4);
    expect((editApproveResp.data as { content: string }).content).toContain("Approved");
    expect(
      fetchMock.mock.calls.some(
        ([url, init]) =>
          String(url).includes("/channels/chan-translations/messages/msg-card-edit-1") &&
          init?.method === "DELETE",
      ),
    ).toBe(true);

    await Promise.all(pending);

    // Since dispatch failed after deletion, an error card with Retry was reposted
    // (POST #1 = original card, POST #2 = sticky panel, POST #3 = reposted error card)
    const failedRec = await getSuggestion(env, suggestionId);
    expect(failedRec?.status).toBe("failed");
    expect(failedRec?.error).toContain("GitHub 502");
    expect(failedRec?.messageId).toBe("msg-card-edit-3");
  });
});

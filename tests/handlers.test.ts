import { afterEach, describe, expect, it, vi } from "vitest";
import { clearMemoryCache, getSuggestion, putCatalog } from "../src/catalog/store";
import { handleInteraction } from "../src/discord/handlers";
import * as githubClient from "../src/github/client";
import type { DiscordInteraction, Env } from "../src/types";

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
}

function makeEnv(): Env {
  return {
    I18N_KV: new MemoryKv() as unknown as KVNamespace,
    DISCORD_PUBLIC_KEY: "",
    DISCORD_APP_ID: "app",
    DISCORD_BOT_TOKEN: "bot-token",
    GITHUB_APP_ID: "1",
    GITHUB_APP_PRIVATE_KEY: "",
    GITHUB_INSTALLATION_ID: "1",
    CALLBACK_SECRET: "secret",
    GITHUB_REPO: "irori-app/irori",
    COOLDOWN_SECONDS: "30",
    DISCORD_DEFAULT_CHANNEL_ID: "chan-translations",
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
        e: "Couldn't run {name}",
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

describe("Discord interaction flows for non-technical contributors", () => {
  it("auto-detects pt-BR from Discord locale on panel button click and opens search modal directly", async () => {
    const env = makeEnv();
    await seedPtBr(env);
    const { ctx } = makeCtx();

    const resp = await handleInteraction(
      env,
      {
        id: "1",
        application_id: "app",
        type: 3,
        token: "t",
        locale: "pt-BR",
        member: { user: { id: "u1", username: "maria" }, roles: [], permissions: "0" },
        data: { custom_id: "panel:suggest" },
      },
      ctx,
    );

    expect(resp.type).toBe(9);
    expect((resp.data as { custom_id: string }).custom_id).toBe("modal:search:pt_BR");
  });

  it("asks English-UI users for language once, saves it, and immediately opens search modal", async () => {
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
        member: { user: { id: "u2", username: "joao" }, roles: [], permissions: "0" },
        data: { custom_id: "panel:suggest" },
      },
      ctx,
    );
    expect(first.type).toBe(4);

    const afterPick = await handleInteraction(
      env,
      {
        id: "2",
        application_id: "app",
        type: 3,
        token: "t",
        locale: "en-US",
        member: { user: { id: "u2", username: "joao" }, roles: [], permissions: "0" },
        data: { custom_id: "lang:pick:search", values: ["pt_BR"] },
      },
      ctx,
    );
    expect(afterPick.type).toBe(9);
    expect((afterPick.data as { custom_id: string }).custom_id).toBe("modal:search:pt_BR");
  });

  it("preserves user draft when {placeholder} is translated and reopens modal with saved text", async () => {
    const env = makeEnv();
    await seedPtBr(env);
    const { ctx } = makeCtx();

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
            { type: 1, components: [{ type: 4, custom_id: "value", value: "Erro ao abrir {nome}" }] },
            { type: 1, components: [{ type: 4, custom_id: "reason", value: "Mais curto" }] },
          ],
        },
      },
      ctx,
    );

    expect(submitErr.type).toBe(4);
    const data = submitErr.data as {
      content: string;
      components: Array<{ components: Array<{ custom_id: string }> }>;
    };
    expect(data.content).toContain("{name}");
    const fixButtonId = data.components[0]?.components[0]?.custom_id ?? "";
    expect(fixButtonId.startsWith("draft:fix:")).toBe(true);

    const reopened = await handleInteraction(
      env,
      {
        id: "4",
        application_id: "app",
        type: 3,
        token: "t",
        locale: "pt-BR",
        member: { user: { id: "u1", username: "maria" }, roles: [], permissions: "0" },
        data: { custom_id: fixButtonId },
      },
      ctx,
    );

    expect(reopened.type).toBe(9);
    const modalData = reopened.data as {
      components: Array<{ components: Array<{ value?: string }> }>;
    };
    expect(modalData.components[0]?.components[0]?.value).toBe("Erro ao abrir {nome}");
    expect(modalData.components[1]?.components[0]?.value).toBe("Mais curto");
  });

  it("posts review card, enforces cooldown, blocks non-reviewers, and dispatches PR on approval", async () => {
    const env = makeEnv();
    await seedPtBr(env);
    const { ctx, pending } = makeCtx();

    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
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
            { type: 1, components: [{ type: 4, custom_id: "value", value: "Falha ao executar {name}" }] },
            { type: 1, components: [{ type: 4, custom_id: "reason", value: "Mais natural" }] },
          ],
        },
      },
      ctx,
    );

    expect(submitOk.type).toBe(4);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const postedCard = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    const approveBtnId: string = postedCard.components[0].components[0].custom_id;
    const suggestionId = approveBtnId.split(":")[2]!;

    // Cooldown prevents immediate second submit from same user.
    const secondSubmit = await handleInteraction(
      env,
      {
        id: "6",
        application_id: "app",
        type: 5,
        token: "t",
        locale: "pt-BR",
        member: { user: { id: "u1", username: "maria" }, roles: [], permissions: "0" },
        data: {
          custom_id: "modal:suggest:pt_BR:222222222222",
          components: [
            { type: 1, components: [{ type: 4, custom_id: "value", value: "Desistir" }] },
          ],
        },
      },
      ctx,
    );
    expect((secondSubmit.data as { content: string }).content).toContain("Aguarde");

    // Regular member cannot approve.
    const denied = await handleInteraction(
      env,
      {
        id: "7",
        application_id: "app",
        type: 3,
        token: "t",
        member: { user: { id: "u1", username: "maria" }, roles: [], permissions: "0" },
        data: { custom_id: approveBtnId },
      },
      ctx,
    );
    expect(denied.type).toBe(4);
    expect(dispatchMock).not.toHaveBeenCalled();

    // Reviewer approves -> transitions to applying and dispatches GitHub workflow.
    const approveInteraction: DiscordInteraction = {
      id: "8",
      application_id: "app",
      type: 3,
      token: "t",
      member: { user: { id: "rev1", username: "edward" }, roles: ["role-reviewer"], permissions: "0" },
      data: { custom_id: approveBtnId },
    };
    const approved = await handleInteraction(env, approveInteraction, ctx);
    expect(approved.type).toBe(7);
    await Promise.all(pending);

    expect(dispatchMock).toHaveBeenCalledTimes(1);
    expect(dispatchMock.mock.calls[0]?.[1]).toMatchObject({
      suggestion_id: suggestionId,
      locale: "pt_BR",
      crate: "ui",
      key: "ui.actions.failed",
      value: "Falha ao executar {name}",
      author: "maria",
      reviewer: "edward",
    });

    // Double-click approve is rejected cleanly.
    const doubleClick = await handleInteraction(env, approveInteraction, ctx);
    expect(doubleClick.type).toBe(4);
    expect((doubleClick.data as { content: string }).content).toContain("applying");

    const stored = await getSuggestion(env, suggestionId);
    expect(stored?.status).toBe("applying");
  });
});

import { getWelcomeWatcherStatus } from "./catalog/store";
import { handleInteraction } from "./discord/handlers";
import { verifyDiscordSignature } from "./discord/verify";
import { handleInternalRequest } from "./internal/routes";
import { flushGeneralShoutoutIfReady, refreshWelcomePanelIfOutdated } from "./recognition";
import type { DiscordInteraction, Env } from "./types";
import { checkAndWelcomeNewMembers } from "./welcome";

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/health" && request.method === "GET") {
      const welcomeWatcher = env.I18N_KV ? await getWelcomeWatcherStatus(env) : null;
      return json({ ok: true, service: "irori-discord-i18n-bot", welcomeWatcher });
    }

    if (url.pathname.startsWith("/internal/")) {
      return handleInternalRequest(request, env, url.pathname);
    }

    if (url.pathname === "/interactions" || url.pathname === "/") {
      if (request.method !== "POST") {
        return json({ error: "Method not allowed" }, 405);
      }
      const rawBody = await request.text();
      const verified = await verifyDiscordSignature(
        env.DISCORD_PUBLIC_KEY,
        request.headers.get("X-Signature-Ed25519"),
        request.headers.get("X-Signature-Timestamp"),
        rawBody,
      );
      if (!verified) {
        return new Response("Invalid request signature", { status: 401 });
      }

      let interaction: DiscordInteraction;
      try {
        interaction = JSON.parse(rawBody) as DiscordInteraction;
      } catch {
        return json({ error: "Invalid JSON payload" }, 400);
      }

      const response = await handleInteraction(env, interaction, ctx);
      return json(response, 200);
    }

    return json({ error: "Not found" }, 404);
  },

  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    const tasks: Array<Promise<unknown>> = [checkAndWelcomeNewMembers(env)];
    // Run shout-out & panel refresh on the 15-min schedule (or manual triggers),
    // keeping the 1-min tick lightweight on KV reads.
    if (!controller.cron || controller.cron === "*/15 * * * *") {
      tasks.push(flushGeneralShoutoutIfReady(env), refreshWelcomePanelIfOutdated(env));
    }
    ctx.waitUntil(Promise.all(tasks));
  },
};

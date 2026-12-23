import type { DiscordGuildMember, DiscordMessagePayload, Env } from "../types";

const DISCORD_API_BASE = "https://discord.com/api/v10";
const REQUEST_TIMEOUT_MS = 15_000;

export interface PostedDiscordMessage {
  id: string;
  channel_id: string;
}

function withSafeMentions(payload: DiscordMessagePayload): DiscordMessagePayload {
  return {
    ...payload,
    allowed_mentions: payload.allowed_mentions ?? { parse: [] },
  };
}

async function discordRequest<T>(
  path: string,
  init: {
    method: "POST" | "PATCH" | "PUT" | "GET" | "DELETE";
    botToken?: string;
    body?: unknown;
  },
): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "User-Agent": "IroriDiscordI18nBot (https://github.com/irori-app/irori, 1.0.0)",
  };
  if (init.botToken) {
    headers.Authorization = `Bot ${init.botToken}`;
  }

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const resp = await fetch(`${DISCORD_API_BASE}${path}`, {
      method: init.method,
      headers,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    if (resp.status === 429 && attempt === 0) {
      const data = (await resp.json().catch(() => ({}))) as { retry_after?: number };
      const waitMs = Math.min(5000, Math.ceil((data.retry_after ?? 1) * 1000));
      await new Promise((resolve) => setTimeout(resolve, waitMs));
      continue;
    }

    if (!resp.ok) {
      const errText = await resp.text().catch(() => "");
      throw new Error(`Discord API ${init.method} ${path} failed (${resp.status}): ${errText}`);
    }

    if (resp.status === 204) {
      return undefined as T;
    }
    return (await resp.json()) as T;
  }

  throw new Error(`Discord API ${init.method} ${path} exhausted retries`);
}

export async function listGuildMembers(
  env: Env,
  guildId: string,
  limit = 1000,
  after?: string,
): Promise<DiscordGuildMember[]> {
  const qs = new URLSearchParams({ limit: String(Math.min(1000, Math.max(1, limit))) });
  if (after) {
    qs.set("after", after);
  }
  return discordRequest<DiscordGuildMember[]>(`/guilds/${guildId}/members?${qs.toString()}`, {
    method: "GET",
    botToken: env.DISCORD_BOT_TOKEN,
  });
}

export async function postChannelMessage(
  env: Env,
  channelId: string,
  payload: DiscordMessagePayload,
): Promise<PostedDiscordMessage> {
  return discordRequest<PostedDiscordMessage>(`/channels/${channelId}/messages`, {
    method: "POST",
    botToken: env.DISCORD_BOT_TOKEN,
    body: withSafeMentions(payload),
  });
}

export async function editChannelMessage(
  env: Env,
  channelId: string,
  messageId: string,
  payload: DiscordMessagePayload,
): Promise<PostedDiscordMessage> {
  return discordRequest<PostedDiscordMessage>(`/channels/${channelId}/messages/${messageId}`, {
    method: "PATCH",
    botToken: env.DISCORD_BOT_TOKEN,
    body: withSafeMentions(payload),
  });
}

export async function editOriginalInteractionResponse(
  appId: string,
  interactionToken: string,
  payload: DiscordMessagePayload,
): Promise<void> {
  await discordRequest<unknown>(`/webhooks/${appId}/${interactionToken}/messages/@original`, {
    method: "PATCH",
    body: withSafeMentions(payload),
  });
}

export async function pinChannelMessage(
  env: Env,
  channelId: string,
  messageId: string,
): Promise<boolean> {
  try {
    await discordRequest<unknown>(`/channels/${channelId}/pins/${messageId}`, {
      method: "PUT",
      botToken: env.DISCORD_BOT_TOKEN,
    });
    return true;
  } catch {
    return false;
  }
}

export async function deleteChannelMessage(
  env: Env,
  channelId: string,
  messageId: string,
): Promise<boolean> {
  try {
    await discordRequest<unknown>(`/channels/${channelId}/messages/${messageId}`, {
      method: "DELETE",
      botToken: env.DISCORD_BOT_TOKEN,
    });
    return true;
  } catch {
    return false;
  }
}

export async function assignGuildMemberRole(
  env: Env,
  guildId: string,
  userId: string,
  roleId: string,
): Promise<boolean> {
  try {
    await discordRequest<unknown>(`/guilds/${guildId}/members/${userId}/roles/${roleId}`, {
      method: "PUT",
      botToken: env.DISCORD_BOT_TOKEN,
    });
    return true;
  } catch {
    return false;
  }
}

export async function sendDirectMessage(
  env: Env,
  userId: string,
  payload: DiscordMessagePayload,
): Promise<boolean> {
  try {
    const dm = await discordRequest<{ id: string }>(`/users/@me/channels`, {
      method: "POST",
      botToken: env.DISCORD_BOT_TOKEN,
      body: { recipient_id: userId },
    });
    if (!dm?.id) {
      return false;
    }
    await postChannelMessage(env, dm.id, payload);
    return true;
  } catch {
    return false;
  }
}

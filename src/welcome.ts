import {
  getWelcomeBaselineIso,
  getWelcomeVariantIndex,
  getWelcomeWatcherStatus,
  hasWelcomedMember,
  markMemberWelcomed,
  setWelcomeBaselineIso,
  setWelcomeVariantIndex,
  setWelcomeWatcherStatus,
} from "./catalog/store";
import { listGuildMembers, postChannelMessage } from "./discord/api";
import type { DiscordGuildMember, DiscordMessagePayload, Env } from "./types";

const MAX_PAGES = 10;
const MAX_WELCOMES_PER_TICK = 5;
const MAX_JOIN_AGE_MS = 24 * 60 * 60 * 1000;

export const WELCOME_MESSAGE_COUNT = 10;

export function buildMemberWelcomeMessage(
  userId: string,
  variantIndex = 0,
): DiscordMessagePayload {
  const variants = [
    `hey <@${userId}>, welcome in! grab a spot by the fire 🔥`,
    `oh nice, <@${userId}> made it. welcome to Irori!`,
    `welcome <@${userId}>, glad you're here`,
    `pull up a chair, <@${userId}>. cozy timing`,
    `hey <@${userId}>, good to have you around the fire`,
    `yo <@${userId}>, welcome in. what are you playing lately?`,
    `welcome to Irori, <@${userId}>! plenty of room by the hearth 🔥`,
    `<@${userId}> just wandered in. hey, welcome!`,
    `hey <@${userId}>, make yourself at home`,
    `welcome <@${userId}>! always room for one more around the fire`,
  ];

  const idx = Math.abs(variantIndex) % variants.length;
  return {
    content: variants[idx]!,
    allowed_mentions: { parse: [], users: [userId] },
  };
}

async function fetchAllGuildMembers(env: Env, guildId: string): Promise<DiscordGuildMember[]> {
  const all: DiscordGuildMember[] = [];
  let after: string | undefined;

  for (let page = 0; page < MAX_PAGES; page += 1) {
    const batch = await listGuildMembers(env, guildId, 1000, after);
    all.push(...batch);
    if (batch.length < 1000) {
      break;
    }
    const lastId = batch[batch.length - 1]?.user?.id;
    if (!lastId || lastId === after) {
      break;
    }
    after = lastId;
  }

  return all;
}

export interface WelcomeCheckResult {
  ok: boolean;
  initialized?: boolean;
  welcomed: number;
  skipped?: string;
  error?: string;
}

/**
 * Polls Discord guild members via REST (requires SERVER MEMBERS INTENT) and
 * posts a warm, human welcome message in `#general` for any human who joined
 * after the saved baseline timestamp, cycling sequentially through all 10
 * variations without repeating back-to-back.
 */
export async function checkAndWelcomeNewMembers(
  env: Env,
  nowIso = new Date().toISOString(),
): Promise<WelcomeCheckResult> {
  const guildId = env.GUILD_ID?.trim();
  const generalChannelId = env.GENERAL_CHANNEL_ID?.trim();
  if (!guildId || !generalChannelId) {
    return { ok: false, skipped: "missing_config", welcomed: 0 };
  }

  let members: DiscordGuildMember[];
  try {
    members = await fetchAllGuildMembers(env, guildId);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to fetch guild members";
    const prev = await getWelcomeWatcherStatus(env);
    if (!prev || prev.ok || prev.lastError !== message) {
      await setWelcomeWatcherStatus(env, {
        ok: false,
        initialized: prev?.initialized ?? false,
        lastError: message.slice(0, 300),
        checkedAt: nowIso,
      });
    }
    return { ok: false, error: message, welcomed: 0 };
  }

  const baselineIso = await getWelcomeBaselineIso(env);
  if (!baselineIso) {
    // First activation: anchor baseline to now so existing members are never spammed.
    await setWelcomeBaselineIso(env, nowIso);
    await setWelcomeWatcherStatus(env, {
      ok: true,
      initialized: true,
      memberCount: members.length,
      lastError: null,
      checkedAt: nowIso,
    });
    return { ok: true, initialized: true, welcomed: 0 };
  }

  const prevStatus = await getWelcomeWatcherStatus(env);
  if (!prevStatus || !prevStatus.ok || !prevStatus.initialized) {
    await setWelcomeWatcherStatus(env, {
      ok: true,
      initialized: true,
      memberCount: members.length,
      lastError: null,
      checkedAt: nowIso,
    });
  }

  const baselineMs = Date.parse(baselineIso);
  const nowMs = Date.parse(nowIso);
  if (!Number.isFinite(baselineMs) || !Number.isFinite(nowMs)) {
    return { ok: true, welcomed: 0 };
  }

  const candidates = members
    .filter((m) => {
      const uid = m.user?.id;
      if (!uid || !/^\d+$/.test(uid) || m.user?.bot) {
        return false;
      }
      const joinedMs = Date.parse(m.joined_at);
      if (!Number.isFinite(joinedMs)) {
        return false;
      }
      return joinedMs > baselineMs && joinedMs > nowMs - MAX_JOIN_AGE_MS;
    })
    .sort((a, b) => Date.parse(a.joined_at) - Date.parse(b.joined_at))
    .slice(0, MAX_WELCOMES_PER_TICK);

  if (candidates.length === 0) {
    return { ok: true, welcomed: 0 };
  }

  let nextVariant = await getWelcomeVariantIndex(env);
  let welcomed = 0;
  let maxHandledMs = baselineMs;
  let maxHandledIso = baselineIso;

  for (const member of candidates) {
    const userId = member.user!.id;
    if (await hasWelcomedMember(env, userId)) {
      const joinedMs = Date.parse(member.joined_at);
      if (joinedMs > maxHandledMs) {
        maxHandledMs = joinedMs;
        maxHandledIso = member.joined_at;
      }
      continue;
    }

    await postChannelMessage(env, generalChannelId, buildMemberWelcomeMessage(userId, nextVariant));
    await markMemberWelcomed(env, userId);
    nextVariant = (nextVariant + 1) % WELCOME_MESSAGE_COUNT;
    welcomed += 1;

    const joinedMs = Date.parse(member.joined_at);
    if (joinedMs > maxHandledMs) {
      maxHandledMs = joinedMs;
      maxHandledIso = member.joined_at;
    }
  }

  if (welcomed > 0) {
    await setWelcomeVariantIndex(env, nextVariant);
  }
  if (maxHandledMs > baselineMs) {
    await setWelcomeBaselineIso(env, maxHandledIso);
  }

  return { ok: true, welcomed };
}

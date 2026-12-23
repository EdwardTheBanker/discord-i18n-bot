import {
  getWelcomeBaselineIso,
  getWelcomeWatcherStatus,
  hasWelcomedMember,
  markMemberWelcomed,
  setWelcomeBaselineIso,
  setWelcomeWatcherStatus,
} from "./catalog/store";
import { listGuildMembers, postChannelMessage } from "./discord/api";
import type { DiscordGuildMember, DiscordMessagePayload, Env } from "./types";

const MAX_PAGES = 10;
const MAX_WELCOMES_PER_TICK = 5;
const MAX_JOIN_AGE_MS = 24 * 60 * 60 * 1000;

export function buildMemberWelcomeMessage(
  userId: string,
  translationsChannelId?: string,
  variantIndex = 0,
): DiscordMessagePayload {
  const channelMention = translationsChannelId?.trim()
    ? `<#${translationsChannelId.trim()}>`
    : "#translations";

  const variants = [
    `Welcome to Irori, <@${userId}>! Pull up a chair by the hearth — check out ${channelMention} if you ever spot a typo in your language. 🔥`,
    `Hey <@${userId}>, welcome to the hearth! Feel free to look around or help polish translations in ${channelMention}. 🔥`,
    `Glad you're here, <@${userId}>! Welcome to Irori — jump into ${channelMention} anytime if you spot an awkward line in the app. 🔥`,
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
 * posts a warm welcome message in `#general` for any human who joined after
 * the saved baseline timestamp.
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

  const translationsChannelId = env.DISCORD_DEFAULT_CHANNEL_ID?.trim();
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

    const variantIndex = Number.parseInt(userId.slice(-2), 10) || welcomed;
    await postChannelMessage(
      env,
      generalChannelId,
      buildMemberWelcomeMessage(userId, translationsChannelId, variantIndex),
    );
    await markMemberWelcomed(env, userId);
    welcomed += 1;

    const joinedMs = Date.parse(member.joined_at);
    if (joinedMs > maxHandledMs) {
      maxHandledMs = joinedMs;
      maxHandledIso = member.joined_at;
    }
  }

  if (maxHandledMs > baselineMs) {
    await setWelcomeBaselineIso(env, maxHandledIso);
  }

  return { ok: true, welcomed };
}

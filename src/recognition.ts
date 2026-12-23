import {
  clearStickyPanelMessageId,
  getLeaderboardPanelMessageId,
  getLeaderboardPanelSignature,
  getShoutoutQueue,
  getStickyPanelMessageId,
  getTranslatorStats,
  getWelcomePanelMessageId,
  getWelcomePanelSignature,
  hasAnyPendingInChannel,
  putShoutoutQueue,
  putTranslatorStats,
  setLeaderboardPanelMessageId,
  setLeaderboardPanelSignature,
  setWelcomePanelSignature,
} from "./catalog/store";
import {
  assignGuildMemberRole,
  deleteChannelMessage,
  editChannelMessage,
  postChannelMessage,
} from "./discord/api";
import {
  buildGeneralShoutout,
  buildLeaderboardPanel,
  buildWelcomePanel,
} from "./discord/embeds";
import type { Env, LocaleCode, SuggestionRecord, TranslatorStatsMap } from "./types";
import { getUiCopy } from "./ui-copy";

const DEFAULT_ROLE_THRESHOLD = 5;
const DEFAULT_DEBOUNCE_MINUTES = 15;
const DEFAULT_COOLDOWN_HOURS = 6;
export const WELCOME_PANEL_VERSION = "v3";
export const LEADERBOARD_PANEL_VERSION = "v1";

export function currentMonthKey(nowIso = new Date().toISOString()): string {
  return nowIso.slice(0, 7);
}

export function welcomePanelSignature(): string {
  return WELCOME_PANEL_VERSION;
}

export function leaderboardPanelSignature(nowIso = new Date().toISOString()): string {
  return `${LEADERBOARD_PANEL_VERSION}:${currentMonthKey(nowIso)}`;
}

export function getTranslatorRoleThreshold(env: Env): number {
  const parsed = Number.parseInt(env.TRANSLATOR_ROLE_MIN_APPROVED ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_ROLE_THRESHOLD;
}

function getDebounceMs(env: Env): number {
  const parsed = Number.parseInt(env.SHOUTOUT_DEBOUNCE_MINUTES ?? "", 10);
  const mins = Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_DEBOUNCE_MINUTES;
  return mins * 60_000;
}

function getCooldownMs(env: Env): number {
  const parsed = Number.parseInt(env.SHOUTOUT_COOLDOWN_HOURS ?? "", 10);
  const hrs = Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_COOLDOWN_HOURS;
  return hrs * 3_600_000;
}

export async function refreshWelcomePanel(
  env: Env,
  channelId: string,
): Promise<boolean> {
  const welcomeMessageId = await getWelcomePanelMessageId(env, channelId);
  if (!welcomeMessageId) {
    return false;
  }
  try {
    await editChannelMessage(
      env,
      channelId,
      welcomeMessageId,
      buildWelcomePanel(getUiCopy("en"), env.BUG_REPORTS_CHANNEL_ID),
    );
    await setWelcomePanelSignature(env, channelId, welcomePanelSignature());
    return true;
  } catch {
    return false;
  }
}

export async function refreshLeaderboardPanel(
  env: Env,
  channelId: string,
  statsOverride?: TranslatorStatsMap,
  nowIso = new Date().toISOString(),
): Promise<boolean> {
  const existingId = await getLeaderboardPanelMessageId(env, channelId);
  if (!existingId && !(await getWelcomePanelMessageId(env, channelId))) {
    return false;
  }
  try {
    const stats = statsOverride ?? (await getTranslatorStats(env));
    const threshold = getTranslatorRoleThreshold(env);
    const payload = buildLeaderboardPanel(stats, threshold, nowIso);

    if (existingId) {
      try {
        await editChannelMessage(env, channelId, existingId, payload);
        await setLeaderboardPanelSignature(env, channelId, leaderboardPanelSignature(nowIso));
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : "";
        if (!msg.includes("(404)") && !msg.includes("10008")) {
          return false;
        }
      }
    }

    const posted = await postChannelMessage(env, channelId, payload);
    await setLeaderboardPanelMessageId(env, channelId, posted.id);
    await setLeaderboardPanelSignature(env, channelId, leaderboardPanelSignature(nowIso));
    return true;
  } catch {
    return false;
  }
}

export async function refreshWelcomePanelIfOutdated(
  env: Env,
  nowIso = new Date().toISOString(),
): Promise<boolean> {
  const defaultChannelId = env.DISCORD_DEFAULT_CHANNEL_ID?.trim();
  if (!defaultChannelId) {
    return false;
  }
  let changed = false;

  const desiredWelcome = welcomePanelSignature();
  const currentWelcome = await getWelcomePanelSignature(env, defaultChannelId);
  if (currentWelcome !== desiredWelcome) {
    changed = (await refreshWelcomePanel(env, defaultChannelId)) || changed;
  }

  const desiredBoard = leaderboardPanelSignature(nowIso);
  const currentBoard = await getLeaderboardPanelSignature(env, defaultChannelId);
  const boardMessageId = await getLeaderboardPanelMessageId(env, defaultChannelId);
  if (!boardMessageId || currentBoard !== desiredBoard) {
    changed =
      (await refreshLeaderboardPanel(env, defaultChannelId, undefined, nowIso)) || changed;
  }

  return changed;
}

export async function maybeClearStickyPanel(env: Env, channelId: string): Promise<void> {
  const hasPending = await hasAnyPendingInChannel(env);
  if (hasPending) {
    return;
  }
  const stickyId = await getStickyPanelMessageId(env, channelId);
  if (!stickyId) {
    return;
  }
  await deleteChannelMessage(env, channelId, stickyId);
  await clearStickyPanelMessageId(env, channelId);
}

/**
 * Credits newly applied suggestions in the persistent leaderboard, grants the
 * `🌍 Translator` role at the configured milestone, updates the pinned welcome
 * panel in place, and queues a batched shout-out for `#💬・general`.
 */
export async function recordApprovedSuggestions(
  env: Env,
  records: readonly SuggestionRecord[],
  nowIso = new Date().toISOString(),
): Promise<SuggestionRecord[]> {
  const fresh = records.filter((rec) => !rec.credited);
  if (fresh.length === 0) {
    return [];
  }

  const stats = await getTranslatorStats(env);
  const queue = await getShoutoutQueue(env);
  const threshold = getTranslatorRoleThreshold(env);
  const guildId = env.GUILD_ID?.trim();
  const translatorRoleId = env.TRANSLATOR_ROLE_ID?.trim();

  const month = currentMonthKey(nowIso);

  for (const rec of fresh) {
    const existing = stats[rec.authorId] ?? {
      userId: rec.authorId,
      username: rec.authorName,
      count: 0,
      locales: [],
      roleGranted: false,
      updatedAt: nowIso,
    };

    const prevCount = existing.count;
    const prevLocales = [...existing.locales];
    const prevUpdatedAt = existing.updatedAt;
    const prevMonthly = existing.monthly;

    existing.username = rec.authorName || existing.username;
    existing.count += 1;
    if (!existing.locales.includes(rec.locale)) {
      existing.locales.push(rec.locale);
    }

    const baseMonthly =
      prevMonthly?.month === month
        ? prevMonthly
        : !prevMonthly && prevCount > 0 && prevUpdatedAt.slice(0, 7) === month
          ? { month, count: prevCount, locales: prevLocales }
          : { month, count: 0, locales: [] as LocaleCode[] };

    existing.monthly = {
      month,
      count: baseMonthly.count + 1,
      locales: baseMonthly.locales.includes(rec.locale)
        ? baseMonthly.locales
        : [...baseMonthly.locales, rec.locale],
    };

    existing.updatedAt = nowIso;

    let unlockedRole = false;
    if (
      !existing.roleGranted &&
      existing.count >= threshold &&
      guildId &&
      translatorRoleId &&
      /^\d+$/.test(rec.authorId)
    ) {
      const granted = await assignGuildMemberRole(env, guildId, rec.authorId, translatorRoleId);
      if (granted) {
        existing.roleGranted = true;
        unlockedRole = true;
      }
    }

    stats[rec.authorId] = existing;

    // Add to batched #general shout-out queue
    queue.totalCount += 1;
    if (!queue.locales.includes(rec.locale)) {
      queue.locales.push(rec.locale);
    }
    const qAuthor = queue.authors[rec.authorId] ?? {
      userId: rec.authorId,
      username: rec.authorName,
      count: 0,
      locales: [],
    };
    qAuthor.username = rec.authorName || qAuthor.username;
    qAuthor.count += 1;
    if (!qAuthor.locales.includes(rec.locale)) {
      qAuthor.locales.push(rec.locale);
    }
    if (unlockedRole) {
      qAuthor.unlockedRole = true;
      if (!queue.newlyGrantedRoleUserIds.includes(rec.authorId)) {
        queue.newlyGrantedRoleUserIds.push(rec.authorId);
      }
    }
    queue.authors[rec.authorId] = qAuthor;
    queue.lastApprovedAt = nowIso;
  }

  await putTranslatorStats(env, stats);
  await putShoutoutQueue(env, queue);

  // Refresh dedicated monthly leaderboard message in-place
  const defaultChannelId = env.DISCORD_DEFAULT_CHANNEL_ID?.trim();
  if (defaultChannelId) {
    await refreshLeaderboardPanel(env, defaultChannelId, stats, nowIso);
  }

  return fresh;
}

export async function flushGeneralShoutoutIfReady(
  env: Env,
  nowMs = Date.now(),
): Promise<{ sent: boolean; reason?: string; count?: number }> {
  const generalChannelId = env.GENERAL_CHANNEL_ID?.trim();
  if (!generalChannelId) {
    return { sent: false, reason: "no_general_channel" };
  }

  const queue = await getShoutoutQueue(env);
  if (queue.totalCount <= 0 || !queue.lastApprovedAt) {
    return { sent: false, reason: "empty_queue" };
  }

  const lastApprovedMs = Date.parse(queue.lastApprovedAt);
  if (Number.isFinite(lastApprovedMs) && nowMs - lastApprovedMs < getDebounceMs(env)) {
    return { sent: false, reason: "debounce_active" };
  }

  if (queue.lastSentAt) {
    const lastSentMs = Date.parse(queue.lastSentAt);
    if (Number.isFinite(lastSentMs) && nowMs - lastSentMs < getCooldownMs(env)) {
      return { sent: false, reason: "cooldown_active" };
    }
  }

  const payload = buildGeneralShoutout(queue, env.DISCORD_DEFAULT_CHANNEL_ID?.trim());
  await postChannelMessage(env, generalChannelId, payload);

  const sentCount = queue.totalCount;
  await putShoutoutQueue(env, {
    totalCount: 0,
    authors: {},
    locales: [],
    newlyGrantedRoleUserIds: [],
    lastApprovedAt: undefined,
    lastSentAt: new Date(nowMs).toISOString(),
    variantIndex: (queue.variantIndex + 1) % 3,
  });

  return { sent: true, count: sentCount };
}

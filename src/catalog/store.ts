import type {
  ActiveEntryNotice,
  CatalogBundle,
  CatalogEntry,
  DraftRecord,
  Env,
  LocaleCode,
  ShoutoutQueueState,
  SuggestionRecord,
  TranslatorStatsMap,
  WelcomeWatcherStatus,
} from "../types";
import { LOCALES } from "../locales";

interface CachedCatalog {
  bundle: CatalogBundle;
  byId: Map<string, CatalogEntry>;
  loadedAt: number;
}

const ISOLATE_CACHE_TTL_MS = 60_000;
const USER_LOCALE_TTL_SECONDS = 180 * 24 * 60 * 60;
const SUGGESTION_TTL_SECONDS = 60 * 24 * 60 * 60;
const APPROVED_ITEM_TTL_SECONDS = 7 * 24 * 60 * 60;
const WELCOMED_MEMBER_TTL_SECONDS = 30 * 24 * 60 * 60;
const DRAFT_TTL_SECONDS = 600;
const DEFAULT_COOLDOWN_SECONDS = 30;

const memoryCache = new Map<LocaleCode, CachedCatalog>();

function catalogKey(locale: LocaleCode): string {
  return `catalog:${locale}`;
}

function userLocaleKey(userId: string): string {
  return `user_locale:${userId}`;
}

function suggestionKey(id: string): string {
  return `suggestion:${id}`;
}

function draftKey(id: string): string {
  return `draft:${id}`;
}

function cooldownKey(userId: string): string {
  return `cooldown:${userId}`;
}

function pendingIndexKey(locale: LocaleCode): string {
  return `pending_index:${locale}`;
}

function stickyPanelKey(channelId: string): string {
  return `sticky_panel:${channelId}`;
}

function entryNoticeKey(locale: LocaleCode, entryId: string): string {
  return `entry_notice:${locale}:${entryId}`;
}

function approvedQueueKey(locale: LocaleCode): string {
  return `approved_queue:${locale}`;
}

function approvedItemPrefix(locale: LocaleCode): string {
  return `approved_item:${locale}:`;
}

function approvedItemKey(locale: LocaleCode, suggestionId: string): string {
  return `${approvedItemPrefix(locale)}${suggestionId}`;
}

function welcomePanelKey(channelId: string): string {
  return `welcome_panel:${channelId}`;
}

function welcomePanelSignatureKey(channelId: string): string {
  return `welcome_panel_sig:${channelId}`;
}

function leaderboardPanelKey(channelId: string): string {
  return `leaderboard_panel:${channelId}`;
}

function leaderboardPanelSignatureKey(channelId: string): string {
  return `leaderboard_panel_sig:${channelId}`;
}

const TRANSLATOR_STATS_KEY = "translator_stats";
const SHOUTOUT_QUEUE_KEY = "general_shoutout_queue";
const WELCOME_BASELINE_KEY = "welcome_baseline_iso";
const WELCOME_WATCHER_STATUS_KEY = "welcome_watcher_status";
const WELCOME_VARIANT_INDEX_KEY = "welcome_variant_index";

function welcomedMemberKey(userId: string): string {
  return `welcomed_member:${userId}`;
}

export function clearMemoryCache(): void {
  memoryCache.clear();
}

export async function getCatalog(env: Env, locale: LocaleCode): Promise<CachedCatalog | null> {
  const now = Date.now();
  const cached = memoryCache.get(locale);
  if (cached && now - cached.loadedAt < ISOLATE_CACHE_TTL_MS) {
    return cached;
  }
  const raw = await env.I18N_KV.get(catalogKey(locale), "json");
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const bundle = raw as CatalogBundle;
  if (!Array.isArray(bundle.entries)) {
    return null;
  }
  const byId = new Map<string, CatalogEntry>();
  for (const entry of bundle.entries) {
    byId.set(entry.id, entry);
  }
  const loaded: CachedCatalog = { bundle, byId, loadedAt: now };
  memoryCache.set(locale, loaded);
  return loaded;
}

export async function putCatalog(env: Env, bundle: CatalogBundle): Promise<void> {
  await env.I18N_KV.put(catalogKey(bundle.locale), JSON.stringify(bundle));
  const byId = new Map<string, CatalogEntry>();
  for (const entry of bundle.entries) {
    byId.set(entry.id, entry);
  }
  memoryCache.set(bundle.locale, { bundle, byId, loadedAt: Date.now() });
}

export async function getUserLocale(env: Env, userId: string): Promise<LocaleCode | null> {
  const val = await env.I18N_KV.get(userLocaleKey(userId));
  return (val as LocaleCode | null) ?? null;
}

export async function setUserLocale(env: Env, userId: string, locale: LocaleCode): Promise<void> {
  await env.I18N_KV.put(userLocaleKey(userId), locale, { expirationTtl: USER_LOCALE_TTL_SECONDS });
}

export async function getSuggestion(env: Env, id: string): Promise<SuggestionRecord | null> {
  const raw = await env.I18N_KV.get(suggestionKey(id), "json");
  return (raw as SuggestionRecord | null) ?? null;
}

export async function putSuggestion(env: Env, record: SuggestionRecord): Promise<void> {
  await env.I18N_KV.put(suggestionKey(record.id), JSON.stringify(record), {
    expirationTtl: SUGGESTION_TTL_SECONDS,
  });
}

export async function getPendingIds(env: Env, locale: LocaleCode): Promise<string[]> {
  const raw = await env.I18N_KV.get(pendingIndexKey(locale), "json");
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.filter((v): v is string => typeof v === "string");
}

export async function trackPendingSuggestion(
  env: Env,
  locale: LocaleCode,
  suggestionId: string,
  add: boolean,
): Promise<void> {
  const existing = await getPendingIds(env, locale);
  const set = new Set(existing);
  if (add) {
    set.add(suggestionId);
  } else {
    set.delete(suggestionId);
  }
  await env.I18N_KV.put(pendingIndexKey(locale), JSON.stringify(Array.from(set).slice(-200)));
}

export async function putDraft(env: Env, draftId: string, draft: DraftRecord): Promise<void> {
  await env.I18N_KV.put(draftKey(draftId), JSON.stringify(draft), {
    expirationTtl: DRAFT_TTL_SECONDS,
  });
}

export async function getDraft(env: Env, draftId: string): Promise<DraftRecord | null> {
  const raw = await env.I18N_KV.get(draftKey(draftId), "json");
  return (raw as DraftRecord | null) ?? null;
}

export async function getStickyPanelMessageId(
  env: Env,
  channelId: string,
): Promise<string | null> {
  return env.I18N_KV.get(stickyPanelKey(channelId));
}

export async function setStickyPanelMessageId(
  env: Env,
  channelId: string,
  messageId: string,
): Promise<void> {
  await env.I18N_KV.put(stickyPanelKey(channelId), messageId);
}

export async function clearStickyPanelMessageId(env: Env, channelId: string): Promise<void> {
  await env.I18N_KV.delete(stickyPanelKey(channelId));
}

export async function getWelcomePanelMessageId(
  env: Env,
  channelId: string,
): Promise<string | null> {
  return env.I18N_KV.get(welcomePanelKey(channelId));
}

export async function setWelcomePanelMessageId(
  env: Env,
  channelId: string,
  messageId: string,
): Promise<void> {
  await env.I18N_KV.put(welcomePanelKey(channelId), messageId);
}

export async function getWelcomePanelSignature(
  env: Env,
  channelId: string,
): Promise<string | null> {
  return env.I18N_KV.get(welcomePanelSignatureKey(channelId));
}

export async function setWelcomePanelSignature(
  env: Env,
  channelId: string,
  signature: string,
): Promise<void> {
  await env.I18N_KV.put(welcomePanelSignatureKey(channelId), signature);
}

export async function getLeaderboardPanelMessageId(
  env: Env,
  channelId: string,
): Promise<string | null> {
  return env.I18N_KV.get(leaderboardPanelKey(channelId));
}

export async function setLeaderboardPanelMessageId(
  env: Env,
  channelId: string,
  messageId: string,
): Promise<void> {
  await env.I18N_KV.put(leaderboardPanelKey(channelId), messageId);
}

export async function getLeaderboardPanelSignature(
  env: Env,
  channelId: string,
): Promise<string | null> {
  return env.I18N_KV.get(leaderboardPanelSignatureKey(channelId));
}

export async function setLeaderboardPanelSignature(
  env: Env,
  channelId: string,
  signature: string,
): Promise<void> {
  await env.I18N_KV.put(leaderboardPanelSignatureKey(channelId), signature);
}

export async function getWelcomeBaselineIso(env: Env): Promise<string | null> {
  return env.I18N_KV.get(WELCOME_BASELINE_KEY);
}

export async function setWelcomeBaselineIso(env: Env, iso: string): Promise<void> {
  await env.I18N_KV.put(WELCOME_BASELINE_KEY, iso);
}

export async function hasWelcomedMember(env: Env, userId: string): Promise<boolean> {
  return (await env.I18N_KV.get(welcomedMemberKey(userId))) !== null;
}

export async function markMemberWelcomed(env: Env, userId: string): Promise<void> {
  await env.I18N_KV.put(welcomedMemberKey(userId), "1", {
    expirationTtl: WELCOMED_MEMBER_TTL_SECONDS,
  });
}

export async function getWelcomeWatcherStatus(env: Env): Promise<WelcomeWatcherStatus | null> {
  const raw = await env.I18N_KV.get(WELCOME_WATCHER_STATUS_KEY, "json");
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  return raw as WelcomeWatcherStatus;
}

export async function setWelcomeWatcherStatus(
  env: Env,
  status: WelcomeWatcherStatus,
): Promise<void> {
  await env.I18N_KV.put(WELCOME_WATCHER_STATUS_KEY, JSON.stringify(status));
}

export async function getWelcomeVariantIndex(env: Env): Promise<number> {
  const raw = await env.I18N_KV.get(WELCOME_VARIANT_INDEX_KEY);
  const parsed = Number.parseInt(raw ?? "", 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

export async function setWelcomeVariantIndex(env: Env, index: number): Promise<void> {
  await env.I18N_KV.put(WELCOME_VARIANT_INDEX_KEY, String(Math.max(0, index)));
}

export async function getTranslatorStats(env: Env): Promise<TranslatorStatsMap> {
  const raw = await env.I18N_KV.get(TRANSLATOR_STATS_KEY, "json");
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {};
  }
  return raw as TranslatorStatsMap;
}

export async function putTranslatorStats(env: Env, stats: TranslatorStatsMap): Promise<void> {
  await env.I18N_KV.put(TRANSLATOR_STATS_KEY, JSON.stringify(stats));
}

export async function getShoutoutQueue(env: Env): Promise<ShoutoutQueueState> {
  const raw = await env.I18N_KV.get(SHOUTOUT_QUEUE_KEY, "json");
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {
      totalCount: 0,
      authors: {},
      locales: [],
      newlyGrantedRoleUserIds: [],
      variantIndex: 0,
    };
  }
  const parsed = raw as Partial<ShoutoutQueueState>;
  return {
    totalCount: typeof parsed.totalCount === "number" ? parsed.totalCount : 0,
    authors: parsed.authors && typeof parsed.authors === "object" ? parsed.authors : {},
    locales: Array.isArray(parsed.locales) ? parsed.locales : [],
    newlyGrantedRoleUserIds: Array.isArray(parsed.newlyGrantedRoleUserIds)
      ? parsed.newlyGrantedRoleUserIds
      : [],
    lastApprovedAt: typeof parsed.lastApprovedAt === "string" ? parsed.lastApprovedAt : undefined,
    lastSentAt: typeof parsed.lastSentAt === "string" ? parsed.lastSentAt : undefined,
    variantIndex: typeof parsed.variantIndex === "number" ? parsed.variantIndex : 0,
  };
}

export async function putShoutoutQueue(env: Env, state: ShoutoutQueueState): Promise<void> {
  await env.I18N_KV.put(SHOUTOUT_QUEUE_KEY, JSON.stringify(state));
}

export async function hasAnyPendingInChannel(env: Env): Promise<boolean> {
  for (const loc of LOCALES) {
    const ids = await getPendingIds(env, loc.code);
    if (ids.length > 0) {
      return true;
    }
  }
  return false;
}

export async function getEntryNotice(
  env: Env,
  locale: LocaleCode,
  entryId: string,
): Promise<ActiveEntryNotice | null> {
  const raw = await env.I18N_KV.get(entryNoticeKey(locale, entryId), "json");
  return (raw as ActiveEntryNotice | null) ?? null;
}

export async function setEntryNotice(
  env: Env,
  locale: LocaleCode,
  entryId: string,
  notice: ActiveEntryNotice,
): Promise<void> {
  await env.I18N_KV.put(entryNoticeKey(locale, entryId), JSON.stringify(notice), {
    expirationTtl: 30 * 24 * 60 * 60,
  });
}

export async function clearEntryNotice(
  env: Env,
  locale: LocaleCode,
  entryId: string,
): Promise<void> {
  await env.I18N_KV.delete(entryNoticeKey(locale, entryId));
}

export async function getApprovedQueueIds(env: Env, locale: LocaleCode): Promise<string[]> {
  const prefix = approvedItemPrefix(locale);
  const seen = new Set<string>();
  const ordered: string[] = [];

  let cursor: string | undefined;
  do {
    const listed = await env.I18N_KV.list({ prefix, cursor });
    for (const key of listed.keys) {
      const id = key.name.slice(prefix.length);
      if (id && !seen.has(id)) {
        seen.add(id);
        ordered.push(id);
      }
    }
    cursor = listed.list_complete ? undefined : listed.cursor;
  } while (cursor);

  // Backward-compatible read of legacy single-key queue during rollout
  const legacyRaw = await env.I18N_KV.get(approvedQueueKey(locale), "json");
  if (Array.isArray(legacyRaw)) {
    for (const val of legacyRaw) {
      if (typeof val === "string" && val.length > 0 && !seen.has(val)) {
        seen.add(val);
        ordered.push(val);
      }
    }
  }

  return ordered;
}

export async function enqueueApprovedSuggestion(
  env: Env,
  locale: LocaleCode,
  suggestionId: string,
): Promise<string[]> {
  // Store each queued approval under its own KV key so concurrent Approve clicks
  // never overwrite each other in read-modify-write races.
  await env.I18N_KV.put(approvedItemKey(locale, suggestionId), "1", {
    expirationTtl: APPROVED_ITEM_TTL_SECONDS,
  });
  return getApprovedQueueIds(env, locale);
}

export async function removeApprovedQueueIds(
  env: Env,
  locale: LocaleCode,
  idsToRemove: readonly string[],
): Promise<void> {
  if (idsToRemove.length === 0) {
    return;
  }
  const uniqueIds = Array.from(new Set(idsToRemove.filter((id) => id.length > 0)));
  await Promise.all(uniqueIds.map((id) => env.I18N_KV.delete(approvedItemKey(locale, id))));

  // Clean up legacy single-key array if present
  const legacyRaw = await env.I18N_KV.get(approvedQueueKey(locale), "json");
  if (Array.isArray(legacyRaw)) {
    const removeSet = new Set(uniqueIds);
    const remaining = legacyRaw.filter(
      (id): id is string => typeof id === "string" && id.length > 0 && !removeSet.has(id),
    );
    if (remaining.length === 0) {
      await env.I18N_KV.delete(approvedQueueKey(locale));
    } else {
      await env.I18N_KV.put(approvedQueueKey(locale), JSON.stringify(remaining));
    }
  }
}

export async function checkAndSetCooldown(env: Env, userId: string): Promise<number> {
  const rawSeconds = Number.parseInt(env.COOLDOWN_SECONDS ?? "", 10);
  const cooldownSeconds =
    Number.isFinite(rawSeconds) && rawSeconds > 0 ? rawSeconds : DEFAULT_COOLDOWN_SECONDS;

  const existing = await env.I18N_KV.get(cooldownKey(userId));
  const now = Math.floor(Date.now() / 1000);
  if (existing) {
    const expiresAt = Number.parseInt(existing, 10);
    if (Number.isFinite(expiresAt) && expiresAt > now) {
      return expiresAt - now;
    }
  }
  // Cloudflare KV requires minimum expirationTtl >= 60, so store explicit timestamp and enforce exact window.
  const expiresAt = now + cooldownSeconds;
  await env.I18N_KV.put(cooldownKey(userId), String(expiresAt), {
    expirationTtl: Math.max(60, cooldownSeconds + 30),
  });
  return 0;
}

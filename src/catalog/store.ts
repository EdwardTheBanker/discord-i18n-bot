import type {
  ActiveEntryNotice,
  CatalogBundle,
  CatalogEntry,
  DraftRecord,
  Env,
  LocaleCode,
  SuggestionRecord,
} from "../types";

interface CachedCatalog {
  bundle: CatalogBundle;
  byId: Map<string, CatalogEntry>;
  loadedAt: number;
}

const ISOLATE_CACHE_TTL_MS = 60_000;
const USER_LOCALE_TTL_SECONDS = 180 * 24 * 60 * 60;
const SUGGESTION_TTL_SECONDS = 60 * 24 * 60 * 60;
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
  const raw = await env.I18N_KV.get(approvedQueueKey(locale), "json");
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.filter((v): v is string => typeof v === "string" && v.length > 0);
}

export async function enqueueApprovedSuggestion(
  env: Env,
  locale: LocaleCode,
  suggestionId: string,
): Promise<string[]> {
  const existing = await getApprovedQueueIds(env, locale);
  if (!existing.includes(suggestionId)) {
    existing.push(suggestionId);
  }
  const trimmed = existing.slice(-100);
  await env.I18N_KV.put(approvedQueueKey(locale), JSON.stringify(trimmed));
  return trimmed;
}

export async function removeApprovedQueueIds(
  env: Env,
  locale: LocaleCode,
  idsToRemove: readonly string[],
): Promise<void> {
  if (idsToRemove.length === 0) {
    return;
  }
  const removeSet = new Set(idsToRemove);
  const existing = await getApprovedQueueIds(env, locale);
  const remaining = existing.filter((id) => !removeSet.has(id));
  await env.I18N_KV.put(approvedQueueKey(locale), JSON.stringify(remaining));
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

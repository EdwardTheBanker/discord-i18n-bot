import {
  clearEntryNotice,
  getApprovedQueueIds,
  getSuggestion,
  putCatalog,
  putSuggestion,
  removeApprovedQueueIds,
  setEntryNotice,
  trackPendingSuggestion,
} from "../catalog/store";
import { deleteChannelMessage, editChannelMessage, postChannelMessage } from "../discord/api";
import { buildMergedNotice, buildSuggestionCard } from "../discord/embeds";
import { isLocaleCode } from "../locales";
import { maybeClearStickyPanel, recordApprovedSuggestions } from "../recognition";
import { resolveTargetChannelId } from "../review/routing";
import type {
  ApplyResultPayload,
  CatalogBundle,
  Env,
  MergeSummaryPayload,
  SuggestionRecord,
} from "../types";
import { getUiCopy } from "../ui-copy";

const MAX_CLOCK_SKEW_SECONDS = 300;

function hexToBytes(hex: string): Uint8Array | null {
  const clean = hex.trim();
  if (clean.length === 0 || clean.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(clean)) {
    return null;
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export async function verifyHmacRequest(
  secret: string,
  timestampHeader: string | null,
  signatureHeader: string | null,
  rawBody: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<boolean> {
  if (!secret || !timestampHeader || !signatureHeader) {
    return false;
  }
  const ts = Number.parseInt(timestampHeader, 10);
  if (!Number.isFinite(ts) || Math.abs(nowSeconds - ts) > MAX_CLOCK_SKEW_SECONDS) {
    return false;
  }
  if (!signatureHeader.startsWith("sha256=")) {
    return false;
  }
  const sigBytes = hexToBytes(signatureHeader.slice("sha256=".length));
  if (!sigBytes || sigBytes.length !== 32) {
    return false;
  }
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const message = new TextEncoder().encode(`${timestampHeader}.${rawBody}`);
  return crypto.subtle.verify("HMAC", key, sigBytes, message);
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

export async function handleInternalRequest(
  request: Request,
  env: Env,
  pathname: string,
): Promise<Response> {
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }
  const rawBody = await request.text();
  const valid = await verifyHmacRequest(
    env.CALLBACK_SECRET,
    request.headers.get("X-Irori-Timestamp"),
    request.headers.get("X-Irori-Signature"),
    rawBody,
  );
  if (!valid) {
    return jsonResponse({ error: "Invalid HMAC signature or timestamp" }, 401);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return jsonResponse({ error: "Invalid JSON body" }, 400);
  }
  if (!parsed || typeof parsed !== "object") {
    return jsonResponse({ error: "JSON body must be an object" }, 400);
  }

  if (pathname === "/internal/sync-catalog") {
    const bundle = parsed as Partial<CatalogBundle>;
    if (
      typeof bundle.locale !== "string" ||
      !isLocaleCode(bundle.locale) ||
      !Array.isArray(bundle.entries)
    ) {
      return jsonResponse({ error: "Invalid catalog bundle payload" }, 400);
    }
    const normalized: CatalogBundle = {
      locale: bundle.locale,
      sha: typeof bundle.sha === "string" ? bundle.sha : "",
      generated_at:
        typeof bundle.generated_at === "string" ? bundle.generated_at : new Date().toISOString(),
      count: bundle.entries.length,
      entries: bundle.entries,
    };
    await putCatalog(env, normalized);
    return jsonResponse({ ok: true, locale: normalized.locale, count: normalized.count });
  }

  if (pathname === "/internal/claim-batch") {
    const body = parsed as { locale?: unknown; fallback_suggestion_id?: unknown };
    if (typeof body.locale !== "string" || !isLocaleCode(body.locale)) {
      return jsonResponse({ error: "Invalid locale in claim-batch payload" }, 400);
    }
    const queueIds = await getApprovedQueueIds(env, body.locale);
    const orderedIds = [...queueIds];
    if (
      typeof body.fallback_suggestion_id === "string" &&
      body.fallback_suggestion_id &&
      !orderedIds.includes(body.fallback_suggestion_id)
    ) {
      orderedIds.push(body.fallback_suggestion_id);
    }

    const items: Array<{
      suggestion_id: string;
      locale: string;
      crate: string;
      key: string;
      value: string;
      author: string;
      author_id: string;
      reviewer: string;
    }> = [];
    const staleIds: string[] = [];

    for (const id of orderedIds) {
      const rec = await getSuggestion(env, id);
      if (!rec || rec.locale !== body.locale || rec.status !== "applying") {
        staleIds.push(id);
        continue;
      }
      items.push({
        suggestion_id: rec.id,
        locale: rec.locale,
        crate: rec.crate,
        key: rec.key,
        value: rec.suggested,
        author: rec.authorName,
        author_id: rec.authorId,
        reviewer: rec.reviewerName ?? "reviewer",
      });
    }

    if (staleIds.length > 0) {
      await removeApprovedQueueIds(env, body.locale, staleIds);
    }

    return jsonResponse({ ok: true, locale: body.locale, items });
  }

  if (pathname === "/internal/apply-batch-result") {
    const body = parsed as {
      locale?: unknown;
      pr_number?: unknown;
      pr_url?: unknown;
      commit_sha?: unknown;
      results?: unknown;
    };
    if (typeof body.locale !== "string" || !isLocaleCode(body.locale) || !Array.isArray(body.results)) {
      return jsonResponse({ error: "Invalid apply-batch-result payload" }, 400);
    }

    const prNumber = typeof body.pr_number === "number" ? body.pr_number : undefined;
    const prUrl = typeof body.pr_url === "string" && body.pr_url ? body.pr_url : undefined;
    const commitSha =
      typeof body.commit_sha === "string" && body.commit_sha ? body.commit_sha : undefined;

    const processedIds: string[] = [];
    const newlyAppliedRecords: SuggestionRecord[] = [];
    const touchedChannels = new Set<string>();
    let updatedCount = 0;

    for (const rawItem of body.results) {
      if (!rawItem || typeof rawItem !== "object") {
        continue;
      }
      const item = rawItem as { suggestion_id?: unknown; status?: unknown; error?: unknown };
      if (typeof item.suggestion_id !== "string" || !item.suggestion_id) {
        continue;
      }
      processedIds.push(item.suggestion_id);
      const existing = await getSuggestion(env, item.suggestion_id);
      if (!existing) {
        continue;
      }

      const nextStatus =
        item.status === "applied" || item.status === "unchanged" || item.status === "failed"
          ? item.status
          : "failed";

      const updated: SuggestionRecord = {
        ...existing,
        status: nextStatus,
        prNumber: prNumber ?? existing.prNumber,
        prUrl: prUrl ?? existing.prUrl,
        commitSha: commitSha ?? existing.commitSha,
        credited: nextStatus === "applied" ? true : existing.credited,
        error:
          nextStatus === "failed"
            ? typeof item.error === "string" && item.error
              ? item.error
              : "Workflow failed"
            : undefined,
        updatedAt: new Date().toISOString(),
      };
      await putSuggestion(env, updated);

      if (nextStatus === "applied") {
        await setEntryNotice(env, updated.locale, updated.entryId, {
          suggestionId: updated.id,
          status: "applied",
          suggested: updated.suggested,
          authorName: updated.authorName,
          prNumber: updated.prNumber,
        });
        await trackPendingSuggestion(env, updated.locale, updated.id, false);
        if (!existing.credited) {
          newlyAppliedRecords.push(updated);
        }
        if (updated.channelId && updated.messageId) {
          await deleteChannelMessage(env, updated.channelId, updated.messageId);
          touchedChannels.add(updated.channelId);
        }
      } else if (nextStatus === "unchanged") {
        await clearEntryNotice(env, updated.locale, updated.entryId);
        await trackPendingSuggestion(env, updated.locale, updated.id, false);
        if (updated.channelId && updated.messageId) {
          await deleteChannelMessage(env, updated.channelId, updated.messageId);
          touchedChannels.add(updated.channelId);
        }
      } else {
        await clearEntryNotice(env, updated.locale, updated.entryId);
        if (updated.channelId) {
          if (updated.messageId) {
            await editChannelMessage(
              env,
              updated.channelId,
              updated.messageId,
              buildSuggestionCard(updated, getUiCopy("en")),
            );
          } else {
            const posted = await postChannelMessage(
              env,
              updated.channelId,
              buildSuggestionCard(updated, getUiCopy("en")),
            );
            updated.messageId = posted.id;
            await putSuggestion(env, updated);
          }
        }
      }
      updatedCount += 1;
    }

    if (newlyAppliedRecords.length > 0) {
      await recordApprovedSuggestions(
        env,
        newlyAppliedRecords.map((rec) => ({ ...rec, credited: false })),
      );
    }

    for (const channelId of touchedChannels) {
      await maybeClearStickyPanel(env, channelId);
    }

    if (processedIds.length > 0) {
      await removeApprovedQueueIds(env, body.locale, processedIds);
    }

    return jsonResponse({ ok: true, updated: updatedCount });
  }

  if (pathname === "/internal/apply-result") {
    const payload = parsed as Partial<ApplyResultPayload>;
    if (typeof payload.suggestion_id !== "string" || !payload.suggestion_id) {
      return jsonResponse({ error: "Missing suggestion_id" }, 400);
    }
    const existing = await getSuggestion(env, payload.suggestion_id);
    if (!existing) {
      return jsonResponse({ ok: true, skipped: "not_found" });
    }

    const nextStatus =
      payload.status === "applied" || payload.status === "unchanged" || payload.status === "failed"
        ? payload.status
        : "failed";

    const updated: SuggestionRecord = {
      ...existing,
      status: nextStatus,
      prNumber: typeof payload.pr_number === "number" ? payload.pr_number : existing.prNumber,
      prUrl: typeof payload.pr_url === "string" && payload.pr_url ? payload.pr_url : existing.prUrl,
      commitSha:
        typeof payload.commit_sha === "string" && payload.commit_sha
          ? payload.commit_sha
          : existing.commitSha,
      credited: nextStatus === "applied" ? true : existing.credited,
      error: nextStatus === "failed" ? (payload.error ?? "Workflow failed") : undefined,
      updatedAt: new Date().toISOString(),
    };
    await putSuggestion(env, updated);

    if (nextStatus === "applied") {
      await setEntryNotice(env, updated.locale, updated.entryId, {
        suggestionId: updated.id,
        status: "applied",
        suggested: updated.suggested,
        authorName: updated.authorName,
        prNumber: updated.prNumber,
      });
      await trackPendingSuggestion(env, updated.locale, updated.id, false);
      if (!existing.credited) {
        await recordApprovedSuggestions(env, [{ ...updated, credited: false }]);
      }
      if (updated.channelId && updated.messageId) {
        await deleteChannelMessage(env, updated.channelId, updated.messageId);
        await maybeClearStickyPanel(env, updated.channelId);
      }
    } else if (nextStatus === "unchanged") {
      await clearEntryNotice(env, updated.locale, updated.entryId);
      await trackPendingSuggestion(env, updated.locale, updated.id, false);
      if (updated.channelId && updated.messageId) {
        await deleteChannelMessage(env, updated.channelId, updated.messageId);
        await maybeClearStickyPanel(env, updated.channelId);
      }
    } else {
      await clearEntryNotice(env, updated.locale, updated.entryId);
      if (updated.channelId) {
        if (updated.messageId) {
          await editChannelMessage(
            env,
            updated.channelId,
            updated.messageId,
            buildSuggestionCard(updated, getUiCopy("en")),
          );
        } else {
          const posted = await postChannelMessage(
            env,
            updated.channelId,
            buildSuggestionCard(updated, getUiCopy("en")),
          );
          updated.messageId = posted.id;
          await putSuggestion(env, updated);
        }
      }
    }
    return jsonResponse({ ok: true, status: nextStatus });
  }

  if (pathname === "/internal/pr-merged") {
    const payload = parsed as Partial<MergeSummaryPayload>;
    if (typeof payload.locale !== "string" || !isLocaleCode(payload.locale)) {
      return jsonResponse({ error: "Invalid locale in merge payload" }, 400);
    }
    const channelId = resolveTargetChannelId(env, payload.locale);
    if (!channelId) {
      return jsonResponse({ ok: true, skipped: "no_channel_configured" });
    }
    const normalized: MergeSummaryPayload = {
      locale: payload.locale,
      slug: typeof payload.slug === "string" ? payload.slug : "",
      count: typeof payload.count === "number" ? payload.count : 0,
      contributors: Array.isArray(payload.contributors) ? payload.contributors : [],
      pr_number: typeof payload.pr_number === "number" ? payload.pr_number : undefined,
      pr_url: typeof payload.pr_url === "string" ? payload.pr_url : undefined,
    };
    await postChannelMessage(env, channelId, buildMergedNotice(normalized, getUiCopy("en")));
    return jsonResponse({ ok: true, channelId });
  }

  return jsonResponse({ error: "Unknown internal endpoint" }, 404);
}

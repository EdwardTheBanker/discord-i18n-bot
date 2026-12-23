import {
  formatAutocompleteChoice,
  formatEntryArea,
  formatSelectOption,
  searchCatalog,
} from "../catalog/search";
import {
  checkAndSetCooldown,
  clearEntryNotice,
  enqueueApprovedSuggestion,
  getCatalog,
  getDraft,
  getEntryNotice,
  getPendingIds,
  getStickyPanelMessageId,
  getSuggestion,
  getTranslatorStats,
  getUserLocale,
  putDraft,
  putSuggestion,
  setEntryNotice,
  setLeaderboardPanelMessageId,
  setLeaderboardPanelSignature,
  setStickyPanelMessageId,
  setUserLocale,
  setWelcomePanelMessageId,
  setWelcomePanelSignature,
  trackPendingSuggestion,
} from "../catalog/store";
import {
  detectLocaleFromDiscord,
  formatLocaleLabel,
  isLocaleCode,
  LOCALES,
} from "../locales";
import { listOpenCommunityPrs, triggerApplyDispatch } from "../github/client";
import { canReviewLocale, isServerAdmin } from "../review/permissions";
import { resolveTargetChannelId } from "../review/routing";
import type {
  ActiveEntryNotice,
  CatalogEntry,
  DiscordButton,
  DiscordInteraction,
  DiscordInteractionResponse,
  DiscordModalComponent,
  DiscordModalTopComponent,
  DiscordOption,
  Env,
  LocaleCode,
  SuggestionRecord,
} from "../types";
import { formatCopy, getUiCopy, type UiCopy } from "../ui-copy";
import {
  computeSinglePlaceholderAutoFix,
  extractPlaceholders,
  validateSuggestion,
} from "../validation/i18n";
import {
  deleteChannelMessage,
  editChannelMessage,
  editOriginalInteractionResponse,
  pinChannelMessage,
  postChannelMessage,
  sendDirectMessage,
} from "./api";
import {
  buildLanguagePicker,
  buildLanguageSelectOptions,
  buildLeaderboardPanel,
  buildPreviewMessage,
  buildRejectionDm,
  buildStickyPanel,
  buildSuggestionCard,
  buildWelcomePanel,
  MISSING_LANGUAGE_VALUE,
} from "./embeds";
import {
  getTranslatorRoleThreshold,
  leaderboardPanelSignature,
  maybeClearStickyPanel,
  welcomePanelSignature,
} from "../recognition";

const INTERACTION_PONG = 1;
const INTERACTION_COMMAND = 2;
const INTERACTION_COMPONENT = 3;
const INTERACTION_AUTOCOMPLETE = 4;
const INTERACTION_MODAL_SUBMIT = 5;

const RESPONSE_PONG = 1;
const RESPONSE_CHANNEL_MESSAGE = 4;
const RESPONSE_DEFERRED_CHANNEL_MESSAGE = 5;
const RESPONSE_UPDATE_MESSAGE = 7;
const RESPONSE_AUTOCOMPLETE = 8;
const RESPONSE_MODAL = 9;

const FLAG_EPHEMERAL = 64;

function ephemeralText(content: string): DiscordInteractionResponse {
  return {
    type: RESPONSE_CHANNEL_MESSAGE,
    data: {
      content,
      flags: FLAG_EPHEMERAL,
      allowed_mentions: { parse: [] },
    },
  };
}

function missingLanguageResponse(env: Env, copy: UiCopy): DiscordInteractionResponse {
  const ideasChannel = env.IDEAS_CHANNEL_ID?.trim()
    ? `<#${env.IDEAS_CHANNEL_ID.trim()}>`
    : "**#ideas**";
  return ephemeralText(`🌍 ${formatCopy(copy.missingLanguageReply, { ideasChannel })}`);
}

function getActor(interaction: DiscordInteraction): { id: string; name: string } {
  const user = interaction.member?.user ?? interaction.user;
  const id = user?.id ?? "0";
  const name = user?.username ?? user?.global_name ?? "discord-user";
  return { id, name };
}

function getOptionString(options: readonly DiscordOption[] | undefined, name: string): string | null {
  if (!options) {
    return null;
  }
  const found = options.find((opt) => opt.name === name);
  return typeof found?.value === "string" ? found.value : null;
}

interface ExtractedModalFields {
  text: Record<string, string>;
  selects: Record<string, string[]>;
}

/**
 * Supports both modern Modal Labels (`type: 18`, with nested `component`)
 * and legacy Action Rows (`type: 1`, with nested `components`).
 */
export function extractModalFields(
  components: readonly DiscordModalComponent[] | undefined,
): ExtractedModalFields {
  const text: Record<string, string> = {};
  const selects: Record<string, string[]> = {};
  if (!components) {
    return { text, selects };
  }
  for (const item of components) {
    if (item.component?.custom_id) {
      if (typeof item.component.value === "string") {
        text[item.component.custom_id] = item.component.value;
      }
      if (Array.isArray(item.component.values)) {
        selects[item.component.custom_id] = item.component.values;
      }
    }
    if (item.custom_id) {
      if (typeof item.value === "string") {
        text[item.custom_id] = item.value;
      }
      if (Array.isArray(item.values)) {
        selects[item.custom_id] = item.values;
      }
    }
    if (item.components) {
      for (const child of item.components) {
        if (child.custom_id) {
          if (typeof child.value === "string") {
            text[child.custom_id] = child.value;
          }
          if (Array.isArray(child.values)) {
            selects[child.custom_id] = child.values;
          }
        }
      }
    }
  }
  return { text, selects };
}

function shortId(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function clipText(text: string, maxLen: number): string {
  const clean = text.trim();
  return clean.length <= maxLen ? clean : clean.slice(0, Math.max(1, maxLen - 1)) + "…";
}

async function resolveUserLocale(
  env: Env,
  interaction: DiscordInteraction,
  explicit?: string | null,
): Promise<LocaleCode | null> {
  if (explicit && isLocaleCode(explicit)) {
    return explicit;
  }
  const actor = getActor(interaction);
  const saved = await getUserLocale(env, actor.id);
  if (saved && isLocaleCode(saved)) {
    return saved;
  }
  return detectLocaleFromDiscord(interaction.locale);
}

function buildSearchModal(copy: UiCopy, locale: LocaleCode | null): DiscordInteractionResponse {
  const components: DiscordModalTopComponent[] = [];

  if (!locale) {
    components.push({
      type: 18,
      label: copy.languageFieldLabel.slice(0, 45),
      description: copy.languageFieldDesc.slice(0, 100),
      component: {
        type: 3,
        custom_id: "locale",
        placeholder: copy.pickLanguagePrompt.slice(0, 100),
        options: buildLanguageSelectOptions(copy, null),
        required: true,
      },
    });
  }

  components.push({
    type: 18,
    label: copy.searchInputLabel.slice(0, 45),
    description: copy.searchInputDesc.slice(0, 100),
    component: {
      type: 4,
      custom_id: "query",
      style: 1,
      placeholder: copy.searchInputPlaceholder.slice(0, 100),
      required: true,
      min_length: 1,
      max_length: 120,
    },
  });

  const title = locale
    ? formatCopy(copy.searchModalTitle, { lang: formatLocaleLabel(locale) }).slice(0, 45)
    : copy.searchModalTitleGeneric.slice(0, 45);

  return {
    type: RESPONSE_MODAL,
    data: {
      custom_id: locale ? `modal:search:${locale}` : "modal:search:__pick__",
      title,
      components,
    },
  };
}

function buildReadOnlyContextMarkdown(
  copy: UiCopy,
  locale: LocaleCode,
  enText: string,
  currentText: string,
  areaLabel: string,
  existingNotice?: ActiveEntryNotice | null,
): string {
  const langLabel = formatLocaleLabel(locale);
  const placeholders = extractPlaceholders(enText);
  const lines = [
    `**🇬🇧 English:** ${clipText(enText, 600)}`,
    `**${langLabel}:** ${clipText(currentText, 600)}`,
  ];
  if (existingNotice && existingNotice.suggested !== currentText) {
    const noticeLine =
      existingNotice.status === "applied" && existingNotice.prNumber
        ? formatCopy(copy.existingPrNotice, {
            prNumber: existingNotice.prNumber,
            text: clipText(existingNotice.suggested, 180),
          })
        : formatCopy(copy.existingPendingNotice, {
            author: existingNotice.authorName,
            text: clipText(existingNotice.suggested, 180),
          });
    lines.push(`ℹ️ ${noticeLine}`);
  }
  if (placeholders.length > 0) {
    const tokens = placeholders.map((p) => `\`{${p}}\``).join(", ");
    lines.push(`⚠️ ${formatCopy(copy.previewPlaceholderWarning, { tokens })}`);
  }
  if (areaLabel) {
    lines.push(`-# ${areaLabel}`);
  }
  return clipText(lines.join("\n"), 1800);
}

function buildSuggestModal(
  copy: UiCopy,
  locale: LocaleCode,
  entry: CatalogEntry,
  prefillValue: string,
  prefillReason = "",
  customIdOverride?: string,
  titleOverride?: string,
  existingNotice?: ActiveEntryNotice | null,
): DiscordInteractionResponse {
  const langLabel = formatLocaleLabel(locale);
  const contextMd = buildReadOnlyContextMarkdown(
    copy,
    locale,
    entry.e,
    entry.v,
    `${formatEntryArea(entry)} • ${entry.k}`,
    existingNotice,
  );

  return {
    type: RESPONSE_MODAL,
    data: {
      custom_id: customIdOverride ?? `modal:suggest:${locale}:${entry.id}`,
      title: (titleOverride ?? formatCopy(copy.suggestModalTitle, { lang: langLabel })).slice(0, 45),
      components: [
        {
          type: 10,
          content: contextMd,
        },
        {
          type: 18,
          label: copy.suggestInputLabel.slice(0, 45),
          description: copy.suggestInputDesc.slice(0, 100),
          component: {
            type: 4,
            custom_id: "value",
            style: 2,
            required: true,
            min_length: 1,
            max_length: 4000,
            value: prefillValue.slice(0, 4000),
          },
        },
        {
          type: 18,
          label: copy.reasonInputLabel.slice(0, 45),
          component: {
            type: 4,
            custom_id: "reason",
            style: 1,
            placeholder: copy.reasonInputPlaceholder.slice(0, 100),
            required: false,
            max_length: 250,
            value: prefillReason.slice(0, 250),
          },
        },
      ],
    },
  };
}

function formatValidationError(
  copy: UiCopy,
  err: Extract<ReturnType<typeof validateSuggestion>, { ok: false }>,
): string {
  switch (err.reason) {
    case "empty":
      return `❌ ${copy.errEmpty}`;
    case "unchanged":
      return `ℹ️ ${copy.errUnchanged}`;
    case "control_chars":
      return `❌ ${copy.errControlChars}`;
    case "too_long":
      return `❌ ${formatCopy(copy.errTooLong, { max: err.maxLength ?? 4000 })}`;
    case "placeholder_mismatch": {
      const parts: string[] = [];
      if (err.missingPlaceholders && err.missingPlaceholders.length > 0) {
        parts.push(
          formatCopy(copy.errPlaceholderMissing, {
            tokens: err.missingPlaceholders.map((t) => `\`{${t}}\``).join(", "),
          }),
        );
      }
      if (err.extraPlaceholders && err.extraPlaceholders.length > 0) {
        parts.push(
          formatCopy(copy.errPlaceholderExtra, {
            tokens: err.extraPlaceholders.map((t) => `\`{${t}}\``).join(", "),
          }),
        );
      }
      parts.push(copy.errPlaceholderTranslatedHint);
      return `⚠️ ${parts.join("\n")}`;
    }
  }
}

async function refreshStickyPanel(env: Env, channelId: string): Promise<void> {
  try {
    const previousStickyId = await getStickyPanelMessageId(env, channelId);
    if (previousStickyId) {
      await deleteChannelMessage(env, channelId, previousStickyId);
    }
    const posted = await postChannelMessage(env, channelId, buildStickyPanel(getUiCopy("en")));
    await setStickyPanelMessageId(env, channelId, posted.id);
  } catch {
    // Non-fatal: the pinned panel remains available even if sticky refresh hits rate limits.
  }
}

async function publishNewSuggestion(
  env: Env,
  ctx: ExecutionContext,
  copy: UiCopy,
  actor: { id: string; name: string },
  locale: LocaleCode,
  entry: CatalogEntry,
  normalizedValue: string,
  reason: string,
  fallbackChannelId: string | undefined,
): Promise<DiscordInteractionResponse> {
  const waitSeconds = await checkAndSetCooldown(env, actor.id);
  if (waitSeconds > 0) {
    return ephemeralText(`⏳ ${formatCopy(copy.errCooldown, { seconds: waitSeconds })}`);
  }

  const channelId = resolveTargetChannelId(env, locale) ?? fallbackChannelId ?? null;
  if (!channelId) {
    return ephemeralText(`⚠️ ${copy.errNoChannelConfigured}`);
  }

  const suggestionId = shortId();
  const now = new Date().toISOString();
  const record: SuggestionRecord = {
    id: suggestionId,
    locale,
    crate: entry.c,
    key: entry.k,
    entryId: entry.id,
    context: entry.ctx,
    en: entry.e,
    current: entry.v,
    suggested: normalizedValue,
    reason,
    authorId: actor.id,
    authorName: actor.name,
    channelId,
    messageId: "",
    status: "pending",
    createdAt: now,
    updatedAt: now,
  };

  const posted = await postChannelMessage(env, channelId, buildSuggestionCard(record, getUiCopy("en")));
  record.messageId = posted.id;
  await putSuggestion(env, record);
  await setEntryNotice(env, locale, entry.id, {
    suggestionId,
    status: "pending",
    suggested: normalizedValue,
    authorName: actor.name,
  });
  await trackPendingSuggestion(env, locale, suggestionId, true);
  ctx.waitUntil(refreshStickyPanel(env, channelId));

  return {
    type: RESPONSE_CHANNEL_MESSAGE,
    data: {
      content: `✅ ${formatCopy(copy.submittedOk, { channelId })}`,
      components: [
        {
          type: 1,
          components: [
            {
              type: 2,
              style: 1,
              label: `🌍 ${copy.btnSuggestAnother}`,
              custom_id: `search:again:${locale}`,
            },
            {
              type: 2,
              style: 2,
              label: `✏️ ${copy.btnEditMine}`,
              custom_id: `author:edit:${suggestionId}`,
            },
            {
              type: 2,
              style: 4,
              label: `🗑️ ${copy.btnCancelMine}`,
              custom_id: `author:cancel:${suggestionId}`,
            },
          ],
        },
      ],
      flags: FLAG_EPHEMERAL,
      allowed_mentions: { parse: [] },
    },
  };
}

async function handleAutocomplete(
  env: Env,
  interaction: DiscordInteraction,
): Promise<DiscordInteractionResponse> {
  const options = interaction.data?.options;
  const explicitLang = getOptionString(options, "language");
  const query = getOptionString(options, "text") ?? "";
  const locale = await resolveUserLocale(env, interaction, explicitLang);
  if (!locale) {
    return {
      type: RESPONSE_AUTOCOMPLETE,
      data: { choices: [] },
    };
  }
  const catalog = await getCatalog(env, locale);
  if (!catalog) {
    return {
      type: RESPONSE_AUTOCOMPLETE,
      data: { choices: [] },
    };
  }
  const matches = searchCatalog(catalog.bundle.entries, query, 25);
  return {
    type: RESPONSE_AUTOCOMPLETE,
    data: {
      choices: matches.map((m) => formatAutocompleteChoice(m.entry)),
    },
  };
}

async function handleTranslateCommand(
  env: Env,
  interaction: DiscordInteraction,
): Promise<DiscordInteractionResponse> {
  const copy = getUiCopy(interaction.locale);
  const options = interaction.data?.options;
  const explicitLang = getOptionString(options, "language");
  const textParam = (getOptionString(options, "text") ?? "").trim();

  const locale = await resolveUserLocale(env, interaction, explicitLang);
  if (!locale) {
    return buildSearchModal(copy, null);
  }
  if (explicitLang && isLocaleCode(explicitLang)) {
    const actor = getActor(interaction);
    await setUserLocale(env, actor.id, explicitLang);
  }

  const catalog = await getCatalog(env, locale);
  if (!catalog) {
    return ephemeralText(
      `⚠️ ${formatCopy(copy.errCatalogNotSynced, { lang: formatLocaleLabel(locale) })}`,
    );
  }

  // Exact autocomplete choice opens the editor modal directly (1 step, no preview hop!).
  const directEntry = catalog.byId.get(textParam);
  if (directEntry) {
    const notice = await getEntryNotice(env, locale, directEntry.id);
    return buildSuggestModal(copy, locale, directEntry, directEntry.v, "", undefined, undefined, notice);
  }

  // Fallback when user hit Enter without picking an autocomplete option.
  const matches = searchCatalog(catalog.bundle.entries, textParam, 25);
  if (matches.length === 0) {
    return ephemeralText(
      formatCopy(copy.searchNoResults, { query: textParam || "…", lang: formatLocaleLabel(locale) }),
    );
  }
  if (matches.length === 1 && matches[0]) {
    const notice = await getEntryNotice(env, locale, matches[0].entry.id);
    return buildSuggestModal(copy, locale, matches[0].entry, matches[0].entry.v, "", undefined, undefined, notice);
  }
  return {
    type: RESPONSE_CHANNEL_MESSAGE,
    data: {
      content: formatCopy(copy.searchSelectHeader, {
        lang: formatLocaleLabel(locale),
        query: textParam,
      }),
      components: [
        {
          type: 1,
          components: [
            {
              type: 3,
              custom_id: `search:pick:${locale}`,
              placeholder: copy.searchSelectPlaceholder.slice(0, 100),
              options: matches.map((m) => formatSelectOption(m.entry)),
            },
          ],
        },
        {
          type: 1,
          components: [
            { type: 2, style: 2, label: `🔍 ${copy.btnSearchAgain}`, custom_id: `search:again:${locale}` },
            { type: 2, style: 2, label: `🌐 ${copy.btnChangeLang}`, custom_id: "panel:lang" },
          ],
        },
      ],
      flags: FLAG_EPHEMERAL,
      allowed_mentions: { parse: [] },
    },
  };
}

async function handleTranslateStatusCommand(
  env: Env,
  interaction: DiscordInteraction,
  ctx: ExecutionContext,
): Promise<DiscordInteractionResponse> {
  const copy = getUiCopy(interaction.locale);
  const explicitLang = getOptionString(interaction.data?.options, "language");
  const filterLocale = explicitLang && isLocaleCode(explicitLang) ? explicitLang : undefined;

  ctx.waitUntil(
    (async () => {
      try {
        const prs = await listOpenCommunityPrs(env, filterLocale);
        const targetLocales = filterLocale ? [filterLocale] : LOCALES.map((l) => l.code);
        const pendingEntries: Array<{ locale: LocaleCode; count: number }> = [];
        for (const loc of targetLocales) {
          const ids = await getPendingIds(env, loc);
          if (ids.length > 0) {
            pendingEntries.push({ locale: loc, count: ids.length });
          }
        }

        const prLines =
          prs.length > 0
            ? prs.map((pr) => `• **${pr.branch}** — [#${pr.number}](${pr.htmlUrl})${pr.draft ? " *(Draft)*" : ""}`)
            : [copy.statusNoPr];

        const fields = [{ name: "GitHub Draft PRs", value: prLines.join("\n").slice(0, 1024) }];

        if (pendingEntries.length > 0) {
          fields.push({
            name: "Pending in Discord",
            value: pendingEntries
              .map((p) => `• ${formatLocaleLabel(p.locale)}: **${p.count}**`)
              .join("\n")
              .slice(0, 1024),
          });
        }

        if (filterLocale) {
          const cat = await getCatalog(env, filterLocale);
          fields.push({
            name: "Catalog sync",
            value: cat
              ? `${cat.bundle.count} strings • \`${cat.bundle.sha.slice(0, 7) || "unknown"}\` (${cat.bundle.generated_at})`
              : "Not synced yet",
          });
        }

        await editOriginalInteractionResponse(env.DISCORD_APP_ID, interaction.token, {
          embeds: [
            {
              title: `📊 ${copy.statusTitle}`,
              color: 0xff6b2c,
              fields,
            },
          ],
          flags: FLAG_EPHEMERAL,
        });
      } catch (err) {
        await editOriginalInteractionResponse(env.DISCORD_APP_ID, interaction.token, {
          content: `⚠️ Failed to query status: ${err instanceof Error ? err.message : String(err)}`,
          flags: FLAG_EPHEMERAL,
        });
      }
    })(),
  );

  return {
    type: RESPONSE_DEFERRED_CHANNEL_MESSAGE,
    data: { flags: FLAG_EPHEMERAL },
  };
}

function handleTranslateSetupCommand(
  env: Env,
  interaction: DiscordInteraction,
  ctx: ExecutionContext,
): DiscordInteractionResponse {
  if (!isServerAdmin(interaction.member)) {
    return ephemeralText("❌ Only server administrators can post the translation panel.");
  }
  const channelId = interaction.channel_id;
  if (!channelId) {
    return ephemeralText("❌ Could not detect current channel.");
  }

  ctx.waitUntil(
    (async () => {
      try {
        const stats = await getTranslatorStats(env);
        const nowIso = new Date().toISOString();
        const board = await postChannelMessage(
          env,
          channelId,
          buildLeaderboardPanel(stats, getTranslatorRoleThreshold(env), nowIso),
        );
        await setLeaderboardPanelMessageId(env, channelId, board.id);
        await setLeaderboardPanelSignature(env, channelId, leaderboardPanelSignature(nowIso));

        const posted = await postChannelMessage(
          env,
          channelId,
          buildWelcomePanel(getUiCopy("en"), env.BUG_REPORTS_CHANNEL_ID),
        );
        await setWelcomePanelMessageId(env, channelId, posted.id);
        await setWelcomePanelSignature(env, channelId, welcomePanelSignature());
        const pinned = await pinChannelMessage(env, channelId, posted.id);
        await editOriginalInteractionResponse(interaction.application_id, interaction.token, {
          content: pinned
            ? `✅ Leaderboard posted and translation guide pinned below it in <#${channelId}>.`
            : `✅ Leaderboard and translation guide posted in <#${channelId}>. Pin the guide manually (or grant Manage Messages) so newcomers always see it!`,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed to post translation panel.";
        await editOriginalInteractionResponse(interaction.application_id, interaction.token, {
          content: `❌ ${msg}`,
        });
      }
    })(),
  );

  return {
    type: RESPONSE_DEFERRED_CHANNEL_MESSAGE,
    data: { flags: FLAG_EPHEMERAL },
  };
}

async function triggerApplyInBackground(
  env: Env,
  record: SuggestionRecord,
  reviewerId: string,
  reviewerName: string,
): Promise<void> {
  try {
    await enqueueApprovedSuggestion(env, record.locale, record.id);
    await triggerApplyDispatch(env, {
      suggestion_id: record.id,
      locale: record.locale,
      crate: record.crate,
      key: record.key,
      value: record.suggested,
      author: record.authorName,
      author_id: record.authorId,
      reviewer: reviewerName,
    });
  } catch (err) {
    const failed: SuggestionRecord = {
      ...record,
      status: "failed",
      reviewerId,
      reviewerName,
      error: err instanceof Error ? err.message : "Failed to dispatch GitHub Actions workflow.",
      updatedAt: new Date().toISOString(),
    };
    if (failed.channelId) {
      if (failed.messageId) {
        try {
          await editChannelMessage(
            env,
            failed.channelId,
            failed.messageId,
            buildSuggestionCard(failed, getUiCopy("en")),
          );
        } catch {
          const posted = await postChannelMessage(
            env,
            failed.channelId,
            buildSuggestionCard(failed, getUiCopy("en")),
          );
          failed.messageId = posted.id;
        }
      } else {
        const posted = await postChannelMessage(
          env,
          failed.channelId,
          buildSuggestionCard(failed, getUiCopy("en")),
        );
        failed.messageId = posted.id;
      }
    }
    await putSuggestion(env, failed);
  }
}

async function handleComponent(
  env: Env,
  interaction: DiscordInteraction,
  ctx: ExecutionContext,
): Promise<DiscordInteractionResponse> {
  const copy = getUiCopy(interaction.locale);
  const customId = interaction.data?.custom_id ?? "";
  const actor = getActor(interaction);

  if (customId === "panel:suggest") {
    const locale = await resolveUserLocale(env, interaction);
    // Opens the search modal directly (with inline language select only when locale is unknown!).
    return buildSearchModal(copy, locale);
  }

  if (customId === "panel:lang") {
    const current = await resolveUserLocale(env, interaction);
    return {
      type: RESPONSE_CHANNEL_MESSAGE,
      data: buildLanguagePicker(copy, "save", current),
    };
  }

  if (customId.startsWith("lang:pick:")) {
    const nextAction = customId.split(":")[2];
    const selected = interaction.data?.values?.[0];
    if (selected === MISSING_LANGUAGE_VALUE) {
      return missingLanguageResponse(env, copy);
    }
    if (!selected || !isLocaleCode(selected)) {
      return ephemeralText("❌ Invalid language selection.");
    }
    await setUserLocale(env, actor.id, selected);
    if (nextAction === "search") {
      return buildSearchModal(copy, selected);
    }
    return {
      type: RESPONSE_UPDATE_MESSAGE,
      data: {
        content: `✅ ${formatCopy(copy.languageSaved, { lang: formatLocaleLabel(selected) })}`,
        components: [
          {
            type: 1,
            components: [
              {
                type: 2,
                style: 1,
                label: `🌍 ${copy.btnSuggest}`,
                custom_id: `search:again:${selected}`,
              },
            ],
          },
        ],
        allowed_mentions: { parse: [] },
      },
    };
  }

  if (customId.startsWith("search:again:")) {
    const locale = customId.split(":")[2];
    if (!locale || !isLocaleCode(locale)) {
      return ephemeralText("❌ Invalid language.");
    }
    return buildSearchModal(copy, locale);
  }

  if (customId.startsWith("search:pick:")) {
    const locale = customId.split(":")[2];
    const entryId = interaction.data?.values?.[0];
    if (!locale || !isLocaleCode(locale) || !entryId) {
      return ephemeralText(`❌ ${copy.errNotFound}`);
    }
    const catalog = await getCatalog(env, locale);
    const entry = catalog?.byId.get(entryId);
    if (!entry) {
      return ephemeralText(`❌ ${copy.errNotFound}`);
    }
    // Opens the editor modal directly with read-only EN/Current/placeholder context!
    const notice = await getEntryNotice(env, locale, entry.id);
    return buildSuggestModal(copy, locale, entry, entry.v, "", undefined, undefined, notice);
  }

  if (customId.startsWith("preview:edit:")) {
    const [, , locale, entryId] = customId.split(":");
    if (!locale || !isLocaleCode(locale) || !entryId) {
      return ephemeralText(`❌ ${copy.errNotFound}`);
    }
    const catalog = await getCatalog(env, locale);
    const entry = catalog?.byId.get(entryId);
    if (!entry) {
      return ephemeralText(`❌ ${copy.errNotFound}`);
    }
    const notice = await getEntryNotice(env, locale, entry.id);
    return buildSuggestModal(copy, locale, entry, entry.v, "", undefined, undefined, notice);
  }

  if (customId.startsWith("draft:fix:")) {
    const draftId = customId.slice("draft:fix:".length);
    const draft = await getDraft(env, draftId);
    if (!draft || draft.authorId !== actor.id) {
      return ephemeralText(`⚠️ ${copy.errDraftExpired}`);
    }
    const catalog = await getCatalog(env, draft.locale);
    const entry = catalog?.byId.get(draft.entryId);
    if (!entry) {
      return ephemeralText(`❌ ${copy.errNotFound}`);
    }
    return buildSuggestModal(copy, draft.locale, entry, draft.suggested, draft.reason);
  }

  if (customId.startsWith("draft:autofix:")) {
    const draftId = customId.slice("draft:autofix:".length);
    const draft = await getDraft(env, draftId);
    if (!draft || draft.authorId !== actor.id || !draft.autoFixedValue) {
      return ephemeralText(`⚠️ ${copy.errDraftExpired}`);
    }
    const catalog = await getCatalog(env, draft.locale);
    const entry = catalog?.byId.get(draft.entryId);
    if (!entry) {
      return ephemeralText(`❌ ${copy.errNotFound}`);
    }
    const check = validateSuggestion(draft.autoFixedValue, entry.e, entry.v);
    if (!check.ok) {
      return ephemeralText(formatValidationError(copy, check));
    }
    return publishNewSuggestion(
      env,
      ctx,
      copy,
      actor,
      draft.locale,
      entry,
      check.normalized,
      draft.reason,
      interaction.channel_id,
    );
  }

  if (customId.startsWith("author:")) {
    const [, action, suggestionId] = customId.split(":");
    if (!suggestionId) {
      return ephemeralText("❌ Missing suggestion ID.");
    }
    const record = await getSuggestion(env, suggestionId);
    if (!record) {
      return ephemeralText("❌ Suggestion not found.");
    }
    if (record.authorId !== actor.id || record.status !== "pending") {
      return ephemeralText(`🔒 ${copy.errNotAuthorOrLocked}`);
    }

    if (action === "edit") {
      const catalog = await getCatalog(env, record.locale);
      const entry: CatalogEntry = catalog?.byId.get(record.entryId) ?? {
        id: record.entryId,
        c: record.crate,
        k: record.key,
        ctx: record.context,
        e: record.en,
        v: record.current,
      };
      return buildSuggestModal(
        copy,
        record.locale,
        entry,
        record.suggested,
        record.reason,
        `modal:author_edit:${record.id}`,
        copy.editOwnModalTitle,
      );
    }

    if (action === "cancel" || action === "card_cancel") {
      const cancelled: SuggestionRecord = {
        ...record,
        status: "rejected",
        reviewerId: actor.id,
        reviewerName: actor.name,
        rejectReason: "Cancelled by author",
        updatedAt: new Date().toISOString(),
      };
      await putSuggestion(env, cancelled);
      await clearEntryNotice(env, record.locale, record.entryId);
      await trackPendingSuggestion(env, record.locale, record.id, false);
      if (record.channelId && record.messageId) {
        await deleteChannelMessage(env, record.channelId, record.messageId);
        await maybeClearStickyPanel(env, record.channelId);
      }
      if (action === "card_cancel") {
        return ephemeralText(`🗑️ ${copy.cancelledOwnOk}`);
      }
      return {
        type: RESPONSE_UPDATE_MESSAGE,
        data: {
          content: `🗑️ ${copy.cancelledOwnOk}`,
          components: [
            {
              type: 1,
              components: [
                {
                  type: 2,
                  style: 1,
                  label: `🌍 ${copy.btnSuggestAnother}`,
                  custom_id: `search:again:${record.locale}`,
                },
              ],
            },
          ],
          allowed_mentions: { parse: [] },
        },
      };
    }
  }

  if (customId.startsWith("rev:")) {
    const [, action, suggestionId] = customId.split(":");
    if (!suggestionId) {
      return ephemeralText("❌ Missing suggestion ID.");
    }
    const record = await getSuggestion(env, suggestionId);
    if (!record) {
      return ephemeralText("❌ Suggestion record expired or not found.");
    }
    if (!canReviewLocale(env, interaction.member, record.locale)) {
      return ephemeralText(
        `🔒 ${formatCopy(copy.errNoPermission, { lang: formatLocaleLabel(record.locale) })}`,
      );
    }

    if (action === "approve" || action === "retry") {
      const allowedStatus = action === "retry" ? "failed" : "pending";
      if (record.status !== allowedStatus) {
        return ephemeralText(formatCopy(copy.errAlreadyProcessed, { status: record.status }));
      }
      const prevMessageId = record.messageId;
      const applying: SuggestionRecord = {
        ...record,
        messageId: "",
        status: "applying",
        reviewerId: actor.id,
        reviewerName: actor.name,
        error: undefined,
        updatedAt: new Date().toISOString(),
      };
      await putSuggestion(env, applying);
      await enqueueApprovedSuggestion(env, applying.locale, applying.id);
      await trackPendingSuggestion(env, applying.locale, applying.id, false);
      if (applying.channelId && prevMessageId) {
        await deleteChannelMessage(env, applying.channelId, prevMessageId);
        ctx.waitUntil(maybeClearStickyPanel(env, applying.channelId));
      }
      ctx.waitUntil(triggerApplyInBackground(env, applying, actor.id, actor.name));
      return ephemeralText(
        `✅ Approved \`${applying.id}\` — queued for the ${formatLocaleLabel(applying.locale)} Draft PR.`,
      );
    }

    if (action === "edit") {
      if (record.status !== "pending") {
        return ephemeralText(formatCopy(copy.errAlreadyProcessed, { status: record.status }));
      }
      const contextMd = buildReadOnlyContextMarkdown(
        copy,
        record.locale,
        record.en,
        record.current,
        `${record.crate} • ${record.key}`,
      );
      return {
        type: RESPONSE_MODAL,
        data: {
          custom_id: `modal:rev_edit:${record.id}`,
          title: formatCopy(copy.editModalTitle, { lang: formatLocaleLabel(record.locale) }).slice(
            0,
            45,
          ),
          components: [
            { type: 10, content: contextMd },
            {
              type: 18,
              label: copy.suggestInputLabel.slice(0, 45),
              component: {
                type: 4,
                custom_id: "value",
                style: 2,
                required: true,
                min_length: 1,
                max_length: 4000,
                value: record.suggested.slice(0, 4000),
              },
            },
          ],
        },
      };
    }

    if (action === "reject") {
      if (record.status !== "pending" && record.status !== "failed") {
        return ephemeralText(formatCopy(copy.errAlreadyProcessed, { status: record.status }));
      }
      return {
        type: RESPONSE_MODAL,
        data: {
          custom_id: `modal:rev_reject:${record.id}`,
          title: copy.rejectModalTitle.slice(0, 45),
          components: [
            {
              type: 18,
              label: copy.rejectReasonLabel.slice(0, 45),
              component: {
                type: 4,
                custom_id: "reason",
                style: 1,
                required: false,
                max_length: 250,
              },
            },
          ],
        },
      };
    }
  }

  return ephemeralText("❌ Unknown action.");
}

async function handleModalSubmit(
  env: Env,
  interaction: DiscordInteraction,
  ctx: ExecutionContext,
): Promise<DiscordInteractionResponse> {
  const copy = getUiCopy(interaction.locale);
  const customId = interaction.data?.custom_id ?? "";
  const { text: values, selects } = extractModalFields(interaction.data?.components);
  const actor = getActor(interaction);

  if (customId.startsWith("modal:search:")) {
    const rawLocale = customId.slice("modal:search:".length);
    const chosenLocale = rawLocale === "__pick__" ? (selects.locale?.[0] ?? "") : rawLocale;
    if (chosenLocale === MISSING_LANGUAGE_VALUE) {
      return missingLanguageResponse(env, copy);
    }
    if (!isLocaleCode(chosenLocale)) {
      return ephemeralText("❌ Invalid language.");
    }
    if (rawLocale === "__pick__") {
      await setUserLocale(env, actor.id, chosenLocale);
    }

    const query = (values.query ?? "").trim();
    const catalog = await getCatalog(env, chosenLocale);
    if (!catalog) {
      return ephemeralText(
        `⚠️ ${formatCopy(copy.errCatalogNotSynced, { lang: formatLocaleLabel(chosenLocale) })}`,
      );
    }
    const matches = searchCatalog(catalog.bundle.entries, query, 25);
    if (matches.length === 0) {
      return {
        type: RESPONSE_CHANNEL_MESSAGE,
        data: {
          content: formatCopy(copy.searchNoResults, {
            query: query || "…",
            lang: formatLocaleLabel(chosenLocale),
          }),
          components: [
            {
              type: 1,
              components: [
                { type: 2, style: 1, label: `🔍 ${copy.btnSearchAgain}`, custom_id: `search:again:${chosenLocale}` },
                { type: 2, style: 2, label: `🌐 ${copy.btnChangeLang}`, custom_id: "panel:lang" },
              ],
            },
          ],
          flags: FLAG_EPHEMERAL,
          allowed_mentions: { parse: [] },
        },
      };
    }

    if (matches.length === 1 && matches[0]) {
      return {
        type: RESPONSE_CHANNEL_MESSAGE,
        data: buildPreviewMessage(copy, chosenLocale, matches[0].entry),
      };
    }

    return {
      type: RESPONSE_CHANNEL_MESSAGE,
      data: {
        content: formatCopy(copy.searchSelectHeader, {
          lang: formatLocaleLabel(chosenLocale),
          query,
        }),
        components: [
          {
            type: 1,
            components: [
              {
                type: 3,
                custom_id: `search:pick:${chosenLocale}`,
                placeholder: copy.searchSelectPlaceholder.slice(0, 100),
                options: matches.map((m) => formatSelectOption(m.entry)),
              },
            ],
          },
          {
            type: 1,
            components: [
              { type: 2, style: 2, label: `🔍 ${copy.btnSearchAgain}`, custom_id: `search:again:${chosenLocale}` },
              { type: 2, style: 2, label: `🌐 ${copy.btnChangeLang}`, custom_id: "panel:lang" },
            ],
          },
        ],
        flags: FLAG_EPHEMERAL,
        allowed_mentions: { parse: [] },
      },
    };
  }

  if (customId.startsWith("modal:suggest:")) {
    const [, , locale, entryId] = customId.split(":");
    if (!locale || !isLocaleCode(locale) || !entryId) {
      return ephemeralText(`❌ ${copy.errNotFound}`);
    }
    const catalog = await getCatalog(env, locale);
    const entry = catalog?.byId.get(entryId);
    if (!entry) {
      return ephemeralText(`❌ ${copy.errNotFound}`);
    }

    const rawSuggested = values.value ?? "";
    const reason = (values.reason ?? "").trim();
    const validation = validateSuggestion(rawSuggested, entry.e, entry.v);
    if (!validation.ok) {
      if (validation.reason === "placeholder_mismatch") {
        const autoFix = computeSinglePlaceholderAutoFix(rawSuggested, entry.e, entry.v);
        const draftId = shortId();
        await putDraft(env, draftId, {
          locale,
          entryId: entry.id,
          suggested: rawSuggested,
          reason,
          authorId: actor.id,
          createdAt: new Date().toISOString(),
          autoFixedValue: autoFix?.fixedValue,
          autoFixedToToken: autoFix?.toToken,
        });
        const buttons: DiscordButton[] = [];
        if (autoFix) {
          buttons.push({
            type: 2,
            style: 3,
            label: `✨ ${formatCopy(copy.btnAutoFixPlaceholder, { token: autoFix.toToken })}`.slice(0, 80),
            custom_id: `draft:autofix:${draftId}`,
          });
        }
        buttons.push({
          type: 2,
          style: 1,
          label: `✏️ ${copy.btnFixDraft}`,
          custom_id: `draft:fix:${draftId}`,
        });
        return {
          type: RESPONSE_CHANNEL_MESSAGE,
          data: {
            content: formatValidationError(copy, validation),
            components: [{ type: 1, components: buttons }],
            flags: FLAG_EPHEMERAL,
            allowed_mentions: { parse: [] },
          },
        };
      }
      return ephemeralText(formatValidationError(copy, validation));
    }

    return publishNewSuggestion(
      env,
      ctx,
      copy,
      actor,
      locale,
      entry,
      validation.normalized,
      reason,
      interaction.channel_id,
    );
  }

  if (customId.startsWith("modal:author_edit:")) {
    const suggestionId = customId.slice("modal:author_edit:".length);
    const record = await getSuggestion(env, suggestionId);
    if (!record) {
      return ephemeralText("❌ Suggestion not found.");
    }
    if (record.authorId !== actor.id || record.status !== "pending") {
      return ephemeralText(`🔒 ${copy.errNotAuthorOrLocked}`);
    }

    const rawEdited = values.value ?? "";
    const reason = (values.reason ?? record.reason).trim();
    const validation = validateSuggestion(rawEdited, record.en, record.current);
    if (!validation.ok) {
      return ephemeralText(formatValidationError(copy, validation));
    }

    const updated: SuggestionRecord = {
      ...record,
      suggested: validation.normalized,
      reason,
      updatedAt: new Date().toISOString(),
    };
    await putSuggestion(env, updated);
    await setEntryNotice(env, updated.locale, updated.entryId, {
      suggestionId: updated.id,
      status: "pending",
      suggested: updated.suggested,
      authorName: updated.authorName,
    });
    if (updated.channelId && updated.messageId) {
      await editChannelMessage(
        env,
        updated.channelId,
        updated.messageId,
        buildSuggestionCard(updated, getUiCopy("en")),
      );
    }

    return {
      type: RESPONSE_CHANNEL_MESSAGE,
      data: {
        content: `✅ ${formatCopy(copy.updatedOwnOk, { channelId: updated.channelId })}`,
        components: [
          {
            type: 1,
            components: [
              {
                type: 2,
                style: 1,
                label: `🌍 ${copy.btnSuggestAnother}`,
                custom_id: `search:again:${updated.locale}`,
              },
              {
                type: 2,
                style: 2,
                label: `✏️ ${copy.btnEditMine}`,
                custom_id: `author:edit:${updated.id}`,
              },
              {
                type: 2,
                style: 4,
                label: `🗑️ ${copy.btnCancelMine}`,
                custom_id: `author:cancel:${updated.id}`,
              },
            ],
          },
        ],
        flags: FLAG_EPHEMERAL,
        allowed_mentions: { parse: [] },
      },
    };
  }

  if (customId.startsWith("modal:rev_edit:")) {
    const suggestionId = customId.slice("modal:rev_edit:".length);
    const record = await getSuggestion(env, suggestionId);
    if (!record) {
      return ephemeralText("❌ Suggestion not found.");
    }
    if (!canReviewLocale(env, interaction.member, record.locale)) {
      return ephemeralText(
        `🔒 ${formatCopy(copy.errNoPermission, { lang: formatLocaleLabel(record.locale) })}`,
      );
    }
    if (record.status !== "pending") {
      return ephemeralText(formatCopy(copy.errAlreadyProcessed, { status: record.status }));
    }

    const editedValue = values.value ?? "";
    const validation = validateSuggestion(editedValue, record.en, record.current);
    if (!validation.ok) {
      return ephemeralText(formatValidationError(copy, validation));
    }

    const prevMessageId = record.messageId;
    const applying: SuggestionRecord = {
      ...record,
      messageId: "",
      suggested: validation.normalized,
      status: "applying",
      reviewerId: actor.id,
      reviewerName: actor.name,
      updatedAt: new Date().toISOString(),
    };
    await putSuggestion(env, applying);
    await enqueueApprovedSuggestion(env, applying.locale, applying.id);
    await trackPendingSuggestion(env, applying.locale, applying.id, false);
    if (applying.channelId && prevMessageId) {
      await deleteChannelMessage(env, applying.channelId, prevMessageId);
      ctx.waitUntil(maybeClearStickyPanel(env, applying.channelId));
    }
    ctx.waitUntil(triggerApplyInBackground(env, applying, actor.id, actor.name));

    return ephemeralText(
      `✅ Approved \`${applying.id}\` — queued for the ${formatLocaleLabel(applying.locale)} Draft PR.`,
    );
  }

  if (customId.startsWith("modal:rev_reject:")) {
    const suggestionId = customId.slice("modal:rev_reject:".length);
    const record = await getSuggestion(env, suggestionId);
    if (!record) {
      return ephemeralText("❌ Suggestion not found.");
    }
    if (!canReviewLocale(env, interaction.member, record.locale)) {
      return ephemeralText(
        `🔒 ${formatCopy(copy.errNoPermission, { lang: formatLocaleLabel(record.locale) })}`,
      );
    }
    if (record.status !== "pending" && record.status !== "failed") {
      return ephemeralText(formatCopy(copy.errAlreadyProcessed, { status: record.status }));
    }

    const rejected: SuggestionRecord = {
      ...record,
      status: "rejected",
      reviewerId: actor.id,
      reviewerName: actor.name,
      rejectReason: (values.reason ?? "").trim() || undefined,
      updatedAt: new Date().toISOString(),
    };
    await putSuggestion(env, rejected);
    await clearEntryNotice(env, rejected.locale, rejected.entryId);
    await trackPendingSuggestion(env, rejected.locale, rejected.id, false);
    if (rejected.channelId && rejected.messageId) {
      await deleteChannelMessage(env, rejected.channelId, rejected.messageId);
      ctx.waitUntil(maybeClearStickyPanel(env, rejected.channelId));
    }
    if (rejected.rejectReason && /^\d+$/.test(rejected.authorId)) {
      ctx.waitUntil(
        sendDirectMessage(
          env,
          rejected.authorId,
          buildRejectionDm(rejected, env.DISCORD_DEFAULT_CHANNEL_ID?.trim()),
        ),
      );
    }

    return ephemeralText(`🗑️ Suggestion \`${rejected.id}\` rejected and removed.`);
  }

  return ephemeralText("❌ Unknown modal submission.");
}

export async function handleInteraction(
  env: Env,
  interaction: DiscordInteraction,
  ctx: ExecutionContext,
): Promise<DiscordInteractionResponse> {
  if (interaction.type === INTERACTION_PONG) {
    return { type: RESPONSE_PONG };
  }
  if (interaction.type === INTERACTION_AUTOCOMPLETE) {
    return handleAutocomplete(env, interaction);
  }
  if (interaction.type === INTERACTION_COMMAND) {
    switch (interaction.data?.name) {
      case "translate":
        return handleTranslateCommand(env, interaction);
      case "translate-status":
        return handleTranslateStatusCommand(env, interaction, ctx);
      case "translate-setup":
        return handleTranslateSetupCommand(env, interaction, ctx);
      default:
        return ephemeralText("❌ Unknown command.");
    }
  }
  if (interaction.type === INTERACTION_COMPONENT) {
    return handleComponent(env, interaction, ctx);
  }
  if (interaction.type === INTERACTION_MODAL_SUBMIT) {
    return handleModalSubmit(env, interaction, ctx);
  }
  return ephemeralText("❌ Unsupported interaction type.");
}

import { formatEntryArea } from "../catalog/search";
import { formatLocaleLabel, getLocaleInfo, LOCALES } from "../locales";
import type {
  CatalogEntry,
  DiscordActionRow,
  DiscordEmbed,
  DiscordMessagePayload,
  DiscordSelectOption,
  LocaleCode,
  MergeSummaryPayload,
  ShoutoutQueueState,
  SuggestionRecord,
  TranslatorStatsMap,
} from "../types";
import { formatCopy, type UiCopy } from "../ui-copy";
import { extractPlaceholders } from "../validation/i18n";

export const MISSING_LANGUAGE_VALUE = "__missing__";

const COLOR_BRAND = 0xff6b2c;
const COLOR_PENDING = 0xf59e0b;
const COLOR_APPLYING = 0x3b82f6;
const COLOR_SUCCESS = 0x22c55e;
const COLOR_REJECTED = 0x6b7280;
const COLOR_ERROR = 0xef4444;

function clipField(text: string, maxLen = 1000): string {
  const clean = text.trim();
  if (!clean) {
    return "—";
  }
  return clean.length <= maxLen ? clean : clean.slice(0, maxLen - 1) + "…";
}

function escapeBlock(text: string, maxLen = 960): string {
  return clipField(text.replace(/```/g, "'''"), maxLen);
}

function formatDiffBlock(previous: string, updated: string): string {
  const prevLines = escapeBlock(previous, 440)
    .split("\n")
    .map((line) => `- ${line}`);
  const nextLines = escapeBlock(updated, 440)
    .split("\n")
    .map((line) => `+ ${line}`);
  return `\`\`\`diff\n${[...prevLines, ...nextLines].join("\n")}\n\`\`\``;
}

export function buildLanguageSelectOptions(
  copy: UiCopy,
  currentLocale?: LocaleCode | null,
): DiscordSelectOption[] {
  const options: DiscordSelectOption[] = LOCALES.map((item) => ({
    label: `${item.flag} ${item.nativeName}`,
    value: item.code,
    description: item.code,
    default: item.code === currentLocale,
  }));
  options.push({
    label: copy.missingLanguageLabel.slice(0, 100),
    value: MISSING_LANGUAGE_VALUE,
    description: copy.missingLanguageDesc.slice(0, 100),
  });
  return options;
}

const RANK_EMOJIS = ["🥇", "🥈", "🥉", "4️⃣", "5️⃣"] as const;

const UTC_MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

function formatUtcMonthName(monthKey: string): string {
  const parts = monthKey.split("-");
  const monthNum = Number.parseInt(parts[1] ?? "", 10);
  if (Number.isFinite(monthNum) && monthNum >= 1 && monthNum <= 12) {
    return UTC_MONTH_NAMES[monthNum - 1] ?? "This Month";
  }
  return "This Month";
}

export function buildWelcomePanel(
  copy: UiCopy,
  bugReportsChannelId?: string,
): DiscordMessagePayload {
  const bugLink = bugReportsChannelId?.trim()
    ? `<#${bugReportsChannelId.trim()}>`
    : "#bug-reports";

  const descriptionLines = [
    copy.panelDesc,
    "",
    "1️⃣ Click **Translate** (pick a language inside if asked)",
    "2️⃣ Search a few words from the app",
    "3️⃣ Send a better version",
    "",
    "• Use **Language** anytime to switch languages",
    "• Keep buttons & menus short (1–2 words)",
    "• Leave `{name}` as is — Irori fills it in automatically",
    `• Missing or cut-off text? Post in ${bugLink}`,
  ];

  const embed: DiscordEmbed = {
    title: `🌍 ${copy.panelTitle}`,
    description: descriptionLines.join("\n"),
    color: COLOR_BRAND,
  };
  const row: DiscordActionRow = {
    type: 1,
    components: [
      {
        type: 2,
        style: 1,
        label: `🌍 ${copy.btnSuggest}`,
        custom_id: "panel:suggest",
      },
      {
        type: 2,
        style: 2,
        label: `🌐 ${copy.btnChangeLang}`,
        custom_id: "panel:lang",
      },
    ],
  };
  return {
    embeds: [embed],
    components: [row],
    allowed_mentions: { parse: [] },
  };
}

export function buildLeaderboardPanel(
  stats?: TranslatorStatsMap,
  roleThreshold = 5,
  nowIso = new Date().toISOString(),
): DiscordMessagePayload {
  const monthKey = nowIso.slice(0, 7);
  const monthLabel = formatUtcMonthName(monthKey);

  const sorted = Object.values(stats ?? {})
    .map((entry) => {
      const active =
        entry.monthly?.month === monthKey
          ? entry.monthly
          : !entry.monthly && entry.updatedAt.slice(0, 7) === monthKey
            ? { month: monthKey, count: entry.count, locales: entry.locales }
            : null;
      if (!active || active.count <= 0) {
        return null;
      }
      return {
        username: entry.username,
        count: active.count,
        locales: active.locales,
        roleGranted: entry.roleGranted,
      };
    })
    .filter((row): row is NonNullable<typeof row> => row !== null)
    .sort((a, b) => b.count - a.count || a.username.localeCompare(b.username))
    .slice(0, 5);

  const lines: string[] = [];
  if (sorted.length > 0) {
    for (let i = 0; i < sorted.length; i += 1) {
      const entry = sorted[i]!;
      const medal = RANK_EMOJIS[i] ?? "•";
      const flags = entry.locales
        .slice(0, 4)
        .map((code) => getLocaleInfo(code).flag)
        .join(" ");
      const roleStar = entry.roleGranted ? " 🌍" : "";
      lines.push(
        `${medal} **@${entry.username}**${roleStar} · **${entry.count}** ${flags}`.trim(),
      );
    }
    lines.push(
      "",
      `-# ${roleThreshold} accepted edits (all-time) unlock the 🌍 Translator role.`,
    );
  } else {
    lines.push(
      `Be the first this month! ${roleThreshold} accepted edits (all-time) unlock the 🌍 Translator role.`,
    );
  }

  return {
    embeds: [
      {
        title: `🏆 Top Translators ${monthLabel}`,
        description: lines.join("\n"),
        color: COLOR_BRAND,
      },
    ],
    allowed_mentions: { parse: [] },
  };
}

export function buildStickyPanel(copy: UiCopy): DiscordMessagePayload {
  return {
    embeds: [
      {
        description: `🌍 ${copy.stickyDesc}`,
        color: COLOR_BRAND,
      },
    ],
    components: [
      {
        type: 1,
        components: [
          {
            type: 2,
            style: 1,
            label: `🌍 ${copy.btnSuggest}`,
            custom_id: "panel:suggest",
          },
          {
            type: 2,
            style: 2,
            label: `🌐 ${copy.btnChangeLang}`,
            custom_id: "panel:lang",
          },
        ],
      },
    ],
    allowed_mentions: { parse: [] },
  };
}

export function buildLanguagePicker(
  copy: UiCopy,
  nextAction: "search" | "save",
  currentLocale?: LocaleCode | null,
): DiscordMessagePayload {
  const row: DiscordActionRow = {
    type: 1,
    components: [
      {
        type: 3,
        custom_id: `lang:pick:${nextAction}`,
        placeholder: copy.pickLanguagePrompt.slice(0, 100),
        options: buildLanguageSelectOptions(copy, currentLocale),
      },
    ],
  };
  return {
    content: copy.pickLanguagePrompt,
    components: [row],
    flags: 64,
    allowed_mentions: { parse: [] },
  };
}

export function buildPreviewMessage(
  copy: UiCopy,
  locale: LocaleCode,
  entry: CatalogEntry,
): DiscordMessagePayload {
  const langLabel = formatLocaleLabel(locale);
  const placeholders = extractPlaceholders(entry.e);
  const fields = [
    { name: "🇬🇧 English", value: `\`\`\`\n${escapeBlock(entry.e)}\n\`\`\`` },
    { name: langLabel, value: `\`\`\`\n${escapeBlock(entry.v)}\n\`\`\`` },
  ];
  if (placeholders.length > 0) {
    const tokenList = placeholders.map((p) => `\`{${p}}\``).join(", ");
    fields.push({
      name: "⚠️",
      value: formatCopy(copy.previewPlaceholderWarning, { tokens: tokenList }),
    });
  }

  const embed: DiscordEmbed = {
    title: formatCopy(copy.previewTitle, { lang: langLabel }),
    color: COLOR_BRAND,
    fields,
    footer: { text: `${formatEntryArea(entry)} • ${entry.k}` },
  };

  const row: DiscordActionRow = {
    type: 1,
    components: [
      {
        type: 2,
        style: 1,
        label: `✏️ ${copy.btnWriteSuggestion}`,
        custom_id: `preview:edit:${locale}:${entry.id}`,
      },
      {
        type: 2,
        style: 2,
        label: `🔍 ${copy.btnSearchAgain}`,
        custom_id: `search:again:${locale}`,
      },
      {
        type: 2,
        style: 2,
        label: `🌐 ${copy.btnChangeLang}`,
        custom_id: "panel:lang",
      },
    ],
  };

  return {
    embeds: [embed],
    components: [row],
    flags: 64,
    allowed_mentions: { parse: [] },
  };
}

export function buildSuggestionCard(
  record: SuggestionRecord,
  copy: UiCopy,
): DiscordMessagePayload {
  const langLabel = formatLocaleLabel(record.locale);
  const area = record.context ? `${record.crate} › ${record.context}` : record.crate;

  let color = COLOR_PENDING;
  let statusLine = `🟡 ${copy.cardPendingFooter}`;

  switch (record.status) {
    case "pending":
      color = COLOR_PENDING;
      statusLine = `🟡 ${copy.cardPendingFooter}`;
      break;
    case "applying":
      color = COLOR_APPLYING;
      statusLine = `⏳ ${formatCopy(copy.cardApplying, { lang: langLabel })}`;
      break;
    case "applied":
      color = COLOR_SUCCESS;
      statusLine = `✅ ${formatCopy(copy.cardApplied, {
        reviewer: `@${record.reviewerName ?? "reviewer"}`,
        prNumber: record.prNumber ?? "?",
      })}`;
      break;
    case "unchanged":
      color = COLOR_SUCCESS;
      statusLine = `✅ ${formatCopy(copy.cardUnchanged, {
        reviewer: `@${record.reviewerName ?? "reviewer"}`,
      })}`;
      break;
    case "rejected":
      color = COLOR_REJECTED;
      statusLine = `❌ ${formatCopy(copy.cardRejected, {
        reviewer: `@${record.reviewerName ?? "reviewer"}`,
      })}${record.rejectReason ? ` — ${clipField(record.rejectReason, 200)}` : ""}`;
      break;
    case "failed":
      color = COLOR_ERROR;
      statusLine = `⚠️ ${formatCopy(copy.cardFailed, {
        error: clipField(record.error ?? "Unknown error", 250),
      })}`;
      break;
  }

  const fields = [
    { name: "🇬🇧 EN", value: `\`\`\`\n${escapeBlock(record.en, 500)}\n\`\`\`` },
    { name: "Change (- current / + suggested)", value: formatDiffBlock(record.current, record.suggested) },
  ];
  if (record.reason.trim()) {
    fields.push({ name: "Note", value: clipField(record.reason, 300) });
  }
  fields.push({
    name: "Status",
    value: statusLine,
  });

  const embed: DiscordEmbed = {
    title: `${langLabel} • ${record.key}`,
    description: `Suggested by **@${record.authorName}** (<@${record.authorId}>)`,
    color,
    fields,
    footer: { text: `${area} • ID ${record.id}` },
  };

  const components: DiscordActionRow[] = [];

  if (record.status === "pending") {
    components.push({
      type: 1,
      components: [
        { type: 2, style: 3, label: `✅ ${copy.btnApprove}`, custom_id: `rev:approve:${record.id}` },
        { type: 2, style: 1, label: `✏️ ${copy.btnEditApprove}`, custom_id: `rev:edit:${record.id}` },
        { type: 2, style: 4, label: `❌ ${copy.btnReject}`, custom_id: `rev:reject:${record.id}` },
        { type: 2, style: 2, label: "🗑️", custom_id: `author:card_cancel:${record.id}` },
      ],
    });
  } else if (record.status === "failed") {
    components.push({
      type: 1,
      components: [
        { type: 2, style: 1, label: `🔄 ${copy.btnRetry}`, custom_id: `rev:retry:${record.id}` },
        { type: 2, style: 4, label: `❌ ${copy.btnReject}`, custom_id: `rev:reject:${record.id}` },
      ],
    });
  } else if (record.prUrl) {
    components.push({
      type: 1,
      components: [
        {
          type: 2,
          style: 5,
          label: `GitHub PR #${record.prNumber ?? ""}`.trim(),
          url: record.prUrl,
        },
      ],
    });
  }

  return {
    embeds: [embed],
    components,
    allowed_mentions: { parse: [] },
  };
}

export function buildMergedNotice(
  payload: MergeSummaryPayload,
  copy: UiCopy,
): DiscordMessagePayload {
  const langLabel = formatLocaleLabel(payload.locale);
  const mentionIds: string[] = [];
  const names: string[] = [];
  for (const person of payload.contributors) {
    if (person.id && /^\d+$/.test(person.id)) {
      mentionIds.push(person.id);
      names.push(`<@${person.id}>`);
    } else if (person.name) {
      names.push(`@${person.name}`);
    }
  }
  const contributors = names.length > 0 ? names.join(", ") : "community translators";
  const content = `🎉 ${formatCopy(copy.mergedNotice, {
    lang: langLabel,
    prNumber: payload.pr_number ?? "?",
    count: payload.count,
    contributors,
  })}`;

  const components: DiscordActionRow[] = [];
  if (payload.pr_url) {
    components.push({
      type: 1,
      components: [
        {
          type: 2,
          style: 5,
          label: `View PR #${payload.pr_number ?? ""}`.trim(),
          url: payload.pr_url,
        },
      ],
    });
  }

  return {
    content,
    components,
    allowed_mentions: {
      parse: [],
      users: mentionIds.slice(0, 50),
    },
  };
}

const SHOUTOUT_OPENERS = [
  { title: "🌍✨ **Fresh translations just landed!**", lead: "Big high-five to" },
  { title: "🎉 **Our translators are on fire!**", lead: "Huge thanks to" },
  { title: "🔥 **Irori just got even cozier!**", lead: "Shout-out to" },
] as const;

export function buildGeneralShoutout(
  state: ShoutoutQueueState,
  translationsChannelId?: string,
): DiscordMessagePayload {
  const opener = SHOUTOUT_OPENERS[state.variantIndex % SHOUTOUT_OPENERS.length]!;
  const authors = Object.values(state.authors).sort((a, b) => b.count - a.count);
  const mentionIds = authors
    .map((a) => a.userId)
    .filter((id) => /^\d+$/.test(id))
    .slice(0, 50);

  const authorMentions = authors.map((a) =>
    /^\d+$/.test(a.userId) ? `<@${a.userId}>` : `**@${a.username}**`,
  );
  const authorList =
    authorMentions.length > 0 ? authorMentions.join(", ") : "our awesome community";

  const phraseWord = state.totalCount === 1 ? "phrase" : "phrases";
  let langText = "";
  if (state.locales.length === 1) {
    langText = `in ${formatLocaleLabel(state.locales[0]!)}`;
  } else if (state.locales.length > 1) {
    const flags = state.locales
      .slice(0, 8)
      .map((code) => getLocaleInfo(code).flag)
      .join(" ");
    langText = `across ${flags}`;
  }

  const lines = [
    opener.title,
    "",
    `${opener.lead} ${authorList} for polishing **${state.totalCount} ${phraseWord}** ${langText}! 🙌`.replace(
      /\s+!/g,
      "!",
    ),
  ];

  const newRoleIds = state.newlyGrantedRoleUserIds.filter((id) => /^\d+$/.test(id)).slice(0, 20);
  if (newRoleIds.length > 0) {
    const label = newRoleIds.length === 1 ? "Translator" : "Translators";
    lines.push(
      `🏅 Welcome our newest 🌍 ${label}: ${newRoleIds.map((id) => `<@${id}>`).join(", ")}!`,
    );
  }

  const channelMention = translationsChannelId ? `<#${translationsChannelId}>` : "**#translations**";
  lines.push(
    "",
    `Spot a weird button or funny wording in Irori? Hop into ${channelMention} and tap **Translate** — it takes like 10 seconds! 🚀`,
  );

  return {
    content: lines.join("\n"),
    allowed_mentions: {
      parse: [],
      users: Array.from(new Set([...mentionIds, ...newRoleIds])).slice(0, 50),
    },
  };
}

export function buildRejectionDm(
  record: SuggestionRecord,
  translationsChannelId?: string,
): DiscordMessagePayload {
  const langLabel = formatLocaleLabel(record.locale);
  const channelMention = translationsChannelId ? `<#${translationsChannelId}>` : "**#translations**";
  const reason = (record.rejectReason ?? "").trim();
  const lines = [
    "Hey! Thanks for helping translate Irori 🌍",
    `Your suggestion for \`${record.key}\` (${langLabel}) wasn't added this time.`,
  ];
  if (reason) {
    lines.push(`**Note:** ${clipField(reason, 300)}`);
  }
  lines.push(`Feel free to send another try anytime in ${channelMention}! ✨`);
  return {
    content: lines.join("\n"),
    allowed_mentions: { parse: [] },
  };
}

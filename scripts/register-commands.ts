import { LOCALES } from "../src/locales";

const appId = process.env.DISCORD_APP_ID?.trim();
const botToken = process.env.DISCORD_BOT_TOKEN?.trim();
const guildId = process.env.DISCORD_GUILD_ID?.trim();

if (!appId || !botToken) {
  console.error("Missing DISCORD_APP_ID or DISCORD_BOT_TOKEN environment variables.");
  process.exit(1);
}

const languageChoices = LOCALES.map((loc) => ({
  name: `${loc.flag} ${loc.nativeName} (${loc.code})`,
  value: loc.code,
}));

const commands = [
  {
    name: "translate",
    description: "Find an Irori text and suggest a better translation",
    description_localizations: {
      "pt-BR": "Encontre um texto do Irori e sugira uma tradução melhor",
      "es-ES": "Busca un texto de Irori y sugiere una mejor traducción",
      "es-419": "Busca un texto de Irori y sugiere una mejor traducción",
      de: "Finde einen Irori-Text und schlage eine bessere Übersetzung vor",
      fr: "Trouvez un texte d'Irori et proposez une meilleure traduction",
      ja: "Irori のテキストを検索して翻訳の改善を提案",
    },
    options: [
      {
        name: "text",
        description: "Type words you saw in Irori (in your language or English)",
        description_localizations: {
          "pt-BR": "Digite palavras que você viu no Irori (em português ou inglês)",
          "es-ES": "Escribe palabras que viste en Irori (en español o inglés)",
        },
        type: 3,
        required: true,
        autocomplete: true,
      },
      {
        name: "language",
        description: "Target language (optional — auto-detected from your Discord)",
        description_localizations: {
          "pt-BR": "Idioma (opcional — detectado automaticamente pelo seu Discord)",
          "es-ES": "Idioma (opcional — detectado automáticamente por Discord)",
        },
        type: 3,
        required: false,
        choices: languageChoices,
      },
    ],
  },
  {
    name: "translate-status",
    description: "View open community translation Draft PRs and pending reviews",
    description_localizations: {
      "pt-BR": "Veja os Draft PRs de tradução abertos e sugestões pendentes",
      "es-ES": "Ver los Draft PRs de traducción abiertos y revisiones pendientes",
    },
    options: [
      {
        name: "language",
        description: "Filter by one language (optional)",
        type: 3,
        required: false,
        choices: languageChoices,
      },
    ],
  },
  {
    name: "translate-setup",
    description: "Post the pinned translation panel button in this channel (Admins)",
    default_member_permissions: "32",
  },
];

const endpoint = guildId
  ? `https://discord.com/api/v10/applications/${appId}/guilds/${guildId}/commands`
  : `https://discord.com/api/v10/applications/${appId}/commands`;

const resp = await fetch(endpoint, {
  method: "PUT",
  headers: {
    Authorization: `Bot ${botToken}`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify(commands),
});

if (!resp.ok) {
  const err = await resp.text();
  console.error(`Failed to register commands (${resp.status}): ${err}`);
  process.exit(1);
}

const registered = (await resp.json()) as Array<{ name: string; id: string }>;
console.log(
  `Registered ${registered.length} commands (${guildId ? `guild ${guildId}` : "global"}):`,
  registered.map((c) => `/${c.name}`).join(", "),
);

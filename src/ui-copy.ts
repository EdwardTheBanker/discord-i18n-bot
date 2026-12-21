import { detectLocaleFromDiscord } from "./locales";
import type { LocaleCode } from "./types";

export interface UiCopy {
  panelTitle: string;
  panelDesc: string;
  btnSuggest: string;
  btnChangeLang: string;
  btnWriteSuggestion: string;
  btnSearchAgain: string;
  btnFixDraft: string;
  btnApprove: string;
  btnEditApprove: string;
  btnReject: string;
  btnRetry: string;
  pickLanguagePrompt: string;
  languageSaved: string;
  searchModalTitle: string;
  searchInputLabel: string;
  searchInputPlaceholder: string;
  searchNoResults: string;
  searchSelectPlaceholder: string;
  searchSelectHeader: string;
  previewTitle: string;
  previewPlaceholderWarning: string;
  suggestModalTitle: string;
  suggestInputLabel: string;
  reasonInputLabel: string;
  reasonInputPlaceholder: string;
  editModalTitle: string;
  rejectModalTitle: string;
  rejectReasonLabel: string;
  errCatalogNotSynced: string;
  errNotFound: string;
  errCooldown: string;
  errEmpty: string;
  errUnchanged: string;
  errControlChars: string;
  errTooLong: string;
  errPlaceholderMissing: string;
  errPlaceholderExtra: string;
  errPlaceholderTranslatedHint: string;
  errDraftExpired: string;
  errNoPermission: string;
  errAlreadyProcessed: string;
  errNoChannelConfigured: string;
  submittedOk: string;
  cardPendingFooter: string;
  cardApplying: string;
  cardApplied: string;
  cardUnchanged: string;
  cardRejected: string;
  cardFailed: string;
  mergedNotice: string;
  statusTitle: string;
  statusNoPr: string;
}

const EN: UiCopy = {
  panelTitle: "Help translate Irori",
  panelDesc: "Spot an awkward text in the app? Click below to suggest a better translation — no coding or GitHub account needed.",
  btnSuggest: "Suggest translation",
  btnChangeLang: "Language",
  btnWriteSuggestion: "Write suggestion",
  btnSearchAgain: "Search again",
  btnFixDraft: "Fix my text",
  btnApprove: "Approve",
  btnEditApprove: "Edit & Approve",
  btnReject: "Reject",
  btnRetry: "Retry",
  pickLanguagePrompt: "Choose the language you want to translate:",
  languageSaved: "Language set to **{lang}**. Click **Suggest translation** to search a phrase.",
  searchModalTitle: "Find text ({lang})",
  searchInputLabel: "What text did you see in Irori?",
  searchInputPlaceholder: "Type a few words (in your language or English)",
  searchNoResults: "No matching text found for `{query}` in **{lang}**. Try 2–3 fixed words from the sentence (without game names).",
  searchSelectPlaceholder: "Pick the exact phrase to edit…",
  searchSelectHeader: "Matches in **{lang}** for `{query}`:",
  previewTitle: "Preview ({lang})",
  previewPlaceholderWarning: "Keep these tokens untouched (do not translate): {tokens}",
  suggestModalTitle: "Suggest ({lang})",
  suggestInputLabel: "New translation",
  reasonInputLabel: "Note (optional)",
  reasonInputPlaceholder: "Example: Sounds more natural, or text is cut off",
  editModalTitle: "Edit & approve ({lang})",
  rejectModalTitle: "Reject suggestion",
  rejectReasonLabel: "Reason (optional)",
  errCatalogNotSynced: "The **{lang}** catalog hasn't been synced yet. Ask a maintainer to run the sync workflow.",
  errNotFound: "That text entry is no longer in the catalog. Please search again.",
  errCooldown: "Please wait **{seconds}s** before sending another suggestion.",
  errEmpty: "The translation cannot be empty.",
  errUnchanged: "Your suggestion is identical to the current translation.",
  errControlChars: "The translation contains unsupported control characters.",
  errTooLong: "That text is too long (limit: {max} characters).",
  errPlaceholderMissing: "Missing required token(s): {tokens}.",
  errPlaceholderExtra: "Unexpected token(s): {tokens}.",
  errPlaceholderTranslatedHint: "Keep `{...}` names in English exactly as shown — click **Fix my text** to keep editing without losing your draft.",
  errDraftExpired: "Your saved draft expired. Please search the phrase again.",
  errNoPermission: "Only translation reviewers or maintainers can review **{lang}** suggestions.",
  errAlreadyProcessed: "This suggestion was already processed (`{status}`).",
  errNoChannelConfigured: "No translations channel is configured (`DISCORD_DEFAULT_CHANNEL_ID`).",
  submittedOk: "Suggestion sent for review in <#{channelId}>.",
  cardPendingFooter: "Awaiting reviewer approval",
  cardApplying: "Applying to the {lang} Draft PR…",
  cardApplied: "Approved by {reviewer} • Added to PR #{prNumber}",
  cardUnchanged: "Approved by {reviewer} • Already up to date",
  cardRejected: "Rejected by {reviewer}",
  cardFailed: "Failed to apply: {error}",
  mergedNotice: "**{lang}** PR #{prNumber} was merged into Irori ({count} updates). Thank you {contributors}!",
  statusTitle: "Community translation status",
  statusNoPr: "No open Draft PR right now.",
};

const PT_BR: Partial<UiCopy> = {
  panelTitle: "Ajude a traduzir o Irori",
  panelDesc: "Viu um texto estranho no app? Clique abaixo para sugerir uma melhoria — sem programação nem conta no GitHub.",
  btnSuggest: "Sugerir tradução",
  btnChangeLang: "Idioma",
  btnWriteSuggestion: "Escrever sugestão",
  btnSearchAgain: "Buscar outro texto",
  btnFixDraft: "Corrigir texto",
  btnApprove: "Aprovar",
  btnEditApprove: "Editar e Aprovar",
  btnReject: "Rejeitar",
  btnRetry: "Tentar novamente",
  pickLanguagePrompt: "Escolha o idioma que você quer traduzir:",
  languageSaved: "Idioma definido para **{lang}**. Clique em **Sugerir tradução** para buscar uma frase.",
  searchModalTitle: "Buscar texto ({lang})",
  searchInputLabel: "Qual texto você viu no Irori?",
  searchInputPlaceholder: "Digite algumas palavras (em português ou inglês)",
  searchNoResults: "Nenhum texto encontrado para `{query}` em **{lang}**. Tente 2 ou 3 palavras fixas da frase (sem o nome do jogo).",
  searchSelectPlaceholder: "Escolha a frase exata para corrigir…",
  searchSelectHeader: "Resultados em **{lang}** para `{query}`:",
  previewTitle: "Prévia ({lang})",
  previewPlaceholderWarning: "Mantenha exatamente assim (não traduza): {tokens}",
  suggestModalTitle: "Sugerir ({lang})",
  suggestInputLabel: "Nova tradução",
  reasonInputLabel: "Motivo (opcional)",
  reasonInputPlaceholder: "Ex.: Soa mais natural, ou texto cortado no botão",
  editModalTitle: "Editar e aprovar ({lang})",
  rejectModalTitle: "Rejeitar sugestão",
  rejectReasonLabel: "Motivo (opcional)",
  errCatalogNotSynced: "O catálogo de **{lang}** ainda não foi sincronizado. Peça a um mantenedor para rodar o sync.",
  errNotFound: "Essa frase não está mais no catálogo. Faça a busca novamente.",
  errCooldown: "Aguarde **{seconds}s** antes de enviar outra sugestão.",
  errEmpty: "A tradução não pode ficar vazia.",
  errUnchanged: "Sua sugestão ficou igual à tradução atual.",
  errControlChars: "A tradução contém caracteres de controle inválidos.",
  errTooLong: "Texto longo demais (limite: {max} caracteres).",
  errPlaceholderMissing: "Faltou manter: {tokens}.",
  errPlaceholderExtra: "Marcador inesperado: {tokens}.",
  errPlaceholderTranslatedHint: "Mantenha o que está entre `{...}` em inglês, sem traduzir — clique em **Corrigir texto** para ajustar sem perder o que escreveu.",
  errDraftExpired: "Seu rascunho expirou. Busque a frase novamente.",
  errNoPermission: "Apenas revisores ou mantenedores podem revisar sugestões de **{lang}**.",
  errAlreadyProcessed: "Esta sugestão já foi processada (`{status}`).",
  submittedOk: "Sugestão enviada para revisão em <#{channelId}>.",
  cardPendingFooter: "Aguardando revisão",
  cardApplying: "Adicionando ao Draft PR de {lang}…",
  cardApplied: "Aprovado por {reviewer} • Adicionado ao PR #{prNumber}",
  cardUnchanged: "Aprovado por {reviewer} • Já estava atualizado",
  cardRejected: "Rejeitado por {reviewer}",
  cardFailed: "Falha ao aplicar: {error}",
  mergedNotice: "PR #{prNumber} de **{lang}** foi integrado ao Irori ({count} atualizações). Obrigado {contributors}!",
  statusTitle: "Status das traduções da comunidade",
  statusNoPr: "Nenhum Draft PR aberto no momento.",
};

const ES: Partial<UiCopy> = {
  panelTitle: "Ayuda a traducir Irori",
  panelDesc: "¿Viste un texto raro en la app? Haz clic abajo para sugerir una mejora — sin programar ni cuenta de GitHub.",
  btnSuggest: "Sugerir traducción",
  btnChangeLang: "Idioma",
  btnWriteSuggestion: "Escribir sugerencia",
  btnSearchAgain: "Buscar otro texto",
  btnFixDraft: "Corregir texto",
  btnApprove: "Aprobar",
  btnEditApprove: "Editar y Aprobar",
  btnReject: "Rechazar",
  btnRetry: "Reintentar",
  pickLanguagePrompt: "Elige el idioma que quieres traducir:",
  languageSaved: "Idioma configurado en **{lang}**. Haz clic en **Sugerir traducción** para buscar una frase.",
  searchModalTitle: "Buscar texto ({lang})",
  searchInputLabel: "¿Qué texto viste en Irori?",
  searchInputPlaceholder: "Escribe algunas palabras (en español o inglés)",
  searchNoResults: "No se encontraron coincidencias para `{query}` en **{lang}**. Prueba con 2–3 palabras fijas (sin nombres de juegos).",
  searchSelectPlaceholder: "Elige la frase exacta para editar…",
  searchSelectHeader: "Resultados en **{lang}** para `{query}`:",
  previewTitle: "Vista previa ({lang})",
  previewPlaceholderWarning: "Mantén exactamente así (no traduzcas): {tokens}",
  suggestModalTitle: "Sugerir ({lang})",
  suggestInputLabel: "Nueva traducción",
  reasonInputLabel: "Nota (opcional)",
  reasonInputPlaceholder: "Ej.: Suena más natural o el texto se corta",
  errCooldown: "Espera **{seconds}s** antes de enviar otra sugerencia.",
  errEmpty: "La traducción no puede estar vacía.",
  errUnchanged: "Tu sugerencia es igual a la traducción actual.",
  errPlaceholderMissing: "Falta mantener: {tokens}.",
  errPlaceholderExtra: "Marcador inesperado: {tokens}.",
  errPlaceholderTranslatedHint: "Mantén `{...}` en inglés sin traducir — haz clic en **Corregir texto** para editar sin perder tu borrador.",
  errNoPermission: "Solo revisores o mantenedores pueden revisar sugerencias de **{lang}**.",
  submittedOk: "Sugerencia enviada a revisión en <#{channelId}>.",
};

const DE: Partial<UiCopy> = {
  panelTitle: "Hilf beim Übersetzen von Irori",
  btnSuggest: "Übersetzung vorschlagen",
  btnChangeLang: "Sprache",
  btnWriteSuggestion: "Vorschlag schreiben",
  btnSearchAgain: "Neu suchen",
  btnFixDraft: "Text korrigieren",
  btnApprove: "Genehmigen",
  btnEditApprove: "Bearbeiten & Genehmigen",
  btnReject: "Ablehnen",
  btnRetry: "Wiederholen",
  pickLanguagePrompt: "Wähle die Sprache aus, die du übersetzen möchtest:",
  searchModalTitle: "Text suchen ({lang})",
  searchInputLabel: "Welchen Text hast du in Irori gesehen?",
  previewPlaceholderWarning: "Bitte unverändert lassen (nicht übersetzen): {tokens}",
  suggestInputLabel: "Neue Übersetzung",
  reasonInputLabel: "Hinweis (optional)",
  submittedOk: "Vorschlag zur Prüfung in <#{channelId}> gesendet.",
};

const FR: Partial<UiCopy> = {
  panelTitle: "Aider à traduire Irori",
  btnSuggest: "Suggérer une traduction",
  btnChangeLang: "Langue",
  btnWriteSuggestion: "Écrire la suggestion",
  btnSearchAgain: "Rechercher",
  btnFixDraft: "Corriger le texte",
  btnApprove: "Approuver",
  btnEditApprove: "Modifier & Approuver",
  btnReject: "Rejeter",
  btnRetry: "Réessayer",
  pickLanguagePrompt: "Choisissez la langue à traduire :",
  searchModalTitle: "Chercher un texte ({lang})",
  searchInputLabel: "Quel texte avez-vous vu dans Irori ?",
  previewPlaceholderWarning: "Ne pas traduire ces balises : {tokens}",
  suggestInputLabel: "Nouvelle traduction",
  reasonInputLabel: "Note (optionnel)",
  submittedOk: "Suggestion envoyée pour révision dans <#{channelId}>.",
};

const JA: Partial<UiCopy> = {
  panelTitle: "Irori の翻訳に協力する",
  btnSuggest: "翻訳を提案",
  btnChangeLang: "言語",
  btnWriteSuggestion: "提案を入力",
  btnSearchAgain: "再検索",
  btnFixDraft: "テキストを修正",
  btnApprove: "承認",
  btnEditApprove: "編集して承認",
  btnReject: "却下",
  btnRetry: "再試行",
  pickLanguagePrompt: "翻訳したい言語を選択してください：",
  searchModalTitle: "テキスト検索 ({lang})",
  searchInputLabel: "Irori で表示されたテキストは？",
  previewPlaceholderWarning: "以下は翻訳せずそのまま残してください：{tokens}",
  suggestInputLabel: "新しい翻訳",
  reasonInputLabel: "メモ（任意）",
  submittedOk: "<#{channelId}> にレビュー依頼を送信しました。",
};

const OVERRIDES: Partial<Record<LocaleCode, Partial<UiCopy>>> = {
  pt_BR: PT_BR,
  pt: PT_BR,
  es: ES,
  de: DE,
  fr: FR,
  ja: JA,
};

export function getUiCopy(discordLocale?: string): UiCopy {
  const detected = detectLocaleFromDiscord(discordLocale);
  const override = detected ? OVERRIDES[detected] : undefined;
  return override ? { ...EN, ...override } : EN;
}

export function formatCopy(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key: string) => {
    const val = vars[key];
    return val === undefined ? match : String(val);
  });
}

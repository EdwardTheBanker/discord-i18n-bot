import { detectLocaleFromDiscord } from "./locales";
import type { LocaleCode } from "./types";

export interface UiCopy {
  panelTitle: string;
  panelDesc: string;
  stickyDesc: string;
  btnSuggest: string;
  btnSuggestAnother: string;
  btnChangeLang: string;
  btnWriteSuggestion: string;
  btnSearchAgain: string;
  btnFixDraft: string;
  btnAutoFixPlaceholder: string;
  btnEditMine: string;
  btnCancelMine: string;
  btnApprove: string;
  btnEditApprove: string;
  btnReject: string;
  btnRetry: string;
  languageFieldLabel: string;
  languageFieldDesc: string;
  missingLanguageLabel: string;
  missingLanguageDesc: string;
  missingLanguageReply: string;
  pickLanguagePrompt: string;
  languageSaved: string;
  searchModalTitle: string;
  searchModalTitleGeneric: string;
  searchInputLabel: string;
  searchInputDesc: string;
  searchInputPlaceholder: string;
  searchNoResults: string;
  searchSelectPlaceholder: string;
  searchSelectHeader: string;
  previewTitle: string;
  previewPlaceholderWarning: string;
  existingPendingNotice: string;
  existingPrNotice: string;
  suggestModalTitle: string;
  suggestInputLabel: string;
  suggestInputDesc: string;
  reasonInputLabel: string;
  reasonInputPlaceholder: string;
  editModalTitle: string;
  editOwnModalTitle: string;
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
  errNotAuthorOrLocked: string;
  errAlreadyProcessed: string;
  errNoChannelConfigured: string;
  submittedOk: string;
  updatedOwnOk: string;
  cancelledOwnOk: string;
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
  panelDesc: "Spot an awkward text in the app? Suggest a better translation right here — no coding or GitHub account needed.",
  stickyDesc: "Want to improve an Irori translation? Click below — takes 10 seconds.",
  btnSuggest: "Suggest translation",
  btnSuggestAnother: "Suggest another",
  btnChangeLang: "Language",
  btnWriteSuggestion: "Write suggestion",
  btnSearchAgain: "Search again",
  btnFixDraft: "Edit manually",
  btnAutoFixPlaceholder: "Fix to {{token}} & send",
  btnEditMine: "Edit mine",
  btnCancelMine: "Cancel",
  btnApprove: "Approve",
  btnEditApprove: "Edit & Approve",
  btnReject: "Reject",
  btnRetry: "Retry",
  languageFieldLabel: "Language",
  languageFieldDesc: "Saved automatically for next time.",
  missingLanguageLabel: "➕ My language isn't listed",
  missingLanguageDesc: "Request a new language for Irori",
  missingLanguageReply: "Irori currently ships 18 translated languages. To request a new language (and volunteer to help translate it), open a post in {ideasChannel}!",
  pickLanguagePrompt: "Choose the language you want to translate:",
  languageSaved: "Language set to **{lang}**. Click **Suggest translation** to search a phrase.",
  searchModalTitle: "Find text ({lang})",
  searchModalTitleGeneric: "Find Irori text",
  searchInputLabel: "What text did you see in Irori?",
  searchInputDesc: "Type 2–3 words in your language or English.",
  searchInputPlaceholder: "Example: Back up after each session",
  searchNoResults: "No match for `{query}` in **{lang}**. Try 2–3 fixed words from the sentence (without game names).",
  searchSelectPlaceholder: "Pick the phrase to edit — opens editor directly…",
  searchSelectHeader: "Matches in **{lang}** for `{query}` (click one to edit):",
  previewTitle: "Preview ({lang})",
  previewPlaceholderWarning: "Keep untouched (do not translate): {tokens}",
  existingPendingNotice: "Already pending review by @{author}: \"{text}\"",
  existingPrNotice: "Already approved in Draft PR #{prNumber}: \"{text}\"",
  suggestModalTitle: "Edit ({lang})",
  suggestInputLabel: "New translation",
  suggestInputDesc: "Edit the text below and submit for maintainer review.",
  reasonInputLabel: "Note (optional)",
  reasonInputPlaceholder: "Example: Sounds more natural, or text is cut off",
  editModalTitle: "Edit & approve ({lang})",
  editOwnModalTitle: "Edit your suggestion",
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
  errPlaceholderTranslatedHint: "Keep `{...}` names in English exactly as shown.",
  errDraftExpired: "Your saved draft expired. Please search the phrase again.",
  errNoPermission: "Only translation reviewers or maintainers can review **{lang}** suggestions.",
  errNotAuthorOrLocked: "Only the author can edit or cancel this suggestion while it is still pending.",
  errAlreadyProcessed: "This suggestion was already processed (`{status}`).",
  errNoChannelConfigured: "No translations channel is configured (`DISCORD_DEFAULT_CHANNEL_ID`).",
  submittedOk: "Suggestion sent for review in <#{channelId}>.",
  updatedOwnOk: "Your suggestion in <#{channelId}> was updated.",
  cancelledOwnOk: "Your suggestion was cancelled and removed.",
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
  panelDesc: "Viu um texto estranho no app? Sugira uma melhoria aqui mesmo — sem programação nem conta no GitHub.",
  stickyDesc: "Quer melhorar uma tradução do Irori? Clique abaixo — leva 10 segundos.",
  btnSuggest: "Sugerir tradução",
  btnSuggestAnother: "Sugerir outra",
  btnChangeLang: "Idioma",
  btnWriteSuggestion: "Escrever sugestão",
  btnSearchAgain: "Buscar outro texto",
  btnFixDraft: "Editar manualmente",
  btnAutoFixPlaceholder: "Corrigir para {{token}} e enviar",
  btnEditMine: "Editar",
  btnCancelMine: "Cancelar",
  btnApprove: "Aprovar",
  btnEditApprove: "Editar e Aprovar",
  btnReject: "Rejeitar",
  btnRetry: "Tentar novamente",
  languageFieldLabel: "Idioma",
  languageFieldDesc: "Fica salvo para as próximas vezes.",
  missingLanguageLabel: "➕ Meu idioma não está na lista",
  missingLanguageDesc: "Pedir um novo idioma no Irori",
  missingLanguageReply: "O Irori atualmente tem 18 idiomas traduzidos. Para pedir um novo idioma (e se voluntariar para traduzir), abra um post em {ideasChannel}!",
  pickLanguagePrompt: "Escolha o idioma que você quer traduzir:",
  languageSaved: "Idioma definido para **{lang}**. Clique em **Sugerir tradução** para buscar uma frase.",
  searchModalTitle: "Buscar texto ({lang})",
  searchModalTitleGeneric: "Buscar texto do Irori",
  searchInputLabel: "Qual texto você viu no Irori?",
  searchInputDesc: "Digite 2–3 palavras em português ou inglês.",
  searchInputPlaceholder: "Ex.: Fazer backup após cada sessão",
  searchNoResults: "Nenhum texto encontrado para `{query}` em **{lang}**. Tente 2–3 palavras fixas (sem nome do jogo).",
  searchSelectPlaceholder: "Escolha a frase — abre direto para editar…",
  searchSelectHeader: "Resultados em **{lang}** para `{query}` (clique para editar):",
  previewTitle: "Prévia ({lang})",
  previewPlaceholderWarning: "Mantenha assim (não traduza): {tokens}",
  existingPendingNotice: "Já existe sugestão pendente de @{author}: \"{text}\"",
  existingPrNotice: "Já aprovada no Draft PR #{prNumber}: \"{text}\"",
  suggestModalTitle: "Editar ({lang})",
  suggestInputLabel: "Nova tradução",
  suggestInputDesc: "Ajuste o texto abaixo e envie para revisão.",
  reasonInputLabel: "Motivo (opcional)",
  reasonInputPlaceholder: "Ex.: Soa mais natural, ou texto cortado",
  editModalTitle: "Editar e aprovar ({lang})",
  editOwnModalTitle: "Editar sua sugestão",
  rejectModalTitle: "Rejeitar sugestão",
  rejectReasonLabel: "Motivo (opcional)",
  errCatalogNotSynced: "O catálogo de **{lang}** ainda não foi sincronizado.",
  errNotFound: "Essa frase não está mais no catálogo. Busque novamente.",
  errCooldown: "Aguarde **{seconds}s** antes de enviar outra sugestão.",
  errEmpty: "A tradução não pode ficar vazia.",
  errUnchanged: "Sua sugestão ficou igual à tradução atual.",
  errControlChars: "A tradução contém caracteres inválidos.",
  errTooLong: "Texto longo demais (limite: {max} caracteres).",
  errPlaceholderMissing: "Faltou manter: {tokens}.",
  errPlaceholderExtra: "Marcador inesperado: {tokens}.",
  errPlaceholderTranslatedHint: "Mantenha o que está entre `{...}` em inglês, sem traduzir.",
  errDraftExpired: "Seu rascunho expirou. Busque a frase novamente.",
  errNoPermission: "Apenas revisores ou mantenedores podem revisar **{lang}**.",
  errNotAuthorOrLocked: "Só o autor pode editar ou cancelar enquanto estiver pendente.",
  errAlreadyProcessed: "Esta sugestão já foi processada (`{status}`).",
  submittedOk: "Sugestão enviada para revisão em <#{channelId}>.",
  updatedOwnOk: "Sua sugestão em <#{channelId}> foi atualizada.",
  cancelledOwnOk: "Sua sugestão foi cancelada e removida.",
};

const ES: Partial<UiCopy> = {
  panelTitle: "Ayuda a traducir Irori",
  btnSuggest: "Sugerir traducción",
  btnSuggestAnother: "Sugerir otra",
  btnChangeLang: "Idioma",
  btnWriteSuggestion: "Escribir sugerencia",
  btnSearchAgain: "Buscar otro",
  btnFixDraft: "Editar manualmente",
  btnAutoFixPlaceholder: "Corregir a {{token}} y enviar",
  btnEditMine: "Editar",
  btnCancelMine: "Cancelar",
  btnApprove: "Aprobar",
  btnEditApprove: "Editar y Aprobar",
  btnReject: "Rechazar",
  languageFieldLabel: "Idioma",
  missingLanguageLabel: "➕ Mi idioma no está en la lista",
  missingLanguageReply: "Irori incluye 18 idiomas traducidos. Para solicitar uno nuevo, abre una publicación en {ideasChannel}.",
  pickLanguagePrompt: "Elige el idioma que quieres traducir:",
  searchModalTitle: "Buscar texto ({lang})",
  searchInputLabel: "¿Qué texto viste en Irori?",
  searchSelectPlaceholder: "Elige la frase para editar…",
  previewPlaceholderWarning: "Mantén sin traducir: {tokens}",
  suggestModalTitle: "Editar ({lang})",
  suggestInputLabel: "Nueva traducción",
  reasonInputLabel: "Nota (opcional)",
  submittedOk: "Sugerencia enviada a revisión en <#{channelId}>.",
  updatedOwnOk: "Tu sugerencia en <#{channelId}> fue actualizada.",
  cancelledOwnOk: "Tu sugerencia fue cancelada.",
};

const DE: Partial<UiCopy> = {
  btnSuggest: "Übersetzung vorschlagen",
  btnSuggestAnother: "Weitere vorschlagen",
  btnChangeLang: "Sprache",
  btnFixDraft: "Manuell bearbeiten",
  btnAutoFixPlaceholder: "Auf {{token}} korrigieren & senden",
  btnEditMine: "Bearbeiten",
  btnCancelMine: "Abbrechen",
  missingLanguageLabel: "➕ Meine Sprache fehlt",
  missingLanguageReply: "Irori unterstützt derzeit 18 Sprachen. Schlage eine neue Sprache in {ideasChannel} vor!",
  pickLanguagePrompt: "Wähle die Sprache aus:",
  searchModalTitle: "Text suchen ({lang})",
  searchInputLabel: "Welchen Text hast du in Irori gesehen?",
  previewPlaceholderWarning: "Unverändert lassen: {tokens}",
  suggestModalTitle: "Bearbeiten ({lang})",
  suggestInputLabel: "Neue Übersetzung",
  reasonInputLabel: "Hinweis (optional)",
  submittedOk: "Vorschlag zur Prüfung in <#{channelId}> gesendet.",
  cancelledOwnOk: "Dein Vorschlag wurde entfernt.",
};

const FR: Partial<UiCopy> = {
  btnSuggest: "Suggérer une traduction",
  btnSuggestAnother: "Suggérer une autre",
  btnChangeLang: "Langue",
  btnFixDraft: "Modifier manuellement",
  btnAutoFixPlaceholder: "Corriger en {{token}} et envoyer",
  btnEditMine: "Modifier",
  btnCancelMine: "Annuler",
  missingLanguageLabel: "➕ Ma langue n'est pas listée",
  missingLanguageReply: "Irori propose 18 langues traduites. Demandez une nouvelle langue dans {ideasChannel} !",
  pickLanguagePrompt: "Choisissez la langue :",
  searchModalTitle: "Chercher un texte ({lang})",
  searchInputLabel: "Quel texte avez-vous vu dans Irori ?",
  previewPlaceholderWarning: "Ne pas traduire : {tokens}",
  suggestModalTitle: "Modifier ({lang})",
  suggestInputLabel: "Nouvelle traduction",
  reasonInputLabel: "Note (optionnel)",
  submittedOk: "Suggestion envoyée dans <#{channelId}>.",
  cancelledOwnOk: "Votre suggestion a été annulée.",
};

const IT: Partial<UiCopy> = {
  btnSuggest: "Suggerisci traduzione",
  btnSuggestAnother: "Suggerisci un'altra",
  btnChangeLang: "Lingua",
  btnAutoFixPlaceholder: "Correggi in {{token}} e invia",
  btnEditMine: "Modifica",
  btnCancelMine: "Annulla",
  missingLanguageLabel: "➕ La mia lingua non c'è",
  searchModalTitle: "Cerca testo ({lang})",
  searchInputLabel: "Quale testo hai visto in Irori?",
  previewPlaceholderWarning: "Non tradurre: {tokens}",
  suggestInputLabel: "Nuova traduzione",
  submittedOk: "Suggerimento inviato in <#{channelId}>.",
};

const NL: Partial<UiCopy> = {
  btnSuggest: "Vertaling voorstellen",
  btnSuggestAnother: "Nog een voorstellen",
  btnChangeLang: "Taal",
  btnAutoFixPlaceholder: "Corrigeer naar {{token}} & verstuur",
  btnEditMine: "Bewerken",
  btnCancelMine: "Annuleren",
  missingLanguageLabel: "➕ Mijn taal staat er niet bij",
  searchModalTitle: "Zoek tekst ({lang})",
  searchInputLabel: "Welke tekst zag je in Irori?",
  previewPlaceholderWarning: "Niet vertalen: {tokens}",
  suggestInputLabel: "Nieuwe vertaling",
  submittedOk: "Voorstel verstuurd naar <#{channelId}>.",
};

const PL: Partial<UiCopy> = {
  btnSuggest: "Zaproponuj tłumaczenie",
  btnSuggestAnother: "Zaproponuj kolejne",
  btnChangeLang: "Język",
  btnAutoFixPlaceholder: "Popraw na {{token}} i wyślij",
  btnEditMine: "Edytuj",
  btnCancelMine: "Anuluj",
  missingLanguageLabel: "➕ Brak mojego języka",
  searchModalTitle: "Szukaj tekstu ({lang})",
  searchInputLabel: "Jaki tekst widziałeś w Irori?",
  previewPlaceholderWarning: "Nie tłumacz: {tokens}",
  suggestInputLabel: "Nowe tłumaczenie",
  submittedOk: "Propozycja wysłana do <#{channelId}>.",
};

const CS: Partial<UiCopy> = {
  btnSuggest: "Navrhnout překlad",
  btnSuggestAnother: "Navrhnout další",
  btnChangeLang: "Jazyk",
  btnEditMine: "Upravit",
  btnCancelMine: "Zrušit",
  missingLanguageLabel: "➕ Můj jazyk chybí",
  searchModalTitle: "Hledat text ({lang})",
  searchInputLabel: "Jaký text jste viděli v Irori?",
  previewPlaceholderWarning: "Nepřekládat: {tokens}",
  suggestInputLabel: "Nový překlad",
  submittedOk: "Návrh odeslán do <#{channelId}>.",
};

const RO: Partial<UiCopy> = {
  btnSuggest: "Sugerează traducere",
  btnSuggestAnother: "Sugerează alta",
  btnChangeLang: "Limbă",
  btnEditMine: "Editează",
  btnCancelMine: "Anulează",
  missingLanguageLabel: "➕ Limba mea nu apare",
  searchModalTitle: "Caută text ({lang})",
  searchInputLabel: "Ce text ai văzut în Irori?",
  previewPlaceholderWarning: "Nu traduce: {tokens}",
  suggestInputLabel: "Traducere nouă",
  submittedOk: "Sugestie trimisă în <#{channelId}>.",
};

const SV: Partial<UiCopy> = {
  btnSuggest: "Föreslå översättning",
  btnSuggestAnother: "Föreslå en till",
  btnChangeLang: "Språk",
  btnEditMine: "Redigera",
  btnCancelMine: "Avbryt",
  missingLanguageLabel: "➕ Mitt språk saknas",
  searchModalTitle: "Sök text ({lang})",
  searchInputLabel: "Vilken text såg du i Irori?",
  previewPlaceholderWarning: "Översätt inte: {tokens}",
  suggestInputLabel: "Ny översättning",
  submittedOk: "Förslag skickat till <#{channelId}>.",
};

const TR: Partial<UiCopy> = {
  btnSuggest: "Çeviri öner",
  btnSuggestAnother: "Başka öner",
  btnChangeLang: "Dil",
  btnAutoFixPlaceholder: "{{token}} olarak düzelt ve gönder",
  btnEditMine: "Düzenle",
  btnCancelMine: "İptal",
  missingLanguageLabel: "➕ Dilim listede yok",
  searchModalTitle: "Metin ara ({lang})",
  searchInputLabel: "Irori'de hangi metni gördün?",
  previewPlaceholderWarning: "Çevirmeyin: {tokens}",
  suggestInputLabel: "Yeni çeviri",
  submittedOk: "Öneri <#{channelId}> kanalına gönderildi.",
};

const RU: Partial<UiCopy> = {
  btnSuggest: "Предложить перевод",
  btnSuggestAnother: "Предложить ещё",
  btnChangeLang: "Язык",
  btnAutoFixPlaceholder: "Исправить на {{token}} и отправить",
  btnEditMine: "Изменить",
  btnCancelMine: "Отменить",
  missingLanguageLabel: "➕ Моего языка нет в списке",
  searchModalTitle: "Поиск текста ({lang})",
  searchInputLabel: "Какой текст вы видели в Irori?",
  previewPlaceholderWarning: "Не переводите: {tokens}",
  suggestInputLabel: "Новый перевод",
  submittedOk: "Предложение отправлено в <#{channelId}>.",
};

const UK: Partial<UiCopy> = {
  btnSuggest: "Запропонувати переклад",
  btnSuggestAnother: "Запропонувати ще",
  btnChangeLang: "Мова",
  btnAutoFixPlaceholder: "Виправити на {{token}} і надіслати",
  btnEditMine: "Редагувати",
  btnCancelMine: "Скасувати",
  missingLanguageLabel: "➕ Моєї мови немає у списку",
  searchModalTitle: "Пошук тексту ({lang})",
  searchInputLabel: "Який текст ви бачили в Irori?",
  previewPlaceholderWarning: "Не перекладайте: {tokens}",
  suggestInputLabel: "Новий переклад",
  submittedOk: "Пропозицію надіслано до <#{channelId}>.",
};

const JA: Partial<UiCopy> = {
  btnSuggest: "翻訳を提案",
  btnSuggestAnother: "もう1件提案",
  btnChangeLang: "言語",
  btnAutoFixPlaceholder: "{{token}} に修正して送信",
  btnEditMine: "編集",
  btnCancelMine: "取り消し",
  missingLanguageLabel: "➕ 言語が一覧にない",
  searchModalTitle: "テキスト検索 ({lang})",
  searchInputLabel: "Irori で表示されたテキストは？",
  previewPlaceholderWarning: "翻訳せずそのまま残してください：{tokens}",
  suggestModalTitle: "編集 ({lang})",
  suggestInputLabel: "新しい翻訳",
  reasonInputLabel: "メモ（任意）",
  submittedOk: "<#{channelId}> にレビュー依頼を送信しました。",
};

const KO: Partial<UiCopy> = {
  btnSuggest: "번역 제안",
  btnSuggestAnother: "하나 더 제안",
  btnChangeLang: "언어",
  btnAutoFixPlaceholder: "{{token}}(으)로 수정 후 전송",
  btnEditMine: "수정",
  btnCancelMine: "취소",
  missingLanguageLabel: "➕ 내 언어가 목록에 없음",
  searchModalTitle: "텍스트 검색 ({lang})",
  searchInputLabel: "Irori에서 어떤 문구를 보셨나요?",
  previewPlaceholderWarning: "번역하지 마세요: {tokens}",
  suggestInputLabel: "새 번역",
  submittedOk: "<#{channelId}>에 제안을 보냈습니다.",
};

const ZH_HANS: Partial<UiCopy> = {
  btnSuggest: "提交翻译建议",
  btnSuggestAnother: "再提一条",
  btnChangeLang: "语言",
  btnAutoFixPlaceholder: "修正为 {{token}} 并发送",
  btnEditMine: "编辑",
  btnCancelMine: "撤回",
  missingLanguageLabel: "➕ 列表中没有我的语言",
  searchModalTitle: "搜索文本 ({lang})",
  searchInputLabel: "你在 Irori 中看到了什么文本？",
  previewPlaceholderWarning: "请勿翻译占位符：{tokens}",
  suggestInputLabel: "新翻译",
  submittedOk: "建议已发送至 <#{channelId}> 等待审核。",
};

const ZH_HANT: Partial<UiCopy> = {
  btnSuggest: "提交翻譯建議",
  btnSuggestAnother: "再提一條",
  btnChangeLang: "語言",
  btnAutoFixPlaceholder: "修正為 {{token}} 並送出",
  btnEditMine: "編輯",
  btnCancelMine: "撤回",
  missingLanguageLabel: "➕ 清單中沒有我的語言",
  searchModalTitle: "搜尋文字 ({lang})",
  searchInputLabel: "你在 Irori 中看到了什麼文字？",
  previewPlaceholderWarning: "請勿翻譯佔位符：{tokens}",
  suggestInputLabel: "新翻譯",
  submittedOk: "建議已送出至 <#{channelId}> 等待審核。",
};

const OVERRIDES: Partial<Record<LocaleCode, Partial<UiCopy>>> = {
  pt_BR: PT_BR,
  pt: PT_BR,
  es: ES,
  de: DE,
  fr: FR,
  it: IT,
  nl: NL,
  pl: PL,
  cs: CS,
  ro: RO,
  sv: SV,
  tr: TR,
  ru: RU,
  uk: UK,
  ja: JA,
  ko: KO,
  zh_Hans: ZH_HANS,
  zh_Hant: ZH_HANT,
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

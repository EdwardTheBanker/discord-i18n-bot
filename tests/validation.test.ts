import { describe, expect, it } from "vitest";
import {
  computeSinglePlaceholderAutoFix,
  extractPlaceholders,
  validateSuggestion,
} from "../src/validation/i18n";

describe("validateSuggestion", () => {
  it("accepts valid translation with matching placeholders and normalizes CRLF", () => {
    const res = validateSuggestion(
      "  Backup de {count} arquivos de {title}\r\n  ",
      "Backed up {count} files of {title}",
      "Backup feito de {count} arquivos de {title}",
    );
    expect(res).toEqual({
      ok: true,
      normalized: "Backup de {count} arquivos de {title}",
    });
  });

  it("detects translated placeholder names like {nome} instead of {name}", () => {
    const res = validateSuggestion(
      "Não foi possível executar {nome}",
      "Couldn't run {name}",
      "Não foi possível rodar {name}",
    );
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.reason).toBe("placeholder_mismatch");
      expect(res.missingPlaceholders).toEqual(["name"]);
      expect(res.extraPlaceholders).toEqual(["nome"]);
      expect(res.likelyTranslatedPlaceholder).toBe(true);
    }
  });

  it("computes unambiguous 1-click auto-fix for a single translated placeholder (including accents)", () => {
    const fix1 = computeSinglePlaceholderAutoFix(
      "Falha ao executar {nome}",
      "Couldn't run {name}",
      "Não foi possível executar {name}",
    );
    expect(fix1).toEqual({
      fixedValue: "Falha ao executar {name}",
      fromToken: "nome",
      toToken: "name",
    });

    const fixAccented = computeSinglePlaceholderAutoFix(
      "Backup de {título} concluído",
      "Backed up {title}",
      "Backup feito de {title}",
    );
    expect(fixAccented).toEqual({
      fixedValue: "Backup de {title} concluído",
      fromToken: "título",
      toToken: "title",
    });

    // Ambiguous when 2 placeholders are missing -> returns null
    const ambiguous = computeSinglePlaceholderAutoFix(
      "Backup de {qtd} de {título}",
      "Backed up {count} of {title}",
      "Backup de {count} de {title}",
    );
    expect(ambiguous).toBeNull();
  });

  it("rejects empty, unchanged, and control-character values", () => {
    expect(validateSuggestion("   ", "Save", "Salvar")).toEqual({ ok: false, reason: "empty" });
    expect(validateSuggestion("Salvar", "Save", "Salvar")).toEqual({
      ok: false,
      reason: "unchanged",
    });
    expect(validateSuggestion("Salvar\x00agora", "Save", "Salvar")).toEqual({
      ok: false,
      reason: "control_chars",
    });
  });

  it("extracts sorted unique placeholder names matching pr_rules regex", () => {
    expect(extractPlaceholders("{b} {a} {b} {NotValid} {valid_key}")).toEqual([
      "a",
      "b",
      "valid_key",
    ]);
  });
});

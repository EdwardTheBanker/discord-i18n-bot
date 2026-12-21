import { describe, expect, it } from "vitest";
import {
  editDistanceAtMostOne,
  formatAutocompleteChoice,
  formatSelectOption,
  searchCatalog,
} from "../src/catalog/search";
import type { CatalogEntry } from "../src/types";

const SAMPLE: CatalogEntry[] = [
  {
    id: "a1b2c3d4e5f6",
    c: "ui",
    k: "ui.actions.failed",
    ctx: "Actions",
    e: "Couldn’t run {name}",
    v: "Não foi possível executar {name}",
  },
  {
    id: "b1b2c3d4e5f6",
    c: "feature-settings",
    k: "settings.general.title",
    ctx: "General",
    e: "Settings",
    v: "Configurações",
  },
  {
    id: "c1b2c3d4e5f6",
    c: "feature-settings",
    k: "settings.storage.cleanup.cancel",
    ctx: "Storage › Cleanup",
    e: "Cancel",
    v: "Cancelar",
    dup: true,
  },
  {
    id: "d1b2c3d4e5f6",
    c: "ui",
    k: "ui.long.description",
    ctx: "Long",
    e: "A".repeat(160),
    v: "B".repeat(160),
  },
  {
    id: "e1b2c3d4e5f6",
    c: "ui",
    k: "ui.backups.back_up_now",
    ctx: "Backups",
    e: "Back up now…",
    v: "Fazer backup agora…",
  },
];

describe("searchCatalog", () => {
  it("matches accent-insensitively and prioritizes exact matches", () => {
    const matches = searchCatalog(SAMPLE, "configuracoes");
    expect(matches[0]?.entry.k).toBe("settings.general.title");
  });

  it("matches curly apostrophes and ellipses when user types ASCII punctuation", () => {
    const apostropheMatch = searchCatalog(SAMPLE, "Couldn't run");
    expect(apostropheMatch[0]?.entry.k).toBe("ui.actions.failed");
    expect(apostropheMatch[0]?.score).toBeGreaterThanOrEqual(460);

    const ellipsisMatch = searchCatalog(SAMPLE, "Back up now...");
    expect(ellipsisMatch[0]?.entry.k).toBe("ui.backups.back_up_now");
  });

  it("tolerates single-character typos and adjacent transpositions", () => {
    expect(editDistanceAtMostOne("bckup", "backup")).toBe(true);
    expect(editDistanceAtMostOne("configurcaoes", "configuracoes")).toBe(true);
    expect(editDistanceAtMostOne("backup", "completely")).toBe(false);

    const typoSingle = searchCatalog(SAMPLE, "bckup");
    expect(typoSingle[0]?.entry.k).toBe("ui.backups.back_up_now");

    const typoMulti = searchCatalog(SAMPLE, "fazer bckup agra");
    expect(typoMulti[0]?.entry.k).toBe("ui.backups.back_up_now");
  });

  it("matches template strings even when user includes a game name in place of {name}", () => {
    const matches = searchCatalog(SAMPLE, "Não foi possível executar Hollow Knight");
    expect(matches[0]?.entry.k).toBe("ui.actions.failed");
  });

  it("shows readable context breadcrumb for duplicate strings", () => {
    const dupEntry = SAMPLE[2]!;
    const choice = formatAutocompleteChoice(dupEntry);
    expect(choice.name).toContain("Settings › Storage › Cleanup");
    expect(choice.value).toBe(dupEntry.id);

    const opt = formatSelectOption(dupEntry);
    expect(opt.description).toContain("Settings › Storage › Cleanup");
  });

  it("enforces Discord 100-char limits on autocomplete and select menu labels", () => {
    const longEntry = SAMPLE[3]!;
    const choice = formatAutocompleteChoice(longEntry);
    expect(choice.name.length).toBeLessThanOrEqual(100);
    const opt = formatSelectOption(longEntry);
    expect(opt.label.length).toBeLessThanOrEqual(100);
    expect((opt.description ?? "").length).toBeLessThanOrEqual(100);
  });

  it("handles 10,030 entries quickly within 25-result cap", () => {
    const big: CatalogEntry[] = [];
    for (let i = 0; i < 10030; i += 1) {
      big.push({
        id: i.toString(16).padStart(12, "0"),
        c: "feature-settings",
        k: `settings.item_${i}`,
        ctx: "General",
        e: `Option number ${i}`,
        v: `Opção número ${i}`,
      });
    }
    const start = Date.now();
    const res = searchCatalog(big, "opcao numero 999", 25);
    const elapsed = Date.now() - start;
    expect(res.length).toBeGreaterThan(0);
    expect(res.length).toBeLessThanOrEqual(25);
    expect(res[0]?.entry.k).toBe("settings.item_999");
    expect(elapsed).toBeLessThan(200);
  });
});

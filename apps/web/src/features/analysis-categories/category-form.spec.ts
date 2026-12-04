import { describe, expect, it } from "vitest";
import { groupFamilies, rulesFromSelection, selectionFromCategory } from "./category-form";

const families = [
  { familyCode: "PRODES_CERRADO_NB", categoryCode: "PRODES", years: [2010, 2021], datasetCount: 2 },
  { familyCode: "UNIDADES_CONSERVACAO", categoryCode: "UCS", years: [], datasetCount: 1 },
];

describe("category-form", () => {
  it("starts a new category with nothing selected and no year limit", () => {
    expect(selectionFromCategory(families, null)).toEqual({
      PRODES_CERRADO_NB: { selected: false, minYear: null },
      UNIDADES_CONSERVACAO: { selected: false, minYear: null },
    });
  });

  it("loads the rules of an existing category", () => {
    const selection = selectionFromCategory(families, {
      rules: [{ familyCode: "PRODES_CERRADO_NB", minYear: 2021 }],
    });
    expect(selection.PRODES_CERRADO_NB).toEqual({ selected: true, minYear: 2021 });
  });

  it("keeps a stored rule without year as null", () => {
    const selection = selectionFromCategory(families, {
      rules: [{ familyCode: "PRODES_CERRADO_NB", minYear: null }],
    });
    expect(selection.PRODES_CERRADO_NB).toEqual({ selected: true, minYear: null });
  });

  it("builds rules only for selected families, with a year only for annual ones", () => {
    const rules = rulesFromSelection(families, {
      PRODES_CERRADO_NB: { selected: true, minYear: 2021 },
      UNIDADES_CONSERVACAO: { selected: true, minYear: 2010 },
    });
    expect(rules).toEqual([
      { familyCode: "PRODES_CERRADO_NB", minYear: 2021 },
      { familyCode: "UNIDADES_CONSERVACAO", minYear: null },
    ]);
  });

  it("groups families by dataset category", () => {
    expect(groupFamilies(families).map((g) => g.categoryCode)).toEqual(["PRODES", "UCS"]);
  });
});

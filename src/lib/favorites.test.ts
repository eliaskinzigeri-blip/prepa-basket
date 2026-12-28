// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { foodFavorite, mealFromFavorite, type Favorite } from "./favorites";

const fav: Favorite = {
  id: "1", kind: "meal", name: "Céréales + yaourt", meal_type: "petit-dej", uses: 3,
  foods: [{ name: "Céréales chocolat", quantity: 40, unit: "g", calories: 150, protein_g: 3, carbs_g: 30, fat_g: 2 }],
  calories: 250.4, protein_g: 9, carbs_g: 40, fat_g: 4,
};

describe("favoris", () => {
  it("un repas favori devient un repas du jour avec son repas habituel", () => {
    const m = mealFromFavorite(fav, "diner");
    expect(m.meal_type).toBe("petit-dej");
    expect(m.calories).toBe(250);
    expect(m.source).toBe("manuel");
    expect(m.foods).toHaveLength(1);
  });
  it("sans repas habituel, on prend le repas de l'heure", () => {
    expect(mealFromFavorite({ ...fav, meal_type: null }, "gouter").meal_type).toBe("gouter");
  });
  it("un aliment favori garde sa quantité", () => {
    const f = foodFavorite(fav.foods[0]);
    expect(f.kind).toBe("food");
    expect(f.foods[0].quantity).toBe(40);
    expect(f.calories).toBe(150);
  });
});

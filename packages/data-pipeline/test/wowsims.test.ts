import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { openRawTables } from "../src/csv.js";
import { CombatRatings, Enchants, Items, RandomSuffixes } from "../src/model.js";
import { buildItems } from "../src/items.js";
import { SpellTables } from "../src/spell-tables.js";
import { loadRetired } from "../src/server-retired.js";
import { applyWowsims, buildCombatRatings, buildEnchants, buildRandomSuffixes, type WowsimsDb } from "../src/wowsims.js";

// 17/12 (71427): el hotfix del 14/12 sube de nivel el botín de banda (65 → 68/70/72) y cambia sus cifras; las fuentes de contraste son
// anteriores. Los objetos que este build cambió (lista en fixtures) quedan fuera del contraste; manda el cliente.
const RAID_UPDATE_71427 = new Set<number>(JSON.parse(readFileSync(new URL("./fixtures/raid-update-71427.json", import.meta.url), "utf8")) as number[]);

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const BUILD = "1.60.1.71427";
const WS = join(root, "data", "external", "wowsims");
const RAW = join(root, "data", "raw", `${BUILD}-hotfix`);
const ready = existsSync(join(WS, "db.json")) && existsSync(join(WS, "CombatRatings.txt")) && existsSync(join(RAW, "RandPropPoints.csv"));

describe.skipIf(!ready)("datos de la comunidad (MIT, `community`)", () => {
  const db = JSON.parse(readFileSync(join(WS, "db.json"), "utf8")) as WowsimsDb;
  const raw = openRawTables(RAW);
  const ratings = CombatRatings.parse(buildCombatRatings(readFileSync(join(WS, "CombatRatings.txt"), "utf8"), BUILD));
  const warnings: string[] = [];
  const enchants = Enchants.parse(buildEnchants(db, raw, BUILD, warnings, new SpellTables(raw)));
  const suffixNames = (JSON.parse(readFileSync(join(WS, "../../i18n/suffixes-esES.json"), "utf8")) as { names: Record<string, string> }).names;
  const suffixes = RandomSuffixes.parse(buildRandomSuffixes(db, BUILD, suffixNames));
  const client = Items.parse(buildItems(raw, BUILD, new SpellTables(raw)));
  const retired = loadRetired(root, BUILD, new Set(raw.table("ItemSparse").map((r) => Number(r.ID))));
  const merged = Items.parse(applyWowsims(client, db, {}, retired).items);

  it("los 160 sufijos aleatorios tienen nombre en español (traducción propia) y ninguno queda en inglés", () => {
    expect(suffixes.suffixes).toHaveLength(160);
    expect(suffixes.suffixes.filter((s) => s.textOrigin === "untranslated").map((s) => s.nameEn)).toEqual([]);
    expect(suffixes.suffixes.find((s) => s.nameEn === "of the Monkey")!.name).toBe("del Mono");
    expect(suffixes.suffixes.every((s) => !/^of/i.test(s.name))).toBe(true);
  });

  it("los objetos de la comunidad con nombre en inglés llevan traducción propia (se quita cuando el cliente los traiga)", () => {
    const names = (JSON.parse(readFileSync(join(WS, "../../i18n/esES-overrides.json"), "utf8")) as { names: Record<string, string> }).names;
    const translated = Items.parse(applyWowsims(client, db, names, retired).items).items.filter((i) => i.provenance === "community");
    expect(translated.filter((i) => i.textOrigin === "untranslated").map((i) => i.name)).toEqual([]);
    expect(translated.find((i) => i.id === 285353)).toMatchObject({ name: "Mochila de explorador eterno", textOrigin: "translated-by-us" });
  });

  it("puntuaciones por 1 %: constantes en los 123 niveles (impacto 10, critico 14, celeridad 10, esquivar 12, parada 15, bloqueo 5, defensa 1)", () => {
    expect(ratings.constantAcrossLevels).toBe(true);
    expect(ratings.levels).toEqual({ min: 1, max: 123 });
    expect(ratings.ratings["hit-melee"]).toBe(10);
    expect(ratings.ratings["hit-spell"]).toBe(10);
    expect(ratings.ratings["crit-melee"]).toBe(14);
    expect(ratings.ratings["crit-spell"]).toBe(14);
    expect(ratings.ratings["haste-melee"]).toBe(10);
    expect(ratings.ratings["dodge"]).toBe(12);
    expect(ratings.ratings["parry"]).toBe(15);
    expect(ratings.ratings["block"]).toBe(5);
    expect(ratings.ratings["defense-skill"]).toBe(1);
  });

  it("la puntuacion de la comunidad coincide con la del Yelmo corazon de leon del cliente (28 de critico = 2 %, 20 de impacto = 2 %)", () => {
    const helm = merged.items.find((i) => i.id === 12640)!;
    const value = (key: string) => helm.stats.find((s) => s.key === key)!.value;
    expect(value("crit-rating") / ratings.ratings["crit-melee"]!).toBe(2);
    expect(value("hit-rating") / ratings.ratings["hit-melee"]!).toBe(2);
  });

  it("encantamientos: los 246 enlazan con SpellItemEnchantment y llevan nombre del cliente en español", () => {
    expect(enchants.enchants).toHaveLength(246);
    expect(warnings.some((w) => w.includes("no estan en SpellItemEnchantment"))).toBe(false);
    const names = new Map(raw.table("SpellItemEnchantment").map((r) => [Number(r.ID), r.Name_lang]));
    expect(enchants.enchants.every((e) => names.has(e.effectId) && e.name.length > 0)).toBe(true);
    const kit = enchants.enchants.find((e) => e.effectId === 15)!;
    expect(kit.name).toBe("+1 de aguante y +8 de armadura"); // $k1 y $k2 salen de EffectPointsMin, no del orden de las estadisticas
    expect(enchants.enchants.filter((e) => /\$/.test(e.name)).map((e) => e.effectId)).toEqual([]); // también las que citan otro hechizo (7664: «$1220596M1»)
  });

  it("sufijos aleatorios: 160 sufijos y toda lista de un objeto apunta a sufijos que existen", () => {
    expect(suffixes.suffixes).toHaveLength(160);
    const ids = new Set(suffixes.suffixes.map((s) => s.id));
    expect(merged.suffixSets.length).toBeGreaterThan(0);
    for (const set of merged.suffixSets) for (const id of set) expect(ids.has(id)).toBe(true);
    const withSet = merged.items.filter((i) => i.randomSuffixSet !== null);
    expect(withSet.length).toBeGreaterThan(1000);
    expect(withSet.every((i) => merged.suffixSets[i.randomSuffixSet!] !== undefined)).toBe(true);
  });

  it("objetos nuevos de la comunidad: solo los que el cliente no trae, marcados community y sin traducir", () => {
    const extra = merged.items.filter((i) => i.provenance === "community");
    expect(extra.length).toBeGreaterThan(0);
    const clientIds = new Set(client.items.map((i) => i.id));
    expect(extra.every((i) => !clientIds.has(i.id) && i.textOrigin === "untranslated")).toBe(true);
    // La Espada llameante de Teebu (1728) estuvo retirada (6/11: el servidor no la devolvía al pedirla con el addon de la caché); en el 70938 el hotfix la trae
    // y entra del cliente, no de la comunidad ni como retirada. (El Muro de los Muertos, 1979, hizo lo mismo en el 70888.)
    expect(extra.map((i) => i.id)).not.toContain(1728);
    expect(retired.has(1728)).toBe(false);
    expect(merged.items.find((i) => i.id === 1728)?.provenance).toBe("client-db2");
    // y ninguno de los retirados vuelve por la copia de la comunidad
    expect(extra.filter((i) => retired.has(i.id))).toEqual([]);
    // lo del cliente no se toca
    expect(merged.items.filter((i) => i.provenance === "client-db2")).toHaveLength(client.items.length);
  });

  it("de los objetos que el cliente lista sin datos, la comunidad solo trae los que el servidor no ha retirado", () => {
    const wsIds = new Set(db.items.map((i) => i.id));
    // los retirados (el servidor no los devolvió) siguen listados sin datos aunque la comunidad los conozca...
    const back = merged.items.filter((i) => retired.has(i.id));
    expect(back.map((i) => i.id)).toEqual([]);
    // 70862: el servidor devolvió 783 de los objetos que el 6/11 no daba (la cuenta de retirados comunes baja de más de 300 a 88); siguen sin llegar 8 618
    expect(client.unavailable.filter((u) => wsIds.has(u.id) && retired.has(u.id)).length).toBeGreaterThan(10); // 70888: el servidor devolvió 1 716 objetos más; quedan 22 retirados comunes con la copia (88 en el 70862)
    // ...y los demás nunca los trae la comunidad
    expect(client.unavailable.filter((u) => wsIds.has(u.id) && !retired.has(u.id)).map((u) => u.id)).toEqual([]);
  });

  describe("contraste exacto con sus objetos (8 589 comunes)", () => {
    // El parche 70658 reequilibró 6 objetos (nivel de objeto 19-20 → 18, calidad azul → verde, menos estadísticas y daño): la copia
    // de la comunidad es anterior y trae las cifras viejas. Manda el cliente; cuando la comunidad se actualice, vaciar esta lista.
    const REBALANCED_IN_70658 = new Set([269716, 269717, 269742, 277286, 277288, 277289]);
    // Hotfix del 4/11 (visto en la caché del 5/11 y del 6/11, 70790): 12 armas arrojadizas de nivel bajo (2870xx) ensanchan su rango de daño (p. ej. Cuchillo dentado 15-16 → 10-20, mismo DPS):
    // la copia de la comunidad es anterior y trae el rango estrecho. Manda el cliente; cuando la comunidad se actualice, vaciar esta lista.
    const REBALANCED_IN_70790 = new Set([287059, 287060, 287061, 287062, 287063, 287064, 287066, 287067, 287068, 287069, 287070, 287071]);
    const common = db.items.filter((w) => !REBALANCED_IN_70658.has(w.id) && !REBALANCED_IN_70790.has(w.id) && !RAID_UPDATE_71427.has(w.id) && client.items.some((i) => i.id === w.id));
    const byId = new Map(client.items.map((i) => [i.id, i]));
    const so = (w: (typeof db.items)[number]) => Object.values(w.scalingOptions ?? {})[0];

    const TIER1_ILVL_60 = [...Array.from({ length: 68 }, (_, i) => 273884 + i), 276538, 276539, 276540, 276541];
    it("calidad y nivel de objeto coinciden en TODOS", () => {
      expect(common.length).toBeGreaterThan(8100); // retirados (6/11): el servidor no devuelve unos 1 400 objetos y salen del conjunto
      expect(common.filter((w) => byId.get(w.id)!.quality !== w.quality)).toHaveLength(0);
      // 17/11 (70938, tercera lectura): el hotfix baja de 66 a 65 el nivel de objeto de las 4 Cartas de la Luna Negra; esta copia de la comunidad (21/10) aún trae 66
      expect(common.filter((w) => so(w)?.ilvl !== undefined && so(w)!.ilvl !== byId.get(w.id)!.itemLevel).map((w) => w.id)).toEqual([19287, 19288, 19289, 19290, ...TIER1_ILVL_60].filter((id) => !RAID_UPDATE_71427.has(id)));
      // 8/12 (71309): el cliente baja de 61 a 60 el nivel de objeto de las 72 piezas del Tier 1 (conjuntos de nivel 60 de las 9 clases y 4 piezas más, ids 273884-273951 y 276538-276541; sin anuncio en las notas); la copia de la comunidad (21/10) aún trae 61 y manda el cliente
    });

    it("daño y velocidad de arma coinciden (±1) salvo cañas de pescar y objetos sin tabla: armas de lanzador y a distancia con las reglas del cliente", () => {
      let n = 0;
      const bad: number[] = [];
      for (const w of common) {
        const o = so(w);
        const mine = byId.get(w.id)!;
        if (o?.weaponDamageMin === undefined || !mine.weapon) continue;
        n++;
        if (Math.abs(mine.weapon.min - o.weaponDamageMin) > 1 || Math.abs(mine.weapon.max - (o.weaponDamageMax ?? 0)) > 1 || Math.abs((w.weaponSpeed ?? mine.weapon.speed) - mine.weapon.speed) > 0.001) bad.push(w.id);
      }
      expect(n).toBeGreaterThan(1250); // retirados (6/11): el servidor no devuelve unos 1 400 objetos y salen del conjunto
      // 70888: Ira de la Tormenta (280604) pasa de 3,2 s y 91-137 a 3,6 s y 102-154 (mismo DPS); la copia de la comunidad conserva el arma anterior y manda el cliente
      expect(bad).toEqual([280604].filter((id) => !RAID_UPDATE_71427.has(id)));
      // Ya no hay estimaciones: la tabla de daño a distancia es del cliente y el daño reducido de las armas de lanzador es 2/3 y 29/39
      expect(client.items.filter((i) => i.weapon?.confidence === "estimated")).toHaveLength(0);
    });

    it("poder con hechizos de las armas de lanzador (bastones…): idéntico al de la comunidad", () => {
      let n = 0;
      for (const w of common) {
        const mine = byId.get(w.id)!;
        if (!mine.casterWeapon) continue;
        const theirs = so(w)?.stats ?? {};
        const ours = (key: string) => mine.stats.filter((x) => x.key === key).reduce((a, x) => a + x.value, 0);
        // nuestro «spell-power» (45) = daño y sanación; el suyo reparte en 4 (sanación) y 5 (daño)
        const dmg = ours("spell-power") + ours("spell-damage");
        const heal = ours("spell-power") + ours("healing-power");
        if ((theirs["5"] ?? 0) !== dmg || (theirs["4"] ?? 0) !== heal) continue;
        n++;
      }
      expect(n).toBeGreaterThan(140); // retirados (6/11): el servidor no devuelve unos 1 400 objetos y salen del conjunto
    });

    it("«único-equipado» y valor de bloqueo: sin diferencias", () => {
      // 8/12 (71309): Sortija de Don Julio (19325) y Sortija de Don Rodrigo (21563) dejan de ser únicas por separado y comparten categoría de equipo (hotfix del 25/11, notas de Blizzard); la copia de la comunidad las trae únicas
      expect(common.filter((w) => !!w.unique !== (byId.get(w.id)!.maxCount === 1 || byId.get(w.id)!.uniqueEquipped)).map((w) => w.id)).toEqual([19325, 21563]);
      const shields = common.filter((w) => w.weaponType === 7 && so(w)?.stats?.["24"]);
      expect(shields.length).toBeGreaterThan(200);
      const merged2 = new Map(merged.items.map((i) => [i.id, i]));
      expect(shields.filter((w) => merged2.get(w.id)!.stats.find((x) => x.key === "block-value")?.value !== so(w)!.stats!["24"])).toHaveLength(0);
      // el valor de bloqueo es de la comunidad y va marcado
      expect(merged2.get(1203)!.stats.find((x) => x.key === "block-value")?.source).toBe("community");
    });

    it("la armadura de las tablas coincide (±1) y la armadura extra de las piezas verdes es parte de ella", () => {
      const bad = common.filter((w) => {
        const mine = byId.get(w.id)!;
        return mine.classId === 4 && Math.abs((mine.armor ?? 0) - (so(w)?.stats?.["27"] ?? 0)) > 1;
      });
      // 8/12 (71309): la armadura de las 68 piezas con armadura del Tier 1 baja un 1,4 % con su nivel de objeto 61 → 60; la copia de la comunidad conserva la anterior
      expect(bad.map((w) => w.id)).toEqual(TIER1_ILVL_60.filter((id) => ![273905, 273921, 273925, 273941].includes(id) && !RAID_UPDATE_71427.has(id))); // las otras 4 del rango (273905, 273921, 273925, 273941: guantes de 58,05) quedan dentro del ±1 de la copia
      // 8/12 (71309): el cliente quita la armadura adicional a 7 piezas verdes (8198, 12610, 12611, 12613, 12614, 15053 y 272411; sin anuncio): el ejemplo pasa a los Guanteletes de mitril pesado
      expect(byId.get(7919)!.bonusArmor).toBe(80);
      expect(byId.get(7919)!.armor).toBeGreaterThan(80);
    });
  });

  it("contraste con sus estadisticas de objeto: >= 97 % de los objetos comunes coinciden (+-1)", () => {
    const byId = new Map(client.items.map((i) => [i.id, i]));
    let n = 0;
    let ok = 0;
    for (const w of db.items) {
      const mine = byId.get(w.id);
      const so = Object.values(w.scalingOptions ?? {})[0];
      if (!mine || !so?.stats || RAID_UPDATE_71427.has(w.id)) continue;
      const theirs = Object.values(so.stats);
      const ours = mine.stats.filter((s) => s.key && s.key !== "extra-armor").map((s) => s.value);
      n++;
      if (ours.every((v) => theirs.some((t) => Math.abs(t - v) <= 1))) ok++;
    }
    expect(n).toBeGreaterThan(7000);
    expect(ok / n).toBeGreaterThanOrEqual(0.97);
  });
});

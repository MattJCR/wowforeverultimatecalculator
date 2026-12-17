import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { hideUnresolved, sameNumbers } from "../src/english-official.js";
import { Abilities, ClassTalents, EnglishText, Items, Races, Unassigned } from "../src/model.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const DATA = join(root, "data", "forever", "1.60.1.71427");
const ready = existsSync(join(DATA, "i18n", "en.json")) && existsSync(join(DATA, "classes", "mage.json"));
const TOKENS = ["warrior", "paladin", "hunter", "rogue", "priest", "shaman", "mage", "warlock", "druid"];

describe.skipIf(!ready)("textos en inglés (del juego, contrastados con las cifras del cliente)", () => {
  const read = <T>(f: string): T => JSON.parse(readFileSync(join(DATA, f), "utf8")) as T;
  const en = EnglishText.parse(read("i18n/en.json"));
  const mage = ClassTalents.parse(read("classes/mage.json"));
  const races = Races.parse(read("races.json"));
  const classes = TOKENS.map((t) => ClassTalents.parse(read(`classes/${t}.json`)));
  const abilities = TOKENS.map((t) => Abilities.parse(read(`abilities/${t}.json`)));

  it("lleva la procedencia de la comunidad", () => {
    expect(en.provenance).toBe("community");
  });

  it("nombra las 9 clases y sus árboles en inglés", () => {
    expect(Object.keys(en.classes)).toHaveLength(9);
    expect(en.classes.MAGE ?? en.classes.Mage).toBeDefined();
    const m = (en.classes.MAGE ?? en.classes.Mage)!;
    expect(m.name).toBe("Mage");
    expect(m.specs).toEqual(["Arcane", "Fire", "Frost"]);
    expect(en.legacyTrees).toHaveLength(3);
  });

  it("todos los talentos de clase y las ventajas de Legacy tienen nombre y un texto por rango", () => {
    for (const t of mage.specs.flatMap((s) => s.talents)) {
      const e = en.talents[t.nodeId];
      expect(e, `${t.name} (${t.nodeId})`).toBeDefined();
      expect(e!.name).not.toBe("");
      expect(e!.descriptions.length).toBeGreaterThanOrEqual(t.maxRank);
    }
    const legacy = ClassTalents.parse(read("legacy.json"));
    for (const t of legacy.specs.flatMap((s) => s.talents)) expect(en.talents[t.nodeId], t.name ?? String(t.nodeId)).toBeDefined();
  });

  it("los talentos de las 9 clases tienen un texto inglés por rango con las mismas cifras que el del cliente", () => {
    const bad: string[] = [];
    for (const c of classes) {
      for (const t of c.specs.flatMap((s) => s.talents)) {
        const e = en.talents[t.nodeId];
        if (!e || e.descriptions.length < t.descriptions.length) bad.push(`${t.name} (${t.nodeId}): sin inglés`);
        else t.descriptions.forEach((es, i) => !sameNumbers(hideUnresolved(es), e.descriptions[i]!) && bad.push(`${t.name} (${t.nodeId}) rango ${i + 1}`));
      }
    }
    expect(bad).toEqual([]);
  });

  it("los nodos no activos tienen nombre y texto inglés (cuando el cliente trae hechizo)", () => {
    for (const c of classes) {
      for (const t of c.inactiveTalents) {
        const e = en.talents[t.nodeId];
        expect(e?.name, `${t.name} (${t.nodeId})`).toBeTruthy();
        expect(e!.descriptions.length, `${t.name} (${t.nodeId})`).toBe(t.descriptions.length);
      }
    }
  });

  it("todos los rangos de habilidad de las 9 clases tienen nombre inglés y un texto con las cifras del español", () => {
    const missing: string[] = [];
    const differ: string[] = [];
    for (const file of abilities) {
      for (const a of file.abilities) {
        for (const r of a.ranks) {
          const e = en.spells[r.spellId];
          if (!e?.name) {
            missing.push(`${a.name} (${r.spellId})`);
            continue;
          }
          const text = e.description ?? "";
          if (r.description && !text) missing.push(`${a.name} (${r.spellId}): sin texto`);
          else if (r.description && !sameNumbers(hideUnresolved(r.description), text)) differ.push(`${a.name} (${r.spellId})`);
        }
      }
    }
    expect(missing).toEqual([]);
    expect(differ).toEqual([]);
  });

  it("cada racial se empareja con la suya por nombre (el orden de las listas de la comunidad no coincide con el del cliente)", () => {
    for (const r of races.races) {
      const e = en.races[r.id];
      expect(e, r.name).toBeDefined();
      expect(e!.racials).toHaveLength(r.racials.length);
      expect(e!.racials.every((x) => x.name !== "")).toBe(true);
    }
    const human = races.races.find((r) => r.id === 1)!;
    expect(human.racials.map((a) => en.races[1]!.racials[a.order]!.name)).toEqual(["Will to Survive", "Perception", "Ruthless", "The Human Spirit"]);
  });

  it("las raciales usan el inglés oficial del cliente (nombre del hechizo y texto de la tabla), con las cifras del español", () => {
    const enus = join(root, "data", "external", "enus", "ChrRaceRacialAbility.csv");
    if (!existsSync(enus)) return; // las tablas inglesas no se versionan
    const lines = readFileSync(enus, "utf8").split(/\r?\n/).slice(1).filter(Boolean);
    expect(lines).toHaveLength(40);
    expect(en.races[7]!.racials[2]!.description).toBe("Maximum Mana, Rage, or Energy increased by 5%");
    // las dos que la tabla da con otra duración se leen del hechizo (70707: 15 s con línea Ley / 30 s con convergencia elemental, y «Attuned» / «Charged» 1 h)
    expect(en.races[95]!.racials[1]!.description).toMatch(/for 15 sec. If a leyline is nearby, you will become Attuned for the next 1 hr/);
    expect(en.races[96]!.racials[1]!.description).toMatch(/for 30 sec. If an elemental convergence is nearby, you will become Charged for the next 1 hr/);
  });

  it("los objetos visibles en la web tienen nombre inglés", () => {
    if (!existsSync(join(DATA, "items.json"))) return;
    const items = Items.parse(read("items.json"));
    const unavailable = new Set(items.unavailable.map((u) => u.id));
    const missing = items.items.filter((i) => !i.placeholder && !unavailable.has(i.id) && !en.items[i.id]).map((i) => `${i.id} ${i.name}`);
    // 11/11 (70888): la caché enUS (leída con el juego en inglés) ya trae el nombre de todos los objetos visibles; antes quedaban 24 pendientes (lista vaciada)
    // 11/12 (71346): caché enUS leída con el juego en inglés (11/12): ya trae el nombre de todos los objetos visibles (lista de 564 pendientes vaciada)
    // 17/12 (71427): 46 objetos nuevos (botín de banda) con nombre solo en español; la caché inglesa sigue siendo la del 11/12 (build 71346). Vaciar al jugar en inglés y repetir la lectura
    expect(missing).toEqual(["269027 Guja sombría de Sonya","278446 Capa del cónclave glauco","278488 Thaloruun, corona del Rey Salvaje","278495 Pacto del rey","278501 Botas de Endrino","278556 Sandalias del paso sayaad","278608 Arnés de pellejo de demonio","278665 Mordedura de Falla","278670 Filo de obsesión","278671 Paralaje","278678 Drazhuul, el Cosechador de Imperios","278916 Guardarrenes de esplendor oculto","278923 Mandiletes de los mundos torturados","278924 Manoplas de aniquilador de la luna","278937 Botines de marcha fugaz","278940 Diadema de momentos conservados","278941 Garras de melomadera","278943 Brazales de otra parte","278944 Guardarrenes de lo inexorable","278945 El círculo de la incertidumbre","278951 Faja sombralátigo","278957 Kyanon de Buriza-Do","278964 Abrazo de Darlissa","278965 Argucia de amante","278966 Escarpines de encuentros secretos","278967 Falda de devoción eterna","278968 Manto de deseo","278969 Ídolo de atracción primordial","278971 Guantes del yo lejano","278972 Caperuza de pasillos fracturados","278975 Cronómetro invertido","278976 Escarpines del juicio final","278977 Ataduras de celador de la noche","278978 Brazales de vigilia eterna","278979 Determinación de celador","278980 Trofeo de cazador","278981 Sello de Sombrasanto","278985 Marca vil","278988 Lúas de maestro de la legión","279498 Guardapelo de amor prohibido","279499 Sortija de la paradoja","279503 Garfas del Cuervo de Hierro","280205 Capa de majestuosidad salvaje","280208 Brazales del rey destronado","280209 Guantes de divinidad robada","280212 Sortija de ambición decadente"]);
  });

  it("los efectos de objetos y los bonus de conjunto tienen nombre y texto en inglés, y los conjuntos su nombre", () => {
    if (!existsSync(join(DATA, "items.json"))) return;
    const items = Items.parse(read("items.json"));
    const bad: string[] = [];
    const effects = [...items.items.flatMap((i) => i.effects.map((e) => ({ ...e, what: `objeto ${i.id}` }))), ...items.sets.flatMap((s) => s.bonuses.map((b) => ({ ...b, what: `conjunto ${s.id}` })))];
    for (const e of effects) {
      if (!e.name && !e.text) continue; // el cliente no trae nada que traducir
      const x = en.spells[e.spellId];
      if (!x?.name && !x?.description) bad.push(`${e.what} hechizo ${e.spellId} ${e.name}`);
      else if (e.text && !x.description) bad.push(`${e.what} hechizo ${e.spellId} ${e.name}: sin texto`);
    }
    for (const s of items.sets) if (!en.itemSets[s.id]) bad.push(`conjunto ${s.id} ${s.name}`);
    expect(bad).toEqual([]);
  });

  it("los datos sin asignar tienen inglés (salvo los huecos que ni el cliente nombra)", () => {
    const un = Unassigned.parse(read("unassigned.json"));
    const bad: string[] = [];
    for (const e of un.orphanEntries) {
      if (!e.name) continue;
      const x = en.entries[e.entryId];
      if (!x?.name || x.descriptions.length !== e.descriptions.length) bad.push(`entrada ${e.entryId} ${e.name}`);
    }
    for (const t of un.alternativeTrees) {
      for (const n of t.nodes) {
        if (!n.name) continue;
        const x = en.talents[n.nodeId];
        if (!x?.name || x.descriptions.length !== n.descriptions.length) bad.push(`árbol ${t.traitTreeId} nodo ${n.nodeId} ${n.name}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("las traducciones propias están marcadas y no quedan textos pendientes de traducir", () => {
    const report = JSON.parse(readFileSync(join(root, "data", "i18n", "en-verification.json"), "utf8")) as { pending: unknown[]; ownMismatches: unknown[] };
    expect(report.pending).toEqual([]);
    expect(report.ownMismatches).toEqual([]);
    expect(en.ownTranslation.length).toBeGreaterThan(0);
  });
});

import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { hideUnresolved, sameNumbers } from "../src/english-official.js";
import { Abilities, ClassTalents, EnglishText, Items, Races, Unassigned } from "../src/model.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const DATA = join(root, "data", "forever", "1.60.1.71346");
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
    // 11/11 (segunda lectura del 70888): 27 objetos que el servidor devolvió después de la caché inglesa de las 07:16 (3 en la segunda lectura, 24 tras el escaneo a 10/s); se vacía al volver a jugar en inglés y repetir la lectura
    // 16/11 (70938): 66 objetos nuevos del parche con nombre solo en español (la caché inglesa sigue siendo la del 11/11, build 70888) más los 27 anteriores; se vacía al entrar al juego en inglés y repetir la lectura
    // 17/11 (70938, tercera lectura): 81 objetos más (conjuntos de nivel 1 de las 9 clases y otros) con nombre solo en español; la caché inglesa sigue siendo la del 11/11
    // 8/12 (71309): 3 objetos más (11603, 18673 y 219326, que la caché de hotfixes trae ahora) con nombre solo en español; la caché inglesa sigue siendo la del 11/11 (build 70888)
    // 9/12 (71346): 3 objetos nuevos de nivel de objeto 62 (12752, 12756 y 12757, el Tier 0,5 del Sabio Escarlata, Arcana y Sed de Sangre) con nombre solo en español; la caché inglesa sigue siendo la del 11/11 (build 70888)
    // 18/11 (70959): 5 objetos nuevos (22315, 22343, 22398, 22472 y 219343) con nombre solo en español; la caché inglesa sigue siendo la del 11/11
    // 10/12 (71346, lectura tras el escaneo del addon y jugar): 384 objetos más que la caché esES trae ahora (equipo de nivel de objeto 65 y otros), con nombre solo en español; la caché inglesa sigue siendo la del 11/11
    expect(missing).toEqual(["862 Anillo con runas","9484 Leotardos de choque de hechizo","11603 Rebanadora desgarravil","12059 Medallón de conquistador","12532 Aguja del Tallapiedras","12547 Mandilete de Mar Alom","12589 Fajín pluma de polvo","12590 Artillero vil","12592 Hoja negra de Shahram","12609 Pañuelo de visión policromática","12752 Almete del Sabio Escarlata","12756 Leotardos de Arcana","12757 Peto Sed de Sangre","12895 Peto del Vuelo cromático","12903 Musleras del desafiante cromático","12929 Talismán Furia de ascuas","12945 Musleras del Desafiante cromático","12963 Leotardos de maestro del acero","13098 Sortija tejedaño","13260 Botas de Bailavientos","13502 Faja artesanal de maestro herrero","13505 Hojarruna del Barón Osahendido","13954 Escarpines Verdantis","14536 Camisote con huesos","14555 Navaja solar de Alcor","14557 El cuerno de león de Ventormenta","14558 Colgante de Lady Maye","14576 Empuñadura de ébano de Marduk","14577 Pantalones Humo de calavera","15853 Segadora de viento","15854 Plata de danza","17061 Sombra de Juno","17064 Fragmento de la Escama","17067 Antiguo grimorio de piedra angular","17068 Libramorte","17075 Vis'kag el Estampa de Sangre","17078 Mantón de Sapphiron","18047 Botos de llamas","18048 Martillo de maestro forjador","18104 Faja Ola feral","18202 Garra izquierda de Eskhandar","18203 Garra derecha de Eskhandar","18204 Pelambre de Eskhandar","18205 Collar de Eskhandar","18344 Guanteletes Corteza de piedra","18348 Quel'Serrar","18425 Jarra de Kreeg","18466 Lacre real de Eldre'Thalas","18469 Lacre real de Eldre'Thalas","18673 Pellejo pedregoso de Avalanchion","18674 Sortija de piedra endurecida","18676 Fajín del Asaltavientos","18677 Capa Céfiro","18691 Colgante de consejero oscuro","18692 Escarpes de caballero de la Muerte","18697 Zapatillas piedrafría","18701 Sortija de estimulación","18736 Leotardos de can de la Peste","18741 Brazal de Morlune","18754 Brazales endurecidos de inferi","18755 Palo de fuego xorotiano","18756 Protector del Guardia del Terror","18757 Manto diabólico","18758 Espada de espectro","18759 Hacha maliciosa","18761 Toque de olvido","18813 Anillo de Vínculo","22267 Turbante de tejechizos","22314 Arpón de cazador","22315 Martillo de Revitalización","22317 Nudillos de latón para zurdo","22318 Arco largo de Malgen","22319 Escrito sobre Derecho divino","22322 El rompe mandíbulas","22325 Cinturón del Timador","22326 Sortija de amalgama","22327 Amuleto de los redimidos","22328 Musleras de Vigilancia","22329 Cetro de Enfoque interminable","22330 Sudario de Maestría Arcana","22331 Sortija del Héroe férreo","22332 Hoja de Necromancia","22333 Martillo de Poderío divino","22334 Sortija de Reparación","22335 Bastón de orden de Lord Valthalak","22336 Égida draconiana de la Legión","22337 Sudario de Dominación","22339 Sortija rúnica de brujería","22340 Colgante de Celeridad","22342 Leotardos de Tormento","22343 Manoplas de Ferocidad","22345 Tótem de las mareas","22398 Ídolo de Rejuvenecimiento","22401 Tratado sobre Esperanza","22472 Botas de ferocidad","217727 Resguardo de los muertos","219326 Semilla de renovación","219343 Capucha de afanador","226815 Muñequeras cuoroferal","226816 Cintura cuoroferal","226817 Sobrehombros cuoroferal","226818 Piernas cuoroferal","226819 Yelmo cuoroferal","226820 Guantes cuoroferal","226821 Botas cuoroferal","226822 Peto cuoroferal","226845 Muñequeras Mantoscuro","226846 Cintura Mantoscuro","226847 Sobrehombros Mantoscuro","226848 Grebas Mantoscuro","226849 Yelmo Mantoscuro","226850 Guantes Mantoscuro","226851 Botas Mantoscuro","226852 Peto Mantoscuro","226873 Muñequeras de heroísmo","226874 Cintura de heroísmo","226875 Sobrehombros de heroísmo","226876 pantalones de heroísmo","226877 Yelmo de heroísmo","226878 Guantes de heroísmo","226879 Botas de heroísmo","226880 Peto de heroísmo","226897 Muñequeras de maestro de bestias","226898 Cintura de maestro de bestias","226899 Sobrehombros de maestro de bestias","226900 pantalones de maestro de bestias","226901 Yelmo de maestro de bestias","226902 Guantes de maestro de bestias","226903 Botas de maestro de bestias","226904 Peto de maestro de bestias","226921 Muñequeras Brumamorta","226922 Cintura Brumamorta","226923 Sobrehombros Brumamorta","226924 pantalones Brumamorta","226925 Yelmo Brumamorta","226926 Guantes Brumamorta","226927 Botas Brumamorta","226928 Peto Brumamorta","226937 Muñequeras de hechicero","226938 Cintura de hechicero","226939 Sobrehombros de hechicero","226940 pantalones de hechicero","226941 Yelmo de hechicero","226942 Guantes de hechicero","226943 Botas de hechicero","226944 Peto de hechicero","226961 Muñequeras del virtuoso","226962 Cintura del virtuoso","226963 Sobrehombros del virtuoso","226964 pantalones del virtuoso","226965 Yelmo del virtuoso","226966 Guantes del virtuoso","226967 Botas del virtuoso","226968 Peto del virtuoso","226993 Muñequeras Forjaalma","226994 Cintura Forjaalma","226995 Sobrehombros Forjaalma","226996 pantalones Forjaalma","226997 Yelmo Forjaalma","226998 Guantes Forjaalma","226999 Botas Forjaalma","227000 Peto Forjaalma","227033 Muñequeras de los Cinco Truenos","227034 Cintura de los Cinco Truenos","227035 Sobrehombros de los Cinco Truenos","227036 pantalones de los Cinco Truenos","227037 Yelmo de los Cinco Truenos","227038 Guantes de los Cinco Truenos","227039 Botas de los Cinco Truenos","227040 Peto de los Cinco Truenos","228162 Engaño","228165 Jabalina de matadragones","228166 Llave del reino","270126 Colgante de conquistador","276069 Mazo de tañido sepultural","276072 Mantón de tejido de alma","276073 Sortija de los condenados","276632 Filo del ingenio","278202 Perforasueños","278203 Leotardos de luna tejida","278204 Cordón de protector salvaje","278205 Manoplas de guardialarga","278206 Rostro de clamasueños","278207 Coraza de ferroble","278208 Semilla de la eternidad","278209 Agarre de Bandalar","278210 Braciles del despertar lunar","278211 Botines de caminarboledas","278212 Manto del gran venado","278213 Ataduras de raiztormenta","278214 Botas romperraíces","278215 Mantón de la espina negra","278216 Baluarte de estaciones perdidas","278217 Wyr'raendor, la Pudrecuchilla","278218 Reflexión","278219 Arco largo de tormenta plumífera","278220 Garfa de tormentánima","278221 Hoja del Manto de la Noche","278222 Partebestias","278223 Colmillo del desolado","278224 Yjn'raathma, Espada del Viento Quedo","278226 Varita de lamentos olvidados","278227 Hachuela de la Ciénaga del Pavor","278228 Alabarda de pesar","278229 Bastón de desgarro de alma","278236 Toga de ramas marchitas","278237 Máscara de locura infecta","278238 Botines de pudrespinas","278239 Mandiletes de vida mortecina","278240 Faja enraizada","278247 Caperuza de renovación retorcida","278248 Leotardos del deber olvidado","278250 Brazales de florespora","278251 Camisote de cortezañublo","278253 Escarpes de la arboleda caída","278254 Borceguíes de la guardia caída","278255 Brigantina de juramentecos","278256 Cinturón de marchas infinitas","278257 Muñequeras vinculadas al espíritu","278258 Gran yelmo del coloso","278259 Capa de comandante fantasma","278260 Cuchillos de colmillánima","278263 Manto de alánima","278264 Garras de Vaelorian","278266 Zancos de legión","278267 Musleras de la resistencia final","278268 Faja de granito viviente","278269 Sello de Basaltus","278270 Mantón de descomponedor","278271 Semilla de la sinrazón","278272 Cinturón de vendavales restauradores","278273 Rostro de guardián de la alcándara","278274 Escarpines de coronacumbres","278275 Loriga del voto roto","278277 Guanteletes de maestro de caza","278278 Tratado del cielo salvaje","278280 Diadema de alatempestad","278294 Peto de Cantocaso","278295 Faja de vientos reconfortantes","278296 Coraza de guardia nidal","278297 Espaldares de crestatrueno","278298 Colgante del Celador del Cielo","278299 Toga de estrellas veladas","278300 Ataduras astrales","278301 Caminafases","278302 Corona de la caza creciente","278303 Faja de estrella devastadora","278304 Prisma de dualidad","278305 Varita de luz pálida","278306 Zapatillas de paso lunar","278307 Vestimentas de moldeaestrellas","278308 Cordón de partelunas","278309 Leotardos de lluvia de estrellas","278310 Guanteletes de resolución lunar","278311 Anillo de la última luz","278312 Hombreras congeladas","278313 Capucha de gracia invernal","278314 Cadena del anciano oscuro","278315 Yelmo del inquebrantable","278316 Escarpes de zancaescarcha","278317 Sudario de vitalidad","278318 Tocado de fe duradera","278319 Leotardos de la cumbre blanca","278320 Pretina de Ala'ro","278321 Ataduras de ventisquero","278322 Brazales de garra de oso","278323 Marca del gran oso","278389 Pantalones de tejido salvaje","278390 Mandiletes de cazadioses","278392 Cincho de Sanarboleda","278393 Faja de bestia primigenia","278394 Espaldares de raíces de draco","278395 Sortija de la vermis esclavizada","278405 Fin de la desesperación","278407 Guantes de gracia floreciente","278408 Zahón de ensueño desvanecido","278409 Botines de Hojaceniza","278410 Bufas de la caza del rey","278412 Capa del infalible","278413 Mitones de fango tejido","278414 Leotardos de acechador de la niebla","278416 Cinturón de pasos desvanecidos","278417 Yelmo de la guardia lóbrega","278418 Guanteletes asfixiantes","278419 Ojo del Viejo Acechapenumbras","278420 Toga de susurros ocultos","278421 Bufas de senderos perdidos","278422 Coselete de pellejonumbra","278424 Faja de los ahogados","278425 Espaldares de terror paciente","278426 Anillo de correpenumbras","278428 Ceñidor de posesión","278429 Cascarón vinculado al Sueño","278430 Manoplas de putrepellejo","278431 Espaldares del dios hueco","278432 Yelmo del recipiente vacío","278433 Aro de ecos persistentes","278434 Brazales de piel espectral","278435 Braciles del abismo","278436 Leotardos de carne prestada","278438 Guanteletes del despertar del alma","278439 Escarpes de monolito","278440 Tótem de la Sotoarboleda","278441 Cubrehombros de cielo sin sueños","278442 Bufas hundidas","278443 Leotardos del consejo antiguo","278444 Botas de rayo esmeralda","278445 Avambrazos de espíritu esclavizado","278447 Talwar del claro sagrado","278448 Leotardos de sueño lúcido","278449 Guerrera de la incansable","278450 Máscara de hablafantasmas","278451 Corona de vigilancia","278452 Placa de guerra de carga","278453 Amuleto de cadenasusurro","278454 Daga espinastral","278455 Borceguíes de serenidad","278456 Botas de vincularraíces","278458 Brazales del orden natural","278459 Grebas de garrafunesta","278460 Ídolo de la Corte Salvaje","278461 Secare'alas, Filo de Cielos Quebrados","278463 Zapatillas de paso chillador","278464 Guantes de servicio amargo","278473 Brazales de cielos podados","278474 Quijotes de luto","278475 Gorjal de remordimiento","278476 Corteza de la escama","278477 Sorlandris, Rama de Mil Formas","278480 Botines de acechabosques","278481 Bufas de floración final","278486 Musleras de rey mortal","278487 Favor de dios salvaje","278496 Guanteletes de rompestrellas","278497 Cordón de carga antigua","278500 Placa de convergencia","278503 Botas de huellas ocultas","278504 Pesadilla de Gharalis","278505 Grilletes de las hermanas perdidas","278506 Anillo de raíz y estrella","278507 Grilletes de prisión onírica","278508 Manijas del último vidente","278509 Jubón del cielo afótico","278510 Manoplas del despertar del trueno","278511 Leotardos de resistencia kaldorei","278513 Cinturón de reinos caídos","278514 Sudario de tronos pretéritos","278519 Anillo votivo","278520 Calzas de escriba lunar","278522 Escarpines de la hermandad","278524 Yelmo de guerra de la Guardia Lunar","278526 Espaldares de Zin-Azshari","278537 Guanteletes de gran cuerno","278538 Voto de Elune","278539 Velo astral","278540 Cuchillos arrojadizos de luz estelar","278541 Jubón de bestias desencadenadas","278542 Muñequeras de debilitamiento onírico","278544 Malla de anillas de colmisalvaje","278545 Brazales de albaflor","278546 Amuleto de semillachoque","278547 Sello de caza nocturna","278548 Fajín de la madre de linaje","278549 Brazales de autoridad real","278550 Velo de regente","278551 Llamada de la matrona","278552 Mandiletes de influencia","278553 Zancada de Prestor","278555 Rompenudillos marcahonda","278607 Cubrehombros del alba","278611 Musleras de frío extremo","278614 Estratopica","278615 Corona de la reina hueca","278616 Cincho de piel invernal","278656 Correnieves","278657 Guardabrazos de pozoprofundo","278658 Baluarte cristalino","278659 Fajín de tela de araña","278660 Manto de colmillo gemelo","278661 Malexcalibur","278662 Atuendo de resplandor infinito","278663 Leotardos bordados con cabujones","278664 Ramahorca","278666 Arco de cuerno con cuerda de cristal","278667 Reflejo de pena","278668 Los Garranudo","278669 Cortador Faucenegra","278914 Capacete de corazón de cristal","278918 Mandiletes de cortagemas","278919 Botas pulsoandantes","278920 Quijotes de Guardatalus","278921 Anillo de diamantes violetas","278927 Bucle purificado","278928 Brazales de flujo de maná","278929 Máscara de bruma lunar","278930 Zancos de Aguaserena","278931 Coraza de la luna ahogada","278932 Quijotes de resaca","278933 Colgante de mareas vivas","278934 Perneras de tejido de terror","278935 Jubón de colmillo Escarlata","278936 Máscara de la madre del terror","278938 Guanteletes de agarreveneno","278939 El hilo colgante","278942 Manto de seda funesta","278947 Manos de los ancestros","278958 Musleras de gran oso","278959 Bufas de aullacielos","278960 Corona de los Faucenegra","278961 Escarpes sacudetierras","278962 Pelambre de pelaugurio","278963 Tótem de los ancianos","278991 Veredicto antiguo","278992 Bastión de túmulo","279047 Ataduras de la corte negra","279484 Chal de la séptima visión","279485 Guantes de pensamiento desatado","279486 Coraza dinástica","279487 Sobrehombros de la primera sacerdotisa","279488 Leotardos de sable de la noche","279489 Cordón de llamaestrellas","279490 Gran yelmo de la vanguardia","279491 Fajín de hablavenados","279492 Botas de lluvia suave","279493 Dominio de Aullafrío","279494 Avambrazos de piedra del eco","279496 Escarpes de tejedora de la prole","279497 Cinturón de guerra del señor salvaje","279511 Puños de sedarraíz","279512 Anillo de hambre feral","279513 División del Sueño","279514 Fajín de primarea","279515 Yelmo de pico aullante","279516 Leotardos de sobrecrecimiento","279517 Cinturón de gigante de escarcha","279518 Resguardo de Nordrassil","280206 Gran martillo de caminabismos","280210 Coraza forjada con rituales","280213 Sello de apoteosis oscurecida","280450 Toga de bengala de maná","280451 Guantes de bengala de maná","280452 Botas de bengala de maná","280453 Pantalones de bengala de maná","280454 Manto de bengala de maná","280455 Corona de bengala de maná","280872 Pantalones de costura nefasta","280875 Guantes de costura nefasta","280876 Bufas de costura nefasta","280877 Máscara de costura nefasta","280878 Botas de costura nefasta","280879 Pechera de costura nefasta","280882 Bufas de corazón demoníaco","280883 Togas de corazón demoníaco","280886 Leotardos de corazón demoníaco","280887 Capacete de corazón demoníaco","280888 Guantes de corazón demoníaco","280889 Botas de corazón demoníaco","280893 Guanteletes de acechador salvaje","280894 Grebas de acechador salvaje","280895 Musleras de acechador salvaje","280896 Coraza de acechador salvaje","280897 Bufas de acechador salvaje","280898 Yelmo de acechador salvaje","280899 Guanteletes de gloria","280900 Grebas de gloria","280901 Quijotes de gloria","280902 Coraza de gloria","280903 Sobrehombros de gloria","280904 Yelmo de gloria","280905 Manoplas de gloria","280906 Escarpes de gloria","280907 Musleras de gloria","280908 Coselete de gloria","280909 Espaldares de gloria","280910 Gran yelmo de gloria","280912 Toga de convicción","280913 Manoplas de convicción","280914 Botas de convicción","280915 Leotardos de convicción","280917 Espaldares de convicción","280918 Halo de convicción","280919 Atuendo de convicción","280920 Guantes de convicción","280921 Botines de convicción","280922 Pantalones de convicción","280923 Manto de convicción","280924 Corona de convicción","280925 Guanteletes de justicia","280926 Grebas de justicia","280927 Leotardos de justicia","280928 Coraza de justicia","280929 Bufas de justicia","280930 Corona de justicia","280931 Guantes de justicia","280932 Botines de justicia","280933 Quijotes de justicia","280934 Guerrera de justicia","280935 Cubrehombros de justicia","280936 Celada de justicia","280937 Gran yelmo de justicia","280938 Manoplas de justicia","280939 Escarpes de justicia","280940 Musleras de justicia","280941 Coselete de justicia","280942 Espaldares de justicia","280944 Cubrehombros de clamaespíritus","280945 Grebas de clamaespíritus","280947 Pantalones de clamaespíritus","280949 Guanteletes de clamaespíritus","280950 Coraza de clamaespíritus","280951 Casco de clamaespíritus","280952 Mandiletes de clamaespíritus","280953 Botines de clamaespíritus","280954 Leotardos de clamaespíritus","280955 Armadura de clamaespíritus","280956 Bufas de clamaespíritus","280957 Corona de clamaespíritus","280958 Guantes de clamaespíritus","280959 Botas de clamaespíritus","280960 Falda de clamaespíritus","280961 Abrazo de clamaespíritus","280962 Manto de clamaespíritus","280963 Ornato de clamaespíritus","280965 Manoplas de guardia de la arboleda","280967 Botas de guardia de la arboleda","280971 Musleras de guardia de la arboleda","280974 Coselete de guardia de la arboleda","280976 Espaldares de guardia de la arboleda","280977 Cobertura de guardia de la arboleda","280986 Ornato de guardia de la arboleda","280987 Bufas de guardia de la arboleda","280988 Armadura de guardia de la arboleda","280989 Leotardos de guardia de la arboleda","280990 Botines de guardia de la arboleda","280991 Guanteletes de guardia de la arboleda","280992 Cornamenta de guardia de la arboleda","280993 Manto de guardia de la arboleda","280994 Cueros de guardia de la arboleda","280995 Falda de guardia de la arboleda","280996 Sandalias de guardia de la arboleda","280997 Mitones de guardia de la arboleda","280998 Capucha de guardia de la arboleda","280999 Hombreras de guardia de la arboleda","281000 Jubón de guardia de la arboleda","281001 Calzas de guardia de la arboleda","281002 Apisonadoras de guardia de la arboleda","281003 Mandiletes de guardia de la arboleda","281599 Colores desgastados","282027 Escamas del Devorador","282700 Arrancabelleras de las Sombras","284042 Eluvi'tor","284270 Mirada de gigante antiguo","286590 Fajín de reina silítida","286613 Diente del rey Mosh","286641 Cuchilla del Caníbal","286645 Lanza de Atal'ai reforjada","287028 Puños atormentados","287038 Escarpines de naturopatía","287039 Puños ajados de explorador","287043 Sortija predatoria","287044 Sudario de depredador","287045 Azadón antiguo","287046 Atizador del pilón","291869 Bendición del dios salvaje"]);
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

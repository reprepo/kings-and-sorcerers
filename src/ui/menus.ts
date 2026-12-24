// Alkuvalikko, taukovalikko ja loppuruutu.
import type { AudioSettings } from '../audio/engine';
import { CLIMATE_LABELS, DAY_PHASE_LABELS, MAP_KIND_TEXTS, getLang, onOffLabel, tr, type Lang } from '../i18n';
import type { ClimatePace, Faction, MapKind, MapSizeKey, Season, TutorialPart, UnitKind } from '../sim/types';
import { AudioControls } from './audio-controls';
import { button, copyButton, h, setAttr, setButtonLabel, setText, show } from './dom';
import { fullscreenButton } from './fullscreen';
import { LanguagePicker, SpeedPicker } from './hud';
import { KING_NAMES_KEY } from './hotkeys';
import { icon, unitPictureRow } from './icons';
import { ensureInkFilters, inkBox, inkCrestSvg, inkPlainButtons, inkRuleSvg } from './ink';
import { formatTime, randomSeed } from './logic';
import { FACTION_NAMES, FACTION_ORDER, FACTION_TRAITS } from './names';
import { CLIMATE_PACE_CHOICES, MAP_KIND_CHOICES, MAP_SIZE_CHOICES, SEASON_CHOICES, fixLineup, playerCount, sizeAllowed, withMapKind, type Settings } from './settings';
import { LineupEditor, lineupNote } from './lineup';
import { moveFocusByArrow, PagedList, Pages } from './pages';
import type { ShowcaseInfo } from './showcase';

/** Ohjeen rivi: otsikko, teksti ja karttatyyppi, jolla rivi näkyy (puuttuu = molemmilla). */
type HelpRow = readonly [what: string, how: string, only?: MapKind];
const forMap = (rows: readonly HelpRow[], map: MapKind): readonly [string, string][] =>
  rows.filter(([, , only]) => only === undefined || only === map).map(([what, how]) => [what, how]);

/** Pelin ohje karttatyypin mukaan: Mantereella ei puhuta laivoista eikä saarista, Saaristossa on meri- ja ilmasodan osat. */
export function helpSteps(map: MapKind = 'classic'): readonly [what: string, how: string][] {
  return forMap(allSteps(), map);
}
function allSteps(): readonly HelpRow[] {
  return getLang() === 'fi'
    ? [
      ['Valitse joukkoja', 'Klikkaa joukkoa tai vedä laatikko joukkojen ympärille.'],
      ['Rakenna ja kouluta', 'Valitse kuningas tai työläinen ja paina rakennusta paneelista. Joukot koulutetaan klikkaamalla valmista rakennusta.'],
      ['Anna käsky', 'Paina käskyä paneelista ja klikkaa karttaa. Shift pohjassa käsky menee jonoon.'],
      ['Kaukaiset joukot', 'Kuninkaan, komentajien ja omien rakennusten lähellä joukot tottelevat heti, mutta kauemmas käskyn vie päärakennuksessa koulutettu viestinviejä. Kaukaisista näet vain viimeisimmän tiedon.'],
      ['Pelaa yhdessä', 'Puolesi häviää vasta, kun sen kaikki kuninkaat ovat kuolleet. Jos omasi kaatuu, pelaat edelleen omilla joukoillasi, ja ne tottelevat heti myös liittolaisen kuninkaan lähellä.'],
      ['Oikea klikkaus', 'Nopein käsky: joukko liikkuu, hyökkää, hakee tai korjaa kohteen mukaan.'],
      ['Saaret', 'Tiedustelijat ja viestinviejät soutavat itse, muut tarvitsevat laivan tai ilmakuljetuksen. Laajenna viemällä työläisiä vapaalle saarelle ja rakentamalla päärakennus kultakaivoksen viereen.', 'archipelago'],
      ['Lennä', 'Ilmakeskus kouluttaa ilmajoukot. Valitut joukot nousevat kyytiin, kun klikkaat omaa kuljetusta oikealla, ja maihin, kun painat Pura (T) ja klikkaat karttaa.'],
      ['Merille', 'Rakenna telakka rantaan. Laiva lastaa ja purkaa rannassa, ja jos se uppoaa, kaikki kyydissä kuolevat, myös kuningas; toiselle saarelle käsketyt maajoukot hakee vapaa kuljetus.', 'archipelago'],
      ['Merisota', 'Laivat ampuvat maalle 3 ruudun päähän, taistelulaiva 7 ja lippulaiva 16. Maajoukot kahlaavat rannasta ruudun verran (katapultti ja kärry eivät), ja lähitaistelijat lyövät sieltä laivoja.', 'archipelago'],
      ['Huijaa', 'Velho ottaa vihollisen tiedustelijan tai viestinviejän hallintaan ja väärentää sen kartan tai käskyn. Valitse käskyn saajat klikkaamalla; muutokset menevät läpi, vaikka aika loppuisi.'],
      ['Liiku kartalla', 'Rulla suurentaa. Vedä karttaa rulla pohjassa tai vie hiiri ikkunan reunaan.'],
    ]
    : [
      ['Select units', 'Click a unit or drag a box around units.'],
      ['Build and train', 'Select the king or a worker and pick a building from the panel. Click a finished building to train units.'],
      ['Give orders', 'Click an order in the panel, then click the map. Hold Shift to queue orders.'],
      ['Distant units', 'Units near your king, commanders or buildings obey immediately; farther away, a messenger trained at the town hall carries the order. You only see the last known state of distant units.'],
      ['Play as a team', "Your side loses only when all its kings are dead. If yours falls, you keep playing with your own units, and they also obey immediately near an ally's king."],
      ['Right-click', 'The fastest order: units move, attack, gather or repair, depending on the target.'],
      ['Islands', 'Scouts and messengers row by themselves; everyone else needs a ship or an air transport. To expand, carry workers to a free island and build a main building next to its gold mine.', 'archipelago'],
      ['Take to the air', 'The air complex trains aircraft. Selected units board when you right-click your transport; press Unload (T) and click the map to land them.'],
      ['Go to sea', 'Build a shipyard on the shore. Ships load and unload at the shore, and if one sinks, everyone aboard dies, the king too; a free transport fetches land units ordered to another island.', 'archipelago'],
      ['Naval war', 'Ships reach 3 tiles inland, battleships 7 and flagships 16. Land units wade one tile from the shore (not catapults or carts), and melee units hit ships from there.', 'archipelago'],
      ['Deceive', 'A sorcerer can mind-control an enemy scout or messenger and forge its map or order. Click enemy units to choose who gets the order; if you are cut short, your changes still go through.'],
      ['Move the camera', 'Scroll to zoom. Drag with the middle button or move the mouse to the window edge.'],
    ];
}

/** Pikanäppäimet karttatyypin mukaan (laivojen näppäimet vain Saaristossa). */
export function helpKeys(map: MapKind = 'classic'): readonly [keys: string, what: string][] {
  return forMap(keys(), map);
}
function keys(): readonly HelpRow[] {
  return getLang() === 'fi'
    ? [
      ['M, A, G, F, O, P', 'liiku, hyökkää (kohteeseen tai alueelle), ammu kohtaan, taistele, seuraa, partioi (Shift lisää partiopisteitä)'],
      ['A + oma kohde', 'tuhoa oma tai liittolaisen joukko tai rakennus (ei kuningasta eikä viimeistä päärakennusta)'],
      ['S, Q, C, H', 'seis, valitse samanlaiset, kysy tilanne, palaa kotiin kun valmis'],
      ['L, Shift + L, D', 'käytöstila seuraava/edellinen (Älä hyökkää → Puolustaudu → Hyökkää vapaasti), pidä paikka'],
      ['Klikkaus käytöstilanappiin', 'vasen: seuraava tila, oikea: edellinen'],
      ['G, W, I, R, D', 'työläiset: hae kultaa, hae puuta, auta rakentamaan, korjaa, pura rakennus (G ja W vievät kuorman, kun työläinen kantaa sitä)'],
      ['X', 'työmaa: peru rakentaminen'],
      ['Z, X, V', 'rakennusvälilehdet: Perus, Kehitys, Puolustus (ja rakennuksen näppäin)'],
      ['R, L, Q', 'rakennus: kokoontumispiste, nollaa lippu, jono/kiintiö-tila'],
      ['Klikkaus yksikkönappiin', 'vasen +1 (Shift +5), oikea −1 (Shift −5)'],
      ['Shift + R', 'toista: käskyjono tai koulutusjono kiertää loputtomasti'],
      ['I, V, Y, E', 'Mielenhallinta, näkymättömyys, parannus ja tulipallo'],
      ['J, U, N, W, K', 'säävelho (Noble): jääsilta, sumu, muta, vastatuuli, salama'],
      ['J, U, N', 'manaaja (Brute): nosta kaatunut, ruumiin räjäytys, kuolleen muisti'],
      ['Shift + X, Shift + Z', 'velho: automaattinen hallinta, automaattinen parannus (tai loitsun painikkeen oikea nappi)'],
      ['Shift + C', 'manaaja: automaattinen nosto, työläinen ja kuningas: automaattinen korjaus (tai painikkeen oikea nappi)'],
      ['P', 'taian pyhäkkö: ylennä lähin oppilas velhoksi'],
      ['B, Z, R', 'M.O.L.E kaivaudu, griippiratsastaja laskeudu; hallittu yksikkö: väärennä, vapauta'],
      ['X', 'kilpimies: kilpimuuri ylös tai alas'],
      ['K, Shift + K', 'ruutikärry: naamioi ansaksi; laukaisevatko sen myös viestinviejät ja tiedustelijat'],
      ['N', 'miinalaiva: laske merimiinoja, vedä hiirellä rivi', 'archipelago'],
      ['G, S', 'tykkitorni: ammu kohtaan, palaa ampumaan itse'],
      ['T', 'ilmakuljetus: pura kyydissä olevat (oikea klikkaus omaan ilmakuljetukseen: nouse kyytiin)', 'classic'],
      ['T', 'kuljetus: pura kyydissä olevat (oikea klikkaus omaan kuljetukseen: nouse kyytiin; laiva rannassa)', 'archipelago'],
      ['T, H, A, B, F, I, S, M, O', 'telakka: kuljetus-, hävittäjä-, ilmatorjunta-, taistelu- ja lippulaiva, tulilaiva (Brute), sukellusvene (Noble), miinalaiva, tiedustelulaiva', 'archipelago'],
      ['H (laivat)', 'palaa telakalle, kun valmis; sukellusvene ja tiedustelulaiva tuovat piirroksensa', 'archipelago'],
      ['F1–F5', 'kuningas, komentajat, kaikki sotilaat, vapaa työläinen, vapaa tiedustelija'],
      ['Ctrl + 1–9', 'tallenna valinta ryhmään (korvaa vanhan)'],
      ['Shift + 1–9', 'lisää valinta ryhmään'],
      ['1–9', 'valitse ryhmä (2× keskitä)'],
      ['Shift + klikkaus', 'lisää valintaan tai poista siitä (joukot tai samanlaiset rakennukset)'],
      ['2× klikkaus', 'valitse kaikki samanlaiset joukot tai rakennukset ruudulta; käsky menee jokaiselle valitulle rakennukselle'],
      ['Shift + käsky', 'lisää jonoon, jono lähtee, kun nostat Shiftin'],
      ['Shift + klikkaus jonossa olevaan rakennukseen', 'poista se jonosta'],
      ['Välilyönti + käsky', 'tee heti, jono jatkuu sen jälkeen'],
      ['Nuolet, välilyönti', 'siirrä karttaa, näytä päärakennus'],
      ['Pause, Esc, + ja −', 'tauko, valikko, nopeus'],
      ['Enter', 'kirjoita viesti tai komento (/help näyttää komennot)'],
      ['§', '2×: pingaa liittolaiselle (myös pikkukartalla); kirjoita halutessasi teksti, Enter lähettää ja Esc peruu; pohjassa + veto: piirrä'],
      ['F11', 'koko näyttö'],
      ['Alt + N', 'pelaajien nimet kuninkaiden päällä päälle tai pois'],
      ['Ctrl + Z', 'kumoa viimeisin muutos karttaa väärentäessä'],
    ]
    : [
      ['M, A, G, F, O, P', 'move, attack (target or area), attack ground, fight, follow, patrol (Shift adds patrol points)'],
      ['A + own target', "destroy your own or an ally's unit or building (not a king or the last main building)"],
      ['S, Q, C, H', 'stop, select similar, check status, return home when done'],
      ['L, Shift + L, D', "next/previous stance (Don't attack → Defend → Fire at will), hold position"],
      ['Click the stance button', 'left: next stance, right: previous'],
      ['G, W, I, R, D', 'workers: gather gold, gather wood, help build, repair, dismantle. G and W return the load when workers carry one'],
      ['X', 'construction site: cancel'],
      ['Z, X, V', 'build tabs: Basic, Tech, Defense (then building key)'],
      ['R, L, Q', 'building: set rally point, clear rally, queue/quota mode'],
      ['Click a unit button', 'left +1 (Shift +5), right −1 (Shift −5)'],
      ['Shift + R', 'repeat: order queue or training queue loops forever'],
      ['I, V, Y, E', 'Mind control, invisibility, heal, and fireball'],
      ['J, U, N, W, K', 'weather mage (Noble): ice bridge, fog, mud, headwind, lightning'],
      ['J, U, N', 'necromancer (Brute): raise dead, corpse blast, memory of the dead'],
      ['Shift + X, Shift + Z', 'sorcerer: automatic mind control, automatic heal (or right-click the spell button)'],
      ['Shift + C', 'necromancer: automatic raise dead, workers and king: automatic repair (or right-click the button)'],
      ['P', 'magical sanctum: promote the nearest apprentice to sorcerer'],
      ['B, Z, R', 'M.O.L.E burrow, griffin rider land; controlled unit: forge, release'],
      ['X', 'shield bearer: shield wall up or down'],
      ['K, Shift + K', 'powder cart: disguise as a trap; do messengers and scouts set it off too'],
      ['N', 'minelayer: lay sea mines, drag a row with the mouse', 'archipelago'],
      ['G, S', 'cannon tower: attack ground, back to automatic fire'],
      ['T', 'air transport: unload passengers (right-click your air transport to board)', 'classic'],
      ['T', 'transport: unload passengers (right-click your transport to board; ships at the shore)', 'archipelago'],
      ['T, H, A, B, F, I, S, M, O', 'shipyard: transport, fighter, anti-air, battle and flag ship, fire ship (Brute), submarine (Noble), minelayer, scout ship', 'archipelago'],
      ['H (ships)', 'return to shipyard when done; submarines and scout ships bring back their map', 'archipelago'],
      ['F1–F5', 'king, commanders, all soldiers, idle worker, idle scout'],
      ['Ctrl + 1–9', 'save selection to group (overwrites)'],
      ['Shift + 1–9', 'add selection to group'],
      ['1–9', 'select group (2× center)'],
      ['Shift + click', 'add to or remove from selection (units or buildings of the same type)'],
      ['2× click', 'select all similar units or buildings on screen; every selected building gets the order'],
      ['Shift + order', 'add to queue; sent when you release Shift'],
      ['Shift + click a queued building', 'remove it from the queue'],
      ['Space + order', 'do it now, the queue continues afterwards'],
      ['Arrow keys, Space', 'pan map, center on main building'],
      ['Pause, Esc, + and −', 'pause, menu, speed'],
      ['Enter', 'write a chat message or a command (/help lists the commands)'],
      ['§ or `', '2×: ping your ally (also on the minimap); type a text if you like, Enter sends and Esc cancels; hold + drag: draw'],
      ['F11', 'fullscreen'],
      ['Alt + N', 'show or hide player names above kings'],
      ['Ctrl + Z', 'undo last edit while forging a map'],
    ];
}

/** Pikanäppäimet sivuittain. Sivu alkaa annetusta näppäinrivistä, ja järjestys on sama kuin luettelossa. */
const KEY_PAGES: readonly { from: string; name(map: MapKind): string }[] = [
  { from: 'M, A, G, F, O, P', name: () => tr('Orders and building', 'Käskyt ja rakentaminen') },
  { from: 'I, V, Y, E', name: (map) => (map === 'archipelago' ? tr('Special units and ships', 'Erikoisjoukot ja laivat') : tr('Special units', 'Erikoisjoukot')) },
  { from: 'F1–F5', name: () => tr('Selection and map', 'Valinnat ja kartta') },
];
export function helpKeyPages(map: MapKind = 'classic', online = false): { name: string; rows: readonly [keys: string, what: string][] }[] {
  const rows = online ? onlineKeys(map) : helpKeys(map), at = KEY_PAGES.map((p) => rows.findIndex(([k]) => k === p.from));
  return KEY_PAGES.map((p, i) => ({ name: p.name(map), rows: rows.slice(at[i], at[i + 1]) }));
}

const list = (cls: string, rows: readonly (readonly [string, string])[]): HTMLElement =>
  h('dl', { class: cls }, ...rows.map(([k, w]) => h('div', {}, h('dt', {}, k), h('dd', {}, w))));

const mapKindName = (map: MapKind): string => MAP_KIND_CHOICES.find((c) => c.value === map)?.label ?? map;

/** Ohjeen sivut: ensin pelin kulku, sitten pikanäppäimet aiheittain. intro = tekstit ennen pelin kulkua. */
function helpPages(map: MapKind, online: boolean, ...intro: HTMLElement[]): { name: string; el: HTMLElement }[] {
  return [
    { name: tr('Basics', 'Pelin kulku'), el: h('div', { class: 'ohje', 'data-map': map }, ...intro, list('vaiheet', helpSteps(map))) },
    ...helpKeyPages(map, online).map((p) => ({ name: p.name, el: h('div', { class: 'ohje', 'data-map': map }, h('span', { class: 'otsake' }, tr('Shortcuts', 'Pikanäppäimet')), list('ohjeet', p.rows)) })),
  ];
}

/** Ottelun aikainen valikko (online = verkko-ottelussa): otsikko, välilehdet ja aina näkyvä paluunappi. Ensimmäisellä sivulla ovat valikon omat osat,
 *  muilla sen karttatyypin ohjeet, jolla pelataan. */
export function matchMenuCard(title: string, name: string, first: HTMLButtonElement, menu: HTMLElement, map: MapKind, open: number, online = false): { el: HTMLElement; pages: Pages } {
  const pages = new Pages(title, 'ohjesivut');
  pages.fill([{ name, el: menu }, ...helpPages(map, online, h('p', { class: 'selitys' }, `${MAP_KIND_TEXTS.map}: ${mapKindName(map)}`))]);
  pages.show(open);
  const el = h('div', { class: 'pergamentti revittu kortti otteluvalikko' },
    h('div', { class: 'modaali-yla' }, h('h1', {}, title), first), pages.tabs, pages.body);
  return { el, pages };
}
/** Verkossa ei ole komentoja, ja nopeus on huoneen asetus. */
const onlineKeys = (map: MapKind): readonly [keys: string, what: string][] => helpKeys(map).map(([k, what]) =>
  k === 'Enter' ? [k, tr('write a chat message', 'kirjoita viesti')] : k.startsWith('Pause, Esc') ? ['Pause, Esc', tr('pause, menu', 'tauko, valikko')] : [k, what]);

/** Alkuvalikon ohjeen karttatyyppi tämän istunnon ajan: viimeksi ohjeesta tai ottelun asetuksista valittu. */
let helpChoice: MapKind | null = null;
export const helpMapChoice = (fallback: MapKind): MapKind => helpChoice ?? fallback;
export const rememberHelpMap = (map: MapKind | null): void => { helpChoice = map; };

/** Alkuvalikon ohje: Manner / Saaristo -valitsin ja valitun karttatyypin ohjeet. */
export class HelpBrowser {
  readonly el: HTMLElement;
  private pages = new Pages(tr('Instructions', 'Ohjeet'), 'ohjesivut');
  private picker = new Map<MapKind, HTMLButtonElement>();
  private map: MapKind;
  /** intro = peliä esittelevä teksti pelin kulun alussa. */
  constructor(fallback: MapKind, private intro: string) {
    this.map = helpMapChoice(fallback);
    const group = h('div', { class: 'ryhma karttatyyppi ohje-valinta', role: 'group', 'aria-label': tr('Instructions for map', 'Ohjeet kartalle') });
    for (const m of MAP_KIND_CHOICES) {
      const b = button(m.label, () => this.set(m.value, true), { cls: 'valinta' });
      this.picker.set(m.value, b);
      group.append(b);
    }
    this.el = h('div', { class: 'ohje-selain' }, h('div', { class: 'ohje-yla' }, this.pages.tabs, group), this.pages.body);
    this.set(this.map, false);
  }
  get current(): MapKind { return this.map; }
  /** remember = käyttäjä valitsi itse: valinta muistetaan istunnon ajan. */
  set(map: MapKind, remember: boolean): void {
    this.map = map;
    if (remember) rememberHelpMap(map);
    for (const [k, b] of this.picker) setAttr(b, 'aria-pressed', String(k === map));
    this.pages.fill(helpPages(map, false, h('p', { class: 'johdanto' }, this.intro)));
  }
}

const factionCards = (): Record<Faction, { army: string; kinds: readonly UnitKind[] }> => ({
  brute: { army: tr('Smash the opponent', 'Murskaa vihollinen'), kinds: ['swordsman', 'giant', 'flyingWagon'] },
  noble: { army: tr('Outsmart the opponent', 'Päihitä vastustaja älyllä'), kinds: ['swordsman', 'spy', 'mole'] },
});

/** Kaksi korttia, joista toinen on aina valittuna. Vihollinen saa toisen. */
export class FactionPicker {
  readonly el: HTMLElement;
  private cards = new Map<Faction, HTMLButtonElement>();
  constructor(onpick: (f: Faction) => void) {
    this.el = h('div', { class: 'puolet', role: 'group', 'aria-label': tr('Choose your faction', 'Valitse puolesi') });
    const cards = factionCards();
    for (const f of FACTION_ORDER) {
      const c = cards[f];
      const b = h('button', { type: 'button', class: 'puoli', title: FACTION_TRAITS[f], onclick: () => onpick(f) },
        h('span', { class: 'teksti' }, h('strong', {}, FACTION_NAMES[f]), h('span', {}, c.army)),
        unitPictureRow(c.kinds, f));
      this.cards.set(f, b);
      this.el.append(b);
    }
  }
  set(f: Faction): void { for (const [k, b] of this.cards) setAttr(b, 'aria-pressed', String(k === f)); }
}

/** Karttatyypin valinta (Manner / Saaristo). */
class MapKindPicker {
  readonly el: HTMLElement;
  private buttons = new Map<MapKind, HTMLButtonElement>();
  constructor(onpick: (m: MapKind) => void) {
    this.el = h('div', { class: 'ryhma karttatyyppi', role: 'group', 'aria-label': MAP_KIND_TEXTS.map });
    for (const m of MAP_KIND_CHOICES) {
      const b = button(m.label, () => onpick(m.value), { cls: 'valinta' });
      this.buttons.set(m.value, b);
      this.el.append(b);
    }
  }
  set(v: MapKind): void { for (const [k, b] of this.buttons) setAttr(b, 'aria-pressed', String(k === v)); }
}

/** Kartan koon valinta yksinpeliin. */
class MapSizePicker {
  readonly el: HTMLElement;
  private buttons = new Map<MapSizeKey, HTMLButtonElement>();
  constructor(onpick: (m: MapSizeKey) => void) {
    this.el = h('div', { class: 'ryhma karttakoko', role: 'group', 'aria-label': tr('Map size', 'Kartan koko') });
    for (const m of MAP_SIZE_CHOICES) {
      const b = button(m.label, () => onpick(m.value), { cls: 'valinta' });
      this.buttons.set(m.value, b);
      this.el.append(b);
    }
  }
  set(v: MapSizeKey): void { for (const [k, b] of this.buttons) setAttr(b, 'aria-pressed', String(k === v)); }
  /** Saaristossa ja 5–6 pelaajalla pieni ja keskikokoinen kartta ovat pois käytöstä. */
  allow(kind: MapKind, players: number): void {
    for (const [k, b] of this.buttons) {
      const ok = sizeAllowed(kind, k, players);
      b.disabled = !ok;
      b.title = ok ? '' : sizeAllowed(kind, k) ? tr('5–6 players require at least a large map.', '5–6 pelaajaa vaatii vähintään suuren kartan.') : MAP_KIND_TEXTS.sizeRule;
    }
  }
}

/** Kaksiasentoinen valinta (Päällä / Pois). */
export class TogglePicker {
  readonly el: HTMLElement;
  private onBtn: HTMLButtonElement;
  private offBtn: HTMLButtonElement;
  constructor(label: string, onpick: (on: boolean) => void, onLabel = onOffLabel(true), offLabel = onOffLabel(false)) {
    this.el = h('div', { class: 'ryhma kytkin', role: 'group', 'aria-label': label });
    this.onBtn = button(onLabel, () => onpick(true), { cls: 'valinta' });
    this.offBtn = button(offLabel, () => onpick(false), { cls: 'valinta' });
    this.el.append(this.onBtn, this.offBtn);
  }
  set(v: boolean): void {
    setAttr(this.onBtn, 'aria-pressed', String(v));
    setAttr(this.offBtn, 'aria-pressed', String(!v));
  }
}

export const kingNamesLabel = (): string => tr('Player names above kings', 'Pelaajien nimet kuninkaiden päällä');
/** Ottelun valikon kytkin kuninkaiden nimille otsikkoineen. */
export function kingNamesToggle(on: boolean, set: (on: boolean) => void): { parts: HTMLElement[]; toggle: TogglePicker } {
  const toggle = new TogglePicker(kingNamesLabel(), set);
  toggle.set(on);
  return { parts: [h('span', { class: 'otsake' }, `${kingNamesLabel()} (${KING_NAMES_KEY.label})`), toggle.el], toggle };
}

/** Vuodenajan valinta (Kesä / Syksy / Talvi / Kevät). */
class SeasonPicker {
  readonly el: HTMLElement;
  private buttons = new Map<Season, HTMLButtonElement>();
  constructor(onpick: (s: Season) => void) {
    this.el = h('div', { class: 'ryhma kausivalinta', role: 'group', 'aria-label': CLIMATE_LABELS.startSeason });
    for (const c of SEASON_CHOICES) {
      const b = button(c.label, () => onpick(c.value), { cls: 'valinta' });
      this.buttons.set(c.value, b);
      this.el.append(b);
    }
  }
  set(v: Season): void { for (const [k, b] of this.buttons) setAttr(b, 'aria-pressed', String(k === v)); }
}

/** Syklin keston valinta (Lyhyt / Normaali / Pitkä). */
class ClimatePacePicker {
  readonly el: HTMLElement;
  private buttons = new Map<ClimatePace, HTMLButtonElement>();
  constructor(onpick: (p: ClimatePace) => void) {
    this.el = h('div', { class: 'ryhma syklikesto', role: 'group', 'aria-label': CLIMATE_LABELS.cycleLength });
    for (const c of CLIMATE_PACE_CHOICES) {
      const b = button(c.label, () => onpick(c.value), { cls: 'valinta' });
      this.buttons.set(c.value, b);
      this.el.append(b);
    }
  }
  set(v: ClimatePace): void { for (const [k, b] of this.buttons) setAttr(b, 'aria-pressed', String(k === v)); }
}

type MenuModal = 'play' | 'help' | 'settings' | 'tutorial';

/** Tutoriaalien valitsin: nimi, kuvaus ja kummankin puolen joukot, jotka siinä opetetaan. */
interface TutorialInfo { name: string; help: string; cards: Record<Faction, { units: string; kinds: readonly UnitKind[] }> }
const tutorialInfo = (): Record<TutorialPart, TutorialInfo> => ({
  basics: {
    name: tr('Basics', 'Perusteet'),
    help: tr(
      'Teaches building, orders, scouting, forged messages and the sorcerer. Start here if the game is new to you.',
      'Opettaa rakentamisen, käskyt, tiedustelun, väärennetyt viestit ja velhon. Aloita tästä, jos peli on sinulle uusi.',
    ),
    cards: {
      noble: { units: tr('Scout + Apprentice', 'Tiedustelija + Velhon oppilas'), kinds: ['scout', 'apprentice'] },
      brute: { units: tr('Scout + Apprentice', 'Tiedustelija + Velhon oppilas'), kinds: ['scout', 'apprentice'] },
    },
  },
  special: {
    name: tr('Special units', 'Erikoisjoukot'),
    help: tr(
      'Teaches the special units of the faction you choose, plus the carrier pigeon, centaur and shield bearer that both factions share. Play the basics first if the game is new to you.',
      'Opettaa valitsemasi puolen erikoisjoukot sekä molempien puolten yhteiset viestikyyhkyn, kentaurin ja kilpimiehen. Pelaa ensin perusteet, jos peli on sinulle uusi.',
    ),
    cards: {
      noble: { units: tr('Spy + M.O.L.E + Weather mage + Griffin rider', 'Vakooja + M.O.L.E + Säävelho + Griippiratsastaja'), kinds: ['spy', 'mole', 'weatherMage', 'griffinRider'] },
      brute: { units: tr('Giant + Powder cart + Necromancer + Flying wagon', 'Jätti + Ruutikärry + Manaaja + Lentävä vaunu'), kinds: ['giant', 'powderCart', 'necromancer', 'flyingWagon'] },
    },
  },
  sea: {
    name: mapKindName('archipelago'),
    help: tr(
      'Teaches ships, landings, air war and winter ice. Play the basics first if the game is new to you.',
      'Opettaa laivat, maihinnousun, ilmasodan ja talven jään. Pelaa ensin perusteet, jos peli on sinulle uusi.',
    ),
    cards: {
      noble: { units: tr('Submarine', 'Sukellusvene'), kinds: ['submarine'] },
      brute: { units: tr('Fire ship + Flying wagon', 'Tulilaiva + Lentävä vaunu'), kinds: ['fireShip', 'flyingWagon'] },
    },
  },
});

/** Tutoriaalin valinta: ylhäällä Perusteet / Erikoisjoukot / Saaristo, alla puolet. Puolen klikkaus aloittaa valitun tutoriaalin. */
export class TutorialChooser {
  readonly el: HTMLElement;
  private part: TutorialPart | null = null;
  private info = tutorialInfo();
  private parts = new Map<TutorialPart, HTMLButtonElement>();
  private help = h('p', { class: 'selitys', role: 'status' });
  private cards = new Map<Faction, { btn: HTMLButtonElement; units: HTMLElement; pictures: HTMLElement }>();
  constructor(onstart: (faction: Faction, part: TutorialPart) => void) {
    const picker = h('div', { class: 'ryhma tutoriaalivalinta', role: 'group', 'aria-label': tr('Choose a tutorial', 'Valitse tutoriaali') });
    for (const p of ['basics', 'special', 'sea'] as const) {
      const b = button(this.info[p].name, () => this.set(p), { cls: 'valinta' });
      this.parts.set(p, b);
      picker.append(b);
    }
    const factions = h('div', { class: 'puolet', role: 'group', 'aria-label': tr('Choose your faction', 'Valitse puolesi') });
    for (const f of FACTION_ORDER) {
      const units = h('span'), pictures = h('span');
      const btn = h('button', { type: 'button', class: 'puoli', onclick: () => onstart(f, this.current) },
        h('span', { class: 'teksti' }, h('strong', {}, FACTION_NAMES[f]), units), pictures);
      this.cards.set(f, { btn, units, pictures });
      factions.append(btn);
    }
    this.el = h('div', { class: 'modaali-sisalto pino' },
      picker,
      this.help,
      h('span', { class: 'otsake' }, tr('Choose your faction', 'Valitse puolesi')),
      factions,
    );
    this.set('basics');
  }
  get current(): TutorialPart { return this.part ?? 'basics'; }
  set(part: TutorialPart): void {
    if (part === this.part) return;
    this.part = part;
    for (const [k, b] of this.parts) setAttr(b, 'aria-pressed', String(k === part));
    const { help, cards } = this.info[part];
    setText(this.help, help);
    for (const [f, card] of this.cards) {
      setText(card.units, cards[f].units);
      card.pictures.replaceChildren(unitPictureRow(cards[f].kinds, f));
    }
  }
  disable(on: boolean): void { for (const { btn } of this.cards.values()) btn.disabled = on; }
  focus(): void { this.parts.get(this.current)!.focus(); }
}

const introText = (): string => tr(
  'Build a base, train units, and slay the enemy king. If your own king dies, you lose; in a team match, only when all your side\'s kings are dead. Units near your king or buildings obey immediately; distant orders are carried by messengers.',
  'Rakenna tukikohta, kouluta joukkoja ja surmaa vihollisen kuningas. Jos oma kuninkaasi kuolee, häviät, joukkuepelissä vasta kun puolesi kaikki kuninkaat ovat kuolleet. Kuninkaan ja omien rakennusten lähellä joukot tottelevat heti. Kauas käskyn vie viestinviejä.',
);

/** Alkuruudun kruunu ja viivat, musteella käsin piirrettyinä (ink.ts). */
function menuCrest(): HTMLElement {
  const el = h('div', { class: 'alku-koriste', 'aria-hidden': 'true' });
  el.innerHTML = inkCrestSvg();
  return el;
}

function menuRule(): HTMLElement {
  const el = h('div', { class: 'alku-erotin', 'aria-hidden': 'true' });
  el.innerHTML = inkRuleSvg();
  return el;
}

export interface StartMenuCallbacks {
  onchange: (s: Settings) => void;
  onstart: (seed: string) => void;
  ontutorial: (faction: Faction, part: TutorialPart) => void;
  ononline: () => void;
  onNextScene?: () => void;
  onViewChange?: (modalOpen: boolean) => void;
}

export class StartMenu {
  readonly el: HTMLElement = h('main', { class: 'ruutu alku' });
  private seed!: HTMLInputElement;
  private playSpeed!: SpeedPicker;
  private settingsSpeed!: SpeedPicker;
  private languagePicker!: LanguagePicker;
  private lineup!: LineupEditor;
  private mapSize!: MapSizePicker;
  private mapKind!: MapKindPicker;
  private mapKindHelp!: HTMLElement;
  private mapKindNote!: HTMLElement;
  private seasonsToggle!: TogglePicker;
  private dayNightToggle!: TogglePicker;
  private startSeasonPicker!: SeasonPicker;
  private startNightPicker!: TogglePicker;
  private climatePacePicker!: ClimatePacePicker;
  private autoFullscreenToggle!: TogglePicker;
  private startSeasonLabel!: HTMLElement;
  private startTimeLabel!: HTMLElement;
  private climatePaceBox!: HTMLElement;
  private faction!: FactionPicker;
  private audioControls!: AudioControls;
  private playPages!: Pages;
  private playBtn!: HTMLButtonElement;
  private tutorialBtn!: HTMLButtonElement;
  private start!: HTMLButtonElement;
  private helpCloseBtn!: HTMLButtonElement;
  private help!: HelpBrowser;
  private tutorialCloseBtn!: HTMLButtonElement;
  private tutorial!: TutorialChooser;
  private settingsCloseBtn!: HTMLButtonElement;
  private error!: HTMLElement;
  private mainError!: HTMLElement;
  private sceneDetails!: HTMLElement;
  private sceneSeed!: HTMLElement;
  private nextSceneBtn!: HTMLButtonElement;
  private muteBtn!: HTMLButtonElement;
  private muteIcon!: HTMLElement;
  private modalOverlay!: HTMLElement;
  private modals!: Record<MenuModal, HTMLElement>;
  private activeModal: MenuModal | null = null;
  private returnFocus: HTMLElement | null = null;
  private lastShowcase: ShowcaseInfo | null = null;
  private lastError = '';
  private isBusy = false;

  constructor(private settings: Settings, private cb: StartMenuCallbacks) {
    this.build();
    addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !this.el.hidden && this.activeModal !== null) {
        e.preventDefault();
        this.closeModal();
      }
    });
    this.el.addEventListener('keydown', moveFocusByArrow);
  }

  private build(): void {
    const { cb, settings } = this;
    ensureInkFilters();
    this.error = h('p', { class: 'virhe', role: 'alert' }, this.lastError);
    this.mainError = h('p', { class: 'virhe alku-virhe', role: 'alert' }, this.lastError);
    this.sceneSeed = h('code');
    this.muteIcon = h('span', { class: 'kuvakepaikka' });

    const setSpeed = (speed: number): void => {
      this.settings = { ...this.settings, speed };
      this.playSpeed.set(speed);
      this.settingsSpeed.set(speed);
      cb.onchange(this.settings);
    };
    const setAudio = (patch: Partial<AudioSettings>): void => {
      this.settings = { ...this.settings, ...patch };
      this.audioControls.sync(this.settings);
      this.syncMuteButton(this.settings.muted);
      cb.onchange(this.settings);
    };

    this.seed = h('input', {
      id: 'seed', type: 'text', maxlength: '40', autocomplete: 'off', spellcheck: 'false',
      placeholder: tr('empty = random', 'tyhjä = arvotaan'), value: settings.seed,
    });
    this.seed.addEventListener('input', () => {
      this.settings = { ...this.settings, seed: this.seed.value };
      cb.onchange(this.settings);
    });
    const rollSeed = button(tr('Random', 'Arvo'), () => {
      const next = randomSeed();
      this.seed.value = next;
      this.settings = { ...this.settings, seed: next };
      cb.onchange(this.settings);
      this.seed.focus();
    }, { cls: 'seed-arvo', help: tr('Generate a new map seed', 'Arvo uusi karttakoodi') });

    this.playSpeed = new SpeedPicker(setSpeed);
    this.settingsSpeed = new SpeedPicker(setSpeed);
    this.playSpeed.set(settings.speed);
    this.settingsSpeed.set(settings.speed);

    this.languagePicker = new LanguagePicker((language) => {
      if (language === this.settings.language) return;
      this.settings = { ...this.settings, language };
      this.languagePicker.set(language);
      cb.onchange(this.settings);
    });
    this.languagePicker.set(settings.language);

    this.lineup = new LineupEditor(settings, (patch) => {
      const fix = fixLineup({ ...this.settings, ...patch });
      this.settings = fix.settings;
      this.syncMapKind();
      setText(this.mapKindNote, lineupNote(fix, playerCount(fix.settings), fix.settings.mapKind));
      cb.onchange(this.settings);
    });

    this.mapSize = new MapSizePicker((mapSize) => {
      if (!sizeAllowed(this.settings.mapKind, mapSize, playerCount(this.settings))) return;
      this.settings = { ...this.settings, mapSize };
      this.mapSize.set(mapSize);
      setText(this.mapKindNote, '');
      cb.onchange(this.settings);
    });

    // Saaristo vaihtaa liian pienen koon suureksi ja harjoitusvihollisen tekoälyksi, ja kertoo siitä.
    this.mapKindHelp = h('p', { class: 'selitys' });
    this.mapKindNote = h('p', { class: 'selitys karttatyyppi-huomio', role: 'status' });
    this.mapKind = new MapKindPicker((mapKind) => {
      if (mapKind === this.settings.mapKind) return;
      const fix = withMapKind(this.settings, mapKind);
      this.settings = fix.settings;
      rememberHelpMap(null); // ohje seuraa taas ottelun asetusta
      this.help?.set(mapKind, false);
      this.syncMapKind();
      setText(this.mapKindNote, lineupNote(fix, playerCount(fix.settings), mapKind));
      cb.onchange(this.settings);
    });
    this.syncMapKind();

    this.seasonsToggle = new TogglePicker(CLIMATE_LABELS.seasons, (seasons) => {
      this.settings = { ...this.settings, seasons };
      this.seasonsToggle.set(seasons);
      this.syncClimateLabels();
      cb.onchange(this.settings);
    });
    this.seasonsToggle.set(settings.seasons);

    this.dayNightToggle = new TogglePicker(CLIMATE_LABELS.dayNight, (dayNight) => {
      this.settings = { ...this.settings, dayNight };
      this.dayNightToggle.set(dayNight);
      this.syncClimateLabels();
      cb.onchange(this.settings);
    });
    this.dayNightToggle.set(settings.dayNight);

    this.autoFullscreenToggle = new TogglePicker(tr('Fullscreen when a match starts', 'Koko näyttö ottelun alkaessa'), (autoFullscreen) => {
      this.settings = { ...this.settings, autoFullscreen };
      this.autoFullscreenToggle.set(autoFullscreen);
      cb.onchange(this.settings);
    });
    this.autoFullscreenToggle.set(settings.autoFullscreen);

    this.startSeasonPicker = new SeasonPicker((startSeason) => {
      this.settings = { ...this.settings, startSeason };
      this.startSeasonPicker.set(startSeason);
      cb.onchange(this.settings);
    });
    this.startSeasonPicker.set(settings.startSeason);

    this.startNightPicker = new TogglePicker(
      CLIMATE_LABELS.startTime,
      (isDay) => {
        const startNight = !isDay;
        this.settings = { ...this.settings, startNight };
        this.startNightPicker.set(!startNight);
        cb.onchange(this.settings);
      },
      DAY_PHASE_LABELS.day,
      DAY_PHASE_LABELS.night,
    );
    this.startNightPicker.set(!settings.startNight);

    this.climatePacePicker = new ClimatePacePicker((climatePace) => {
      this.settings = { ...this.settings, climatePace };
      this.climatePacePicker.set(climatePace);
      cb.onchange(this.settings);
    });
    this.climatePacePicker.set(settings.climatePace);

    this.startSeasonLabel = h('span', { class: 'otsake' });
    this.startTimeLabel = h('span', { class: 'otsake' });
    this.climatePaceBox = h('div', { class: 'ilmasto-kohta' },
      h('span', { class: 'otsake' }, CLIMATE_LABELS.cycleLength),
      this.climatePacePicker.el,
    );
    this.syncClimateLabels();

    this.faction = new FactionPicker((faction) => {
      this.settings = { ...this.settings, faction };
      this.faction.set(faction);
      this.lineup.set(this.settings);
      cb.onchange(this.settings);
    });
    this.faction.set(settings.faction);

    this.audioControls = new AudioControls(settings, setAudio);

    // Päävalikon napit
    this.playBtn = button(tr('Play', 'Pelaa'), () => this.openModal('play', this.playBtn), { cls: 'valikko-nappi' });
    this.tutorialBtn = button(tr('Tutorial', 'Tutoriaali'), () => this.openModal('tutorial', this.tutorialBtn), { cls: 'valikko-nappi' });
    this.tutorialBtn.disabled = this.isBusy;
    const onlineBtn = button(tr('Online', 'Verkkopeli'), () => cb.ononline(), { cls: 'valikko-nappi' });
    const helpBtn = button(tr('How to play', 'Näin pelaat'), () => this.openModal('help', helpBtn), { cls: 'valikko-nappi' });
    const settingsBtn = button(tr('Settings', 'Asetukset'), () => this.openModal('settings', settingsBtn), { cls: 'valikko-nappi' });
    // Jokainen nappi on oma revitty pergamentinpalansa (pergamentti-pala-1…5)
    [this.playBtn, this.tutorialBtn, onlineBtn, helpBtn, settingsBtn].forEach((b, i) => b.classList.add(`pala-${i + 1}`));

    const hero = h('section', { class: 'alku-kehys revittu', 'aria-label': tr('Main menu', 'Alkuvalikko') },
      menuCrest(),
      h('h1', {}, 'Kings and Sorcerers'),
      h('p', { class: 'alku-alaotsikko' }, tr('Build your kingdom', 'Rakenna valtakuntasi')),
      menuRule(),
      h('nav', { class: 'paavalikko', 'aria-label': tr('Main menu', 'Päävalikko') },
        this.playBtn,
        this.tutorialBtn,
        onlineBtn,
        helpBtn,
        settingsBtn,
      ),
      this.mainError,
    );

    // Oikean alakulman elävän taustan pilleri
    this.sceneDetails = h('span', { class: 'tausta-kuvaus', hidden: true },
      h('span', { class: 'tausta-nimike' }, tr('Map: ', 'Kartta: '), this.sceneSeed),
    );
    this.nextSceneBtn = button(tr('Switch view', 'Vaihda näkymää'), () => cb.onNextScene?.(), {
      cls: 'tausta-nappi',
      help: tr('Switch the live background to a new map', 'Vaihda taustan elävä näkymä uuteen karttaan'),
    });
    inkBox(this.nextSceneBtn, 17);
    this.nextSceneBtn.hidden = true;
    this.muteBtn = inkBox(h('button', {
      type: 'button',
      class: 'tausta-nappi tausta-aani',
      onclick: () => setAudio({ muted: !this.settings.muted }),
    }, this.muteIcon), 42);
    this.syncMuteButton(settings.muted);
    const pill = h('aside', { class: 'tausta-tieto', 'aria-label': tr('Background view', 'Taustanäkymä') },
      this.sceneDetails,
      this.nextSceneBtn,
      this.muteBtn,
    );

    // 1) Uusi ottelu -modaali
    this.start = h('button', { type: 'submit', class: 'paanappi' }, h('span', { class: 'nimi' }, this.isBusy ? tr('Drawing map…', 'Piirretään karttaa…') : tr('Start match', 'Aloita ottelu')));
    this.start.disabled = this.isBusy;
    this.playPages = new Pages(tr('Match settings', 'Ottelun asetukset'), 'ottelusivut', { beside: true });
    this.playPages.fill([
      { name: tr('Players', 'Pelaajat'), el: h('div', { class: 'ottelu-sivu' },
        h('div', { class: 'ottelu-puolet' },
          h('span', { class: 'otsake' }, tr('Choose your faction', 'Valitse puolesi')),
          this.faction.el,
          this.lineup.options,
        ),
        this.lineup.el) },
      { name: tr('Map and conditions', 'Kartta ja olosuhteet'), el: h('div', { class: 'ottelu-ruudukko' },
        h('div', { class: 'ottelu-sarake' },
          h('span', { class: 'otsake' }, MAP_KIND_TEXTS.map),
          this.mapKind.el,
          this.mapKindHelp,
          h('span', { class: 'otsake' }, tr('Map size', 'Kartan koko')),
          this.mapSize.el,
          h('p', { class: 'selitys' }, tr('Area compared to medium: large 3×, very large 4×, massive 9×.', 'Pinta-ala keskikokoon verrattuna: suuri 3×, hyvin suuri 4×, massiivinen 9×.')),
          h('label', { for: 'seed' }, tr('Map seed', 'Karttakoodi')),
          h('div', { class: 'seed-rivi' }, this.seed, rollSeed),
        ),
        h('div', { class: 'ottelu-sarake' },
          h('span', { class: 'otsake' }, tr('Speed', 'Nopeus')),
          this.playSpeed.el,
          h('div', { class: 'ilmasto-valinnat' },
            h('div', { class: 'ilmasto-kohta' },
              h('span', { class: 'otsake' }, CLIMATE_LABELS.seasons),
              this.seasonsToggle.el,
            ),
            h('div', { class: 'ilmasto-kohta' },
              h('span', { class: 'otsake' }, CLIMATE_LABELS.dayNight),
              this.dayNightToggle.el,
            ),
            h('div', { class: 'ilmasto-kohta ilmasto-koko' },
              this.startSeasonLabel,
              this.startSeasonPicker.el,
            ),
            h('div', { class: 'ilmasto-kohta' },
              this.startTimeLabel,
              this.startNightPicker.el,
            ),
            this.climatePaceBox,
          ),
        ),
      ) },
    ]);
    const playForm = h('form', { class: 'ottelu-lomake' },
      this.playPages.tabs,
      this.playPages.body,
      this.error,
      h('div', { class: 'modaali-ala' },
        this.mapKindNote, // kokoonpanokin voi vaihtaa kartan koon, joten huomautus näkyy molemmilla sivuilla
        button(tr('Back', 'Takaisin'), () => this.closeModal()),
        this.start,
      ),
    );
    playForm.addEventListener('submit', (e) => {
      e.preventDefault();
      this.lastError = '';
      setText(this.error, '');
      setText(this.mainError, '');
      cb.onstart(this.seed.value.trim());
    });
    const playModal = h('div', {
      class: 'pergamentti revittu kortti modaali-kortti modaali-pelaa',
      role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'modaali-otsikko-pelaa', hidden: true,
    },
      h('div', { class: 'modaali-yla' },
        h('h2', { id: 'modaali-otsikko-pelaa' }, tr('New match', 'Uusi ottelu')), // paluunappi on alhaalla Aloita ottelu -napin vieressä
      ),
      playForm,
    );

    // 2) Näin pelaat -modaali: Manner / Saaristo -valitsin, oletuksena ottelun asetusten karttatyyppi
    this.help = new HelpBrowser(this.help?.current ?? settings.mapKind, introText());
    this.helpCloseBtn = button(tr('Close', 'Sulje'), () => this.closeModal(), { cls: 'paanappi modaali-sulje' });
    const helpModal = h('div', {
      class: 'pergamentti revittu kortti modaali-kortti modaali-ohje',
      role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'modaali-otsikko-ohje', hidden: true,
    },
      h('div', { class: 'modaali-yla' },
        h('h2', { id: 'modaali-otsikko-ohje' }, tr('How to play', 'Näin pelaat')),
        this.helpCloseBtn,
      ),
      this.help.el,
    );

    // 3) Asetukset -modaali
    this.settingsCloseBtn = button(tr('Close', 'Sulje'), () => this.closeModal(), { cls: 'paanappi modaali-sulje' });
    const settingsModal = h('div', {
      class: 'pergamentti revittu kortti modaali-kortti modaali-asetukset',
      role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'modaali-otsikko-asetukset', hidden: true,
    },
      h('div', { class: 'modaali-yla' },
        h('h2', { id: 'modaali-otsikko-asetukset' }, tr('Settings', 'Asetukset')),
        this.settingsCloseBtn,
      ),
      h('div', { class: 'modaali-sisalto pino' },
        h('span', { class: 'otsake' }, tr('Language', 'Kieli')),
        this.languagePicker.el,
        h('span', { class: 'otsake' }, tr('Audio', 'Äänet')),
        this.audioControls.el,
        h('span', { class: 'otsake' }, tr('Default speed', 'Oletusnopeus')),
        this.settingsSpeed.el,
        h('p', { class: 'selitys' }, tr('You can also change speed during a match from the top bar or with + and −.', 'Nopeutta voi vaihtaa myös kesken ottelun yläpalkista tai näppäimillä + ja −.')),
        h('span', { class: 'otsake' }, tr('Display', 'Näyttö')),
        fullscreenButton(),
        h('span', { class: 'otsake' }, tr('Fullscreen when a match starts', 'Koko näyttö ottelun alkaessa')),
        this.autoFullscreenToggle.el,
      ),
    );

    this.modals = { play: playModal, help: helpModal, settings: settingsModal, tutorial: this.buildTutorialModal() };
    this.modalOverlay = h('div', { class: 'alku-modaali', hidden: true }, playModal, helpModal, settingsModal, this.modals.tutorial);
    inkPlainButtons(this.modalOverlay);
    this.modalOverlay.addEventListener('click', (e) => {
      if (e.target === this.modalOverlay) this.closeModal();
    });

    this.el.replaceChildren(hero, pill, this.modalOverlay);
    if (this.lastShowcase) this.setShowcase(this.lastShowcase);
    if (this.activeModal !== null) {
      for (const [k, el] of Object.entries(this.modals) as [MenuModal, HTMLElement][]) show(el, k === this.activeModal);
      show(this.modalOverlay, true);
      this.el.classList.add('modaali-auki');
    }
  }

  /** 4) Tutoriaalin valinta: Perusteet, Erikoisjoukot tai Saaristo ja puoli. */
  private buildTutorialModal(): HTMLElement {
    this.tutorialCloseBtn = button(tr('Close', 'Sulje'), () => this.closeModal(), { cls: 'paanappi modaali-sulje' });
    const part = this.tutorial?.current ?? 'basics'; // kielen vaihto ei muuta valintaa
    this.tutorial = new TutorialChooser((f, p) => {
      if (this.isBusy) return;
      this.showMain();
      this.cb.ontutorial(f, p);
    });
    this.tutorial.set(part);
    this.tutorial.disable(this.isBusy);
    return h('div', {
      class: 'pergamentti revittu kortti modaali-kortti modaali-tutoriaali',
      role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'modaali-otsikko-tutoriaali', hidden: true,
    },
      h('div', { class: 'modaali-yla' },
        h('h2', { id: 'modaali-otsikko-tutoriaali' }, tr('Tutorial', 'Tutoriaali')),
        this.tutorialCloseBtn,
      ),
      this.tutorial.el,
    );
  }

  retranslate(): void {
    const keepSettingsFocus = this.activeModal === 'settings' && !this.el.hidden;
    this.build();
    if (keepSettingsFocus) this.languagePicker.focus(this.settings.language);
  }

  private syncMuteButton(muted: boolean): void {
    this.muteIcon.replaceChildren(icon(muted ? 'soundOff' : 'soundOn'));
    setAttr(this.muteBtn, 'aria-pressed', String(muted));
    const label = muted ? tr('Unmute sound', 'Palauta äänet') : tr('Mute sound', 'Mykistä äänet');
    setAttr(this.muteBtn, 'aria-label', label);
    setAttr(this.muteBtn, 'title', label);
  }

  private openModal(kind: MenuModal, trigger: HTMLElement): void {
    const wasOpen = this.activeModal !== null;
    this.returnFocus = trigger;
    this.activeModal = kind;
    this.lastError = '';
    setText(this.error, '');
    setText(this.mainError, '');
    for (const [k, el] of Object.entries(this.modals) as [MenuModal, HTMLElement][]) show(el, k === kind);
    show(this.modalOverlay, true);
    this.el.classList.add('modaali-auki');
    if (!wasOpen) this.cb.onViewChange?.(true);
    if (kind === 'play') { this.playPages.show(0); this.start.focus(); }
    else if (kind === 'help') this.helpCloseBtn.focus();
    else if (kind === 'tutorial') { this.tutorial.set('basics'); this.tutorial.focus(); }
    else this.settingsCloseBtn.focus();
  }

  private closeModal(): void {
    if (this.activeModal === null) return;
    const back = this.returnFocus;
    this.returnFocus = null;
    this.showMain();
    if (back && back.isConnected) back.focus();
    else this.playBtn.focus();
  }

  showMain(): void {
    const wasOpen = this.activeModal !== null;
    this.activeModal = null;
    for (const el of Object.values(this.modals)) show(el, false);
    show(this.modalOverlay, false);
    this.el.classList.remove('modaali-auki');
    if (wasOpen) this.cb.onViewChange?.(false);
  }

  setShowcase(info: ShowcaseInfo): void {
    this.lastShowcase = info;
    setText(this.sceneSeed, info.seed);
    show(this.sceneDetails, true);
    show(this.nextSceneBtn, true);
  }

  /** Karttatyyppi, sen selitys ja mitä se sallii koosta ja vastustajasta. */
  private syncMapKind(): void {
    const kind = this.settings.mapKind;
    this.mapKind.set(kind);
    this.mapSize.allow(kind, playerCount(this.settings));
    this.mapSize.set(this.settings.mapSize);
    this.lineup.set(this.settings);
    setText(this.mapKindHelp, kind === 'archipelago'
      ? `${MAP_KIND_TEXTS.archipelagoHelp} ${MAP_KIND_TEXTS.sizeRule} ${MAP_KIND_TEXTS.practiceRule}`
      : MAP_KIND_TEXTS.classicHelp);
  }

  private syncClimateLabels(): void {
    setText(this.startSeasonLabel, this.settings.seasons ? CLIMATE_LABELS.startSeason : CLIMATE_LABELS.seasonFixed);
    setText(this.startTimeLabel, this.settings.dayNight ? CLIMATE_LABELS.startTime : CLIMATE_LABELS.timeFixed);
    show(this.climatePaceBox, this.settings.seasons || this.settings.dayNight);
  }

  sync(s: Settings): void {
    this.settings = s;
    if (document.activeElement !== this.seed) this.seed.value = s.seed;
    this.playSpeed.set(s.speed);
    this.settingsSpeed.set(s.speed);
    this.languagePicker.set(s.language);
    this.syncMapKind();
    this.seasonsToggle.set(s.seasons);
    this.dayNightToggle.set(s.dayNight);
    this.autoFullscreenToggle.set(s.autoFullscreen);
    this.startSeasonPicker.set(s.startSeason);
    this.startNightPicker.set(!s.startNight);
    this.climatePacePicker.set(s.climatePace);
    this.syncClimateLabels();
    this.faction.set(s.faction);
    this.audioControls.sync(s);
    this.syncMuteButton(s.muted);
  }

  busy(on: boolean): void {
    this.isBusy = on;
    this.start.disabled = on;
    this.tutorialBtn.disabled = on;
    this.tutorial.disable(on);
    // Vain napin teksti: koko napin sisällön vaihto poistaisi myös musteella piirretyn punaisen taustan.
    setButtonLabel(this.start, on ? tr('Drawing map…', 'Piirretään karttaa…') : tr('Start match', 'Aloita ottelu'));
  }

  fail(text: string): void {
    this.busy(false);
    this.lastError = text;
    setText(this.error, text);
    setText(this.mainError, text);
  }

  focus(): void {
    if (this.activeModal === 'play') this.start.focus();
    else if (this.activeModal === 'help') this.helpCloseBtn.focus();
    else if (this.activeModal === 'settings') this.settingsCloseBtn.focus();
    else if (this.activeModal === 'tutorial') this.tutorial.focus();
    else this.playBtn.focus();
  }
}

/** Nappi, joka lopettaa ottelun: ensimmäinen klikkaus kysyy, toinen tekee. Kysymys peruuntuu, kun nappi menettää valinnan tai hiiri lähtee. */
export function sureButton(label: string, question: string, act: () => void): HTMLButtonElement {
  let armed = false;
  const set = (on: boolean): void => { armed = on; setText(b.firstElementChild!, on ? question : label); b.classList.toggle('varma', on); };
  const b = button(label, () => { if (armed) { set(false); act(); } else set(true); });
  b.addEventListener('blur', () => set(false));
  b.addEventListener('pointerleave', () => set(false));
  return b;
}

export class PauseMenu {
  readonly el: HTMLElement = h('div', { class: 'ruutu himmennys', role: 'dialog', 'aria-modal': 'true', hidden: true });
  private first!: HTMLButtonElement;
  private picker!: SpeedPicker;
  private languagePicker!: LanguagePicker;
  private audioControls!: AudioControls;
  private currentSpeed = 1;
  private kingNamesToggle!: TogglePicker;
  private pages: Pages | null = null;
  private currentAudio: AudioSettings;
  private currentLang: Lang;

  constructor(
    private seed: string,
    audio: AudioSettings,
    language: Lang,
    private map: MapKind,
    private act: {
      resume(): void;
      speed(v: number): void;
      setAudio(p: Partial<AudioSettings>): void;
      setLanguage(lang: Lang): void;
      setKingNames(on: boolean): void;
      restart(): void;
      quit(): void;
    },
    private kingNames = true,
  ) {
    this.currentAudio = { ...audio };
    this.currentLang = language;
    inkPlainButtons(this.el);
    this.build();
  }

  private build(): void {
    setAttr(this.el, 'aria-label', tr('Paused', 'Tauko'));
    this.first = button(tr('Resume', 'Jatka'), this.act.resume, { key: 'Esc', cls: 'paanappi' });
    this.picker = new SpeedPicker((v) => this.act.speed(v));
    this.picker.set(this.currentSpeed);
    this.languagePicker = new LanguagePicker((lang) => {
      this.currentLang = lang;
      this.act.setLanguage(lang);
    });
    this.languagePicker.set(this.currentLang);
    this.audioControls = new AudioControls(this.currentAudio, (p) => this.act.setAudio(p));
    const names = kingNamesToggle(this.kingNames, (on) => this.act.setKingNames(on));
    this.kingNamesToggle = names.toggle;
    const menu = h('div', { class: 'palstat' },
      h('div', { class: 'pino' },
        h('span', { class: 'otsake' }, tr('Speed', 'Nopeus')), this.picker.el,
        h('span', { class: 'otsake' }, tr('Audio', 'Äänet')), this.audioControls.el,
        h('span', { class: 'otsake' }, tr('Language', 'Kieli')), this.languagePicker.el),
      h('div', { class: 'pino' },
        h('span', { class: 'otsake' }, tr('Display', 'Näyttö')), fullscreenButton(), ...names.parts,
        h('p', { class: 'seed' }, tr('Map seed ', 'Karttakoodi '), h('code', {}, this.seed), copyButton(() => this.seed)),
        sureButton(tr('Restart same map', 'Aloita sama kartta alusta'), tr('End this match and restart?', 'Lopetetaanko ja aloitetaan alusta?'), this.act.restart),
        sureButton(tr('Quit match', 'Lopeta ottelu'), tr('Quit for good? Click again.', 'Lopetetaanko varmasti? Klikkaa uudestaan.'), this.act.quit)));
    const card = matchMenuCard(tr('Paused', 'Tauko'), tr('Menu', 'Valikko'), this.first, menu, this.map, this.pages?.current ?? 0);
    this.pages = card.pages;
    this.el.replaceChildren(card.el);
  }

  retranslate(lang: Lang): void {
    const open = !this.el.hidden;
    this.currentLang = lang;
    this.build();
    if (open) this.languagePicker.focus(lang);
  }

  setSpeed(v: number): void { this.currentSpeed = v; this.picker.set(v); }
  setAudio(s: AudioSettings): void { this.currentAudio = { ...s }; this.audioControls.sync(s); }
  setKingNames(on: boolean): void { this.kingNames = on; this.kingNamesToggle.set(on); }
  open(on: boolean): void { this.el.hidden = !on; if (on) { this.pages?.show(0); this.first.focus(); } }
}

/** Lopun väärennöslistan rivi. color = tekijän väri, late = ei mennyt perille, onMap = väärennös näkyy kartalla, joten rivin voi valita. */
export interface LieRow { text: string; color: string | null; late: boolean; onMap: boolean }

/** pick = listasta valittu väärennös (null = kaikki), kutsutaan myös, kun lista avautuu.
 *  first = tärkein nappi ylimpänä (esim. lopputaistelun uusinta). */
export class EndScreen {
  readonly el: HTMLElement;
  private truth: HTMLButtonElement;
  private primary: HTMLButtonElement;
  private lies = h('div', { class: 'valheet', hidden: true });
  constructor(o: { title: string; tone: 'voitto' | 'tappio' | 'kesken'; reason: string; tick: number; seed: string; faction: Faction; reveal: (() => LieRow[]) | null; pick?: (i: number | null) => void; actions: readonly HTMLElement[]; first?: HTMLButtonElement | null; note?: string | undefined }) {
    const fi = getLang() === 'fi';
    this.truth = button(tr('Show true map', 'Näytä oikea kartta'), () => {
      const lies = o.reveal!();
      let picked: number | null = null;
      const pick = (i: number | null): void => {
        picked = i;
        rows.forEach((r, k) => { if (lies[k]!.onMap) setAttr(r, 'aria-pressed', String(k === i)); });
        list?.expand(i);
        o.pick?.(i);
      };
      const rows = lies.map((l, i) => {
        const parts = [h('i', { class: 'tekija', 'aria-hidden': 'true', style: `background:${l.color ?? 'transparent'}` }), h('span', { class: 'teksti', title: l.text }, l.text), ...(l.late ? [h('small', {}, tr('not delivered', 'ei perillä'))] : [])];
        if (!l.onMap) return h('div', { class: 'valherivi' }, ...parts);
        const row = h('button', { type: 'button', class: 'valherivi', 'aria-pressed': 'false' }, ...parts);
        row.addEventListener('click', () => pick(picked === i ? null : i));
        return row;
      });
      const list = lies.length ? new PagedList(tr('Forgeries', 'Väärennökset'), rows.map((r) => h('li', {}, r))) : null;
      this.lies.replaceChildren(
        h('h2', {}, lies.length
          ? (fi ? `Ottelun väärennökset (${lies.length})` : `Match forgeries (${lies.length})`)
          : tr('Match forgeries', 'Ottelun väärennökset')),
        lies.length
          ? list!.el
          : h('p', {}, tr('No one forged anything.', 'Kukaan ei väärentänyt mitään.')),
        h('p', { class: 'selitys' }, lies.some((l) => l.onMap)
          ? tr('Click a row to see only that one, again to see all.', 'Klikkaa riviä: vain se näkyy. Uudestaan: kaikki.')
          : tr('You are now viewing the true map. You can zoom and pan it.', 'Näet nyt oikean kartan. Voit suurentaa ja siirtää sitä.')),
      );
      this.lies.hidden = false;
      this.truth.hidden = true;
      this.el.classList.add('sivussa');
      if (list) {
        const fill = (): void => list.fill(this.el.firstElementChild as HTMLElement, innerHeight - 24); // kortin ylä- ja alapuolelle jää 12 pikseliä
        fill();
        // Ikkunan koon muutos rajaa kartan uudestaan. Uusintaottelun teksti nappien vieressä muuttaa vain luettelon tilaa: pelaaja on voinut siirtää karttaa.
        const watch = (el: Element, then: () => void): void => {
          const seen = new ResizeObserver(() => { if (list.el.isConnected) then(); else seen.disconnect(); });
          seen.observe(el);
        };
        watch(document.documentElement, () => { fill(); pick(picked); });
        watch(this.truth.parentElement!, fill);
      }
      pick(null);
    }, { cls: o.first ? '' : 'paanappi' });
    this.primary = o.first ?? this.truth;
    this.el = h('section', { class: `loppu ${o.tone}`, 'aria-label': tr('Match ended', 'Ottelu päättyi') },
      h('div', { class: 'pergamentti revittu kortti' },
        h('h1', {}, o.title),
        h('p', { class: 'johdanto' }, o.reason),
        fi
          ? h('p', {}, 'Kesto ', h('strong', {}, formatTime(o.tick)), ', puoli ', h('strong', {}, FACTION_NAMES[o.faction]), ', karttakoodi ', h('code', {}, o.seed))
          : h('p', {}, 'Duration ', h('strong', {}, formatTime(o.tick)), ', faction ', h('strong', {}, FACTION_NAMES[o.faction]), ', map seed ', h('code', {}, o.seed)),
        ...(o.note ? [h('p', { class: 'dev-huomautus' }, o.note)] : []),
        this.lies,
        h('div', { class: 'pino' }, ...(o.first ? [o.first] : []), this.truth, ...o.actions),
      ));
    this.truth.hidden = !o.reveal;
    setAttr(this.el, 'tabindex', '-1');
    inkPlainButtons(this.el);
  }
  focus(): void { this.primary.focus(); }
}

// Alkuvalikko, taukovalikko ja loppuruutu.
import type { AudioSettings } from '../audio/engine';
import { CLIMATE_LABELS, DAY_PHASE_LABELS, MAP_KIND_TEXTS, getLang, onOffLabel, seasonName, tr, type Lang } from '../i18n';
import type { ClimatePace, Faction, MapKind, MapSizeKey, Season, UnitKind } from '../sim/types';
import { AudioControls } from './audio-controls';
import { button, copyButton, h, setAttr, setText, show } from './dom';
import { fullscreenButton } from './fullscreen';
import { LanguagePicker, SpeedPicker } from './hud';
import { icon, unitPicture } from './icons';
import { ensureInkFilters, inkBox, inkPlainButtons } from './ink';
import { formatTime, randomSeed } from './logic';
import { FACTION_NAMES } from './names';
import { CLIMATE_PACE_CHOICES, MAP_KIND_CHOICES, MAP_SIZE_CHOICES, OPPONENTS, SEASON_CHOICES, opponentAllowed, sizeAllowed, withMapKind, type Opponent, type Settings } from './settings';
import type { ClipKind, ShowcaseInfo, ShowcaseMode } from './showcase';

/** Ohjeen rivi: otsikko, teksti ja karttatyyppi, jolla rivi näkyy (puuttuu = molemmilla). */
type HelpRow = readonly [what: string, how: string, only?: MapKind];
const forMap = (rows: readonly HelpRow[], map: MapKind): readonly [string, string][] =>
  rows.filter(([, , only]) => only === undefined || only === map).map(([what, how]) => [what, how]);

/** Pelin ohje karttatyypin mukaan: Classicissa ei puhuta laivoista eikä saarista, Saaristossa on meri- ja ilmasodan osat. */
export function helpSteps(map: MapKind = 'classic'): readonly [what: string, how: string][] {
  return forMap(allSteps(), map);
}
function allSteps(): readonly HelpRow[] {
  return getLang() === 'fi'
    ? [
      ['Valitse joukkoja', 'Klikkaa joukkoa tai vedä laatikko joukkojen ympärille.'],
      ['Rakenna ja kouluta', 'Valitse kuningas tai työläinen ja paina rakennusta paneelista. Klikkaa valmista rakennusta, niin voit kouluttaa joukkoja.'],
      ['Suojaa tukikohta', 'Tornit ampuvat itse; tykkitornin voi myös käskeä ampumaan haluttuun kohtaan (G). Muurin vedät hiirellä, ja portista pääsevät vain omat.'],
      ['Anna käsky', 'Paina käskyä vasemman alakulman paneelista ja klikkaa sitten karttaa. Shift pohjassa käsky menee jonoon.'],
      ['Oikea klikkaus', 'Nopein tapa käskeä. Joukko liikkuu, hyökkää, hakee tai korjaa sitä, mikä on hiiren kohdalla.'],
      ['Joet ja sillat', 'Mannerta halkovat joet. Armeija pääsee yli silloista tai talvella jäätynyttä jokea pitkin. Keväällä jää sulaa, ja jäälle jääneet hukkuvat.', 'classic'],
      ['Saaret', 'Jokainen aloittaa omalta saareltaan, ja meren yli pääsee vain laivalla tai ilmakuljetuksella. Laajenna viemällä työläisiä vapaalle saarelle ja rakentamalla sinne uusi päärakennus kultakaivoksen viereen.', 'archipelago'],
      ['Lennä', 'Ilmakeskus kouluttaa hävittäjiä, pommittajia ja ilmakuljetuksia. Kyytiin: valitse joukot ja klikkaa omaa kuljetusta oikealla. Maihin: Pura (T) ja klikkaa karttaa. Ilotulitustorni ampuu vain lentäviä.'],
      ['Merille', 'Telakka rakennetaan rantaan. Se saa olla osin vedessä, kunhan vähintään yksi sen ruuduista (esimerkiksi kulma) on maalla, yksi sivu on kokonaan merta vasten ja työläiset pääsevät sen viereen maalta. Laivat lähtevät merenpuoleiselta sivulta. Vain lähetti ja tiedustelija soutavat itse; muut, kuningaskin, tarvitsevat kuljetuslaivan. Laiva lastaa ja purkaa rannassa. Jos kuljetus uppoaa, kaikki kyydissä kuolevat, ja kuninkaan mukana häviät.', 'archipelago'],
      ['Merisota', 'Sotalaivat ampuvat vain laivoja ja soutuveneitä, paitsi taistelulaiva, joka ampuu myös rannalle ja rakennuksiin. Ilmatorjuntalaiva ampuu lentäviä. Lähitaistelijat ja hävittäjät eivät osu laivoihin. Lippulaiva käskee lähellä olevia ja vahvistaa omia laivoja. Tulilaiva (Brute) räjähtää vihollislaivojen keskellä. Sukellusvene (Noble) piirtää merta näkymättömänä ja tuo piirroksen telakalle.', 'archipelago'],
      ['Talven jää', 'Talvella saarten ympärille jäätyy kapea reunus, jolla voi kävellä. Laiva rikkoo jään ja kulkee siinä puolella nopeudella. Railo pysyy auki kevääseen. Laiva kiertää jäällä seisovat joukot, jos voi, mutta railoon jäänyt hukkuu kuten keväällä sulavalla jäällä.', 'archipelago'],
      ['Huijaa', 'Velho ottaa vihollisen tiedustelijan tai viestinviejän hallintaan ja väärentää sen kartan tai käskyn manalla.'],
      ['Liiku kartalla', 'Rulla suurentaa. Vedä karttaa rulla pohjassa tai vie hiiri ikkunan reunaan.'],
    ]
    : [
      ['Select units', 'Click a unit or drag a box around units.'],
      ['Build and train', 'Select the king or a worker and pick a building from the panel. Click a finished building to train units.'],
      ['Defend your base', 'Towers shoot automatically; a cannon tower can also be ordered to fire at a spot (G). Drag with the mouse to build a wall; only your units can pass through gates.'],
      ['Give orders', 'Click an order in the bottom-left panel, then click the map. Hold Shift to queue orders.'],
      ['Right-click', 'The fastest way to give orders. Units move, attack, gather, or repair whatever is under the cursor.'],
      ['Rivers and bridges', 'Rivers cut across the continent. Armies cross at bridges, or in winter over the frozen river. In spring the ice melts, and anyone still on it drowns.', 'classic'],
      ['Islands', 'Everyone starts on their own island, and only ships and air transports cross the sea. To expand, carry workers to a free island and build a new main building next to its gold mine.', 'archipelago'],
      ['Take to the air', 'The air complex trains fighters, bombers and air transports. To board, select units and right-click your transport; to unload, press Unload (T) and click the map. The rocket tower shoots only at flying units.'],
      ['Go to sea', 'Build a shipyard on the shore. It may stand partly in the water as long as at least one of its tiles (for example a corner) is on land, one whole side faces the sea, and workers can reach it from land. Ships launch from the sea side. Only messengers and scouts row by themselves; everyone else, the king too, needs a transport ship. Ships load and unload at the shore. If a transport sinks, everyone aboard dies, and with the king you lose.', 'archipelago'],
      ['Naval war', 'Warships fire only at ships and rowboats, except the battleship, which also shells the shore and buildings. The anti-air ship shoots flying units. Melee units and fighters cannot hit ships. The flagship commands nearby units and strengthens your ships. The fire ship (Brute) explodes among enemy ships. The submarine (Noble) maps the sea unseen and brings its map back to the shipyard.', 'archipelago'],
      ['Winter ice', 'In winter a narrow rim of ice you can walk on freezes around the islands. Ships break the ice and move through it at half speed. The open lead stays until spring. Ships steer around units standing on the ice when they can, but anyone left in a lead drowns, just like on melting ice in spring.', 'archipelago'],
      ['Deceive', 'A sorcerer can mind-control an enemy scout or messenger and use mana to forge its map or order.'],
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
      ['S, Q, C, H', 'seis, valitse samanlaiset, kysy tilanne, palaa kotiin kun valmis'],
      ['L, Shift + L, J, D', 'käytöstila seuraava/edellinen (Älä hyökkää → Puolustaudu → Hyökkää vapaasti), pidä paikka, taistelutila'],
      ['Klikkaus käytöstilanappiin', 'vasen: seuraava tila, oikea: edellinen'],
      ['N, X, U', 'Normaali, Voimakas, Ehdoton'],
      ['G, W, I, R', 'työläiset: hae kultaa, hae puuta, auta rakentamaan, korjaa'],
      ['Z, X, V', 'rakennusvälilehdet: Perus, Kehitys, Puolustus (ja rakennuksen näppäin)'],
      ['R, L, Q', 'rakennus: kokoontumispiste, nollaa lippu, jono/kiintiö-tila'],
      ['Klikkaus yksikkönappiin', 'vasen +1 (Shift +5), oikea −1 (Shift −5)'],
      ['Shift + R', 'toista: käskyjono tai koulutusjono kiertää loputtomasti'],
      ['I, V, Y, E', 'Mielenhallinta, näkymättömyys, parannus ja tulipallo'],
      ['B, Z, R', 'M.O.L.E kaivaudu; hallittu yksikkö: väärennä, vapauta'],
      ['G, S', 'tykkitorni: ammu kohtaan, palaa ampumaan itse'],
      ['T', 'ilmakuljetus: pura kyydissä olevat (oikea klikkaus omaan ilmakuljetukseen: nouse kyytiin)', 'classic'],
      ['T', 'kuljetus: pura kyydissä olevat (oikea klikkaus omaan kuljetukseen: nouse kyytiin; laiva rannassa)', 'archipelago'],
      ['T, H, A, B, F, I, S', 'telakka: kuljetus-, hävittäjä-, ilmatorjunta-, taistelu- ja lippulaiva, tulilaiva (Brute), sukellusvene (Noble)', 'archipelago'],
      ['H (laivat)', 'palaa telakalle, kun valmis; sukellusvene tuo piirroksensa', 'archipelago'],
      ['F1–F5', 'kuningas, komentajat, kaikki sotilaat, vapaa työläinen, vapaa tiedustelija'],
      ['Ctrl + 1–9', 'tallenna valinta ryhmään (korvaa vanhan)'],
      ['Shift + 1–9', 'lisää valinta ryhmään'],
      ['1–9', 'valitse ryhmä (2× keskitä)'],
      ['Shift + klikkaus', 'lisää valintaan tai poista siitä'],
      ['Shift + käsky', 'lisää jonoon, jono lähtee, kun nostat Shiftin'],
      ['Nuolet, välilyönti', 'siirrä karttaa, näytä päärakennus'],
      ['Pause, Esc, + ja −', 'tauko, valikko, nopeus'],
      ['Enter', 'kirjoita viesti verkkopelissä'],
      ['F11', 'koko näyttö'],
      ['Ctrl + Z', 'kumoa viimeisin muutos karttaa väärentäessä'],
    ]
    : [
      ['M, A, G, F, O, P', 'move, attack (target or area), attack ground, fight, follow, patrol (Shift adds patrol points)'],
      ['S, Q, C, H', 'stop, select similar, check status, return home when done'],
      ['L, Shift + L, J, D', "next/previous stance (Don't attack → Attack when attacked → Fire at will), hold position, fight mode"],
      ['Click the stance button', 'left: next stance, right: previous'],
      ['N, X, U', 'Normal, Strong, Absolute'],
      ['G, W, I, R', 'workers: gather gold, gather wood, help build, repair'],
      ['Z, X, V', 'build tabs: Basic, Tech, Defense (then building key)'],
      ['R, L, Q', 'building: set rally point, clear rally, queue/quota mode'],
      ['Click a unit button', 'left +1 (Shift +5), right −1 (Shift −5)'],
      ['Shift + R', 'repeat: order queue or training queue loops forever'],
      ['I, V, Y, E', 'Mind control, invisibility, heal, and fireball'],
      ['B, Z, R', 'M.O.L.E burrow; controlled unit: forge, release'],
      ['G, S', 'cannon tower: attack ground, back to automatic fire'],
      ['T', 'air transport: unload passengers (right-click your air transport to board)', 'classic'],
      ['T', 'transport: unload passengers (right-click your transport to board; ships at the shore)', 'archipelago'],
      ['T, H, A, B, F, I, S', 'shipyard: transport, fighter, anti-air, battle and flag ship, fire ship (Brute), submarine (Noble)', 'archipelago'],
      ['H (ships)', 'return to shipyard when done; a submarine brings back its map', 'archipelago'],
      ['F1–F5', 'king, commanders, all soldiers, idle worker, idle scout'],
      ['Ctrl + 1–9', 'save selection to group (overwrites)'],
      ['Shift + 1–9', 'add selection to group'],
      ['1–9', 'select group (2× center)'],
      ['Shift + click', 'add to or remove from selection'],
      ['Shift + order', 'add to queue; sent when you release Shift'],
      ['Arrow keys, Space', 'pan map, center on main building'],
      ['Pause, Esc, + and −', 'pause, menu, speed'],
      ['Enter', 'write a chat message online'],
      ['F11', 'fullscreen'],
      ['Ctrl + Z', 'undo last edit while forging a map'],
    ];
}

const list = (cls: string, rows: readonly (readonly [string, string])[]): HTMLElement =>
  h('dl', { class: cls }, ...rows.flatMap(([k, w]) => [h('dt', {}, k), h('dd', {}, w)]));

const mapKindName = (map: MapKind): string => MAP_KIND_CHOICES.find((c) => c.value === map)?.label ?? map;

/** Ottelun aikainen ohje: vain sen karttatyypin ohjeet, jolla pelataan. */
export function helpSection(map: MapKind = 'classic'): HTMLElement {
  return h('section', { class: 'ohje', 'data-map': map },
    h('h2', {}, tr('How to play', 'Näin pelaat')),
    h('p', { class: 'selitys ohje-kartta' }, `${MAP_KIND_TEXTS.map}: ${mapKindName(map)}`),
    list('vaiheet', helpSteps(map)),
    shortcuts(map));
}
export function shortcuts(map: MapKind = 'classic'): HTMLElement {
  return h('details', {}, h('summary', {}, tr('Shortcuts', 'Pikanäppäimet')), list('ohjeet', helpKeys(map)));
}

/** Alkuvalikon ohjeen karttatyyppi tämän istunnon ajan: viimeksi ohjeesta tai ottelun asetuksista valittu. */
let helpChoice: MapKind | null = null;
export const helpMapChoice = (fallback: MapKind): MapKind => helpChoice ?? fallback;
export const rememberHelpMap = (map: MapKind | null): void => { helpChoice = map; };

/** Alkuvalikon ohje: Classic / Saaristo -valitsin ja valitun karttatyypin ohjeet. */
export class HelpBrowser {
  readonly el: HTMLElement;
  private body = h('div', { class: 'ohje-runko' });
  private picker = new Map<MapKind, HTMLButtonElement>();
  private map: MapKind;
  constructor(fallback: MapKind) {
    this.map = helpMapChoice(fallback);
    const group = h('div', { class: 'ryhma karttatyyppi ohje-valinta', role: 'group', 'aria-label': tr('Instructions for map', 'Ohjeet kartalle') });
    for (const m of MAP_KIND_CHOICES) {
      const b = button(m.label, () => this.set(m.value, true), { cls: 'valinta' });
      this.picker.set(m.value, b);
      group.append(b);
    }
    this.el = h('div', { class: 'ohje-selain' }, group, this.body);
    this.set(this.map, false);
  }
  get current(): MapKind { return this.map; }
  /** remember = käyttäjä valitsi itse: valinta muistetaan istunnon ajan. */
  set(map: MapKind, remember: boolean): void {
    this.map = map;
    if (remember) rememberHelpMap(map);
    for (const [k, b] of this.picker) setAttr(b, 'aria-pressed', String(k === map));
    this.body.replaceChildren(list('vaiheet', helpSteps(map)), shortcuts(map));
    this.body.setAttribute('data-map', map);
  }
}

const factionCards = (): Record<Faction, { army: string; kinds: readonly UnitKind[] }> => ({
  brute: { army: tr('Strong and expensive units', 'Voimakkaat ja kalliit joukot'), kinds: ['swordsman', 'giant', 'flyingWagon'] },
  noble: { army: tr('Cheap and weaker units', 'Halvat ja heikommat joukot'), kinds: ['swordsman', 'spy', 'mole'] },
});

/** Kaksi korttia, joista toinen on aina valittuna. Vihollinen saa toisen. */
export class FactionPicker {
  readonly el: HTMLElement;
  private cards = new Map<Faction, HTMLButtonElement>();
  constructor(onpick: (f: Faction) => void) {
    this.el = h('div', { class: 'puolet', role: 'group', 'aria-label': tr('Choose your faction', 'Valitse puolesi') });
    const cards = factionCards();
    for (const f of ['brute', 'noble'] as const) {
      const c = cards[f], pictures = c.kinds.map((k) => unitPicture(k, f)).filter((e) => e !== null);
      const b = h('button', { type: 'button', class: 'puoli', onclick: () => onpick(f) },
        h('span', { class: 'teksti' }, h('strong', {}, FACTION_NAMES[f]), h('span', {}, c.army)),
        ...(pictures.length ? [h('span', { class: 'kuvat' }, ...pictures)] : []));
      this.cards.set(f, b);
      this.el.append(b);
    }
  }
  set(f: Faction): void { for (const [k, b] of this.cards) setAttr(b, 'aria-pressed', String(k === f)); }
}

/** Vastustajan valinta yksinpeliin. */
class OpponentPicker {
  readonly el: HTMLElement;
  private buttons = new Map<Opponent, HTMLButtonElement>();
  constructor(onpick: (o: Opponent) => void) {
    this.el = h('div', { class: 'ryhma', role: 'group', 'aria-label': tr('Opponent', 'Vastustaja') });
    for (const o of OPPONENTS) {
      const b = button(o.label, () => onpick(o.value), { cls: 'valinta' });
      this.buttons.set(o.value, b);
      this.el.append(b);
    }
  }
  set(v: Opponent): void { for (const [k, b] of this.buttons) setAttr(b, 'aria-pressed', String(k === v)); }
  /** Saaristossa harjoitusvihollinen on pois käytöstä. */
  allow(kind: MapKind): void {
    for (const [k, b] of this.buttons) {
      const ok = opponentAllowed(kind, k);
      b.disabled = !ok;
      b.title = ok ? '' : MAP_KIND_TEXTS.practiceRule;
    }
  }
}

/** Karttatyypin valinta (Klassinen / Saaristo). */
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
  /** Saaristossa pieni ja keskikokoinen kartta ovat pois käytöstä. */
  allow(kind: MapKind): void {
    for (const [k, b] of this.buttons) {
      const ok = sizeAllowed(kind, k);
      b.disabled = !ok;
      b.title = ok ? '' : MAP_KIND_TEXTS.sizeRule;
    }
  }
}

/** Kaksiasentoinen valinta (Päällä / Pois). */
class TogglePicker {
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

/** Tutoriaalin puolivalinta: kumpi puoli ja sen erikoisjoukot opetetaan. */
const tutorialCards = (): Record<Faction, { units: string; kinds: readonly UnitKind[] }> => ({
  noble: { units: tr('Spy + M.O.L.E', 'Vakooja + M.O.L.E'), kinds: ['spy', 'mole'] },
  brute: { units: tr('Giant + Flying wagon', 'Jätti + Lentävä vaunu'), kinds: ['giant', 'flyingWagon'] },
});

const showcaseModeName = (mode: ShowcaseMode): string =>
  mode === 'full' ? tr('Color view', 'Värinäkymä') : tr('Ink map', 'Mustekartta');

const clipName = (clip: ClipKind): string | null => ({
  any: null,
  raid: tr('Attack on a base', 'Hyökkäys tukikohtaan'),
  landing: tr('Landing', 'Maihinnousu'),
  naval: tr('Naval battle', 'Meritaistelu'),
  capture: tr('Island capture', 'Saaren valtaus'),
})[clip];

/** Taustan kartan tyyppi ja haetun klipin aihe, esim. "Saaristo · Maihinnousu". */
const showcaseSceneName = (info: ShowcaseInfo): string =>
  [mapKindName(info.mapKind), clipName(info.clip)].filter(Boolean).join(' · ');

const introText = (): string => tr(
  'Build a base, train units, and slay the enemy king. If your own king dies, you lose. Units near your king or buildings obey immediately; distant orders are carried by messengers.',
  'Rakenna tukikohta, kouluta joukkoja ja surmaa vihollisen kuningas. Jos oma kuninkaasi kuolee, häviät. Kuninkaan ja omien rakennusten lähellä joukot tottelevat heti. Kauas käskyn vie viestinviejä.',
);

function menuCrest(): HTMLElement {
  const el = h('div', { class: 'alku-koriste', 'aria-hidden': 'true' });
  el.innerHTML =
    '<svg viewBox="0 0 220 26" width="220" height="26">' +
    '<path d="M6 15h66M148 15h66" stroke="currentColor" stroke-width="1" opacity=".55" stroke-linecap="round"/>' +
    '<path d="M77 15l4-3.2 4 3.2-4 3.2zM135 15l4-3.2 4 3.2-4 3.2z" fill="currentColor" opacity=".7"/>' +
    '<path d="M94 20.5h32M96.5 18L94 9.5l8.5 4.8L110 5.5l7.5 8.8 8.5-4.8-2.5 8.5z" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" stroke-linecap="round"/>' +
    '<circle cx="94" cy="7.5" r="1.3" fill="currentColor"/>' +
    '<circle cx="110" cy="3.6" r="1.6" fill="currentColor"/>' +
    '<circle cx="126" cy="7.5" r="1.3" fill="currentColor"/>' +
    '</svg>';
  return el;
}

function menuRule(): HTMLElement {
  const el = h('div', { class: 'alku-erotin', 'aria-hidden': 'true' });
  el.innerHTML =
    '<svg viewBox="0 0 220 12" width="220" height="12">' +
    '<path d="M4 6h94M122 6h94" stroke="currentColor" stroke-width="1" opacity=".45" stroke-linecap="round"/>' +
    '<path d="M110 1.5l4.5 4.5-4.5 4.5L105.5 6z" fill="currentColor" opacity=".75"/>' +
    '</svg>';
  return el;
}

const ARROW_STEP: Partial<Record<string, -1 | 1>> = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 };
const usable = (b: HTMLButtonElement): boolean => !b.disabled && b.getClientRects().length > 0;

/** Nuolinäppäimet siirtävät fokusta napista toiseen ja kiertävät ympäri: päävalikossa, valitsinryhmässä
 *  (role=group) tai muuten saman ikkunan napeissa. Tekstikentät ja liukusäätimet pitävät nuolensa. */
function moveFocusByArrow(e: KeyboardEvent): void {
  const step = ARROW_STEP[e.key];
  if (!step || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  const from = e.target;
  if (!(from instanceof HTMLButtonElement)) return;
  const scope = from.closest('nav, [role="group"], [role="dialog"]');
  if (!scope) return;
  const buttons = [...scope.querySelectorAll('button')].filter(usable);
  const at = buttons.indexOf(from);
  if (at < 0 || buttons.length < 2) return;
  e.preventDefault();
  buttons[(at + step + buttons.length) % buttons.length].focus();
}

export interface StartMenuCallbacks {
  onchange: (s: Settings) => void;
  onstart: (seed: string) => void;
  ontutorial: (faction: Faction) => void;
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
  private opponent!: OpponentPicker;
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
  private playBtn!: HTMLButtonElement;
  private tutorialBtn!: HTMLButtonElement;
  private start!: HTMLButtonElement;
  private helpCloseBtn!: HTMLButtonElement;
  private help!: HelpBrowser;
  private tutorialCloseBtn!: HTMLButtonElement;
  private tutorialChoices: HTMLButtonElement[] = [];
  private settingsCloseBtn!: HTMLButtonElement;
  private error!: HTMLElement;
  private mainError!: HTMLElement;
  private sceneDetails!: HTMLElement;
  private sceneSeed!: HTMLElement;
  private sceneSeason!: HTMLElement;
  private sceneMode!: HTMLElement;
  private sceneKind!: HTMLElement;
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
    this.sceneSeason = h('span', { class: 'tausta-tila' });
    this.sceneMode = h('span', { class: 'tausta-tila' });
    this.sceneKind = h('span', { class: 'tausta-tila' });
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

    this.opponent = new OpponentPicker((opponent) => {
      if (!opponentAllowed(this.settings.mapKind, opponent)) return;
      setText(this.mapKindNote, '');
      this.settings = { ...this.settings, opponent };
      this.opponent.set(opponent);
      cb.onchange(this.settings);
    });
    this.opponent.set(settings.opponent);

    this.mapSize = new MapSizePicker((mapSize) => {
      if (!sizeAllowed(this.settings.mapKind, mapSize)) return;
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
      setText(this.mapKindNote, [fix.sizeChanged ? MAP_KIND_TEXTS.sizeChanged : '', fix.opponentChanged ? MAP_KIND_TEXTS.opponentChanged : ''].filter(Boolean).join(' '));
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
    // Jokaisella napilla oma aarrekarttansa (aarrekartat/kartta-1…5.svg)
    [this.playBtn, this.tutorialBtn, onlineBtn, helpBtn, settingsBtn].forEach((b, i) => b.classList.add(`kartta-${i + 1}`));

    const hero = h('section', { class: 'alku-kehys', 'aria-label': tr('Main menu', 'Alkuvalikko') },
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
      this.sceneKind,
      this.sceneSeason,
      this.sceneMode,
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
    this.start = h('button', { type: 'submit', class: 'paanappi' }, this.isBusy ? tr('Drawing map…', 'Piirretään karttaa…') : tr('Start match', 'Aloita ottelu'));
    this.start.disabled = this.isBusy;
    const playForm = h('form', { class: 'ottelu-lomake' },
      h('div', { class: 'ottelu-puolet' },
        h('span', { class: 'otsake' }, tr('Choose your faction', 'Valitse puolesi')),
        this.faction.el,
      ),
      h('div', { class: 'ottelu-ruudukko' },
        h('div', { class: 'ottelu-sarake' },
          h('span', { class: 'otsake' }, tr('Opponent', 'Vastustaja')),
          this.opponent.el,
          h('p', { class: 'selitys' }, tr('The AI plays by the same rules as a human and can also deceive you.', 'Tekoäly pelaa samoilla säännöillä kuin ihminen ja osaa myös huijata.')),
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
        h('div', { class: 'ottelu-sarake' },
          h('span', { class: 'otsake' }, MAP_KIND_TEXTS.map),
          this.mapKind.el,
          this.mapKindHelp,
          this.mapKindNote,
          h('span', { class: 'otsake' }, tr('Map size', 'Kartan koko')),
          this.mapSize.el,
          h('p', { class: 'selitys' }, tr('Large ~3×, very large 4×, and massive 9× (3× side) compared to medium.', 'Suuri ~3×, hyvin suuri 4× ja massiivinen 9× (3× sivu) keskikokoon verrattuna.')),
          h('label', { for: 'seed' }, tr('Seed', 'Karttakoodi')),
          h('div', { class: 'seed-rivi' }, this.seed, rollSeed),
          h('p', { class: 'selitys' }, tr('The same seed always generates the same map.', 'Samalla karttakoodilla syntyy aina sama kartta.')),
        ),
      ),
      this.error,
      h('div', { class: 'modaali-ala' },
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
        h('h2', { id: 'modaali-otsikko-pelaa' }, tr('New match', 'Uusi ottelu')),
        button(tr('Back', 'Takaisin'), () => this.closeModal(), { cls: 'modaali-sulje' }),
      ),
      playForm,
    );

    // 2) Näin pelaat -modaali: Classic / Saaristo -valitsin, oletuksena ottelun asetusten karttatyyppi
    this.help = new HelpBrowser(this.help?.current ?? settings.mapKind);
    this.helpCloseBtn = button(tr('Close', 'Sulje'), () => this.closeModal(), { cls: 'modaali-sulje' });
    const helpModal = h('div', {
      class: 'pergamentti revittu kortti modaali-kortti modaali-ohje',
      role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'modaali-otsikko-ohje', hidden: true,
    },
      h('div', { class: 'modaali-yla' },
        h('h2', { id: 'modaali-otsikko-ohje' }, tr('How to play', 'Näin pelaat')),
        this.helpCloseBtn,
      ),
      h('div', { class: 'modaali-sisalto' },
        h('p', { class: 'johdanto' }, introText()),
        this.help.el,
      ),
    );

    // 3) Asetukset -modaali
    this.settingsCloseBtn = button(tr('Close', 'Sulje'), () => this.closeModal(), { cls: 'modaali-sulje' });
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

  /** 4) Tutoriaalin puolivalinta: Noble (vakooja + M.O.L.E) tai Brute (jätti + lentävä vaunu). */
  private buildTutorialModal(): HTMLElement {
    this.tutorialCloseBtn = button(tr('Back', 'Takaisin'), () => this.closeModal(), { cls: 'modaali-sulje' });
    const cards = tutorialCards();
    const picker = h('div', { class: 'puolet', role: 'group', 'aria-label': tr('Choose your faction', 'Valitse puolesi') });
    this.tutorialChoices = [];
    for (const f of ['noble', 'brute'] as const) {
      const c = cards[f], pictures = c.kinds.map((k) => unitPicture(k, f)).filter((e) => e !== null);
      const b = h('button', {
        type: 'button', class: 'puoli',
        onclick: () => {
          if (this.isBusy) return;
          this.showMain();
          this.cb.ontutorial(f);
        },
      },
        h('span', { class: 'teksti' }, h('strong', {}, FACTION_NAMES[f]), h('span', {}, c.units)),
        ...(pictures.length ? [h('span', { class: 'kuvat' }, ...pictures)] : []));
      b.disabled = this.isBusy;
      this.tutorialChoices.push(b);
      picker.append(b);
    }
    return h('div', {
      class: 'pergamentti revittu kortti modaali-kortti modaali-tutoriaali',
      role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'modaali-otsikko-tutoriaali', hidden: true,
    },
      h('div', { class: 'modaali-yla' },
        h('h2', { id: 'modaali-otsikko-tutoriaali' }, tr('Tutorial', 'Tutoriaali')),
        this.tutorialCloseBtn,
      ),
      h('div', { class: 'modaali-sisalto pino' },
        h('span', { class: 'otsake' }, tr('Choose your faction', 'Valitse puolesi')),
        h('p', { class: 'selitys' }, tr(
          'The tutorial teaches every mechanic plus the special units of the faction you choose.',
          'Tutoriaali opettaa kaikki pelimekaniikat sekä valitsemasi puolen erikoisjoukot.',
        )),
        picker,
      ),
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
    if (kind === 'play') this.start.focus();
    else if (kind === 'help') this.helpCloseBtn.focus();
    else if (kind === 'tutorial') this.tutorialChoices[0]?.focus();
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
    setText(this.sceneKind, showcaseSceneName(info));
    setText(this.sceneSeason, seasonName(info.season));
    setText(this.sceneMode, showcaseModeName(info.mode));
    show(this.sceneDetails, true);
    show(this.nextSceneBtn, true);
  }

  /** Karttatyyppi, sen selitys ja mitä se sallii koosta ja vastustajasta. */
  private syncMapKind(): void {
    const kind = this.settings.mapKind;
    this.mapKind.set(kind);
    this.mapSize.allow(kind);
    this.mapSize.set(this.settings.mapSize);
    this.opponent.allow(kind);
    this.opponent.set(this.settings.opponent);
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
    for (const b of this.tutorialChoices) b.disabled = on;
    setText(this.start, on ? tr('Drawing map…', 'Piirretään karttaa…') : tr('Start match', 'Aloita ottelu'));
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
    else if (this.activeModal === 'tutorial') this.tutorialChoices[0]?.focus();
    else this.playBtn.focus();
  }
}

export class PauseMenu {
  readonly el: HTMLElement = h('div', { class: 'ruutu himmennys', role: 'dialog', 'aria-modal': 'true', hidden: true });
  private first!: HTMLButtonElement;
  private picker!: SpeedPicker;
  private languagePicker!: LanguagePicker;
  private audioControls!: AudioControls;
  private currentSpeed = 1;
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
      restart(): void;
      quit(): void;
    },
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
    const card = h('div', { class: 'pergamentti revittu kortti' },
      h('h1', {}, tr('Paused', 'Tauko')),
      h('div', { class: 'palstat' },
        h('div', { class: 'pino' }, this.first,
          h('span', { class: 'otsake' }, tr('Speed', 'Nopeus')), this.picker.el,
          h('span', { class: 'otsake' }, tr('Audio', 'Äänet')), this.audioControls.el,
          h('span', { class: 'otsake' }, tr('Language', 'Kieli')), this.languagePicker.el,
          h('span', { class: 'otsake' }, tr('Display', 'Näyttö')), fullscreenButton(),
          h('p', { class: 'seed' }, tr('Seed ', 'Karttakoodi '), h('code', {}, this.seed), copyButton(() => this.seed)),
          button(tr('Restart same map', 'Aloita sama kartta alusta'), this.act.restart),
          button(tr('Quit match', 'Lopeta ottelu'), this.act.quit)),
        helpSection(this.map)),
    );
    this.el.replaceChildren(card);
  }

  retranslate(lang: Lang): void {
    const open = !this.el.hidden;
    this.currentLang = lang;
    this.build();
    if (open) this.languagePicker.focus(lang);
  }

  setSpeed(v: number): void { this.currentSpeed = v; this.picker.set(v); }
  setAudio(s: AudioSettings): void { this.currentAudio = { ...s }; this.audioControls.sync(s); }
  open(on: boolean): void { this.el.hidden = !on; if (on) this.first.focus(); }
}

export class EndScreen {
  readonly el: HTMLElement;
  private truth: HTMLButtonElement;
  private lies = h('div', { class: 'valheet', hidden: true });
  constructor(o: { title: string; tone: 'voitto' | 'tappio' | 'kesken'; reason: string; tick: number; seed: string; faction: Faction; reveal: (() => string[]) | null; actions: readonly HTMLElement[] }) {
    const fi = getLang() === 'fi';
    this.truth = button(tr('Show true map', 'Näytä oikea kartta'), () => {
      const lies = o.reveal!();
      this.lies.replaceChildren(
        h('h2', {}, lies.length
          ? (fi ? `Ottelun väärennökset (${lies.length})` : `Match forgeries (${lies.length})`)
          : tr('Match forgeries', 'Ottelun väärennökset')),
        lies.length
          ? h('ol', { tabindex: '0', 'aria-label': tr('Forgeries', 'Väärennökset') }, ...lies.map((t) => h('li', {}, t)))
          : h('p', {}, tr('No one forged anything.', 'Kukaan ei väärentänyt mitään.')),
        h('p', { class: 'selitys' }, tr('You are now viewing the true map. You can zoom and pan it.', 'Näet nyt oikean kartan. Voit suurentaa ja siirtää sitä.')),
      );
      this.lies.hidden = false;
      this.truth.hidden = true;
      this.el.classList.add('sivussa');
    }, { cls: 'paanappi' });
    this.el = h('section', { class: `loppu ${o.tone}`, 'aria-label': tr('Match ended', 'Ottelu päättyi') },
      h('div', { class: 'pergamentti kortti' },
        h('h1', {}, o.title),
        h('p', { class: 'johdanto' }, o.reason),
        fi
          ? h('p', {}, 'Kesto ', h('strong', {}, formatTime(o.tick)), ', puoli ', h('strong', {}, FACTION_NAMES[o.faction]), ', karttakoodi ', h('code', {}, o.seed))
          : h('p', {}, 'Duration ', h('strong', {}, formatTime(o.tick)), ', faction ', h('strong', {}, FACTION_NAMES[o.faction]), ', seed ', h('code', {}, o.seed)),
        this.lies,
        h('div', { class: 'pino' }, this.truth, ...o.actions),
      ));
    this.truth.hidden = !o.reveal;
    setAttr(this.el, 'tabindex', '-1');
  }
  focus(): void { this.truth.focus(); }
}

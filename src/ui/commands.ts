// Yksinpelin chat-komennot. Ei DOMia: ottelu antaa toiminnot ja lukee vastaukset.
import { dayPhaseLabel, getLang, grouped, seasonName, tr, weatherLabel, type Lang } from '../i18n';
import { BUILDINGS, TRAINING } from '../sim/data';
import type { BuildingKind, GameView, UnitKind } from '../sim/types';
import { STATS, isTrainable, hasMainGun } from '../sim/units';
import { costText } from './picking';
import { formatTime } from './logic';
import { BUILDING_HELP, BUILDING_NAMES, KIND_NAMES, requiresResearchText, requiresText } from './names';
import { SPEEDS } from './settings';

export interface CommandHost {
  readonly seed: string;
  readonly over: boolean;
  readonly speed: number;
  view(): GameView;
  now(): number;                 // millisekunteja
  echo(text: string): void;      // pelaajan oma viesti
  reply(text: string): void;     // pelin vastaus
  togglePause(): boolean | null; // onko tauko nyt päällä, null = nyt ei voi
  setSpeed(v: number): void;
  toggleMute(): boolean;         // ovatko äänet nyt pois
  setLanguage(lang: Lang): void;
  copy(text: string): void;
  clear(): void;
  centerKing(): boolean;
  leave(how: 'restart' | 'new' | 'resign' | 'quit'): void;
  devmode(): void;
}

const CONFIRM_MS = 15_000;
const speedWords: Record<string, number> = {
  slow: 0.5, hidas: 0.5, normal: 1, tavallinen: 1, normaali: 1, fast: 1.5, nopea: 1.5, 'very fast': 2, veryfast: 2, fastest: 2, 'hyvin nopea': 2, hyvinnopea: 2,
};

/** /help: kaikki komennot, jotka pelaajalle kerrotaan. */
const help = (): string => (getLang() === 'fi' ? [
  '/pause – tauko päälle ja pois',
  '/speed hidas, tavallinen, nopea tai hyvin nopea – pelin nopeus',
  '/time – ottelun kesto, kausi ja sää',
  '/stats – omat joukot, rakennukset ja varat',
  '/info joukko tai rakennus – hinta ja arvot, esim. /info jousimies',
  '/ping – näyttää oman kuninkaan',
  '/seed – näyttää ja kopioi karttakoodin',
  '/mute – äänet pois ja päälle',
  '/lang fi tai en – kieli',
  '/clear – tyhjentää viestit',
  '/restart – sama kartta alusta',
  '/new – uusi ottelu samoilla asetuksilla',
  '/resign – luovuttaa ottelun',
  '/quit – alkuvalikkoon',
] : [
  '/pause – pause and resume',
  '/speed slow, normal, fast or very fast – game speed',
  '/time – match duration, season and weather',
  '/stats – your units, buildings and resources',
  '/info unit or building – cost and stats, e.g. /info archer',
  '/ping – shows your king',
  '/seed – shows and copies the map seed',
  '/mute – sounds off and on',
  '/lang en or fi – language',
  '/clear – clears the messages',
  '/restart – same map from the start',
  '/new – new match with the same settings',
  '/resign – gives up the match',
  '/quit – main menu',
]).join('\n');

const simple = (s: string): string => s.toLowerCase().replace(/[\s.\-]/g, '');
/** Laji nimen perusteella. Koko nimi voittaa alkuosan. */
function findKind(text: string): { unit: UnitKind } | { building: BuildingKind } | null {
  const want = simple(text);
  if (!want) return null;
  const all = [
    ...(Object.keys(KIND_NAMES) as UnitKind[]).map((k) => ({ names: [k, ...KIND_NAMES[k]].map(simple), hit: { unit: k } as const })),
    ...(Object.keys(BUILDING_NAMES) as BuildingKind[]).map((k) => ({ names: [k, BUILDING_NAMES[k]].map(simple), hit: { building: k } as const })),
  ];
  return (all.find((a) => a.names.includes(want)) ?? all.find((a) => a.names.some((n) => n.startsWith(want))))?.hit ?? null;
}
function info(text: string): string {
  const found = findKind(text);
  if (!text) return tr('Give a unit or a building, e.g. /info archer.', 'Anna joukko tai rakennus, esim. /info jousimies.');
  if (!found) return tr(`No unit or building called "${text}".`, `Joukkoa tai rakennusta "${text}" ei ole.`);
  const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
  if ('building' in found) {
    const b = BUILDINGS[found.building];
    return `${cap(BUILDING_NAMES[found.building])}: ${costText(b.cost)}, ${tr('hit points', 'kestoa')} ${b.hp}. ${BUILDING_HELP[found.building]}${b.requires?.length ? ` ${requiresText(...b.requires)}.` : ''}`;
  }
  const k = found.unit, s = STATS[k], t = isTrainable(k) ? TRAINING[k] : null, w = s.weapon, g = k === 'fireShip' ? null : s.shore;
  const parts = [
    ...(t ? [`${costText(t.cost)}${t.food ? `, ${t.food} ${tr('food', 'ruokaa')}` : ''}, ${Math.round(t.seconds)} s`] : []),
    `${tr('hit points', 'kestoa')} ${s.hp}`, `${tr('armor', 'panssari')} ${s.armor}`,
    ...(w ? [`${tr('damage', 'vahinko')} ${w.dmgMin}–${w.dmgMax}`, `${tr('range', 'kantama')} ${w.range}`] : []),
    ...(g ? [`${tr('damage at land', 'vahinko maalle')} ${g.dmgMin}–${g.dmgMax}`, `${tr('range at land', 'kantama maalle')} ${g.range}`] : []),
    `${tr('sight', 'näkö')} ${s.sight}`,
  ];
  const needs = [...(t?.requires?.length ? [requiresText(...t.requires)] : []), ...(t?.research ? [requiresResearchText(t.research)] : [])];
  return `${cap(KIND_NAMES[k][0])}: ${[parts.join(', '), ...needs].join('. ')}.`;
}
function stats(v: GameView): string {
  const own = v.own.filter((u) => !u.thrall && !u.lost), r = v.resources;
  const workers = own.filter((u) => u.kind === 'worker').length, soldiers = own.filter((u) => hasMainGun(u.kind) && u.kind !== 'commander').length;
  return tr(
    `Units ${own.length} (workers ${workers}, soldiers ${soldiers}), buildings ${v.buildings.length}. Gold ${grouped(Math.floor(r.gold))}, wood ${grouped(Math.floor(r.wood))}, food ${r.foodUsed} / ${r.foodCap}.`,
    `Joukkoja ${own.length} (työläisiä ${workers}, sotilaita ${soldiers}), rakennuksia ${v.buildings.length}. Kultaa ${grouped(Math.floor(r.gold))}, puuta ${grouped(Math.floor(r.wood))}, ruokaa ${r.foodUsed} / ${r.foodCap}.`,
  );
}
function time(v: GameView, speed: string): string {
  const c = v.climate, parts = [tr(`Match duration ${formatTime(v.tick)}`, `Ottelun kesto ${formatTime(v.tick)}`)];
  if (c) parts.push(seasonName(c.season), dayPhaseLabel(c.isNight ? 'night' : 'day'), weatherLabel(c.weather));
  return `${[...parts, speed].join(', ')}.`;
}

export class Commands {
  private asked: { name: string; until: number } | null = null;
  constructor(private host: CommandHost) {}

  run(text: string): void {
    const { host } = this;
    host.echo(text);
    if (!text.startsWith('/')) return;
    const [word = '', ...rest] = text.slice(1).trim().split(/\s+/), name = word.toLowerCase(), arg = rest.join(' ');
    const asked = this.asked;
    this.asked = null;
    const speedName = (v: number): string => SPEEDS.find((s) => s.value === v)?.label ?? `${v}×`;
    switch (name) {
      case 'help': host.reply(help()); return;
      case 'devmode': host.devmode(); return;
      case 'pause': {
        const on = host.togglePause();
        host.reply(on === null ? tr('The match has ended.', 'Ottelu on päättynyt.') : on ? tr('Paused.', 'Tauko.') : tr('The game continues.', 'Peli jatkuu.'));
        return;
      }
      case 'speed': {
        const v = speedWords[arg.toLowerCase()] ?? SPEEDS.find((s) => String(s.value) === arg.replace(',', '.').replace(/[x×]$/, ''))?.value;
        if (v === undefined) {
          host.reply(`${arg ? tr(`No speed called "${arg}". `, `Nopeutta "${arg}" ei ole. `) : tr(`Speed: ${speedName(host.speed)}. `, `Nopeus: ${speedName(host.speed)}. `)}${tr('Choose', 'Valitse')}: ${SPEEDS.map((s) => s.label.toLowerCase()).join(', ')}.`);
          return;
        }
        host.setSpeed(v);
        host.reply(`${tr('Speed', 'Nopeus')}: ${speedName(v).toLowerCase()}.`);
        return;
      }
      case 'time': host.reply(time(host.view(), speedName(host.speed).toLowerCase())); return;
      case 'stats': host.reply(stats(host.view())); return;
      case 'info': host.reply(info(arg)); return;
      case 'seed': host.copy(host.seed); host.reply(tr(`Seed ${host.seed} (copied).`, `Karttakoodi ${host.seed} (kopioitu).`)); return;
      case 'mute': host.reply(host.toggleMute() ? tr('Sounds off.', 'Äänet pois.') : tr('Sounds on.', 'Äänet päällä.')); return;
      case 'lang': {
        const l = arg.toLowerCase(), lang: Lang | null = l === '' ? (getLang() === 'fi' ? 'en' : 'fi') : /^(fi|suomi|finnish)$/.test(l) ? 'fi' : /^(en|englanti|english)$/.test(l) ? 'en' : null;
        if (!lang) { host.reply(tr('Choose fi or en.', 'Valitse fi tai en.')); return; }
        host.setLanguage(lang);
        host.reply(tr('The language is English.', 'Kieli on suomi.'));
        return;
      }
      case 'clear': host.clear(); return;
      case 'ping': if (!host.centerKing()) host.reply(tr('Your king has fallen.', 'Kuninkaasi on kaatunut.')); return;
      case 'restart': case 'new': case 'resign': case 'quit': this.leave(name, asked); return;
      default: host.reply(tr(`Unknown command /${word}. /help lists the commands.`, `Tuntematon komento /${word}. /help näyttää komennot.`));
    }
  }

  /** Ottelun lopettavat komennot pitää kirjoittaa kahdesti. */
  private leave(name: 'restart' | 'new' | 'resign' | 'quit', asked: { name: string; until: number } | null): void {
    const { host } = this;
    if (name === 'resign' && host.over) { host.reply(tr('The match has ended.', 'Ottelu on päättynyt.')); return; }
    if (host.over || (asked?.name === name && host.now() <= asked.until)) { host.leave(name); return; }
    this.asked = { name, until: host.now() + CONFIRM_MS };
    const what = {
      restart: tr('Restart the same map?', 'Aloitetaanko sama kartta alusta?'), new: tr('Start a new match?', 'Aloitetaanko uusi ottelu?'),
      resign: tr('Give up the match?', 'Luovutetaanko ottelu?'), quit: tr('Quit to the main menu?', 'Poistutaanko alkuvalikkoon?'),
    }[name];
    host.reply(`${what} ${tr(`Type /${name} again to confirm.`, `Vahvista kirjoittamalla /${name} uudestaan.`)}`);
  }
}

// Käyttöliittymän puhdas logiikka: valinta, käskyjen rakentaminen ja valinnan yhteenveto.
// Ei DOMia, jotta tämän voi testata sellaisenaan.
import { AIRCRAFT, GROUND_SPLASH, TRANSPORT_SLOTS, canBoard, cargoSize, isCarrier, isCaster, isMain, isShip } from '../sim/data';
import { STATS, TOWERS, hasMainGun, isArmed } from '../sim/units';
import { ATTACK_AREA_RADIUS, MAP_SIZE, TPS } from '../sim/types';
import type { AllyBuildingView, AllyView, AutoCast, AutoSpell, BuildingKind, BuildingView, CommandSpec, OwnView, SpellKind, Stance, UnitKind, UnitState, Vec } from '../sim/types';
import { canStart, isBuilder, type Resource } from './economy';

// ---- Yksikkölajit ----
const SOLDIERS: ReadonlySet<UnitKind> = new Set<UnitKind>(['swordsman', 'spearman', 'archer', 'cavalry', 'shieldBearer', 'centaur', 'catapult', 'giant', 'griffinRider', 'flyingWagon', 'fighter', 'bomber', 'mole']);
export const isSoldier = (k: UnitKind): boolean => SOLDIERS.has(k);
/** Kuningas, minikomentajat ja lippulaiva: joukot niiden lähellä tottelevat heti, ja lähetit lähtevät niiden luota. */
export const isLeader = (k: UnitKind): boolean => k === 'commander' || k === 'minicommander' || k === 'flagship';
/** Aseistetut: sotilaat, komentajat, velho ja laivat (kuljetuslaivalla on vain maatykki). Velho ja laivat eivät ole sotilaita: "kaikki sotilaat" ja asepäivitykset eivät koske niitä. */
export { isArmed };
/** Missä kohde on aseiden kannalta: lentävä, merellä (laiva tai soutaja) vai maassa. */
export const targetLayer = (target: UnitKind, rowing = false, landed = false): 'air' | 'sea' | 'ground' => (landed ? 'ground' : AIRCRAFT.has(target) ? 'air' : isShip(target) || rowing ? 'sea' : 'ground');
/** Osuuko joukko kohteeseen: sama sääntö kuin simulaatiossa (ase osuu vain omiin kerroksiinsa). Lentävään osuvat jousimiehet,
 *  velhot, hävittäjät ja ilmatorjuntalaiva, viestikyyhkyyn myös griippiratsastaja, joka osuu myös soutajaan; laivoihin eivät lähitaistelijat, hävittäjät eikä kuljetuslaiva; maalle osuvat kaikki aseistetut laivat. */
export const canHit = (k: UnitKind, target: UnitKind, rowing = false, landed = false): boolean => {
  if (k === 'griffinRider' && (target === 'pigeon' || rowing)) return true;
  const { weapon, shore } = STATS[k], layer = targetLayer(target, rowing, landed);
  return (weapon?.hits.includes(layer) ?? false) || (shore?.hits.includes(layer) ?? false);
};
/** Osuuko joukko rakennuksiin. Hävittäjä, sukellusvene ja miinalaiva eivät osu. */
export const canHitBuildings = (k: UnitKind): boolean => ((STATS[k].shore ?? STATS[k].weapon)?.building ?? 0) > 0;
/** Räjähtäviä ammuksia ampuvat yksiköt voivat ampua suoraan maapisteeseen (G-käsky). Jousiampujat ja velhot eivät. */
export const canAttackGround = (k: UnitKind): boolean => GROUND_SPLASH[k] !== undefined;
/** Kaatavatko joukon räjähdykset puita (katapultti ja pommittaja), sama sääntö kuin simulaatiossa. */
export const fellsTrees = (k: UnitKind): boolean => STATS[k].weapon?.fells === true;
/** Yltääkö tornin ase pisteeseen: kantama mitataan rakennuksen keskeltä, kuten simulaatiossa. */
export function towerReaches(b: Pick<BuildingView, 'kind' | 'x' | 'y' | 'size'>, at: Vec): boolean {
  const w = TOWERS[b.kind];
  return !!w && Math.hypot(at.x - (b.x + b.size / 2), at.y - (b.y + b.size / 2)) <= w.range;
}
/** Maahan ampuvien valittujen suurin räjähdyssäde (G-tähtäyksen ympyrä), tai null, jos valituissa ei ole niitä. */
export function groundAimSplash(units: readonly Pick<OwnView, 'kind' | 'thrall'>[]): number | null {
  const ground = units.filter((u) => canAttackGround(u.kind) && !u.thrall);
  return ground.length ? Math.max(...ground.map((u) => GROUND_SPLASH[u.kind]!)) : null;
}
/** Maahan ampuvien valittujen suurin räjähdyssäde, tai null, jos mukana on tavallisia taistelujoukkoja tai ei ketään aseellista. */
export function groundSplashOf(units: readonly Pick<OwnView, 'kind'>[]): number | null {
  const armed = units.filter((u) => hasMainGun(u.kind));
  if (!armed.length || !armed.every((u) => canAttackGround(u.kind))) return null;
  return Math.max(...armed.map((u) => GROUND_SPLASH[u.kind]!));
}
/** Vapaata viestinviejää voi ohjata normaalisti, mutta käskymatkalla tai noudossa olevaa ei. Hallittu vihollisen viestinviejä tottelee.
 *  Omaa viestikyyhkyä ei valita eikä liikutella: se vie käskyjä kodistaan.
 *  Kuljetuksen kyydissä olevaa ei voi valita: se on kuljetuksen sisällä, ja käskyt annetaan kuljetukselle. Luuranko tottelee vain manaajaansa. */
export const isCommandable = (u: { kind: UnitKind; thrall?: unknown; busy?: boolean; aboard?: number; raised?: unknown }): boolean =>
  !u.aboard && !u.raised && (u.kind !== 'messenger' || !!u.thrall || !u.busy) && (u.kind !== 'pigeon' || !!u.thrall);
/** Kotona vapaana oleva viestikyyhky, jonka voi lähettää viemään käskyä. Yöllä se odottaa kotona aamua. */
export const freePigeon = (own: readonly OwnView[]): OwnView | null => own.find((u) => u.kind === 'pigeon' && u.live && !!u.aboard && !u.busy && !u.thrall) ?? null;
/** Aamua kotona odottava viestikyyhky: mine = sen käskyn saavat vain valitut kaukaiset joukot, joten uusi käsky voi korvata sen. */
export function waitingPigeon(own: readonly OwnView[], far: ReadonlySet<number>): { mine: boolean } | null {
  const waits = own.filter((u) => u.kind === 'pigeon' && !u.thrall && u.dawnFor);
  return waits.length ? { mine: waits.some((u) => u.dawnFor!.every((id) => far.has(id))) } : null;
}
/** Kyyhkyn kytkin valituille: näkyy, kun jokin on kaukana ja kyyhky on vapaana tai odottaa aamua. usable = seuraavan käskyn voi lähettää sillä,
 *  waits = kotona odottava käsky on juuri valituille (mine) tai muille (other). null = kytkintä ei näytetä. */
export interface PigeonSwitch { usable: boolean; free: boolean; waits: 'mine' | 'other' | null }
export function pigeonSwitch(own: readonly OwnView[], units: readonly OwnView[]): PigeonSwitch | null {
  const far = new Set(units.filter((u) => !u.live).map((u) => u.id)), free = freePigeon(own) !== null, waiting = waitingPigeon(own, far);
  if (far.size === 0 || (!free && !waiting)) return null;
  return { usable: free || waiting!.mine, free, waits: waiting ? (waiting.mine ? 'mine' : 'other') : null };
}
/** Viestikyyhkylle valitut käskyt: aamua odottavan käskyn saajille lähtee sama kyyhky uudella käskyllä, ja kaukaisia joukkoja koskeva käsky lähtee vapaalla kyyhkyllä niin kauan kuin niitä riittää, muut tavalliseen tapaan.
 *  Tilannekysely ei lähde kyyhkyllä, koska se ei tuo tietoja takaisin. */
export function byPigeon(specs: readonly CommandSpec[], own: readonly OwnView[]): CommandSpec[] {
  const far = new Set(own.filter((u) => !u.live).map((u) => u.id));
  let free = own.filter((u) => freePigeon([u])).length;
  return specs.map((s) => {
    const query = s.kind === 'none' && !s.then?.length && [s.stance, s.hold, s.returnHome, s.repeat, s.burrow, s.shieldWall, s.land, s.trap, s.trapAll, s.autocast, s.looks].every((v) => v === undefined);
    const to = new Set(s.unitIds.filter((id) => far.has(id)));
    if (query || to.size === 0) return s;
    return waitingPigeon(own, to)?.mine || free-- > 0 ? { ...s, pigeon: true } : s;
  });
}
/** Omat joukot ilman hallittuja. */
export const ownOnly = (own: readonly OwnView[]): OwnView[] => own.filter((u) => !u.thrall);

// ---- Valinta ----
export interface ScreenUnit { id: number; kind: UnitKind; sx: number; sy: number; fy?: number; thrall?: boolean; busy?: boolean; aboard?: number; raised?: boolean }
export interface Box { x0: number; y0: number; x1: number; y1: number }

/** Lähin kohde säteen sisällä, tai null. tall = montako pikseliä korkea hahmo jatkuu keskikohdasta ylös ja alas. */
/**
 * Lähin säteen sisällä. tall = korkean hahmon osuma-alue ylös ja alas, fy = jalkojen kohta ruudulla.
 * Lähekkäin seisovista edessä piirretty (jalat alempana) voittaa, jos klikkaus on selvästi sen kohdalla:
 * muuten takana olevan keskikohta voi olla lähempänä, vaikka kursori on edessä seisovan päällä.
 */
export function pickNearest<U extends { sx: number; sy: number; tall?: number; fy?: number }>(units: readonly U[], sx: number, sy: number, radius: number): U | null {
  let best: U | null = null;
  let bestD = radius * radius;
  const near = (radius * 0.75) ** 2;
  let front: U | null = null;
  for (const u of units) {
    const d = (u.sx - sx) ** 2 + Math.max(0, Math.abs(u.sy - sy) - (u.tall ?? 0)) ** 2;
    if (d <= bestD) { best = u; bestD = d; }
    if (u.fy !== undefined && d <= near && (front === null || u.fy > front.fy!)) front = u;
  }
  return front && best && best.fy !== undefined && front.fy! > best.fy ? front : best;
}

/** Laatikon sisällä olevat. Kuningas tulee mukaan vain, jos muita ei ole, jottei häntä lähetetä rintamalle vahingossa.
 *  Minikomentaja valitaan kuten sotilaat. Työläiset jäävät pois, jos mukana on sotilaita tai minikomentaja, jotta työ ei
 *  keskeydy vahingossa. Ilman sotilaita työläiset valitaan ilman scouteja, jotka odottelevat usein samassa paikassa.
 *  Hallitut valitaan laatikolla vain, jos omia ei osunut. */
export function pickBox(units: readonly ScreenUnit[], box: Box): number[] {
  const x0 = Math.min(box.x0, box.x1), x1 = Math.max(box.x0, box.x1);
  const y0 = Math.min(box.y0, box.y1), y1 = Math.max(box.y0, box.y1);
  const all = units.filter((u) => isCommandable(u) && u.sx >= x0 && u.sx <= x1 && u.sy >= y0 && u.sy <= y1), mine = all.filter((u) => !u.thrall);
  const inside = mine.length ? mine : all;
  const soldiers = inside.some((u) => isSoldier(u.kind) || u.kind === 'minicommander');
  const workers = !soldiers && inside.some((u) => u.kind === 'worker');
  const troops = inside.filter((u) => (workers ? u.kind === 'worker' : u.kind !== 'commander' && u.kind !== 'worker' && (!soldiers || u.kind !== 'messenger')));
  return (troops.length ? troops : inside).map((u) => u.id);
}

/**
 * Uusi valinta, kun osuttiin joukkoihin `hit`.
 * Ilman Shiftiä korvaa. Shiftin kanssa lisää, tai poistaa, jos kaikki osutut olivat jo valittuina.
 */
export function applySelection(current: ReadonlySet<number>, hit: readonly number[], shift: boolean): Set<number> {
  if (!shift) return new Set(hit);
  const next = new Set(current);
  const remove = hit.length > 0 && hit.every((id) => current.has(id));
  for (const id of hit) {
    if (remove) next.delete(id);
    else next.add(id);
  }
  return next;
}

export const sameSet = (a: ReadonlySet<number>, b: ReadonlySet<number>): boolean => a.size === b.size && [...a].every((id) => b.has(id));

/** Kaikki tiedetyt omat sotilaat, myös kaukaiset. Komentajat ja hallitut jäävät pois. */
export const allSoldiers = (own: readonly OwnView[]): number[] => own.filter((u) => isSoldier(u.kind) && !u.thrall).map((u) => u.id);

/** Yhteydessä olevat, joilla ei ole tehtävää. */
export const idleUnits = (own: readonly OwnView[], kind: 'scout' | 'worker'): OwnView[] =>
  own.filter((u) => u.kind === kind && !u.thrall && u.live && u.state === 'idle' && u.job === null && !u.followId).sort((a, b) => a.id - b.id);

/** Seuraava joutilas nykyisen valinnan jälkeen. */
export function nextIdle(own: readonly OwnView[], kind: 'scout' | 'worker', selected: ReadonlySet<number>): OwnView | null {
  const idle = idleUnits(own, kind);
  if (!idle.length) return null;
  const at = idle.findIndex((u) => selected.has(u.id));
  return idle[(at + 1) % idle.length] ?? null;
}

/** Seuraava komentaja nykyisen valinnan jälkeen: kuningas ensin, sitten minikomentajat. */
export function nextLeader(own: readonly OwnView[], selected: ReadonlySet<number>): OwnView | null {
  const all = own.filter((u) => isLeader(u.kind)).sort((a, b) => Number(b.kind === 'commander') - Number(a.kind === 'commander') || a.id - b.id);
  return all[(all.findIndex((u) => selected.has(u.id)) + 1) % Math.max(1, all.length)] ?? null;
}
/** Komentaja, jonka luota lähetti lähtee: lähin tiedetystä paikasta. */
export function nearestLeader(own: readonly OwnView[], to: Vec): OwnView | null {
  const d = (u: OwnView): number => Math.hypot(u.x - to.x, u.y - to.y);
  return own.filter((u) => isLeader(u.kind)).sort((a, b) => d(a) - d(b))[0] ?? null;
}

// ---- Käskyt ----
/** Käskyt, joilla on paikka. Nämä voi panna jonoon. Rakennuksen at on vasen yläruutu, ja tiles on koko muurilinja. */
export type StepIntent =
  | { type: 'move' | 'fight'; at: Vec; line?: Vec[]; areaRadius?: number }
  | { type: 'patrol'; at: Vec }                                           // partioi: edestakaisin, Shiftillä useamman pisteen kierros
  | { type: 'attack'; at: Vec; targetId?: number; own?: 'own' | 'ally'; ground?: boolean; line?: Vec[]; areaRadius?: number } // own = targetId on oma tai liittolaisen
  | { type: 'gather'; at: Vec; what: Resource; areaRadius?: number }
  | { type: 'build'; building: BuildingKind; at: Vec; tiles?: Vec[] }
  | { type: 'assist' | 'repair'; buildingId?: number; targetId?: number; at: Vec; areaRadius?: number }
  | { type: 'cast'; spell: SpellKind; targetId?: number; casterId: number; mana: number; at: Vec } // at = kohteen paikka nyt
  | { type: 'follow'; targetId: number; targetKind: UnitKind; ally?: boolean; at: Vec }
  | { type: 'board'; targetId: number; targetKind: UnitKind; at: Vec } // nouse oman kuljetuksen kyytiin, at = kuljetuksen paikka nyt
  | { type: 'unload'; at: Vec }                                          // kuljetus menee paikkaan ja laskee kyydissä olevat maahan
  | { type: 'mine'; at: Vec; tiles: Vec[] };                              // miinalaiva laskee miinat paikkoihin järjestyksessä
/** Käskyt, jotka vaikuttavat heti ja koko jonoon. */
export type Intent =
  | { type: 'stop' }
  | { type: 'query' }
  | { type: 'stance'; stance: Stance }
  | { type: 'hold'; on: boolean }
  | { type: 'returnHome'; on: boolean }
  | { type: 'repeat'; on: boolean }
  | { type: 'burrow'; on: boolean }
  | { type: 'shieldWall'; on: boolean }
  | { type: 'land'; on: boolean }
  | { type: 'trap' | 'trapAll'; on: boolean } // ruutikärryn ansa, ja laukaisevatko sen myös viestinviejät ja tiedustelijat
  | { type: 'looks'; looks: UnitKind }
  | { type: 'autocast'; spell: AutoSpell; on: boolean };

export function clampToMap(p: Vec, mapSize = MAP_SIZE): Vec {
  const c = (v: number): number => Math.min(mapSize - 0.5, Math.max(0.5, v));
  return { x: c(p.x), y: c(p.y) };
}

/** Joukot, joita käsky koskee. Aseettomia ei lähetetä hyökkäämään, hallittu ei tee töitä hallitsijalle, ja tilannetta kysytään vain kaukaisilta. */
/** type 'ground' = maapisteeseen ampuvat (G). */
export function recipients(units: readonly OwnView[], type: Intent['type'] | StepIntent['type'] | 'ground', building: BuildingKind = 'main'): OwnView[] {
  if (type === 'build' && !units.some((u) => canStart(u.kind, building) && !u.thrall)) return [];
  const main = type === 'attack' && units.some((u) => hasMainGun(u.kind) && isCommandable(u));
  return units.filter((u) => {
    if (!isCommandable(u)) return false;
    if (type === 'gather') return u.kind === 'worker' && !u.thrall;
    if (type === 'build' || type === 'assist' || type === 'repair') return isBuilder(u.kind) && !u.thrall; // kuningas auttaa työläisen aloittamaa
    if (type === 'attack') return hasMainGun(u.kind) || (isArmed(u.kind) && !main); // hauras kuljetuslaiva hyökkää vain ilman muita aseistettuja
    if (type === 'stance' || type === 'hold') return isArmed(u.kind);
    if (type === 'ground') return canAttackGround(u.kind);
    if (type === 'fight') return true; // scoutit ja työläiset kulkevat mukana
    if (type === 'query') return !u.live;
    if (type === 'burrow') return u.kind === 'mole';
    if (type === 'shieldWall') return u.kind === 'shieldBearer';
    if (type === 'land') return u.kind === 'griffinRider';
    if (type === 'trap' || type === 'trapAll') return u.kind === 'powderCart';
    if (type === 'mine') return u.kind === 'minelayer' && !u.thrall;
    if (type === 'cast') return isCaster(u.kind);
    if (type === 'autocast') return u.kind === 'sorcerer' && !u.thrall; // oppilaalla ei ole automaattitilaa
    if (type === 'board') return canBoard(u.kind) && !u.thrall;
    if (type === 'unload') return isCarrier(u.kind) && !u.thrall;
    if (type === 'looks') return u.kind === 'decoy' && u.live; // ulkoasun vaihto vaatii yhteyden
    return true;
  });
}

/** Voiko oman tai liittolaisen joukon tuhota A-käskyllä: ei kuningasta, kuningasta kuljettavaa eikä piilossa olevaa (maan alla, sukelluksissa, kyydissä). */
export function razeableUnit(u: OwnView | AllyView, own: readonly Pick<OwnView, 'id' | 'kind'>[]): boolean {
  if (u.kind === 'commander' || u.burrowed || u.submerged) return false;
  if ('king' in u && u.king) return false;
  return !('live' in u) || (!u.lost && !u.aboard && !(u.cargo ?? []).some((id) => own.find((o) => o.id === id)?.kind === 'commander'));
}
/** Voiko oman tai liittolaisen rakennuksen tuhota: ei omistajansa viimeistä valmista päärakennusta. all = saman puolen omat tai liittolaisten rakennukset. */
export function razeableBuilding(b: BuildingView | AllyBuildingView, all: readonly (BuildingView | AllyBuildingView)[]): boolean {
  const color = (o: BuildingView | AllyBuildingView): number | undefined => ('color' in o ? o.color : undefined); // erottaa liittolaiset toisistaan
  return b.progress < 1 || !isMain(b.kind) || all.some((o) => o.id !== b.id && o.progress >= 1 && isMain(o.kind) && color(o) === color(b));
}

/** Rakentaa heti vaikuttavan käskyn valituille, tai null, jos käsky ei koske ketään. Muut käskyt: queue.ts. */
export function buildCommand(units: readonly OwnView[], intent: Intent): CommandSpec | null {
  const unitIds = recipients(units, intent.type).map((u) => u.id);
  if (!unitIds.length) return null;
  const spec = { unitIds, points: [] };
  switch (intent.type) {
    case 'stop': return { ...spec, kind: 'stop' };
    case 'query': return { ...spec, kind: 'none' };
    case 'stance': return { ...spec, kind: 'none', stance: intent.stance };
    case 'hold': return { ...spec, kind: 'none', hold: intent.on };
    case 'returnHome': return { ...spec, kind: 'none', returnHome: intent.on };
    case 'repeat': return { ...spec, kind: 'none', repeat: intent.on };
    case 'burrow': return { ...spec, kind: 'none', burrow: intent.on };
    case 'shieldWall': return { ...spec, kind: 'none', shieldWall: intent.on };
    case 'land': return { ...spec, kind: 'none', land: intent.on };
    case 'trap': return { ...spec, kind: 'none', trap: intent.on };
    case 'trapAll': return { ...spec, kind: 'none', trapAll: intent.on };
    case 'looks': return { ...spec, kind: 'none', looks: intent.looks };
    case 'autocast': return { ...spec, kind: 'none', autocast: { spell: intent.spell, on: intent.on } };
  }
}

/** Valittu nappi uuden painalluksen jälkeen: sama nappi peruu valinnan, mutta Shift pohjassa (keep) jatkaa jonoa. */
export const pressed = <T>(current: T | null, button: T, keep: boolean): T | null => (current === button && !keep ? null : button);

// ---- Kuljetukset ----
/** Kuljetuksen kuorma: käytetyt ja kaikki paikat sekä kyydissä olevat lajeittain (KIND_ORDER-järjestyksessä). */
export interface Load { used: number; slots: number; kinds: { kind: UnitKind; count: number }[] }
export function loadOf(carrier: Pick<OwnView, 'kind' | 'cargo'>, own: readonly Pick<OwnView, 'id' | 'kind'>[]): Load {
  const byId = new Map(own.map((u) => [u.id, u]));
  const riders = (carrier.cargo ?? []).map((id) => byId.get(id)).filter((u) => u !== undefined);
  return {
    used: riders.reduce((n, u) => n + cargoSize(u.kind), 0),
    slots: TRANSPORT_SLOTS[carrier.kind] ?? 0,
    kinds: KIND_ORDER.map((kind) => ({ kind, count: riders.filter((u) => u.kind === kind).length })).filter((k) => k.count > 0),
  };
}
/** Paljonko valituista nousijoista mahtuu kyytiin: tarvittavat paikat ja vapaat paikat. */
export function boardingRoom(units: readonly OwnView[], carrier: Pick<OwnView, 'id' | 'kind' | 'cargo'>, own: readonly Pick<OwnView, 'id' | 'kind'>[]): { need: number; free: number } {
  const load = loadOf(carrier, own);
  const need = recipients(units, 'board').filter((u) => u.id !== carrier.id).reduce((n, u) => n + cargoSize(u.kind), 0);
  return { need, free: load.slots - load.used };
}
/**
 * Tarkoittaako tavallinen käskyklikkaus omaan joukkoon kyytiin nousua: kohde on oma kuljetus (ei hallittu eikä liittolaisen),
 * ja valituista ainakin yksi muu kuin kuljetus itse voi nousta kyytiin. Muuten klikkaus on seuraamiskäsky.
 */
export function boardsOnClick(units: readonly OwnView[], target: Pick<OwnView, 'id' | 'kind' | 'thrall'> & { ally?: boolean }): boolean {
  if (target.ally || target.thrall || !isCarrier(target.kind)) return false;
  return recipients(units, 'board').some((u) => u.id !== target.id);
}
/** Ryhmän tai muun listan joukot valittaviksi: kyydissä olevan tilalle tulee sen kuljetus (kerran). */
export function selectableIds(own: readonly Pick<OwnView, 'id' | 'aboard'>[], ids: readonly number[]): number[] {
  const byId = new Map(own.map((u) => [u.id, u]));
  const out: number[] = [];
  for (const id of ids) {
    const u = byId.get(id);
    if (!u) continue;
    const pick = u.aboard && byId.has(u.aboard) ? u.aboard : u.aboard ? 0 : id;
    if (pick && !out.includes(pick)) out.push(pick);
  }
  return out;
}

// ---- Reitin esikatselu ----
/** Valittujen laivojen pisin maatykin kantama, 0 = kenelläkään ei ole maatykkiä. */
export const shoreReach = (units: readonly Pick<OwnView, 'kind'>[]): number => Math.max(0, ...units.map((u) => STATS[u.kind].shore?.range ?? 0));
/** Päättyykö kartasta laskettu reitti selvästi muualle kuin pyydettiin. Hyökkäykselle riittää, että alueelle pääsee. reach = valittujen kauimmas maalle ampuva ase (shoreReach). */
export function routeMisses(path: readonly Vec[], to: Vec, type: StepIntent['type'], reach = 0): boolean {
  const end = path[path.length - 1];
  return !end || Math.hypot(end.x - to.x, end.y - to.y) > (type === 'attack' ? Math.max(ATTACK_AREA_RADIUS, reach) : type === 'cast' ? ATTACK_AREA_RADIUS : type === 'move' || type === 'fight' || type === 'patrol' ? 2.5 : 4);
}

// ---- Valinnan yhteenveto paneelia varten ----
/** Vielä vahvistamattomat pyynnöt: mitä kaukaisen joukon tilaksi on käsketty. */
export interface Requested { stance?: Stance; hold?: boolean; returnHome?: boolean; repeat?: boolean; burrow?: boolean; autocast?: Partial<AutoCast>; shieldWall?: boolean; land?: boolean; trap?: boolean; trapAll?: boolean }
export type Tally = 'all' | 'some' | 'none';
export interface Switch { count: number; of: number; tally: Tally; onWayOn: number; onWayOff: number }
/** Mitä joukko tekee pelaajalle näytettynä: työ ja seuranta kertovat enemmän kuin liikkuminen. */
export type Activity = UnitState | 'gold' | 'wood' | 'build' | 'repair' | 'follow';
export const activity = (u: Pick<OwnView, 'state' | 'job'> & { followId?: number | null }): Activity =>
  u.state === 'fighting' || u.state === 'blocked' ? u.state : u.job ?? (u.followId ? 'follow' : u.state);
export interface Summary {
  total: number;
  thralls: OwnView[]; // hallitut eivät ole mukana lajien laskureissa
  kinds: { kind: UnitKind; units: OwnView[] }[];
  hp: number; maxHp: number;
  live: number; known: number; missing: number; awaiting: number;
  states: { state: Activity; count: number }[];
  armed: number;
  stance: Record<Stance, { count: number; tally: Tally; onWay: number }>;
  /** Tulitilanapin näyttämä tila: kaikkien yhteinen tai 'mixed'. Matkalla oleva pyyntö lasketaan jo uudeksi tilaksi. */
  fireState: Stance | 'mixed' | null;
  hold: Switch;   // paikan pitäminen (BAR Hold position)
  returnHome: Switch;
  repeat: Switch;  // käskyjonon toisto
  burrow: Switch; // vain M.O.L.E:t
  shieldWall: Switch; // vain kilpimiehet
  land: Switch;   // vain griippiratsastajat: maassa
  trap: Switch; trapAll: Switch; // vain ruutikärryt
}

/** Tulitilat napin palkin järjestyksessä vasemmalta: punainen, keltainen, vihreä. Nappi kiertää tässä järjestyksessä. */
export const STANCES: readonly Stance[] = ['dontAttack', 'whenAttacked', 'fireAtWill'];
export const KIND_ORDER: readonly UnitKind[] = ['commander', 'minicommander', 'swordsman', 'shieldBearer', 'spearman', 'archer', 'cavalry', 'centaur', 'catapult', 'powderCart',
  'giant', 'skeleton', 'skeletonArcher', 'skeletonRider', 'griffinRider', 'flyingWagon', 'fighter', 'bomber', 'airTransport', 'flagship', 'battleship', 'antiAirShip', 'fighterShip', 'fireShip', 'submarine', 'minelayer', 'transportShip', 'mole', 'spy', 'sorcerer', 'weatherMage', 'necromancer', 'apprentice', 'decoy', 'scout', 'messenger', 'pigeon', 'worker'];
const STATE_ORDER: readonly Activity[] = ['fighting', 'blocked', 'build', 'repair', 'gold', 'wood', 'follow', 'moving', 'idle'];
const tally = (n: number, of: number): Tally => (n === 0 ? 'none' : n === of ? 'all' : 'some');

export function summarize(units: readonly OwnView[], requested: ReadonlyMap<number, Requested> = new Map()): Summary {
  const armed = units.filter((u) => isArmed(u.kind));
  const req = armed.map((u) => requested.get(u.id));
  const stanceOf = (s: Stance): Summary['stance'][Stance] => {
    const count = armed.filter((u) => u.stance === s).length;
    return { count, tally: tally(count, armed.length), onWay: req.filter((r) => r?.stance === s).length };
  };
  const toggle = (of: readonly OwnView[], key: 'hold' | 'returnHome' | 'repeat' | 'burrow' | 'shieldWall' | 'land' | 'trap' | 'trapAll'): Switch => {
    const count = of.filter((u) => u[key === 'burrow' ? 'burrowed' : key === 'land' ? 'landed' : key]).length;
    // Toiston matkalla oleva muutos voi tulla myös pelin näkymästä (pendingRepeat).
    const asked = of.map((u) => requested.get(u.id)?.[key] ?? (key === 'repeat' ? u.pendingRepeat : undefined));
    return {
      count, of: of.length, tally: tally(count, of.length),
      onWayOn: asked.filter((v) => v === true).length, onWayOff: asked.filter((v) => v === false).length,
    };
  };
  return {
    total: units.length,
    thralls: units.filter((u) => u.thrall),
    kinds: KIND_ORDER.map((kind) => ({ kind, units: units.filter((u) => u.kind === kind && !u.thrall) })).filter((k) => k.units.length),
    hp: units.reduce((n, u) => n + u.hp, 0),
    maxHp: units.reduce((n, u) => n + u.maxHp, 0),
    live: units.filter((u) => u.live).length,
    known: units.filter((u) => !u.live && !u.missing).length,
    missing: units.filter((u) => !u.live && u.missing).length,
    awaiting: units.filter((u) => u.awaiting).length,
    states: STATE_ORDER.map((state) => ({ state, count: units.filter((u) => activity(u) === state).length })).filter((s) => s.count),
    armed: armed.length,
    stance: { fireAtWill: stanceOf('fireAtWill'), whenAttacked: stanceOf('whenAttacked'), dontAttack: stanceOf('dontAttack') },
    fireState: fireStateOf(armed, requested),
    hold: toggle(armed, 'hold'),
    returnHome: toggle(units, 'returnHome'),
    repeat: toggle(units, 'repeat'),
    burrow: toggle(units.filter((u) => u.kind === 'mole'), 'burrow'),
    shieldWall: toggle(units.filter((u) => u.kind === 'shieldBearer'), 'shieldWall'),
    land: toggle(units.filter((u) => u.kind === 'griffinRider'), 'land'),
    trap: toggle(units.filter((u) => u.kind === 'powderCart'), 'trap'),
    trapAll: toggle(units.filter((u) => u.kind === 'powderCart'), 'trapAll'),
  };
}

/** Valittujen aseistettujen yhteinen tulitila (matkalla oleva pyyntö huomioiden), 'mixed' tai null, jos aseistettuja ei ole. */
export function fireStateOf(units: readonly OwnView[], requested: ReadonlyMap<number, Requested>): Stance | 'mixed' | null {
  const armed = units.filter((u) => isArmed(u.kind));
  if (!armed.length) return null;
  const first = requested.get(armed[0]!.id)?.stance ?? armed[0]!.stance;
  return armed.every((u) => (requested.get(u.id)?.stance ?? u.stance) === first) ? first : 'mixed';
}
/** Tulitilanapin seuraava tila (BAR): step 1 = eteenpäin (vasen klikkaus, L), -1 = taaksepäin (oikea klikkaus, Shift+L).
 *  Sekavalinnassa lähtökohtana on ensimmäisen aseistetun tila. */
export function nextStance(units: readonly OwnView[], requested: ReadonlyMap<number, Requested>, step: 1 | -1 = 1): Stance | null {
  const armed = units.filter((u) => isArmed(u.kind));
  if (!armed.length) return null;
  const from = requested.get(armed[0]!.id)?.stance ?? armed[0]!.stance;
  const i = STANCES.indexOf(from);
  return STANCES[(i + step + STANCES.length) % STANCES.length]!;
}
/** Paikan pitäminen: pois vain, jos se on (tai on menossa) päälle kaikilla aseistetuilla. */
export function nextHold(units: readonly OwnView[], requested: ReadonlyMap<number, Requested>): boolean {
  return !units.filter((u) => isArmed(u.kind)).every((u) => requested.get(u.id)?.hold ?? u.hold);
}
export function nextReturnHome(units: readonly OwnView[], requested: ReadonlyMap<number, Requested>): boolean {
  return !units.every((u) => requested.get(u.id)?.returnHome ?? u.returnHome);
}
/** Käskyjonon toisto: pois vain, jos se on (tai on menossa) päälle kaikilla. */
export function nextRepeat(units: readonly OwnView[], requested: ReadonlyMap<number, Requested>): boolean {
  return !units.every((u) => requested.get(u.id)?.repeat ?? u.pendingRepeat ?? u.repeat);
}
/** Valittujen velhojen automaattiloitsu: tila ja matkalla olevat muutokset. null = valituissa ei ole omaa velhoa. */
export function autocastOf(units: readonly OwnView[], requested: ReadonlyMap<number, Requested>, spell: AutoSpell): Switch | null {
  const all = recipients(units, 'autocast');
  if (!all.length) return null;
  const count = all.filter((u) => u.autocast?.[spell]).length, asked = all.map((u) => requested.get(u.id)?.autocast?.[spell]);
  return { count, of: all.length, tally: tally(count, all.length), onWayOn: asked.filter((v) => v === true).length, onWayOff: asked.filter((v) => v === false).length };
}
/** Pois vain, jos tila on (tai on menossa) päälle kaikilla velhoilla: sekavalinnassa se kytkeytyy kaikille päälle. */
export function nextAutocast(units: readonly OwnView[], requested: ReadonlyMap<number, Requested>, spell: AutoSpell): boolean {
  return !recipients(units, 'autocast').every((u) => requested.get(u.id)?.autocast?.[spell] ?? u.autocast?.[spell] ?? false);
}
/** Kaivautuminen: kaikki nousevat vasta, kun kaikki ovat maan alla. */
export function nextBurrow(units: readonly OwnView[], requested: ReadonlyMap<number, Requested>): boolean {
  return !units.filter((u) => u.kind === 'mole').every((u) => requested.get(u.id)?.burrow ?? u.burrowed);
}
/** Kilpimuuri: alas vasta, kun se on (tai on menossa) ylhäällä kaikilla kilpimiehillä. */
export function nextShieldWall(units: readonly OwnView[], requested: ReadonlyMap<number, Requested>): boolean {
  return !units.filter((u) => u.kind === 'shieldBearer').every((u) => requested.get(u.id)?.shieldWall ?? !!u.shieldWall);
}
/** Laskeutuminen: kaikki nousevat vasta, kun kaikki griippiratsastajat ovat maassa. */
export function nextLand(units: readonly OwnView[], requested: ReadonlyMap<number, Requested>): boolean {
  return !units.filter((u) => u.kind === 'griffinRider').every((u) => requested.get(u.id)?.land ?? !!u.landed);
}
/** Ruutikärryn asetus: pois vain, jos se on (tai on menossa) päälle kaikilla kärryillä. */
export function nextTrap(units: readonly OwnView[], requested: ReadonlyMap<number, Requested>, key: 'trap' | 'trapAll'): boolean {
  return !units.filter((u) => u.kind === 'powderCart').every((u) => requested.get(u.id)?.[key] ?? !!u[key]);
}

/** Kirjaa kaukaisille lähetetyn tilan muutoksen. */
export function noteRequest(requested: Map<number, Requested>, own: readonly OwnView[], spec: CommandSpec): void {
  if (spec.stance === undefined && spec.hold === undefined && spec.returnHome === undefined && spec.repeat === undefined && spec.burrow === undefined && !spec.autocast && spec.shieldWall === undefined && spec.land === undefined && spec.trap === undefined && spec.trapAll === undefined) return;
  for (const u of own) {
    if (u.live || !spec.unitIds.includes(u.id)) continue;
    const r: Requested = { ...requested.get(u.id) };
    if (spec.stance !== undefined) r.stance = spec.stance;
    if (spec.hold !== undefined) r.hold = spec.hold;
    if (spec.returnHome !== undefined) r.returnHome = spec.returnHome;
    if (spec.repeat !== undefined) r.repeat = spec.repeat;
    if (spec.burrow !== undefined) r.burrow = spec.burrow;
    if (spec.autocast) r.autocast = { ...r.autocast, [spec.autocast.spell]: spec.autocast.on };
    if (spec.shieldWall !== undefined) r.shieldWall = spec.shieldWall;
    if (spec.land !== undefined) r.land = spec.land;
    if (spec.trap !== undefined) r.trap = spec.trap;
    if (spec.trapAll !== undefined) r.trapAll = spec.trapAll;
    requested.set(u.id, r);
  }
}

/** Poistaa pyynnöt, joihin on tullut vahvistus tai joiden joukkoa ei enää ole. */
export function pruneRequests(requested: Map<number, Requested>, own: readonly OwnView[]): void {
  if (!requested.size) return;
  const units = new Map(own.map((u) => [u.id, u]));
  for (const [id, r] of requested) {
    const u = units.get(id);
    if (!u?.awaiting) { requested.delete(id); continue; }
    // Muu käsky voi olla vielä matkalla, vaikka tämä muutos on jo vahvistettu.
    if (r.stance === u.stance) delete r.stance;
    if (r.hold === u.hold) delete r.hold;
    if (r.returnHome === u.returnHome) delete r.returnHome;
    if (r.repeat === u.repeat) delete r.repeat;
    if (r.burrow === u.burrowed) delete r.burrow;
    if (r.autocast) {
      const left = Object.entries(r.autocast).filter(([s, on]) => u.autocast?.[s as AutoSpell] !== on);
      if (left.length) r.autocast = Object.fromEntries(left); else delete r.autocast;
    }
    if (r.shieldWall === !!u.shieldWall) delete r.shieldWall;
    if (r.land === !!u.landed) delete r.land;
    if (r.trap === !!u.trap) delete r.trap;
    if (r.trapAll === !!u.trapAll) delete r.trapAll;
    if (!Object.keys(r).length) requested.delete(id);
  }
}

// ---- Aika ----
/** Montako askelta tällä ruudunpäivityksellä ajetaan. Pitkä tauko (välilehden vaihto) ei kasaudu. */
export function advance(acc: number, dtSeconds: number, speed: number, maxDt = 0.25): { steps: number; acc: number } {
  const total = acc + Math.min(Math.max(dtSeconds, 0), maxDt) * TPS * speed;
  const steps = Math.floor(total + 1e-9);
  return { steps, acc: Math.max(0, total - steps) };
}

export function formatTime(tick: number): string {
  const s = Math.floor(tick / TPS);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// Ei helposti sekoittuvia merkkejä (0/o, 1/l/i).
const SEED_CHARS = 'abcdefghjkmnpqrstuvwxyz23456789';
export function randomSeed(random: () => number = Math.random): string {
  let s = '';
  for (let i = 0; i < 7; i++) s += SEED_CHARS[Math.floor(random() * SEED_CHARS.length)];
  return s;
}

// Yksi askel totuutta ja sen jälkeen jokaisen pelaajan tiedon päivitys.
import { continueAreaCombat, continueAreaWork } from './area';
import { freezeBelief, hearCourier, knownFoodUsed, linkAllies, noteCourierDeparted, observeOwn, pigeonLeaves, planningMap, readLetter, say, seeWorld, syncHoldings, transferEstate } from './belief';
import { stepAutocast } from './autocast';
import { autoRepair } from './autorepair';
import { isDamaged, isMachineDamaged, removeDestroyed, stepConstruction, stepMachineRepair, stepTraining } from './buildings';
import { stepDismantle } from './dismantle';
import { emptyChart } from './chart';
import { recordFallenSnowMarks, stepClimate, stepSnowMarks } from './climate';
import { fightStep, stepTowers } from './combat';
import { recordCorpses, skeletonStep, stepCorpses, witnessKings } from './corpses';
import { stepScript } from './enemy';
import { stepEnvoy } from './envoy';
import { GRIFFIN } from './data';
import { awaitsEarlier, chaseLeader, ferryHold, shuttleStep, startShuttle, unloadHold } from './ferry';
import { followUnitStep } from './follow';
import { griffinStep, stepGriffins } from './griffins';
import { castStep, release, stepMagic } from './magic';
import { cancelAllDispatches, chiefDispatchStep, courierStep, messengerMeetStep, stepErrands } from './messengers';
import { clearMinesOf, layStep, minedFor, stepMines } from './mines';
import { followOrder, halt, holdPost, lookAround, moveAll, stampBuildings, updateRowing } from './movement';
import { dropLetters, pigeonStep, settleIn, stepLetters } from './pigeons';
import { exitSpot } from './places';
import { promoteStep, stepPromotions } from './promote';
import { stepTraps, trapStep } from './powder';
import { clampToMap, makeOrder, nextStep, patrolRepair, receiveOrder, shipSlots, type Berth } from './orders';
import { updateRoutes } from './routes';
import type { Scenario } from './scenario';
import { drawSketch } from './scouts';
import { stunned } from './shield';
import { moleStep, stepSpies, stepTrails } from './special';
import { breakIce, updateDiving } from './naval';
import { boardStep, carryCargo, refetch, sinkCargo, unloadAll } from './transport';
import { T, TPS, idx, inMap, type CommandSpec, type RallyPoint, type Vec } from './types';
import { canHealPassively, isArmed, isShip, sketches } from './units';
import { stepShots } from './weapons';
import { stepWeather } from './weather';
import { canAssignMine, fleeStep, haulStep, mineAt, workStep, type Crews, type UnitCrews } from './workers';
import { addUnit, alliesOf, dist, matchOver, maxHpOf, resultFor, vec, type Building, type Courier, type Player, type Unit, type World } from './world';

const LOOK_EVERY = 4;
const SKETCH_EVERY = 5;
const HEAL_REST = 10 * TPS;           // näin kauan taistelun jälkeen elävä yksikkö alkaa parantua
const KING_HEAL = 2 / TPS;            // kuninkaan tasapainotettu parantumisvauhti (hp/askel)
const PASSIVE_HEAL_RATE = 0.01 / TPS; // muiden elävien yksiköiden passiivinen parantuminen: 1 % maxHP/s askeleessa

/** Palauttaa true, kun ottelu on ratkennut. Tuloksen kertoo resultFor. */
export function stepScenario(s: Scenario): boolean {
  const w = s.world;
  w.tick++;
  w.hits = []; w.fallen = []; w.changed = []; w.news = [];
  w.plans = 0;
  stepClimate(w);
  stepWeather(w);
  const units = w.units;
  const tick = w.tick;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    u.mx = u.x - u.px; u.my = u.y - u.py;
    u.px = u.x; u.py = u.y; u.vx = 0; u.vy = 0;
    if ((tick + u.id) % LOOK_EVERY === 0) lookAround(w, u);
  }
  if (!w.dev?.scriptOff) for (let i = 0; i < s.scripts.length; i++) stepScript(w, s.scripts[i]);

  const returned: { unit: Unit; courier: Courier }[] = [];
  stepGriffins(w);
  const crews: Crews = new Map();
  const unitCrews: UnitCrews = new Map();
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (u.dead) continue;
    if (u.kind === 'pigeon' && !u.thrall) {
      const courier = pigeonStep(w, u, (bird, c) => { const b = w.players[bird.owner].belief; return b !== null && pigeonLeaves(w, b, bird, c); });
      if (courier) returned.push({ unit: u, courier });
      continue;
    }
    if (u.aboard !== 0) {
      // Kyydissä ei liikuta eikä taistella. Komentaja ojentaa silti odottavat käskyt luokseen tulevalle lähetille.
      if (u.dispatches.length > 0 && !u.thrall) {
        chiefDispatchStep(w, u, (courier, d) => {
          const b = w.players[u.owner].belief;
          if (b) noteCourierDeparted(w, b, courier, d.order, d.targets);
        });
      }
      continue;
    }
    if (stunned(w, u)) continue; // kaikki jää odottamaan tainnutuksen loppua
    if (u.courier !== null && !u.thrall) {
      if (courierStep(w, u)) {
        returned.push({ unit: u, courier: u.courier });
        u.courier = null;
        u.sparedBy = null;
        halt(u);
        u.post = vec(u);
      }
      continue;
    }
    if (u.meetChiefId !== 0 && !u.thrall && messengerMeetStep(w, u)) continue;
    if (u.kind === 'mole' && moleStep(w, u)) continue;
    if (u.kind === 'griffinRider' && griffinStep(w, u)) continue;
    if (u.kind === 'powderCart' && trapStep(w, u)) continue;
    if (u.kind === 'worker' && !u.thrall && fleeStep(w, u)) continue;
    if (u.dispatches.length > 0 && !u.thrall) {
      if (chiefDispatchStep(w, u, (courier, d) => {
        const b = w.players[u.owner].belief;
        if (b) noteCourierDeparted(w, b, courier, d.order, d.targets);
      })) continue;
    }
    if (fightStep(w, u) || u.rooted) continue;
    if (u.raised) { skeletonStep(w, u, crews, unitCrews); continue; }
    if ((u.autocast.repair || u.build?.auto) && !u.thrall) autoRepair(w, u);
    if (u.current?.patrol) patrolRepair(w, u); // partioiva työläinen korjaa reitin varrelta
    if (u.current?.escort) chaseLeader(w, u); // lautan matkustajien seurattava voi vaihtaa saarta
    if (u.current?.mates) refetch(w, u); // kaukaisen lautan uusi käsky voi tulla vasta purun jälkeen
    if (u.current?.kind === 'cast') castStep(w, u);
    else if (u.current?.kind === 'board') boardStep(w, u);
    else if (u.current?.kind === 'promote') promoteStep(w, u);
    else if (u.current?.kind === 'deliver') haulStep(w, u);
    else if (u.current?.kind === 'mine') layStep(w, u);
    else if (u.current?.after !== undefined && awaitsEarlier(w, u)) { /* autolautta odottaa jonon aiempaa käskyä */ }
    else if (u.current?.riders && ferryHold(w, u)) { /* autolautta odottaa matkustajia noutorannassa */ }
    else if (u.active !== null) followOrder(w, u);
    else if (u.followId !== 0) followUnitStep(w, u, crews, unitCrews);
    else if (u.build !== null || u.gather !== null) { if (!workStep(w, u, crews, unitCrews)) holdPost(w, u); }
    else if (u.area !== null) {
      if (!(u.area.kind === 'attack' || u.area.kind === 'fight' ? continueAreaCombat(w, u) : continueAreaWork(w, u))) {
        u.area = null;
        u.stepDone = true;
      }
    }
    else if (u.shuttle) shuttleStep(w, u); // autolautta sukkuloi keräävien työläisten kuormia
    else {
      holdPost(w, u);
      if (u.loads && (tick + u.id) % TPS === 0) unloadHold(w, u); // sukkuloinnista jääneet kuormat puretaan varastosaaren rantaan
    }
    if (u.stepDone) {
      const unload = u.current?.kind === 'unload' ? u.current : null;
      const landed = unload ? unloadAll(w, u) : [];
      if (unload?.riders) u.ferry = null;
      // Autolautan purku, myös kyydissä olleiden uuteen kohteeseen (ferried): keräämään tulleiden lautta jää sukkulaksi.
      if (unload && (unload.riders || unload.ferried)) startShuttle(w, u, landed);
      nextStep(w, u);
      if (u.shuttle && u.active?.home) { u.active = null; halt(u); u.post = vec(u); } // sukkula ei palaa kotiin
    }
  }
  for (const p of w.players) stepErrands(w, p, (courier, e) => { if (p.belief) noteCourierDeparted(w, p.belief, courier, e.order, e.targets); });
  stepTowers(w);
  moveAll(w);
  updateRowing(w);
  updateDiving(w);
  breakIce(w);
  carryCargo(w);
  stepMines(w);
  stepTraps(w);
  stepShots(w);
  stepSnowMarks(w);
  stepTrails(w);
  stepSpies(w);
  stepConstruction(w, crews);
  stepDismantle(w, crews);
  stepMachineRepair(w, unitCrews);
  trainUnits(w);
  removeDestroyed(w);
  stepPromotions(w);
  for (let i = 0; i < s.envoys.length; i++) stepEnvoy(w, s.envoys[i]);
  stepMagic(w);
  stepAutocast(w);
  stepCorpses(w);
  s.guard?.(w);
  sinkCargo(w);
  const allUnits = w.units;
  let anyDead = false;
  for (let i = 0; i < allUnits.length; i++) {
    const u = allUnits[i];
    if (u.dead) { anyDead = true; continue; }
    if (u.sketch !== null && (tick + u.id) % SKETCH_EVERY === 0) drawSketch(w, u);
  }

  if (anyDead) {
    const fallen: Unit[] = [];
    for (let i = 0; i < allUnits.length; i++) if (allUnits[i].dead) fallen.push(allUnits[i]);
    w.fallen = fallen;
  }
  recordFallenSnowMarks(w);
  dropLetters(w);
  recordCorpses(w);
  witnessKings(w);
  const home = returned.length > 0 ? returned.filter((r) => !r.unit.dead) : returned;
  if (w.fallen.length > 0) {
    for (const u of w.fallen) cancelAllDispatches(w, u);
    w.units = w.units.filter((u) => !u.dead);
    for (const u of w.fallen) w.byId.delete(u.id);
  }
  // Kuninkaan kaaduttua pelaaja jatkaa omillaan niin kauan kuin liittolaisen kuningas elää. Lähteneen omaisuus siirtyy liittolaiselle.
  // FFA:ssa putoajan joukot ja rakennukset tuhoutuvat.
  const over = matchOver(w);
  for (const p of w.players) {
    if (!p.king.dead || p.heir !== null || p.eliminated || w.dev?.endless) continue;
    const heir = alliesOf(w, p.id).find((a) => !a.king.dead);
    if (heir) {
      if (p.left) transferEstate(w, p, heir);
      else if (w.fallen.includes(p.king)) tellKingFell(w, p);
    } else if (!over) {
      eliminatePlayer(w, p);
    }
  }
  for (let i = 0; i < w.units.length; i++) {
    const u = w.units[i];
    if (u.dead || u.target !== 0 || u.siege !== 0 || !canHealPassively(u.kind)) continue;
    if (w.tick - Math.max(u.attackedAt, u.foughtAt) > HEAL_REST) {
      const maxHp = maxHpOf(w, u);
      if (u.hp >= maxHp) continue;
      const heal = u.kind === 'commander' ? KING_HEAL : maxHp * (u.landed ? GRIFFIN.healPerSecond / TPS : PASSIVE_HEAL_RATE);
      u.hp = Math.min(maxHp, u.hp + heal);
    }
  }
  for (const p of w.players) if (p.belief && p.heir === null && !p.eliminated) observeOwn(w, p.belief);
  linkAllies(w);
  stepLetters(w, (reader, at, letter) => {
    const b = w.players[reader.master].belief;
    if (b?.contact.has(reader.id)) readLetter(w, b, at, letter);
    return !b || b.contact.has(reader.id);
  });
  for (const p of w.players) if (p.belief && p.heir === null && !p.eliminated) inform(w, p, home.length > 0 ? home.filter((r) => r.unit.owner === p.id) : home, over);
  return over;
}

/** Kuningas kaatui, mutta puoli elää: kaatuneelle ja liittolaisille kerrotaan, miten peli jatkuu. */
function tellKingFell(w: World, p: Player): void {
  if (p.belief) say(w, p.belief, { k: 'kingFellPlayOn' }, 'bad', p.king);
  const allies = alliesOf(w, p.id), kings = allies.filter((a) => !a.king.dead);
  for (const a of allies) {
    if (a.belief && a.heir === null) say(w, a.belief, { k: 'allyKingFell', last: kings.length === 1 && kings[0] === a }, 'bad', p.king);
  }
}

/** Pelaaja putoaa kesken FFA-ottelun: kaikki hänen joukkonsa ja rakennuksensa tuhoutuvat. */
function eliminatePlayer(w: World, fallen: Player): void {
  fallen.eliminated = true;
  fallen.gold = 0;
  fallen.wood = 0;
  for (const u of w.units) {
    if (!u.dead && u.thrall && u.master === fallen.id) release(w, u);
  }
  let killed = false;
  for (const u of w.units) {
    if (!u.dead && u.owner === fallen.id) {
      u.hp = 0;
      u.dead = true;
      w.fallen.push(u);
      w.byId.delete(u.id);
      killed = true;
    }
  }
  if (killed) w.units = w.units.filter((u) => !u.dead);
  let razed = false;
  for (const b of w.buildings) {
    if (b.owner === fallen.id && b.hp > 0) { b.hp = 0; razed = true; }
  }
  if (razed) removeDestroyed(w);
  fallen.ours.clear();
  clearMinesOf(w, fallen.id);
  freezeBelief(w, fallen);
  for (const other of w.players) {
    if (other.id !== fallen.id && !other.eliminated && other.belief) {
      other.belief.kingsDown.add(fallen.id);
      say(w, other.belief, { k: 'playerEliminated', name: fallen.name }, 'info');
    }
  }
}

/** Pelaajan tieto tämän askeleen jälkeen. home = hänen juuri palanneet viestinviejänsä. */
function inform(w: World, p: Player, home: { unit: Unit; courier: Courier }[], over: boolean): void {
  const b = p.belief;
  if (!b) return;
  seeWorld(w, b);
  for (const r of home) hearCourier(w, b, r.unit, r.courier);
  if (home.length > 0) syncHoldings(w, b); // kertomus voi vapauttaa ruokaa
  updateRoutes(w, b);
  if (!over) return;
  for (const o of w.players) if (o.team !== p.team && o.king.dead) b.kingsDown.add(o.id); // lopputulos kertoo kaatuneet
  const result = resultFor(w, p.team);
  if (result === 'won') say(w, b, { k: 'victory' }, 'good');
  if (result === 'lost') say(w, b, { k: 'defeat' }, 'bad');
}

const RALLY_WOOD_RADIUS = 5;

/** Koulutetut joukot tulevat rakennuksen viereen ja odottavat siellä. Ne tuntevat omistajansa kartan ja noudattavat mahdollista kokoontumispistettä. */
function trainUnits(w: World): void {
  const foodUsed = (owner: Player['id']): number | undefined => {
    const b = w.players[owner].belief;
    return b ? knownFoodUsed(w, b) : undefined;
  };
  for (const { kind, from } of stepTraining(w, foodUsed)) {
    const b = w.players[from.owner].belief;
    const chart = b ? planningMap(b) : w.ground[w.players[from.owner].team];
    const u = addUnit(w, from.owner, kind, exitSpot(w, from, kind), b ? chart.slice() : undefined);
    stampBuildings(w, u);
    if (sketches(kind)) u.sketch = emptyChart(w.mapSize);
    if (kind === 'pigeon') { settleIn(u, from); continue; } // asuu rakennuksessa eikä lähde kokoontumispisteeseen
    if (isShip(kind)) u.mined = minedFor(w, from.owner);
    // Ilman kokoontumispistettä joukko (myös työläinen) jää odottamaan rakennuksen viereen.
    if (from.rally) applyRally(w, u, from, from.rally, chart);
  }
}

function resolveGatherPoint(w: World, u: Unit, at: Vec, resource: 'gold' | 'wood' | undefined, chart: Uint8Array): Vec | null {
  const N = w.mapSize;
  const x = Math.floor(at.x), y = Math.floor(at.y);
  if (!inMap(x, y, N)) return null;
  const tile = idx(x, y, N);
  if (chart[tile] === T.MINE && resource !== 'wood') {
    const mine = mineAt(w, tile);
    return mine !== null && canAssignMine(w, u, mine) === 'ok' ? at : null;
  }
  if (chart[tile] === T.FOREST && resource !== 'gold') return at;
  if (resource === 'wood') {
    let best: Vec | null = null, bestD = Infinity;
    for (let dy = -RALLY_WOOD_RADIUS; dy <= RALLY_WOOD_RADIUS; dy++) {
      for (let dx = -RALLY_WOOD_RADIUS; dx <= RALLY_WOOD_RADIUS; dx++) {
        const nx = x + dx, ny = y + dy;
        if (!inMap(nx, ny, N) || chart[idx(nx, ny, N)] !== T.FOREST) continue;
        const d = dx * dx + dy * dy;
        if (d < bestD) { bestD = d; best = { x: nx + 0.5, y: ny + 0.5 }; }
      }
    }
    return best;
  }
  return null;
}

function rallySpec(w: World, u: Unit, from: Building, rally: RallyPoint, chart: Uint8Array): CommandSpec {
  const at = clampToMap(rally.at, w.mapSize);
  const move = (): CommandSpec => ({ unitIds: [u.id], kind: 'move', points: [at] });
  switch (rally.kind) {
    case 'move':
      return move();
    case 'fight':
      return isArmed(u.kind)
        ? { unitIds: [u.id], kind: 'move', points: [at], fight: true }
        : move();
    case 'attack': {
      if (!isArmed(u.kind)) return move();
      const targetId = rally.targetId ?? rally.buildingId;
      return {
        unitIds: [u.id], kind: 'attack', points: [at],
        ...(targetId !== undefined ? { targetId } : {}),
      };
    }
    case 'gather': {
      if (u.kind !== 'worker') return move();
      const target = resolveGatherPoint(w, u, at, rally.resource, chart);
      return target ? { unitIds: [u.id], kind: 'gather', points: [target] } : move();
    }
    case 'assist': {
      if ((u.kind !== 'worker' && u.kind !== 'commander') || rally.buildingId === undefined) return move();
      const site = w.buildings.find((o) => o.id === rally.buildingId && o.owner === from.owner && !o.done && o.hp > 0);
      return site ? { unitIds: [u.id], kind: 'assist', points: [at], buildingId: site.id } : move();
    }
    case 'repair': {
      if (u.kind !== 'worker' && u.kind !== 'commander') return move();
      if (rally.buildingId !== undefined) {
        const site = w.buildings.find((o) => o.id === rally.buildingId && o.owner === from.owner && isDamaged(o));
        return site ? { unitIds: [u.id], kind: 'repair', points: [at], buildingId: site.id } : move();
      }
      if (rally.targetId !== undefined) {
        const target = w.byId.get(rally.targetId);
        if (target && target.team === u.team && isMachineDamaged(w, target)) {
          return { unitIds: [u.id], kind: 'repair', points: [vec(target)], targetId: target.id };
        }
      }
      return move();
    }
    case 'follow': {
      if (rally.targetId === undefined || rally.targetId === u.id) return move();
      const target = w.byId.get(rally.targetId);
      if (!target || target.dead || target.team !== u.team) return move();
      return { unitIds: [u.id], kind: 'follow', points: [vec(target)], targetId: target.id };
    }
  }
}

const BERTH_REACH = 14;
/** Telakalta tuleva laiva ei aja edellisten päälle: se saa kokoontumispisteen läheltä paikan, jossa ei ole omaa laivaa eikä toisen laivan määränpäätä. */
function rallyBerth(w: World, u: Unit, at: Vec, chart: Uint8Array): Vec {
  const taken: Berth[] = [];
  for (const o of w.units) {
    if (o === u || o.owner !== u.owner || o.dead || o.aboard !== 0 || !isShip(o.kind)) continue;
    const goal = o.active && !o.active.home ? o.active.points[o.active.points.length - 1] : undefined;
    if (goal && dist(goal, at) < BERTH_REACH) taken.push({ at: goal, kind: o.kind });
    if (dist(o, at) < BERTH_REACH) taken.push({ at: vec(o), kind: o.kind });
  }
  return shipSlots(chart, at, [u.kind], u, taken)[0] ?? at;
}

function applyRally(w: World, u: Unit, from: Building, rally: RallyPoint, chart: Uint8Array): void {
  const spec = rallySpec(w, u, from, rally, chart);
  if (spec.kind === 'move' && isShip(u.kind)) spec.points = [rallyBerth(w, u, spec.points[0]!, chart)];
  const order = makeOrder(w, from.owner, spec, [u], chart);
  if (order.steps.length > 0) receiveOrder(w, u, order);
  if (spec.kind !== 'move' && !u.active && !u.followId && !u.build && !u.gather) {
    const fallback = makeOrder(w, from.owner, { unitIds: [u.id], kind: 'move', points: [clampToMap(rally.at, w.mapSize)] }, [u], chart);
    if (fallback.steps.length > 0) receiveOrder(w, u, fallback);
  }
}

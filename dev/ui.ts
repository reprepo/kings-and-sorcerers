// Käyttöliittymän testisivu: oikea Match keksityllä pelillä, jossa on sorcerereita, hallittuja, piirroksia ja käskyjä.
// Osoitteen valinnat: ?faction=brute|noble  &seconds=n (hallinnan kesto alussa)  &lies=n (väärennösten määrä lopussa)  &many (paljon hallittuja)  &lang=fi|en
//   &allies=1|2 (liittolaiset yläpalkkiin)  &climate[=winter|thaw] (vuodenaika ja vuorokausi, lumisade tai jään sulamisvaroitus)  &rich (pitkät luvut yläpalkkiin)
//   &all (myös loput isot rakennukset ja Saariston säännöt: telakka, air complex, linnake, torni, talli)
// window.uiTest: match, game, calls (käyttöliittymän kutsut), find(kind, osa) yksikön id, finish()
import '@fontsource/im-fell-english/latin-400.css';
import '../src/ui/style.css';
import type { AudioEngine } from '../src/audio/engine';
import { getLang, setLang, tr } from '../src/i18n';
import { Renderer } from '../src/render/renderer';
import { BUILDINGS, DECOY_MAX, FORGE, MANA, NO_UPGRADES, SPELLS, trainInfo, RESEARCH, UPGRADES } from '../src/sim/data';
import {
  COMMAND_RADIUS, MAP_SIZE, T, TPS,
  type BuildingKind, type BuildingView, type Chart, type CommandSpec, type EnemyView, type Faction, type Game, type GameView, type Letter, type LetterView,
  type MapEdit, type OwnView, type ProductKind, type QueueStep, type ThrallView, type TrainableKind, type UnitKind, type Vec,
} from '../src/sim/types';
import { Match } from '../src/ui/match';
import { ROWS } from './render-map';

const N = MAP_SIZE, q = new URLSearchParams(location.search), faction = (q.get('faction') ?? 'brute') as Faction;
setLang(q.get('lang') === 'fi' ? 'fi' : 'en');
const calls: { name: string; args: unknown[] }[] = [];

function fakeGame(): Game & { finish(): void; view(): GameView } {
  const truth = Uint8Array.from(ROWS.join(''), (c) => '.t^~=hK'.indexOf(c));
  for (let y = 60; y < 92; y++) for (let x = 56; x < 94; x++) if (truth[y * N + x] !== T.WATER) truth[y * N + x] = x > 88 || y > 88 ? T.FOREST : T.GRASS;
  for (const i of [71 * N + 84, 72 * N + 84]) truth.fill(T.MINE, i, i + 2);
  let next = 1;
  const goals = new Map<number, Vec>(), spells = new Map<number, { spell: CommandSpec['spell']; targetId: number }>();
  const pens = new Map<number, number>(); // milloin hallinta loppui: kesken jäänyt väärennös menee vielä läpi
  const charts = new Map<number, Chart>(), letters = new Map<number, LetterView>();
  const view: GameView = {
    tick: q.has('rich') ? 4000 * TPS : 2000, result: null, base: { x: 78.5, y: 79.5 }, commander: { x: 78.5, y: 75.5 }, faction, enemyFaction: faction === 'brute' ? 'noble' : 'brute',
    resources: q.has('rich') ? { gold: 11550, wood: 11200, foodUsed: 145, foodCap: 200 } : { gold: 900, wood: 600, foodUsed: 24, foodCap: 60 }, upgrades: { ...NO_UPGRADES, weapons: 1 }, buildings: [], commandAreas: [],
    chart: { terrain: truth.slice(), seenAt: new Int32Array(N * N).fill(0), marks: new Map(), buildings: new Map(), mines: [], seaMines: new Map() }, chartVersion: 1, mines: [], ally: null, allyUnits: [], allyBuildings: [], spectating: false,
    lights: [], liveTerrain: truth.slice(), liveTerrainVersion: 1, own: [], enemies: [], enemyBuildings: [], trails: [], pending: [], routes: [], log: [], hits: [],
  };
  // Pelaajat ja kuninkaat yläpalkkiin: sinä, liittolaiset ja vähintään yksi vihollinen
  const mates = Math.min(2, Number(q.get('allies') ?? 0)), names = ['Maximilian Pitkänimi', 'Veikko', 'Aino', 'Ulla Uusi', 'Kaarlo', 'Botti 1'];
  view.players = Array.from({ length: 2 * (mates + 1) }, (_, id) => ({ id, faction: id % 2 ? 'noble' as const : 'brute' as const, color: id, alive: true, name: names[id]! }));
  view.kings = view.players.map(({ id }) => ({ player: id, foe: id > mates, down: id > mates + 1, seenAt: id > mates + 1 ? 900 : null }));
  if (mates) {
    view.playerColor = 0;
    view.allies = view.players.slice(1, mates + 1).map(({ id, faction, color, name }) => ({ id, faction, color, name, kingAlive: true, linked: true }));
    view.ally = view.allies[0]!;
  }
  const thaw = q.get('climate') === 'thaw', cold = thaw || q.get('climate') === 'winter';
  if (q.has('climate')) view.climate = { seasons: true, dayNight: true, season: cold ? 'winter' : 'autumn', seasonTick: 0, seasonLeft: 125 * TPS, weather: cold ? 'snow' : 'clear', isNight: false, dayTick: 900, dayPhase: 0.2, nightFactor: 0, thawWarning: thaw, thawLeft: thaw ? 12 * TPS : 0, sightMul: 1, lightMul: 1, commandMul: 1 };
  const log = (text: string, at?: Vec): void => { view.log = [...view.log, { id: next++, tick: view.tick, text, tone: 'info', ...(at ? { at } : {}) }]; };
  const own = (kind: UnitKind, x: number, y: number, o: Partial<OwnView> = {}): OwnView => {
    const u: OwnView = {
      id: next++, kind, x, y, px: x, py: y, hp: 80, maxHp: 100, state: 'idle', stance: 'whenAttacked', returnHome: false, job: null, carrying: null, queue: [], burrowed: false,
      mana: kind === 'sorcerer' ? 62 : null, hidden: null, looks: kind === 'decoy' ? 'swordsman' : null, thrall: null, live: true, seenAt: 0, missing: false, awaiting: false, ...o,
    };
    view.own.push(u);
    return u;
  };
  const foe = (kind: UnitKind, x: number, y: number): EnemyView => {
    const u: EnemyView = { id: next++, kind, x, y, px: x, py: y, hp: 90, maxHp: 100, state: 'idle' };
    view.enemies.push(u);
    return u;
  };
  const house = (kind: BuildingKind, x: number, y: number, hp = 1, progress = 1): BuildingView => {
    const { size, hp: maxHp } = BUILDINGS[kind], b: BuildingView = { id: next++, kind, x, y, size, hp: maxHp * hp, maxHp, progress, builders: 0, queue: [] };
    for (let i = 0; i < size; i++) for (const t of [truth, view.chart.terrain, view.liveTerrain]) t.fill(T.BUILDING, (y + i) * N + x, (y + i) * N + x + size);
    view.buildings.push(b);
    return b;
  };
  const sketchFor = (id: number): Chart => {
    let c = charts.get(id);
    if (c) return c;
    c = { terrain: new Uint8Array(N * N).fill(T.UNKNOWN), seenAt: new Int32Array(N * N).fill(-1), marks: new Map(), buildings: new Map(), mines: [], seaMines: new Map() };
    for (let i = 0; i < N * N; i++) if (Math.hypot(i % N - 76, Math.floor(i / N) - 76) < 15) { c.terrain[i] = truth[i]!; c.seenAt[i] = view.tick; }
    for (const b of view.buildings) if (Math.hypot(b.x - 76, b.y - 76) < 14) c.buildings.set(b.id, { id: b.id, kind: b.kind, x: b.x, y: b.y, size: b.size, tick: view.tick });
    for (const u of view.own.filter((o) => !o.thrall && o.live && o.kind !== 'messenger').slice(0, 9)) c.marks.set(u.id, { id: u.id, kind: u.kind, x: u.x, y: u.y, tick: view.tick });
    charts.set(id, c);
    return c;
  };
  const sentTo = (recipients: LetterView['recipients']): Pick<LetterView, 'recipients' | 'unitKinds'> => ({ recipients, unitKinds: recipients.filter((r) => r.on).map((r) => r.kind) });
  const enthrall = (u: OwnView, seconds: number): void => {
    u.thrall = { until: view.tick + seconds * TPS, edit: null, ...(q.has('pupil') ? { limit: { x: 40, y: 60 } } : {}) }; // ?pupil = oppilaan hallinnan rajat
    if (u.kind === 'messenger') letters.set(u.id, { kind: 'attack', at: { x: 82, y: 66 }, from: { x: 64, y: 72 }, ...sentTo([
      ...view.enemies.filter((e) => e.kind === 'swordsman').map((e) => ({ id: e.id, kind: e.kind, on: true })), // loput eivät ole pelaajan kartalla
      ...(['swordsman', 'swordsman', 'archer', 'cavalry'] as const).map((kind, i) => ({ id: 8001 + i, kind, on: true })),
    ]) });
  };
  const casterFor = (u: OwnView): OwnView | null => {
    const all = view.own.filter((o) => !o.thrall && o.kind === 'sorcerer' && Math.hypot(o.x - u.x, o.y - u.y) <= FORGE.radius);
    return all.length ? all.reduce((a, b) => ((b.mana ?? 0) > (a.mana ?? 0) ? b : a)) : null;
  };
  /** Kenen manalla yksikön voi väärentää. Juuri päättynyt hallinta kelpaa vielä hetken, kuten oikeassa pelissä. */
  const penOf = (id: number): OwnView | null => {
    const u = view.own.find((o) => o.id === id), late = view.tick - (pens.get(id) ?? -Infinity) <= FORGE.graceSeconds * TPS;
    pens.delete(id);
    return (u && casterFor(u)) ?? (late ? view.own.find((o) => !o.thrall && o.kind === 'sorcerer') ?? null : null);
  };
  const editOf = (u: OwnView): ThrallView['edit'] => {
    if (!casterFor(u)) return null;
    if (u.kind === 'messenger') return { what: 'order' };
    return u.kind === 'scout' || u.kind === 'spy' ? { what: 'sketch' } : null;
  };
  const free = (id: number): void => {
    const u = view.own.find((o) => o.id === id);
    if (!u) return;
    pens.set(id, view.tick);
    view.own = view.own.filter((o) => o !== u);
    view.enemies.push({ id: u.id, kind: u.kind, x: u.x, y: u.y, px: u.x, py: u.y, hp: u.hp, maxHp: u.maxHp, state: 'idle' });
  };

  // ---- Asetelma ----
  house('main', 77, 78); house('barracks', 71, 80, 0.45); house('manaFountain', 73, 74); house('blacksmith', 82, 80); house('workshop', 82, 75, 0.8); house('archerTower', 68, 76, 0.3); house('farm', 78, 83, 1, 0.5); house('lumberMill', 74, 83);
  if (q.has('all')) {
    view.mapKind = 'archipelago';
    house('fortress', 62, 62); house('shipyard', 66, 62); house('airComplex', 70, 62); house('knowledgeTower', 74, 62); house('stable', 78, 62);
  }
  own('commander', 78.5, 75.5);
  own('sorcerer', 72, 72); own('sorcerer', 80, 72, { mana: 20 });
  for (let i = 0; i < 3; i++) own('worker', 76 + i, 82.5);
  own('swordsman', 66, 70); own('swordsman', 67.2, 70); own('archer', 68.4, 70); own('mole', 70, 70, { burrowed: true });
  own('decoy', 66, 72.5); own('decoy', 67.2, 72.5); own('swordsman', 64, 64, { live: false, seenAt: 400 }); own('sorcerer', 61, 66, { live: false, mana: 12, seenAt: 800 });
  const seconds = Number(q.get('seconds') ?? 60);
  foe('scout', 70, 66); foe('messenger', 72, 65); foe('swordsman', 74, 65); foe('commander', 76, 65); foe('minicommander', 78, 65); foe('decoy', 80, 65); foe('flyingWagon', 82, 65.5); foe('cavalry', 67, 65);
  enthrall(own('scout', 73.6, 70, { hp: 60 }), seconds); enthrall(own('messenger', 76.4, 70), seconds); enthrall(own('swordsman', 79, 69), Math.min(seconds, 25));
  if (q.has('many')) for (let i = 0; i < 7; i++) enthrall(own('archer', 70 + i, 67), 40 + i * 3);
  view.chart.marks.set(900, { id: 900, kind: 'archer', x: 86, y: 66, tick: 500 });
  log(tr('Your base is ready.', 'Tukikohta on valmis.'), view.base);

  const step = (s: QueueStep | CommandSpec, u: OwnView): void => {
    if (s.kind === 'cast') spells.set(u.id, { spell: s.spell, targetId: s.targetId! });
    else if (s.points.length) goals.set(u.id, s.points[s.points.length - 1]!);
    if (s.kind === 'repair') { const b = view.buildings.find((x) => x.id === s.buildingId)!; goals.set(u.id, { x: b.x + b.size / 2, y: b.y + b.size + 0.5 }); u.job = 'repair'; }
  };
  const game: Game & { finish(): void } = {
    seed: 'testi',
    step(): void {
      if (view.result) return;
      view.tick++;
      view.hits = [];
      for (const u of view.own) {
        u.px = u.x; u.py = u.y;
        if (u.mana !== null && u.live) u.mana = Math.min(MANA.max, u.mana + MANA.perSecond / TPS);
        if (u.hiddenUntil && view.tick >= u.hiddenUntil) { u.hidden = null; delete u.hiddenUntil; }
        const cast = spells.get(u.id);
        if (cast) {
          const t = view.own.find((o) => o.id === cast.targetId) ?? view.enemies.find((o) => o.id === cast.targetId);
          if (!t) spells.delete(u.id);
          else if (Math.hypot(t.x - u.x, t.y - u.y) > 6) goals.set(u.id, { x: t.x, y: t.y });
          else {
            goals.delete(u.id); spells.delete(u.id);
            const s = SPELLS[cast.spell!], cheap = t.kind === 'scout' || t.kind === 'messenger';
            u.mana = Math.max(0, u.mana! - (cheap ? s.cheapMana : s.mana));
            view.hits.push({ kind: cast.spell === 'heal' ? 'heal' : 'magic', from: { x: u.x, y: u.y }, to: { x: t.x, y: t.y }, splash: 0 });
            if (cast.spell === 'cloak') { const o = view.own.find((x) => x.id === t.id); if (o) { o.hidden = 'cloak'; o.hiddenUntil = view.tick + s.seconds * TPS; } }
            else if (cast.spell === 'heal') { const o = view.own.find((x) => x.id === t.id); if (o) o.hp = Math.min(o.maxHp, o.hp + 40); }
            else if (cast.spell === 'mindControl') { view.enemies = view.enemies.filter((e) => e !== t); const o = own(t.kind, t.x, t.y, { id: t.id }); enthrall(o, cheap ? s.cheapSeconds : s.seconds); }
          }
        }
        const g = goals.get(u.id);
        if (!g) { u.state = 'idle'; continue; }
        const d = Math.hypot(g.x - u.x, g.y - u.y), v = 3.5 / TPS;
        if (d < v) { goals.delete(u.id); u.x = g.x; u.y = g.y; } else { u.x += ((g.x - u.x) / d) * v; u.y += ((g.y - u.y) / d) * v; u.state = 'moving'; }
      }
      for (const u of view.own.filter((o) => o.thrall)) if (view.tick >= u.thrall!.until) free(u.id); else u.thrall = { ...u.thrall!, edit: editOf(u) };
      const boss = view.own.find((u) => u.kind === 'commander')!;
      view.commander = { x: boss.x, y: boss.y };
      view.commandAreas = [{ x: boss.x, y: boss.y, px: boss.px, py: boss.py, r: COMMAND_RADIUS }];
      view.lights = view.own.filter((u) => u.live).map((u) => ({ x: u.x, y: u.y, px: u.px, py: u.py, r: 8 }));
    },
    command(spec): void {
      calls.push({ name: 'command', args: [spec] });
      for (const u of view.own.filter((o) => spec.unitIds.includes(o.id))) {
        if (spec.kind === 'stop' || (spec.kind !== 'none' && !spec.append)) { goals.delete(u.id); spells.delete(u.id); u.job = null; }
        if (spec.stance) u.stance = spec.stance;
        if (spec.looks && u.kind === 'decoy') u.looks = spec.looks;
        step(spec, u);
        for (const s of spec.then ?? []) step(s, u);
      }
    },
    view: () => ({ ...view, own: view.own.map((u) => ({ ...u })), enemies: [...view.enemies] }),
    planRoute: (ids, points) => { const u = view.own.find((o) => ids.includes(o.id)); return u ? [{ x: u.x, y: u.y }, ...points] : []; },
    canPlace: () => 'ok', missingFor: () => null,
    train(id, kind): 'ok' { calls.push({ name: 'train', args: [id, kind] }); view.buildings.find((b) => b.id === id)!.queue.push({ kind, progress: 0 }); return 'ok'; },
    canTrain: (_id, kind: ProductKind) => (kind === 'decoy' && q.has('limit') ? 'limit' : kind in BUILDINGS || kind in UPGRADES || kind in RESEARCH ? 'ok' : trainInfo(kind as TrainableKind, faction) && 'ok'),
    cancelTrain(id, i): void { view.buildings.find((b) => b.id === id)!.queue.splice(i, 1); },
    cancelBuild(id): void { view.buildings = view.buildings.filter((b) => b.id !== id || b.progress >= 1); },
    release(id): void { calls.push({ name: 'release', args: [id] }); free(id); pens.delete(id); },
    openSketch(id): Chart | null { const u = view.own.find((o) => o.id === id); return u && editOf(u)?.what === 'sketch' ? sketchFor(id) : null; },
    forgeSketch(id, edits: MapEdit[]): 'ok' | 'far' | 'mana' {
      calls.push({ name: 'forgeSketch', args: [id, edits] });
      const s = penOf(id);
      if (!s) return 'far';
      const c = sketchFor(id);
      for (const e of edits) {
        if (e.type === 'terrain') c.terrain[e.tile] = e.value;
        else if (e.type === 'addMark') { const n = next++; c.marks.set(n, { id: n, kind: e.kind, x: e.x, y: e.y, tick: view.tick }); }
        else if (e.type === 'removeMark') c.marks.delete(e.id);
        else if (e.type === 'addBuilding') { const n = next++; c.buildings.set(n, { id: n, kind: e.kind, x: e.x, y: e.y, size: BUILDINGS[e.kind].size, tick: view.tick }); }
        else if (e.type === 'addMine') { const n = next++; c.seaMines.set(n, { id: n, x: e.x, y: e.y }); }
        else if (e.type === 'removeMine') c.seaMines.delete(e.id);
        else c.buildings.delete(e.id);
      }
      return 'ok';
    },
    openLetter(id): LetterView | null { const u = view.own.find((o) => o.id === id); return u && editOf(u)?.what === 'order' ? letters.get(id)! : null; },
    forgeLetter(id, l: Letter): 'ok' | 'far' | 'mana' {
      calls.push({ name: 'forgeLetter', args: [id, l] });
      const s = penOf(id);
      if (!s) return 'far';
      if ((s.mana ?? 0) < FORGE.letterMana) return 'mana';
      s.mana = (s.mana ?? 0) - FORGE.letterMana;
      const { recipients: ids, ...order } = l, old = letters.get(id)!, known = [...view.enemies, ...view.chart.marks.values()];
      letters.set(id, { ...old, ...order, ...(ids ? sentTo([
        ...old.recipients.map((r) => ({ ...r, on: ids.includes(r.id) })),
        ...ids.filter((x) => !old.recipients.some((r) => r.id === x)).flatMap((x) => { const k = known.find((e) => e.id === x); return k ? [{ id: x, kind: k.kind, on: true, added: true as const }] : []; }),
      ]) : {}) });
      return 'ok';
    },
    reveal: () => ({
      terrain: truth, units: view.own.map((u) => ({ team: 0 as const, kind: u.kind, x: u.x, y: u.y })), buildings: view.buildings.map((b) => ({ ...b, team: 0 as const })), mines: [],
      fakes: Array.from({ length: Number(q.get('lies') ?? 45) }, (_, i) => ({ by: (i % 3 ? 0 : 1) as 0 | 1, delivered: true, ...(i % 3 ? { units: [0, 1, 2].map((k) => ({ kind: 'swordsman' as const, x: 8 + (i * 37) % 78 + k, y: 8 + (i * 53) % 78, faction: 'brute' as const })) } : { order: { kind: 'attack' as const, from: { x: 10 + (i * 29) % 60, y: 40 }, to: { x: 24 + (i * 29) % 60, y: 30 }, was: { x: 10 + (i * 29) % 60, y: 52 } } }) })),
      lies: Array.from({ length: Number(q.get('lies') ?? 45) }, (_, i) => `${4 + i}:${String((i * 7) % 60).padStart(2, '0')} ${i % 3 ? 'Sinä lisäsit vihollisen karttaan 3 miekkamiestä.' : 'Vihollinen muutti lähettisi käskyn: Liiku vaihtui Hyökkäykseksi, ja paikka siirtyi 14 ruutua itään.'}`),
    }),
    finish(): void { view.result = 'won'; },
  };
  console.info(`Valejoukkoja enintään ${DECOY_MAX}`);
  game.step();
  return game as ReturnType<typeof fakeGame>;
}

const host = document.getElementById('kartta')!, ui = document.getElementById('ui')!;
const renderer = await Renderer.create(host), game = fakeGame();
// Äänetön moottori: testisivu ei soita mitään.
const silent = new Proxy({}, { get: () => () => undefined }) as unknown as AudioEngine;
const match: Match = new Match('testi', faction, 1, renderer, host, {
  speed: (v) => match.setSpeed(v), audio: { musicVolume: 0, sfxVolume: 0, muted: true }, setAudio: () => {}, language: getLang(), setLanguage: () => {},
  restart: () => location.reload(), fresh: () => location.reload(), quit: () => location.reload(),
}, silent, () => game);
ui.append(match.el);
Object.assign(window, { uiTest: { match, game, calls, renderer, finish: () => game.finish(), find: (kind: UnitKind, n = 0, thrall = false) => [...game.view().own, ...(thrall ? [] : game.view().enemies)].filter((u) => u.kind === kind && (!thrall || ('thrall' in u && u.thrall)))[n] } });

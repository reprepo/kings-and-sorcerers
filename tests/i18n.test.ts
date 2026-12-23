// Kielituki (englanti ja suomi): oletuskieli, nimet, käännökset, simulaation lokit ja live-vaihto.
import { NO_UPGRADES } from '../src/sim/data';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, formatLieMsg, formatLogMsg, getLang, LANGUAGES, netErrorText, onLangChange, setLang, translateNetError } from '../src/i18n';
import { LAYOUTS, type RoomView, type SeatView } from '../src/net/protocol';
import { createGame } from '../src/sim/game';
import { T, type BuildingView, type OwnView, type UnitKind } from '../src/sim/types';
import { BUILD_GROUPS, buildProblem, PLACE_FAIL, productProblem, shortage } from '../src/ui/economy';
import { FORGE_FAIL, manaFail, TERRAINS } from '../src/ui/draft';
import { goalText } from '../src/ui/goals';
import { letterFor } from '../src/ui/letter';
import { castGuide, castLines, closeReason, FORGE_LABEL, HIDDEN_TEXT, spellFail, thrallHelp } from '../src/ui/magic';
import { BUILDING_NAMES, FACTION_HELP, FACTION_NAMES, KIND_NAMES, leaderFrom, productName, requiresText, SPELL_NAMES } from '../src/ui/names';
import { codeProblem, eliminatedText, endText, explainError, mapSizeName, matchNotice, MODE_NAMES, pausesText, rematch, SEAT_STATE, seatGroups, SPECTATOR_MODE_NAMES, speedName, TEAM_SPAWN_NAMES, waitingFor } from '../src/ui/online';
import { STANCE_UI } from '../src/ui/panel-text';
import { costText, judgeRepair } from '../src/ui/picking';
import { stepLabel } from '../src/ui/queue';
import { MAP_SIZE_CHOICES, OPPONENTS, parseSettings, SPEEDS } from '../src/ui/settings';

afterEach(() => setLang(DEFAULT_LANG));

const unit = (kind: UnitKind, o: Partial<OwnView> = {}): OwnView => ({
  id: 1, kind, x: 10, y: 10, px: 10, py: 10, hp: 50, maxHp: 100, state: 'idle', stance: 'whenAttacked', hold: false,
  returnHome: false, repeat: false, job: null, carrying: null, followId: null, live: true, seenAt: 0,
  missing: false, awaiting: false, queue: [], burrowed: false, mana: null, hidden: null, looks: null, thrall: null, ...o,
});
const building = (kind: BuildingView['kind'], o: Partial<BuildingView> = {}): BuildingView => ({
  id: 1, kind, x: 10, y: 10, size: 3, hp: 50, maxHp: 100, progress: 1, builders: 0, queue: [], ...o,
});
const rich = { gold: 1000, wood: 1000, foodUsed: 0, foodCap: 10 };

describe('oletuskieli ja asetukset', () => {
  it('oletuskieli on englanti ja kielivalinnat ovat English ja Suomi', () => {
    expect(DEFAULT_LANG).toBe('en');
    expect(getLang()).toBe('en');
    expect(LANGUAGES).toEqual([{ value: 'en', label: 'English' }, { value: 'fi', label: 'Suomi' }]);
    expect(parseSettings(null).language).toBe('en');
    expect(parseSettings('{"language":"fi"}').language).toBe('fi');
    expect(parseSettings('{"language":"en"}').language).toBe('en');
    expect(parseSettings('{"language":"de"}').language).toBe('en');
  });

  it('kielen vaihto ilmoittaa kuuntelijoille', () => {
    const seen: string[] = [];
    const off = onLangChange((l) => seen.push(l));
    setLang('fi');
    setLang('fi'); // ei turhaa kutsua
    setLang('en');
    off();
    setLang('fi');
    expect(seen).toEqual(['fi', 'en']);
  });
});

describe('pelitermit ja erisnimet molemmilla kielillä', () => {
  it('erisnimet säilyvät samoina molemmilla kielillä', () => {
    for (const lang of ['en', 'fi'] as const) {
      setLang(lang);
      expect(FACTION_NAMES).toEqual({ brute: 'Brute', noble: 'Noble' });
      expect(KIND_NAMES.mole[0]).toBe('M.O.L.E');
      expect(BUILDING_NAMES.futuristicTech).toBe('Technologia futuristica');
    }
    setLang('en');
    expect(FACTION_HELP).toEqual({ brute: 'Smash the opponent.', noble: 'Outsmart the opponent.' });
    setLang('fi');
    expect(FACTION_HELP).toEqual({ brute: 'Murskaa vihollinen.', noble: 'Päihitä vastustaja älyllä.' });
  });

  it('englanninkieliset yksikkö-, rakennus-, loitsu- ja tilanimet', () => {
    setLang('en');
    expect(BUILDING_NAMES.main).toBe('Town hall');
    expect(BUILDING_NAMES.blacksmith).toBe('Blacksmith');
    expect(BUILDING_NAMES.manaFountain).toBe('Magical sanctum');
    expect(BUILDING_NAMES.futuristicTech).toBe('Technologia futuristica');
    expect(BUILDING_NAMES.fortress).toBe('Fortress');
    expect(BUILDING_NAMES.castle).toBe('Castle');
    expect(BUILDING_NAMES.lumberMill).toBe('Lumber mill');
    expect(BUILDING_NAMES.workshop).toBe('Workshop');
    expect(BUILDING_NAMES.scoutTower).toBe('Scout tower');
    expect(BUILDING_NAMES.archerTower).toBe('Archer tower');
    expect(BUILDING_NAMES.cannonTower).toBe('Cannon tower');

    expect(KIND_NAMES.scout).toEqual(['scout', 'scouts']);
    expect(KIND_NAMES.sorcerer).toEqual(['sorcerer', 'sorcerers']);
    expect(KIND_NAMES.flyingWagon).toEqual(['flying wagon', 'flying wagons']);
    expect(KIND_NAMES.commander).toEqual(['king', 'kings']);
    expect(KIND_NAMES.minicommander).toEqual(['commander', 'commanders']);
    expect(KIND_NAMES.messenger).toEqual(['messenger', 'messengers']);

    expect(SPELL_NAMES).toEqual({
      mindControl: 'Mind control',
      cloak: 'Invisibility',
      heal: 'Heal',
      fireball: 'Fireball', iceBridge: 'Ice bridge', fog: 'Fog', mud: 'Mud', headwind: 'Headwind', lightning: 'Lightning',
      raiseDead: 'Raise dead', corpseBlast: 'Corpse blast', deadMemory: 'Memory of the dead',
    });
    expect(STANCE_UI.fireAtWill.label).toBe('Fire at will');
    expect(STANCE_UI.whenAttacked.label).toBe('Defend');
    expect(STANCE_UI.dontAttack.label).toBe("Don't attack");
    expect(requiresText('blacksmith')).toBe('Requires blacksmith');
    expect(requiresText('manaFountain')).toBe('Requires magical sanctum');
    expect(requiresText('futuristicTech')).toBe('Requires Technologia futuristica');
    expect(productName('weapons')).toBe('Weapons');
    expect(productName('armor')).toBe('Armor');
    expect(leaderFrom('commander')).toBe('king');
    expect(leaderFrom('minicommander')).toBe('commander');
  });

  it('suomenkieliset yksikkö-, rakennus-, loitsu- ja tilanimet', () => {
    setLang('fi');
    expect(BUILDING_NAMES.main).toBe('Päärakennus');
    expect(BUILDING_NAMES.blacksmith).toBe('Sepän paja');
    expect(BUILDING_NAMES.manaFountain).toBe('Taian pyhäkkö');
    expect(BUILDING_NAMES.futuristicTech).toBe('Technologia futuristica');
    expect(BUILDING_NAMES.fortress).toBe('Linnoitus');
    expect(BUILDING_NAMES.castle).toBe('Linna');
    expect(BUILDING_NAMES.lumberMill).toBe('Saha');
    expect(BUILDING_NAMES.workshop).toBe('Työpaja');
    expect(BUILDING_NAMES.scoutTower).toBe('Tähystystorni');
    expect(BUILDING_NAMES.archerTower).toBe('Jousitorni');
    expect(BUILDING_NAMES.cannonTower).toBe('Tykkitorni');

    expect(KIND_NAMES.scout).toEqual(['tiedustelija', 'tiedustelijaa']);
    expect(KIND_NAMES.sorcerer).toEqual(['velho', 'velhoa']);
    expect(KIND_NAMES.flyingWagon).toEqual(['lentävä vaunu', 'lentävää vaunua']);
    expect(KIND_NAMES.commander).toEqual(['kuningas', 'kuningasta']);
    expect(KIND_NAMES.minicommander).toEqual(['komentaja', 'komentajaa']);
    expect(KIND_NAMES.messenger).toEqual(['viestinviejä', 'viestinviejää']);

    expect(SPELL_NAMES).toEqual({
      mindControl: 'Mielenhallinta',
      cloak: 'Näkymättömyys',
      heal: 'Parannus',
      fireball: 'Tulipallo', iceBridge: 'Jääsilta', fog: 'Sumu', mud: 'Muta', headwind: 'Vastatuuli', lightning: 'Salama',
      raiseDead: 'Nosta kaatunut', corpseBlast: 'Ruumiin räjäytys', deadMemory: 'Kuolleen muisti',
    });
    expect(STANCE_UI.fireAtWill.label).toBe('Hyökkää vapaasti');
    expect(STANCE_UI.whenAttacked.label).toBe('Puolustaudu');
    expect(STANCE_UI.dontAttack.label).toBe('Älä hyökkää');
    expect(requiresText('main')).toBe('Vaatii päärakennuksen');
    expect(requiresText('blacksmith')).toBe('Vaatii sepän pajan');
    expect(requiresText('manaFountain')).toBe('Vaatii taian pyhäkön');
    expect(requiresText('futuristicTech')).toBe('Vaatii Technologia futuristican');
    expect(productName('weapons')).toBe('Aseet');
    expect(productName('armor')).toBe('Haarniskat');
    expect(leaderFrom('commander')).toBe('kuninkaan');
    expect(leaderFrom('minicommander')).toBe('komentajan');
  });
});

describe('käyttöliittymän funktiot englanniksi (oletus) ja suomeksi', () => {
  it('asetuslistat, rakennusryhmät, talous ja tavoitteet vaihtuvat lennosta', () => {
    setLang('en');
    expect(SPEEDS.map((s) => s.label)).toEqual(['Slow', 'Normal', 'Fast', 'Very fast']);
    expect(OPPONENTS.map((o) => o.label)).toEqual(['Practice', 'Easy AI', 'Normal AI', 'Hard AI']);
    expect(MAP_SIZE_CHOICES.map((m) => m.label)).toEqual(['Small', 'Medium', 'Large', 'Very large', 'Massive']);
    expect(BUILD_GROUPS.map((g) => g.name)).toEqual(['Basic', 'Tech', 'Defense']);
    expect(shortage({ ...rich, gold: 10, wood: 0 }, { gold: 60, wood: 30 })?.text).toBe('Need 50 gold and 30 wood');
    expect(buildProblem(rich, 'manaFountain', 'blacksmith')?.text).toBe('Requires blacksmith');
    expect(productProblem({ resources: rich, buildings: [], upgrades: { ...NO_UPGRADES }, faction: 'brute' }, building('main', { progress: 0.5 }), 'fortress', 'ok')?.text).toBe('Building under construction');
    expect(PLACE_FAIL.blocked).toBe('Cannot build here. Needs clear grass.');
    expect(goalText({ own: [unit('commander')], buildings: [], resources: rich }, 0).title).toBe('Build a town hall next to a gold mine');
    expect(goalText({ own: [unit('commander')], buildings: [], resources: rich }, 5).how).toContain('magical sanctum');

    setLang('fi');
    expect(SPEEDS.map((s) => s.label)).toEqual(['Hidas', 'Normaali', 'Nopea', 'Hyvin nopea']);
    expect(OPPONENTS.map((o) => o.label)).toEqual(['Harjoitus', 'Helppo tekoäly', 'Tavallinen tekoäly', 'Vaikea tekoäly']);
    expect(MAP_SIZE_CHOICES.map((m) => m.label)).toEqual(['Pieni', 'Keskikoko', 'Suuri', 'Hyvin suuri', 'Massiivinen']);
    expect(BUILD_GROUPS.map((g) => g.name)).toEqual(['Perus', 'Kehitys', 'Puolustus']);
    expect(shortage({ ...rich, gold: 10, wood: 0 }, { gold: 60, wood: 30 })?.text).toBe('Puuttuu 50 kultaa ja 30 puuta');
    expect(goalText({ own: [unit('commander')], buildings: [], resources: rich }, 0).title).toBe('Rakenna päärakennus kaivoksen viereen');
    expect(goalText({ own: [unit('commander')], buildings: [], resources: rich }, 5).how).toContain('taian pyhäkkö');
  });

  it('loitsut, väärennös, korjaus ja käskyjonot toimivat englanniksi', () => {
    setLang('en');
    expect(spellFail('mindControl', { id: 1, kind: 'commander', at: { x: 0, y: 0 }, side: 'foe' })).toBe('Cannot mind-control the king');
    expect(castGuide('fireball')).toContain('Fireball');
    expect(castLines('fireball', null, null)[0]!.text).toBe('Fireball: 40 mana');
    expect(thrallHelp(unit('scout', { thrall: { until: 200, total: 1200, edit: null } }), [])).toContain('sorcerer');
    expect(closeReason('scout', { until: 100, total: 1200, edit: { what: 'sketch' } }, undefined, 100)).toContain('Mind control ended');
    expect(FORGE_LABEL.sketch).toBe('Forge map');
    expect(HIDDEN_TEXT.cloak).toBe('Invisible to all enemies');
    expect(spellFail('heal', { id: 2, kind: 'catapult', at: { x: 0, y: 0 }, side: 'own' })).toBe('Only living units can be healed');
    expect(castGuide('heal')).toContain('allied');
    expect(manaFail(20, 10)).toBe('Not enough mana: need 20, have 10');
    expect(FORGE_FAIL.far).toBe('Sorcerer is no longer close enough');
    expect(TERRAINS.map((t) => t.name)).toEqual(['Grass', 'Forest', 'Mountain', 'Water', 'Bridge', 'Blank']);
    expect(letterFor(['swordsman', 'swordsman', 'scout'])).toBe('Order recipients: 2 swordsmen and 1 scout.');
    expect(costText({ gold: 20, wood: 10 })).toBe('20 gold and 10 wood');
    expect(judgeRepair(building('main', { hp: 50, maxHp: 100 }), rich).lines[0]!.text).toMatch(/^Repair town hall:/);
    expect(stepLabel({ type: 'fight', at: { x: 1, y: 1 } })).toBe('Fight');
    expect(stepLabel({ type: 'build', building: 'manaFountain', at: { x: 1, y: 1 } })).toBe('Build magical sanctum');
    expect(stepLabel({ type: 'build', building: 'futuristicTech', at: { x: 1, y: 1 } })).toBe('Build Technologia futuristica');
  });

  it('verkkopelin tekstit toimivat englanniksi ja suomeksi', () => {
    const mkRoom = (seats: Partial<SeatView>[], o: Partial<RoomView> = {}): RoomView => ({
      code: 'ABCDE', phase: 'lobby', mode: 'duel', modes: ['duel', 'teams', 'ffa'], ai: true, speed: 1, mapSize: 'medium', teamSpawn: 'sides', seasons: true, dayNight: true, you: 0, customSeed: false, seed: null,
      seats: LAYOUTS[o.mode ?? 'duel'].map((team, i) => ({ kind: 'open', name: '', faction: 'brute', level: null, ready: false, connected: false, host: i === 0, ...seats[i], team })), ...o,
    });
    setLang('en');
    expect(codeProblem('ab')).toContain('5 letters');
    expect(explainError(netErrorText('noConnect', 'fi'))).toContain('The server is not responding');
    expect(translateNetError('Huone on täynnä.', 'en')).toBe('The room is full.');
    expect(translateNetError('The room is full.', 'fi')).toBe('Huone on täynnä.');
    expect(MODE_NAMES.ffa).toBe('FFA (2–6)');
    expect(TEAM_SPAWN_NAMES).toEqual({ sides: 'Teams on opposite sides', random: 'Random spawns' });
    expect(SPECTATOR_MODE_NAMES.omniscient).toBe('Full map');
    expect(SEAT_STATE.ready).toBe('Ready');
    expect(speedName(1.5)).toBe('Fast');
    expect(mapSizeName('huge')).toBe('Very large');
    expect(pausesText(1)).toBe('You can request a pause 1 more time.');
    expect(pausesText(0)).toBe('You have used all your pauses.');
    const r = mkRoom([{ kind: 'human', name: 'Alice', connected: true, host: true }, { kind: 'ai', name: 'Vaikea tekoäly', level: 'hard', connected: true, ready: true }]);
    const groups = seatGroups(r);
    expect(groups[0]!.rows[0]).toMatchObject({ title: 'Alice', note: 'you, host' });
    expect(groups[1]!.rows[0]).toMatchObject({ title: 'Bot 1', note: 'Hard AI' });
    expect(waitingFor(r)).toBe('Everyone is ready. Start the game when you like.');
    expect(matchNotice({ connection: 'online', status: { paused: { by: 0, othersMayResumeIn: 0 }, waiting: [], pausesLeft: 2 }, at: 0, lostAt: null, names: ['Alice'], you: 0 }, 0)).toMatchObject({ title: 'Paused' });
    expect(endText({ result: 'won', reason: 'king', by: null, seed: 'abc' }, 0, ['Alice', 'Bob'])).toEqual({ title: 'Victory', tone: 'voitto', reason: 'The enemy king is dead.' });
    expect(eliminatedText({ reason: 'king', by: null, allowed: { omniscient: false, own: true, follow: false } }).title).toBe('Defeat');
    expect(eliminatedText({ reason: 'resign', by: 0, allowed: { omniscient: false, own: true, follow: false } }, true).reason).toBe('You resigned the match. Your units and buildings now belong to your ally.');
    expect(rematch({ connection: 'online', room: null, error: 'Huone on täynnä.' }).text).toBe('The room is full.');
  });
});

describe('simulaation lokit ja väärennösten paljastus molemmilla kielillä', () => {
  it('simulaatio liittää jäsennellyn viestin, joka kääntyy live-vaihdossa', () => {
    setLang('en');
    const g = createGame('i18n-test', 'brute');
    const first = g.view().log[0]!;
    expect(first.text).toBe("A scout is returning with a sketch, and a sorcerer's apprentice is coming along. They will arrive once the town hall is built.");
    expect(first.msg).toEqual({ k: 'openingScout' });
    expect(formatLogMsg(first.msg!, 'fi')).toBe('Yksi tiedustelija on palaamassa piirroksen kanssa, ja velhon oppilas tulee sen mukana. Ne tulevat perille, kun päärakennus on valmis.');
  });

  it('lokiviestit ja väärennöskuvaukset kääntyvät oikein molemmille kielille', () => {
    expect(formatLogMsg({ k: 'buildingDone', what: 'manaFountain' }, 'en')).toBe('Magical sanctum complete.');
    expect(formatLogMsg({ k: 'buildingDone', what: 'manaFountain' }, 'fi')).toBe('Taian pyhäkkö valmistui.');
    expect(formatLogMsg({ k: 'buildingDone', what: 'futuristicTech' }, 'en')).toBe('Technologia futuristica complete.');
    expect(formatLogMsg({ k: 'buildingDone', what: 'futuristicTech' }, 'fi')).toBe('Technologia futuristica valmistui.');
    expect(formatLogMsg({ k: 'kingFellPlayOn' }, 'en')).toMatch(/play on/);
    expect(formatLogMsg({ k: 'kingFellPlayOn' }, 'fi')).toMatch(/jatkaa peliä/);
    expect(formatLogMsg({ k: 'allyKingFell', last: true }, 'en')).toMatch(/you both lose/);
    expect(formatLogMsg({ k: 'allyKingFell', last: true }, 'fi')).toMatch(/häviätte/);
    expect(formatLogMsg({ k: 'allyKingFell', last: false }, 'fi')).not.toMatch(/häviätte/);
    expect(formatLogMsg({ k: 'mindControlDecoy' }, 'en')).toBe('Mind control failed: target is a decoy.');
    expect(formatLogMsg({ k: 'mindControlDecoy' }, 'fi')).toBe('Mielenhallinta ei tehonnut: kohde on valejoukko.');
    expect(formatLogMsg({ k: 'unitPresumedDead', kind: 'swordsman', machine: false }, 'en')).toBe('Swordsman is presumed dead.');
    expect(formatLogMsg({ k: 'unitPresumedDead', kind: 'swordsman', machine: false }, 'fi')).toBe('Miekkamies oletetaan kuolleeksi.');
    expect(formatLogMsg({ k: 'unitPresumedDead', kind: 'catapult', machine: true }, 'en')).toBe('Catapult is presumed destroyed.');
    expect(formatLogMsg({ k: 'unitPresumedDead', kind: 'catapult', machine: true }, 'fi')).toBe('Katapultti oletetaan tuhoutuneeksi.');
    expect(formatLieMsg({
      k: 'forgerySketch', time: '1:20', by: 'me', owner: 'foe', kind: 'scout',
      addedUnits: [['sorcerer', 2]], addedHouses: [['manaFountain', 1]], goneUnits: [], goneHouses: [], painted: [[T.BRIDGE, 3]], delivered: true,
    }, 'en')).toBe("1:20 You forged the enemy scout's sketch: added 2 sorcerers and 1 magical sanctum and changed terrain (3 tiles of bridge).");
    expect(formatLieMsg({
      k: 'forgerySketch', time: '1:20', by: 'me', owner: 'foe', kind: 'scout',
      addedUnits: [['sorcerer', 2]], addedHouses: [['manaFountain', 1]], goneUnits: [], goneHouses: [], painted: [[T.BRIDGE, 3]], delivered: true,
    }, 'fi')).toBe('1:20 Väärensit vihollisen tiedustelijan piirroksen: siihen lisättiin 2 velhoa ja 1 taian pyhäkkö ja maastoa muutettiin (3 ruutua siltaa).');
    const houses = (n: number): string => formatLieMsg({
      k: 'forgerySketch', time: '1:20', by: 'foe', owner: 'me', kind: 'scout',
      addedUnits: [], addedHouses: [['barracks', n], ['farm', 1]], goneUnits: [], goneHouses: [], painted: [], delivered: true,
    }, 'fi');
    expect(houses(1)).toContain('lisättiin yhdet parakit ja 1 maatila'); // monikkosana ei saa numeroa 1
    expect(houses(2)).toContain('lisättiin 2 parakkia ja 1 maatila');
  });
});

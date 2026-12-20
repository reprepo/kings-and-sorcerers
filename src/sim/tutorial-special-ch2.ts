// Erikoisjoukkotutoriaali, luku 2: Yö ja taika. Yöisku (jätti tai vakooja) ja taikajoukko (manaaja tai säävelho) kahdessa vaiheessa.
//
// Loitsujen kohteet tulevat pieninä ryhminä (Wave), joita tulee lisää, kunnes loitsu on onnistunut. Ryhmät eivät kuulu vihollisen
// kerääntyvään armeijaan (tutorial-special-foe.ts), eikä niistä jää ketään kentälle, kun vaihe ohitetaan.
import { setTutorialClimate } from './climate';
import { CORPSES } from './data';
import { startCourier } from './messengers';
import { makeOrder } from './orders';
import { centreOf } from './places';
import { drawBuildings } from './scouts';
import { COMBAT_SOLDIERS, findFreeBuildSpot, rescueUnitsFromIce } from './tutorial-kit';
import { chk, type SpecialKit, type SpecialStep, type StepNeed } from './tutorial-special-kit';
import {
  BRIDGE_EAST, BRIDGE_WEST, DEPOT, NARROWS, NARROWS_EAST, NARROWS_WEST, OUTPOST, PLAYER_BASE, SANCTUM_SPOT, TECH_SPOT, TRAP_SPOT, WALL_X, YARD,
} from './tutorial-special-map';
import { T, TPS, type BuildingKind, type Faction, type TutorialChecklistItem, type UnitKind, type Vec } from './types';
import { CORPSE_WEAPON } from './units';
import { soaked, spellMud, spellWind } from './weather';
import { dist, tileOf, vec, type Courier, type Unit } from './world';

const s = (seconds: number): number => Math.round(seconds * TPS);
const PAUSE = s(8);          // näin pitkän tauon jälkeen loitsun seuraava kohde tulee
const NUDGE = s(5);          // joutilaaksi jäänyt hyökkääjä saa käskynsä uudestaan näin usein
const MANA_FEED = 4;         // manaa sekunnissa tavallisen palautumisen lisäksi
const NEAR_BRIDGE = 14;      // taikajoukko on näin lähellä siltaa, kun sillan yli tulevat kohteet lähtevät liikkeelle
const CROSSERS = 3;          // näin monta vie jääsiltaa pitkin joen yli
const FOE_START: Vec = { x: BRIDGE_EAST.x + 5, y: BRIDGE_EAST.y }; // sillan yli tulevat kohteet lähtevät täältä, leirin länsipuolelta
const HOME_TARGET: Vec = { x: 31, y: 45 };                         // oma jousitorni: tänne hyökkääjät jatkavat sillalta
const GATE_VIEW: Vec = { x: WALL_X - 4.5, y: 47.5 };               // tästä vakooja näkee muurin portin myös yöllä

export function chapterTwo(faction: Faction): SpecialStep[] {
  return faction === 'brute'
    ? [giantStep(), necromancerStep(), corpseStep()]
    : [spyStep(), iceStep(), stormStep()];
}

// ---- Yhteiset ----

const spotOf = (k: SpecialKit, kind: BuildingKind, otherwise: Vec): Vec => {
  const b = k.building(kind);
  return b ? centreOf(b) : otherwise;
};
const soldiers = (k: SpecialKit): Unit[] => k.own().filter((u) => COMBAT_SOLDIERS.has(u.kind));
const nightFalls = (k: SpecialKit): void => setTutorialClimate(k.w, 'summer', true, { announce: true });
/** Päivä palaa, kun yöisku on ohi: seuraavan vaiheen alussa, oli isku tehty tai ohitettu. */
const dayBreaks = (k: SpecialKit): void => { if (k.w.climate.isNight) setTutorialClimate(k.w, 'summer', false, { announce: true }); };

/** Joki pohjoiseen ja tie sillalta vartioleiriin: tuntemattoman joen yli joukot yrittäisivät suoraan ja jäisivät rantaan. */
function showRiver(k: SpecialKit): void {
  for (let y = 8; y <= 40; y += 8) k.reveal({ x: NARROWS.x, y }, 9);
  k.reveal({ x: 53, y: 37 }, 8);
}

/** Käsikirjoitettu vihollisryhmä: hyökkää annettuun paikkaan, ja uusi tulee tauon jälkeen. */
class Wave {
  private ids: number[] = [];
  private goneAt = -1e9;

  /** Elossa olevat. Hallittu ei ole hetkeen vihollinen, mutta se palaa vielä. */
  units(k: SpecialKit): Unit[] { return k.alive(this.ids); }
  /** Onko ryhmä poissa ja tauko pidetty. */
  due(k: SpecialKit, pause = PAUSE): boolean {
    if (this.units(k).length > 0) { this.goneAt = k.w.tick; return false; }
    return k.w.tick - this.goneAt >= pause;
  }
  send(k: SpecialKit, kinds: readonly UnitKind[], from: Vec, to: Vec, hp = 1): void {
    const us = kinds.map((kind) => k.spawnFoe(kind, from, { hp, hold: false, leash: null }));
    this.ids = us.map((u) => u.id);
    this.goneAt = k.w.tick;
    k.orderFoe(us, { kind: 'attack', points: [to] });
  }
  /** Ryhmä ilman käskyä: se jää paikalleen. */
  post(k: SpecialKit, kinds: readonly UnitKind[], at: Vec, hp: number): Unit[] {
    const us = kinds.map((kind) => k.spawnFoe(kind, at, { hp, leash: 5 }));
    this.ids = us.map((u) => u.id);
    this.goneAt = k.w.tick;
    return us;
  }
  /** Perille päässyt tai pysähtynyt jatkaa hyökkäystä. */
  press(k: SpecialKit, to: Vec): void {
    if (k.w.tick % NUDGE !== 0) return;
    k.orderFoe(this.units(k).filter((u) => !u.active && !u.current && u.target === 0), { kind: 'attack', points: [to] });
  }
  clear(k: SpecialKit): void { k.remove(this.ids); this.ids = []; }
}

/** Kielletyt taiat, pyhäkkö ja taikajoukko: vaiheiden 7 ja 8 yhteinen alku. */
const mageNeeds = (k: SpecialKit): StepNeed[] => [{ kind: 'blacksmith', n: 1 }, ...k.researchNeeds('forbiddenMagic'), { kind: 'manaFountain', n: 1 }, { kind: k.kinds.mage, n: 1 }];
function giveMage(k: SpecialKit): void {
  k.ensureBuilding('blacksmith', TECH_SPOT);
  k.learn('forbiddenMagic');
  k.ensureBuilding('manaFountain', SANCTUM_SPOT);
  k.ensureUnits(k.kinds.mage, 1, SANCTUM_SPOT);
}
const mageNear = (k: SpecialKit, at: Vec, r: number): boolean => k.own(k.kinds.mage).some((u) => dist(u, at) <= r);

/** Vaiheen kortin alku, kun pyhäkkö tai taikajoukko puuttuu (myös, jos se on menetetty). */
function mageChecks(k: SpecialKit, en: string, fi: string): TutorialChecklistItem[] {
  return [
    chk('sanctum', k.hasDone('manaFountain'), 'Build a Magical Sanctum', 'Rakenna taian pyhäkkö'),
    chk('mage', k.count(k.kinds.mage) > 0, `Train a ${en} at the Sanctum`, `Kouluta pyhäkössä ${fi}`),
  ];
}
const mageSpot = (k: SpecialKit): { at: Vec; radius: number; key: string } =>
  k.researchSpot('forbiddenMagic') ?? ({ at: spotOf(k, 'manaFountain', SANCTUM_SPOT), radius: 5, key: k.hasDone('manaFountain') ? 'special-mage-train' : 'special-mage-sanctum' });

// ---- 6. Yöisku ----

/** Brute: jätti murskaa vartioleirin. */
function giantStep(): SpecialStep {
  let camp: number[] = [], guards: number[] = [];
  const left = (k: SpecialKit): number => k.w.buildings.filter((b) => camp.includes(b.id) && b.hp > 0).length;
  return {
    id: 'night_raid',
    enter(k) {
      nightFalls(k);
      const sites: readonly [BuildingKind, number, number][] = [['archerTower', 57, 24], ['farm', 54, 26], ['lumberMill', 58, 28]];
      camp = sites.map(([kind, x, y]) => { const at = findFreeBuildSpot(k.w, kind, { x, y }); return k.raiseFoe(kind, at.x, at.y).id; });
      guards = (['swordsman', 'swordsman', 'spearman'] as const).map((kind) => k.spawnFoe(kind, { x: DEPOT.x - 1, y: DEPOT.y + 3 }, { leash: 6 }).id);
      // Leiri on jo kartalla, jotta yön iskun voi käskeä suoraan sinne.
      showRiver(k);
      k.reveal(DEPOT, 8);
      const b = k.me.belief!;
      drawBuildings(k.w, b.chart, 0, DEPOT, 8);
      b.chartVersion++;
    },
    needs: () => [{ kind: 'blacksmith', n: 1 }, { kind: 'barracks', n: 1 }, { kind: 'giant', n: 1 }, { kind: 'messenger', n: 1 }],
    done: (k) => k.count('giant') > 0 && left(k) === 0,
    skip(k) {
      k.ensureBuilding('blacksmith', TECH_SPOT);
      k.ensureUnits('giant', 1, YARD);
      for (const b of k.w.buildings.filter((o) => camp.includes(o.id))) k.raze(b);
      k.remove(guards);
      for (const id of camp) k.me.belief!.chart.buildings.delete(id);
      k.reveal(DEPOT, 8);
    },
    card(k) {
      const trained = k.count('giant') > 0, gone = camp.length - left(k);
      return {
        titleEn: 'Night raid: the Giant', titleFi: 'Yöisku: jätti',
        bodyEn: 'Night has fallen, and everyone sees less. Train a Giant at the Barracks and attack [A] the enemy watch camp beyond the river with the Giant and your soldiers. A Giant deals 2.5× damage to buildings and draws the fire away from your soldiers.',
        bodyFi: 'Yö on laskeutunut, ja kaikki näkevät lyhyemmälle. Kouluta parakeissa jätti ja hyökkää [A] sen ja sotilaiden kanssa joen takana olevaan vartioleiriin. Jätti tekee rakennuksiin 2,5-kertaisen vahingon ja vetää tulen pois sotilailtasi.',
        tipEn: 'The Giant’s blows also hit your own units, so keep your soldiers a few steps away from it. Pigeons do not fly at night: if the raiders are out of command radius, a Messenger carries the order.',
        tipFi: 'Jätin iskut osuvat myös omiin, joten pidä sotilaat muutaman askeleen päässä siitä. Kyyhky ei lähde yöllä: jos iskujoukko on käskyalueen ulkopuolella, käskyn vie viestinviejä.',
        checklist: [
          chk('raider', trained, 'Train a Giant at the Barracks', 'Kouluta parakeissa jätti'),
          chk('smash', left(k) === 0, `Destroy the buildings of the watch camp (${gone}/${camp.length})`, `Tuhoa vartioleirin rakennukset (${gone}/${camp.length})`),
        ],
        spotlight: trained
          ? { at: DEPOT, radius: 6, key: 'special-night-depot' }
          : { at: spotOf(k, 'barracks', PLAYER_BASE), radius: 5, key: 'special-night-train' },
      };
    },
  };
}

/** Noble: vakooja käy muurin portilla ja tuo piirroksen. */
function spyStep(): SpecialStep {
  const carrying = new Set<number>(); // vakoojat, joiden piirroksessa portti on
  let home = false;
  const drewGate = (u: Unit): boolean => [...(u.sketch?.buildings.values() ?? [])].some((b) => b.kind === 'gate' && b.x === WALL_X);
  return {
    id: 'night_raid',
    enter(k) { nightFalls(k); showRiver(k); },
    tick(k) {
      for (const u of k.own('spy')) {
        if (drewGate(u)) carrying.add(u.id);
        else if (carrying.has(u.id)) home = true; // piirros on luovutettu
      }
    },
    needs: () => [{ kind: 'blacksmith', n: 1 }, { kind: 'barracks', n: 1 }, { kind: 'spy', n: 1 }, { kind: 'messenger', n: 1 }],
    done: () => home,
    skip(k) {
      k.ensureBuilding('blacksmith', TECH_SPOT);
      k.ensureUnits('spy', 1, YARD);
      k.reveal(GATE_VIEW, 8);
      const b = k.me.belief!;
      drawBuildings(k.w, b.chart, 0, GATE_VIEW, 8);
      b.chartVersion++;
    },
    card(k) {
      const trained = home || k.count('spy') > 0, seen = home || k.own('spy').some((u) => carrying.has(u.id));
      return {
        titleEn: 'Night raid: the Spy', titleFi: 'Yöisku: vakooja',
        bodyEn: 'Night has fallen, and everyone sees less. Train a Spy at the Barracks and send it past the enemy camp to the gate of the fortress wall. It draws everything it sees and brings the sketch home by itself.',
        bodyFi: 'Yö on laskeutunut, ja kaikki näkevät lyhyemmälle. Kouluta parakeissa vakooja ja lähetä se vihollisen leirin ohi linnoituksen muurin portille. Se piirtää kaiken näkemänsä ja tuo piirroksen itse kotiin.',
        tipEn: 'At night a Spy is never noticed. By day, the enemy King and towers notice it within 3 tiles. Pigeons do not fly at night: if you change the order on the way, a Messenger carries it.',
        tipFi: 'Yöllä vakoojaa ei huomata lainkaan. Päivällä vihollisen kuningas ja tornit huomaavat sen 3 ruudun päästä. Kyyhky ei lähde yöllä: jos muutat käskyä matkan aikana, sen vie viestinviejä.',
        checklist: [
          chk('raider', trained, 'Train a Spy at the Barracks', 'Kouluta parakeissa vakooja'),
          chk('sneak', seen, 'Sneak to the gate of the fortress wall', 'Hiivi linnoituksen muurin portille'),
          chk('home', home, 'Wait for the Spy to bring its sketch home', 'Odota, että vakooja tuo piirroksen kotiin'),
        ],
        spotlight: !trained
          ? { at: spotOf(k, 'barracks', PLAYER_BASE), radius: 5, key: 'special-night-train' }
          : !seen ? { at: GATE_VIEW, radius: 5, key: 'special-night-gate' } : { at: spotOf(k, 'main', PLAYER_BASE), radius: 6, key: 'special-night-home' },
      };
    },
  };
}

// ---- 7. Taikajoukko, osa 1 ----

/** Brute: manaaja nostaa kaatuneen, ja automaattinosto kytketään päälle. */
function necromancerStep(): SpecialStep {
  const patrol = new Wave();
  let raised = false, auto = false;
  return {
    id: 'magic_one',
    enter(k) { dayBreaks(k); },
    tick(k) {
      k.feedMana('necromancer', MANA_FEED);
      const mages = k.own('necromancer');
      raised ||= k.w.units.some((u) => u.raised && u.owner === 0 && !u.dead);
      auto ||= mages.some((u) => u.autocast.raiseDead);
      const at = mages[0];
      if (!at) return;
      patrol.press(k, dist(at, YARD) < 20 ? vec(at) : YARD);
      // Kaatuneet katoavat minuutissa: uusi partio tulee, jos yhtään ei ole enää manaajan lähellä.
      if (!raised && patrol.due(k) && !k.w.corpses.some((c) => c.until - k.w.tick > s(10) && dist(c, at) <= 15)) {
        patrol.send(k, ['spearman', 'spearman', 'spearman'], OUTPOST, YARD, 0.5);
      }
    },
    needs: mageNeeds,
    done: () => raised && auto,
    skip(k) { giveMage(k); patrol.clear(k); },
    card(k) {
      const ready = k.count('necromancer') > 0;
      return {
        titleEn: 'Necromancer: raise the fallen', titleFi: 'Manaaja: nosta kaatuneet',
        bodyEn: 'Research Forbidden magic [M] at the Tower of knowledge, build a Magical Sanctum and train a Necromancer. A small enemy patrol then attacks your base: defeat it. Select the Necromancer, press Raise dead [J] and click a fallen unit. Then turn on automatic raising: right-click the Raise dead button, or press Shift+C.',
        bodyFi: 'Kehitä viisaiden tornissa Kielletyt taiat [M], rakenna taian pyhäkkö ja kouluta manaaja. Silloin pieni vihollispartio hyökkää tukikohtaasi: lyö se. Valitse manaaja, paina Nosta kaatunut [J] ja klikkaa kaatunutta. Kytke sitten automaattinosto: klikkaa Nosta kaatunut -nappia oikealla tai paina Shift+C.',
        tipEn: 'Skeletons follow the Necromancer for 60 seconds, at most five at a time. The fallen stay on the ground for 60 seconds. Your own fallen can be raised too.',
        tipFi: 'Luurangot seuraavat manaajaa 60 sekuntia, ja niitä voi olla viisi manaajaa kohti. Kaatuneet pysyvät maassa 60 sekuntia. Myös omat kaatuneet voi nostaa.',
        checklist: [
          ...k.researchChecks('forbiddenMagic', 'Forbidden magic', 'Kielletyt taiat'),
          ...mageChecks(k, 'Necromancer', 'manaaja'),
          chk('raise', raised, 'Raise a fallen unit as a skeleton', 'Nosta kaatunut luurangoksi'),
          chk('auto', auto, 'Turn on automatic raising', 'Kytke automaattinosto'),
        ],
        spotlight: ready ? { at: YARD, radius: 6, key: 'special-raise' } : mageSpot(k),
      };
    },
  };
}

/** Noble: jääsilta joen kapeikkoon ja sumu ruutikärryjen päälle. */
function iceStep(): SpecialStep {
  const carts = new Wave(), onIce = new Set<number>(), across = new Set<number>();
  let frozen = false, fogged = false, cleared = false, calledAt = 0;
  const crossed = (): boolean => across.size >= CROSSERS;
  return {
    id: 'magic_one',
    enter(k) { dayBreaks(k); },
    tick(k) {
      k.feedMana('weatherMage', MANA_FEED);
      saveFromIce(k);
      frozen ||= k.w.spellAreas.some((a) => a.kind === 'iceBridge' && dist(a, NARROWS) < 8);
      if (frozen && !crossed()) {
        for (const u of k.own()) {
          const tile = k.w.ground[0]![tileOf(u, k.w.mapSize)];
          if (tile === T.ICE) onIce.add(u.id);
          else if (onIce.has(u.id)) { if (u.x > NARROWS.x) across.add(u.id); else onIce.delete(u.id); }
        }
      }
      if (!crossed() || cleared) return;
      carts.press(k, HOME_TARGET);
      const live = carts.units(k);
      if (live.some((u) => soaked(k.w, u))) fogged = true;
      if (fogged) { cleared = live.length === 0; return; }
      // Kärryt lähtevät vasta, kun säävelho on sillalla, ja siitä on hetki aikaa valmistautua.
      if (!mageNear(k, BRIDGE_WEST, NEAR_BRIDGE)) { calledAt = 0; return; }
      calledAt ||= k.w.tick;
      if (k.w.tick - calledAt >= s(10) && carts.due(k)) carts.send(k, ['powderCart', 'powderCart'], FOE_START, TRAP_SPOT);
    },
    needs(k) {
      const missing = crossed() ? 0 : CROSSERS - soldiers(k).length;
      return [...mageNeeds(k), ...(missing > 0 ? [{ kind: 'spearman', n: k.count('spearman') + missing } as const] : [])];
    },
    done: () => cleared,
    skip(k) { giveMage(k); carts.clear(k); endSpells(k); },
    card(k) {
      const ready = k.count('weatherMage') > 0, n = Math.min(CROSSERS, across.size), over = crossed();
      const near = mageNear(k, BRIDGE_WEST, NEAR_BRIDGE), alive = carts.units(k).length;
      const ice = {
        bodyEn: 'Research Forbidden magic [M] at the Tower of knowledge, build a Magical Sanctum and train a Weather Mage. Take the mage, your King or a Commander and at least 3 soldiers to the narrow spot of the river in the north. Press Ice bridge [J], click the middle of the river, and send the soldiers across at once: the bridge melts in 20 seconds.',
        bodyFi: 'Kehitä viisaiden tornissa Kielletyt taiat [M], rakenna taian pyhäkkö ja kouluta säävelho. Vie säävelho, kuningas tai komentaja ja ainakin 3 sotilasta joen kapeaan kohtaan pohjoiseen. Paina Jääsilta [J], klikkaa keskelle jokea ja lähetä sotilaat heti yli: silta sulaa 20 sekunnissa.',
        tipEn: 'In a match, everyone still on the ice drowns when it melts. Here they are pulled ashore. The mage must stand on land when casting.',
        tipFi: 'Ottelussa kaikki jäällä olevat hukkuvat, kun se sulaa. Täällä heidät vedetään rantaan. Säävelhon pitää loitsiessaan seistä maalla.',
      };
      const fog = {
        bodyEn: near
          ? 'Enemy Powder carts are coming over the bridge! Press Fog [U] and click the road at the west end of the bridge, so that the carts drive into it. Wet powder does not explode. Let your soldiers destroy the carts while the fog lasts.'
          : 'The enemy is sending Powder carts over the main bridge. Bring the Weather Mage and a few soldiers to its west end. The carts set off once the mage is there.',
        bodyFi: near
          ? 'Vihollisen ruutikärryt tulevat sillan yli! Paina Sumu [U] ja klikkaa tietä sillan länsipäässä niin, että kärryt ajavat sumuun. Märkä ruuti ei räjähdä. Anna sotilaiden tuhota kärryt sumun aikana.'
          : 'Vihollinen lähettää ruutikärryjä pääsillan yli. Tuo säävelho ja muutama sotilas sillan länsipäähän. Kärryt lähtevät, kun säävelho on siellä.',
        tipEn: 'Fog lasts 25 seconds and covers 4 tiles in every direction. It also shortens the sight of your own units.',
        tipFi: 'Sumu kestää 25 sekuntia ja peittää 4 ruutua joka suuntaan. Se lyhentää myös omien näköä.',
      };
      return {
        titleEn: 'Weather Mage: ice and fog', titleFi: 'Säävelho: jää ja sumu',
        ...(over ? fog : ice),
        checklist: [
          ...k.researchChecks('forbiddenMagic', 'Forbidden magic', 'Kielletyt taiat'),
          ...mageChecks(k, 'Weather Mage', 'säävelho'),
          chk('ice', frozen, 'Cast an Ice bridge at the narrow spot', 'Tee jääsilta kapeaan kohtaan'),
          chk('cross', over, `Send soldiers across the ice (${n}/${CROSSERS})`, `Vie sotilaita jään yli (${n}/${CROSSERS})`),
          chk('fog', fogged, 'Catch the Powder carts in Fog', 'Peitä ruutikärryt sumuun'),
          chk('carts', cleared, fogged ? `Destroy the wet carts (${alive} left)` : 'Destroy the wet carts', fogged ? `Tuhoa märät kärryt (${alive} jäljellä)` : 'Tuhoa märät kärryt'),
        ],
        spotlight: !ready ? mageSpot(k)
          : over ? { at: BRIDGE_WEST, radius: 5, key: 'special-fog' }
            : { at: frozen ? NARROWS_EAST : NARROWS_WEST, radius: 4.5, key: frozen ? 'special-ice-east' : 'special-ice-west' },
      };
    },
  };
}

/** Sulava jää ei hukuta tutoriaalissa ketään: viimeisillä askelilla kaikki nostetaan rantaan. */
function saveFromIce(k: SpecialKit): void {
  if (k.w.spellAreas.some((a) => a.kind === 'iceBridge' && a.until - k.w.tick <= 2)) rescueUnitsFromIce(k.w);
}
/** Ohitus: pelaajan loitsut loppuvat seuraavalla askeleella. */
function endSpells(k: SpecialKit): void {
  rescueUnitsFromIce(k.w);
  for (const a of k.w.spellAreas) a.until = k.w.tick;
}

// ---- 8. Taikajoukko, osa 2 ----

/** Brute: ruumiin räjäytys ja kuolleen muisti. */
function corpseStep(): SpecialStep {
  const camp = new Wave(), rider = new Wave();
  let blasted = false, read = false, bareSince = 0;
  /** Edellisen askeleen kaatuneet ja ryhmä: niistä nähdään, mitä loitsu teki. */
  let before: { corpses: Vec[]; foes: { id: number; at: Vec; hp: number }[] } = { corpses: [], foes: [] };
  let load: Courier['todo'] = []; // viestinviejän kirjeen saajat
  let graves: Vec[] = [], sent = false; // kaatuneiden viestinviejien paikat

  /** Osuiko ruumiin räjäytys vihollisiin. Räjähdyksen paikka on täsmälleen kadonneen kaatuneen paikka. */
  const hitFoes = (k: SpecialKit): boolean => k.w.hits.some((h) => h.kind === 'fireball' && dist(h.from, h.to) === 0
    && before.corpses.some((c) => dist(c, h.to) === 0) && !k.w.corpses.some((c) => dist(c, h.to) === 0)
    && before.foes.some((f) => dist(f.at, h.to) <= CORPSE_WEAPON.splash + 0.8 && (k.w.byId.get(f.id)?.hp ?? 0) < f.hp));

  /** Vihollisen partio seisoo kaatuneen toverinsa ympärillä. */
  const mourners = (k: SpecialKit): void => {
    const us = camp.units(k), near = mageNear(k, OUTPOST, 10);
    const corpse = k.w.corpses.some((c) => us.some((u) => dist(u, c) <= 2));
    bareSince = corpse ? k.w.tick : bareSince || k.w.tick;
    if (us.length < 3) {
      if (us.length === 0 ? camp.due(k) : !near && k.w.tick - bareSince > PAUSE) {
        camp.clear(k);
        camp.post(k, ['swordsman', 'spearman', 'spearman', 'swordsman', 'spearman'], OUTPOST, 0.6);
        lay(k);
      }
    } else if (!corpse && k.w.tick - bareSince >= (near ? s(15) : 1)) lay(k);
  };
  const lay = (k: SpecialKit): void => {
    const us = camp.units(k), tick = k.w.tick;
    const c = us.reduce((sum, u) => ({ x: sum.x + u.x / us.length, y: sum.y + u.y / us.length }), { x: 0, y: 0 });
    const at = us.reduce((best, u) => (dist(u, c) < dist(best, c) ? u : best));
    k.w.corpses.push({ id: k.foe.ids.next++, kind: 'spearman', owner: 1, x: at.x + 0.3, y: at.y + 0.2, tick, until: tick + CORPSES.seconds * TPS, courier: null, sketch: null });
    bareSince = tick;
  };

  /** Haavoittunut viestinviejä tuo hyökkäyskäskyä sillan yli ja kaatuu sen länsipäähän. */
  const messenger = (k: SpecialKit): void => {
    const [m] = rider.units(k);
    if (m) {
      // Kaatuu sillan länsipäässä. Jos pelaajan muuri sulkee tien, viestinviejä kääntyy kotiin: silloin se kaatuu siihen kirje mukanaan.
      const c = m.courier, back = c?.home === true && m.x <= BRIDGE_EAST.x;
      if (back) { c.home = false; c.todo = load; }
      if (!m.thrall && (m.x <= BRIDGE_WEST.x || !c || back)) { m.hp = 0; m.dead = true; }
      return;
    }
    if (k.w.corpses.some((c) => c.kind === 'messenger' && c.owner === 1 && c.courier) || !rider.due(k, sent ? PAUSE : s(3))) return;
    sent = true;
    rider.post(k, ['messenger'], FOE_START, 0.4);
    const u = rider.units(k)[0]!;
    k.setLeash(u, null);
    // Käsky on leirin armeijalle. Viestinviejä etsii sitä länsirannalta, jotta se kulkee sillan yli.
    const army = k.army.units().filter((a) => !a.dead).slice(0, 12), to = army.length > 0 ? army : [k.foe.king];
    const order = makeOrder(k.w, 1, { kind: 'attack', points: [PLAYER_BASE], unitIds: to.map((a) => a.id) }, to.map((a) => ({ id: a.id, kind: a.kind, x: a.x, y: a.y })), k.w.ground[1]!);
    startCourier(k.w, u, order, to.map((a) => ({ id: a.id, kind: a.kind, at: { x: 33.5, y: 47.5 }, route: [] })));
    load = [...u.courier!.todo];
  };
  const gotLetter = (k: SpecialKit): boolean => k.me.belief!.readLetters.some((l) => l.kind === 'messenger' && k.w.tick - l.tick < 5 && graves.some((g) => dist(g, l.at) < 0.3));

  return {
    id: 'magic_two',
    tick(k) {
      k.feedMana('necromancer', MANA_FEED);
      if (!blasted) {
        blasted = hitFoes(k);
        if (!blasted) mourners(k);
      } else {
        const fallen = k.w.corpses.filter((c) => c.kind === 'messenger' && c.owner === 1);
        if (fallen.length > 0) graves = fallen.map(vec);
        read ||= gotLetter(k);
        if (!read) messenger(k);
      }
      before = { corpses: k.w.corpses.map(vec), foes: camp.units(k).map((u) => ({ id: u.id, at: vec(u), hp: u.hp })) };
    },
    needs: mageNeeds,
    done: () => blasted && read,
    skip(k) { giveMage(k); camp.clear(k); rider.clear(k); },
    card(k) {
      const ready = k.count('necromancer') > 0;
      const blast = {
        bodyEn: 'An enemy patrol has gathered around a fallen comrade at the old outpost. Take the Necromancer there with your soldiers and your King or a Commander. Press Corpse blast [U] and click the fallen unit in the middle of them.',
        bodyFi: 'Vihollispartio on kokoontunut kaatuneen toverinsa ympärille vanhalle etuvartiolle. Vie manaaja sinne sotilaiden ja kuninkaan tai komentajan kanssa. Paina Ruumiin räjäytys [U] ja klikkaa kaatunutta vihollisten keskellä.',
        tipEn: 'Cast the blast from a distance: automatic raising would use the fallen unit first. You can turn it off with Shift+C. The blast also hurts your own units.',
        tipFi: 'Räjäytä kaukaa: automaattinosto ehtisi muuten nostaa kaatuneen ensin. Sen saa pois päältä näppäimillä Shift+C. Räjähdys vahingoittaa myös omia.',
      };
      const memory = {
        bodyEn: 'A wounded enemy Messenger is riding over the bridge and falls at its west end. Take the Necromancer there, press Memory of the dead [N] and click the Messenger. You then read the order it was carrying: where the army in the enemy camp is going to attack.',
        bodyFi: 'Haavoittunut vihollisen viestinviejä ratsastaa sillan yli ja kaatuu sen länsipäähän. Vie manaaja sinne, paina Kuolleen muisti [N] ja klikkaa viestinviejää. Saat luettavaksesi sen käskyn: minne vihollisen leirin armeija aikoo hyökätä.',
        tipEn: 'The memory also works on a fallen Scout or Spy: you get its map. Automatic raising leaves fallen messengers alone.',
        tipFi: 'Muisti toimii myös kaatuneeseen tiedustelijaan ja vakoojaan: saat sen kartan. Automaattinosto jättää kaatuneet viestinviejät rauhaan.',
      };
      return {
        titleEn: 'Necromancer: blast and memory', titleFi: 'Manaaja: räjäytys ja muisti',
        ...(blasted ? memory : blast),
        checklist: [
          ...(ready ? [] : mageChecks(k, 'Necromancer', 'manaaja')),
          chk('blast', blasted, 'Blow up a fallen unit next to enemies', 'Räjäytä kaatunut vihollisten keskellä'),
          chk('memory', read, 'Read the order of the fallen Messenger', 'Lue kaatuneen viestinviejän käsky'),
        ],
        spotlight: !ready ? mageSpot(k) : blasted
          ? { at: BRIDGE_WEST, radius: 5, key: 'special-memory' }
          : { at: OUTPOST, radius: 5, key: 'special-blast' },
      };
    },
  };
}

/** Noble: muta hyökkääjien alle, vastatuuli ja salama lentävään vaunuun. */
function stormStep(): SpecialStep {
  const raid = new Wave(), air = new Wave();
  let muddy = false, windy = false, struck = false, downed = false, calledAt = 0;
  return {
    id: 'magic_two',
    tick(k) {
      k.feedMana('weatherMage', MANA_FEED);
      saveFromIce(k);
      raid.press(k, HOME_TARGET);
      air.press(k, HOME_TARGET);
      if (!mageNear(k, BRIDGE_WEST, NEAR_BRIDGE)) calledAt = 0;
      else calledAt ||= k.w.tick;
      const ready = calledAt > 0 && k.w.tick - calledAt >= s(5);
      if (!muddy) {
        muddy = raid.units(k).some((u) => spellMud(k.w, u));
        if (!muddy && ready && raid.due(k)) raid.send(k, ['swordsman', 'swordsman', 'spearman', 'swordsman'], FOE_START, TRAP_SPOT, 0.7);
        return;
      }
      const [wagon] = air.units(k);
      if (wagon) {
        windy ||= spellWind(k.w, wagon) < 1;
        struck ||= k.w.hits.some((h) => h.kind === 'lightning' && dist(h.to, wagon) < 1);
        return;
      }
      // Salama on voinut myös pudottaa vaunun tällä askeleella.
      struck ||= k.w.fallen.some((u) => u.kind === 'flyingWagon' && u.owner === 1 && k.w.hits.some((h) => h.kind === 'lightning' && dist(h.to, u) < 1));
      downed = windy && struck;
      if (!downed && ready && air.due(k)) air.send(k, ['flyingWagon'], FOE_START, TRAP_SPOT);
    },
    needs: mageNeeds,
    done: () => muddy && downed,
    skip(k) { giveMage(k); raid.clear(k); air.clear(k); endSpells(k); },
    card(k) {
      const ready = k.count('weatherMage') > 0, near = mageNear(k, BRIDGE_WEST, NEAR_BRIDGE);
      const mud = {
        bodyEn: near
          ? 'Enemy soldiers are coming over the bridge. Press Mud [N] and click the west end of the bridge, so that they wade into it. In mud everyone moves 35% slower, and your archers get more time to shoot.'
          : 'The enemy is sending soldiers over the main bridge. Bring the Weather Mage and your soldiers to its west end. The attackers set off once the mage is there.',
        bodyFi: near
          ? 'Vihollisen sotilaita tulee sillan yli. Paina Muta [N] ja klikkaa sillan länsipäätä niin, että he kahlaavat siihen. Mudassa kaikki kulkevat 35 % hitaammin, ja jousimiehesi ehtivät ampua enemmän.'
          : 'Vihollinen lähettää sotilaita pääsillan yli. Tuo säävelho ja sotilaasi sen länsipäähän. Hyökkääjät lähtevät, kun säävelho on siellä.',
        tipEn: 'Mud lasts 25 seconds. It also slows down your own soldiers, so let the enemy come to you.',
        tipFi: 'Muta kestää 25 sekuntia. Se hidastaa myös omia sotilaita, joten anna vihollisen tulla luoksesi.',
      };
      const wind = {
        bodyEn: 'A Flying wagon is coming to bomb your base! Press Headwind [W] and click it: the wind slows it down. Then press Lightning [K] and click the wagon. Shoot it down with Lightning and your archers.',
        bodyFi: 'Lentävä vaunu tulee pommittamaan tukikohtaasi! Paina Vastatuuli [W] ja klikkaa sitä: tuuli hidastaa vaunua. Paina sitten Salama [K] ja klikkaa vaunua. Pudota se salamoilla ja jousimiehillä.',
        tipEn: 'Headwind slows flying units and ships by 40%, including your own. If the wagon is destroyed too soon, another one comes.',
        tipFi: 'Vastatuuli hidastaa lentäviä ja laivoja 40 %, myös omia. Jos vaunu tuhoutuu liian aikaisin, uusi tulee.',
      };
      return {
        titleEn: 'Weather Mage: mud, wind and lightning', titleFi: 'Säävelho: muta, tuuli ja salama',
        ...(muddy ? wind : mud),
        checklist: [
          ...(ready ? [] : mageChecks(k, 'Weather Mage', 'säävelho')),
          chk('mud', muddy, 'Slow the attackers with Mud', 'Hidasta hyökkääjiä mudalla'),
          chk('wind', windy, 'Slow the Flying wagon with Headwind', 'Hidasta lentävää vaunua vastatuulella'),
          chk('lightning', struck, 'Strike it with Lightning', 'Iske siihen salamalla'),
          chk('down', downed, 'Shoot the Flying wagon down', 'Pudota lentävä vaunu'),
        ],
        spotlight: !ready ? mageSpot(k) : { at: BRIDGE_WEST, radius: 5, key: muddy ? 'special-storm' : 'special-mud' },
      };
    },
  };
}

// Erikoisjoukkotutoriaali, luku 1: Joelle. Viestikyyhky, pudonnut kirje, viisaiden torni, talli ja kentauri sekä kilpimies.
import { startCourier } from './messengers';
import { centreOf } from './places';
import { makeOrder } from './orders';
import { drawBuildings } from './scouts';
import { COMBAT_SOLDIERS } from './tutorial-kit';
import { BRIDGE_EAST, BRIDGE_MID, BRIDGE_WEST, CAMP, OUTPOST, PLAYER_BASE, TECH_SPOT, VANGUARD, VANGUARD_SAFE, YARD } from './tutorial-special-map';
import { chk, type SpecialKit, type SpecialStep, type StepNeed } from './tutorial-special-kit';
import { TPS, type BuildingKind, type Faction, type UnitKind, type Vec } from './types';
import { dist, maxHpOf, vec, type Courier, type FallenLetter, type Unit } from './world';

/** Etujoukon saartajat: sen näkökentän ulkopuolella, kulku luoteeseen joelle on auki. */
const SIEGE: readonly [UnitKind, Vec][] = [
  ['swordsman', { x: 63.5, y: 65.5 }], ['spearman', { x: 65.5, y: 72.5 }], ['swordsman', { x: 62.5, y: 80.5 }], ['spearman', { x: 50.5, y: 81.5 }],
];
const GARRISON = 4;       // etuvartion miekkamiehet
const CENTAURS = 3;
const BEARERS = 2;
const BRIDGE_GUARDS = 5;  // sillan itäpään jousimiehet
const FENCE_Y = 33;       // etuvartion aitaus tukikohdan puolella, aukko keskellä
const FENCE_X: readonly number[] = [28, 29, 30, 31, 34, 35, 36];
const RELIEF: Vec = { x: 30.5, y: 12.5 }; // täältä pohjoisesta tulee uusi vartio etuvartioon

/** Vihollisen kyyhky tulee idästä ja kiertää joen länsirannalla, juuri jousitornin kantaman ulkopuolella. */
const BIRD_FROM: Vec = { x: 57.5, y: 38.5 };
const BIRD_LOOP: readonly Vec[] = [{ x: 38.5, y: 41.5 }, { x: 38.5, y: 53.5 }];
export const AMBUSH: Vec = { x: 36.5, y: 47.5 }; // tästä jousimiehet osuvat kyyhkyyn mutta sillan vartijat eivät heihin
const FIRST_BIRD = 4 * TPS, NEXT_BIRD = 5 * TPS;

/** Luvun vaiheiden yhteinen tieto: ketkä kuuluvat etujoukkoon ja ketkä ovat minkäkin paikan vihollisia. */
interface Cast { vanguard: number[]; siege: number[]; garrison: number[]; guards: number[] }

const spotOf = (k: SpecialKit, kind: BuildingKind, otherwise: Vec): Vec => {
  const b = k.building(kind);
  return b ? centreOf(b) : otherwise;
};
const soldiers = (k: SpecialKit): Unit[] => k.own().filter((u) => COMBAT_SOLDIERS.has(u.kind));
/** Armeijan menettänyt saa aina varat vähintään n sotilaaseen. */
const armyNeeds = (k: SpecialKit, n: number): StepNeed[] => [{ kind: 'barracks', n: 1 }, { kind: 'swordsman', n: k.count('swordsman') + Math.max(0, n - soldiers(k).length) }];

/** Etuvartion miekkamiehet täyteen. */
function fillGarrison(k: SpecialKit, cast: Cast): void {
  for (let n = k.alive(cast.garrison).length; n < GARRISON; n++) cast.garrison.push(k.spawnFoe('swordsman', OUTPOST, { leash: 9 }).id);
}
function fillBridge(k: SpecialKit, cast: Cast, n: number): void {
  for (let i = k.alive(cast.guards).length; i < n; i++) cast.guards.push(k.spawnFoe('archer', BRIDGE_EAST, { leash: 4 }).id);
}
const fence = (k: SpecialKit): void => { for (const b of k.w.buildings.filter((o) => o.owner === 1 && o.kind === 'wall' && o.y === FENCE_Y && FENCE_X.includes(o.x))) k.raze(b); };

export function chapterOne(faction: Faction): SpecialStep[] {
  const cast: Cast = { vanguard: [], siege: [], garrison: [], guards: [] };
  return [pigeonStep(cast), letterStep(cast), knowledgeStep(faction), centaurStep(cast), shieldStep(cast)];
}

// ---- 1. Viestikyyhky ----

function pigeonStep(cast: Cast): SpecialStep {
  let delivered = false; // kyyhky on ojentanut käskyn etujoukolle
  let chased = false;
  const van = (k: SpecialKit): Unit[] => k.alive(cast.vanguard);
  const isSafe = (u: Unit): boolean => dist(u, VANGUARD_SAFE) <= 5;
  /** Kyyhky on viemässä käskyä etujoukolle. */
  const flying = (k: SpecialKit): boolean => k.own('pigeon').some((u) => u.courier?.todo.some((t) => cast.vanguard.includes(t.id)));
  return {
    id: 'pigeon',
    enter(k) {
      cast.vanguard = soldiers(k).filter((u) => dist(u, VANGUARD) < 8).map((u) => u.id);
      for (const [kind, at] of SIEGE) cast.siege.push(k.spawnFoe(kind, at, { leash: 4 }).id);
      for (const x of FENCE_X) k.raiseFoe('wall', x, FENCE_Y);
      fillGarrison(k, cast);
      fillBridge(k, cast, 3);
    },
    tick(k) {
      // Etujoukko ei saa kaatua ennen kuin käsky ehtii perille: sitä ei voi kouluttaa uudestaan.
      for (const u of van(k)) {
        u.hp = Math.max(u.hp, maxHpOf(k.w, u) * 0.6);
        // Sillan jousimiehet ampuvat viestinviejän. Kadonnut käsky ei saa merkitä etujoukkoa menetetyksi, koska silloin sitä ei voisi enää käskeä.
        const g = k.me.belief?.ghosts.get(u.id);
        if (g) g.lost = g.missing = false; else k.syncBelief();
      }
      if (!delivered) delivered = k.own('pigeon').some((u) => u.courier?.order.steps.length && u.courier.reports.some((r) => cast.vanguard.includes(r.unitId)));
      if (delivered && !chased) {
        chased = true; // saartajat ehtivät vain tyhjään leiriin
        const foes = k.alive(cast.siege);
        for (const u of foes) k.setLeash(u, { at: VANGUARD, r: 4 });
        k.orderFoe(foes, { kind: 'move', points: [VANGUARD] });
      }
    },
    needs: () => [{ kind: 'pigeon', n: 1 }, { kind: 'messenger', n: 1 }],
    done: (k) => delivered && van(k).every(isSafe),
    skip(k) {
      k.ensureUnits('pigeon', 1, PLAYER_BASE); // lentää itse kotiinsa linnoitukseen
      for (const u of van(k)) if (!isSafe(u)) k.place(u, k.freeSpot(u.kind, VANGUARD_SAFE));
    },
    card(k) {
      const bird = k.count('pigeon') > 0, sent = delivered || flying(k), group = van(k);
      const live = !sent && group.length > 0 && group.every((u) => k.me.belief?.ghosts.get(u.id)?.live);
      const walked = !delivered && group.length > 0 && group.every(isSafe); // viestinviejä ehti ensin
      return {
        titleEn: 'Carrier Pigeon: save the vanguard',
        titleFi: 'Viestikyyhky: pelasta etujoukko',
        bodyEn: 'Four of your soldiers are surrounded on the far side of the river, outside your command radius. Click the Fortress and train a Pigeon [P]. Then select the vanguard and right-click the illuminated riverbank: the pigeon flies straight over the river. A Messenger would have to cross the guarded bridge.',
        bodyFi: 'Neljä sotilastasi on saarroksissa joen takana, käskyalueesi ulkopuolella. Klikkaa linnoitusta ja kouluta viestikyyhky [P]. Valitse sitten etujoukko ja klikkaa valaistua rantaa oikealla: kyyhky lentää suoraan joen yli. Viestinviejä joutuisi kulkemaan vartioidusta sillasta.',
        tipEn: live
          ? 'Your King or Commander is close, so the soldiers obey at once. Move them away and give the order again to see the pigeon fly.'
          : walked
            ? 'A Messenger carried that order. When a pigeon is at home, it takes the order instead: give one more order to the vanguard.'
            : 'A Fortress has room for five pigeons. A pigeon brings back no news: only a Messenger can fetch a status report.',
        tipFi: live
          ? 'Kuningas tai komentaja on lähellä, joten sotilaat tottelevat heti. Vie hänet kauemmas ja anna käsky uudestaan, niin kyyhky lähtee.'
          : walked
            ? 'Tuon käskyn vei viestinviejä. Kun kyyhky on kotona, se vie käskyn viestinviejän sijasta: anna etujoukolle vielä yksi käsky.'
            : 'Linnoituksessa on paikka viidelle kyyhkylle. Kyyhky ei tuo tietoa takaisin: tilannekyselyn vie aina viestinviejä.',
        checklist: [
          chk('train', bird || sent, 'Train a Pigeon at the Fortress', 'Kouluta viestikyyhky linnoituksessa'),
          chk('send', sent, 'Order the vanguard to the riverbank by pigeon', 'Käske etujoukko rantaan kyyhkyllä'),
          chk('safe', delivered && group.every(isSafe), 'The vanguard reaches the riverbank', 'Etujoukko pääsee rantaan'),
        ],
        spotlight: !bird && !sent
          ? { at: spotOf(k, 'main', PLAYER_BASE), radius: 5, key: 'special-pigeon-train' }
          : { at: VANGUARD_SAFE, radius: 4.5, key: 'special-pigeon-safe' },
      };
    },
  };
}

// ---- 2. Pudonnut kirje ----

function letterStep(cast: Cast): SpecialStep {
  let bird = 0, nextAt = 0, seenId = 0, read = false, over = false, missed = false;
  const birdOf = (k: SpecialKit): Unit | undefined => k.alive([bird])[0];
  const letterAt = (k: SpecialKit): FallenLetter | null => k.w.letters.find((l) => l.team === k.foe.team) ?? null;

  const release = (k: SpecialKit): void => {
    const u = k.spawnFoe('pigeon', BIRD_FROM, { leash: null, stance: 'dontAttack' });
    u.roost = k.w.buildings.find((b) => b.owner === 1 && b.kind === 'fortress')?.id ?? 0;
    bird = u.id;
    // Käsky on tarkoitettu etuvartiolle: kokoontukaa leiriin muurin eteen.
    const to = k.alive(cast.garrison);
    const group = to.map((t) => ({ id: t.id, kind: t.kind, x: t.x, y: t.y }));
    const order = makeOrder(k.w, 1, { unitIds: to.map((t) => t.id), kind: 'move', points: [vec(CAMP)] }, group, k.w.ground[1]!);
    startCourier(k.w, u, order, group.map((t) => ({ id: t.id, kind: t.kind, at: vec(BIRD_LOOP[0]!), route: [] })));
    circle(u.courier!);
  };
  /** Pitää kyyhkyn kiertämässä rannalla, kunnes se ammutaan alas. */
  const circle = (c: Courier): void => {
    c.checked = [];
    for (const t of c.todo) if (!t.leads || t.leads.length < 2) (t.leads ??= []).push(...BIRD_LOOP.map(vec));
  };
  /** Kirje on luettu: leiri tulee kartalle, ja armeijan kerääntyminen alkaa. */
  const open = (k: SpecialKit): void => {
    if (read) return;
    read = true;
    const b = k.me.belief!;
    k.reveal(CAMP, 9);
    drawBuildings(k.w, b.chart, 0, CAMP, 9);
    b.chartVersion++;
    k.army.muster('raid');
  };
  return {
    id: 'letter',
    enter(k) {
      // Saartajat poistuvat, elleivät ne ole juuri nyt pelaajan joukkojen edessä.
      k.remove(k.alive(cast.siege).filter((f) => !k.own().some((u) => dist(u, f) < 10)).map((f) => f.id));
      fillGarrison(k, cast);
      seenId = k.me.belief!.readLetters.at(-1)?.id ?? 0;
      nextAt = FIRST_BIRD;
    },
    tick(k) {
      if (read) return;
      if (k.me.belief!.readLetters.some((l) => l.id > seenId && l.kind === 'pigeon')) { open(k); return; }
      const u = birdOf(k);
      if (u) {
        if (u.thrall) return;
        if (u.courier && !u.courier.home) circle(u.courier); else k.remove([u.id]); // esim. väärennetyn käskyn vienyt: uusi tulee
        nextAt = k.stepTick + NEXT_BIRD;
      } else if (letterAt(k)) { nextAt = k.stepTick + NEXT_BIRD; missed = true; }
      else if (k.stepTick >= nextAt) { if (k.alive(cast.garrison).length === 0) fillGarrison(k, cast); release(k); }
    },
    needs: (k) => [...armyNeeds(k, 4), { kind: 'archer', n: 2 }],
    done: () => over,
    onContinue() { if (read) over = true; },
    skip(k) {
      k.remove([bird]);
      k.w.letters = k.w.letters.filter((l) => l.team !== k.foe.team);
      open(k);
    },
    card(k) {
      const drop = letterAt(k), down = read || !!drop;
      const carrier = drop && drop.holder !== 0 ? k.w.byId.get(drop.holder) : undefined; // poimittu yhteyden ulkopuolella: kerrotaan vasta kotona
      return {
        titleEn: 'A letter falls from the sky',
        titleFi: 'Pudonnut kirje',
        bodyEn: read
          ? 'The letter was an enemy order: gather in front of the wall. The camp is now on your map, and from now on an army grows there. Click Captured letters to read the order, then press Continue.'
          : 'An enemy pigeon is circling by the bridge with an order. Move your Archers to the illuminated spot: they shoot it down. The letter stays on the ground for 20 seconds, so send soldiers to it at once. Anyone who reaches it picks it up.',
        bodyFi: read
          ? 'Kirjeessä oli vihollisen käsky: kokoontukaa muurin eteen. Leiri on nyt kartallasi, ja sinne alkaa kerääntyä armeija. Lue käsky kohdasta Siepatut kirjeet ja paina Jatka.'
          : 'Vihollisen kyyhky kiertää sillan luona käskyä viemässä. Vie jousimiehet valaistuun kohtaan, niin he ampuvat sen alas. Kirje on maassa 20 sekuntia, joten lähetä sotilaita sen luo heti. Kuka tahansa perille ehtinyt poimii sen.',
        tipEn: carrier
          ? 'A soldier outside your command radius has the letter. Bring that soldier back to your King to read it.'
          : missed && !drop && !read
          ? 'That letter was lost, but the enemy sends a new pigeon. Keep some soldiers next to the Archers.'
          : 'Your own pigeons drop letters too, if the enemy shoots them down.',
        tipFi: carrier
          ? 'Kirje on sotilaalla, joka on käskyalueesi ulkopuolella. Tuo hänet takaisin kuninkaan luo, niin saat lukea sen.'
          : missed && !drop && !read
          ? 'Tuo kirje katosi, mutta vihollinen lähettää uuden kyyhkyn. Pidä sotilaita jousimiesten vieressä.'
          : 'Myös omat kyyhkysi pudottavat kirjeensä, jos vihollinen ampuu ne alas.',
        checklist: [
          chk('shoot', down, 'Shoot down the enemy pigeon', 'Ammu vihollisen kyyhky alas'),
          chk('read', read, 'Pick up the letter within 20 seconds', 'Poimi kirje 20 sekunnissa'),
        ],
        spotlight: read
          ? { at: CAMP, radius: 8, key: 'special-letter-camp' }
          : drop ? { at: vec(carrier ?? drop), radius: 2.5, key: 'special-letter-drop' } : { at: AMBUSH, radius: 4, key: 'special-letter-bird' },
        canContinue: read,
      };
    },
  };
}

// ---- 3. Viisaiden torni ----

function knowledgeStep(faction: Faction): SpecialStep {
  const brute = faction === 'brute';
  return {
    id: 'knowledge',
    needs: (k) => k.researchNeeds('beasts'),
    done: (k) => k.knows('beasts'),
    skip(k) {
      k.ensureBuilding('blacksmith', TECH_SPOT);
      k.learn('beasts');
    },
    card(k) {
      const smith = k.hasDone('blacksmith');
      return {
        titleEn: 'The Tower of knowledge',
        titleFi: 'Viisaiden torni',
        bodyEn: `Many special units must first be researched at the Tower of knowledge. Open the Tech tab [X] and build a Blacksmith and then a Tower of knowledge [N]. Click the finished tower and research Beast taming [B]: it unlocks the Centaur and the ${brute ? 'Giant' : 'Griffin rider'}.`,
        bodyFi: `Monet erikoisjoukot pitää ensin kehittää viisaiden tornissa. Avaa Kehitys-välilehti [X] ja rakenna sepän paja ja sitten viisaiden torni [N]. Klikkaa valmista tornia ja kehitä Petojen kesytys [B]: se avaa kentaurin ja ${brute ? 'jätin' : 'griippiratsastajan'}.`,
        tipEn: 'Each research is done only once, and you keep it even if the tower falls. The button of a locked unit tells which research it needs.',
        tipFi: 'Kukin kehitys tehdään vain kerran, ja se säilyy, vaikka torni tuhoutuisi. Lukitun joukon napista näet, minkä kehityksen se vaatii.',
        checklist: [
          chk('blacksmith', smith, 'Build a Blacksmith', 'Rakenna sepän paja'),
          ...k.researchChecks('beasts', 'Beast taming', 'Petojen kesytys', true),
        ],
        spotlight: smith ? k.researchSpot('beasts', true) : { at: spotOf(k, 'blacksmith', TECH_SPOT), radius: 5, key: 'special-knowledge-smith' },
      };
    },
  };
}

// ---- 4. Talli ja kentauri ----

function centaurStep(cast: Cast): SpecialStep {
  let trained = false, fought = false;
  const cleared = (k: SpecialKit): boolean => k.alive(cast.garrison).length === 0;
  return {
    id: 'centaur',
    enter(k) { fillGarrison(k, cast); },
    tick(k) {
      const own = k.own('centaur'), foes = k.alive(cast.garrison);
      trained ||= own.length >= CENTAURS;
      fought ||= foes.some((f) => own.some((u) => dist(u, f) < 8));
      // Etuvartio kaatui muilla joukoilla: kentaureille tulee kerran uusi vartio, jotta niitä pääsee kokeilemaan.
      if (trained && !fought && foes.length === 0) {
        fought = true;
        const fresh = Array.from({ length: 3 }, () => k.spawnFoe('swordsman', RELIEF, { leash: null }));
        cast.garrison.push(...fresh.map((u) => u.id));
        k.orderFoe(fresh, { kind: 'move', points: [OUTPOST] });
      }
      if (cleared(k)) fence(k);
    },
    needs: () => [{ kind: 'barracks', n: 1 }, { kind: 'blacksmith', n: 1 }, { kind: 'stable', n: 1 }, { kind: 'centaur', n: CENTAURS }],
    done: (k) => trained && cleared(k),
    skip(k) {
      k.ensureBuilding('blacksmith', TECH_SPOT);
      k.ensureBuilding('stable', TECH_SPOT);
      k.ensureUnits('centaur', CENTAURS, YARD);
      k.remove(cast.garrison);
      fence(k);
    },
    card(k) {
      const stable = k.hasDone('stable'), n = trained ? CENTAURS : Math.min(CENTAURS, k.count('centaur'));
      return {
        titleEn: 'Stable and Centaurs',
        titleFi: 'Talli ja kentauri',
        bodyEn: 'An enemy outpost stands on your side of the river. Build a Stable from the Tech tab, train 3 Centaurs [N] and destroy the outpost. A Centaur shoots while running and backs away from melee fighters on its own.',
        bodyFi: 'Vihollisella on etuvartio sinun puolellasi jokea. Rakenna Kehitys-välilehdeltä talli, kouluta 3 kentauria [N] ja tuhoa etuvartio. Kentauri ampuu juostessaan ja väistää lähitaistelijoita itse.',
        tipEn: 'Keep Hold position [D] off: a Centaur that holds its position does not back away. Beware of Cavalry, which is faster than a Centaur.',
        tipFi: 'Älä kytke päälle Pidä paikka -tilaa [D]: paikkansa pitävä kentauri ei väistä. Varo ratsumiestä, joka on kentauria nopeampi.',
        checklist: [
          chk('stable', stable, 'Build a Stable', 'Rakenna talli'),
          chk('centaur', trained, `Train 3 Centaurs (${n}/${CENTAURS})`, `Kouluta 3 kentauria (${n}/${CENTAURS})`),
          chk('outpost', cleared(k), 'Defeat the guards of the outpost', 'Kukista etuvartion vartijat'),
        ],
        spotlight: !stable || !trained
          ? { at: spotOf(k, 'stable', TECH_SPOT), radius: 5, key: 'special-centaur-stable' }
          : { at: OUTPOST, radius: 6, key: 'special-centaur-outpost' },
      };
    },
  };
}

// ---- 5. Kilpimies ----

function shieldStep(cast: Cast): SpecialStep {
  let trained = false, walled = false;
  const cleared = (k: SpecialKit): boolean => k.alive(cast.guards).length === 0;
  /** Silta on vallattu, kun vartijat on lyöty ja oma joukko seisoo itäpäässä. */
  const taken = (k: SpecialKit): boolean => cleared(k) && k.own().some((u) => u.kind !== 'pigeon' && u.aboard === 0 && dist(u, BRIDGE_EAST) <= 4);
  return {
    id: 'shield',
    enter(k) { fillBridge(k, cast, BRIDGE_GUARDS); },
    tick(k) {
      const own = k.own('shieldBearer');
      trained ||= own.length >= BEARERS;
      walled ||= own.some((u) => u.shieldWall);
    },
    needs: (k) => [...armyNeeds(k, 6), { kind: 'shieldBearer', n: BEARERS }],
    done: (k) => trained && walled && taken(k),
    skip(k) {
      k.ensureUnits('shieldBearer', BEARERS, BRIDGE_WEST);
      k.remove(cast.guards);
      for (const u of k.alive(cast.vanguard)) if (u.x > BRIDGE_EAST.x - 3) k.place(u, k.freeSpot(u.kind, YARD));
    },
    card(k) {
      const n = trained ? BEARERS : Math.min(BEARERS, k.count('shieldBearer')), open = cleared(k);
      return {
        titleEn: 'Shield Bearers: take the bridge',
        titleFi: 'Kilpimies: valtaa silta',
        bodyEn: 'Archers hold the far end of the bridge. Train 2 Shield Bearers [H] at the Barracks, select them and turn on Shield wall [X]. Send them onto the bridge first and the others right behind them: units within 2 tiles behind the wall take 60% less damage from arrows.',
        bodyFi: 'Jousimiehet vartioivat sillan toista päätä. Kouluta parakeissa 2 kilpimiestä [H], valitse ne ja kytke kilpimuuri [X]. Lähetä ne sillalle ensin ja muut heti perään: enintään 2 ruutua muurin takana olevat ottavat nuolista 60 % vähemmän vahinkoa.',
        tipEn: 'The wall halves the walking speed. Every 8 seconds a Shield Bearer also blocks one melee hit and stuns the attacker. Shields do not help against explosions.',
        tipFi: 'Muuri puolittaa kävelyvauhdin. Kilpimies torjuu myös yhden lähitaisteluiskun 8 sekunnin välein ja tainnuttaa lyöjän. Räjähdyksiin kilpi ei auta.',
        checklist: [
          chk('bearers', trained, `Train 2 Shield Bearers (${n}/${BEARERS})`, `Kouluta 2 kilpimiestä (${n}/${BEARERS})`),
          chk('wall', walled, 'Turn on Shield wall [X]', 'Kytke kilpimuuri [X]'),
          chk('guards', open, 'Defeat the archers on the bridge', 'Kukista sillan jousimiehet'),
          chk('bridge', trained && walled && taken(k), 'Move your soldiers to the far end', 'Vie sotilaita sillan itäpäähän'),
        ],
        spotlight: !trained
          ? { at: spotOf(k, 'barracks', YARD), radius: 5, key: 'special-shield-train' }
          : open ? { at: BRIDGE_EAST, radius: 4, key: 'special-shield-east' } : { at: BRIDGE_MID, radius: 7, key: 'special-shield-bridge' },
      };
    },
  };
}

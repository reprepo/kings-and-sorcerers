// Saaristotutoriaali, luku 1: Merelle. Soutuveneet, telakka, kuljetuslaiva ja käskyt merellä.
import { centreOf } from './places';
import { COMBAT_SOLDIERS } from './tutorial-kit';
import { chk, type SeaKit, type SeaNeed, type SeaStep } from './tutorial-sea-kit';
import { DRILL_LANDING, DRILL_POST, HARBOUR, HOME_SEA, ISLANDS, PLAYER_BASE } from './tutorial-sea-map';
import { COMMAND_RADIUS, type BuildingKind, type Faction, type TutorialChecklistItem, type Vec } from './types';
import { dist, vec, type Courier, type Unit } from './world';

/** Näin monta sotilasta viedään harjoitussaarelle. Luku 2 alkaa siitä, että he ovat siellä. */
const SQUAD = 4;

const soldiers = (k: SeaKit): Unit[] => k.own().filter((u) => COMBAT_SOLDIERS.has(u.kind));
const onDrill = (k: SeaKit): Unit[] => soldiers(k).filter((u) => k.ashore(u, 'drill'));
const revealDrill = (k: SeaKit): void => k.reveal(ISLANDS.drill.at, ISLANDS.drill.r + 3);
const spotOf = (k: SeaKit, kind: BuildingKind, otherwise: Vec): Vec => {
  const b = k.building(kind);
  return b ? centreOf(b) : otherwise;
};
/** Kaikki, mitä sotilaiden vieminen saarelle vaatii. Puuttuvat sotilaat korvataan miekkamiehillä. */
const squadNeeds = (k: SeaKit): SeaNeed[] => [
  { kind: 'shipyard', n: 1 },
  { kind: 'transportShip', n: 1 },
  { kind: 'barracks', n: 1 },
  { kind: 'swordsman', n: k.count('swordsman') + Math.max(0, SQUAD - soldiers(k).length) },
];

export function chapterOne(faction: Faction): SeaStep[] {
  return [rowStep(), shipyardStep(), transportStep(faction), ordersStep()];
}

// ---- 1. Soutuveneet ----

function rowStep(): SeaStep {
  let landed = false; // tiedustelija soutaa itse takaisin, joten maihinnousu muistetaan
  return {
    id: 'row',
    tick(k) {
      if (landed || !k.own('scout').some((u) => k.ashore(u, 'drill'))) return;
      landed = true;
      revealDrill(k); // seuraavien vaiheiden purku- ja liikekäskyt tarvitsevat saaren kartalle
    },
    needs: () => [{ kind: 'barracks', n: 1 }, { kind: 'scout', n: 1 }],
    done: () => landed,
    skip(k) {
      k.ensureUnits('scout', 1, DRILL_LANDING);
      revealDrill(k);
    },
    card(k) {
      const trained = landed || k.count('scout') > 0;
      return {
        titleEn: 'Rowboats: send a Scout to the next island',
        titleFi: 'Soutuveneet: lähetä tiedustelija naapurisaarelle',
        bodyEn: 'You are on an island, and there is an empty drill island to the north. Train a Scout at the Barracks, then select it and right-click the illuminated island. Scouts and Messengers row across the water by themselves. Everyone else needs a transport, even your King' + (k.faction === 'noble' ? ' and the Spy.' : '.'),
        bodyFi: 'Olet saarella, ja sen pohjoispuolella on tyhjä harjoitussaari. Kouluta parakeissa tiedustelija, valitse se ja klikkaa valaistua saarta oikealla. Tiedustelija ja viestinviejä soutavat veden yli itse. Kaikki muut tarvitsevat kuljetuksen, myös kuningas' + (k.faction === 'noble' ? ' ja vakooja.' : '.'),
        tipEn: 'The Scout rows back with its sketch on its own, because Return home [H] is on.',
        tipFi: 'Tiedustelija soutaa piirroksineen takaisin itse, koska Palaa kotiin [H] on päällä.',
        checklist: [
          chk('scout', trained, 'Train a Scout at the Barracks', 'Kouluta tiedustelija parakeissa'),
          chk('land', landed, 'Land the Scout on the drill island', 'Vie tiedustelija maihin harjoitussaarelle'),
        ],
        spotlight: trained
          ? { at: ISLANDS.drill.at, radius: ISLANDS.drill.r, key: 'sea-row-island' }
          : { at: spotOf(k, 'barracks', PLAYER_BASE), radius: 5, key: 'sea-row-train' },
      };
    },
  };
}

// ---- 2. Telakka ----

function shipyardStep(): SeaStep {
  return {
    id: 'shipyard',
    needs: () => [{ kind: 'shipyard', n: 1 }],
    done: (k) => k.hasDone('shipyard'),
    skip(k) { k.ensureShipyard(); },
    card(k) {
      const site = k.building('shipyard');
      return {
        titleEn: 'Build a Shipyard on the shore',
        titleFi: 'Rakenna telakka rantaan',
        bodyEn: 'Select a worker, open the Tech tab and place a Shipyard on the illuminated shore. One whole side (3 tiles) must face the sea, and at least one tile must be on land. The rest may stand in the water. A Shipyard requires a Fortress, which you already have.',
        bodyFi: 'Valitse työläinen, avaa Kehitys-välilehti ja sijoita telakka valaistuun rantaan. Yhden sivun pitää olla kokonaan (3 ruutua) merta vasten, ja vähintään yhden ruudun pitää olla maalla. Loput saavat olla vedessä. Telakka vaatii linnoituksen, ja sinulla on se jo.',
        tipEn: 'Ships leave from the side that faces the sea. Several workers build faster.',
        tipFi: 'Laivat lähtevät merenpuoleiselta sivulta. Useampi työläinen rakentaa nopeammin.',
        checklist: [
          chk('site', !!site, 'Place the Shipyard on the shore', 'Sijoita telakka rantaan'),
          chk('shipyard', k.hasDone('shipyard'), 'Finish building the Shipyard', 'Rakenna telakka valmiiksi'),
        ],
        spotlight: site
          ? { at: centreOf(site), radius: 5, key: 'sea-shipyard-site' }
          : { at: HARBOUR, radius: 5, key: 'sea-shipyard-shore' },
      };
    },
  };
}

// ---- 3. Kuljetuslaiva ----

function transportStep(faction: Faction): SeaStep {
  const giantEn = faction === 'brute' ? ', and a Giant takes two places' : '', giantFi = faction === 'brute' ? ', ja jätti vie kaksi paikkaa' : '';
  return {
    id: 'transport',
    needs: squadNeeds,
    done: (k) => onDrill(k).length >= SQUAD,
    skip(k) {
      k.ensureUnits('transportShip', 1, HOME_SEA);
      k.ensureSoldiersOn('drill', SQUAD, DRILL_LANDING);
    },
    card(k) {
      const ship = k.own('transportShip').sort((a, b) => b.cargo.length - a.cargo.length || a.id - b.id)[0];
      const landed = Math.min(SQUAD, onDrill(k).length);
      const loaded = Math.min(SQUAD, landed + soldiers(k).filter((u) => u.aboard !== 0).length);
      return {
        titleEn: 'Transport Ship: carry soldiers across the sea',
        titleFi: 'Kuljetuslaiva: vie sotilaita meren yli',
        bodyEn: `Click the Shipyard and build a Transport Ship. Select at least 4 soldiers and right-click the ship while it is at the shore: they walk to it and board. Then select the ship, press Unload [T] and click the shore of the drill island. A ship carries 10 units${giantEn}.`,
        bodyFi: `Klikkaa telakkaa ja tee kuljetuslaiva. Valitse ainakin 4 sotilasta ja klikkaa rannassa olevaa laivaa oikealla: he kävelevät sen luo ja nousevat kyytiin. Valitse sitten laiva, paina Pura [T] ja klikkaa harjoitussaaren rantaa. Laivaan mahtuu 10 joukkoa${giantFi}.`,
        tipEn: 'Press Unload while the ship is still at your shore. Out at sea, the order has to wait for a Messenger to row it there.',
        tipFi: 'Anna purkukäsky, kun laiva on vielä omassa rannassa. Merellä laiva saa käskyn vasta, kun viestinviejä soutaa sen perille.',
        checklist: [
          chk('ship', !!ship || landed >= SQUAD, 'Build a Transport Ship at the Shipyard', 'Tee kuljetuslaiva telakalla'),
          chk('load', loaded >= SQUAD, `Load at least 4 soldiers (${loaded}/${SQUAD})`, `Lastaa ainakin 4 sotilasta (${loaded}/${SQUAD})`),
          chk('land', landed >= SQUAD, `Unload them on the drill island (${landed}/${SQUAD})`, `Pura heidät harjoitussaarelle (${landed}/${SQUAD})`),
        ],
        spotlight: !ship
          ? { at: spotOf(k, 'shipyard', HARBOUR), radius: 5, key: 'sea-transport-build' }
          : loaded < SQUAD
            ? { at: vec(ship), radius: 5, key: 'sea-transport-load' }
            : { at: DRILL_LANDING, radius: 4.5, key: 'sea-transport-land' },
      };
    },
  };
}

// ---- 4. Käskyt merellä ----

function ordersStep(): SeaStep {
  let delivered = false;
  const rowed = new WeakSet<Courier>(); // käskymatkat, joilla viestinviejä on soutanut

  /** Lähetin tilasta, ei klikkauksesta: soutanut viestinviejä on ojentanut käskyn saarella seisovalle sotilaalle. */
  const watchCouriers = (k: SeaKit): void => {
    for (const { courier: c, rowing } of k.own('messenger')) {
      if (!c) continue;
      if (rowing) rowed.add(c);
      if (rowed.has(c) && c.order.steps.length > 0
        && c.reports.some((r) => COMBAT_SOLDIERS.has(r.kind) && !r.aboard && k.islandOf(r) === 'drill')) delivered = true;
    }
  };
  /** Onko saaren sotilaille menossa liikekäsky viestinviejän mukana (tai odottamassa sen noutoa). */
  const underWay = (k: SeaKit, squad: readonly Unit[]): boolean =>
    (k.me.belief?.pending ?? []).some((p) => p.order.steps.length > 0 && squad.some((u) => p.unitIds.includes(u.id)));
  /** Tottelevatko saaren sotilaat heti: komentaja on liian lähellä tai oma rakennus valaisee heidät. */
  const tooClose = (k: SeaKit, squad: readonly Unit[]): boolean =>
    k.own('commander', 'minicommander').some((u) => dist(u, ISLANDS.drill.at) <= ISLANDS.drill.r + COMMAND_RADIUS)
    || (squad.length > 0 && squad.every((u) => k.me.belief?.ghosts.get(u.id)?.live));

  return {
    id: 'sea_orders',
    tick(k) { watchCouriers(k); },
    needs: (k) => [{ kind: 'messenger', n: 1 }, ...squadNeeds(k)],
    done: (k) => delivered && onDrill(k).length >= SQUAD,
    skip(k) {
      k.ensureUnits('messenger', 1, PLAYER_BASE);
      k.ensureSoldiersOn('drill', SQUAD, DRILL_POST);
    },
    card(k) {
      const squad = onDrill(k), n = Math.min(SQUAD, squad.length), hasMessenger = delivered || k.count('messenger') > 0;
      const near = !delivered && tooClose(k, squad);
      const checklist: TutorialChecklistItem[] = [];
      // Nämä näkyvät vain, kun jotain on menetetty tai sotilaat on viety pois.
      if (n < SQUAD) checklist.push(chk('squad', false, `Bring 4 soldiers to the drill island (${n}/${SQUAD})`, `Vie harjoitussaarelle 4 sotilasta (${n}/${SQUAD})`));
      if (!hasMessenger) checklist.push(chk('messenger', false, 'Train a Messenger at the Fortress', 'Kouluta viestinviejä linnoituksessa'));
      checklist.push(
        chk('order', delivered || underWay(k, squad), 'Order the soldiers to another spot on the island', 'Käske sotilaat toiseen kohtaan saarella'),
        chk('deliver', delivered, 'A Messenger rows the order to them', 'Viestinviejä soutaa käskyn perille'),
      );
      return {
        titleEn: 'Orders across the sea',
        titleFi: 'Käskyt meren yli',
        bodyEn: 'Your command radius does not reach the other island. Select the soldiers on the drill island and right-click the illuminated spot at its north end: a Messenger fetches the order from your King and rows it to them. A King or Commander aboard a ship brings his command radius along, so units near him obey immediately.',
        bodyFi: 'Käskyalueesi ei yllä toiselle saarelle. Valitse harjoitussaarella olevat sotilaat ja klikkaa saaren pohjoispään valaistua kohtaa oikealla: viestinviejä hakee käskyn kuninkaalta ja soutaa sen perille. Laivassa oleva kuningas tai komentaja tuo käskyalueen mukanaan, joten hänen lähellään joukot tottelevat heti.',
        tipEn: near
          ? 'The soldiers now obey immediately, because your King, a Commander or your own building is close to them. Bring your King and Commanders back to your home island and give the order again.'
          : 'Messengers are needed for every order to another island. Train more of them at the Fortress.',
        tipFi: near
          ? 'Sotilaat tottelevat nyt heti, koska kuningas, komentaja tai oma rakennus on heidän lähellään. Vie kuningas ja komentajat takaisin kotisaarelle ja anna käsky uudestaan.'
          : 'Jokainen käsky toiselle saarelle vaatii viestinviejän. Kouluta niitä lisää linnoituksessa.',
        checklist,
        spotlight: n < SQUAD
          ? { at: DRILL_LANDING, radius: 4.5, key: 'sea-orders-squad' }
          : !hasMessenger
            ? { at: spotOf(k, 'main', PLAYER_BASE), radius: 5, key: 'sea-orders-messenger' }
            : { at: DRILL_POST, radius: 4.5, key: 'sea-orders-post' },
      };
    },
  };
}

// Loitsujen, hallittujen yksiköiden ja valejoukkojen puhdas logiikka. Ei DOMia.
import { getLang, localizedRecord, tr } from '../i18n';
import { FORGE, HEAL_AMOUNT, LIGHTNING, MANA, PUPIL_FORGE, RAISED, MUD_SPEED_MUL, SPELLS, TRAINING, WEATHER, canCast, isCarrierOfNews, isCaster, isForger, isPointSpell, manaMaxOf, spellInfo } from '../sim/data';
import { canHealPassively, flies, isTrainable, sketches } from '../sim/units';
import { TPS } from '../sim/types';
import type { Faction, OwnView, SpellKind, ThrallView, UnitKind, Vec } from '../sim/types';
import { isSoldier, KIND_ORDER } from './logic';
import { cap, helpOnArchipelago, KIND_NAMES, SPELL_NAMES } from './names';

// ---- Loitsut ----
export const SPELL_ORDER: readonly SpellKind[] = [
  'mindControl', 'cloak', 'heal', 'fireball', 'iceBridge', 'fog', 'mud', 'headwind', 'lightning', 'raiseDead', 'corpseBlast', 'deadMemory',
];
/** Valittujen loitsijoiden osaamat loitsut paneelin järjestyksessä. */
export const spellsFor = (units: readonly Pick<OwnView, 'kind'>[]): SpellKind[] => SPELL_ORDER.filter((s) => units.some((u) => canCast(u.kind, s)));
export { SPELL_KEYS } from './hotkeys';
const isCheap = isCarrierOfNews;
export function spellCost(spell: SpellKind, target: UnitKind, caster: UnitKind = 'sorcerer'): { mana: number; seconds: number } {
  const s = spellInfo(caster, spell);
  return isCheap(target) ? { mana: s.cheapMana, seconds: s.cheapSeconds } : { mana: s.mana, seconds: s.seconds };
}
/** Hinta painikkeeseen: halvin ja kallein. */
export const spellPrice = (spell: SpellKind): string => [...new Set([SPELLS[spell].cheapMana, SPELLS[spell].mana])].join('/');
const mc = SPELLS.mindControl;
const SPELL_HELP_BASE: Record<SpellKind, string> = localizedRecord(
  {
    mindControl: `Takes control of an enemy unit. Scout, messenger and carrier pigeon cost ${mc.cheapMana} mana (${mc.cheapSeconds} s), others ${mc.mana} mana (${mc.seconds} s).`,
    cloak: `Makes your unit invisible to all enemies. Lasts ${SPELLS.cloak.seconds} s, but attacking reveals it.`,
    heal: `Instantly restores ${HEAL_AMOUNT} HP to a living unit of yours or your ally (range ${SPELLS.heal.range} tiles). Machines, decoys and burrowed units cannot be healed.`,
    fireball: `Launches a fireball anywhere (range ${SPELLS.fireball.range} tiles). It explodes on the first enemy in its way, and the blast damages all ground units and buildings, including allies. Damage is halved outside the tile it hits.`,
    iceBridge: `Freezes water up to ${WEATHER.bridgeLength} tiles long and ${WEATHER.bridgeWidth} wide for ${SPELLS.iceBridge.seconds} s. The ice cracks for the last ${WEATHER.crackSeconds} s, then everyone on it drowns. Cast it from land. It traps ships for ${WEATHER.stuckSeconds} s.`,
    fog: `Fog for ${SPELLS.fog.seconds} s: units inside see half as far and are seen only up close. Powder carts do not explode, and fireballs do half damage.`,
    mud: `Mud for ${SPELLS.mud.seconds} s: ground units move ${Math.round((1 - MUD_SPEED_MUL) * 100)} % slower, including yours.`,
    headwind: `Headwind for ${SPELLS.headwind.seconds} s: ships and flying units move ${Math.round((1 - WEATHER.headwindSpeed) * 100)} % slower, including yours.`,
    lightning: `Strikes one enemy unit for ${LIGHTNING.dmgMin}–${LIGHTNING.dmgMax} damage, including flying units and ships. Does not hit units that are burrowed, submerged or aboard a transport.`,
    raiseDead: `Raises a fallen unit as a skeleton for ${SPELLS.raiseDead.seconds} s. Skeletons follow the necromancer, at most ${RAISED.max} at a time.`,
    corpseBlast: 'Blows up a fallen unit on the ground. Also hurts your own units.',
    deadMemory: "Reads a fallen enemy messenger's order or a fallen scout's map.",
  },
  {
    mindControl: `Vihollisen joukko tottelee sinua. Tiedustelija, viestinviejä ja viestikyyhky ${mc.cheapMana} manaa ja ${mc.cheapSeconds} s, muut ${mc.mana} manaa ja ${mc.seconds} s.`,
    cloak: `Oma joukkosi on näkymätön kaikille vihollisille. Kestää ${SPELLS.cloak.seconds} s, mutta lyönti paljastaa sen.`,
    heal: `Palauttaa heti ${HEAL_AMOUNT} kestopistettä omalle tai liittolaisen elävälle joukolle (${SPELLS.heal.range} ruudun päähän). Koneita, valejoukkoja ja maan alla olevia ei voi parantaa.`,
    fireball: `Ampuu tulipallon mihin tahansa kohtaan (${SPELLS.fireball.range} ruudun päähän). Se räjähtää ensimmäiseen eteen tulevaan viholliseen, ja räjähdys vahingoittaa kaikkia maajoukkoja ja rakennuksia, myös omia. Osumaruudun ulkopuolella vahinko puolittuu.`,
    iceBridge: `Jäädyttää enintään ${WEATHER.bridgeLength} ruutua pitkän ja ${WEATHER.bridgeWidth} leveän palan vettä ${SPELLS.iceBridge.seconds} sekunniksi. Viimeiset ${WEATHER.crackSeconds} s jää halkeilee, ja sitten kaikki sen päällä olevat hukkuvat. Loitsitaan maalta. Laiva jää jumiin ${WEATHER.stuckSeconds} sekunniksi.`,
    fog: `Sumu ${SPELLS.fog.seconds} sekunniksi: sisällä olevat näkevät puolet lyhyemmälle, ja heidät näkee vain läheltä. Ruutikärry ei räjähdä, ja tulipallo tekee puolet vahingosta.`,
    mud: `Muta ${SPELLS.mud.seconds} sekunniksi: maajoukot kulkevat ${Math.round((1 - MUD_SPEED_MUL) * 100)} % hitaammin, myös omat.`,
    headwind: `Vastatuuli ${SPELLS.headwind.seconds} sekunniksi: laivat ja lentävät kulkevat ${Math.round((1 - WEATHER.headwindSpeed) * 100)} % hitaammin, myös omat.`,
    lightning: `Iskee yhteen vihollisen joukkoon: ${LIGHTNING.dmgMin}–${LIGHTNING.dmgMax} vahinkoa, myös lentäviin ja laivoihin. Ei osu maan alla, sukelluksissa tai kuljetuksen kyydissä oleviin.`,
    raiseDead: `Kaatuneesta nousee luuranko ${SPELLS.raiseDead.seconds} sekunniksi. Luurangot seuraavat manaajaa, ja niitä on enintään ${RAISED.max} kerralla.`,
    corpseBlast: 'Räjäyttää maassa olevan kaatuneen. Vahingoittaa myös omia.',
    deadMemory: 'Lukee kaatuneen vihollisen viestinviejän käskyn tai tiedustelijan kartan.',
  },
);
/** Saaristossa tulipallo osuu myös laivoihin. */
export const SPELL_HELP: Record<SpellKind, string> = new Proxy(SPELL_HELP_BASE, {
  get: (t, k, r) => {
    const v = Reflect.get(t, k, r);
    return k === 'fireball' && typeof v === 'string' && helpOnArchipelago()
      ? v.replace('all ground units and buildings', 'all ground units, ships and buildings').replace('kaikkia maajoukkoja ja rakennuksia', 'kaikkia maajoukkoja, laivoja ja rakennuksia')
      : v;
  },
});

const ac = spellInfo('apprentice', 'mindControl');
/** Pelkkien oppilaiden hallinta: vain tiedon kantajat, lyhyemmän matkaa ja aikaa. */
export const APPRENTICE_HELP: { readonly control: string; readonly fail: string } = localizedRecord(
  {
    control: `Takes control of an enemy messenger, pigeon or scout: ${ac.cheapMana} mana, ${ac.cheapSeconds} s, range ${ac.range} tiles.`,
    fail: 'An apprentice can only control messengers, pigeons and scouts',
  },
  {
    control: `Ottaa hallintaan vihollisen viestinviejän, kyyhkyn tai tiedustelijan: ${ac.cheapMana} manaa, ${ac.cheapSeconds} s, kantama ${ac.range} ruutua.`,
    fail: 'Oppilas voi ottaa hallintaan vain viestinviejän, kyyhkyn tai tiedustelijan',
  },
);
/** Tehoaako tämän loitsijan loitsu tällaiseen kohteeseen: oppilas hallitsee vain tiedon kantajia. */
const reaches = (caster: UnitKind, spell: SpellKind, target?: UnitKind): boolean =>
  canCast(caster, spell) && !(caster === 'apprentice' && target !== undefined && !isCarrierOfNews(target));
/** Onko loitsun osaajina vain oppilaita. */
export const onlyPupils = (units: readonly Pick<OwnView, 'kind'>[], spell: SpellKind): boolean => {
  const able = units.filter((u) => canCast(u.kind, spell));
  return able.length > 0 && able.every((u) => u.kind === 'apprentice');
};

/** Joukko hiiren kohdalla, kun loitsulle etsitään kohdetta. side: ally = liittolaisen joukko. */
export interface SpellTarget { id: number; kind: UnitKind; at: Vec; side: 'own' | 'ally' | 'foe'; thrall?: boolean; burrowed?: boolean; hp?: number; maxHp?: number }
/** Miksi loitsu ei tehoa kohteeseen, tai null, jos se tehoaa. Perustuu vain siihen, mitä pelaaja näkee. units = valitut, joista loitsija tulee. */
export function spellFail(spell: SpellKind, t: SpellTarget, units: readonly Pick<OwnView, 'kind'>[] = []): string | null {
  if (isPointSpell(spell)) return null;
  if (spell === 'heal') {
    if (t.side === 'foe') return tr('That is an enemy unit. Choose your own or an allied unit.', 'Tämä on vihollisen joukko. Valitse oma tai liittolaisen joukko.');
    if (t.burrowed) return tr('Cannot cast on a burrowed unit', 'Maan alla olevaan ei voi loitsia');
    if (!canHealPassively(t.kind)) return tr('Only living units can be healed', 'Vain eläviä joukkoja voi parantaa');
    if (t.hp !== undefined && t.maxHp !== undefined && t.hp >= t.maxHp) return tr('Already at full health', 'Kestopisteet ovat jo täynnä');
    return null;
  }
  if (spell === 'lightning') {
    if (t.side !== 'foe') return tr('That is a friendly unit. Choose an enemy unit.', 'Tämä on oman puolen joukko. Valitse vihollisen joukko.');
    return t.burrowed ? tr('Cannot cast on a burrowed unit', 'Maan alla olevaan ei voi loitsia') : null;
  }
  if (spell !== 'mindControl') {
    return t.side !== 'own'
      ? (t.side === 'ally'
        ? tr("That is your ally's unit. Choose one of yours.", 'Tämä on liittolaisen joukko. Valitse oma.')
        : tr('That is an enemy unit. Choose one of yours.', 'Tämä on vihollisen joukko. Valitse oma.'))
      : t.burrowed ? tr('Cannot cast on a burrowed unit', 'Maan alla olevaan ei voi loitsia') : null;
  }
  if (t.thrall) return tr('Already under your control', 'Tämä on jo hallinnassasi');
  if (t.side === 'ally') return tr("That is your ally's unit. Choose an enemy unit.", 'Tämä on liittolaisen joukko. Valitse vihollisen joukko.');
  if (t.side === 'own') return tr('That is your own unit. Choose an enemy unit.', 'Tämä on oma joukkosi. Valitse vihollisen joukko.');
  if (t.burrowed) return tr('Cannot cast on a burrowed unit', 'Maan alla olevaan ei voi loitsia');
  switch (t.kind) {
    case 'commander': return tr('Cannot mind-control the king', 'Kuningasta ei voi ottaa hallintaan');
    case 'minicommander': return tr('Cannot mind-control a commander', 'Komentajaa ei voi ottaa hallintaan');
    case 'flagship': return tr('Cannot mind-control the flagship', 'Lippulaivaa ei voi ottaa hallintaan');
    case 'skeleton': case 'skeletonArcher': case 'skeletonRider': return tr('Cannot mind-control a skeleton', 'Luurankoa ei voi ottaa hallintaan');
    case 'decoy': return tr('Cannot mind-control a decoy', 'Valejoukkoa ei voi ottaa hallintaan');
    default: break;
  }
  if (isCarrierOfNews(t.kind)) return null; // myös kyyhky ja tiedustelukone, ainoina lentävinä
  if (flies(t.kind)) return tr('Cannot mind-control flying units', 'Lentävää ei voi ottaa hallintaan');
  return onlyPupils(units, spell) ? APPRENTICE_HELP.fail : null;
}

/** Mana nyt. Kaukaisen tieto on vanha, joten siihen lisätään se, mikä on vähintään palautunut. */
export const manaNow = (u: Pick<OwnView, 'mana' | 'live' | 'seenAt'> & { kind?: UnitKind }, tick: number): number =>
  Math.min(u.kind ? manaMaxOf(u.kind) : MANA.max, (u.mana ?? 0) + (u.live ? 0 : (Math.max(0, tick - u.seenAt) / TPS) * MANA.perSecond));

export interface Caster { unit: OwnView; mana: number; enough: boolean }
/** Loitsun tekijä: lähin, jolla on tarpeeksi manaa. Jos kenelläkään ei ole, se, jolla on eniten. reserved = jonoon jo varattu mana, target = kohteen laji, jos loitsu vaatii sen. */
export function pickCaster(units: readonly OwnView[], at: Vec, need: number, tick: number, reserved: ReadonlyMap<number, number> = new Map(), spell?: SpellKind, target?: UnitKind): Caster | null {
  const all = units.filter((u) => (spell ? reaches(u.kind, spell, target) : isCaster(u.kind))).map((unit): Caster => {
    const mana = Math.max(0, manaNow(unit, tick) - (reserved.get(unit.id) ?? 0));
    return { unit, mana, enough: mana >= need };
  });
  const d = ({ unit: u }: Caster): number => Math.hypot(u.x - at.x, u.y - at.y);
  return all.sort((a, b) => Number(b.enough) - Number(a.enough) || (a.enough ? d(a) - d(b) : b.mana - a.mana) || a.unit.id - b.unit.id)[0] ?? null;
}

/** Mitä hiiren vieressä lukee kohteen kohdalla. */
export function castLines(spell: SpellKind, t: SpellTarget | null, caster: Caster | null, at?: Vec, units: readonly OwnView[] = []): { text: string; bad: boolean }[] {
  const fi = getLang() === 'fi';
  const weather = canCast('weatherMage', spell);
  const who = caster?.unit.kind ?? 'sorcerer', walkCloser = weather ? tr('Weather mage will walk closer first', 'Säävelho kävelee ensin lähemmäs') : fi ? `${cap(KIND_NAMES[who][0])} kävelee ensin lähemmäs` : `${cap(KIND_NAMES[who][0])} will walk closer first`;
  if (isPointSpell(spell)) {
    const mana = SPELLS[spell].mana;
    const lasts = weather ? (fi ? `, kestää ${SPELLS[spell].seconds} s` : `, lasts ${SPELLS[spell].seconds} s`) : '';
    const lines = [{ text: `${SPELL_NAMES[spell]}: ${mana} ${fi ? 'manaa' : 'mana'}${lasts}`, bad: false }];
    if (caster && !caster.enough) lines.push({ text: manaLack(mana, caster.mana), bad: true });
    else if (caster?.unit.live && at && Math.hypot(caster.unit.x - at.x, caster.unit.y - at.y) > SPELLS[spell].range) lines.push({ text: walkCloser, bad: false });
    return lines;
  }
  if (!t) {
    return [{
      text: spell === 'mindControl' || spell === 'lightning'
        ? tr('Point at an enemy unit', 'Osoita vihollisen joukkoa')
        : spell === 'heal'
          ? tr('Point at your own or an allied living unit', 'Osoita omaa tai liittolaisen elävää joukkoa')
          : tr('Point at your own unit', 'Osoita omaa joukkoa'),
      bad: false,
    }];
  }
  const fail = spellFail(spell, t, units);
  if (fail) return [{ text: fail, bad: true }];
  const { mana, seconds } = spellCost(spell, t.kind, who);
  const lines = [{
    text: spell === 'heal'
      ? (fi ? `${cap(KIND_NAMES[t.kind][0])}: ${mana} manaa, +${HEAL_AMOUNT} kestopistettä` : `${cap(KIND_NAMES[t.kind][0])}: ${mana} mana, +${HEAL_AMOUNT} HP`)
      : spell === 'lightning'
      ? `${cap(KIND_NAMES[t.kind][0])}: ${mana} ${fi ? 'manaa' : 'mana'}, ${LIGHTNING.dmgMin}–${LIGHTNING.dmgMax} ${fi ? 'vahinkoa' : 'damage'}`
      : fi
      ? `${cap(KIND_NAMES[t.kind][0])}: ${mana} manaa, kestää ${seconds} s`
      : `${cap(KIND_NAMES[t.kind][0])}: ${mana} mana, lasts ${seconds} s`,
    bad: false,
  }];
  if (caster && !caster.enough) lines.push({ text: manaLack(mana, caster.mana), bad: true });
  else if (caster?.unit.live && Math.hypot(caster.unit.x - t.at.x, caster.unit.y - t.at.y) > spellInfo(who, spell).range) lines.push({ text: walkCloser, bad: false });
  return lines;
}
export const manaLack = (need: number, have: number): string =>
  getLang() === 'fi'
    ? `Mana ei riitä: tarvitaan ${need}, nyt ${Math.floor(have)}`
    : `Not enough mana: need ${need}, have ${Math.floor(have)}`;
const weatherGuide = (spell: SpellKind): string | null => {
  switch (spell) {
    case 'iceBridge': return tr('Ice bridge: click water. The bridge points away from the caster. Units on it drown when it melts.', 'Jääsilta: klikkaa vettä. Silta osoittaa loitsijasta poispäin. Sulava jää hukuttaa päällä olevat.');
    case 'fog': return tr('Fog: click anywhere on the map. Also shortens the sight of your own units.', 'Sumu: klikkaa mihin tahansa kartalla. Lyhentää myös omien näköä.');
    case 'mud': return tr('Mud: click anywhere on the map. Also slows your own ground units.', 'Muta: klikkaa mihin tahansa kartalla. Hidastaa myös omia maajoukkoja.');
    case 'headwind': return tr('Headwind: click anywhere on the map. Also slows your own ships and flying units.', 'Vastatuuli: klikkaa mihin tahansa kartalla. Hidastaa myös omia laivoja ja lentäviä.');
    case 'lightning': return tr('Lightning: click an enemy unit.', 'Salama: klikkaa vihollisen joukkoa.');
    default: return null;
  }
};
export const castGuide = (spell: SpellKind): string =>
  weatherGuide(spell) ?? (spell === 'mindControl'
    ? tr('Click an enemy unit to mind-control.', 'Klikkaa vihollisen joukkoa, jonka otat hallintaan.')
    : spell === 'fireball'
      ? tr('Fireball: click anywhere on the map. Hits friendly units and buildings too.', 'Tulipallo: klikkaa mihin tahansa kartalla. Osuu myös omiin joukkoihin ja rakennuksiin.')
      : spell === 'raiseDead' || spell === 'corpseBlast'
        ? `${SPELL_NAMES[spell]}: ${tr('click a fallen unit.', 'klikkaa kaatunutta.')}`
      : spell === 'deadMemory'
        ? `${SPELL_NAMES[spell]}: ${tr('click a fallen enemy messenger, scout or spy.', 'klikkaa kaatunutta vihollisen viestinviejää, tiedustelijaa tai vakoojaa.')}`
      : spell === 'heal'
        ? `${SPELL_NAMES[spell]}: ${tr('click one of your own or an allied living unit.', 'klikkaa omaa tai liittolaisen elävää joukkoa.')}`
        : `${SPELL_NAMES[spell]}: ${tr('click one of your own units.', 'klikkaa omaa joukkoa.')}`);

// ---- Hallittu yksikkö ----
export const secondsLeft = (until: number, tick: number): number => Math.max(0, Math.ceil((until - tick) / TPS));

/** Näkymättömyyden jäljellä oleva aika: sekunnit ja osuus loitsun koko kestosta 0..1. */
export interface CloakLeft { seconds: number; part: number }
/** Joukkojen lyhin jäljellä oleva näkymättömyys. null, jos kukaan ei ole loitsulla näkymätön (yö piilottaa vakoojan ilman aikaa). */
export function cloakLeft(units: readonly Pick<OwnView, 'hiddenUntil'>[], tick: number): CloakLeft | null {
  let until = Infinity;
  for (const u of units) if (u.hiddenUntil !== undefined && u.hiddenUntil > tick) until = Math.min(until, u.hiddenUntil);
  if (until === Infinity) return null;
  return { seconds: secondsLeft(until, tick), part: Math.min(1, (until - tick) / (TPS * SPELLS.cloak.seconds)) };
}
export const canForge = (u: Pick<OwnView, 'thrall'>): u is OwnView & { thrall: ThrallView & { edit: NonNullable<ThrallView['edit']> } } => !!u.thrall?.edit;
export const FORGE_LABEL: { readonly sketch: string; readonly order: string } = localizedRecord(
  { sketch: 'Forge map', order: 'Forge order' },
  { sketch: 'Väärennä kartta', order: 'Väärennä käsky' },
);
const carriesSketch = sketches;
const near = (u: OwnView, own: readonly OwnView[], ok: (k: UnitKind) => boolean): boolean =>
  own.some((o) => !o.thrall && o.live && ok(o.kind) && Math.hypot(o.x - u.x, o.y - u.y) <= FORGE.radius);

/** Kantamalla olevan sorcererin suurin mana, tai null jos yhtään ei ole näkyvissä. */
export function forgeCasterMana(u: Vec, own: readonly OwnView[], tick: number): number | null {
  const all = own.filter((o) => isForger(o.kind) && !o.thrall && o.live && Math.hypot(o.x - u.x, o.y - u.y) <= FORGE.radius).map((o) => manaNow(o, tick));
  return all.length ? Math.max(...all) : null;
}

/** Oppilaan hallinnan rajat kartan väärennyksessä. */
export const pupilLimit = (): string => (getLang() === 'fi'
  ? ` Oppilaan hallinnassa se näkyy ${PUPIL_FORGE.see} ruudun päähän kaappauspaikasta, ja sitä voi muuttaa ${PUPIL_FORGE.edit} ruudun päähän (vihreä raja).`
  : ` Under an apprentice you see it up to ${PUPIL_FORGE.see} tiles from the place of capture and can change it up to ${PUPIL_FORGE.edit} tiles away (green line).`);

/** Mitä hallitulla voi tehdä juuri nyt: kenen luo se pitää viedä, jos väärentäminen ei vielä onnistu. */
export function thrallHelp(u: OwnView, own: readonly OwnView[]): string {
  const fi = getLang() === 'fi';
  const who = cap(KIND_NAMES[u.kind][0]), edit = u.thrall?.edit;
  if (edit) {
    const near = u.thrall?.limit ? pupilLimit() : '';
    if (fi) {
      return edit.what === 'order'
        ? `Velho voi muuttaa käskyn, jota ${KIND_NAMES[u.kind][0]} vie (${FORGE.letterMana} manaa).`
        : `Velho voi muuttaa karttaa, jonka ${KIND_NAMES[u.kind][0]} vie kotiin. Se ei maksa lisää manaa.${near}`;
    }
    return edit.what === 'order'
      ? `Sorcerer can alter the order this ${KIND_NAMES[u.kind][0]} is carrying (${FORGE.letterMana} mana).`
      : `Sorcerer can alter the map this ${KIND_NAMES[u.kind][0]} is bringing home. It costs no extra mana.${near}`;
  }
  if (carriesSketch(u.kind)) {
    if (fi) {
      return near(u, own, isForger) ? 'Tätä karttaa ei voi muuttaa juuri nyt.'
        : `Vie ${KIND_NAMES[u.kind][0]} velhon lähelle (enintään ${FORGE.radius} ruutua), niin voit väärentää sen kartan.`;
    }
    return near(u, own, isForger) ? 'This map cannot be altered right now.'
      : `Bring the ${KIND_NAMES[u.kind][0]} near a sorcerer (within ${FORGE.radius} tiles) to forge its map.`;
  }
  if (isCarrierOfNews(u.kind) && !carriesSketch(u.kind)) {
    if (fi) {
      return near(u, own, isForger) ? `${who} on jo palaamassa, joten käskyä ei voi enää muuttaa.`
        : `Vie ${KIND_NAMES[u.kind][0]} velhon lähelle (enintään ${FORGE.radius} ruutua), niin voit väärentää sen käskyn manalla.`;
    }
    return near(u, own, isForger) ? `The ${KIND_NAMES[u.kind][0]} is already returning, so the order can no longer be altered.`
      : `Bring the ${KIND_NAMES[u.kind][0]} near a sorcerer (within ${FORGE.radius} tiles) to forge its order using mana.`;
  }
  return fi ? `${who} tottelee sinua, kunnes hallinta päättyy.` : `${who} obeys you until mind control ends.`;
}

/** Mikä keskeyttää muokkaamisen: aika loppui, yksikkö ei ole enää hallinnassa (loitsija tai yksikkö kuoli) tai velho jäi kauas. was = hallinta viimeksi nähtynä. */
export type CloseCause = 'time' | 'gone' | 'far';
export function closeCause(was: ThrallView, now: Pick<OwnView, 'thrall'> | undefined, tick: number): CloseCause | null {
  if (!now?.thrall) return was.until <= tick + 1 ? 'time' : 'gone';
  return now.thrall.edit ? null : 'far';
}
/** Mitä pelaajalle kerrotaan, kun muokkaus keskeytyi kesken muutosten. Väärennös meni läpi vain, jos yksikkö elää, joten 'gone' on silloin loitsijan kuolema. */
export function interruptText(cause: CloseCause, kind: UnitKind, fate: 'ok' | 'late' | { bad: string }): string {
  const why = cause === 'time' ? tr('Time ran out.', 'Aika loppui.') : cause === 'far' ? tr('The sorcerer fell too far behind.', 'Velho jäi liian kauas.') : tr('The sorcerer died.', 'Velho kuoli.');
  if (fate === 'ok') {
    const release = kind === 'messenger' || kind === 'pigeon' ? tr(`Press Release so the ${KIND_NAMES[kind][0]} delivers it.`, `Paina Vapauta, niin ${KIND_NAMES[kind][0]} vie sen perille.`) : tr('Press Release so the map gets carried home.', 'Paina Vapauta, niin kartta lähtee kotiin.');
    return `${why} ${tr('The forgery went through as it was.', 'Väärennös meni läpi sellaisenaan.')}${cause === 'far' ? ` ${release}` : ''}`;
  }
  const lost = tr('The forgery did not go through', 'Väärennös ei mennyt läpi');
  if (fate !== 'late') return `${why} ${lost}: ${fate.bad}.`;
  const name = cap(KIND_NAMES[kind][0]);
  return cause === 'gone' ? `${tr(`${name} is no longer under your control.`, `${name} ei ole enää hallinnassasi.`)} ${lost}.` : `${why} ${lost}.`;
}

/** Miksi muokkaustila sulkeutuu, tai null, jos se saa jatkua. was = hallinta viimeksi nähtynä. */
export function closeReason(kind: UnitKind, was: ThrallView, now: OwnView | undefined, tick: number): string | null {
  const fi = getLang() === 'fi';
  const name = cap(KIND_NAMES[kind][0]);
  if (!now?.thrall) {
    return was.until <= tick + 1
      ? (fi ? 'Hallinta päättyi. Muutoksia ei tehty.' : 'Mind control ended. No changes were made.')
      : (fi ? `${name} ei ole enää hallinnassasi. Muutoksia ei tehty.` : `${name} is no longer under your control. No changes were made.`);
  }
  return now.thrall.edit ? null : (fi ? 'Velho ei ole enää tarpeeksi lähellä. Muutoksia ei tehty.' : 'Sorcerer is no longer close enough. No changes were made.');
}

// ---- Valejoukot ----
/** Taistelujoukot, joilta oma valejoukko voi näyttää. */
export const decoyLooks = (faction: Faction): UnitKind[] =>
  KIND_ORDER.filter((k) => isSoldier(k) && isTrainable(k) && [undefined, faction].includes(TRAINING[k].faction));
/** Nykyinen ulkoasu: yhteinen kaikille tai null, jos se vaihtelee. */
export function commonLooks(units: readonly OwnView[]): UnitKind | null {
  const all = new Set(units.filter((u) => u.kind === 'decoy').map((u) => u.looks));
  return all.size === 1 ? [...all][0]! : null;
}

export const HIDDEN_TEXT: { readonly cloak: string } = localizedRecord(
  { cloak: 'Invisible to all enemies' },
  { cloak: 'Näkymätön kaikilta vihollisilta' },
);

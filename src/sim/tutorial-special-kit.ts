// Erikoisjoukkotutoriaalin vaiheiden pohja: vaiheiden tunnisteet ja yhteisten apurien (tutorial-steps.ts) lisäksi vihollisen armeija ja
// loitsujen manan täydennys. Luvut ovat tiedostoissa tutorial-special-ch1..4.ts ja ohjaaja tiedostossa tutorial-special.ts.
import { CASTERS } from './data';
import type { FoeArmy } from './tutorial-special-foe';
import { KNOWLEDGE_SPOT, MEADOW, PLAYER_BASE } from './tutorial-special-map';
import { StepKit, chk, type FoeOptions, type StepCard, type StepNeed, type TutorialStep } from './tutorial-steps';
import { TPS, type Faction, type TutorialPermissions, type UnitKind } from './types';
import type { World } from './world';

/** Vaiheiden järjestys ja tunnisteet. Indeksi on TutorialState.stepIndex. */
export const SPECIAL_STEPS = [
  'pigeon', 'letter', 'knowledge', 'centaur', 'shield',
  'night_raid', 'magic_one', 'magic_two',
  'castle_attack', 'wall', 'air_strike',
  'final_battle',
] as const;
export type SpecialStepId = (typeof SPECIAL_STEPS)[number];
export const specialStep = (id: SpecialStepId): number => SPECIAL_STEPS.indexOf(id);
export const SPECIAL_FINALE = SPECIAL_STEPS.length - 1;

export type SpecialStep = TutorialStep<SpecialKit, SpecialStepId>;
export { chk, type FoeOptions, type StepCard, type StepNeed };

/** Puolen omat joukot: yöisku, taika, murto ja ilmaisku. */
export interface OwnKinds { raider: 'giant' | 'spy'; mage: 'necromancer' | 'weatherMage'; breaker: 'powderCart' | 'mole'; flyer: 'flyingWagon' | 'griffinRider' }
export const ownKinds = (f: Faction): OwnKinds => (f === 'brute'
  ? { raider: 'giant', mage: 'necromancer', breaker: 'powderCart', flyer: 'flyingWagon' }
  : { raider: 'spy', mage: 'weatherMage', breaker: 'mole', flyer: 'griffinRider' });
/** Montako murtajaa linnan rinnalle tehdään ennen kuin vihollinen hyökkää: 2 ruutikärryä tai yksi M.O.L.E. */
export const BREAKERS: Record<Faction, number> = { brute: 2, noble: 1 };

export class SpecialKit extends StepKit {
  /** Vihollisen leiri ja armeija (tutorial-special-foe.ts). Ohjaaja asettaa tämän heti alussa. */
  army!: FoeArmy;

  constructor(w: World, faction: Faction, perms: () => TutorialPermissions) {
    super(w, faction, perms, { name: 'Erikoisjoukkotutoriaali', mapKind: 'classic', base: PLAYER_BASE, meadow: MEADOW, knowledge: KNOWLEDGE_SPOT });
  }
  get kinds(): OwnKinds { return ownKinds(this.faction); }

  /** Loitsuharjoitukset maksavat enemmän kuin yhden täyden manan: pelaajan loitsijoille lisätään näin paljon manaa sekunnissa. Kutsutaan joka askeleella. */
  feedMana(kind: UnitKind, perSecond: number): void {
    const max = CASTERS[kind]?.mana ?? 0;
    for (const u of this.own(kind)) u.mana = Math.min(max, u.mana + perSecond / TPS);
  }
}

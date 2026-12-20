// Erikoisjoukkotutoriaalin pelaaja: koko tutoriaali alusta voittoon. Luvut ovat omissa tiedostoissaan; sama ajuri käy testiin ja selaimeen.
import type { Faction, TutorialGame } from '../src/sim/types';
import { chapterOnePlay } from './special-player-ch1';
import { chapterTwoPlay } from './special-player-ch2';
import { chapterThreePlay } from './special-player-ch3';
import { finalePlay } from './special-player-ch4';

export function* specialPlay(g: TutorialGame, faction: Faction): Generator<string | undefined, void, undefined> {
  yield* chapterOnePlay(g, faction);
  yield* chapterTwoPlay(g, faction);
  yield* chapterThreePlay(g, faction);
  yield* finalePlay(g, faction);
}

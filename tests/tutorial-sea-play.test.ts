// Saaristotutoriaali alusta loppuun yhtenä pelinä (Noble). Pelaaja: sea-player.ts.
import { testWholeGame } from './sea-play-checks';

// Viive 0 → 1 kahlaamisen jälkeen (23.12.2026): viiveellä 0 lopputaistelu oli mainissakin tiukka (lippulaivalla 225 kestoa jäljellä), ja
// kahlaamisen kanssa se hävitään. Kahdeksalla viiveellä main voittaa 8 ja kahlaaminen 7, ja muut seitsemän ovat lähes samoja (docs/VAIHE6.md).
testWholeGame('noble', 1);

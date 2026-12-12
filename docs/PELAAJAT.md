# Pelaajat: pelin ydin vaiheesta 3 alkaen

Tämä on koodin sopimus. Pelin säännöt ovat `VAIHE*.md`-tiedostoissa. Vaiheessa 2 pelaaja oli aina `team === 0` ja vihollinen `team === 1`, ja vain pelaajalla oli talous ja oma käsitys maailmasta. Vaiheesta 3 alkaen kaikki pelaajat ovat samanlaisia: ihminen, verkkopelaaja ja tekoäly.

## Käsitteet

- **Pelaaja** (`PlayerId`, 0..3): oma kuningas, faction, kulta, puu, kehitystasot, kartta ja tieto (`Belief`).
- **Puoli** (`Team`, 0 | 1): pelaajat, jotka ovat samalla puolella, ovat liittolaisia. 1 vs. 1 -ottelussa puoli ja pelaaja ovat sama asia.
- **Omistaja** (`owner: PlayerId`) on jokaisella yksiköllä ja rakennuksella. `team` on omistajan puoli.
- `World.players: Player[]` sisältää kaiken, mikä on pelaajakohtaista:

```ts
interface Player {
  id: PlayerId; team: Team; faction: Faction;
  control: 'seat' | 'script';   // seat = käskyt tulevat Seatin kautta (ihminen tai tekoäly), script = enemy.ts:n harjoitusvihollinen
  gold: number; wood: number;
  upgrades: Record<UpgradeKind, number>; multipliers: Multipliers; power: PowerTable;
  base: Vec;                    // aloituspaikka
  king: Unit;
  ours: Set<number>;            // ruudut, joissa on joskus ollut oma rakennus
  belief: Belief | null;        // scriptillä ei ole käsitystä: se tietää maaston aina
}
```

- `World.terrain` korvautuu kahdella puolikohtaisella näkökulmalla `World.ground: [Uint8Array, Uint8Array]`: oman puolen portit ovat `GATE`, vastapuolen `BUILDING`. Muuten ne ovat samat.
- Scriptin yksiköt käyttävät suoraan oman puolensa `ground`-taulukkoa suunnistukseen, kuten `w.foe` aiemmin.
- Säännöt eivät koskaan vertaa `team === 0` tai `owner === 0`. Ne vertaavat kahta yksikköä toisiinsa tai saavat pelaajan parametrina.

## Ottelu ja paikat

```ts
interface MatchSetup { seed: string; players: { faction: Faction; team: Team; control: 'seat' | 'script' }[]; forgedStart?: boolean }
function createMatch(setup: MatchSetup): MatchHandle;
interface MatchHandle { step(): void; seat(id: PlayerId): Game; readonly tick: number; readonly over: boolean }
```

- `Game` (types.ts) on yhden pelaajan paikka: sen `view()`, `command()`, `train()` jne. koskevat vain sitä pelaajaa. `GameView` ei kerro muista pelaajista mitään, mitä pelaaja ei voi tietää.
- `createGame(seed, faction)` säilyy: se on harjoitusottelu, jossa pelaaja 0 on paikalla ja pelaaja 1 on script. Sen kulku on askel askeleelta sama kuin ennen muutosta.
- `seat(id).step()` on sallittu vain, jos ottelussa on yksi paikka. Muuten ottelua askelletaan `MatchHandle.step()`:llä.
- Tekoäly käyttää samaa `Game`-rajapintaa kuin ihminen eikä näe muuta.

## Säännöt koodille

- Determinismi: sama asetelma ja samat käskyt samoilla askelilla antavat aina saman ottelun. Pelaajien käskyt käsitellään pelaajan numeron järjestyksessä.
- Kun ottelussa on kaksi paikkaa, asetelma on reilu: kummallakin on kuningas aukealla, saman verran resursseja ja sama etäisyys lähimpään kaivokseen, eikä partioita tai valmista tukikohtaa ole.
- Yksi askel ja kaikkien näkymät: alle 3 ms, kun kahdella pelaajalla on kummallakin 100 joukkoa.

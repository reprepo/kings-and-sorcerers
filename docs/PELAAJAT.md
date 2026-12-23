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
  king: Unit;                   // sama yksikkö myös kuoltuaan
  left: boolean;                // luovutti tai katosi lopullisesti
  heir: PlayerId | null;        // liittolainen, jolle lähteneen omaisuus siirtyi
  ours: Set<number>;            // ruudut, joiden viimeisin rakennus on tai oli oma
  belief: Belief | null;        // scriptillä ei ole käsitystä: se tietää maaston aina
  ids: { next: number };        // seuraavan yksikön tai rakennuksen id
}
```

- `World.terrain` korvautuu kahdella puolikohtaisella näkökulmalla `World.ground: [Uint8Array, Uint8Array]`: oman puolen portit ovat `GATE`, vastapuolen `BUILDING`. Muuten ne ovat samat.
- Scriptin yksiköt käyttävät suoraan oman puolensa `ground`-taulukkoa suunnistukseen (`knowsGround(w, u)`).
- `World.occupied` kertoo, minkä rakennuksen ruutu on kyseessä. `Belief.me` kertoo, kenen käsitys se on.
- **Tunnukset:** kun paikkoja on monta, jokaisella pelaajalla on oma numerosarja (pelaaja 1 alkaa miljoonasta). Yhteisestä sarjasta näkisi, montako joukkoa toinen on tehnyt. Uusi id otetaan aina omistajan `ids`-laskurista. Käskyjen `seq` on kaikille yhteinen, jotta eri pelaajien käskyt samalle yksikölle ovat selvässä järjestyksessä. Siksi sitä ei saa näyttää: `PendingView.seq` on pelaajan oma numero.
- Säännöt eivät koskaan vertaa `team === 0` tai `owner === 0`. Ne vertaavat kahta yksikköä toisiinsa tai saavat pelaajan parametrina.

## Ottelu ja paikat

```ts
interface MatchSetup { seed: string; players: { faction: Faction; team: Team; control: 'seat' | 'script' }[]; forgedStart?: boolean }
function createMatch(setup: MatchSetup): MatchHandle;
interface MatchHandle { step(): void; seat(id: PlayerId): Game; readonly tick: number; readonly over: boolean }
```

- `Game` (types.ts) on yhden pelaajan paikka: sen `view()`, `command()`, `train()` jne. koskevat vain sitä pelaajaa. `GameView` ei kerro muista pelaajista mitään, mitä pelaaja ei voi tietää. Tekoälylle on lisäksi `remembered()`: omin silmin nähdyt vihollisen rakennukset, joita ei ole pyyhitty kartalta. Se ei kuulu näkymään eikä kulje verkossa.
- `createGame(seed, faction)` säilyy: se on harjoitusottelu, jossa pelaaja 0 on paikalla ja pelaaja 1 on script. Sen kulku on askel askeleelta sama kuin ennen muutosta.
- `seat(id).step()` on sallittu vain, jos ottelussa on yksi paikka. Muuten ottelua askelletaan `MatchHandle.step()`:llä.
- `createMatch` on tiedostossa `game.ts`. Se hyväksyy kaksi puolta, joilla on yhteensä 2–6 pelaajaa (myös epätasaiset, kuten 1 vs. 2 tai 2 vs. 4), tai FFA:n (2–6 pelaajaa, jokainen omalla puolellaan). 1 vs. 1 ja 2 vs. 2 käyttävät omia aloituspaikkojaan. Muissa kahden puolen asetelmissa kartta tehdään kuten FFA:lle, ja paikat jaetaan puolille niin, että omat ovat lähekkäin (`teamSpawn: 'sides'`) tai satunnaisesti (`'random'`). 5–6 pelaajaa vaatii vähintään suuren kartan.
- Puolella voi olla useampi liittolainen: valot, kartat ja maasto yhdistyvät jokaisen pelissä olevan liittolaisen kanssa. Näkymän `ally` ja lahjoitukset koskevat ensimmäistä pelissä olevaa liittolaista.
- Pelaaja on pelissä (`isPlaying`), kun hän ei ole lähtenyt ja hänen puolellaan elää ainakin yksi kuningas. Oma kuningas voi siis olla kuollut: näkymässä ei silloin ole omaa `commander`-joukkoa, ja `AllyInfo.kingAlive` voi olla `false`, vaikka `linked` on `true`.
- `TrailView.team` ja `RevealView`n `team` ovat katsojan kannalta: 0 = oma puoli, 1 = vastapuoli.
- Puoli häviää, kun sen kaikki kuninkaat ovat kaatuneet. Jos viimeiset kuninkaat kaatuvat samalla askeleella, kumpikin puoli saa tuloksen `won` (`resultFor`).
- `forgedStart: true` väärentää jokaisen paikan palaavan scoutin piirroksen. Muuten piirros on tosi. `createGame` käyttää väärennystä.
- Käskyt vaikuttavat heti kutsuttaessa. Siksi kutsujan (palvelin tai tekoälyn ajaja) pitää antaa saman askeleen käskyt pelaajan numeron järjestyksessä.
- Tekoäly käyttää samaa `Game`-rajapintaa kuin ihminen eikä näe muuta.

## Säännöt koodille

- Determinismi: sama asetelma ja samat käskyt samoilla askelilla antavat aina saman ottelun, kun pelaajien käskyt annetaan pelaajan numeron järjestyksessä.
- Kun ottelussa on kaksi paikkaa, asetelma on reilu: kummallakin on kuningas aukealla, saman verran resursseja ja oma kaivos 5–7 ruudun päässä (etäisyys arvotaan kummallekin erikseen), eikä partioita tai valmista tukikohtaa ole.
- Yksi askel ja kaikkien näkymät: alle 3 ms, kun kahdella pelaajalla on kummallakin 100 joukkoa.

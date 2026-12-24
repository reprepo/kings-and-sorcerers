# Vaihe 1: yksinpelitesti, tarkat säännöt

Tämä tarkentaa SUUNNITELMA.md:n vaiheen 1. Yhteiset tyypit ja vakiot ovat tiedostossa `src/sim/types.ts`.
Kohdat merkinnällä *(oletus)* ovat Clauden valintoja, joita ette ole vahvistaneet.

## Rakenne

| Kansio | Tehtävä | Saa tuoda |
|---|---|---|
| `src/sim` | Säännöt. Ei DOMia, Pixiä, `Math.random`ia eikä kelloa: sama seed ja samat käskyt antavat aina saman ottelun. | vain itseään |
| `src/render` | Piirtää `GameView`n. | `sim/types`, `sim/data` ja simulaation laskenta-apurit ja vakiot |
| `src/ui` | Valikot, paneeli, hiiri ja näppäimistö. | samat kuin `src/render`, `sim/game`, `render` |

Piirto ja käyttöliittymä eivät koskaan näe totuutta, vain `GameView`n. Siksi ne eivät saa tuoda ottelun tilaa (`World`, `Belief`).

## Tieto

- **Yhteydessä** on oma joukko, joka on enintään `COMMAND_RADIUS` ruudun päässä omasta komentajasta. Se näkyy reaaliajassa, valaisee ympäristönsä ja tottelee heti.
- **Kaukana** olevasta joukosta näkyy vain viimeisin tiedetty paikka (haamu). Kuolemastakaan ei kuulu mitään.
- Haamu päivittyy, kun joukko palaa yhteyteen tai lähetti palaa.
- **Vain scout** jättää karttaan pysyvän jäljen. Reaaliaikaisesti nähty alue katoaa näkyvistä, kun joukko lähtee, jos sitä ei ole piirretty.
- Scoutin piirros (maasto ja vihollismerkinnät) siirtyy pelaajan kartalle, kun scout on `BASE_RADIUS`in sisällä omasta linnasta. Uudempi tieto korvaa vanhemman. Vanha merkintä poistuu, jos scout näki sen paikan myöhemmin tyhjänä.
- Vihollismerkinnät haalistuvat ajan myötä, maasto ei.
- Alussa tukikohdan ympäristö (säde noin 13) on valmiiksi piirretty.

## Liikkuminen

- Joukko suunnistaa käskyn mukana saamallaan kartan kopiolla ja sillä, mitä se itse näkee.
- **Tyhjä kohta kartassa:** joukko etsii tien itse.
- **Väärä kohta kartassa** (kartta väitti kuljettavaksi, mutta ei ole): taistelujoukko kävelee esteelle asti, pysähtyy (`blocked`) ja odottaa uutta käskyä.
- Scoutit ja lähetit kiertävät aina itse. *(oletus)*
- Scout palaa käskyn viimeisen pisteen jälkeen itse tukikohtaan. *(oletus)*

### Reitti piirtyy itse

- Pelaaja valitsee vain määränpään. Peli laskee reitin **pelaajan kartasta** ja piirtää sen kartalle, jo ennen klikkausta, kun komento on valittuna.
- Piirretty reitti ei paljasta virhettä: se kulkee väärennetyn sillan yli, jos kartassa on sellainen.
- Reittiä laskettaessa otetaan huomioon myös se maasto, joka näkyy juuri sillä hetkellä reaaliajassa. Se ei jää karttaan. *(oletus)*
- Yhteydessä olevan joukon reitti päivittyy, kun joukko kiertää esteen. Kun joukko on hyökkäyskäskynsä perillä klikatun kohteen kimpussa, viiva päättyy suoraan kohteeseen eikä kierrä sillan tai meren kautta. Kaukaisen joukon reitti on se, joka sille käskettiin.
- Valitun joukon reitti näkyy selvästi. Vahvistamaton reitti näkyy katkoviivana, vaikka joukko ei olisi valittuna.
- Vedetystä linjakäskystä näkyvät koko viiva ja jokaisen joukon paikka pallona, kunnes joukot ovat perillä. Valitsemattomien joukkojen linja näkyy himmeämpänä, ja vain kun käsky on vielä matkalla.
- Omia reittipisteitä voi yhä antaa pikavalinnalla Shift + oikea klikkaus. *(oletus)*

## Lähetit

- Käsky kaukaiselle joukolle synnyttää lähetin lähimmän komentajan luo. Yksi lähetti kiertää kaikki käskyn kaukaiset joukot. Lähettejä on rajattomasti. *(oletus)*
- Lähetti etsii joukkoa viimeisestä tiedetystä paikasta ja sen jälkeen niistä määränpäistä, joihin joukko on käsketty.
- Perille päästyään lähetti palaa komentajan luo ja kertoo joukon paikan, kunnon ja tilan. Jos joukkoa ei löydy, se merkitään kateissa olevaksi. Minuutin kuluttua peli olettaa sen kuolleeksi ja poistaa sen pelaajan kartalta, vaikka se eläisi. Se palaa kartalle, kun se on taas yhteydessä. Jos joukosta on kuultu muualta lähetin lähdön jälkeen, sitä ei merkitä, mutta pelaaja saa silti ilmoituksen, ettei lähetti löytänyt sitä, ellei uudempi käsky ole jo korvannut vietyä. Laivan matkustajien säännöt ovat `SAARISTO_JA_ILMASOTA.md`:ssä.
- Vihollinen voi tappaa lähetin. Kuolemasta ei kerrota heti. Vasta kun lähetin olisi pitänyt palata jo aikaa sitten, loki kertoo, ettei sitä ole kuulunut. Myöhästymisraja lasketaan vain siitä, mitä pelaaja tietää (matkan pituus edestakaisin ja reilu vara), joten myös elossa oleva mutta myöhässä oleva lähetti aiheuttaa saman ilmoituksen.
- Käskyillä on järjestysnumero. Joukko ei tottele vanhempaa käskyä uudemman jälkeen.

## Taistelu

Kuten Warcraftissa: kestopisteet, vahinkoväli, panssari (vähennys `0.06a / (1 + 0.06a)`), lyöntiväli ja kantama.

| Yksikkö | HP | Vahinko | Panssari | Lyöntiväli s | Kantama | Nopeus ruutua/s | Näkö |
|---|---|---|---|---|---|---|---|
| Miekkamies | 120 | 10–14 | 3 | 1.3 | 1.1 | 2.2 | 7 |
| Jousimies | 70 | 8–12 | 0 | 1.5 | 5.5 | 2.3 | 8 |
| Scout | 60 | – | 0 | – | – | 3.8 | 9 |
| Lähetti | 40 | – | 0 | – | – | 4.2 | 7 |
| Pääkomentaja | 500 | 18–24 | 5 | 1.4 | 1.2 | 2.0 | 9 |

Miekkamies ja jousimies ovat väliaikaisia, koska joukkotyypit ovat vielä päättämättä. *(oletus)*

**Pääkomentaja** liikkuu vapaasti ja tottelee aina heti. Käskyt lähtevät, yhteys mitataan ja lähetit palaavat sinne, missä hän on. Lähetti tietää aina, missä hän on. *(oletus)* Oma linna valaisee ympäristönsä (säde 9), vaikka komentaja olisi poissa. *(oletus)* Alussa hänen käytöstilansa on attack when attacked, jotta hän ei lähde itse takaa-ajoon. *(oletus)* Vihollisen pääkomentaja pysyy testissä linnansa luona. *(oletus)*

**Käytöstila** (pysyvä, vaihdetaan käskyllä):
- **fire at will:** hyökkää jokaisen lähelle tulevan vihollisen kimppuun (noin 6 ruutua) ja auttaa 5 ruudun päässä olevaa omaa, jota lyödään
- **stand ground:** hyökkää aseensa kantamalla olevien kimppuun mutta ei lähde perään. Vain alueelle annettu hyökkäyskäsky liikuttaa sitä taistelussa.
- **attack when attacked:** lyö takaisin vain sitä, joka löi
- **don't attack:** ei taistele

**Fight** (pysyvä tila, joka kytketään F-käskyllä): joukko pysähtyy taistelemaan aina, käytöstilasta riippumatta.

**Matkalla:** liikekäsky vie perille taistelematta, ellei fight ole päällä. Hyökkäyskäskyn matkalla käytöstila ja fight voivat pysäyttää joukon taistelemaan. Perillä käytöstila ja fight ovat taas voimassa.

**Hyökkää alueelle:** joukko liikkuu alueelle (matkalla pätevät samat säännöt) ja hyökkää siellä kaikkien `ATTACK_AREA_RADIUS`in sisällä olevien kimppuun käytöstilasta riippumatta. Käsky päättyy, kun alue on tyhjä.

Takaa-ajo katkeaa noin 9 ruudun jälkeen, ja joukko jatkaa käskyään tai palaa paikalleen.

**Esteen yli ampuminen:** kun maata kulkevan ampujan reitti kohteen luo kiertäisi kaukaa (yli 8 ruutua suoraa matkaa pidempi) tai perille ei pääse, se ampuu lähimmästä vapaasta paikasta, josta ase yltää. Jousimies ampuu siis joen yli omalta rannaltaan. Lähitaistelija kiertää. Sama koskee aluehyökkäystä ja Taistele-käskyä: ampuja menee ensin oman rantansa reunaan alueen kohdalle ja ampuu sieltä niin kauan kuin kantamalla on vihollisia. Kun niitä ei enää ole, se jatkaa sillan kautta eikä enää käänny takaisin rantaan. Taistele-käskyllä rantaan mennään vain, jos alueella tiedetään olevan vihollisia, jotta vetäytyminen ei tee mutkaa. (`src/sim/combat.ts`, `shotSpot`, `aimsAtArea`, `banked`)

Klikatun kohteen hyökkäyskäskyssä kohde voi olla kaukanakin joen takana: ampuja menee silti ensin omalle rannalleen, ja paikka haetaan sen omalta kartalta. Jos kohde siirtyy pois kantamalta, ampuja kiertää sen luo eikä enää käänny takaisin rantaan. Kun kohde kaatuu, ampuja jää omalle puolelleen, ja jonon seuraava käsky alkaa. Jos rannalla ei ole kaikille ampumapaikkaa, loput kiertävät. (`src/sim/combat.ts`, `goesToShoot`, `stayAcross`)

## Asetelma

- Seedistä syntyvä 96×96 kartta: linnat vastakkaisissa kulmissa, niiden välissä joki. Sillalle sopivia kohtia on kolme: kahdessa on silta, yhdessä ei.
- Joki on kaikkialla vähintään kolme ruutua leveä, myös vinottain, haaroissa ja luotojen kohdalla (käyttäjän päätös 23.12.2026): eri rantojen rantavedet eivät kosketa toisiaan edes kulmastaan, joten joen yli ei pääse kahlaamalla (`mapgen.ts`, `widenRivers`; testi `river-width`).
- Pelaaja: pääkomentaja, 10 miekkamiestä, 6 jousimiestä, 3 scoutia. Neljäs scout on jo palaamassa.
- **Valmiiksi väärennetty kartta:** neljännen scoutin piirroksessa on olematon silta kolmannessa kohdassa ja keksitty vihollisarmeija oikean sillan luona. Muuten piirros on tosi. Peli ei kerro väärennöksestä ennen ottelun loppua.
- Vihollinen: pääkomentaja, vartiot ja partioita. Vihollinen ei hyökkää tukikohtaan, vaan puolustaa ja partioi. *(oletus)*
- **Voitto:** vihollisen pääkomentaja kuolee. **Tappio:** oma pääkomentaja kuolee tai kaikki taistelujoukot ovat kuolleet. *(jälkimmäinen on oletus)*
- Lopuksi voi katsoa totuuden: oikea kartta, jolle kaikki väärennökset on merkitty, ja luettelo niistä (`docs/VAIHE3.md`, Paljastuminen).

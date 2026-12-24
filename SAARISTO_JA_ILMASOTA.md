# Saaristokartta, laivat ja ilmajoukot: suunnitelma

Päivitetty 23.12.2026

Uusi karttatyyppi **Archipelago (suom. Saaristo)**, laivasto ja molempiin karttoihin tulevat ilmajoukot.

Merkinnät: *(ehdotus)* = Clauden ehdotus. **Vahvistit kaikki ehdotukset 17.12.2026** luvun 12 muutoksin, joten ne ovat nyt päätöksiä. **Hinnat ja taisteluarvot** saa säätää testiotteluiden perusteella, ja muutokset listataan lukuun 12.

---

## 1. Yhteenveto

| | Manner (Continent) | Saaristo (Archipelago) |
|---|---|---|
| Kartta | Nykyinen, ei muutu | Satunnainen meri ja erillisiä saaria |
| Karttakoot | Kaikki | Vain suuri, hyvin suuri ja massiivinen |
| Shipyard ja laivat | Ei | Kyllä |
| Air complex ja ilmajoukot | Kyllä | Kyllä |
| Rocket tower | Kyllä | Kyllä |

Eteneminen ottelussa:

1. **Päärakennus (taso 1):** vain scoutit ja lähetit pääsevät saarelta toiselle soutuveneillä.
2. **Fortress (taso 2):** shipyard, laivat ja rocket tower. Saarten valtaus ja maihinnousut alkavat. Air complex ja ilmasota avautuvat, kun pelaajalla on lisäksi lumber mill ja blacksmith.

## 2. Valinta aloitusruudussa

* Valinta **Kartta: Manner / Saaristo** on sekä yksinpelin valikossa että verkkopelin huoneessa. Oletus on Manner. *(oletus on ehdotus)* Mannerkartan aiempi nimi oli Klassinen (Classic). Koodissa sen tunnus on yhä `classic`, ja näissä dokumenteissa Classic tarkoittaa samaa karttaa.
* Verkkopelissä huoneen luoja valitsee kartan, ja muut näkevät valinnan.
* Kun Saaristo on valittu, pieni ja keskikokoinen kartta ovat pois käytöstä. Jos jompikumpi oli valittuna, koko vaihtuu suureksi. *(ehdotus)*
* Palvelin tarkistaa saman rajan, joten liian pientä saaristoa ei voi aloittaa.
* Yksinpelin **harjoitusvihollinen** ei ole valittavissa Saaristossa, koska sen hyökkäysaallot kävelevät perille. Vastustajana on tekoäly kolmella vaikeustasolla. *(ehdotus)*

## 3. Saariston synty

### Saaret

* Meri ja saaret syntyvät seedistä satunnaisesti. Sama seed tuottaa aina saman kartan.
* Saaret eivät koskaan kiinnity toisiinsa, eivät edes talvella jään kautta.
* Kahden saaren välissä on aina vähintään **10 ruutua** vettä. Talvella siitä jää auki vähintään 4 ruutua. *(luvut ovat ehdotus)*

| Saari | Kaivokset | Puu | Säde ruutuina *(ehdotus)* |
|---|---|---|---|
| Aloitussaari | 2 tavallista *(ehdotus)* | Metsiä | noin 17 |
| Iso saari | 2–3 tavallista | Metsiä | 13–18 |
| Pieni saari | 1 tavallinen | Vähän | 6–9 |
| Rikas pieni saari | 1 iso | Ei lainkaan | 6–8 |
| Keskussaari | 1 iso | Metsiä | 13–18 |

* Aloitussaaren kaivoksissa on 8 500, muissa tavallisissa 5 000 ja isossa 20 000 kultaa.
* Pienistä saarista satunnaisesti noin **neljäsosa** on rikkaita. Niille mahtuu päärakennus mutta ei kunnon puolustusta.
* Hyvin suurella ja massiivisella kartalla keskellä on **kaksi** keskussaarta.
* Muita kuin aloitussaaria on noin 5–8 suurella, 7–11 hyvin suurella ja 14–22 massiivisella kartalla, mutta aina vähintään yksi pelaajaa kohti. Niiden lisäksi vapaaseen mereen tulee pieniä ja keskikokoisia lisäsaaria, noin puolet muiden saarten määrästä (käyttäjän pyyntö 23.12.2026): saaria on yhteensä noin puolitoistakertaisesti. Lisäsaaret tasataan: enintään 45 ruudun päässä kodista olevien vapaiden saarten määrä eroaa pelaajien välillä enintään kaksi, yleensä enintään yhden.

### Reiluus

* Jokainen aloittaa omalta saareltaan, myös 2 vs. 2 -pelin liittolaiset. Liittolaisten saaret ovat vierekkäin, kun aloitustapa on "sides". *(ehdotus)*
* Aloitussaaret ovat yhtä hyviä: sama määrä kultaa, puuta ja rakennustilaa.
* Aloitussaaria on aina **kaksi enemmän kuin pelaajia** (käyttäjän idea 23.12.2026), ja pelaajat arvotaan niille. Oma paikka ei siis kerro, missä vastustaja on: 1v1:ssä hän voi olla kolmella muulla saarella. Tyhjäksi jäänyt aloitussaari on tavallinen vapaa saari, ja siellä on samat kaksi kaivosta ja metsät kuin kotisaarella. Aloitustavalla "sides" liittolaiset ovat kaikilla kokoonpanoilla (myös 3 vs. 3 ja 4 vs. 2) kehän vierekkäisillä paikoilla, eikä heidän välissään ole tyhjää aloitussaarta: tyhjät jäävät puolten väliin. Alun scout ei tutki aloitussaaria, joten sen piirros ei kerro, mitkä niistä ovat tyhjiä.
* Mahdolliset aloituspaikat laskee `islandAnchors` (`src/sim/types.ts`), jota sekä kartan luonti että tekoäly käyttävät. Tekoäly tietää paikat mutta ei sitä, mitkä ovat käytössä.
* Kun pelaajia on vähintään neljä, kahden tyhjän aloitussaaren välissä ei ole vain yhtä pelaajaa: hän saisi molemmat ja joku muu ei kumpaakaan.
* Matka lähimmälle vapaalle saarelle saa erota pelaajien välillä enintään 25 %. Muuten kartta arvotaan uudelleen. *(ehdotus)*
* Jokaisella saarella on rantaa, johon voi nousta maihin ja rakentaa shipyardin.
* Saaristossa ei ole jokia, siltoja eikä pyörteitä. *(ehdotus)*

## 4. Liikkuminen merellä

### Soutuvene

* **Lähetti ja scout** vaihtavat rannassa itsestään soutuveneeseen ja nousevat perillä maihin. Vene on ilmainen eikä vaadi shipyardia.
* Vene on hidas (1,8 ruutua sekunnissa) ja helppo upottaa. *(nopeus on ehdotus)*
* Lähettejä ja scoutteja voi siis yhä siepata ja huijata myös merellä.
* Kaikki muut, myös kuningas, työläiset ja vakooja, tarvitsevat kuljetuksen. *(ehdotus)* Poikkeus on velhon oppilas, joka saapuu ottelun alussa scoutin veneen kyydissä.

### Kuljetukset

* Transport shipiin ja air transportiin mahtuu kumpaankin **10 joukkoa**. Jokainen joukko vie yhden paikan, paitsi **jätti kaksi**.
* Jos kuljetus tuhoutuu, **kaikki kyydissä olevat kuolevat**. Jos kuningas on kyydissä, pelaaja häviää. Poikkeus: maan yllä putoavasta air transportista voi selvitä. Kyydissä olevat menettävät 60 % enimmäiskestostaan, ja eloonjääneet ovat hylyn ympärillä tainnutettuina 10 sekuntia.
* Kun kuningas tai minikomentaja on transport shipissä, laivan ympärillä on yhtä suuri käskytyskehä kuin hänellä on maalla. Sama koskee air transportia. *(air transport on ehdotus)*
* **Kyytiin:** valitse joukot ja klikkaa kuljetusta. **Maihin:** valitse kuljetus ja klikkaa Pura-painikkeen jälkeen rantaa. Molemmat voi laittaa jonoon Shiftillä. *(ehdotus)*
* Transport ship lastaa ja purkaa rannassa, air transport missä tahansa kuljettavassa maastossa. *(ehdotus)*
* Kyydissä olevat eivät ammu, eikä niihin voi tähdätä erikseen. *(ehdotus)*
* Kun kuljetus näkyy, myös vihollinen näkee, kuinka monta joukkoa siinä on. Se ei näe, keitä he ovat.

### Autolautta

Kun pelaaja käskee maajoukkoja toisen saaren kohteeseen (liiku, hyökkää, rakenna, auta, korjaa, pura rakennus, kerää, palauta kuorma tai seuraa omaa joukkoa), vapaa kuljetus hakee ne itse. Säännöt ovat tiedostossa `src/sim/ferry.ts`.

* Kuljetus on vapaa, kun sillä ei ole käskyä eikä lastia. Vapaa on myös tyhjä kaukainen kuljetus, jonka matkan arvioidaan jo päättyneen, vaikka siitä ei ole kuultu: viestinviejä etsii sitä matkan varrelta ja määränpäästä. Tämä koskee vain pelkkää siirtoa: partio, nouto tai purku voi olla yhä kesken. Jos se on uponnut, viejä lähtee turhaan. Jos tyhjä kuljetus on itse mukana valinnassa, se kelpaa myös liikkeeltä. Transport ship valitaan ennen air transportia ja lähin ensin. Isolle ryhmälle tulee useampi.
* Jos viestinviejä ei löydä kuljetusta, se merkitään kateissa olevaksi, eikä sitä voi kutsua lautaksi. Minuutin kuluttua peli olettaa sen tuhoutuneen, ja se katoaa pelaajan kartalta, vaikka se olisi ehjä. Se palaa kartalle vasta, kun se on taas yhteydessä: komentajan lähellä tai yhteydessä olevan oman joukon tai rakennuksen näköpiirissä.
* Lautta ja joukot lähtevät heti toisiaan vastaan. Noutopaikka on se rannan kohta, josta ollaan aikaisimmin kohderannassa: hitain ratkaisee, ja kaukaisille lasketaan mukaan myös käskyn vientiaika. Ilmakuljetus voi noutaa joukot myös sisämaasta. Paikka lasketaan pelaajan kartasta ja siitä, missä pelaaja luulee lautan ja joukkojen olevan.
* Joukot nousevat kyytiin noutopaikassa. Lautta odottaa enintään 20 sekuntia saapumisestaan tai viimeisestä noususta, ja tyhjänä enintään minuutin, jos joku on vielä tulossa. Sitten se vie joukot kohdesaaren rantaan, josta ne jatkavat käskyään.
* Jonoon lisätty käsky (Shift) toiselle saarelle kutsuu lautan samalla tavalla. Lautta tulee sinne, missä joukot ovat aiempien käskyjensä jälkeen, ja odottaa heitä siellä. Jos joukot menevät jo lautalla, sama lautta jatkaa heidän kanssaan seuraavalle saarelle. Jos joukot saavat jonon tilalle muun käskyn, tyhjä lautta jättää loput matkat tekemättä ja palaa lähtöpaikkaansa. Yhteyden ulkopuolella näin käy vasta, kun viestinviejä on tavoittanut joukot. Kuorman vienti jonossa ei kutsu lauttaa. Jos lautta saa seuraavan matkan käskyn ennen aiempaa, se odottaa aiempaa paikallaan enintään minuutin. Jos aiemman käskyn viejä tavoittaa joukon vasta lautan kyydissä, joukko palaa maihin tekemään sen, kun lautta on yhä käskyn kohdesaaren rannassa. Muuten käsky jää väliin ja jono jatkuu. Pelaaja kuulee siitä, kun viestinviejä palaa tai joukkoon tulee yhteys.
* Purun jälkeen lautta jää rantaan. Jos kukaan ei tullut kyytiin, se palaa lähtöpaikkaansa.
* Kaukainen lautta ja kaukaiset joukot saavat käskynsä viestinviejältä kuten muutkin. Jos lautta ei tule ajoissa, joukot jatkavat käskyään ilman sitä, ja pelaaja saa siitä ilmoituksen. Määräaika lasketaan vain siitä, mitä pelaaja tietää, joten se ei paljasta kaukaisen lautan kohtaloa.
* Joukkojen uusi käsky toiselle saarelle käyttää samaa lauttaa. Pelaajan oma käsky lautalle merelle päättää noudon, ja kyydissä jo olevat jäävät pelaajan purettaviksi. Jos lautalla on matkustajia ja se käsketään maalle, se vie matkustajat sinne ja purkaa heidät. Ranta löytyy myös silloin, kun laiva itse on vielä tutkimattomalla vedellä lähellä maata. Jos kohteen rantaa ei tunneta tai sinne ei pääse, lautta menee sinne päin matkustajat kyydissä. Kun se klikataan sen jälkeen tunnetulle rannalle, se purkaa heidät sinne. Kaukaiselle lautalle käsky kulkee viestinviejän mukana. Jos lautta ehtii purkaa ennen sitä, 20 ruudun säteellä laivasta olevat matkustajat saavat käskyn laivalta, nousevat takaisin kyytiin ja lautta vie heidät uuteen kohteeseen. Joukkoja, joiden pelaaja jo tietää nousseen maihin, laivan klikkaus ei koske, mutta laiva hakee nekin, kun pelaaja käskee joukkoja itseään. Matkustajia ei merkitä kadonneiksi, vaikka heidän oma viejänsä ei löydä heitä maista: ilmoitus tulee vasta, kun laivasta kuullaan, etteivät he ole sen mukana, tai kun laivaakaan ei löydy. Jos laiva on hakemassa heitä eikä siitä ole kuultu, vaikka sen olisi pitänyt jo ehtiä perille, pelaajalle kerrotaan, ettei matkustajia löytynyt. Kuolleiksi heidät ilmoitetaan vasta, kun laivasta kuullaan tai se katoaa. Jos lautta on jo lähtenyt purkupaikasta, se palaa ensin sinne hakemaan matkustajat, ja jos siellä ei ole ketään, se jatkaa tyhjänä klikattuun paikkaan. Jos se on vielä purkurannassa eikä ketään ole haettavana, se jää siihen. Pura-käsky toimii samoin. Lautta hakee matkustajat myös, kun uuden kohteen rantaa ei tunneta tai kun se käsketään seuraamaan maajoukkoa, mutta silloin se lähtee ilman heitä, jos ketään ei ole haettavana. Käsin lastattu kuljetus ei pura itse.
* **Seuraaminen:** lautta vie joukot sille saarelle, jolla seurattava on. Jos seurattava on itse kyydissä tai odottaa omaa lauttaansa, joukot viedään sinne, minne se on menossa. Jos se vaihtaa saarta matkan aikana, lautta kääntyy sen perään. Jos se tulee joukkojen omalle saarelle tai kaatuu ennen lähtöä, joukot jäävät odottamatta lauttaa. Perillä joukot seuraavat kävellen: jos seurattava lähtee myöhemmin toiselle saarelle, tarvitaan uusi käsky. Laivaa ja lentävää seurataan rannalta.
* Jos valinnassa on mukana kuljetus ja se kutsutaan lautaksi, se hakee muut joukot eikä lähde tyhjänä niiden kohteeseen. Jonossa (Shift) valittu tyhjä kuljetus tekee ensin jonon aiemmat siirrot ja noutaa joukot sitten. Kuljetus, jolla on kesken partio tai jokin muu tehtävä kuin siirto, ei kelpaa.
* Saaristossa kursorin vihje "Kartan mukaan tänne ei pääse" ei näy, kun käsky kutsuisi lautan toiselle saarelle. Vapaan kuljetuksen tai tunnetun rannan puutteesta peli kertoo vasta, kun käsky lähtee.
* **Keräys:** jos kohdesaarella ei ole varastoa, lautta jää työläisten sukkulaksi. Työläiset tuovat kuormansa ruumaan, ja lautta vie ne kotisaaren rantaan. Purku kestää yhtä kauan kuin työläiseltä kestäisi kävellä rannasta varastoon. Paneeli näyttää ruuman sisällön, ja jos lautta tuhoutuu, kuormat menetetään.
  * Sukkulan palvelema työläinen vie kuormansa aina sille, vaikka toinen kuljetus olisi vapaana. Vihollisen hallintaan ottama sukkula lopettaa kuljetukset.
* Tekoäly ei käytä autolauttaa, vaan ohjaa kuljetuksiaan itse.

### Käskyt ja väärentäminen

* Laivat ja ilmajoukot noudattavat samaa sääntöä kuin maajoukot: lähellä komentajaa ne tottelevat heti, kaukana vasta lähetin saavuttua.
* Laivat luottavat pelaajan karttaan, kuten taistelujoukot nyt. Väärennetty saari tai salmi johtaa siis laivastonkin harhaan. *(ehdotus)*
* Kuljetusta, jossa on joukkoja, ei voi ottaa mind controliin. Muuten vihollinen voisi kaapata kuninkaan yhdellä loitsulla. *(ehdotus)*

## 5. Talvi

* Saarten ympärille jäätyy kapea reunus, leveydeltään **3 ruutua**. Avomeri pysyy auki. *(leveys on ehdotus)*
* Maajoukot voivat kävellä reunuksella, mutta toiselle saarelle ei pääse.
* Laivat kulkevat jäässä puolella nopeudella ja **rikkovat jään**. Jäljelle jää avoin railo, jossa maajoukot eivät voi kävellä. *(nopeus on ehdotus)*
* Railo pysyy auki kevääseen asti. *(ehdotus)*
* Jos jää rikkoutuu joukon alta, joukko hukkuu samoin kuin keväällä jään sulaessa. *(ehdotus)* Rantaruudussa se jää kahlaamaan (luku "Laivoihin osuminen").
* Classicissa joet jäätyvät kuten nyt.

## 6. Shipyard ja laivat

**Shipyard (Telakka):** 3×3, 200 kultaa ja 250 puuta, 55 s, 900 hp. Vaatii fortressin. Se rakennetaan rantaan niin, että yksi sivu on kokonaan merta vasten, ja laivat lähtevät siltä sivulta.

Taistelulaiva, lippulaiva, sukellusvene, tulilaiva ja miinalaiva vaativat lisäksi kehityksen viisaiden tornissa (`docs/VAIHE2B.md`, Rakennukset). *(päätetty 20.12.2026)*

Telakka saa ulottua veteen (päivitys 18.12.2026, sääntö `src/sim/yard.ts`):

* Jokainen ruutu on ruohoa tai merta (vettä tai jäätä), ja **vähintään yksi ruutu on maata**, esimerkiksi rantaan osuva kulma.
* Jokin sivu on kokonaan merta vasten (järjestys pohjoinen, itä, etelä, länsi kuten ennen). Laivat lähtevät siltä sivulta.
* Jos telakka on osin vedessä, jonkin sen vierusruuduista pitää olla kuljettavaa maata: **työläiset rakentavat maalta**, eivätkä tarvitse venettä.
* Vesiruudut ovat rakennuksen ruutuja kuten muutkin: laivat ja maajoukot kiertävät ne. Rakennuksen kadotessa ne palaavat vedeksi (maan ja veden raja on tallessa `World.regions`-tiedossa). Telakan alla odottanut laiva siirtyy viereiseen veteen.
* Näkymä kertoo vesiruudut (`wet`, bitti `dy * 3 + dx`), ja piirto näyttää niiden kohdalla vettä ja lankkulaiturin paaluineen.
* Tekoäly rakentaa telakan mieluiten kokonaan maalle: jokainen vesiruutu tuntuu 1,5 ruutua kauemmalta (`YARD_WET`). Veteen ulottuva telakka valitaan ahtaalla rannalla. Aiempi päinvastainen suosinta vei tekoälyn telakat lähes kokonaan veteen ja muutti otteluita niin, että vaikea tekoäly menetti uudisasukasretkiä.

| Laiva | Kulta / puu | Ruoka | Aika | Hp | Panssari | Nopeus | Kantama | Vahinko |
|---|---|---|---|---|---|---|---|---|
| Transport ship (Kuljetuslaiva) | 120 / 140 | 2 | 25 s | 100 (ennen 450) | 0 (ennen 2) | 1,8 | maalle 3 | maalle 4–5 / 1,5 s |
| Fighter ship (Hävittäjälaiva) | 140 / 110 | 3 | 24 s | 320 | 1 | 2,55 | laivoihin 5, maalle 3 | laivoihin 14–18 / 1,4 s, maalle 8–10 / 1,5 s |
| Anti-air ship (Ilmatorjuntalaiva) | 170 / 120 | 3 | 28 s | 420 | 1 | 1,95 | laivoihin ja lentäviin 7, maalle 3 | 16–22 / 1,5 s, maalle 8–10 / 1,5 s |
| Battleship (Taistelulaiva) | 420 / 320 | 7 | 60 s | 1 100 | 4 | 1,125 | 7 | 50–65 / 3,5 s, alue 1,25 (ennen 1,2) |
| Flagship (Lippulaiva) | 600 / 450 | 8 | 120 s (kummallakin puolella) | 1 400 | 5 | 0,675 | laivoihin 6, maalle 16 | laivoihin 30–40 / 2,5 s, maalle 12–18 / 0,5 s, alue 0,75 |
| Fire ship (Tulilaiva), vain Brute | 60 / 80 | 1 | 14 s | 120 | 0 | 2,7 | – | 190 kerran, alue 2 |
| Submarine (Sukellusvene), vain Noble | 180 / 120 | 2 | 35 s | 120 | 0 | 1,65 | – | – |
| Scout ship (Tiedustelulaiva) | 80 / 60 | 1 | 18 s | 100 (kummallakin puolella) | 0 | 2,9 | – | – |

Nopeus on ruutuja sekunnissa. Kaikki laivat hidastettiin 20.12.2026 kolmeen neljäsosaan entisestä, ja lippulaiva siitä vielä puoleen. Samalla käskyllä lähtevät joukot sovittavat vauhtinsa hitaimpaan, myös lippulaivaan (käyttäjän päätös 23.12.2026): laivasto kulkee sen vauhtia, ja se pysyy keskellä myös matkalla. Edellä olevat laivat odottavat sitä ja jääneet ottavat paikkansa kiinni. Yli 22 ruudun päässä lippulaivasta oleva laiva ei odota. Nopeat laivat voi lähettää edeltä omalla käskyllä. Samalla käskyllä lähteneet maajoukot ja lentävät eivät odota laivastoa. Factionien kertoimet pätevät kaikkiin muihin paitsi tulilaivaan ja sukellusveneeseen, joiden arvot ovat valmiita.

### Roolit

* **Kaikki laivat paitsi sukellusvene, miinalaiva ja tiedustelulaiva osuvat maalle** (päivitys 20.12.2026). Hävittäjä-, ilmatorjunta- ja kuljetuslaivan maatykki yltää vain **3 ruutua**, siis jousimiesten ja tornien kantaman sisältä. Taistelulaiva (7) ja lippulaiva (16) pysyivät ennallaan.
  * Vahinko on 6 sekunnissa, kuljetuslaivalla 3, ja rakennuksiin puolet siitä.
  * Laiva ampuu kantamalla olevia itse tulitilansa mukaan, mutta ei lähde maakohteen perään. Laivat ja lentävät menevät maakohteiden edelle. Vain hyökkäyskäsky ajaa laivan rantaan ampumapaikalle.
  * Rannan tyhjennys jää silti taistelulaivan ja lippulaivan tehtäväksi. Tekoäly ei käytä lyhyttä maatykkiä tietoisesti, vaan sen laivat ampuvat vain ohimennen.
* **Transport ship** kuljettaa joukkoja. Sen heikko tykki osuu vain maalle, joten merellä se on puolustuskyvytön. Se hyökkää käskystä vain, kun valittuna ei ole muita aseistettuja, eikä vihollinen pidä sitä sotalaivana kohdetta valitessaan.
* **Fighter ship** on nopea ja halpa. Se jahtaa kuljetuslaivoja ja veneitä (vahinko kuljetuslaivaan × 1,75).
* **Kuljetuslaiva ja air transport ovat hauraita** ja kuolevat helposti: kuljetus tarvitsee saattajan, ja sen menettäminen vie kyydissä olevat mukanaan.
* **Anti-air ship** tekee ison vahingon lentäviin (× 2,6) ja normaalin vahingon fighter shipeihin, tulilaivoihin ja soutuveneisiin. Isoihin laivoihin vahinko on heikko (× 0,4).
* **Battleship** voittaa muut laivat yksi vastaan yksi ja ampuu myös maalle. Se yltää vain rannan lähelle, joten saaren valtaamiseen tarvitaan aina maihinnousu. Vahinko rakennuksiin on × 2. Katapultti yltää kauemmas (8,5), joten sillä voi puolustaa rantaa. **Ammu kohtaan (G)** tulittaa valittua rantakohtaa; ammukset eivät kaada puita.
* **Flagship** on kelluva komentaja. Sillä on oma käskytyskehä (8 ruutua, sama kuin minikomentajalla) ilman kyydissä olevaa komentajaa. Enintään 6 ruudun päässä olevat omat laivat tekevät 10 % enemmän vahinkoa. Niitä saa olla yksi pelaajaa kohti.
  * Perillä se on aina laivaston keskellä (käyttäjän pyyntö 23.12.2026): vedetyllä viivalla keskimmäisen rivin keskellä ja yhteen kohtaan käskettäessä klikatussa kohdassa muiden ympäröimänä. Jos keskikohta on maalla, se saa lähimmän vesipaikan ennen muita laivoja.
  * **Nopea kanuuna maalle** yltää 16 ruutua eli useimpien isojen saarten keskelle. Se ampuu kaksi 12–18 vahingon kuulaa sekunnissa (noin 30 vahinkoa sekunnissa), rakennuksiin × 1,3. Kuula lentää ja räjähtää ensimmäiseen viholliseen 0,75 ruudun säteellä, osumaruudun ulkopuolella puolella vahingolla. Räjähdys satuttaa myös omia ja liittolaisia, muttei kaada puita eikä osu laivoihin.
  * Se ampuu itse maajoukkoja ja rakennuksia, jotka oma tai liittolaisen valo näyttää: ensin aseistetut joukot ja tornit, sitten aseettomat, viimeiseksi muut rakennukset. Muureja se ampuu vain käskystä. Lippulaiva on uutena **Hyökkää vapaasti** -tilassa, ja tulitila rajoittaa myös maakanuunaa. Tiellä oleva muuri tai joukko pysäyttää kuulan.
  * Maakohde ei liikuta laivaa: se ei lähde kohteen perään, ja matkalla se ampuu ohi ajaessaan. Hyökkäyskäsky pysäyttää sen 16 ruudun päähän kohteesta, jos kohde näkyy; muuten laiva ajaa lähemmäs.
  * Laivat menevät edelle: kun lippulaiva taistelee laivaa vastaan (kantama 6), maakanuuna vaikenee. Vain nimetty maakohde tai maapiste ohittaa laivat.
  * **Ammu kohtaan (G)** tulittaa maapistettä 16 ruudun päästä myös pimeään. Oma kuula näkyy, kunnes se lentää pois valosta.
  * Vihollinen näkee pimeästä ammutun kuulan vasta omassa valossaan eikä saa tietää, mistä se ammuttiin.
* **Fire ship** räjähtää vihollislaivojen keskellä ja tuhoutuu itse. Maakohteeseen käsketty tulilaiva räjähtää rannassa, ja silloin räjähdys osuu myös joukkoihin ja rakennuksiin. Itsestään se hakeutuu vain laivoihin. Räjähdys satuttaa myös omia. Jos se upotetaan ennen perille pääsyä, se ei räjähdä. *(viimeinen kohta on ehdotus)*
* **Submarine** ei hyökkää, vaan piirtää karttaa kuten scout ja näkee kaksi kertaa niin suuren alueen.
  * Vihollinen voi nähdä sen ja osua siihen vain, kun se on enintään **2 ruudun** päässä rannasta.
  * Kaksinkertainen pinta-ala tarkoittaa 12,7 ruudun näköetäisyyttä (scoutilla 9).
  * Piirros siirtyy pelaajalle, kun sukellusvene palaa omalle shipyardille. *(ehdotus)*
* **Scout ship** on aseeton ja nopein laiva. Se piirtää karttaa kuten scout ja näkee 10 ruudun päähän. Piirros siirtyy pelaajalle vasta oman shipyardin luona, ja laiva palaa sinne käskyn jälkeen itse.

### Laivoihin osuminen

* Laivoihin osuvat jousimiehet, katapultit, sorcererit, archer tower, cannon tower, castle, bomber, flying wagon ja aseistetut laivat.
* Fighter ja rocket tower eivät osu laivoihin.
* **Lyövät maajoukot osuvat laivaan rannassa** täydellä vahingolla, josta laivan panssari vähentää osansa *(käyttäjän päätös 23.12.2026)*. Lyövät joukot ovat miekka-, keihäs- ja ratsumies, jättiläinen, kilvenkantaja, komentajat, luurangot, M.O.L.E pinnalla ja griippiratsastaja (lentää laivan luo). Työläinen ja vakooja lyövät vain hyökkäyskäskystä.
  * **Kahlaaminen:** joukko saa astua rantaveteen eli vesiruutuun, jonka jokin sivu koskettaa avointa maata. Muuri, metsä, vuori, silta ja jää eivät ole avointa maata, joten rantaan asti ulottuvaa muuria ei voi kiertää vedestä. Mantereen joet ovat vähintään 3 ruutua leveitä, joten niiden yli ei pääse kahlaamalla.
  * Jos kahlaavan joukon eteen rakennetaan, se saa kulkea vedessä rakennuksen viertä, kunnes pääsee maihin tai avoimeen rantaan. *(tarkennus)*
  * Vedessä nopeus on puolet, ja kaikki vahinko on 25 % suurempi. M.O.L.E ei voi kaivautua vedessä eikä jäällä. Jos kaikki valitut pinnalla olevat M.O.L.E:t ovat vedessä tai jäällä, peli kertoo syyn eikä käskyä lähde. Kursori varoittaa haitoista, kun siirto- tai hyökkäyskäsky veisi valittuja joukkoja rantaveteen, ja paneelin tilarivi kertoo, montako valittua on vedessä.
  * Käskystä rantaveteen menevät kaikki maajoukot paitsi katapultti ja ruutikärry *(käyttäjän päätös 23.12.2026)*. Sekaryhmästä ne jäävät rannalle.
  * Ampujat ampuvat laivaa maalta: hyökkäyskäsky ei vie niitä veteen. Myös työ, kyytiin nousu ja seuraaminen hoituvat maalta. *(tarkennus)*
  * Joukko menee veteen vain lyömään laivaa tai kun sen käskee rantaveteen. Tavallinen reitti ja muodostelma pysyvät maalla. *(tarkennus)*
  * Itsestään joukko käy enintään 3 ruudun päässä olevan laivan kimppuun. Maalla olevat viholliset menevät edelle, eikä laivan perään lähdetä rantaa pitkin. Hyökkäyskäskystä lähdetään.
  * Laiva ja kahlaaja eivät työnnä toisiaan, joten joukko ei voi sulkea laivaa rantaan. *(tarkennus)*
  * Jos jää sulaa tai särkyy rantaruudussa, siinä seisova jää kahlaamaan. Ruutua kauempana oleva hukkuu kuten ennenkin.
* Laivat lasketaan koneiksi: ne eivät parane itsestään, vaan työläiset korjaavat ne rannasta käsin. Jos tekoälyn korjaus ei auta, laiva on liian kaukana rannasta: tekoäly ajaa sen rantaan, mutta vain kerran ennen kuin korjaus onnistuu, ja korjaa sillä välin muita laivoja. Tyhjä kuljetuslaiva odottaa ulompana, johon rannasta kahlaava ei yllä. Rantaan se jää, kun sen kunto on alle 60 % tai työläinen on korjaamassa sitä, ja lähtee, kun se on ehjä tai vihollisen lyöviä joukkoja tulee lähelle.

## 7. Air complex ja ilmajoukot

**Air complex (Ilmakeskus):** 3×3, 300 kultaa ja 250 puuta, 60 s, 900 hp. Vaatii fortressin, lumber millin ja blacksmithin. Saatavilla molemmissa kartoissa.

| Joukko | Kulta / puu | Ruoka | Aika | Hp | Nopeus | Kantama | Vahinko |
|---|---|---|---|---|---|---|---|
| Fighter (Hävittäjä) | 150 / 80 | 3 | 24 s | 220 | 4,0 | 4,5 | 16–21 / 0,9 s |
| Bomber (Pommittaja) | 260 / 180 | 4 | 40 s | 240 | 2,2 | 1,5 | 40–55 / 3,5 s, alue 1,25 (ennen 1,4) |
| Air transport (Ilmakuljetus) | 180 / 120 | 2 | 30 s | 100 molemmilla puolilla (ennen 67) | 2,6 | – | – |
| Flying wagon, vain Brute | 350 / 250 (ennen 700 / 500 ja 500 / 350) | 6 (ennen 8) | 75 s | 450 | 1,2 | 3,5 | 45–60 / 2,8 s, alue 1,25 (ennen 1,4) |
| Scout plane (Tiedustelukone) | 110 / 50 | 1 | 20 s | 90 (kummallakin puolella) | 4,3 | – | – |

Battleshipin, bomberin ja flying wagonin räjähdys tekee täyden vahingon vain osumaruudussa (tai rakennukseen, johon se osuu) ja muualla alueella 50 %. Tulilaivan räjähdys tekee täyden vahingon koko alueellaan (2 ruutua).

* **Fighter** ampuu tykeillä ja osuu vain lentäviin.
* **Scout plane** on aseeton ja hieman nopeampi kuin fighter. Se piirtää karttaa kuten scout, myös meren yli, ja näkee 10 ruudun päähän. Piirros siirtyy pelaajalle vasta päärakennuksen luona, ja kone palaa sinne käskyn jälkeen itse. Alas ammutun koneen piirros on menetetty.
* Vihollisen scout planen ja scout shipin voi ottaa hallintaan ja niiden piirroksen väärentää samoin kuin scoutin. Se onnistuu myös velhon oppilaalta.
* **Bomber** pudottaa ruutipommeja maahan, rakennuksiin (× 2) ja laivoihin. Se ei osu lentäviin. **Ammu kohtaan (G)** pommittaa valittua kohtaa, ja pommit kaatavat puita kuten katapultin kivet (3 osumaa). Lentävän vaunun pommit eivät kaada puita.
* **Air transport** kuljettaa 10 joukkoa myös Classicissa, esimerkiksi joen ja muurien yli.
* **Flying wagon** siirtyy workshopista Air complexiin ja halpenee. Wagon itse ei enää vaadi lumber millia (Air complex vaatii sen).
* Lentävät voivat leijua rajatta, kuten flying wagon nyt. *(ehdotus)*

### Rocket tower (Ilotulitustorni)

* Archer towerin päivitys, joka avautuu **fortressista** molemmille factioneille. Archer towerista valitaan siis joko cannon tower tai rocket tower.
* Ampuu ilotulitteita ja osuu **vain lentäviin**.
* 130 kultaa ja 80 puuta, 30 s, 700 hp, kantama 9, vahinko 34–47 / 2,2 s, alue 1,8.
* Torni on saatavilla ennen ilmajoukkoja, joten siihen voi varautua ajoissa.

## 8. Tekoäly

Tekoäly osaa Saariston heti ensimmäisessä julkaistussa versiossa. Se näkee edelleen vain sen, minkä ihminenkin näkisi.

| Taito | Helppo | Tavallinen | Vaikea |
|---|---|---|---|
| Shipyard ja kuljetukset | Kyllä | Kyllä | Kyllä |
| Uusien saarten valtaus | 1–2 | 3–4 | Niin monta kuin kannattaa, rikkaat ensin |
| Maihinnousu | Ilman saattajia | Fighter shipit saattavat | Battleshipit tyhjentävät rannan ensin |
| Laivaston koostumus | Aina sama | Vastaa nähtyihin laivoihin | Vastaa ja käyttää flagshipiä |
| Erikoislaivat | Ei | Joskus | Kyllä |
| Ilmajoukot ja ilmatorjunta | Vain rocket tower | Kyllä | Kyllä, myös maihinlasku |
| Kuninkaan kuljettaminen | Ei koskaan | Vain pakoon | Vain pakoon, saattajien kanssa |

Uusien saarten valtaus: ensimmäiseksi valitaan mieluiten saari, joka on selvästi lähempänä omaa kuin vihollisen tukikohtaa. Saari, jolla tiedetään olevan vihollisen päärakennus, ohitetaan, kunnes rakennuksen tiedetään tuhoutuneen. Vaikea voi ensimmäisen saaren jälkeen olla kahdella valtausmatkalla yhtä aikaa. Säännöt ja mittaukset: `docs/VAIHE6.md`, Laajentuminen Saaristossa.

Tekoäly ei vielä tee tiedustelukoneita eikä tiedustelulaivoja.

*(koko taulukko on ehdotus)*

Tavoitteet ovat samat kuin vaiheessa 6: ottelu ratkeaa 12–35 minuutissa vähintään 80 prosentissa otteluista, ja kumpikin faction voittaa 40–60 %. Saaristossa ylärajaksi ehdotan 45 minuuttia, koska matkat ovat pitkiä. Classic mitataan uudelleen, koska ilmajoukot muuttavat sen tasapainoa.

## 9. Tekninen toteutus

| Kerros | Tiedostot | Muutokset |
|---|---|---|
| Tyypit ja luvut | `src/sim/types.ts`, `data.ts`, `units.ts` | `MapKind = 'classic' \| 'archipelago'`, `MatchSetup.mapKind`, uudet yksiköt ja rakennukset, uusi kerros `sea` aseiden osumille |
| Kartta | Uusi `src/sim/archipelago.ts`, `mapgen.ts`, `scenario.ts` | Saarten luonti ja tarkistus. Nykyinen `generateMap` jää Classicille ennalleen. |
| Liikkuminen | `path.ts`, `movement.ts`, `routes.ts` | Kulkutavat `sail` (vesi ja jää) ja `row` (maa ja vesi). Saarille ja merialueille numerot, jotta mahdoton reitti hylätään heti ilman hakua. |
| Kuljetus | Uusi `src/sim/transport.ts`, `orders.ts`, `sim.ts` | Lastaus, purku, kyydissä olevat ja uppoaminen |
| Komentajat | `messengers.ts`, `belief.ts` | Soutuvene, kuljetuksen käskytyskehä, flagship komentajana |
| Talvi | `climate.ts` | Jääreunus ja railot |
| Taistelu | `combat.ts`, `weapons.ts`, `buildings.ts`, `special.ts` | Laivat ja lentävät, tulilaiva, sukellusveneen näkyvyys, rocket tower |
| Tiedustelu | `scouts.ts`, `view.ts` | Sukellusveneen piirros. Näkymä ei saa paljastaa sukellusvenettä. |
| Tekoäly | `src/ai/`, uusi `naval.ts` | Luku 8 |
| Verkkopeli | `src/net/protocol.ts`, `codec.ts`, `client.ts`, `src/server/hub.ts` | Huoneen `mapKind`, kokoraja, uudet käskyt ja `PROTOCOL_VERSION` 3 |
| Käyttöliittymä | `menus.ts`, `lobby.ts`, `online.ts`, `settings.ts`, `panel.ts`, `hotkeys.ts`, `minimap.ts`, `i18n.ts` | Karttavalinta, lastaus ja purku, uudet paneelit, tekstit suomeksi ja englanniksi |
| Piirto ja äänet | `src/render/`, `src/audio/` | Meri, rannat, railot, laivat, ilmajoukot ja uudet rakennukset kummallekin factionille |
| Tutoriaali | `src/sim/tutorial.ts` | Flying wagon opetetaan Erikoisjoukkojen tutoriaalissa (`ERIKOISJOUKKOTUTORIAALI.md`), ei enää perusteissa. Saariston oma tutoriaali: `SAARISTOTUTORIAALI.md`. |

### Testit

* Sama seed tuottaa Classicissa täsmälleen saman kartan kuin ennen muutosta.
* Sadoilla seedeillä ja kaikilla kolmella koolla: saaret eivät kosketa toisiaan edes talvella, jokaisella saarella on kaivos ja jokaiselle pääsee laivalla.
* Lastaus, purku, paikkojen laskeminen ja uppoaminen, myös kuninkaan kanssa.
* Vihollisen näkymässä ei ole sukellusvenettä, kun se on yli 2 ruudun päässä rannasta.
* Nopeus: ottelu massiivisella merikartalla täysillä laivastoilla pysyy `tests/speed.test.ts`:n rajoissa.

## 10. Vaiheet

1. **Kartta ja valinta:** saariston luonti, meri piirrettynä, valikko ja huoneasetus.
2. **Merille:** shipyard, transport ship, soutuveneet ja käskytys merellä.
3. **Merisota:** muut laivat, erikoislaivat ja talven jää.
4. **Ilmasota:** Air complex, ilmajoukot, flying wagonin siirto ja rocket tower molempiin karttoihin.
5. **Tekoäly:** merellä ja ilmassa, kaikki vaikeustasot.
6. **Viimeistely:** tasapainotus, äänet, ohjetekstit ja selaintestaus.

Saaristo tulee pelaajien valittavaksi vasta, kun vaihe 5 on valmis, koska tekoälyn pitää osata kartta heti. Vaihe 4 on mahdollista julkaista Classiciin jo aiemmin. *(ehdotus)*

## 11. Vahvistettavat kohdat

Nämä ehdotukset vaikuttavat peliin eniten:

1. **Sukellusveneen näkö:** "2x alue" tarkoittaa pinta-alaa (12,7 ruutua). 
2. **Rikkoutuva jää:** saako laiva hukuttaa jäällä seisovat joukot ajamalla niiden alta? Kyllä, mutta laiva automaattisesti väistää jäällä seisovia joukkoja.
3. **Kuningas ja soutuvene:** kuningas ei pääse saareltaan ilman kuljetusta. Onko se sopivaa, vai saako hän paeta soutuveneellä? Se on sopivaa, ei soutuvenettä.
4. **Mind control:** lastattua kuljetusta ei voi kaapata. Kyllä.
5. **Harjoitusvihollinen:** se puuttuu Saaristosta. Kyllä.

## 12. Vahvistukset 17.12.2026

Kaikki *(ehdotus)*-kohdat on hyväksytty sellaisinaan, paitsi:

* **Rikkaat pienet saaret:** noin neljäsosa pienistä saarista (ei kolmasosa).
* **Air complex:** vaatii fortressin, lumber millin ja blacksmithin (ei castlea).
* **Rikkoutuva jää:** laiva voi hukuttaa jäällä seisovat joukot, mutta se väistää niitä automaattisesti.

Muut päätökset:

* Kaikki 6 vaihetta toteutetaan ja julkaistaan `main`-haaraan yhdellä kertaa vaiheen 6 jälkeen.
* Olemassa olevia testejä, tutoriaalia ja Classicin tekoälyä saa päivittää uusien sääntöjen mukaan. Classicin karttageneraattori pysyy täsmälleen samana.
* Hintoja ja taisteluarvoja saa säätää testiotteluiden perusteella. Muutokset listataan alle.

### Säädetyt luvut

**Factionien kertoimet (`FACTIONS`, commit c74d849).** Tekoälyotteluissa Brute voitti Noblen vain 0–23 % ratkenneista otteluista (tavoite 40–60 %). Syy ei ollut tässä suunnitelmassa: epätasapaino syntyi jo 13.12., kun kaivoksista tuli rajallisia ja jätit, ratsuväki ja blacksmith siirtyivät Fortressin taakse. Sen jälkeen ratkaisi kulta ja koulutusaika, joissa Noble oli kaukana edellä. Hp ja vahinko eivät muuttuneet.

| Kerroin | Ennen | Nyt |
|---|---|---|
| Brute, hinta | 1,24 | 0,95 |
| Brute, koulutusaika | 1,08 | 0,90 |
| Noble, hinta | 0,71 | 0,85 |
| Noble, koulutusaika | 0,69 | 0,75 |

Esimerkki: miekkamies maksaa Brutella 90 kultaa (ennen 120) ja Noblella 80 (ennen 65). Mittaukset ja kokeillut vaihtoehdot ovat tiedostossa `docs/VAIHE6.md`, luvussa "Faction-tasapaino (18.12.2026)". Muutoksen voi perua komennolla `git revert c74d849`.

## 13. Tilanne (18.12.2026)

Kaikki kuusi vaihetta on toteutettu. Lopullinen tarkistus: `npm run check`, `npm test` (76 tiedostoa, 1 094 testiä), `npm run build` ja `npm run build:server` menevät läpi. Selaimessa pelattiin oikeita otteluita molemmilla kartoilla, molemmilla factioneilla ja kahden selaimen verkkopelissä.

| Vaihe | Tilanne |
|---|---|
| 1 Kartta ja valinta | Valmis: saariston luonti, karttavalinta valikossa ja huoneessa, meri, rannat ja pikkukartta |
| 2 Merille | Valmis: telakka, kuljetuslaiva, soutuveneet, lastaus ja purku, käskytys merellä |
| 3 Merisota | Valmis: kuusi sotalaivaa, lippulaiva, tulilaiva, sukellusvene, jään rikkominen ja railot |
| 4 Ilmasota | Valmis molemmissa kartoissa: Air complex, fighter, bomber, air transport, rocket tower, flying wagonin siirto |
| 5 Tekoäly | Valmis kaikilla tasoilla merellä ja ilmassa |
| 6 Viimeistely | Valmis: äänet, ohjetekstit, selaintestaus ja tasapainon mittaus |

### Mittaukset ja tavoitteet

Tarkat taulukot ovat tiedostossa `docs/VAIHE6.md` (luvut Ilmasota, Faction-tasapaino, Saaristo ja Merisota).

| Tavoite | Classic | Saaristo |
|---|---|---|
| Ratkeaa ajoissa vähintään 80 % (Classic 12–35 min, Saaristo 12–45 min) | 76 %, ei täyty | 80 % |
| Brute voittaa 40–60 % | 45 % (tasoittain 40–50 %) | 47 % (tavallinen 37 %) |
| Vaikea voittaa tavallisen vähintään 75 % | 77 % laajentumisen jälkeen (ennen 62–67 %) | 84 % laajentumisen jälkeen (ennen 65 %) |
| Tavallinen voittaa helpon vähintään 75 % | 88–100 % | 100 % |
| Ajattelu alle 1 ms askelta kohti | 0,02–0,09 ms | 0,04–0,23 ms |

### Toteutuksessa tehdyt valinnat

* Uusilla ilmajoukoilla panssari on 0, koska taulukossa ei ollut panssaria.
* Lippulaivan voi rakentaa vasta, kun pelaajalla on castle (telakka itse vaatii fortressin).
* Ilmatorjuntalaivan "isot laivat" ovat kuljetuslaiva, taistelulaiva ja lippulaiva.
* Tulilaiva räjähtää 1,8 ruudun päässä kohteesta ja hakeutuu itsestään vain laivoihin, ei soutuveneisiin.
* Sukellusvene kulkee jään alta täydellä nopeudella eikä riko jäätä.
* Laiva kiertää jäällä seisovat joukot. Joukko hukkuu vain, jos kiertotietä ei ole tai se astuu laivan eteen.
* Aloitussaaria on kaksi enemmän kuin pelaajia. Kuuden pelaajan suurella kartalla (8 saarta) aloitussaaren säde on 12 ja viiden pelaajan (7 saarta) 13, koska 17 ei mahdu. Ennen 23.12.2026 viiden pelaajan säde oli 15.
* Jokainen pelaaja saa lähelleen yhtä hyvän vapaan saaren, jotta 25 prosentin reiluusraja täyttyy.
* Pikanäppäimet: telakka Y, Air complex E, rocket tower K, Pura T. Telakassa T, H, A, B, F, I, S, M ja O (tiedustelulaiva), Air complexissa H, B, T, F, G ja O (tiedustelukone).

### Tiedossa olevat puutteet

* ~~Vaikea tekoäly voittaa tavallisen vain noin 65 % otteluista kummallakin kartalla.~~ Korjattu laajentumisella (`docs/VAIHE6.md`, luku Laajentuminen): 77 % Classicissa ja 84 % Saaristossa.
* Laajentumisen jälkeen tasaväkiset helpot ja tavalliset tekoälyt jäävät Saaristossa useammin tasan (Brute – Noble ratkesi 12–45 minuutissa 61 %, ennen 80 %).
* Tekoäly ostaa taistelulaivoja ja lippulaivan vain ylijäämällä, joten rannan tyhjennys ennen maihinnousua toteutuu noin joka kuudennessa vaikean ottelussa.
* Helppo vastaan helppo venyy Saaristossa usein yli 45 minuutin.
* Lastatun vihollisen kuljetuksen kaappaus näyttää kursorissa mahdolliselta, vaikka peli estää sen.
* Pudonneen FFA-pelaajan loppuruudussa katsojapalkki jää päällimmäiseksi.
* Saariston oma tutoriaali on kuvattu tiedostossa `SAARISTOTUTORIAALI.md`. Alkuvalikon taustapeli on aina Classic.

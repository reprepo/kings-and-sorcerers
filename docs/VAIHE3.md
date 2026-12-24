# Vaihe 3: huijaaminen

Tämä jatkaa aiempia `VAIHE*.md`-tiedostoja. Uusin voittaa. Kohdat merkinnällä *(oletus)* ovat Clauden valintoja, ja kaikki luvut ovat oletuksia. Säännöt ovat samat kaikille pelaajille.

## Uudet yksiköt

| Yksikkö | HP | Nopeus | Näkö | Hinta (kulta/puu/ruoka) | Aika s | Missä |
|---|---|---|---|---|---|---|
| Sorcerer | 70 | 2.2 | 8 | 180/60/2 | 30 | Mana fountain |
| Valejoukko | 15 | 2.2 | 3 | 10/20/0 | 6 | Workshop |

Valejoukko on aseeton. Factionin kertoimet ja sepän päivitykset eivät koske kumpaakaan. Valejoukkoja saa olla enintään 12 pelaajaa kohti. *(oletus)*

**Mana fountain** (2×2, 120 kultaa, 120 puuta, 35 s, 500 hp, valo 7, vaatii blacksmithin).

## Mana

- Sorcererilla on enintään 100 manaa, alussa 50. Se palautuu 0,5/s ja lisäksi 2,5/s, kun oma valmis mana fountain on enintään 6 ruudun päässä.
- Pelaaja näkee manan omien sorcererien tiedoissa, kaukaisesta viimeksi tiedetyn.

## Energiaisku

Sorcerer ampuu itse pieniä sinisiä energiaiskuja (`HitView.kind === 'bolt'`), jotka eivät kuluta manaa: vahinko 4–6, väli 1,5 s, kantama 5 ruutua. Isku osuu maassa ja ilmassa oleviin joukkoihin ja hyökkäyskäskyllä rakennuksiin, ei maan alle.

- Sorcererin käytöstila on alussa **stand ground**: se ampuu kantamalla olevia mutta ei lähde perään.
- Loitsukäsky menee iskun edelle: loitsiva tai manaa odottava sorcerer ei ammu.
- Isku poistaa sorcererin näkymättömyyden kuten muukin lyönti.
- Sorcerer ei ole sotilas: "kaikki sotilaat" ei valitse sitä, ja se kiertää esteet itse eikä pysähdy väärään karttaan. Viholliset pitävät sitä kuitenkin aseistettuna kohteena. *(oletus)*

## Loitsut

Loitsu on käsky sorcererille. Jos kohde on kauempana kuin kantama, sorcerer kävelee ensin lähemmäs. Kaukainen sorcerer saa käskyn lähetiltä kuten muutkin. Loitsujen väli on 1 s.

| Loitsu | Mana | Kantama | Kesto |
|---|---|---|---|
| Mind control, viestintuoja (scout, tiedustelukone, tiedustelulaiva, lähetti, viestikyyhky) | 25 | 6 | 60 s |
| Mind control, muu joukko | 75 | 6 | 25 s |
| Näkymättömyys, heikko | 15 | 6 | 40 s |
| Näkymättömyys, vahva | 50 | 6 | 20 s |

- Mind control ei tehoa kuninkaaseen, minikomentajaan, valejoukkoon eikä lentävään. Lentävistä poikkeuksia ovat viestikyyhky ja tiedustelukone. Maan alla olevaan ei voi loitsia. *(oletus)*
- **Heikko näkymättömyys:** vihollisen scoutit (myös tiedustelukone ja -laiva) ja vakoojat eivät näe joukkoa eivätkä piirrä sitä.
- **Vahva näkymättömyys:** kukaan vihollinen ei näe joukkoa eikä ota sitä kohteeksi. Lyönti tai oma loitsu paljastaa sen heti, paitsi että sorcererin mind control ei poista näkymättömyyttä. *(oletus)* Räjähdys osuu myös näkymättömään.
- Omat näkymättömät näkyvät omistajalle läpikuultavina.
- Loitsiminen näkyy valon välähdyksenä (`HitView.kind === 'magic'`) kaikille, joiden näkökentässä loitsija ja kohde ovat. Muuta merkkiä siitä ei tule.

## Hallittu yksikkö

- Hallittu joukko tottelee hallitsijaa, ja hallitsija näkee sen omiensa joukossa. Se on hallitsijalle aina yhteydessä ja valaisee ympäristönsä hallitsijalle. *(oletus)*
- **Omistajalle kerrotaan vain se, minkä hän näkee.** Yhteydessä oleva joukko näkyy hänelle yhä reaaliajassa omana joukkona, mutta se ei tottele. Peli ei kerro syytä. Kaukaisesta ei kuulu mitään.
- Omistajan käskyt hallitulle joukolle jäävät vaikutuksetta. Peli ei kerro sitä.
- Omistajan joukot eivät hyökkää sen kimppuun itse, ennen kuin se on lyönyt niitä. Hallitsijan joukot eivät hyökkää sen kimppuun.
- **Hallittu scout ei näe eikä piirrä hallitsijan joukkoja eikä rakennuksia** hallinnan aikana. Väärennyksen ja hallinnan aikana nähty ei erotu piirroksesta.
- Hallinta päättyy, kun aika loppuu, hallitsija vapauttaa joukon tai loitsinut sorcerer kuolee. *(viimeinen on oletus)*
- Vapautunut **scout** palaa itse omaan tukikohtaansa piirroksen kanssa. Vapautunut **lähetti** jatkaa matkaansa käskyineen. Muu joukko jää paikalleen jouten.
- Kun omistajan scout tai lähetti palaa hallinnan jälkeen, mikään ei kerro, että se oli hallinnassa.

## Kartan väärentäminen

- Kun hallittu scout tai vakooja on enintään 6 ruudun päässä hallitsijan sorcererista, sen piirroksen voi avata ja muuttaa sorcererin taialla.
- **Sorcerer:** muuttaa mitä tahansa: lisää ja poistaa joukkoja ja rakennuksia ja maalaa maastoa (ruoho, metsä, vuori, vesi, silta, tyhjä). Väärennös ei maksa manaa: riittää, että tiedustelija on otettu hallintaan.
- **Muutosten määrä:** yksinpelissä muutoksia saa tehdä kerralla niin monta kuin haluaa. **Verkkopelissä yhteen väärennökseen mahtuu enintään 2 000 muutosta** (`LIMITS.edits`), myös oppilaalla. *(päätetty 24.12.2026)* Yksi maalattu ruutu on yksi muutos, samoin yksi lisätty tai poistettu joukko, rakennus tai miina. Monta kertaa maalattu ruutu lasketaan kerran, eikä ruutua lasketa, jos se palaa ennalleen. Olemattomia miinoja voi lisätä yhdellä väärennöksellä enintään 60, myös yksinpelissä.
- Verkkopelissä paneeli näyttää muutosten määrän ja rajan ("1 850 / 2 000 muutosta odottaa"). Kun raja ylittyy, paneeli kertoo punaisella, montako muutosta pitää kumota, ja hiiren vieressä lukee "Liikaa muutoksia". Valmis ei silloin lähetä mitään, ja muokkaustila jää auki. Yksinpelissä paneeli laskee vedot ja klikkaukset, ei ruutuja. Ison alueen voi muuttaa usealla väärennöksellä, kun hallinta jatkuu ja tiedustelija on yhä kantamalla.
- **Velhon oppilas:** kun hallitsija on oppilas, piirroksesta näkyy vain 50 ruutua ja sitä voi muuttaa 70 ruutua paikasta, jossa oppilas otti tiedustelijan hallintaan (`PUPIL_FORGE`). Muuten kartasta näkisi suoraan, missä vihollisen tukikohta on. Simulaatio rajaa kartan ennen kuin se lähtee pelaajalle, eikä torjuttu tai hyväksytty muutos kerro mitään näkymättömästä alueesta. Velholla näitä etäisyysrajoja ei ole.
- Kun pelaajia on yli kaksi, väärennetty merkintä saa omistajan ja värin kuten aidot: väärentäjän omat, tai liittolaisen, jos laji kuuluu vain tämän puolelle.
- Piirroksesta pyyhitty joukko tai rakennus katoaa vastaanottajan ja hänen liittolaistensa kartalta kokonaan, myös vanha merkintä muualla. Samoin käy sille, mitä heidän kartallaan on tyhjäksi pyyhittyjen ruutujen kohdalla. Mitä scout näki vielä vapauduttuaan, jää voimaan, samoin se, minkä joku muu on nähnyt vasta väärennöksen jälkeen.
- Tekoäly muistaa kartan lisäksi, mitkä vihollisen rakennukset sen joukot ovat nähneet omin silmin. Pyyhkiminen vie ne tästäkin muistista. Kun tukikohta on pyyhitty, tekoäly etsii sen uudestaan tiedustelemalla (`docs/VAIHE6.md`, Pyyhitty tukikohta).
- Väärennös tehdään pelin kartalla hiirellä. Muokkaustilassa kartta näyttää scoutin piirroksen, ja paneelissa ovat työkalut. Peli ei pysähdy.
- Hallitun scoutin piirros ei tule hallitsijan omalle kartalle itsestään, mutta muokkaustilassa sen näkee. *(oletus)*
- Jos muokkaus keskeytyy, tehdyt muutokset menevät läpi sellaisinaan: hallinta-aika loppuu, sorcerer jää yli 6 ruudun päähän tai sorcerer kuolee. Sama koskee käskyä. Vain Peru (Esc) hylkää muutokset. Poikkeus: jos verkkopelin väärennöksessä on yli 2 000 muutosta, siitä ei mene läpi mikään, ja peli kertoo syyn.

## Käskyn väärentäminen

- Kun hallittu lähetti on enintään 6 ruudun päässä hallitsijan sorcererista, sen käskyn voi avata ja muuttaa sorcererin taialla. Yksi väärennös maksaa 15 manaa. *(oletus)*
- Käsky näkyy kartalla nuolena. Määränpäätä siirretään hiirellä, ja paneelissa vaihdetaan komento (liiku, hyökkää, seis) ja käytöstila. Väärennetyssä käskyssä on yksi vaihe. *(oletus)* Alkuperäisen käskyn muut asetukset, kuten paikan pitäminen ja paluu kotiin, säilyvät, jottei omistaja huomaa muutosta.
- Hallitsija valitsee, mitkä joukot saavat käskyn. Alkuperäiset saajat ovat valmiina. Klikkaus lisää tai poistaa lähetin omistajan joukon, jonka hallitsija näkee tai joka on piirretty hänen kartalleen. Muut alkuperäiset saajat näkyvät paneelissa lajeittain. Saajia on oltava ainakin yksi.
- Lähetti menee lisätyn joukon luo kävellen ja etsii sitä hallitsijan kartan kohdasta. Joukkoa, joka ei ole enää siellä, se ei välttämättä löydä.
- Poistettu saaja ei saa mitään käskyä, mutta lähetti väittää omistajalleen vieneensä sille alkuperäisen. Lisätyistä saajista lähetti ei kerro mitään.
- Jos lähetti on jo palaamassa, käskyä ei voi muuttaa.
- Lähetti vie väärän käskyn perille ja palaa omistajansa komentajan luo. Omistaja kuulee saman kertomuksen kuin jos alkuperäinen käsky olisi mennyt perille. Joukon paikka, kunto ja tila ovat tosia.

## Valejoukot

- Valejoukko näyttää vihollisesta miltä tahansa taistelujoukolta, jonka omistaja valitsee paneelista (aluksi miekkamies). Ulkoasun vaihto vaatii yhteyden.
- Kun vihollisen yksikkö on enintään 3 ruudun päässä, vihollinen näkee, että se on valejoukko. Scoutin piirrokseen tulee oikea tieto vain samalta etäisyydeltä.
- Kauempana sen kunto näyttää yhtä täydeltä kuin jäljiteltävän joukon kunto olisi. Vihollisen joukot ja tornit valitsevat sen kohteeksi kuin oikean joukon, mutta tunnistettua valejoukkoa ne pitävät aseettomana.
- Valejoukot kulkevat hiirellä kuten muutkin joukot.

## Paljastuminen

- Peli ei kerro väärennöksestä, hallinnasta eikä näkymättömyydestä uhrille missään muodossa: ei lokissa, äänessä, merkinnöissä, virheilmoituksissa eikä ajoituksissa.
- Ottelun lopuksi `reveal()` kertoo kaikkien pelaajien väärennökset lauseina: mitä muutettiin, kenen karttaan tai käskyyn ja milloin. Jos usea pelaaja on väärentänyt samaa piirrosta, jokaisen omat muutokset kerrotaan erikseen, ja ruutu kuuluu sille, joka muutti sitä viimeksi. Käskyn tekijä on viimeisin väärentäjä.
- Samat väärennökset näkyvät lopun oikealla kartalla (`RevealView.fakes`, samassa järjestyksessä kuin lauseet; `src/render/lies.ts`). Ennen ottelun loppua `reveal()` heittää virheen, joten paikat eivät vuoda.
  - Lisätyt joukot, rakennukset ja miinat ovat mustepiirroksia oikealla lajillaan, ja väärä maasto on punainen kummitus, jonka läpi oikea maasto näkyy.
  - Kumitetut ovat haaleita, ja niiden päällä on punainen rasti.
  - Väärennetystä käskystä näkyy punainen nuoli väärään kohteeseen ja haalea nuoli alkuperäiseen.
  - Kehä on tekijän värinen ja VÄÄRENNÖS-leima punainen. Alun tiedustelijan piirroksella ei ole tekijää, joten sen kehä on musteen värinen. Perille menemätön väärennös on haaleampi, ja sen rivillä lukee, ettei se mennyt perille.
  - Listan rivin klikkaus siirtää kartan kohdalle ja näyttää vain sen väärennöksen. Uusi klikkaus palauttaa kaikki.

## Yksinpeli

- Harjoitusottelussa vihollinen on script, jonka voi huijata vain vähän: sen joukot voi ottaa hallintaan, ja valejoukot houkuttelevat niitä. Kunnolla huijattava ja huijaava vastustaja on tekoäly (vaihe 6).

## Pienet parannukset

- **Työläiset pakenevat:** työläinen, johon osutaan tai jonka lähellä (4 ruutua) aseistettu vihollinen on, juoksee lähimmälle omalle päärakennukselle tai tornille ja palaa töihin, kun vihollisia ei ole näkynyt 5 sekuntiin. Rakennuskäskyä tekevä ei pakene ennen osumaa. *(oletus)*
- **Korjaaminen:** työläinen ja kuningas voivat korjata oman vaurioituneen rakennuksen. Täysi korjaus maksaa 30 % hinnasta ja kestää yhtä kauan kuin 40 % rakentamisesta, molemmat vaurion mukaan. *(oletus)*
- **Ryhmä pysyy koossa:** samalla käskyllä lähteneet, jotka ovat alussa lähellä toisiaan, kulkevat tuntemattoman alueen samaa reittiä.

## Toteutuksessa tehdyt valinnat

Kaikki tämän luvun kohdat ovat *(oletus)*.

**Loitsut** *(oletus)*
- Loitsun kohde voi olla myös kartan vanha tai väärennetty merkintä. Sorcerer kävelee merkinnän paikalle, ja jos kohdetta ei löydy, käsky päättyy ilman vihjettä eikä manaa kulu.
- Jos mana ei riitä perillä, sorcerer odottaa sen palautumista enintään 30 s. Sen jälkeen käsky päättyy, ja loitsija saa viestin "Mana ei riitä loitsuun."
- Mind control valejoukkoon epäonnistuu: mana kuluu, välähdys näkyy, ja vain loitsija saa tietää, että kohde on valejoukko.

**Hallinta** *(oletus)*
- Hallittu ei rakenna, auta, korjaa eikä kerää hallitsijalle. Käskyt build, assist, repair ja gather jäävät siltä vaikutuksetta. Se ei myöskään kuluta hallitsijan ruokaa.
- Hallittu aloittaa käytöstilalla "hyökkää, jos hyökätään". Vapautuessa omistajan asetukset palaavat.
- Portit aukeavat hallitulle hallitsijan puolen mukaan. Räjähdykset, joukot ja tornit kohtelevat sitä omistajan omana, kunnes se on lyönyt omistajan puolta.
- Omistaja näkee yhteydessä olevan hallitun, vaikka hallitsija tekisi siitä näkymättömän. Jos se on jumissa, omistajalle se näyttää joutilaalta.
- Hallitun vanha vihollismerkintä poistuu hallitsijan kartalta hallinnan ajaksi. Lopuksi hallitsija saa viestin "Yksikön hallinta päättyi."
- Vapautunut vakooja palaa kotiin kuten scout. Hallittu ei luovuta piirrostaan kenellekään hallinnan aikana.

**Piirroksen väärentäminen** *(oletus)*
- Hallitsijan rakennukset piirtyvät hallitulle scoutille ruohona. Myös poistetun rakennuksen ruudut muuttuvat ruohoksi. Telakan vedessä olleet ruudut muuttuvat vedeksi. Kun velho poistaa oman väärennetyn rakennuksensa, sen alta palaa entinen maasto.
- Väärennös pysyy piirroksessa hallinnan ajan. Vapauduttuaan scout uskoo taas silmiään: jos se kulkee väärennetyn kohdan ohi, totuus korvaa väärennöksen.
- Muutokset tehdään kaikki tai ei mitään. Tuntemattoman tunnuksen poistaminen onnistuu ilman vaikutusta ja maksutta, jotta vastaus ei paljasta, onko kohde olemassa.
- Uhrin omien rakennusten päälle ei voi valehdella: hänen kartallaan ne pysyvät oikein.

**Käskyn väärentäminen** *(oletus)*
- Monivaiheinen käsky avautuu ja väärennetään yhtenä vaiheena, joka on sen viimeinen vaihe.
- Komentajalle ja viestinviejälle käskyä ei voi ohjata. Tuntematon tunnus ohitetaan, eikä vastaus kerro, onko sellaista joukkoa olemassa.
- Väite poistetusta saajasta perustuu vain siihen, mitä omistaja itse tiesi joukosta. Jos omistaja näkee joukon itse, hänen oma havaintonsa jää voimaan. Lähetti ei viivytä paluutaan käymättömän matkan takia.
- Lisätty joukko tottelee väärennöstä, vaikka se olisi saanut uudempia käskyjä. Omistajan myöhemmät käskyt menevät väärennöksen edelle.

**Keskeytynyt väärennös** *(oletus)*
- Peli hyväksyy väärennöksen vielä 2 sekuntia sen jälkeen, kun se olisi viimeksi onnistunut. Yksikön pitää elää ja kantaa yhä samaa piirrosta tai käskyä. Keskeytyksen jälkeen väärennös onnistuu kerran.
- Mana kuluu siltä sorcererilta, joka olisi viimeksi maksanut sen. Kuolleen mana katsotaan kuolinhetkeltä. Jos mana ei riitä, väärennös ei mene läpi.
- Itse vapautettua yksikköä ei voi enää väärentää.

**Valejoukot** *(oletus)*
- Scoutin piirrokseen kerran tullut tunnistus säilyy siinä piirroksessa. Elävässä näkymässä joukko näyttää taas aidolta, kun kukaan ei ole enää 3 ruudun päässä.

**Pienet parannukset** *(oletus)*
- Pako ei keskeytä pelaajan antamaa liike- tai hyökkäyskäskyä. Paossa työläinen odottaa, kunnes oma puoli ei ole 5 sekuntiin nähnyt aseistettua vihollista sen eikä työpaikan lähellä.
- Korjaus maksetaan sitä mukaa kuin se etenee. Kun varat loppuvat, työ päättyy ja pelaaja saa viestin. Keskeneräistä rakennusta ei voi korjata.
- Ryhmän jäsenet lainaavat reitin enintään 6 ruudun päässä olevalta, joka kulkee samalla käskyllä.

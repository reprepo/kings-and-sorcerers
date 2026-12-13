# Kings and Sorcerers: pelisuunnitelma

Päivitetty 13.12.2026

**Idea yhdellä lauseella:** keskiaikainen fantasia-RTS selaimessa, jossa rakennat ja komennat tuttuun tapaan, mutta karttasi ja käskysi voivat olla vihollisen väärentämiä.

Merkinnät: *(ehdotus)* = Clauden ehdotus, jota ette ole vielä vahvistaneet. Muut kohdat olette päättäneet itse.

## 1\. Perusasiat

* **Alusta:** web-selain
* **Pelimuodot:** 1 vs. 1, yhdessä tekoälyä vastaan ja 2 vs. 2
* **Ottelun kesto:** 20–30 min
* **Tempo:** valittavissa asetuksista. Verkkopelissä nopeus on kaikilla sama, ja se valitaan ottelua luotaessa *(ehdotus)*
* **Armeijan koko:** enintään 50–150 yksikköä pelaajaa kohti
* **Ohjaus:** kaikki liikkuvat joukot, myös valejoukot, liikkuvat hiiren painalluksella kuten Warcraftissa ja Beyond All Reasonissa
* **Voitto:** vihollisen pääkomentaja kuolee

## 2\. Kartta ja näkyvyys

* Jokaisella ottelulla on oma seed, josta syntyy uniikki kartta.
* Pelissä on fog of war. Reaaliajassa näkee vain komentajan lähellä olevien omien joukkojen näköetäisyydelle.
* Kaukana olevista omista joukoista näkyy vain viimeisin tiedetty paikka. Lähetti tai palaava joukko tuo uuden tiedon.
* Watch-towerit laajentavat näkyvää aluetta.
* Alue näytetään pelaajalle vasta, kun se on tutkittu.
* **Scout** piirtää karttaa sieltä, missä se liikkuu. Piirros siirtyy pelaajan kartalle vasta, kun scout palaa johonkin omista tukikohdista.
* Vain scout piirtää karttaa. Muut joukot näkevät ympärilleen, mutta karttaan ei jää jälkeä.
* Vihollismerkinnät haalistuvat ajan myötä, maasto pysyy.
* Jos joukko tulee väärän kartan takia paikkaan, josta ei pääse yli, se pysähtyy ja odottaa uutta käskyä.
* Ulkoasu on piirrosmainen, ja kuvat tehdään tekoälyllä.
* Kuvat tehdään valmiiksi sarjaksi (puut, vuoret, kylät, sillat), josta seed kokoaa kartan. Näin ottelu alkaa nopeasti eikä kuvien tekeminen maksa joka kerta. *(ehdotus)*
* Verkkopelissä seed pysyy palvelimella, jotta kukaan ei voi laskea siitä koko karttaa. *(ehdotus)*

## 3\. Komentajat ja lähetit

* **Kuningas** on pääkomentaja ja pelaaja itse. Jos hän kuolee, pelaaja häviää.
* Pelin alussa pelaajalla on vain kuningas, resurssit päärakennukseen ja yksi scout, joka palaa, kun päärakennus on valmis.
* Kuningas näkyy aina ja kaikkialla, myös kaukana kotoa.
* Jos kaikki päärakennukset tuhoutuvat, peli jatkuu. Komentaja voi paeta ja rakentaa uuden, jos kultaa ja puuta on.
* Pääkomentaja liikkuu vapaasti. Rintamalla hän nopeuttaa käskyjä, mutta samalla koko ottelu on vaarassa.
* Pääkomentajalla on alkupelissä voimakas ase ja paljon hp:tä. Myöhemmin saatavat joukot ovat lopulta paljon häntä voimakkaampia.
* Joukko tottelee heti aina, kun se näkyy reaaliajassa: kuninkaan tai minikomentajan lähellä tai oman rakennuksen luona. Rakennuksissa voi kouluttaa aina.
* Minikomentajat koulutetaan päärakennuksessa. Niitä saa olla yksi jokaista päärakennusta kohti.
* **Minikomentajia** voi kouluttaa myöhemmin. He ovat tavallisia joukkoja kalliimpia.
* Käsky lähtee aina joukkoa lähimmältä komentajalta. Lähellä olevat joukot tottelevat heti, kaukaiset vasta lähetin saavuttua.
* Alussa kaikki käskyt tulevat pääkomentajalta, joten kauas niillä kestää. Minikomentajat rintamalla nopeuttavat johtamista.
* Pelaaja antaa käskyn tavallisella klikkauksella, ja lähetti lähtee automaattisesti. *(ehdotus)*
* Tavalliset joukot voivat tappaa lähetin. Pelaajalle kerrotaan vasta, kun aikaa on kulunut eikä lähettiä ole kuulunut takaisin.

### Taistelu ja käskyt

* Taistelu toimii kuten Warcraftissa.
* Kun joukko on valittuna, vasemmassa alakulmassa näkyy valikko. Siinä valitaan käytöstila: **fire at will**, **attack when attacked** tai **don't attack**.
* Kaikki komennot löytyvät samasta valikosta painikkeina, joten pelaaminen ei vaadi näppäimistöä. Näppäimet ovat vain vapaaehtoisia pikavalintoja. *(pikavalinnat ovat ehdotus)*
* Pelaaja valitsee vain määränpään, ja reitti piirtyy kartalle automaattisesti. Se lasketaan pelaajan omasta kartasta, joten väärennetty kartta johtaa myös reitin harhaan.
* Käskyt voi laittaa jonoon pitämällä Shiftiä pohjassa, esimerkiksi: taistele ensin, mene sitten paikkaan X.
* Joukon voi käskeä hyökkäämään alueelle.
* Valikossa on valinta **Palaa kotiin, kun valmis**: joukko kävelee käskyn jälkeen itse kotiin. Kun se tulee näkökenttään, se muuttuu harmaasta haamusta oikeaksi joukoksi, joka näkyy reaaliajassa.
* **Fight**-komennolla joukko pysähtyy aina taistelemaan, vaikka sillä olisi voimakas käsky mennä jonnekin.
* Käskyä antaessa valitaan, miten voimakas se on. Tasot ovat normaali, voimakas (ohittaa käytöstilan) ja ehdoton (ohittaa myös fightin). *(kolme tasoa on ehdotus)*

## 4\. Huijaaminen

### Sorcerer

Sorcererilla on mana, joka kuluu loitsuihin ja palautuu hitaasti. Tukikohdan **mana fountain** palauttaa sitä nopeammin.

|Loitsu|Vaikutus|Hinta|
|-|-|-|
|Mind control|Vihollisen joukko on hetken hallinnassasi|Kallis, scoutteihin halpa|
|Näkymättömyys, heikko|Piilottaa scouteilta|Halpa|
|Näkymättömyys, vahva|Piilottaa kaikilta|Kallis|

Taistelujoukoilla mind control kestää esimerkiksi 20–30 sekuntia. *(kesto on ehdotus)*

### Kartan väärentäminen

1. Sorcerer ottaa vihollisen scoutin hallintaansa.
2. Sorcerer voi tehdä itse pieniä väärennöksiä, esimerkiksi muutaman joukon. **Writer** voi väärentää scoutin karttaan mitä tahansa: joukkoja, rakennuksia ja maastoa, esimerkiksi olemattoman sillan.
3. Scout palaa tukikohtaansa, ja väärä kartta siirtyy viholliselle.

**Tärkeä sääntö:** hallittu scout ei näe eikä paljasta hallitsijan joukkoja. Muuten vastustaja huomaisi huijauksen heti.

### Käskyn väärentäminen

1. Sorcerer ottaa vihollisen lähetin hallintaansa.
2. Lähetti ohjataan **writerin** tai komentajan luo.
3. Writer tai komentaja muokkaa käskyä vapaasti. Käsky näkyy kartalla nuolena, jota siirretään hiirellä. *(nuoli on ehdotus)*
4. Lähetti jatkaa matkaansa ja vie väärän käskyn perille.

Writer osaa vain väärentää, ei antaa omia käskyjä. Komentajat osaavat molemmat.

### Valejoukot

Valejoukot näyttävät kaukaa oikeilta, myös scoutin piirroksessa. Läheltä (noin 3 ruutua) huomaa, että ne ovat valejoukkoja.

### Paljastuminen

Peli ei kerro väärennöksestä. Huijauksen voi huomata vain näkemällä sorcererin teossa, ja siksi näkymättömyys on tärkeä.

Jos taistelujoukko on mind controlissa, omistaja huomaa sen vain näkemällä: yhteydessä oleva joukko lakkaa tottelemasta. Kaukana olevasta ei kuulu mitään.

## 5\. Talous ja rakentaminen

* Perinteinen tukikohdan rakentaminen
* **Kulta ja puu:** rakennukset ja joukot
* **Ruoka:** määrää armeijan enimmäiskoon, kuten Warcraftissa. Maatilat nostavat rajaa.

### Työläiset

* **Worker** koulutetaan päärakennuksesta, ja se vie 1 ruoan.
* Workerit hakevat puuta ja kultaa. Työ on automaattinen: kaivos tai metsä → päärakennus → takaisin.
* Kultakaivokset syntyvät kartalle satunnaisesti, mutta pelaajan aloituspaikan vieressä on aina yksi.
* Rakennukset maksavat puuta ja kultaa.
* Scoutit koulutetaan parakeista.
* Puun voi viedä päärakennukseen tai **lumber milliin**.
* Workerit rakentavat kaikkia rakennuksia, myös uuden päärakennuksen.
* Usea worker voi rakentaa samaa rakennusta, mikä nopeuttaa rakentamista.
* Komentaja nopeuttaa rakentamista paljon enemmän kuin worker, mutta voi itse aloittaa vain päärakennuksen.

### Rakennukset

* Sovitut: päärakennus (päätukikohta ja uudet tukikohdat), parakit, scout tower (watch-tower), archer tower, muurit, blacksmith, lumber mill, maatila, mana fountain
* **Blacksmith** päivittää aseita ja haarniskoja: joukot tekevät enemmän vahinkoa ja ottavat sitä vähemmän.
* **Archer towerin** voi päivittää **cannon toweriksi**. Se tekee lisävahinkoa miekkamiehiin ja piiritysjoukkoihin, kuten katapultteihin, mutta ei voi hyökätä ilmaan.

### Joukot

* Erikoisjoukot: pääkomentaja, minikomentaja, worker, scout, lähetti, sorcerer, writer, valejoukot
* Taistelujoukot: miekkamies, jousimies, keihäsmies, ratsuväki, piirityskone

### Factionit

* Pelin alussa valitaan aina toinen kahdesta factionista, **Brute** tai **Noble**.
* Brutella on voimakkaammat mutta kalliimmat joukot, Noblella halvemmat mutta heikommat.
* Perusjoukot ovat samat eri arvoilla ja ulkoasulla. Lisäksi kummallakin on kaksi omaa erikoisyksikköä.

|Faction|Yksikkö|Kuvaus|
|-|-|-|
|Brute|Jätti|Hyvin kestävä ja hidas. Rikkoo muureja ja lyö montaa kerralla.|
|Brute|Experimental flying wagon|Saadaan myöhään. Hyvin kallis ja hidas, mutta tekee hyvin paljon vahinkoa. Vain jousimiehet ja archer towerit osuvat siihen.|
|Noble|Vakooja|Näyttää vihollisen omalta joukolta ja näkee sen alueella.|
|Noble|M.O.L.E|Ryömii maan alla ja hyökkää nousemalla pintaan. Maan alla siihen osuvat vain räjähdevahinkoa tekevät, kuten tykit ja katapultit. Siitä jää nousseen maan jälki, josta sen huomaa helposti.|

## 6\. Tekniikka *(ehdotus)*

* **TypeScript:** ohjelmointikieli, joka huomaa monet virheet jo ennen pelin käynnistämistä
* **PixiJS:** nopea 2D-grafiikka selaimessa
* **Vite:** käynnistää pelin kehityksen aikana ja päivittää muutokset heti
* **Pelin säännöt erillään piirtämisestä**, jotta ne voi myöhemmin siirtää palvelimelle
* Jokaisella pelaajalla on kaksi erillistä tietoa: **mikä on totta** ja **mitä pelaaja luulee**. Koko huijaaminen rakentuu tämän varaan, joten se tehdään alusta asti.

## 7\. Vaiheet

Päätitte, että ensin tehdään pieni yksinpelitesti. Vaiheiden 2–6 järjestys on ehdotus.

1. **Yksinpelitesti (valmis):** seed-kartta, fog of war, liikkuminen, scoutin piirtämä kartta ja lähetit. Lisäksi yksi valmiiksi väärennetty kartta *(ehdotus)*.

   * *Kysymys, johon tämä vastaa:* onko vajavaisen tiedon varassa pelaaminen hauskaa?
2. **Perus-RTS:** resurssit, rakentaminen, taistelu, komentajat

   * *Osa 1 (valmis):* kuningas, työläiset, kulta, puu, päärakennus, parakit, maatila ja vihollisen pienet hyökkäykset (säännöt: `docs/VAIHE2.md`)
   * *Osa 2 (valmis):* tornit, muurit, blacksmith, lumber mill, minikomentajat, uudet joukot, Brute ja Noble (säännöt: `docs/VAIHE2B.md`)
3. **Huijaaminen (valmis, koko ketju vielä pelaamatta selaimessa):** sorcerer, writer, mana, loitsut, valejoukot (säännöt: `docs/VAIHE3.md`)
4. **Verkkopeli 1 vs. 1** (kesken, katso luku 8)
5. **2 vs. 2**
6. **Tekoälyvastustaja (kesken, katso luku 8):** viimeisenä, koska huijaavan ja huijattavan tekoälyn tekeminen on vaikeinta

## 8\. Mitä on kesken

Tilanne 13.12.2026 klo 9.50. Työ on keskeytetty pyynnöstänne. Tämä luku on kirjoitettu ohjeeksi agentille, joka jatkaa.

| Vaihe | Tilanne |
|---|---|
| 1 ja 2 | Valmiit ja GitHubin `main`issa |
| 3 huijaaminen | Koodi ja testit valmiit ja GitHubin `main`issa. Huijaamista ei ole vielä pelattu läpi oikeassa ottelussa selaimessa |
| 4 verkkopeli 1 vs. 1 | Palvelin, yhteys ja valikko tehty, ei commitoitu. Loppukokeilu kesken |
| 5 2 vs. 2 | Vain säännöt kirjoitettu. Koodia ei ole aloitettu |
| 6 tekoäly | Pelaa ja huijaa, ei commitoitu. Brute on Noblea paljon vahvempi, eikä tekoälyä voi vielä valita pelissä |

### Missä kaikki on

* **Työkansio on `/home/kermavaahto/dev/peli-vaihe2`, haara `vaihe-2`.** Vaiheiden 4 ja 6 koodi on vain siellä. Sitä ei ole commitoitu, joten sen voi hävittää vahingossa: **älä käytä komentoja git checkout, restore, reset, stash tai clean.**
* Kansio `/home/kermavaahto/dev/peli` on käyttäjän oma, ja hän voi pelata siellä portissa 5173. Älä muuta kansiota äläkä sen palvelinta. Sen `SUUNNITELMA.md` on vanhempi kuin tämä.
* Säännöt ovat kansiossa `docs`: `PELAAJAT.md` (ytimen rakenne, lue ensin), `VAIHE3.md`, `VAIHE4.md`, `VAIHE5.md` ja `VAIHE6.md`. Vanhemmat `VAIHE1.md`, `VAIHE2.md` ja `VAIHE2B.md` ovat yhä voimassa. Uusin voittaa.
* Koodi: `src/sim` säännöt, `src/render` piirto, `src/ui` käyttöliittymä, `src/net` verkkoviestit ja selaimen yhteys, `src/server` palvelin, `src/ai` tekoäly.

### Käyttäjän päätökset, joita ei saa rikkoa

* Koko suunnitelma tehdään loppuun. Jokainen vaihe commitoidaan ja pushataan GitHubin `main`iin erikseen, kun `npm run check`, `npm test` ja `npm run build` menevät läpi.
* Ajastettuja tarkistuksia ei enää tarvita.
* Kaikki komennot ovat painikkeina vasemman alakulman paneelissa, ja pelkkä hiiri riittää. Näppäimet ovat vapaaehtoisia. Shift pohjassa annettu käsky menee jonoon.
* Reitti piirtyy automaattisesti pelaajan omasta kartasta. Värillisellä alueella oma joukko näkyy reaaliajassa ja tottelee heti, muualla siitä näkyy harmaa haamu ja käskyn vie lähetti.
* Kuningas näkyy aina, ja pelaaja häviää vain, jos kuningas kuolee. 2 vs. 2 -pelissä joukkue häviää, kun molemmat kuninkaat ovat kuolleet.
* Peli ei vihjaa kartan olevan väärennetty ennen ottelun loppua.
* Flying wagon ja jätti ovat Bruten, M.O.L.E ja vakooja Noblen.
* Palvelin toimii käyttäjän omalla koneella, ja kaverit liittyvät samasta verkosta huonekoodilla. Ei tunnuksia eikä nettipalvelua.
* 2 vs. 2 -pelissä kummallakin liittolaisella on oma kartta. Kartat yhdistyvät vain, kun kuninkaat, minikomentajat tai tukikohdat ovat lähellä toisiaan.

### Koodin säännöt

* `src/sim` on deterministinen: ei DOMia, `Math.random`ia eikä kelloa.
* `src/render` ja `src/ui` tuovat `src/sim`-kansiosta vain tiedostot `types.ts` ja `data.ts`. Lisäksi `src/ui` saa tuoda `game.ts`:n. `src/ai` tuo samat kolme.
* `GameView` ei saa paljastaa mitään, mitä pelaaja ei voi tietää.
* Kommentit ovat lyhyitä ja suomeksi, tunnisteet englanniksi, pelin tekstit selkeää suomea.
* Testejä ei poisteta eikä löysätä. Jos testi ei mene läpi, se kerrotaan.

### Tarkistettu keskeytyshetkellä

* `npm run check` ja `vite build` menevät läpi.
* Testeistä 490 meni läpi ja 2 ei:
  1. `tests/ai.test.ts`, "rajat": testi etsii kiellettyjä sanoja ja osuu pelkkään kommenttiin tiedostossa `src/ai/defence.ts`, rivi 83 ("Math.cosin"). Muotoile kommentti toisin.
  2. `tests/net-codec.test.ts`, "satunnaiset muutokset": ylitti 5 s aikarajan, kun kone oli kuormittunut. Yksin ajettuna se meni läpi.
* Agenttien viimeisiä muutoksia ei ole katselmoitu. Käy `git diff` läpi ennen commitointia.

### Seuraavaksi, tässä järjestyksessä

**1. Vaiheen 3 kokeilu oikeassa pelissä**

* Tehty: sorcerer, writer, mana fountain, loitsut, hallinta, kartan ja käskyn väärentäminen, valejoukot, työläisten pako, korjaaminen, ryhmän pysyminen koossa, kuvat ja käyttöliittymä.
* Testipelaaja voittaa harjoitusvihollisen Brutella 58/60 ja Noblella 57/60 ottelua, mediaani noin 15 minuuttia.
* **Tekemättä:** huijaamista on kokeiltu hiirellä vain testisivulla (`dev/ui.html`) ja osin verkkopelissä. Pelaa yksinpeliä selaimessa molemmilla factioneilla ja käy koko ketju läpi: mana fountain, sorcerer, hallinta, kartan väärennys, käskyn väärennys, valejoukot, korjaaminen ja lopun paljastus.
* **Nopeus:** testit menevät läpi (alle 1,5 ms askelta kohti). Ytimen agentti oli juuri vertaamassa uuden ja vanhan koodin nopeutta, eikä tulosta ehtinyt tulla.
* **Pieni korjaus käyttöliittymään:** hallittu yksikkö ei rakenna, korjaa eikä kerää hallitsijalle, joten piilota siltä nämä painikkeet.
* Korjaukset voi commitoida omana muutoksenaan. Kansiossa `src/ui` on myös vaiheen 4 commitoimattomia muutoksia, joten varo sekoittamasta niitä.
* Push: `git push origin vaihe-2:main`.

**2. Vaihe 4 valmiiksi ja mainiin**

* Tehty: `npm run host` (portti 8080), huoneet koodilla, valikko, chat, tauko, katkoksen odotus ja paluu, luovutus ja uusintaottelu. Agentti kokeili niitä kahdella selainsivulla oikean palvelimen läpi.
* **Tekemättä:**
  * Verkko-ottelu, joka päättyy kuninkaan kuolemaan, ja koko kahden selaimen ottelu uudelleen lopullisella koodilla. Agentti oli juuri tekemässä tätä.
  * Liittyminen toiselta koneelta. Peli toimii WSL:ssä, joten Windowsissa pitää välittää portti. Palvelin tulostaa siihen ohjeen, mutta ohjetta ei ole kokeiltu.
* Kaista: isossa taistelussa 100 + 100 joukolla keskimäärin 33 kt/s ja hetkellisesti 64 kt/s normaalilla nopeudella. Suurimmalla nopeudella noin 100 kt/s voi hetkellisesti ylittyä.

**3. Vaihe 6: tasapaino ja liittäminen peliin**

Tekoäly on pidemmällä kuin vaihe 5, joten se kannattaa tehdä ensin.

* 60 ottelun mittaukset (A% = ensimmäisen voitto-osuus ratkenneista):

| Ottelu | A% | Tavoite | Ratkesi 12–35 minuutissa |
|---|---|---|---|
| Brute – Noble, helppo | 93 | 40–60 | 92 % |
| Brute – Noble, tavallinen | 95 | 40–60 | 98 % |
| Brute – Noble, vaikea | 97 | 40–60 | 93 % |
| Vaikea – tavallinen, Brute | 92 | vähintään 75 | 98 % |
| Vaikea – tavallinen, Noble | 96 | vähintään 75 | 98 % |
| Tavallinen – helppo, Brute | 98 | vähintään 75 | 97 % |

  Koodi muuttui mittausten välissä, joten mittaa uudelleen. Noblen tavallista ei ole mitattu helppoa vastaan uusimmalla versiolla.
* **Tärkein ongelma on factionien tasapaino.** Kahden ihmisen verkkopelissä Noble olisi luultavasti samalla tavalla alakynnessä: myös yksinkertainen testipelaaja voitti Brutella 22 ottelua 23:sta. Aloituspaikka ei vaikuta tulokseen.
  * Kertoimet ovat tiedostossa `src/sim/data.ts` (`FACTIONS`): nyt Brute hp 1,25, vahinko 1,2, hinta 1,25 ja aika 1,1, Noble 0,88, 0,92, 0,85 ja 0,85.
  * Agentti oli aloittamassa kahta kokeilua, joista ei ole tulosta. Ensimmäinen: Brute 1,15 / 1,1 / 1,2 / 1,1 ja Noble 0,95 / 1 / 0,85 / 0,85. Toinen: Brute 1,15 / 1,1 / 1,25 / 1,1 ja Noble 0,9 / 0,95 / 0,85 / 0,85.
  * Kun luvut muuttuvat, mittaa myös harjoitusvihollinen uudelleen ja päivitä `docs/VAIHE2B.md`.
* **Yksittäinen ajatus voi kestää liian kauan:** pisin mitattu oli 55–305 ms kuormitetulla koneella, kun tavoite on alle 8 ms. Keskimäärin ajattelu vie alle 0,3 ms askelta kohti. Mittaa rauhallisella koneella ja jaa raskain työ osiin.
* **Liittäminen puuttuu:**
  * Yksinpelin alkuvalikkoon harjoitusvihollinen tai tekoäly kolmella tasolla, oletuksena tavallinen tekoäly.
  * Palvelin odottaa muotoa `createAi(game, level, seed) => { think() }` (`src/server/hub.ts`), mutta tekoäly on `createAi({ seed, level }) => { step(game) }` (`src/ai/index.ts`). Väliin tarvitaan pieni sovitin.
* Pelaa tekoälyä vastaan selaimessa molemmilla factioneilla ja kirjaa tulokset tiedostoon `docs/VAIHE6.md`.

**4. Vaihe 5: 2 vs. 2 ja yhteispeli**

* Säännöt ovat tiedostossa `docs/VAIHE5.md`. Ytimen säännöt toimivat testeissä jo neljällä pelaajalla, ja huoneessa on valmiina neljän paikan tila, joka on pois päältä.
* Tekemättä: neljä aloituspaikkaa kartalle (`mapgen.ts`, `createMatch` hyväksyy nyt vain kaksi pelaajaa), liittolaisen näkyminen ja karttojen yhdistyminen, kuolleen pelaajan joukkojen siirto, katsojan näkymä, lahjoitukset sekä käyttöliittymä.

**5. Lopuksi**

* Päivitä tämä suunnitelma ja raportoi käyttäjälle lyhyesti suomeksi.

### Testaaminen

* `npm run check`, `npm test` ja `npm run build`. Älä aja testejä samaan aikaan satojen simuloitujen otteluiden kanssa, sillä kuorma kaataa nopeustestejä.
* Selaintestaus: `npx vite --port 5281 --strictPort` työkansiossa. Asenna `playwright-core` väliaikaiseen kansioon, älä projektiin. Pysäytä lopuksi vain itse käynnistämäsi palvelimet.
* Testisivut: `dev/render.html?scene=units`, `walls`, `siege`, `base`, `crowd`, `magic`, `sketch` ja `letter` sekä `dev/ui.html`.
* Botti- ja tekoälyotteluiden ajurit sekä kuvakaappaukset ovat kansiossa `/tmp/claude-1000/s/883429575944/scratchpad` (`tools/run.sh`, `ai-tools/duel.sh`, `pw/b.mjs`, `shots`). **Kansio tyhjenee, kun kone käynnistyy uudelleen.** Ajurit voi silloin kirjoittaa uudelleen: ne vain ajavat `tests/bot.ts`- ja `tests/ai-match.ts`-otteluita rinnakkain.
* Vaihe 2 on pelattavissa osoitteessa http://localhost:5280 niin kauan kuin nykyinen istunto on auki.

### Pienet puutteet ja toiveet

* Kuvat on piirretty koodilla. Tekoälyllä tehdyt kuvat puuttuvat.
* Firefoxia ei ole kokeiltu.
* Jos molemmat kuninkaat kuolevat samalla askeleella, kumpikin saa voiton. Tasapeliä ei ole.
* **Futuristic tech -rakennus** (käyttäjän toive, luku 9, kohta 3) ei kuulu vielä mihinkään vaiheeseen. Sovi käyttäjän kanssa, milloin se tehdään.

## 9\. Avoimet kysymykset

Yksinpelitestiä koskevat kysymykset on ratkaistu, ja vastaukset ovat luvuissa 2 ja 3. Testin tarkat säännöt ovat tiedostossa `docs/VAIHE1.md`.

1. Sopiiko **workshop**, jossa tehdään katapultit, flying wagon ja M.O.L.E? *(ehdotus) Kyllä sopii.*
2. Sopiiko **portti**, josta vain omat joukot pääsevät muurin läpi? *(ehdotus) Kyllä sopii.*
3. Onko vajavaisen tiedon varassa pelaaminen hauskaa? Tähän vastataan, kun olette pelanneet. On hauskaa, mutta tehdään niin, että myöhemmin, kun on saanut 40 000 kultaa ja 10 000 puuta, voi valmistaa futuristic tech -rakennuksen, jossa on radiokeskustelu, jonka avulla näkee aina, missä omat joukot ovat.


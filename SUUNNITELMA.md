# Kings and Sorcerers: pelisuunnitelma

Päivitetty 13.12.2026

**Idea yhdellä lauseella:** keskiaikainen fantasia-RTS selaimessa, jossa rakennat ja komennat tuttuun tapaan, mutta karttasi ja käskysi voivat olla vihollisen väärentämiä.

Merkinnät: *(ehdotus)* = Clauden ehdotus, jota ette ole vielä vahvistaneet. Muut kohdat olette päättäneet itse.

## 1\. Perusasiat

* **Alusta:** web-selain
* **Pelimuodot:** 1 vs. 1, yhdessä tekoälyä vastaan ja 2 vs. 2
* **Ottelun kesto:** 20–30 min
* **Tempo:** valittavissa asetuksista. Verkkopelissä nopeus on kaikilla sama, ja se valitaan ottelua luotaessa *(ehdotus)*
* **Armeijan koko:** enintään 50–250 yksikköä pelaajaa kohti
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
* Kun joukko on valittuna, vasemmassa alakulmassa näkyy valikko. Käytöstila on Beyond All Reasonin tapaan yksi nappi, joka kiertää tulitilat **don't attack** → **defend** → **fire at will** (vasen klikkaus tai L eteenpäin, oikea klikkaus tai Shift+L taaksepäin). Napin alalaidan kolmiosainen palkki näyttää tilan (punainen, keltainen, vihreä); sekavalinnassa kaikki osat sykkivät himmeänä meripihkana.
* **Pidä paikka** (hold position, D) on erillinen kytkin, joka käy minkä tahansa tulitilan kanssa: joukko ampuu kantamalla olevia, mutta ei lähde perään. Velho pitää paikkansa oletuksena.
* **Partio** (P): joukko kulkee edestakaisin nykyisen paikkansa ja klikatun kohdan välillä. Shiftillä lisätään pisteitä, ja reitti kiertää ne kaikki ja palaa lähtöpaikkaan. Partioiva taistelee matkalla tulitilansa mukaan ja palaa sitten reitille, ja työläinen korjaa reitin varrella vaurioituneet omat rakennukset. Toimii maajoukoille, laivoille ja lentäville, ja kaukaisille käsky menee viestinviejän mukana. Seis tai uusi käsky ilman Shiftiä lopettaa partion. Tauko on siksi Pause-näppäimessä.
* Kaikki komennot löytyvät samasta valikosta painikkeina, joten pelaaminen ei vaadi näppäimistöä. Näppäimet ovat vain vapaaehtoisia pikavalintoja. *(pikavalinnat ovat ehdotus)*
* Pelaaja valitsee vain määränpään, ja reitti piirtyy kartalle automaattisesti. Se lasketaan pelaajan omasta kartasta, joten väärennetty kartta johtaa myös reitin harhaan.
* Käskyt voi laittaa jonoon pitämällä Shiftiä pohjassa, esimerkiksi: taistele ensin, mene sitten paikkaan X. Välilyönti pohjassa annettu käsky tehdään jonon edelle.
* Joukon voi käskeä hyökkäämään alueelle (**A**): klikkaus viholliseen hyökkää sen kimppuun, klikkaus tyhjään kohtaan hyökkää kaikkien alueella olevien kimppuun, ja vetämällä alueen koon voi valita itse.
* **Ammu kohtaan (G)**: räjähtäviä ammuksia ampuvat (katapultti, pommittaja, lentävä vaunu ja taistelulaiva) tulittavat valittua maapistettä, kunnes saavat uuden käskyn. Jousiampujat, velhot, jousitorni ja linna eivät osaa tätä, ja sekavalinnassa muut jättävät käskyn väliin. Valitulle **cannon towerille** voi antaa saman käskyn kantaman sisälle; **Seis (S)** palauttaa sen ampumaan itse lähintä vihollista.
* Katapultti, pommittaja ja cannon tower kaatavat puita räjähdyksillään (3 osumaa puuta kohti). Kun G-käsky osuu puuruutuun, ampuminen loppuu puun kaaduttua. Katapulttien ja pommittajien aluehyökkäys pelkkään metsään raivaa alueen puut.
* Valikossa on valinta **Palaa kotiin, kun valmis**: joukko kävelee käskyn jälkeen itse kotiin. Kun se tulee näkökenttään, se muuttuu harmaasta haamusta oikeaksi joukoksi, joka näkyy reaaliajassa.
* **Taistele**-komennolla (F) joukko etenee määränpäähän ja pysähtyy matkalla taistelemaan käytöstilastaan ja paikan pitämisestä riippumatta. Vaikutus kestää vain käskyn ajan, kuten BAR:ssa: perillä joukko palaa omiin asetuksiinsa.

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
2. Sorcerer voi väärentää scoutin karttaan manan avulla mitä tahansa: joukkoja, rakennuksia ja maastoa, esimerkiksi olemattoman sillan.
3. Scout palaa tukikohtaansa, ja väärä kartta siirtyy viholliselle.

**Tärkeä sääntö:** hallittu scout ei näe eikä paljasta hallitsijan joukkoja. Muuten vastustaja huomaisi huijauksen heti.

### Käskyn väärentäminen

1. Sorcerer ottaa vihollisen lähetin hallintaansa.
2. Sorcerer muokkaa käskyä manan avulla vapaasti. Käsky näkyy kartalla nuolena, jota siirretään hiirellä. *(nuoli on ehdotus)*
3. Lähetti jatkaa matkaansa ja vie väärän käskyn perille.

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
* **Blacksmith** päivittää aseita ja haarniskoja: joukot tekevät enemmän vahinkoa ja ottavat sitä vähemmän. Lisäksi se parantaa katapultteja, ja **lumber mill** jousimiesten, kentaurien ja luurankojousimiesten jousia ja nuolia.
* **Archer towerin** voi päivittää **cannon toweriksi**. Se tekee lisävahinkoa miekkamiehiin ja piiritysjoukkoihin, kuten katapultteihin, mutta ei voi hyökätä ilmaan. Sen voi käskeä ampumaan valittua kohtaa (G), ja sen kuulat kaatavat puita.

### Joukot

* Erikoisjoukot: pääkomentaja, minikomentaja, worker, scout, lähetti, sorcerer, valejoukot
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
3. **Huijaaminen (valmis):** sorcerer, mana, loitsut (myös tulipallo), valejoukot, kartan ja käskyn väärentäminen manalla (säännöt: `docs/VAIHE3.md`)
4. **Verkkopeli 1 vs. 1 (valmis):** huoneet koodilla, chat, tauko, katkoksen odotus ja paluu, luovutus, uusintaottelu (säännöt: `docs/VAIHE4.md`)
5. **2 vs. 2 ja yhteispeli (valmis):** neljän pelaajan kartat, liittolaisyhteys ja karttojen yhdistyminen, resurssilahjoitukset, pelin jatkuminen oman kuninkaan kaaduttua, lähteneen omaisuuden siirtyminen ja katsojatila (säännöt: `docs/VAIHE5.md`)
6. **Tekoälyvastustaja (valmis):** kolme vaikeustasoa, huijaa ja epäilee karttaansa, käytettävissä yksinpelissä ja verkkopelissä (säännöt: `docs/VAIHE6.md`)
   * *Laajentuminen (18.12.2026):* kaikki tasot rakentavat lisää päärakennuksia aiemmin (vaikea 5,5., tavallinen 6,5. ja helppo 7. minuutista) arvokkaiden ja turvallisten kaivosten luo, tekevät laajennuksille tornit ja puolustavat niitä. Vaikea voittaa tavallisen nyt 77 % (Classic) ja 84 % (Saaristo), ennen 64–65 %. Luvut: `docs/VAIHE6.md`, luku Laajentuminen.
7. **Futuristic tech -radiokeskus (valmis):** 8 000 kultaa ja 3 500 puuta; näyttää kaikki omat joukot reaaliajassa ja vie käskyt perille heti ilman lähettejä.

## 8\. Tilanne (13.12.2026)

Kaikki suunnitellut vaiheet (1–6) sekä Futuristic tech -radiokeskus on toteutettu, testattu (`npm run check`, `npm test` 513/513 testiä, `npm run build`, `npm run build:server` sekä selaintestaus) ja julkaistu GitHubin `main`-haaraan.

| Vaihe | Tilanne |
|---|---|
| 1 ja 2 | Valmiit ja `origin/main`issa |
| 3 huijaaminen | Valmis ja `origin/main`issa (sis. tulipallo, manapohjainen väärennös, selaintestaus) |
| 4 verkkopeli 1 vs. 1 | Valmis ja `origin/main`issa (testattu kahdella selaimella kuninkaan kuolemaan asti) |
| 5 2 vs. 2 ja yhteispeli | Valmis ja `origin/main`issa (testattu yksikkö-, verkko- ja selaintesteillä) |
| 6 tekoäly | Valmis ja `origin/main`issa (Brute–Noble-tasapaino 50–60 %, vaikeustasoero 91–100 %, avg < 0,1 ms). Laajentuminen 18.12.: vaikea – tavallinen 77 % / 84 % (Classic / Saaristo), tavallinen – helppo 89 % / 96 %, Brute – Noble 53 % / 59 % |
| Futuristic tech | Valmis ja `origin/main`issa (8 000 kultaa, 3 500 puuta, reaaliaikainen näkyvyys ja välittömät käskyt) |

### Koodin säännöt

* `src/sim` on deterministinen: ei DOMia, `Math.random`ia eikä kelloa.
* `src/render` ja `src/ui` tuovat `src/sim`-kansiosta tyypit ja luvut (`types.ts`, `data.ts`) sekä laskenta-apureita ja vakioita muista tiedostoista (esimerkiksi `units.ts`, `weather.ts` ja `yard.ts`), mutta eivät ottelun tilaa (`World`, `Belief`). Lisäksi `src/ui` saa tuoda `game.ts`:n. `src/ai` tuo vain tiedostot `types.ts`, `data.ts` ja `game.ts`.
* `GameView` ei saa paljastaa mitään, mitä pelaaja ei voi tietää.
* Kommentit ovat lyhyitä ja suomeksi, tunnisteet englanniksi, pelin tekstit selkeää suomea.
* Testejä ei poisteta eikä löysätä.

### Jäljellä olevat valinnaiset parannukset

* Kuvat on piirretty koodilla; tekoälyllä tehdyt kuvat puuttuvat (`IMAGES`-taulu tiedostossa `src/render/art.ts`).
* Firefoxia ja liittymistä toiselta koneelta WSL-porttiohjauksen yli ei ole vielä kokeiltu.
* Jos molemmat kuninkaat kuolevat samalla askeleella, kumpikin saa voiton (tasapeliä ei ole).

## 9\. Avoimet kysymykset

Yksinpelitestiä koskevat kysymykset on ratkaistu, ja vastaukset ovat luvuissa 2 ja 3. Testin tarkat säännöt ovat tiedostossa `docs/VAIHE1.md`.

1. Sopiiko **workshop**, jossa tehdään katapultit, flying wagon ja M.O.L.E? *(ehdotus) Kyllä sopii.*
2. Sopiiko **portti**, josta vain omat joukot pääsevät muurin läpi? *(ehdotus) Kyllä sopii.*
3. Onko vajavaisen tiedon varassa pelaaminen hauskaa? Tähän vastataan, kun olette pelanneet. On hauskaa, mutta tehdään niin, että myöhemmin, kun on saanut 40 000 kultaa ja 10 000 puuta, voi valmistaa futuristic tech -rakennuksen, jossa on radiokeskustelu, jonka avulla näkee aina, missä omat joukot ovat.


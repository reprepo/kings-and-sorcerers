# Kausisysteemi ja päivä–yö-järjestelmä — suunnitelma

Päivitetty 14.12.2026

Tämä tiedosto sisältää vahvistetun pelisuunnitelman ja teknisen toteutussuunnitelman peliin **Kings and Sorcerers** lisättävälle kausisysteemille, päivä–yö-aikasysteemille sekä uusille äänitehosteille.

\---

## 1\. Yhteenveto aikarytmistä ja asetuksista

* **Otteluasetukset:** Sekä **Vuodenajat** että **Päivä ja yö** ovat oletuksena päällä, ja ne voidaan kytkeä erikseen päälle/pois uuden pelin valikossa ja moninpelin aulassa (`MatchSetup`, `RoomView`, `src/ui/menus.ts`, `src/ui/lobby.ts`).
* **Päivä–yö-sykli:**

  * Päivä kestää **2,5 minuuttia** (3 000 askelta @ 20 TPS) ja yö **2,5 minuuttia** (3 000 askelta) → täysi vuorokausi **5 minuuttia** (6 000 askelta).
  * Ottelu alkaa päivästä.
* **Kausisykli:**

  * Kukin vuodenaika kestää **7,5 minuuttia** (9 000 askelta) → täysi vuosi **30 minuuttia** (36 000 askelta).
  * Ottelu alkaa **kesästä**: `Kesä → Syksy → Talvi → Kevät → Kesä …`
* **Globaali tieto vs. fog of war:**

  * Kaikki pelaajat ja yksiköt tietävät automaattisesti nykyisen vuodenajan, sään ja vuorokaudenajan (mm. joen jäätyminen ja sulaminen tiedetään heti globaalisti).
* **Determinismi:** Kaikki sääjaksot ja kevään mutapaakut arvotaan ottelun omalla deterministisellä satunnaislukugeneraattorilla (`Rng`), jotta verkkopeli ja toistettavuus säilyvät täydellisinä.

\---

## 2\. Päivä–yö-järjestelmä

### 2.1 Pelimekaniikka yöllä

* **Yksiköiden näköetäisyys:** **75 %** tavallisesta (`× 0.75`).

  * Koskee kaikkia yksiköitä: elävää valoa (`src/sim/belief.ts`), ympäristön tarkkailua (`src/sim/movement.ts`), scouttien piirtoetäisyyttä (`src/sim/scouts.ts`), taistelun havaitsemista (`src/sim/combat.ts`) sekä **tekoälyä** (`src/ai/`).
* **Rakennusten valo ja komentajien käskyalue:** **90 %** tavallisesta (−10 %, `× 0.90`).

  * Koskee valaisevia rakennuksia (päärakennus, linnoitus, linna, tornit ym., `BUILDINGS\[k].light`) sekä kuninkaan (`COMMAND\_RADIUS`) ja minikomentajan (`MINI\_RADIUS`) käskyaluetta.
* **Noblen vakooja (`spy`) yöllä:**

  * Yöllä vakooja on **kokonaan näkymätön kaikille vihollisille** (vastaa vahvaa `cloak`-tilaa).
  * Edes vihollisen kuningas tai tornit eivät paljasta vakoojaa yöllä (`stepSpies` ei paljasta yöllä, eikä päivältä jäänyt `exposed`-tila näytä vakoojaa yöllä).
  * Vain vakoojan oma isku paljastaa sen yölläkin, 8 sekunniksi.

### 2.2 Yläpalkin Warcraft III -tyylinen aurinko–kuu-pallo ja vuodenaikanäyttö

* Sijoitetaan yläpalkin (`src/ui/hud.ts`) **keskelle**.
* Pyöreä koristeellinen kehys/ikkuna (pergamentti- ja pronssiteemaan sopiva), jonka sisällä kiertää taivaankansi:

  * Päivällä kultainen **aurinko** nousee vasemmalta, kulkee yläkaaren ja laskee oikealle (taivas vaihtuu aamunkoitosta päivänsiniseen ja iltaruskoon).
  * Yöllä hopeinen **kuu** (ja tähdet) kiertää samalla kaarella yönsinisellä taivaalla.
  * Kehyksen etenemispisteet/kaari ja hover-tooltip näyttävät tarkan ajan seuraavaan vaiheeseen.
* **Vuodenaikanäyttö pallon yhteydessä:**

  * Näytetään suoraan aurinko–kuu-pallon yhteydessä yläpalkin keskellä: **vuodenajan kuvake + nimi + jäljellä oleva aika** (sekä mahdollinen sää- tai jään sulamisvaroitus).

### 2.3 Visuaalinen yövalaistus

* Elävän kartan maavarjostin (`src/render/ground.ts`) ja maailman sävy siirtyvät pehmeästi hämärän/aamunkoiton kautta (n. 15 s siirtymä) viileään, tummempaan yönsiniseen valaistukseen.
* Rakennusten valopiirien sisällä on lämpimämpi hehku (soihtutunnelma).
* Musteinen pergamenttikartta (fog of war) pysyy selkeästi luettavana myös yöllä.

\---

## 3\. Kausisysteemi

|Kausi|Visuaalinen ilme|Pelimekaniikka|
|-|-|-|
|**Kesä**|Nykyinen tavallinen vehreä ilme|Ei muutoksia (perustila)|
|**Syksy**|Oranssit/ruskaiset puut, syksyisempi nurmi, sade/sumu- ja lehtiefektit|Ajoittaiset sade-/sumujaksot (\~1–2 min kerrallaan): **−15 %** näköetäisyys (yhteisvaikutus yön kanssa)|
|**Talvi**|Luminen maa, lumiset puut, jäätynyt joki, kevyt lumisade, **lumijäljet ja taistelumerkit**|Joki jäässä: jää kestää **aina** kuinka monta joukkoa tahansa (ei murru); pyörteet eivät jäädy|
|**Kevät**|Raikas kevään vihreä, kukkia, sulanut joki, tummanruskeat **mutapaakut**|Alussa \~20 s jään sulamisvaroitus (jäälle jääneet hukkuvat sulaessa, paitsi aivan rannassa); mutapaakut hidastavat maajoukkoja **\~35 %** ja kuivuvat kesällä|

### 3.1 Syksy: ruska ja sade-/sumujaksot

* Puut vaihtuvat syksyn ruskapalettiin (oranssin, kullan ja punaruskean sävyt) ja ruohikko saa lämpimän syksyisen sävyn (pehmeä siirtymä \~8 s kausien välillä).
* Syksyn 7,5 minuutin aikana syntyy deterministisesti **2–3 sade-/sumujaksoa** (kukin \~1–2 minuuttia).
* Sade-/sumujakson aikana näköetäisyys pienenee **15 %** (`× 0.85`). Kerrotaan yön vaikutuksen kanssa (esim. yö + sumu: yksiköt `0.75 × 0.85 ≈ 63,75 %`, rakennukset `0.90 × 0.85 = 76,5 %`). Komentajan käskyalueeseen sade ei vaikuta (vain yö).
* Visuaalisesti näkyy kevyt sade/sumuhuntu elävällä alueella.

### 3.2 Talvi: jäätynyt joki

* **Jäätyminen:** Talven alkaessa kaikki `T.WATER`-ruudut, jotka **eivät** ole pyörteen (`Whirlpool`) alueella, muuttuvat jäätyneeksi maastoksi (`T.ICE`).
* **Jää ei murru:** Jää kestää aina kuinka monta maajoukkoa tahansa, joten joukot voivat kävellä talvella joen yli joukkojen määrästä riippumatta. M.O.L.E ei voi kaivautua jään alla vaan kulkee pinnalla.
* **Reitinhaku jäällä (`src/sim/path.ts`):**

  * Talvella `T.ICE` on maajoukoille tavallista kuljettavaa maata (reittikustannus 1×): joukot oikaisevat jään yli ja muodostelmapaikkoja voidaan asettaa jäälle.
  * **Sulamisvaroituksen aikana** jään reittikustannus on **3×** (`ICE_PATH_COST`), muodostelmapaikkoja ei aseteta jäälle, suora kävely ei oikaise jään yli eikä ruuhkatyöntö työnnä rannalta jäälle.
* **Kevään sulaminen:**

  * Talven päättyessä / kevään alussa tulee **\~20 sekunnin varoitus** ("Jää alkaa sulaa!", äänimerkki + loki-ilmoitus + visuaalinen sulamisilme).
  * **Ampujat väistävät rantaan (käyttäjän päätös 23.12.2026):** varoituksen aikana jäällä ampuva tai jouten seisova jousimies, velho tai muu kaukaa ampuva maajoukko menee itsestään lähimpään rantaan ja jatkaa ampumista sieltä, jos kohde on kantamalla. Tämä koskee myös paikkansa pitäviä ja rantaruudun jäällä seisovia. Jos rantaa ei ole 40 askeleen päässä, joukko jää paikalleen. Ampuja ei myöskään lähde rannalta jäälle kohteen perään: jos sen on käsketty hyökätä klikattuun kohteeseen jään takana, se odottaa jään reunalla tai kiertää sillan kautta. Muuta käskyä kulkeva jatkaa matkaansa, ja lähitaistelijat toimivat kuten ennen (`src/sim/combat.ts`, `leavesIce`, `waitsAtIce`).
  * Varoituksen päättyessä kaikki jäljellä oleva `T.ICE` sulaa `T.WATER`:ksi, ja jäälle jääneet maajoukot hukkuvat (roiske-efekti ja `iceBreak`-ääni). Rantaruudussa, jonka jokin sivu koskettaa avointa maata, joukko ei huku vaan jää kahlaamaan (`SAARISTO_JA_ILMASOTA.md`, "Laivoihin osuminen").

### 3.3 Talvi: lumijäljet ja taistelumerkit

* **Kulkujäljet lumessa:** Maajoukkojen liikkuessa talvella lumeen jää selkeä kulkupolku (jalanjäljet, kavionjäljet, katapultin pyöränjäljet).
* **Taistelumerkit lumessa:** Taistelun osumista ja kaatumisista jää lumeen merkkejä (tallattu lumi, nuolia, nokijälkiä / verijälkiä), joista näkee aiemman taistelupaikan.
* **Kesto:** Lumijäljet ja taistelumerkit pysyvät maassa **2,5 minuuttia** (3 000 askelta, haalistuen vähitellen) ja sulavat kokonaan pois kevään alkaessa.
* **Näkyvyys:** Jäljet näkyvät elävässä valossa (`b.lights`, kuten M.O.L.E:n kohoumat), joten pelaaja näkee myös vihollisen kulkureitit ja taistelupaikat saapuessaan alueelle.
* **Näkymättömät yksiköt (`cloak`, `veil` ja öinen `spy`):**

  * Jättävät **nekin** jälkiä lumeen, mutta harvennettuna: **vain 4 sekunnin välein (80 askelta) syntyy 2 jalanjälkeä** liikkumisen aikana. Tämä tarjoaa tarkkaavaiselle pelaajalle strategisen tavan havaita näkymätön joukko lumessa ilman, että se näkyy yhtä selkeästi kuin tavalliset joukot.

### 3.4 Kevät: mutapaakut

* Kevään alussa kartalle arvotaan deterministisesti **mutapaakkualueita** (`GRASS`-ruuduille, painottuen jokien läheisyyteen ja aukeille, jättäen rakennukset ja aloituspaikan keskustan rauhaan).
* Maajoukot (ei `flyingWagon`) liikkuvat muta-alueella **35 % hitaammin** (`speed × 0.65`).
* Mutapaakut erottuvat maastossa selkeinä tummanruskeina mutaläikkinä ja kuivuvat pois kesän alkaessa.

\---

## 4\. Äänitehosteet (`src/audio/`)

Lisätään proseduraaliseen Web Audio -syntetisaattoriin (`src/audio/sfx.ts`) ja ääniseuraajaan (`src/audio/world-tracker.ts`):

1. **`iceBreak`:** Terävä jään rasahtelu + syvä veden molskahdus, kun sulava jää hukuttaa joukkoja (tilaäänellä paikasta, kun näkyvissä).
2. **`iceThaw`:** Matala jään narahdus/varoitusääni kevään sulamisvaroituksen alkaessa.
3. **`dawn` \& `dusk`:** Hillityt, tunnelmalliset merkkiäänet aamunkoiton ja yön laskeutumisen hetkellä.
4. **Hyökkäysvaroitukset** (`src/audio/alarms.ts`): **`kingAttacked`**, kun kuningas ottaa vahinkoa, **`baseAttacked`** (hätäkello), kun omaan rakennukseen tai joukkoon enintään 14 ruudun päässä omasta valmiista rakennuksesta hyökätään, ja **`underAttack`** (matala, synkkä sotatorvi; käyttäjän päätös 23.12.2026), kun joukkoihin hyökätään kauempana. Muuria ja porttia ei lasketa rakennuksiksi, kun etäisyyttä mitataan.
   * Sama paikka (14 ruudun säde) varoittaa uudestaan aikaisintaan 12 s (kuningas), 20 s (rakennus) tai 30 s (joukot) päästä. Eri paikoissakin varoitusten väli on vähintään 5 s, mutta tärkeämpi kohde ohittaa molemmat rajat.
   * Ääni tulee hyökkäyksen suunnasta. Hätäkello on hiljaisempi, jos taistelu näkyy ruudulla. Musiikki ja muut äänet vaimenevat varoituksen ajaksi.
   * Sotatorvi ei soi päällekkäin muiden varoitusten kanssa: seuraava odottaa edellisen loppuun (alle sekunnin torven jälkeen). Vain kuninkaan varoitus alkaa aina heti.
5. **`enemySpotted`** ja **`buildingLost`:** lähellä näkyvä vihollinen ja tuhoutunut oma rakennus. Vihollisen näkymisestä ei soi ääntä, jos samasta paikasta soi hyökkäysvaroitus alle 5 s sitten.

\---

## 5\. Tekninen arkkitehtuuri ja muokattavat osiot

|Kerros|Tiedostot|Keskeiset muutokset|
|-|-|-|
|**Tyypit \& vakioarvot**|`src/sim/types.ts`, `src/sim/data.ts`|`T.ICE`, `Season`, `Weather`, `SnowMark`, `MudPatch`, `IceBreakView`, `MatchSetup.seasons/dayNight`, `GameView`-kentät|
|**Simulaatio**|Uusi `src/sim/climate.ts` + `world.ts`, `sim.ts`, `belief.ts`, `movement.ts`, `path.ts`, `special.ts`, `scouts.ts`, `combat.ts`, `view.ts`|Kausi- ja päivä–yö-tila, näkökertoimet, öinen vakooja, jään sulaminen, 3× jääreititys sulamisvaroituksen aikana, lumijäljet (ml. näkymättömien 2 jälkeä / 4 s), taistelumerkit, kevään mutapaakut|
|**Tekoäly**|`src/ai/`|Yön ja syksyn sumun näkökertoimet, jään huomiointi|
|**Verkkopeli**|`src/net/protocol.ts`, `src/net/codec.ts`, `src/server/`|Huoneasetukset (`seasons`, `dayNight`) ja uusien `GameView`-kenttien pakkaus/purku|
|**Piirto**|`src/render/ground.ts`, `art.ts`, `drawings.ts`, `features.ts`, `renderer.ts`, uusi `src/render/climate.ts`|Vuodenaikapaletti ja yövarjostin, jääpinta, ruska- \& lumipuut, mutaläikät, lumijäljet/taistelumerkit, sade/lumisade|
|**Käyttöliittymä \& i18n**|`src/ui/hud.ts`, `menus.ts`, `lobby.ts`, `style.css`, `src/i18n.ts`|Yläpalkin aurinko–kuu-pallo + vuodenaikanäyttö (kuvake + nimi + jäljellä oleva aika), asetusvalinnat, lokiviestit (FI \& EN)|
|**Äänet**|`src/audio/sfx.ts`, `src/audio/world-tracker.ts`, `src/audio/alarms.ts`|`iceBreak`, `iceThaw`, `dawn`, `dusk`, hyökkäysvaroitukset|
|**Testit**|Uusi `tests/climate.test.ts` + olemassa olevien testien ajo|Kattavat yksikkö- ja integraatiotestit kausille, päivä–yö-näkyvyydelle, jäälle, lumijäljille, mudalle, vakoojalle ja koodekille|




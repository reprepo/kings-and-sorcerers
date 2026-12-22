# Verkkopelin palvelimet

Nettisivulla ottelun laskee huoneen luojan selain. Muut pelaajat tulevat siihen toisen palvelimen kautta, joka vain vie viestit perille. `npm run host` (VAIHE4.md) on erillinen tapa, eikä se tarvitse näitä.

## Pelaajalle

- Huoneen luoja valitsee pelaajamäärän (2–6) ja palvelimen: Cloudflare tai Supabase. Oletus on Cloudflare.
- Yli neljälle pelaajalle suositellaan Cloudflarea, ja valinta vaihtuu siihen itsestään. Supabasen saa silti valita.
- Kaveri liittyy pelkällä koodilla: koodin ensimmäinen kirjain kertoo palvelimen (`src/net/relay-codes.ts`).
- Jos Cloudflare ei vastaa, huone luodaan Supabaseen ja luoja näkee siitä tiedon. Auki oleva huone ei vaihda palvelinta.
- Palvelimen valinta näkyy vain, kun molemmat on asetettu.

## Miten se toimii

- Luojan palvelin (`Hub`, simulaatio, tekoälyt, näkymien pakkaus) pyörii Web Workerissa: `host-link.ts` on pääsäikeen pää, `host-worker.ts` säie ja `host-socket.ts` yhteinen runko. Jos worker ei käynnisty, sama koodi ajetaan pääsäikeessä.
- `relay/` on Cloudflare Worker, jossa jokainen huone on oma Durable Object. Se ei tunne pelin viestejä (`src/net/relay-wire.ts`) eikä tallenna ottelua. Muistissa on vain luojan avain, jotta koodia ei voi kaapata.
- Jos luojan verkko katkeaa, huone odottaa ja kaikki palaavat itsestään.
- Luojan paluu: luojan selain tallentaa ottelun IndexedDB:hen (`host-save.ts`): alkuasetelman ja jokaisen simulaatioon vaikuttavan syötteen askeleineen (`server/journal.ts`). Kirjaus tallentuu joka askeleen jälkeen. Jos sivu sulkeutuu kesken ottelun, huonetta ei suljeta, ja vieraat näkevät "Odotetaan huoneen luojaa…" enintään 3 minuuttia. Kun luoja avaa sivun uudestaan samassa selaimessa ja samalla pelin versiolla, hän saa saman koodin takaisin, ottelu rakennetaan samaksi, ja vieraat palaavat itsestään. Palautus avaa viimeisen kuvan (koko tila 30 pelisekunnin välein, `sim/image.ts`) ja toistaa vain sen jälkeiset syötteet; simulaatio ja tekoälyt ovat siemenellisiä. Jos kuva puuttuu tai tulos ei täsmää, ottelu toistetaan kirjauksesta alusta. Toiston aikana kaikki näkevät edistymisen. Tarkoituksella poistuva luoja sulkee huoneen kuten ennenkin, eikä päättynyttä ottelua säilytetä. Jos luojan oma yhteys katkeaa sivun ollessa auki (verkko tai hiljaisuusvahti), tallennus jää ja vieraat odottavat samoin kuin sivun sulkeutuessa. Välittäjä pitää poissa olevan luojan huonetta `HOST_GRACE_MS` (noin 3 min 20 s).
- Luojan hiljaisuus: ottelun aikana luoja lähettää näkymän joka askeleella, joten vieras näkee "Odotetaan huoneen luojaa…" jo 3 sekunnin hiljaisuuden jälkeen, vaikka sulkemisviesti ei tulisi perille. Yhteys suljetaan ja sitä yritetään uudestaan vasta 16 sekunnin jälkeen (`client.ts`).
- Supabasella luojan sulkeutuva sivu kertoo poissaolostaan vieraille REST-rajapinnan kautta (`sendWill`, `supabase.ts`), koska workerin viimeinen viesti ei lähde luotettavasti.
- Näkymien puskuri mukautuu yhteyden epätasaisuuteen (`jitter.ts`), joten tasaisella yhteydellä viive on pieni.

| | Cloudflare | Supabase |
| --- | --- | --- |
| Ilmaisraja | 100 000 pyyntöä päivässä, saapuvista viesteistä lasketaan joka 20. | 100 viestiä sekunnissa, ylitys katkaisee yhteydet |
| Lähetys | joka askel | kootaan 100 ms |
| Sopii | 2–6 pelaajaa | 2–4 pelaajaa |

## Asetukset

Vite lukee nämä käännettäessä. GitHubissa ne ovat reposition muuttujia (Settings → Secrets and variables → Actions → Variables).

- `VITE_RELAY_URL`: välittäjän osoite, esimerkiksi `https://kings-and-sorcerers-relay.TILI.workers.dev`
- `VITE_SUPABASE_URL` ja `VITE_SUPABASE_ANON_KEY`

Puuttuva palvelin jää valikosta pois, joten peli toimii myös yhdellä.

## Välittäjän julkaisu

```
cd relay
npm install
npx wrangler login     # kerran
npm run deploy         # tulostaa osoitteen, joka menee muuttujaan VITE_RELAY_URL
```

- Sallitut sivut ovat `relay/wrangler.jsonc`-tiedoston kohdassa `ORIGINS`. Muilta tuleva yhteys saa vastauksen 403. Uusi osoite vaatii uuden julkaisun.
- Jos `src/net/relay-wire.ts` muuttuu, julkaise välittäjä ennen peliä.
- Omalla koneella: `npm run dev` kansiossa `relay`, ja pääkansiossa `VITE_RELAY_URL=http://localhost:8790 npm run dev`.

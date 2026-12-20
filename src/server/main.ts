// `npm run host`: jakaa pelin ja pitää ottelut käynnissä.
import { existsSync, readFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { createAi } from '../ai/index';
import { createMatch } from '../sim/game';
import { startHost } from './host';

const port = Number(process.env.PORT ?? 8080);
const dist = join(import.meta.dirname, '..', 'dist');

const isWsl = (): boolean => {
  try { return /microsoft/i.test(readFileSync('/proc/version', 'utf8')); } catch { return false; }
};
const addresses = (): string[] => Object.values(networkInterfaces()).flatMap((list) => (list ?? []).filter((a) => a.family === 'IPv4' && !a.internal).map((a) => a.address));

async function main(): Promise<void> {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT-muuttujan pitää olla luku väliltä 1–65535.');
  if (!existsSync(join(dist, 'index.html'))) throw new Error('Peliä ei ole rakennettu. Käynnistä komennolla: npm run host');
  await startHost({
    port, dist, createMatch, modes: ['duel', 'teams', 'ffa'],
    createAi: (game, level, seed, shift) => { const ai = createAi({ seed, level, shift }); return { think: () => ai.step(game) }; },
  });
  const ips = addresses();
  console.log(`\nKings and Sorcerers on käynnissä.\n\n  Tällä koneella:  http://localhost:${port}`);
  if (!isWsl()) {
    for (const ip of ips) console.log(`  Kaverille:       http://${ip}:${port}`);
    console.log('\nKaverin pitää olla samassa verkossa. Jos sivu ei aukea hänelle, salli portti tämän koneen palomuurissa.');
  } else {
    console.log(`
Palvelin toimii WSL:ssä, joten kaveri ei välttämättä pääse siihen suoraan.
Avaa Windowsissa PowerShell järjestelmänvalvojana ja aja nämä kaksi komentoa:

  netsh interface portproxy add v4tov4 listenport=${port} listenaddress=0.0.0.0 connectport=${port} connectaddress=${ips[0] ?? '<WSL:n osoite>'}
  New-NetFirewallRule -DisplayName "Kings and Sorcerers" -Direction Inbound -Action Allow -Protocol TCP -LocalPort ${port} -Profile Private

Katso sitten Windowsin osoite komennolla ipconfig (kohta IPv4) ja anna kaverille http://<osoite>:${port}.
WSL:n osoite voi vaihtua, kun kone käynnistetään uudestaan. Aja silloin ensimmäinen komento uudestaan.
Kun et enää pelaa, poista välitys:
  netsh interface portproxy delete v4tov4 listenport=${port} listenaddress=0.0.0.0`);
  }
  console.log('\nLopeta palvelin näppäimillä Ctrl+C.\n');
}

main().catch((e: NodeJS.ErrnoException) => {
  console.error(e.code === 'EADDRINUSE' ? `Portti ${port} on jo käytössä. Valitse toinen: PORT=8090 npm run host` : e.message);
  process.exit(1);
});

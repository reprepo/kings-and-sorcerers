/// <reference types="vitest/config" />
import { configDefaults } from 'vitest/config';
import { defineConfig } from 'vite';

export default defineConfig({
  // Pelin versio: luojan tallentama ottelu palautetaan vain samalla koodilla (src/net/host-save.ts).
  define: { __PELI_VERSIO__: JSON.stringify(process.env.GITHUB_SHA ?? String(Date.now())) },
  // Kehityspalvelin välittää verkkopelin yhteyden palvelimelle, jonka `npm run host` käynnistää.
  server: { proxy: { '/ws': { target: 'ws://localhost:8080', ws: true } } },
  test: {
    testTimeout: 30_000, // rinnakkainen kuorma moninkertaistaa kestot; oletus 5 s katkaisi terveitäkin testejä
    // Suorituskykytestit ajetaan vasta muiden jälkeen ja yksi tiedosto kerrallaan, ettei rinnakkainen kuorma vääristä mittauksia.
    projects: [
      { extends: true, test: { name: 'perus', include: ['tests/**/*.test.ts'], exclude: [...configDefaults.exclude, 'tests/speed.test.ts'], sequence: { groupOrder: 0 } } },
      { extends: true, test: { name: 'nopeus', include: ['tests/speed.test.ts'], fileParallelism: false, sequence: { groupOrder: 1 } } },
    ],
  },
});

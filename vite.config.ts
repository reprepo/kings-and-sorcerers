/// <reference types="vitest/config" />
import { configDefaults } from 'vitest/config';
import { defineConfig } from 'vite';

export default defineConfig({
  // Kehityspalvelin välittää verkkopelin yhteyden palvelimelle, jonka `npm run host` käynnistää.
  server: { proxy: { '/ws': { target: 'ws://localhost:8080', ws: true } } },
  test: {
    // Suorituskykytestit ajetaan vasta muiden jälkeen ja yksi tiedosto kerrallaan, ettei rinnakkainen kuorma vääristä mittauksia.
    projects: [
      { extends: true, test: { name: 'perus', include: ['tests/**/*.test.ts'], exclude: [...configDefaults.exclude, 'tests/speed.test.ts'], sequence: { groupOrder: 0 } } },
      { extends: true, test: { name: 'nopeus', include: ['tests/speed.test.ts'], fileParallelism: false, sequence: { groupOrder: 1 } } },
    ],
  },
});

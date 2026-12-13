import { defineConfig } from 'vite';

export default defineConfig({
  // Kehityspalvelin välittää verkkopelin yhteyden palvelimelle, jonka `npm run host` käynnistää.
  server: { proxy: { '/ws': { target: 'ws://localhost:8080', ws: true } } },
});

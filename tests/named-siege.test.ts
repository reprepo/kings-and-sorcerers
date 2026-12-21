// Klikattu rakennus (targetId): piirittäjät vastaavat puolustajille ja palaavat sitten rakennukseen.
// Tekoäly antaa piirityksessä rakennuksen tunnuksen (src/ai/war.ts), ja ilman vastaamista puolustajat tappoivat piirittäjät.
import { expect, it } from 'vitest';
import type { Vec } from '../src/sim/types';
import type { Unit } from '../src/sim/world';
import { arena, type Arena } from './arena';

function tell(a: Arena, us: Unit[], spec: object): void {
  const chief = a.me.king, at = { x: chief.x, y: chief.y };
  chief.x = us[0].x; chief.y = us[0].y - 3;
  a.run(1);
  a.command({ unitIds: us.map((u) => u.id), ...spec });
  chief.x = at.x; chief.y = at.y;
}

function fight(named: boolean): { ourHits: number; foesLeft: number; oursLeft: number; standing: boolean } {
  const a = arena();
  const us = [0, 1, 2, 3].map((i) => a.put(0, 'swordsman', 40.5, 38.5 + i * 1.5));
  const farm = a.raise('barracks', 47, 39, 1);
  const at: Vec = { x: farm.x + 1, y: farm.y + 1 };
  tell(a, us, { kind: 'attack', points: [at], ...(named ? { targetId: farm.id } : {}) });
  a.until(() => us.some((u) => u.siege === farm.id), 400);
  // Puolustajat tulevat lyömään piirittäjiä.
  const foes = [0, 1, 2, 3].map((i) => a.put(1, 'swordsman', 52.5, 38.5 + i * 1.5));
  let ourHits = 0;
  a.run(40 * 20, () => { for (const f of foes) if (!f.dead && f.attackedAt === a.w.tick) ourHits++; });
  return { ourHits, foesLeft: foes.filter((f) => !f.dead).length, oursLeft: us.filter((u) => !u.dead).length, standing: farm.hp > 0 };
}

it('rakennusta piirittävät lyövät takaisin, kun puolustajat hyökkäävät heidän kimppuunsa', () => {
  const plain = fight(false), named = fight(true);
  expect(plain.ourHits).toBeGreaterThan(0); // ilman tunnusta piirittäjät kääntyvät puolustajia vastaan (havaittu 36 osumaa)
  expect(named.standing).toBe(true);
  expect(named.ourHits).toBeGreaterThan(0); // bugi: tunnuksella piirittäjät eivät lyö puolustajia kertaakaan (havaittu 0), ja kaikki kuolevat
});

it('puolustajan kaaduttua piirittäjät palaavat klikattuun rakennukseen', () => {
  const a = arena();
  const us = [0, 1, 2, 3].map((i) => a.put(0, 'swordsman', 40.5, 38.5 + i * 1.5));
  const farm = a.raise('barracks', 47, 39, 1);
  tell(a, us, { kind: 'attack', points: [{ x: farm.x + 1, y: farm.y + 1 }], targetId: farm.id });
  a.until(() => us.some((u) => u.siege === farm.id), 400);
  const foe = a.put(1, 'swordsman', 51.5, 40.5);
  a.until(() => foe.dead, 60 * 20);
  expect(foe.dead).toBe(true);
  a.run(10 * 20);
  expect(us.filter((u) => !u.dead && u.siege === farm.id).length).toBeGreaterThan(0);
});

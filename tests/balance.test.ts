import { describe, expect, it } from 'vitest';
import { arena } from './arena';
import { playBot, SENSIBLE, sensibleWins } from './bot';

describe('tasapaino', () => {
  it('Brute: järkevä rakennusjärjestys kestää hyökkäykset ja voittaa noin 10-20 minuutissa', () => sensibleWins('brute'), 600_000);

  it('ilman sotilaita tukikohta ei kestä', () => {
    for (let i = 0; i < 3; i++) {
      const g = playBot(`laiska${i}`, { ...SENSIBLE, soldiers: 0, attack: false }, 25);
      expect(g.result).toBe('lost');
      expect(g.minutes).toBeGreaterThan(7);
    }
  }, 300_000);

  it('aloittelija selviää ensimmäisestä hyökkäyksestä: kuningas ja kaksi miekkamiestä', () => {
    for (let k = 0; k < 4; k++) {
      const a = arena();
      a.put(0, 'swordsman', 18.5, 18.5); a.put(0, 'swordsman', 19.5, 18.5);
      a.s.scripts[0].waves.nextAt = 1 + k * 9;
      a.run(a.s.scripts[0].waves.nextAt);
      a.s.scripts[0].waves.nextAt = Infinity;
      a.until(() => !a.w.units.some((u) => u.team === 1 && u.kind !== 'commander'), 3000);
      expect(a.result).toBeNull();
      expect(a.me.king.hp).toBeGreaterThan(250);
      expect(a.w.buildings[0].hp).toBe(1500);
    }
  });
});

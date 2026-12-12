import { describe, it } from 'vitest';
import { sensibleWins } from './bot';

describe('tasapaino', () => {
  it('Noble: järkevä rakennusjärjestys kestää hyökkäykset ja voittaa noin 10-20 minuutissa', () => sensibleWins('noble'), 120_000);
});

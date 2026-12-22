// Liittolaisen ja vihollisen työ näkyy: työ, kantamus ja kannen miehistö kulkevat näkymässä ja verkon yli.
import { describe, expect, it } from 'vitest';
import { ViewDecoder, ViewEncoder } from '../src/net/codec';
import { linkAllies, observeOwn, seeWorld } from '../src/sim/belief';
import { castNow } from '../src/sim/magic';
import { createScenario } from '../src/sim/scenario';
import { stepScenario } from '../src/sim/sim';
import { idx, type MatchSetup } from '../src/sim/types';
import { buildView } from '../src/sim/view';
import { addUnit } from '../src/sim/world';

const setup: MatchSetup = {
  seed: 'tiimin-tyot-1',
  players: [
    { faction: 'brute', team: 0, control: 'seat' },
    { faction: 'noble', team: 0, control: 'seat' },
    { faction: 'brute', team: 1, control: 'seat' },
    { faction: 'noble', team: 1, control: 'seat' },
  ],
};

describe('muiden joukkojen työ näkymässä', () => {
  it('liittolaisen ja vihollisen työläisen työ ja kantamus sekä liittolaisen liike säilyvät koodekin läpi', () => {
    const s = createScenario(setup);
    const w = s.world, p0 = w.players[0]!, b0 = p0.belief!;
    stepScenario(s);
    const mate = addUnit(w, 1, 'worker', { x: w.players[1]!.base.x + 2, y: w.players[1]!.base.y });
    const foe = addUnit(w, 2, 'worker', { x: p0.king.x + 1.5, y: p0.king.y });
    mate.gather = { kind: 'wood', tile: idx(Math.floor(mate.x), Math.floor(mate.y)) };
    mate.carrying = 'wood';
    mate.px = mate.x - 0.05; // liikkui juuri
    foe.gather = { kind: 'gold', tile: idx(Math.floor(foe.x), Math.floor(foe.y)) };
    for (const p of w.players) observeOwn(w, p.belief!);
    linkAllies(w);
    seeWorld(w, b0);
    const v = buildView(w, b0);
    const a = v.allyUnits.find((u) => u.id === mate.id)!, e = v.enemies.find((u) => u.id === foe.id)!;
    expect(a).toMatchObject({ job: 'wood', carrying: 'wood' });
    expect(a.x - a.px).toBeCloseTo(0.05);
    expect(e).toMatchObject({ job: 'gold' });
    expect(e.carrying).toBeUndefined();

    const back = new ViewDecoder().decode(new ViewEncoder().encode(v));
    expect(back.allyUnits.find((u) => u.id === mate.id)).toEqual(a);
    expect(back.enemies.find((u) => u.id === foe.id)).toEqual(e);
  });

  it('hallittu työläinen näyttää liittolaiselle yhä samaa työtä kuin omistajalleen', () => {
    const s = createScenario(setup);
    const w = s.world, b0 = w.players[0]!.belief!;
    stepScenario(s);
    const mate = addUnit(w, 1, 'worker', { x: w.players[1]!.base.x + 2, y: w.players[1]!.base.y });
    mate.gather = { kind: 'wood', tile: idx(Math.floor(mate.x), Math.floor(mate.y)) };
    const see = () => { for (const p of w.players) observeOwn(w, p.belief!); linkAllies(w); seeWorld(w, b0); return buildView(w, b0).allyUnits.find((u) => u.id === mate.id)!; };
    expect(see().job).toBe('wood');
    const z = addUnit(w, 2, 'sorcerer', { x: mate.x + 1.5, y: mate.y });
    z.mana = 100;
    castNow(w, z, mate, 'mindControl');
    expect(mate.thrall).not.toBeNull();
    expect(see().job).toBe('wood');
  });

  it('kaappaajan nostama kilpimuuri ei näy omistajan liittolaiselle', () => {
    const s = createScenario(setup);
    const w = s.world, b0 = w.players[0]!.belief!;
    stepScenario(s);
    const mate = addUnit(w, 1, 'shieldBearer', { x: w.players[1]!.base.x + 2, y: w.players[1]!.base.y });
    const z = addUnit(w, 2, 'sorcerer', { x: mate.x + 1.5, y: mate.y });
    z.mana = 100;
    castNow(w, z, mate, 'mindControl');
    expect(mate.thrall).not.toBeNull();
    mate.shieldWall = true;
    for (const p of w.players) observeOwn(w, p.belief!);
    linkAllies(w);
    seeWorld(w, b0);
    expect(buildView(w, b0).allyUnits.find((u) => u.id === mate.id)!.shieldWall).toBeUndefined();
  });
});

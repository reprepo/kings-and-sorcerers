// Velhon oppilaan ylennys velhoksi: nappi magical sanctumin ja oppilaan paneelissa. Säännöt ovat simulaation promote.ts:ssä.
import { getLang, tr } from '../i18n';
import { PROMOTION, canPromoteIn } from '../sim/data';
import type { BuildingView, GameView, OwnView, TutorialPermissions, Vec } from '../sim/types';
import { button, h, setAttr, setText, show } from './dom';
import { footprintCenter, shortage, type Shortage } from './economy';
import { PROMOTE_KEY } from './hotkeys';

type Scene = Pick<GameView, 'own' | 'buildings' | 'routes' | 'resources'>;

/** Valmis sanctum, joka on lähimpänä paikkaa. */
export function nearestSanctum(v: Pick<Scene, 'buildings'>, to: Vec): BuildingView | null {
  const d = (b: BuildingView): number => { const c = footprintCenter(b); return Math.hypot(c.x - to.x, c.y - to.y); };
  return v.buildings.filter((b) => b.kind === 'manaFountain' && b.progress >= 1).sort((a, b) => d(a) - d(b) || a.id - b.id)[0] ?? null;
}
/** Omat oppilaat, joille ylennyksen voi käskeä: ei jo sisällä, matkalla sinne tai menetetyt. */
export const pupilsOf = (v: Pick<Scene, 'own' | 'routes'>): OwnView[] => v.own.filter((u) =>
  u.kind === 'apprentice' && !u.thrall && !u.aboard && u.promoting === undefined && !u.lost && !v.routes.some((r) => r.unitIds.includes(u.id) && r.stops.some((s) => s.kind === 'promote')));
/** Oppilas, jonka sanctumin nappi kutsuu: yhteydessä olevat ensin, sitten lähin. */
export function nextPupil(v: Pick<Scene, 'own' | 'routes'>, b: BuildingView): OwnView | null {
  const c = footprintCenter(b), d = (u: OwnView): number => Math.hypot(u.x - c.x, u.y - c.y);
  return pupilsOf(v).sort((x, y) => Number(y.live) - Number(x.live) || d(x) - d(y) || x.id - y.id)[0] ?? null;
}
export const promoteShortage = (v: Pick<Scene, 'resources'>): Shortage | null => shortage(v.resources, { ...PROMOTION.cost, food: PROMOTION.food });

const costLine = (): string => (getLang() === 'fi'
  ? `${PROMOTION.cost.gold} kultaa, ${PROMOTION.cost.wood} puuta, ${PROMOTION.food} ruoka, ${PROMOTION.seconds} s`
  : `${PROMOTION.cost.gold} gold, ${PROMOTION.cost.wood} wood, ${PROMOTION.food} food, ${PROMOTION.seconds} s`);

/** Ylennysnappi. Sanctumin paneelissa (key = P) se kutsuu lähimmän oppilaan, oppilaan paneelissa se koskee valittuja. */
export class PromoteBox {
  readonly el: HTMLElement;
  private btn: HTMLButtonElement;
  private note = h('p', { class: 'tila' });
  constructor(act: () => void, private inSanctum: boolean) {
    this.btn = button(tr('Promote to sorcerer', 'Ylennä velhoksi'), act, {
      ...(inSanctum ? { key: PROMOTE_KEY } : {}),
      help: tr('An apprentice walks to the magical sanctum and becomes a sorcerer inside it, safe from harm. Its mana is kept.',
        'Oppilas kävelee taian pyhäkölle ja muuttuu sen sisällä turvassa velhoksi. Mana säilyy.'),
    });
    this.el = h('div', { class: 'ylennys', hidden: true }, h('div', { class: 'kaskyt' }, h('div', {}, this.btn)), this.note);
  }
  /** units = valitut joukot oppilaan paneelissa, building = valittu sanctum. */
  update(v: Scene | null, units: readonly OwnView[], building: BuildingView | null, tutorial: TutorialPermissions | null): void {
    const pupils = v ? pupilsOf(v) : [];
    const mine = this.inSanctum ? pupils : pupils.filter((u) => units.some((x) => x.id === u.id));
    const inside = v && building ? v.own.filter((u) => u.aboard === building.id && u.promoting !== undefined) : [];
    const open = v !== null && (!tutorial || canPromoteIn(tutorial))
      && (this.inSanctum ? building !== null && building.kind === 'manaFountain' && building.progress >= 1 && (pupils.length > 0 || inside.length > 0)
        : mine.length > 0 && v.buildings.some((b) => b.kind === 'manaFountain' && b.progress >= 1));
    show(this.el, open);
    if (!open) return;
    const lack = promoteShortage(v!);
    setAttr(this.btn, 'aria-disabled', String(!mine.length || lack !== null));
    const part = inside.map((u) => `${Math.floor(u.promoting! * 100)} %`).join(', ');
    setText(this.note, (part ? `${tr('Promoting', 'Ylennetään')}: ${part}. ` : '') + (lack ? `${lack.text} (${costLine()}).` : `${costLine()}.`));
  }
}

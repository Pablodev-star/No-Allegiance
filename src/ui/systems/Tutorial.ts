import { h } from '../core/dom';
import { actionKey } from '../components';
import { icon } from '../components/icons';
import { TUTORIALS, type TutorialDef } from '@/data/tutorials';
import { GAME_ACTIONS, type GameAction } from '@/core/actions';
import type { App } from '@/App';
import type { GameSession } from '@/world/GameSession';

/** Turns "{interact}" tokens into live keycaps. */
export function renderTutorialText(text: string): HTMLElement {
  const out = h('span');
  const parts = text.split(/(\{[a-zA-Z]+\})/g);
  for (const p of parts) {
    const m = /^\{([a-zA-Z]+)\}$/.exec(p);
    if (m && (GAME_ACTIONS as readonly string[]).includes(m[1])) out.append(actionKey(m[1] as GameAction));
    else if (p) out.append(document.createTextNode(p));
  }
  return out;
}

/**
 * Interactive, event-driven tutorial. Each step waits for the player to
 * actually perform the action (moving, sprinting, opening the map...), then
 * celebrates and moves on. Progress is stored in the save.
 */
export class TutorialManager {
  private box: HTMLElement;
  private session: GameSession | null = null;
  private current: TutorialDef | null = null;
  private timer = 0;
  private unsub: (() => void) | null = null;
  private highlighted: Element | null = null;
  private pending: ReturnType<typeof setTimeout> | null = null;
  /** Actions the player already performed before their tutorial step came up. */
  private seen = new Set<string>();
  private seenOffs: (() => void)[] = [];

  constructor(private app: App) {
    this.box = h('div.tutorial', { attrs: { role: 'status' } });
    app.layers.hud.append(this.box);
    app.settings.events.on('changed', (e) => {
      if (e.category === 'gameplay' && e.key === 'tutorials') {
        if (!app.settings.gameplay.tutorials) this.hide();
        else if (this.session && !this.current) this.next();
      }
    });
  }

  start(session: GameSession): void {
    this.stop();
    this.session = session;
    // Saves from before the opening was expanded: don't send a returning
    // player back to "find Dez", and don't repeat steps they've plainly done.
    const d = session.data;
    if (d.missions.completed.includes('p1') && !d.tutorialsDone.includes('goal')) d.tutorialsDone.push('goal');
    for (const t of TUTORIALS) this.seenOffs.push(this.app.bus.on(t.completeOn, () => this.seen.add(t.completeOn)));
    this.pending = setTimeout(() => this.next(), 2400);
  }

  stop(): void {
    if (this.pending) clearTimeout(this.pending);
    this.pending = null;
    this.unsub?.();
    this.unsub = null;
    this.seenOffs.forEach((f) => f());
    this.seenOffs = [];
    this.seen.clear();
    this.current = null;
    this.session = null;
    this.hide();
  }

  get active(): TutorialDef | null {
    return this.current;
  }

  /** Completed tutorials, in order (for the Journal's help library). */
  completed(): TutorialDef[] {
    const done = this.session?.data.tutorialsDone ?? [];
    return TUTORIALS.filter((t) => done.includes(t.id));
  }

  private next(): void {
    const s = this.session;
    if (!s || !this.app.settings.gameplay.tutorials) return;
    const step = TUTORIALS.find((t) => !s.data.tutorialsDone.includes(t.id));
    if (!step) {
      this.hide();
      return;
    }
    this.current = step;
    this.timer = step.timeout ?? 0;
    this.unsub?.();
    this.unsub = this.app.bus.on(step.completeOn, () => this.complete());
    const idx = TUTORIALS.indexOf(step);
    const bar = h('span.tutorial__bar');
    if (step.timeout) bar.style.animationDuration = `${step.timeout}s`;
    this.box.replaceChildren(
      h(
        'div.tutorial__head',
        null,
        icon('info'),
        h('span.tutorial__title', { text: step.title }),
        h('span.tutorial__count', { text: `${idx + 1}/${TUTORIALS.length}` }),
      ),
      h('div.tutorial__body', null, renderTutorialText(step.body)),
      h('div.tutorial__progress', { class: { 'is-timed': !!step.timeout } }, bar),
    );
    this.box.classList.remove('is-done');
    this.box.classList.add('is-on');
    this.setHighlight(step.highlight);
    this.app.audio.play('tutorial');
    // Already done it? Acknowledge it quickly instead of waiting.
    if (this.seen.has(step.completeOn)) this.pending = setTimeout(() => this.complete(), 2200);
  }

  private setHighlight(sel?: string): void {
    this.highlighted?.classList.remove('is-spotlit');
    this.highlighted = sel ? document.querySelector(sel) : null;
    this.highlighted?.classList.add('is-spotlit');
  }

  private complete(): void {
    const s = this.session;
    const step = this.current;
    if (!s || !step) return;
    this.unsub?.();
    this.unsub = null;
    s.data.tutorialsDone.push(step.id);
    this.current = null;
    this.setHighlight();
    this.box.classList.add('is-done');
    this.app.audio.play('success', { volume: 0.6 });
    this.pending = setTimeout(() => {
      this.box.classList.remove('is-on');
      this.pending = setTimeout(() => this.next(), 1200);
    }, 900);
  }

  update(dt: number): void {
    if (this.current?.timeout && !this.app.screens.pausesGame) {
      this.timer -= dt;
      if (this.timer <= 0) this.complete();
    }
  }

  private hide(): void {
    this.box.classList.remove('is-on');
    this.setHighlight();
  }

  setVisible(v: boolean): void {
    this.box.classList.toggle('is-suppressed', !v);
  }
}

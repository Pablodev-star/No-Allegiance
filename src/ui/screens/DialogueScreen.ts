import { h } from '../core/dom';
import { Screen } from '../core/Screen';
import { focusable } from '../core/Focus';
import { hintBar, keycap } from '../components';
import { drawPortrait } from '@/render/CharacterModel';
import { SPEAKERS, fillTokens, type DialogueDef, type DialogueLine } from '@/data/dialogues';
import { defaultAppearance, type Appearance } from '@/data/appearance';
import type { InputPress } from '@/core/Input';

const SPEEDS = { slow: 28, normal: 55, fast: 110, instant: 100000 } as const;

/**
 * Conversation UI: letterbox bars, speaker portrait, typewriter text with
 * per-speaker voice blips, branching choices and a log of emitted events.
 */
export class DialogueScreen extends Screen {
  muffles = false;
  private lineId: string | null;
  private line: DialogueLine | null = null;
  private text = '';
  private shown = 0;
  private blip = 0;
  private emits: string[] = [];
  private nameEl = h('div.dialogue__name');
  private textEl = h('div.dialogue__text');
  private choicesEl = h('div.dialogue__choices');
  private portraitEl = h('div.dialogue__portrait');
  private moreEl = h('div.dialogue__more', null, keycap('▼'));
  private box!: HTMLElement;
  private choosing = false;

  constructor(
    private def: DialogueDef,
    private player: Appearance,
    private onDone: (emits: string[]) => void,
  ) {
    super('screen--dialogue');
    this.lineId = def.start;
    this.transition = 'none';
  }

  protected build(): void {
    this.box = h(
      'div.dialogue',
      null,
      this.portraitEl,
      h('div.dialogue__body', null, this.nameEl, this.textEl, this.choicesEl, this.moreEl),
    );
    this.box.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('.dialogue__choice')) return;
      this.advance();
    });
    this.root.append(
      h('div.letterbox.letterbox--top'),
      h('div.letterbox.letterbox--bottom'),
      this.box,
      hintBar(
        [
          ['uiConfirm', 'Continue', () => this.advance()],
          ['uiBack', 'Skip', () => this.skipAll()],
        ],
        'dialogue__hints',
      ),
    );
    this.show(this.lineId!);
  }

  private show(id: string): void {
    const line = this.def.lines[id];
    if (!line) return this.finish();
    this.lineId = id;
    this.line = line;
    if (line.emit) this.emits.push(line.emit);
    const sp = SPEAKERS[line.speaker];
    const a = sp?.appearance ? { ...defaultAppearance(), ...sp.appearance } : null;
    this.nameEl.textContent = sp?.name ?? line.speaker;
    this.nameEl.style.setProperty('--speaker', sp?.color ?? 'var(--accent)');
    this.box.style.setProperty('--speaker', sp?.color ?? 'var(--accent)');
    if (a && this.portraitEl.dataset.speaker !== line.speaker) {
      const c = drawPortrait(a, 48, '#1f1b3a');
      c.className = 'dialogue__portrait-img';
      this.portraitEl.replaceChildren(c);
      this.portraitEl.dataset.speaker = line.speaker;
      this.portraitEl.classList.remove('is-in');
      void this.portraitEl.offsetWidth;
      this.portraitEl.classList.add('is-in');
    }
    this.portraitEl.classList.toggle('is-hidden', !a);
    this.text = fillTokens(line.text, this.player);
    this.shown = 0;
    this.textEl.textContent = '';
    this.choicesEl.replaceChildren();
    this.choosing = false;
    this.moreEl.classList.remove('is-on');
  }

  private get typing(): boolean {
    return this.shown < this.text.length;
  }

  private complete(): void {
    this.shown = this.text.length;
    this.textEl.textContent = this.text;
    this.onTyped();
  }

  private onTyped(): void {
    const line = this.line!;
    if (line.choices && !this.choosing) {
      this.choosing = true;
      this.choicesEl.replaceChildren(
        ...line.choices.map((c, i) => {
          const b = h(
            'button.dialogue__choice',
            { attrs: { type: 'button', 'data-autofocus': i === 0 }, data: { tone: c.tone ?? 'calm' } },
            h('span.dialogue__choice-n', { text: String(i + 1) }),
            h('span', { text: fillTokens(c.text, this.player) }),
          );
          focusable(b);
          b.addEventListener('click', () => {
            this.app.audio.play('select');
            if (c.emit) this.emits.push(c.emit);
            if (c.next) this.show(c.next);
            else this.finish();
          });
          return b;
        }),
      );
      this.focus.focusFirst();
    } else if (!line.choices) this.moreEl.classList.add('is-on');
  }

  private advance(): void {
    if (this.choosing) return;
    if (this.typing) {
      this.complete();
      return;
    }
    const next = this.line?.next;
    this.app.audio.play('tab');
    if (next) this.show(next);
    else this.finish();
  }

  /** Back skips to the next choice (never past one — choices matter). */
  private skipAll(): void {
    if (this.choosing) return;
    let guard = 0;
    while (this.line && !this.line.choices && this.line.next && guard++ < 50) this.show(this.line.next);
    this.complete();
  }

  private finish(): void {
    if (!this.manager.stack.includes(this)) return;
    this.root.classList.add('is-closing');
    this.manager.pop('fade');
    this.onDone(this.emits);
  }

  override update(dt: number): void {
    if (!this.line || !this.typing) return;
    const speed = SPEEDS[this.app.settings.accessibility.textSpeed as keyof typeof SPEEDS] ?? SPEEDS.normal;
    const before = Math.floor(this.shown);
    this.shown = Math.min(this.text.length, this.shown + dt * speed);
    const now = Math.floor(this.shown);
    if (now !== before) {
      this.textEl.textContent = this.text.slice(0, now);
      this.blip -= now - before;
      if (this.blip <= 0 && /\w/.test(this.text[now - 1] ?? '')) {
        this.blip = 3;
        const sp = SPEAKERS[this.line.speaker];
        this.app.audio.play('type', { pitch: (sp?.pitch ?? 1) * (0.92 + Math.random() * 0.16), volume: 0.5 });
      }
    }
    if (!this.typing) this.onTyped();
  }

  override handle(p: InputPress): boolean {
    if (p.repeat && p.ui === 'uiConfirm') return true;
    if (this.choosing) {
      const n = Number(p.code.replace(/^(Digit|Numpad)/, ''));
      if (p.code.match(/^(Digit|Numpad)[1-9]$/) && this.line?.choices?.[n - 1]) {
        (this.choicesEl.children[n - 1] as HTMLElement).click();
        return true;
      }
      if (p.ui === 'uiBack') return true;
      // The interact key confirms too, so players can talk with E throughout.
      if (p.ui !== 'uiConfirm' && p.game.includes('interact') && !p.repeat) {
        this.focus.activate();
        return true;
      }
      return super.handle(p);
    }
    if (p.ui === 'uiConfirm' || p.game.includes('interact') || p.game.includes('skip')) {
      this.advance();
      return true;
    }
    if (p.ui === 'uiBack') {
      this.skipAll();
      return true;
    }
    return true;
  }

  override onBack(): void {}
}

import { h } from '../core/dom';
import { Screen } from '../core/Screen';
import { focusable } from '../core/Focus';
import { actionRow, hintBar, selectorRow, sliderRow, tabs, toggleRow, type TabsApi } from '../components';
import { icon } from '../components/icons';
import { ConfirmScreen } from './ConfirmScreen';
import { ACTION_GROUPS, ACTION_LABELS, DEFAULT_BINDINGS, GAME_ACTIONS, REQUIRED_ACTIONS, keyLabel, type GameAction } from '@/core/actions';
import type { SettingsCategory, SettingsData } from '@/core/Settings';
import type { InputPress } from '@/core/Input';

const TABS: { label: string; icon: string; cat: SettingsCategory }[] = [
  { label: 'Graphics', icon: 'eye', cat: 'graphics' },
  { label: 'Controls', icon: 'keyboard', cat: 'controls' },
  { label: 'Audio', icon: 'speaker', cat: 'audio' },
  { label: 'Access', icon: 'person', cat: 'accessibility' },
  { label: 'Gameplay', icon: 'controller', cat: 'gameplay' },
];

type Opt<T> = { value: T; label: string }[];
const pct = (v: number) => `${Math.round(v * 100)}%`;

/**
 * Data-driven settings with live preview: every change applies instantly
 * (pixel density, outlines, colour-blind filters, UI scale...) and persists.
 */
export class SettingsScreen extends Screen {
  private tabs!: TabsApi;
  private list = h('div.settings__list.scroll');
  private desc = h('div.description-box.settings__desc');
  private capture: HTMLElement | null = null;

  constructor(private startTab = 0) {
    super('screen--settings');
    this.transition = 'slide';
  }

  protected build(): void {
    this.tabs = tabs(
      TABS.map(({ label, icon }) => ({ label, icon })),
      (i) => this.render(i),
      this.startTab,
    );
    this.root.append(
      h('div.settings__scrim'),
      h(
        'div.settings.panel.panel--glass',
        null,
        h('div.settings__head', null, h('div.eyebrow', { text: 'Options' }), h('h2.settings__title', null, icon('gear'), 'Settings')),
        this.tabs.el,
        this.list,
        this.desc,
        hintBar([
          ['uiLeft', 'Adjust'],
          ['uiTabPrev', 'Tabs'],
          ['uiAlt', 'Reset tab', () => this.resetTab()],
          ['uiBack', 'Back', () => this.onBack()],
        ]),
      ),
      h('div.settings__preview', null, h('span.settings__preview-label', null, icon('eye'), 'Live preview')),
    );
    this.focus.onMove = (el) => {
      this.app.audio.play('hover');
      this.describe(el);
    };
    this.render(this.startTab);
  }

  private describe(el: HTMLElement | null): void {
    this.desc.textContent = el?.dataset.description ?? 'Changes are applied and saved immediately.';
  }

  private sel<C extends SettingsCategory, K extends keyof SettingsData[C] & string>(cat: C, key: K, label: string, options: Opt<SettingsData[C][K]>, description: string): HTMLElement {
    const s = this.app.settings;
    return selectorRow({ label, options, value: s.get(cat, key), description, onChange: (v) => s.set(cat, key, v) });
  }

  private tog<C extends SettingsCategory, K extends keyof SettingsData[C] & string>(cat: C, key: K, label: string, description: string): HTMLElement {
    const s = this.app.settings;
    return toggleRow({ label, value: s.get(cat, key) as boolean, description, onChange: (v) => s.set(cat, key, v as SettingsData[C][K]) });
  }

  private sld<C extends SettingsCategory, K extends keyof SettingsData[C] & string>(
    cat: C,
    key: K,
    label: string,
    min: number,
    max: number,
    step: number,
    description: string,
    format: (v: number) => string = pct,
    after?: () => void,
  ): HTMLElement {
    const s = this.app.settings;
    return sliderRow({ label, value: s.get(cat, key) as number, min, max, step, format, description, onChange: (v) => {
      s.set(cat, key, v as SettingsData[C][K]);
      after?.();
    } });
  }

  private section(t: string): HTMLElement {
    return h('div.settings__section', { text: t });
  }

  private render(i: number): void {
    const rows: HTMLElement[] = [];
    const a = this.app.audio;
    switch (TABS[i].cat) {
      case 'graphics':
        rows.push(
          this.section('Pixel Art'),
          this.sel('graphics', 'pixelDensity', 'Pixel density', [
            { value: 'chunky', label: 'Chunky' },
            { value: 'classic', label: 'Classic' },
            { value: 'fine', label: 'Fine' },
            { value: 'ultra', label: 'Ultra' },
          ], 'How many pixels make up the world. Classic is the intended look; Chunky is the fastest. The camera snaps to whole pixels at every density, so nothing shimmers.'),
          this.sel('graphics', 'outlines', 'Outlines', [
            { value: 'off', label: 'Off' },
            { value: 'silhouette', label: 'Silhouette' },
            { value: 'full', label: 'Full' },
          ], 'Pixel outlines around objects (silhouette) and highlights on edges and creases (full).'),
          this.tog('graphics', 'dithering', 'Dithering', 'Ordered dithering on gradients — the classic 16-bit look. Locked to the world so it never crawls.'),
          this.section('Lighting'),
          this.sel('graphics', 'shadows', 'Shadows', [
            { value: 'off', label: 'Off' },
            { value: 'low', label: 'Low' },
            { value: 'high', label: 'High' },
          ], 'Shadow map resolution. Shadows are snapped to their texel grid to stay stable.'),
          this.tog('graphics', 'bloom', 'Bloom', 'Stepped glow around neon, lamps and the sun.'),
          this.tog('graphics', 'colorGrading', 'Colour grading', 'Time-of-day and weather colour grading.'),
          this.sld('graphics', 'brightness', 'Brightness', 0.7, 1.3, 0.05, 'Overall image brightness.'),
          this.section('Performance'),
          this.sel('graphics', 'weatherParticles', 'Weather particles', [
            { value: 'low', label: 'Low' },
            { value: 'medium', label: 'Medium' },
            { value: 'high', label: 'High' },
          ], 'Density of rain and splashes.'),
          this.sel('graphics', 'fpsLimit', 'Frame rate limit', [
            { value: 30, label: '30 FPS' },
            { value: 60, label: '60 FPS' },
            { value: 120, label: '120 FPS' },
            { value: 0, label: 'Unlimited' },
          ], 'Caps the frame rate to save battery on laptops.'),
          this.tog('graphics', 'showFps', 'Show FPS counter', 'Frame rate and internal resolution in the top-right corner.'),
        );
        break;
      case 'audio':
        rows.push(
          this.section('Volume'),
          this.sld('audio', 'master', 'Master', 0, 1, 0.05, 'Overall volume.', pct, () => a.play('select')),
          this.sld('audio', 'music', 'Music', 0, 1, 0.05, 'Soundtrack volume. Every track is synthesised live.'),
          this.sld('audio', 'sfx', 'Effects', 0, 1, 0.05, 'Footsteps, pickups, thunder and other world sounds.', pct, () => a.play('pickup')),
          this.sld('audio', 'ambience', 'Ambience', 0, 1, 0.05, 'Rain, surf, wind and the hum of the city.'),
          this.sld('audio', 'ui', 'Interface', 0, 1, 0.05, 'Menu sounds.', pct, () => a.play('select')),
          this.sld('audio', 'voice', 'Voices', 0, 1, 0.05, 'Dialogue voice blips.', pct, () => a.play('type', { pitch: 1.2 })),
          this.section('Behaviour'),
          this.tog('audio', 'muteUnfocused', 'Mute in background', 'Silence the game when its tab or window loses focus.'),
        );
        break;
      case 'controls':
        rows.push(
          this.section('Camera'),
          this.tog('controls', 'invertZoom', 'Invert zoom', 'Swap the zoom direction of the mouse wheel.'),
          this.sld('controls', 'cameraSmoothing', 'Camera smoothing', 0, 1, 0.1, 'How softly the camera follows you.'),
          this.tog('controls', 'toggleSprint', 'Toggle sprint', 'Tap Sprint to start and stop sprinting instead of holding it.'),
        );
        for (const g of ACTION_GROUPS) {
          rows.push(this.section(`Keys · ${g.title}`));
          for (const act of g.actions) rows.push(this.bindingRow(act));
        }
        rows.push(
          this.section('Gamepad'),
          h('div.settings__pad', null, icon('controller'), h('span', { text: 'Standard gamepads are detected automatically: left stick to move, A interact/confirm, B back, Start pause, Select map, Y inventory, LB/RB rotate camera, D-pad up phone.' })),
        );
        break;
      case 'accessibility':
        rows.push(
          this.section('Interface'),
          this.sld('accessibility', 'uiScale', 'UI scale', 0.75, 1.5, 0.05, 'Size of every menu and HUD element.'),
          this.sel('accessibility', 'textSize', 'Text size', [
            { value: 'small', label: 'Small' },
            { value: 'normal', label: 'Normal' },
            { value: 'large', label: 'Large' },
            { value: 'xl', label: 'Extra Large' },
          ], 'Text size, independent of UI scale.'),
          this.sel('accessibility', 'font', 'Font', [
            { value: 'pixel', label: 'Pixel' },
            { value: 'readable', label: 'Readable' },
          ], 'Readable uses Atkinson Hyperlegible, a typeface designed for low-vision readers.'),
          this.tog('accessibility', 'highContrast', 'High contrast', 'Solid backgrounds and stronger borders on all menus.'),
          this.section('Vision'),
          this.sel('accessibility', 'colorblind', 'Colour-blind mode', [
            { value: 'off', label: 'Off' },
            { value: 'protanopia', label: 'Protanopia' },
            { value: 'deuteranopia', label: 'Deuteranopia' },
            { value: 'tritanopia', label: 'Tritanopia' },
          ], 'Corrects the 3D image (daltonisation) and swaps UI signal colours.'),
          this.tog('accessibility', 'reduceFlashing', 'Reduce flashing', 'Dims lightning, muzzle flashes and screen flashes.'),
          this.tog('accessibility', 'reduceMotion', 'Reduce motion', 'Removes menu animations, screen transitions and camera sway.'),
          this.sld('accessibility', 'screenShake', 'Screen shake', 0, 1, 0.1, 'Strength of camera shake.'),
          this.section('Subtitles & Text'),
          this.tog('accessibility', 'subtitles', 'Subtitles', 'Show dialogue as subtitles.'),
          this.sel('accessibility', 'subtitleSize', 'Subtitle size', [
            { value: 'small', label: 'Small' },
            { value: 'normal', label: 'Normal' },
            { value: 'large', label: 'Large' },
          ], 'Size of subtitles and dialogue text.'),
          this.sld('accessibility', 'subtitleBackground', 'Subtitle background', 0, 1, 0.1, 'Opacity of the box behind subtitles.'),
          this.tog('accessibility', 'speakerNames', 'Speaker names', 'Show who is talking.'),
          this.sel('accessibility', 'textSpeed', 'Text speed', [
            { value: 'slow', label: 'Slow' },
            { value: 'normal', label: 'Normal' },
            { value: 'fast', label: 'Fast' },
            { value: 'instant', label: 'Instant' },
          ], 'How fast dialogue text is typed out.'),
          this.tog('accessibility', 'holdToSkip', 'Hold to skip cutscenes', 'When off, a single press skips cutscenes.'),
        );
        break;
      case 'gameplay': {
        rows.push(
          this.section('HUD'),
          this.sel('gameplay', 'hud', 'HUD mode', [
            { value: 'full', label: 'Full' },
            { value: 'dynamic', label: 'Dynamic' },
            { value: 'minimal', label: 'Minimal' },
          ], 'Dynamic fades the HUD when nothing is happening. Minimal keeps only the essentials.'),
          this.tog('gameplay', 'minimapRotation', 'Rotate minimap', 'Rotate the minimap with the camera, or keep north up.'),
          this.tog('gameplay', 'clock24h', '24-hour clock', 'Show times as 18:30 instead of 6:30 PM.'),
          this.sel('gameplay', 'units', 'Units', [
            { value: 'metric', label: 'Metric' },
            { value: 'imperial', label: 'Imperial' },
          ], 'Distances in metres or feet.'),
          this.section('Help'),
          this.tog('gameplay', 'tutorials', 'Tutorial tips', 'Interactive tips that teach the controls as you play.'),
        );
        const s = this.app.session;
        if (s)
          rows.push(
            actionRow({
              label: 'Replay tutorials',
              value: 'Restart',
              description: 'Show every tutorial tip again from the beginning.',
              onClick: () => {
                s.data.tutorialsDone = [];
                this.app.tutorial.start(s);
                this.app.notify.toast({ kind: 'info', title: 'Tutorials restarted', silent: true });
              },
            }),
          );
        rows.push(this.section('Saving'), this.tog('gameplay', 'autosave', 'Autosave', 'Save automatically every few minutes and when you quit.'));
        break;
      }
    }
    this.list.replaceChildren(...rows);
    this.list.scrollTop = 0;
    this.focus.focusFirst();
    this.describe(this.focus.current);
  }

  // ------------------------------------------------------------- bindings

  private bindingRow(act: GameAction): HTMLElement {
    const b = this.app.settings.controls.bindings[act];
    const slot = (i: 0 | 1) => {
      const el = h('button.bind', { attrs: { type: 'button' }, class: { 'is-empty': !b[i] } }, h('kbd.key', { text: keyLabel(b[i]) }));
      el.dataset.description = `${ACTION_LABELS[act]} — ${i === 0 ? 'primary' : 'secondary'} key. Press Enter, then the new key. Esc cancels, Backspace clears.${REQUIRED_ACTIONS.includes(act) ? ' This action always needs a key.' : ''}`;
      focusable(el, { activate: () => this.rebind(act, i, el) });
      el.addEventListener('click', () => this.rebind(act, i, el));
      return el;
    };
    const changed = JSON.stringify(b) !== JSON.stringify(DEFAULT_BINDINGS[act]);
    return h('div.bind-row', { class: { 'is-changed': changed } }, h('span.bind-row__label', { text: ACTION_LABELS[act] }), slot(0), slot(1));
  }

  private rebind(act: GameAction, i: 0 | 1, el: HTMLElement): void {
    const app = this.app;
    app.audio.play('select');
    this.capture = h('div.capture', null, h('div.capture__box.panel', null, h('div.eyebrow', { text: 'Rebind' }), h('div.capture__action', { text: ACTION_LABELS[act] }), h('div.capture__prompt', { text: 'Press any key, mouse button or wheel' }), h('div.capture__hint', { text: 'Esc to cancel · Backspace to clear' })));
    this.root.append(this.capture);
    app.input.captureNext((code) => {
      this.capture?.remove();
      this.capture = null;
      if (code === null) {
        app.audio.play('back');
        return;
      }
      const s = app.settings;
      if (code === 'Backspace') {
        if (REQUIRED_ACTIONS.includes(act) && !s.controls.bindings[act][i === 0 ? 1 : 0]) {
          app.audio.play('error');
          app.notify.toast({ kind: 'warning', title: 'Key required', body: `${ACTION_LABELS[act]} needs at least one key.`, silent: true });
          return;
        }
        s.setBinding(act, i, null);
      } else {
        // Conflicts: the other action takes this action's previous key (swap).
        const prev = s.controls.bindings[act][i];
        for (const other of GAME_ACTIONS) {
          if (other === act) continue;
          const ob = s.controls.bindings[other];
          for (const k of [0, 1] as const) {
            if (ob[k] === code) {
              s.setBinding(other, k, prev);
              app.notify.toast({ kind: 'info', title: 'Keys swapped', body: `${ACTION_LABELS[other]} → ${keyLabel(prev)}`, silent: true });
            }
          }
        }
        s.setBinding(act, i, code);
      }
      app.audio.play('success', { volume: 0.5 });
      const index = [...this.list.querySelectorAll('.bind')].indexOf(el);
      const top = this.list.scrollTop;
      this.render(this.tabs.index);
      this.list.scrollTop = top;
      const again = this.list.querySelectorAll<HTMLElement>('.bind')[index];
      if (again) this.focus.focus(again, false);
    });
  }

  private resetTab(): void {
    const t = TABS[this.tabs.index];
    this.manager.push(
      new ConfirmScreen({
        title: `Reset ${t.label}?`,
        body: `All ${t.label.toLowerCase()} settings go back to their defaults.`,
        confirm: 'Reset',
        danger: true,
        icon: 'undo',
        onConfirm: () => {
          this.app.settings.reset(t.cat);
          this.render(this.tabs.index);
        },
      }),
    );
  }

  override handle(p: InputPress): boolean {
    if (this.capture) return true;
    if (p.repeat && (p.ui === 'uiTabPrev' || p.ui === 'uiTabNext' || p.ui === 'uiAlt')) return true;
    if (p.ui === 'uiTabPrev') {
      this.tabs.next(-1);
      return true;
    }
    if (p.ui === 'uiTabNext') {
      this.tabs.next(1);
      return true;
    }
    if (p.ui === 'uiAlt') {
      this.resetTab();
      return true;
    }
    return super.handle(p);
  }

  override onExit(): void {
    this.app.input.cancelCapture();
    this.app.settings.flush();
  }
}

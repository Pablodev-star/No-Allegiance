import { h } from '../core/dom';
import { icon } from '../components/icons';
import type { AudioEngine, SfxName } from '@/core/Audio';

export type ToastKind = 'info' | 'success' | 'warning' | 'money' | 'mission' | 'message' | 'item' | 'error';

const KIND: Record<ToastKind, { icon: string; sfx: SfxName | null; color: string }> = {
  info: { icon: 'info', sfx: 'notify', color: 'var(--info)' },
  success: { icon: 'check', sfx: 'success', color: 'var(--good)' },
  warning: { icon: 'warn', sfx: 'notify', color: 'var(--warn)' },
  money: { icon: 'money', sfx: 'money', color: 'var(--money)' },
  mission: { icon: 'mission', sfx: 'notify', color: 'var(--mission)' },
  message: { icon: 'message', sfx: 'notify', color: 'var(--accent-3)' },
  item: { icon: 'bag', sfx: 'pickup', color: 'var(--accent-2)' },
  error: { icon: 'cross', sfx: 'error', color: 'var(--bad)' },
};

export interface ToastOpts {
  kind?: ToastKind;
  title: string;
  body?: string;
  icon?: string;
  duration?: number;
  silent?: boolean;
}

export type BannerKind = 'mission-start' | 'mission-passed' | 'chapter' | 'unlock' | 'down';

/**
 * Notification centre: stacked toasts, big cinematic banners, location cards
 * and the "saving" indicator. Queues banners so they never overlap.
 */
export class Notifications {
  readonly root: HTMLElement;
  private toasts: HTMLElement;
  private bannerEl: HTMLElement;
  private locationEl: HTMLElement;
  private savingEl: HTMLElement;
  private bannerQueue: (() => Promise<void>)[] = [];
  private bannerBusy = false;
  private readonly MAX = 4;

  constructor(
    parent: HTMLElement,
    private audio: AudioEngine,
  ) {
    this.toasts = h('div.toasts', { attrs: { 'aria-live': 'polite' } });
    this.bannerEl = h('div.banner');
    this.locationEl = h('div.location-card');
    this.savingEl = h('div.saving', null, icon('save'), h('span', { text: 'Saving' }), h('span.saving__dots', null, h('i'), h('i'), h('i')));
    this.root = h('div.notify', null, this.toasts, this.bannerEl, this.locationEl, this.savingEl);
    parent.append(this.root);
  }

  toast(o: ToastOpts): void {
    const k = KIND[o.kind ?? 'info'];
    const life = o.duration ?? 4.5;
    const bar = h('span.toast__life');
    const el = h(
      'div.toast',
      { style: { '--tone': k.color } as Record<string, string> },
      h('span.toast__icon', null, icon(o.icon ?? k.icon)),
      h('span.toast__text', null, h('span.toast__title', { text: o.title }), o.body ? h('span.toast__body', { text: o.body }) : null),
      bar,
    );
    bar.style.animationDuration = `${life}s`;
    this.toasts.prepend(el);
    while (this.toasts.children.length > this.MAX) this.toasts.lastElementChild?.remove();
    if (!o.silent && k.sfx) this.audio.play(k.sfx);
    const t = setTimeout(() => this.dismiss(el), life * 1000);
    el.addEventListener('click', () => {
      clearTimeout(t);
      this.dismiss(el);
    });
  }

  private dismiss(el: HTMLElement): void {
    if (!el.isConnected) return;
    el.classList.add('is-out');
    setTimeout(() => el.remove(), 300);
  }

  banner(kind: BannerKind, title: string, sub = '', extra = ''): void {
    this.bannerQueue.push(async () => {
      const el = this.bannerEl;
      el.className = `banner banner--${kind}`;
      el.replaceChildren(
        h('div.banner__band'),
        h('div.banner__eyebrow', { text: kind === 'mission-passed' ? 'Mission Passed' : kind === 'mission-start' ? sub || 'New Mission' : kind === 'chapter' || kind === 'down' ? sub : 'Unlocked' }),
        h('div.banner__title', { text: title }),
        h('div.banner__extra', { text: extra }),
      );
      this.audio.play(kind === 'mission-passed' ? 'missionPassed' : 'mission');
      this.audio.duck(0.6);
      void el.offsetWidth;
      el.classList.add('is-in');
      await new Promise((r) => setTimeout(r, 3600));
      el.classList.remove('is-in');
      el.classList.add('is-out');
      this.audio.duck(0);
      await new Promise((r) => setTimeout(r, 500));
      el.className = 'banner';
    });
    void this.runBanners();
  }

  private async runBanners(): Promise<void> {
    if (this.bannerBusy) return;
    this.bannerBusy = true;
    while (this.bannerQueue.length) await this.bannerQueue.shift()!();
    this.bannerBusy = false;
  }

  location(name: string, tagline: string, color: string): void {
    const el = this.locationEl;
    el.replaceChildren(h('span.location-card__bar'), h('span.location-card__name', { text: name }), h('span.location-card__tag', { text: tagline }));
    el.style.setProperty('--tone', color);
    el.classList.remove('is-in');
    void el.offsetWidth;
    el.classList.add('is-in');
  }

  saving(on: boolean): void {
    this.savingEl.classList.toggle('is-on', on);
  }

  clear(): void {
    this.toasts.replaceChildren();
    this.locationEl.classList.remove('is-in');
  }
}

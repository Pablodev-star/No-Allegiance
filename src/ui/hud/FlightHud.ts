import { h } from '@/ui/core/dom';
import type { Craft } from '@/world/air/AirSystem';
import { aircraftName } from '@/world/air/aircraft';

/** Cockpit readout while flying: airspeed, altitude, climb, throttle, gear and warnings. */
export class FlightHud {
  readonly el: HTMLElement;
  private name: HTMLElement;
  private spd: HTMLElement;
  private alt: HTMLElement;
  private vs: HTMLElement;
  private thr: HTMLElement;
  private thrFill: HTMLElement;
  private gear: HTMLElement;
  private warn: HTMLElement;
  private hp: HTMLElement;
  private shown = false;

  constructor(parent: HTMLElement) {
    this.name = h('div.flight__name');
    this.spd = h('b');
    this.alt = h('b');
    this.vs = h('b');
    this.thrFill = h('div.flight__fill');
    this.thr = h('div.flight__bar', null, this.thrFill);
    this.gear = h('div.flight__gear');
    this.warn = h('div.flight__warn');
    this.hp = h('div.flight__fill.is-hp');
    const cell = (label: string, v: HTMLElement, unit: string) => h('div.flight__cell', null, h('span', { text: label }), v, h('small', { text: unit }));
    this.el = h(
      'div.flight',
      null,
      this.name,
      h('div.flight__row', null, cell('SPD', this.spd, 'kt'), cell('ALT', this.alt, 'ft'), cell('V/S', this.vs, 'ft/m')),
      h('div.flight__row', null, h('span.flight__lbl', { text: 'THR' }), this.thr, this.gear),
      h('div.flight__row', null, h('span.flight__lbl', { text: 'AIRFRAME' }), h('div.flight__bar', null, this.hp)),
      this.warn,
    );
    parent.append(this.el);
  }

  update(c: Craft | null, altitude: number): void {
    const on = !!c;
    if (on !== this.shown) {
      this.shown = on;
      this.el.classList.toggle('is-on', on);
    }
    if (!c) return;
    const s = c.st;
    this.name.textContent = aircraftName(c.spec);
    this.spd.textContent = String(Math.round(s.speed * 1.944));
    this.alt.textContent = String(Math.round((altitude * 3.281) / 10) * 10);
    this.vs.textContent = String(Math.round((s.vy * 196.85) / 50) * 50);
    const lever = c.spec.vtol ? s.rpm : s.throttle;
    this.thrFill.style.width = `${Math.round(lever * 100)}%`;
    this.hp.style.width = `${Math.round(s.health)}%`;
    this.hp.classList.toggle('is-low', s.health < 40);
    if (c.spec.vtol) this.gear.textContent = c.siren ? 'LIGHTS ON' : 'SKIDS';
    else if (!c.spec.retract) this.gear.textContent = 'FIXED GEAR';
    else this.gear.textContent = s.gearK >= 1 ? 'GEAR DOWN' : s.gearK <= 0 ? 'GEAR UP' : 'GEAR ···';
    this.gear.classList.toggle('is-up', c.spec.retract && s.gearK < 1);
    const low = !s.ground && !c.spec.vtol && c.spec.retract && s.gearK < 0.5 && altitude < 25 && s.vy < -0.5;
    const w = !s.engineOn ? 'ENGINE OFF · X' : s.stalled ? 'STALL' : low ? 'GEAR!' : altitude < 15 && !s.ground && s.vy < -9 ? 'PULL UP' : '';
    this.warn.textContent = w;
    this.warn.classList.toggle('is-on', !!w);
  }

  destroy(): void {
    this.el.remove();
  }
}

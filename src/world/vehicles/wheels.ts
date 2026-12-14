import type { VehicleSpec } from './catalog';

export interface WheelLayout {
  x: number;
  z: number;
  r: number;
  steer: boolean;
  driven: boolean;
  axle: number;
}

/** Wheel positions in body space (front axle first; twin wheels on duallys). */
export function modelWheels(spec: VehicleSpec): WheelLayout[] {
  const out: WheelLayout[] = [];
  spec.axles.forEach((z, ai) => {
    const twin = spec.dually?.includes(ai);
    const steer = ai === 0 && spec.cls !== 'trailer';
    const driven = spec.cls !== 'trailer' && (spec.perf.drive === 'awd' || (spec.perf.drive === 'fwd' ? ai === 0 : ai > 0));
    // Bikes: one wheel per axle, on the centre line.
    for (const sx of spec.track > 0 ? [1, -1] : [0]) {
      out.push({ x: (sx * spec.track) / 2, z, r: spec.wheelR, steer, driven, axle: ai });
      if (twin) out.push({ x: sx * (spec.track / 2 - spec.wheelW - 0.03), z, r: spec.wheelR, steer: false, driven, axle: ai });
    }
  });
  return out;
}

import * as THREE from 'three';
import { IsoCamera } from './IsoCamera';
import { CharacterModel } from './CharacterModel';
import { toon } from './Materials';
import { MeshBuilder, hex } from './MeshBuilder';
import { FX_LAYER } from './PixelRenderer';
import { makeGlowTexture } from './Textures';
import type { Appearance } from '@/data/appearance';

/**
 * The character-creator "photo studio": a turntable on a neon-lit stage. Uses
 * the same pixel pipeline as the world so the preview matches the game.
 */
export class StudioScene {
  readonly scene = new THREE.Scene();
  readonly rig = new IsoCamera();
  readonly model: CharacterModel;
  private turntable = new THREE.Group();
  private ring: THREE.Mesh;
  yaw = 0.5;
  targetYaw = 0.5;
  zoom = 0;
  private t = 0;
  private spinBoost = 0;

  constructor(appearance: Appearance) {
    this.scene.background = new THREE.Color(0x120f22);
    this.scene.fog = new THREE.Fog(0x120f22, 20, 34);
    const hemi = new THREE.HemisphereLight(0x8c7cff, 0x1a1030, 0.9);
    this.scene.add(hemi);
    const key = new THREE.DirectionalLight(0xfff0dc, 1.6);
    key.position.set(4, 7, 6);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    const sc = key.shadow.camera;
    sc.left = -3;
    sc.right = 3;
    sc.top = 4;
    sc.bottom = -1;
    key.shadow.bias = -0.002;
    this.scene.add(key);
    const rimPink = new THREE.PointLight(0xff3e6c, 9, 9, 1.5);
    rimPink.position.set(-2.4, 2.6, -1.6);
    this.scene.add(rimPink);
    const rimTeal = new THREE.PointLight(0x2ee6c9, 7, 9, 1.5);
    rimTeal.position.set(2.6, 1.2, -2);
    this.scene.add(rimTeal);

    // Stage.
    const b = new MeshBuilder();
    b.prism(0, 0, -0.3, 0, 1.6, 1.6, 16, hex(0x2c2752));
    b.prism(0, 0, -0.32, -0.02, 1.75, 1.75, 16, hex(0x1f1b3a), false);
    const stage = new THREE.Mesh(b.build(), toon({ vertexColors: true }));
    stage.receiveShadow = true;
    this.turntable.add(stage);
    const ringGeo = new THREE.RingGeometry(1.62, 1.72, 32);
    ringGeo.rotateX(-Math.PI / 2);
    this.ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xff3e6c }));
    this.ring.position.y = 0.005;
    this.turntable.add(this.ring);
    this.scene.add(this.turntable);

    // Backdrop: floor and a wall with neon strips.
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), toon({ color: 0x1a1630 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.32;
    floor.receiveShadow = true;
    this.scene.add(floor);
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(40, 12), toon({ color: 0x221c40 }));
    wall.position.set(0, 5, -5);
    wall.receiveShadow = true;
    this.scene.add(wall);
    const strips = [0xff3e6c, 0x2ee6c9, 0xffb347];
    strips.forEach((c, i) => {
      const s = new THREE.Mesh(new THREE.BoxGeometry(0.12, 6, 0.12), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(2) }));
      s.position.set([2.6, 1.6, 3.2][i], 3, -4.9);
      this.scene.add(s);
    });
    const glow = new THREE.Mesh(
      new THREE.PlaneGeometry(5, 5),
      new THREE.MeshBasicMaterial({ map: makeGlowTexture(5), color: 0xff3e6c, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    glow.rotation.x = -Math.PI / 2;
    glow.position.y = 0.01;
    glow.layers.set(FX_LAYER);
    this.scene.add(glow);

    this.model = new CharacterModel(appearance);
    this.turntable.add(this.model.root);

    this.rig.target.set(0, 1.15, 0);
    this.rig.yaw = 0;
    this.rig.pitch = THREE.MathUtils.degToRad(10);
    this.rig.viewHeight = 3.4;
    this.rig.distance = 20;
  }

  setAppearance(a: Appearance): void {
    this.model.set(a);
    this.spinBoost = 0.25;
  }

  /** Camera framing: 0 = full body, 1 = face close-up. */
  setZoom(z: number): void {
    this.zoom = z;
  }

  rotate(delta: number): void {
    this.targetYaw += delta;
  }

  update(dt: number): void {
    this.t += dt;
    this.yaw += (this.targetYaw - this.yaw) * (1 - Math.exp(-dt * 8));
    this.spinBoost = Math.max(0, this.spinBoost - dt);
    this.turntable.rotation.y = this.yaw;
    // A little hop when the appearance changes.
    this.model.root.position.y = Math.sin(Math.max(0, this.spinBoost) * Math.PI * 4) * 0.05;
    this.model.update(dt, 0);
    const vh = 3.4 - this.zoom * 1.8;
    const ty = 1.15 + this.zoom * 1.05;
    this.rig.viewHeight += (vh - this.rig.viewHeight) * (1 - Math.exp(-dt * 6));
    this.rig.target.y += (ty - this.rig.target.y) * (1 - Math.exp(-dt * 6));
    (this.ring.material as THREE.MeshBasicMaterial).color.setHSL((this.t * 0.05) % 1, 0.9, 0.55).multiplyScalar(1.6);
  }
}

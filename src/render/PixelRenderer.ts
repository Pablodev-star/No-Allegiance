import * as THREE from 'three';
import { applyCutaway } from './Cutaway';
import type { IsoCamera } from './IsoCamera';
import type { GraphicsSettings, ColorblindMode, PixelDensity } from '@/core/Settings';

/** Render layer for things that must not take part in the outline/normal pass. */
export const FX_LAYER = 1;

const DENSITY_HEIGHT: Record<PixelDensity, number> = { chunky: 200, classic: 270, fine: 360, ultra: 480 };
const MARGIN = 1;

// Simulation matrices (Machado et al. 2009, severity 1.0) used to daltonize.
const CB_SIM: Record<Exclude<ColorblindMode, 'off'>, number[]> = {
  protanopia: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  deuteranopia: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  tritanopia: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
};

const FULLSCREEN_VERT = /* glsl */ `
  out vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const BLOOM_EXTRACT = /* glsl */ `
  precision highp float;
  uniform sampler2D tColor;
  uniform float uThreshold;
  in vec2 vUv;
  out vec4 fragColor;
  void main() {
    vec3 c = texture(tColor, vUv).rgb;
    float l = max(c.r, max(c.g, c.b));
    fragColor = vec4(c * smoothstep(uThreshold, uThreshold + 0.4, l), 1.0);
  }
`;

const BLOOM_BLUR = /* glsl */ `
  precision highp float;
  uniform sampler2D tInput;
  uniform vec2 uDir;
  in vec2 vUv;
  out vec4 fragColor;
  void main() {
    vec3 s = texture(tInput, vUv).rgb * 0.227;
    s += texture(tInput, vUv + uDir * 1.385).rgb * 0.316;
    s += texture(tInput, vUv - uDir * 1.385).rgb * 0.316;
    s += texture(tInput, vUv + uDir * 3.231).rgb * 0.070;
    s += texture(tInput, vUv - uDir * 3.231).rgb * 0.070;
    fragColor = vec4(s, 1.0);
  }
`;

const COMPOSITE = /* glsl */ `
  precision highp float;
  precision highp sampler2D;
  uniform sampler2D tColor;
  uniform sampler2D tDepth;
  uniform sampler2D tNormal;
  uniform sampler2D tBloom;
  uniform vec2 uSize;          // render-target size (display + margins)
  uniform float uScale;        // device pixels per low-res pixel
  uniform vec2 uOffset;        // sub-pixel camera remainder
  uniform vec2 uOrigin;        // integer camera pixel (world-locks the dither)
  uniform float uOutline;      // 0 off, 1 silhouette, 2 full
  uniform float uDepthRange;   // far - near (world units)
  uniform float uEdgeThreshold;
  uniform float uBloom;
  uniform float uDither;
  uniform float uGrade;
  uniform vec3 uTint;
  uniform float uSaturation;
  uniform float uContrast;
  uniform float uBrightness;
  uniform float uVignette;
  uniform float uFlash;
  uniform vec4 uBlast;         // x glare, y retinal adaptation, z afterimage, w scatter
  uniform vec2 uBlastAt;       // blast centre, 0..1 of the screen (y up)
  uniform float uFade;
  uniform vec3 uFadeColor;
  uniform int uFadeType;
  uniform int uCB;
  uniform mat3 uCBSim;
  out vec4 fragColor;

  float bayer4(vec2 p) {
    ivec2 i = ivec2(mod(p, 4.0));
    int idx = i.x + i.y * 4;
    int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
    return (float(m[idx]) + 0.5) / 16.0;
  }

  float depthAt(ivec2 t) {
    return texelFetch(tDepth, t, 0).r * uDepthRange;
  }
  vec3 normalAt(ivec2 t) {
    return texelFetch(tNormal, t, 0).rgb * 2.0 - 1.0;
  }

  vec3 toSRGB(vec3 c) {
    c = max(c, vec3(0.0));
    return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
  }

  void main() {
    vec2 p = gl_FragCoord.xy / uScale - uOffset + float(${MARGIN});
    ivec2 t = ivec2(floor(p));
    vec3 col = texelFetch(tColor, t, 0).rgb;
    vec2 uvB = (vec2(t) - float(${MARGIN})) / (uSize - float(${MARGIN * 2}));
    vec2 toB = uvB - uBlastAt;
    float rB = length(toB * vec2(1.0, 0.8));
    if (uBlast.w > 0.001) {
      // Light scattering in the eye: colours separate and smear away from the blast.
      vec2 off = toB * uBlast.w * 0.05 * (uSize - float(${MARGIN * 2}));
      ivec2 o1 = ivec2(off);
      col.r = mix(col.r, texelFetch(tColor, clamp(t + o1, ivec2(0), ivec2(uSize) - 1), 0).r, 0.85);
      col.b = mix(col.b, texelFetch(tColor, clamp(t - o1, ivec2(0), ivec2(uSize) - 1), 0).b, 0.85);
      vec3 sm = texelFetch(tColor, clamp(t - ivec2(off * 0.5), ivec2(0), ivec2(uSize) - 1), 0).rgb;
      col = mix(col, sm, 0.25 * uBlast.w);
    }

    if (uOutline > 0.5) {
      float d = depthAt(t);
      ivec2 o[4] = ivec2[4](ivec2(1, 0), ivec2(-1, 0), ivec2(0, 1), ivec2(0, -1));
      float depthEdge = 0.0;
      for (int i = 0; i < 4; i++) depthEdge += clamp(depthAt(t + o[i]) - d - uEdgeThreshold, 0.0, 1.0);
      depthEdge = clamp(depthEdge, 0.0, 1.0);
      float normalEdge = 0.0;
      if (uOutline > 1.5) {
        vec3 n = normalAt(t);
        for (int i = 0; i < 4; i++) {
          vec3 nn = normalAt(t + o[i]);
          float dd = depthAt(t + o[i]) - d;
          float nInd = smoothstep(-0.01, 0.01, dot(n - nn, vec3(1.0, 1.0, 1.0)));
          float dInd = clamp(sign(dd * 0.25 + 0.0025), 0.0, 1.0);
          normalEdge += (1.0 - dot(n, nn)) * dInd * nInd;
        }
        normalEdge = step(0.2, normalEdge);
      }
      if (depthEdge > 0.0) col *= 1.0 - 0.45 * depthEdge;
      else col *= 1.0 + 0.32 * normalEdge;
    }

    if (uBloom > 0.0) {
      vec3 b = texture(tBloom, (vec2(t) + 0.5) / uSize).rgb;
      // Smooth glow (the pixel look is in the geometry, not in the lights).
      col += b * uBloom;
    }

    col += uFlash;

    if (uBlast.x + uBlast.y + uBlast.z > 0.001) {
      // Glare: a blown-out halo around the fireball that washes the surroundings.
      float halo = exp(-rB * 3.2) * 1.6 + exp(-rB * 0.9) * 0.35;
      col += uBlast.x * halo * vec3(1.0, 0.82, 0.55);
      // Retinal adaptation: the scene dims and loses colour while the eye recovers.
      float l0 = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(col, vec3(l0), 0.55 * uBlast.y);
      col *= 1.0 - 0.42 * uBlast.y;
      // Afterimage: a ghost of the flash in the complementary colour (cyan-green), fading slowly.
      float ghost = exp(-rB * 5.0) + 0.5 * exp(-rB * 1.6);
      col += uBlast.z * ghost * vec3(-0.10, 0.07, 0.16);
      col = max(col, vec3(0.0));
    }

    if (uGrade > 0.5) {
      col *= uTint;
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, uSaturation);
      col = (col - 0.18) * uContrast + 0.18;
    }
    col *= uBrightness;

    vec2 world = vec2(t) + uOrigin;
    vec3 srgb = toSRGB(col);

    if (uDither > 0.5) {
      float levels = 64.0;
      srgb = floor(srgb * levels + bayer4(world)) / levels;
    }

    // Vignette, stepped into 4 bands.
    vec2 uvN = (vec2(t) - float(${MARGIN})) / (uSize - float(${MARGIN * 2}));
    float v = length((uvN - 0.5) * vec2(1.0, 0.8));
    srgb *= 1.0 - uVignette * floor(smoothstep(0.45, 0.95, v) * 4.0) / 4.0;

    if (uCB > 0) {
      vec3 sim = uCBSim * srgb;
      vec3 err = srgb - sim;
      srgb = clamp(srgb + vec3(0.0, err.r * 0.7 + err.g, err.r * 0.7 + err.b), 0.0, 1.0);
    }

    if (uFade > 0.0) {
      float th = bayer4(vec2(t));
      float k;
      if (uFadeType == 1) {
        // Diagonal wipe with a dithered edge.
        float diag = (uvN.x + (1.0 - uvN.y)) * 0.5;
        k = step(diag * 0.75 + th * 0.25, uFade * 1.25 - 0.125);
      } else {
        k = step(th, uFade);
      }
      srgb = mix(srgb, uFadeColor, k);
    }

    fragColor = vec4(srgb, 1.0);
  }
`;

export interface GradeParams {
  tint: THREE.Color;
  saturation: number;
  contrast: number;
  vignette: number;
}

export class PixelRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly canvas: HTMLCanvasElement;
  lowW = 1;
  lowH = 1;
  scale = 1;
  private colorRT!: THREE.WebGLRenderTarget;
  private normalRT!: THREE.WebGLRenderTarget;
  private bloomA!: THREE.WebGLRenderTarget;
  private bloomB!: THREE.WebGLRenderTarget;
  private readonly normalMat = (() => {
    const m = new THREE.MeshNormalMaterial();
    applyCutaway(m);
    return m;
  })();
  private readonly quad: THREE.Mesh;
  private readonly postScene = new THREE.Scene();
  private readonly postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly composite: THREE.ShaderMaterial;
  private readonly extract: THREE.ShaderMaterial;
  private readonly blur: THREE.ShaderMaterial;
  private settings: GraphicsSettings;
  private colorblind: ColorblindMode = 'off';
  readonly grade: GradeParams = { tint: new THREE.Color(1, 1, 1), saturation: 1.05, contrast: 1.05, vignette: 0.25 };
  /** Full-screen dithered fade (0..1) used for cinematic cuts. */
  fade = 0;
  fadeType = 0;
  readonly fadeColor = new THREE.Color(0x07060d);
  flash = 0;
  /** Extra multiplier from accessibility (e.g. reduce flashing). */
  flashScale = 1;
  private blastPower = 0;
  private blastStart = 0;
  private blastX = 0.5;
  private blastY = 0.5;

  /** A big explosion at a screen position (0..1, y up): glare, adaptation, afterimage. */
  blast(power: number, sx: number, sy: number): void {
    const now = performance.now();
    // Stack on a recent one rather than reset.
    const cur = this.blastLevel(now).x;
    this.blastPower = Math.min(1.6, Math.max(power, cur));
    this.blastStart = now;
    this.blastX = sx;
    this.blastY = sy;
  }

  private blastLevel(now: number): { x: number; y: number; z: number; w: number } {
    if (this.blastPower <= 0) return { x: 0, y: 0, z: 0, w: 0 };
    const age = (now - this.blastStart) / 1000;
    if (age > 9) {
      this.blastPower = 0;
      return { x: 0, y: 0, z: 0, w: 0 };
    }
    const p = this.blastPower * this.flashScale;
    const glare = p * Math.min(1, age / 0.04) * Math.exp(-age * 2.4);
    const adapt = p * Math.min(1, age / 0.25) * Math.exp(-Math.max(0, age - 0.25) * 0.55);
    const after = p * Math.min(1, Math.max(0, age - 0.3) / 0.4) * Math.exp(-Math.max(0, age - 0.7) * 0.5);
    const scatter = p * Math.exp(-age * 1.6);
    return { x: glare, y: adapt, z: after, w: scatter };
  }
  private cssW = 1;
  private cssH = 1;
  private dpr = 1;

  constructor(canvas: HTMLCanvasElement, settings: GraphicsSettings) {
    this.canvas = canvas;
    this.settings = { ...settings };
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    this.renderer.setPixelRatio(1);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));

    this.composite = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: COMPOSITE,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tColor: { value: null },
        tDepth: { value: null },
        tNormal: { value: null },
        tBloom: { value: null },
        uSize: { value: new THREE.Vector2() },
        uScale: { value: 1 },
        uOffset: { value: new THREE.Vector2() },
        uOrigin: { value: new THREE.Vector2() },
        uOutline: { value: 2 },
        uDepthRange: { value: 1 },
        uEdgeThreshold: { value: 0.5 },
        uBloom: { value: 0 },
        uDither: { value: 1 },
        uGrade: { value: 1 },
        uTint: { value: new THREE.Color(1, 1, 1) },
        uSaturation: { value: 1 },
        uContrast: { value: 1 },
        uBrightness: { value: 1 },
        uVignette: { value: 0.25 },
        uFlash: { value: 0 },
        uBlast: { value: new THREE.Vector4() },
        uBlastAt: { value: new THREE.Vector2(0.5, 0.5) },
        uFade: { value: 0 },
        uFadeColor: { value: new THREE.Color() },
        uFadeType: { value: 0 },
        uCB: { value: 0 },
        uCBSim: { value: new THREE.Matrix3() },
      },
    });
    this.extract = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: BLOOM_EXTRACT,
      depthTest: false,
      depthWrite: false,
      uniforms: { tColor: { value: null }, uThreshold: { value: 1.2 } },
    });
    this.blur = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: BLOOM_BLUR,
      depthTest: false,
      depthWrite: false,
      uniforms: { tInput: { value: null }, uDir: { value: new THREE.Vector2() } },
    });
    this.quad = new THREE.Mesh(geo, this.composite);
    this.quad.frustumCulled = false;
    this.postScene.add(this.quad);
    this.applySettings(settings);
    this.resize();
  }

  get cssWidth(): number {
    return this.cssW;
  }
  get cssHeight(): number {
    return this.cssH;
  }

  applySettings(s: GraphicsSettings): void {
    const densityChanged = s.pixelDensity !== this.settings.pixelDensity;
    this.settings = { ...s };
    this.renderer.shadowMap.enabled = s.shadows !== 'off';
    if (densityChanged) this.resize();
  }

  setColorblind(mode: ColorblindMode): void {
    this.colorblind = mode;
    const u = this.composite.uniforms;
    u.uCB.value = mode === 'off' ? 0 : 1;
    if (mode !== 'off') {
      const m = CB_SIM[mode];
      (u.uCBSim.value as THREE.Matrix3).set(m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8]);
    }
  }

  get colorblindMode(): ColorblindMode {
    return this.colorblind;
  }

  resize(): void {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.cssW = window.innerWidth;
    this.cssH = window.innerHeight;
    const devW = Math.floor(this.cssW * this.dpr);
    const devH = Math.floor(this.cssH * this.dpr);
    this.renderer.setSize(devW, devH, false);
    this.canvas.style.width = this.cssW + 'px';
    this.canvas.style.height = this.cssH + 'px';
    const target = DENSITY_HEIGHT[this.settings.pixelDensity];
    this.scale = Math.max(1, Math.round(devH / target));
    this.lowW = Math.ceil(devW / this.scale);
    this.lowH = Math.ceil(devH / this.scale);
    const w = this.lowW + MARGIN * 2;
    const h = this.lowH + MARGIN * 2;

    this.colorRT?.dispose();
    this.normalRT?.dispose();
    this.bloomA?.dispose();
    this.bloomB?.dispose();
    const depthTexture = new THREE.DepthTexture(w, h);
    depthTexture.type = THREE.FloatType;
    this.colorRT = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthTexture,
      depthBuffer: true,
    });
    this.normalRT = new THREE.WebGLRenderTarget(w, h, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true });
    const bw = Math.max(1, Math.ceil(w / 2));
    const bh = Math.max(1, Math.ceil(h / 2));
    const bopts = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false } as const;
    this.bloomA = new THREE.WebGLRenderTarget(bw, bh, bopts);
    this.bloomB = new THREE.WebGLRenderTarget(bw, bh, bopts);
    const u = this.composite.uniforms;
    u.tColor.value = this.colorRT.texture;
    u.tDepth.value = this.colorRT.depthTexture;
    u.tNormal.value = this.normalRT.texture;
    u.tBloom.value = this.bloomA.texture;
    (u.uSize.value as THREE.Vector2).set(w, h);
    u.uScale.value = this.scale;
  }

  private drawQuad(mat: THREE.Material, target: THREE.WebGLRenderTarget | null): void {
    this.quad.material = mat;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.postScene, this.postCam);
  }

  render(scene: THREE.Scene, rig: IsoCamera): void {
    rig.update(this.lowW, this.lowH, MARGIN);
    const cam = rig.camera;
    const r = this.renderer;
    const s = this.settings;

    // 1. Colour + depth at low resolution.
    cam.layers.enableAll();
    r.setRenderTarget(this.colorRT);
    r.render(scene, cam);

    // 2. View-space normals for crease highlights (FX layer excluded).
    if (s.outlines === 'full') {
      cam.layers.set(0);
      const bg = scene.background;
      const fog = scene.fog;
      scene.background = null;
      scene.fog = null;
      scene.overrideMaterial = this.normalMat;
      r.setRenderTarget(this.normalRT);
      r.setClearColor(0x8080ff, 1);
      r.clear();
      r.render(scene, cam);
      scene.overrideMaterial = null;
      scene.background = bg;
      scene.fog = fog;
      cam.layers.enableAll();
    }

    // 3. Bloom (half of low-res, cheap).
    if (s.bloom) {
      this.extract.uniforms.tColor.value = this.colorRT.texture;
      this.drawQuad(this.extract, this.bloomA);
      for (let i = 0; i < 2; i++) {
        this.blur.uniforms.tInput.value = this.bloomA.texture;
        (this.blur.uniforms.uDir.value as THREE.Vector2).set(1 / this.bloomA.width, 0);
        this.drawQuad(this.blur, this.bloomB);
        this.blur.uniforms.tInput.value = this.bloomB.texture;
        (this.blur.uniforms.uDir.value as THREE.Vector2).set(0, 1 / this.bloomA.height);
        this.drawQuad(this.blur, this.bloomA);
      }
    }

    // 4. Composite + upscale to the screen.
    const u = this.composite.uniforms;
    (u.uOffset.value as THREE.Vector2).copy(rig.subpixel);
    (u.uOrigin.value as THREE.Vector2).copy(rig.pixelOrigin);
    u.uOutline.value = s.outlines === 'off' ? 0 : s.outlines === 'silhouette' ? 1 : 2;
    u.uDepthRange.value = cam.far - cam.near;
    u.uEdgeThreshold.value = Math.max(0.35, rig.pixelSize * 3);
    u.uBloom.value = s.bloom ? 0.55 : 0;
    u.uDither.value = s.dithering ? 1 : 0;
    u.uGrade.value = s.colorGrading ? 1 : 0;
    (u.uTint.value as THREE.Color).copy(this.grade.tint);
    u.uSaturation.value = this.grade.saturation;
    u.uContrast.value = this.grade.contrast;
    u.uVignette.value = s.colorGrading ? this.grade.vignette : 0;
    u.uBrightness.value = s.brightness;
    u.uFlash.value = this.flash * this.flashScale;
    const bl = this.blastLevel(performance.now());
    (u.uBlast.value as THREE.Vector4).set(bl.x, bl.y, bl.z, bl.w);
    (u.uBlastAt.value as THREE.Vector2).set(this.blastX, this.blastY);
    u.uFade.value = this.fade;
    u.uFadeType.value = this.fadeType;
    (u.uFadeColor.value as THREE.Color).copy(this.fadeColor);
    this.drawQuad(this.composite, null);
  }

  /** Copies the current frame into a small JPEG data URL (save thumbnails, phone photos). */
  capture(scene: THREE.Scene, rig: IsoCamera, width = 192): string {
    this.render(scene, rig);
    const c = document.createElement('canvas');
    const aspect = this.canvas.height / this.canvas.width;
    c.width = width;
    c.height = Math.round(width * aspect);
    const ctx = c.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.canvas, 0, 0, c.width, c.height);
    try {
      return c.toDataURL('image/jpeg', 0.72);
    } catch {
      return '';
    }
  }

  dispose(): void {
    this.renderer.dispose();
  }
}

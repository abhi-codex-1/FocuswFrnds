import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { HALL, hall, polar, type Seat } from './layout';
import { BACKDROP, HallModel, type PaintState, type Sitter } from './model';

export type ViewMode = PaintState['mode'];
export type Quality = 'high' | 'low';
export type SectionSide = 'front' | 'back';
export interface Hover { section: number; seat: Seat | null; x: number; y: number }
interface Callbacks {
  onMode(mode: ViewMode, section: number | null, seat: Seat | null): void;
  onHover(h: Hover | null): void;
  onZoom(zoom: number): void;
}

/** Layout size of the page on the screen, except for a video being watched (see placeScreen). */
const SCREEN_PX = { width: 1280, height: 720 };
export const ZOOM = { min: 0.6, max: 1.5 };

const ORBIT_FOV = 42;
const ORBIT_LENS = { half: Math.tan(THREE.MathUtils.degToRad(ORBIT_FOV / 2)), x: 0, y: 0 };
/** Wider, as the eye takes in a room from its doorway. */
const ENTRANCE_LENS = { half: Math.tan(THREE.MathUtils.degToRad(56 / 2)), x: 0, y: 0 };
const MAX_YAW = 1.9;
const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const clamp = THREE.MathUtils.clamp;
const mix = (a: Lens, b: Lens, t: number): Lens => ({
  half: a.half + (b.half - a.half) * t, x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t,
});
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A dark room with a little warmth in the middle, instead of flat black round the model. */
function backdrop(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(256, 230, 20, 256, 256, 360);
  r.addColorStop(0, '#2b1c25');
  r.addColorStop(0.55, '#140e13');
  r.addColorStop(1, BACKDROP);
  g.fillStyle = r;
  g.fillRect(0, 0, 512, 512);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * What the camera takes in, in tangents: half the picture's height, and how far its middle is
 * shifted off the camera's axis.
 */
interface Lens { half: number; x: number; y: number }

interface Flight {
  path: THREE.Curve<THREE.Vector3>;
  t: number;
  duration: number;
  q0: THREE.Quaternion;
  q1: THREE.Quaternion;
  lens0: Lens;
  lens1: Lens;
  done(): void;
}

/**
 * The 3D hall: overview -> section -> seat, after github.com/whoistorres/stadium-seat-view (MIT).
 *
 * The screen is a real DOM element laid over the canvas and bent to match (see placeScreen).
 * That is what lets a YouTube player, which can't be drawn into WebGL, sit on the wall in
 * perspective and stay clickable. Sightlines keep chairs from ever needing to cover it.
 */
export class HallView {
  readonly screenEl = document.createElement('div');
  private readonly renderer: THREE.WebGLRenderer;
  private readonly layer = document.createElement('div');
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(ORBIT_FOV, 1, 0.1, 600);
  private readonly controls: OrbitControls;
  private readonly model: HallModel;
  private readonly ray = new THREE.Raycaster();
  private readonly observer: ResizeObserver;
  private readonly composer: EffectComposer;
  private bloom: boolean;
  /** Materials are ready to draw. Until then nothing is drawn, rather than freezing the page to prepare them. */
  private ready = false;
  /** Covered by the front page: nothing to draw. */
  private paused = false;
  private reflections: THREE.Texture | null = null;
  private gone = false;
  /** At the entrance: standing at the back of the balcony, looking at the curtain. */
  private inside = true;
  /** The camera moved only by the slow idle drift, which needn't be drawn every frame. */
  private idle = false;
  private lastDraw = 0;

  private mode: ViewMode = 'orbit';
  private focused: number | null = null;
  private seat: Seat | null = null;
  private hover: { section: number; seat: Seat | null } | null = null;
  private flight: Flight | null = null;
  private look = { yaw: 0, pitch: 0, toYaw: 0, toPitch: 0 };
  private zoom = 1;
  private lens: Lens = ENTRANCE_LENS;
  private down: { id: number; x: number; y: number; lx: number; ly: number; t: number } | null = null;
  private pointer: { x: number; y: number } | null = null;

  private house = { now: 1, to: 1 };
  private glow = { now: 0, to: 0, color: new THREE.Color(), toColor: new THREE.Color() };
  private curtain = { now: 0, to: 0 };
  private drifting = true;
  private trueSize = false;
  private size = { w: 0, h: 0 };

  private frame = 0;
  private last = 0;
  private dirty = true;
  private ratio = 1;
  private slow = 0;
  private name = '';
  private others: Sitter[] = [];

  constructor(private readonly host: HTMLElement, private readonly cb: Callbacks, quality: Quality = 'high') {
    this.bloom = quality === 'high';
    this.model = new HallModel(this.bloom);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.scene.background = backdrop();
    this.scene.add(this.model.root);
    // Lamps, LEDs and the screen's light get a soft glow round them on good graphics.
    this.composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(256, 256), 0.38, 0.5, 1.05));
    this.composer.addPass(new OutputPass());

    const canvas = this.renderer.domElement;
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', 'Cinema hall. You can also choose a seat with the menus beside it.');
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;touch-action:none;opacity:0;transition:opacity .7s ease';
    this.layer.style.cssText = 'position:absolute;inset:0;overflow:hidden;pointer-events:none';
    this.layer.append(this.screenEl);
    host.append(canvas, this.layer);

    // The big screen is a cinema screen: dark in light mode too.
    this.screenEl.dataset.theme = 'dark';
    Object.assign(this.screenEl.style, {
      position: 'absolute', left: '0', top: '0', transformOrigin: '0 0',
      pointerEvents: 'none', opacity: '0', visibility: 'hidden',
    });

    this.controls = new OrbitControls(this.camera, canvas);
    Object.assign(this.controls, {
      enableDamping: true, dampingFactor: 0.08, minDistance: 7, maxDistance: 260,
      // All the way round: from the stage end the seats are seen from the front.
      minPolarAngle: 0.15, maxPolarAngle: 1.38,
      screenSpacePanning: false,
    });
    this.controls.addEventListener('change', this.invalidate);
    this.controls.addEventListener('start', this.settle);

    canvas.addEventListener('pointerdown', this.onDown);
    canvas.addEventListener('pointermove', this.onMove);
    canvas.addEventListener('pointerup', this.onUp);
    canvas.addEventListener('pointercancel', this.onCancel);
    canvas.addEventListener('pointerleave', this.onLeave);

    this.repaint();
    this.camera.aspect = host.clientWidth / Math.max(1, host.clientHeight);
    const [pos, target] = this.entrancePose();
    this.camera.position.copy(pos);
    this.camera.lookAt(target);
    this.controls.target.copy(target);
    this.controls.enabled = false;
    this.observer = new ResizeObserver(this.resize);
    this.observer.observe(host);
    this.prepare();
    this.frame = requestAnimationFrame(this.tick);
  }

  /**
   * Has the browser build every material's shader in the background where it can, so the page
   * never stalls on it. Hidden parts are shown for this, so they don't stall it later when they appear.
   */
  private prepare(): void {
    this.ready = false;
    // Reflections for the gold, only wanted on good graphics.
    if (this.bloom && !this.reflections) {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this.reflections = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      pmrem.dispose();
      this.model.setEnvironment(this.reflections);
    }
    const hidden: THREE.Object3D[] = [];
    this.scene.traverse((o) => {
      if (!o.visible) {
        hidden.push(o);
        o.visible = true;
      }
    });
    const was = this.renderer.getRenderTarget();
    // The glow pass draws the hall into its own buffer, which needs its own build of each shader.
    if (this.bloom) this.renderer.setRenderTarget(this.composer.readBuffer);
    const done = this.renderer.compileAsync(this.scene, this.camera).catch(() => {});
    this.renderer.setRenderTarget(was);
    for (const o of hidden) o.visible = false;
    void done.then(() => {
      if (this.gone) return;
      this.ready = true;
      this.dirty = true;
      this.renderer.domElement.style.opacity = '1';
    });
  }

  /* ---------- commands ---------- */

  setName(name: string): void {
    this.name = name;
  }

  /** Glows round the seats of the people talking. */
  setTalking(seats: Seat[]): void {
    this.model.setTalking(new Set(seats));
    this.repaint();
  }

  setOthers(others: Sitter[]): void {
    this.others = others;
    this.seatPeople();
    this.repaint();
  }

  /** Give up the seat and go back to looking at the whole hall. */
  standUp(): void {
    this.entrance();
    this.seat = null;
    this.curtain.to = 0;
    this.seatPeople();
    this.repaint();
  }

  private seatPeople(): void {
    const me = this.seat ? [{ seat: this.seat, name: this.name, mine: true }] : [];
    this.model.setSitters([...this.others, ...me]);
  }

  /**
   * Back to the back of the hall, where going into a room flies in from. Unseen: the front page
   * covers the hall until then, so the camera is simply put there.
   */
  entrance(): void {
    const [pos, target] = this.entrancePose();
    this.begin('orbit', null);
    this.inside = true;
    this.flight = null;
    this.camera.position.copy(pos);
    this.camera.lookAt(target);
    this.controls.target.copy(target);
    this.setLens(ENTRANCE_LENS);
    this.repaint();
  }

  overview(): void {
    const [pos, target] = this.overviewPose();
    this.flyToOrbit(pos, target, 'orbit', null);
  }

  /** Which side a section is looked at from: the front shows the seats' faces, behind shows their view. */
  private side: SectionSide = 'front';

  setSectionSide(side: SectionSide): void {
    this.side = side;
    if (this.mode === 'section' && this.focused !== null && !this.flight) this.goSection(this.focused);
  }

  goSection(si: number): void {
    const s = hall.sections[si];
    const rows = hall.rows.filter((r) => r.tier === s.tier);
    const first = rows[0], last = rows[rows.length - 1];
    const a = (s.a0 + s.a1) / 2;
    const [x, z] = polar((first.r + last.r) / 2, a);
    const target = new THREE.Vector3(x, (first.y + last.y) / 2 + 0.4, z);
    const width = (s.a1 - s.a0) * last.r;
    const half = Math.tan(THREE.MathUtils.degToRad(ORBIT_FOV / 2));
    const dist = Math.max((width * 0.62) / (half * this.camera.aspect), ((last.r - first.r) * 0.72) / half, 11);
    // From in front and above, facing the seats; or from behind and above, with the screen they look at.
    const out = this.side === 'front' ? -dist * 0.55 : dist * 0.66;
    const pos = target.clone().add(new THREE.Vector3(Math.sin(a) * out, dist * (this.side === 'front' ? 0.85 : 0.75), Math.cos(a) * out));
    this.flyToOrbit(pos, target, 'section', si);
  }

  isTaken(seat: Seat): boolean {
    return this.others.some((o) => o.seat === seat);
  }

  goSeat(seat: Seat): void {
    if (this.isTaken(seat)) return;
    const eye = this.eye(seat);
    const from = this.camera.position.clone();
    const hop = this.mode === 'seat' && from.distanceTo(eye) < 6;
    const over = from.clone().add(eye).multiplyScalar(0.5);
    if (hop) over.y = Math.max(from.y, eye.y) + 0.5;
    else {
      const [x, z] = polar(Math.hypot(seat.x, seat.z - HALL.apexZ) + 5, seat.angle);
      over.set(x, eye.y + 8, z);
    }
    this.look = { yaw: 0, pitch: 0, toYaw: 0, toPitch: 0 };
    this.seat = seat;
    this.seatPeople();
    this.begin('seat', seat.section);
    this.repaint();
    const path = new THREE.QuadraticBezierCurve3(from, over, eye);
    this.fly(path, this.seatPose(), this.seatLens(seat), hop ? 0.4 : undefined, () => {
      this.curtain.to = 1;
    });
  }

  setZoom(z: number): void {
    this.zoom = clamp(z, ZOOM.min, ZOOM.max);
    this.cb.onZoom(this.zoom);
  }

  recentre(): void {
    this.look.toYaw = this.look.toPitch = 0;
  }

  setAtmosphere(house: number, color: string, glow: number): void {
    this.house.to = house;
    this.glow.toColor.set(color);
    this.glow.to = glow;
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    this.dirty = true;
  }

  setQuality(q: Quality): void {
    if (this.bloom !== (q === 'high')) {
      this.bloom = q === 'high';
      this.model.setDetail(this.bloom);
      this.prepare();
    }
    this.applyRatio(Math.min(devicePixelRatio, q === 'high' ? 1.5 : 1.2));
  }

  dispose(): void {
    this.gone = true;
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    this.controls.dispose();
    this.composer.dispose();
    this.reflections?.dispose();
    this.model.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.layer.remove();
  }

  /* ---------- camera ---------- */

  /** Stop the slow turn behind the welcome card. */
  private readonly settle = () => {
    this.drifting = false;
  };

  private overviewPose(): [THREE.Vector3, THREE.Vector3] {
    // Halfway between the stage and the back wall.
    const [, back] = polar(hall.backR, 0);
    const target = new THREE.Vector3(0, 4.5, back / 2);
    // Close enough that the hall fills the picture. Further back on narrow windows so it still fits.
    // Measured from the page: the camera's own aspect lags one resize behind.
    const k = Math.max(1, (1.5 * this.host.clientHeight) / Math.max(1, this.host.clientWidth));
    return [target.clone().add(new THREE.Vector3(18, 35, 37).multiplyScalar(k)), target];
  }

  /** From the back of the balcony, the whole hall between you and the curtain. */
  private entrancePose(): [THREE.Vector3, THREE.Vector3] {
    const last = hall.rows[hall.rows.length - 1];
    const [, z] = polar(hall.backR - 0.8, 0);
    const pos = new THREE.Vector3(0, last.y + HALL.eye + 2.6, z);
    // Narrow windows look a little lower, at the stage rather than over it.
    const tall = this.host.clientHeight > this.host.clientWidth;
    return [pos, new THREE.Vector3(0, HALL.screen.bottom + HALL.screen.height * (tall ? 0.3 : 0.42), 0)];
  }

  private eye(s: Seat): THREE.Vector3 {
    return new THREE.Vector3(s.x, s.y + HALL.eye, s.z);
  }

  /** Straight ahead, square to the screen, plus wherever the user has turned to look. */
  private seatPose(): THREE.Quaternion {
    return new THREE.Quaternion().setFromEuler(new THREE.Euler(this.look.pitch, this.look.yaw, 0, 'YXZ'));
  }

  /**
   * Fits the whole screen from this seat, with chairs below it. The camera stays square to the
   * screen and the picture is shifted sideways instead of turned, the way architects photograph
   * buildings, so the screen is an upright rectangle from every seat, easy to read and never
   * needing a video to be drawn at a slant.
   */
  private seatLens(s: Seat): Lens {
    const { width, height, bottom } = HALL.screen;
    const eye = this.eye(s);
    // The screen nearly fills the width, with the curtains' edges, the valance and the rows in front round it.
    const tall = Math.max((width * 1.2) / this.camera.aspect, height * 1.38) / this.zoom;
    const above = clamp((tall - height) / 2, -height, height * 0.13);
    const middle = bottom + height + above - tall / 2;
    return { half: tall / 2 / eye.z, x: -eye.x / eye.z, y: (middle - eye.y) / eye.z };
  }

  private setLens(l: Lens): void {
    this.lens = l;
    const cam = this.camera;
    const w = this.host.clientWidth, h = this.host.clientHeight;
    cam.fov = THREE.MathUtils.radToDeg(2 * Math.atan(l.half));
    // Also updates the projection.
    if (l.x || l.y) cam.setViewOffset(w, h, (l.x / l.half) * (h / 2), (-l.y / l.half) * (h / 2), w, h);
    else cam.clearViewOffset();
  }

  private begin(mode: ViewMode, section: number | null): void {
    this.drifting = false;
    this.inside = false;
    this.controls.enabled = false;
    this.mode = mode;
    this.focused = section;
    this.down = null;
    this.setHover(null);
    // Clickable only from a seat: elsewhere the screen must not swallow drags and clicks.
    this.screenEl.style.pointerEvents = mode === 'seat' ? 'auto' : 'none';
    this.cb.onMode(mode, section, this.seat);
  }

  private flyToOrbit(pos: THREE.Vector3, target: THREE.Vector3, mode: ViewMode, section: number | null): void {
    const from = this.camera.position.clone();
    const over = from.clone().add(pos).multiplyScalar(0.5);
    // From a seat or the entrance, rise over the rows rather than fly through them.
    const wasInside = this.inside;
    if (this.mode === 'seat' || wasInside) over.y = Math.max(from.y, pos.y) + 3;
    this.begin(mode, section);
    // The section numbers wait until the hall is seen from above: on the way they'd fill the picture.
    this.inside = wasInside;
    this.repaint();
    const m = new THREE.Matrix4().lookAt(pos, target, THREE.Object3D.DEFAULT_UP);
    const q1 = new THREE.Quaternion().setFromRotationMatrix(m);
    this.fly(new THREE.QuadraticBezierCurve3(from, over, pos), q1, ORBIT_LENS, undefined, () => {
      this.inside = false;
      this.repaint();
      this.controls.target.copy(target);
      this.controls.enabled = true;
      this.controls.update();
    });
  }

  /** A new flight simply takes over from wherever the last one had got to. */
  private fly(
    path: THREE.Curve<THREE.Vector3>, q1: THREE.Quaternion, lens: Lens, duration: number | undefined, done: () => void,
  ): void {
    this.flight = {
      path, q1, done, t: 0,
      duration: still() ? 0.01 : (duration ?? clamp(0.9 + path.getLength() / 60, 1.1, 2.3)),
      q0: this.camera.quaternion.clone(), lens0: this.lens, lens1: lens,
    };
  }

  /* ---------- frame ---------- */

  private readonly invalidate = () => {
    this.dirty = true;
  };

  private repaint(): void {
    this.model.paint({
      mode: this.mode, inside: this.inside, focused: this.focused,
      hovered: this.hover?.section ?? null, hoveredSeat: this.hover?.seat ?? null,
    });
    this.invalidate();
  }

  /**
   * Draws only when something moved. A study session is mostly a still picture, so a laptop on
   * battery shouldn't be rendering it sixty times a second.
   */
  private readonly tick = (now: number) => {
    this.frame = requestAnimationFrame(this.tick);
    if (this.paused) {
      this.last = 0;
      return;
    }
    const gap = this.last ? (now - this.last) / 1000 : 0.016;
    const dt = Math.min(0.05, gap);
    this.last = now;

    if (this.pointer) {
      const p = this.pointer;
      this.pointer = null;
      this.pick(p.x, p.y);
    }
    const moving = this.moveCamera(dt);
    const fading = this.fade(dt);
    if ((!this.dirty && !moving && !fading) || !this.ready) return;
    // Idle drift is slow enough that 30 frames a second looks the same, at half the work.
    if (this.idle && !this.dirty && !fading && now - this.lastDraw < 30) return;
    this.lastDraw = now;
    this.draw();

    // Struggling while animating: draw fewer pixels.
    this.slow = moving && gap > 0.03 && gap < 0.3 ? this.slow + 1 : Math.max(0, this.slow - 0.5);
    // Struggling: first drop the glow, which costs the most for the least, then draw fewer pixels.
    if (this.slow > 25 && (this.bloom || this.ratio > 0.6)) {
      this.slow = 0;
      if (this.bloom) {
        this.bloom = false;
        this.prepare();
      } else this.applyRatio(Math.max(0.6, this.ratio - 0.2));
    }
  };

  private draw(): void {
    this.dirty = false;
    if (this.bloom) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
    this.placeScreen();
  }

  /** Give the screen's page its real on-screen size while someone sits and watches. For video. */
  setTrueSize(on: boolean): void {
    this.trueSize = on;
    this.draw();
  }

  /**
   * Lay the DOM element exactly over the 3D screen, with the same perspective.
   *
   * A YouTube player shades itself with two halves that meet in the middle, and squeezing it to
   * an in-between size leaves a dark line where they overlap. So when the view is at rest, a
   * video isn't scaled at all: it is laid out at the size it appears, on whole device pixels,
   * with its middle on one too. The black screen behind hides the pixel or two this trims off.
   */
  private placeScreen(): void {
    const { width, height, bottom } = HALL.screen;
    const w = this.host.clientWidth, h = this.host.clientHeight;
    const el = this.screenEl;
    const e = new THREE.Matrix4().multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse).elements;
    // Hidden from behind the screen, and when any corner of it is behind the camera.
    const depth = (x: number, y: number) => e[3] * x + e[7] * y + e[15];
    const show = this.camera.position.z > 0.5
      && [[-width / 2, bottom], [width / 2, bottom], [-width / 2, bottom + height], [width / 2, bottom + height]].every(([x, y]) => depth(x, y) > 0.05);
    el.style.display = show ? '' : 'none';
    if (!show) return;

    /** Pixel position on the page, times w, for a direction (o = 0) or a point (o = 1) on the screen's plane. */
    const project = (x: number, y: number, o: number): [number, number, number] => {
      const cx = e[0] * x + e[4] * y + e[12] * o, cy = e[1] * x + e[5] * y + e[13] * o, cw = e[3] * x + e[7] * y + e[15] * o;
      return [((cx + cw) * w) / 2, ((cw - cy) * h) / 2, cw];
    };
    const [ox, oy, ow] = project(-width / 2, bottom + height, 1);

    const l = this.look;
    const still = this.mode === 'seat' && !this.flight && !l.yaw && !l.pitch && !l.toYaw && !l.toPitch;
    if (this.trueSize && still) {
      const [ax, ay, aw] = project(width / 2, bottom, 1);
      const left = ox / ow, top = oy / ow, wide = ax / aw - left, tall = ay / aw - top;
      const dpr = devicePixelRatio;
      const off = (px: number) => Math.abs(px * dpr - Math.round(px * dpr));
      let H = Math.floor(tall);
      for (let c = H, best = 1; c > tall - 24 && best > 0.01; c--) {
        if (off(c / 2) < best - 0.005) [H, best] = [c, off(c / 2)];
      }
      const W = Math.round((H * 16) / 9);
      const snap = (px: number) => Math.round(px * dpr) / dpr;
      this.sizeScreen(W, H);
      el.style.transform = `translate(${snap(left + (wide - W) / 2)}px, ${snap(top + (tall - H) / 2)}px)`;
      return;
    }
    if (!this.trueSize) this.sizeScreen(SCREEN_PX.width, SCREEN_PX.height);
    const [ux, uy, uw] = project(width / this.size.w, 0, 0);
    const [vx, vy, vw] = project(0, -height / this.size.h, 0);
    const m = [ux, uy, 0, uw, vx, vy, 0, vw, 0, 0, ow, 0, ox, oy, 0, ow].map((n) => +(n / ow).toFixed(10));
    el.style.transform = `matrix3d(${m.join()})`;
  }

  private sizeScreen(w: number, h: number): void {
    if (this.size.w === w && this.size.h === h) return;
    this.size = { w, h };
    this.screenEl.style.width = `${w}px`;
    this.screenEl.style.height = `${h}px`;
  }

  private moveCamera(dt: number): boolean {
    const cam = this.camera;
    const f = this.flight;
    this.idle = false;
    if (f) {
      f.t = Math.min(1, f.t + dt / f.duration);
      const s = ease(f.t);
      f.path.getPoint(s, cam.position);
      cam.quaternion.slerpQuaternions(f.q0, f.q1, ease(Math.min(1, s * 1.1)));
      this.setLens(mix(f.lens0, f.lens1, s));
      if (f.t >= 1) {
        this.flight = null;
        f.done();
      }
      return true;
    }
    // At the entrance the camera waits, hidden, for the flight into the room.
    if (this.inside) return false;
    if (this.mode !== 'seat' || !this.seat) {
      if (this.drifting && !still()) {
        const c = this.controls.target;
        const p = cam.position.clone().sub(c).applyAxisAngle(THREE.Object3D.DEFAULT_UP, -dt * 0.035);
        if (Math.atan2(p.x, p.z) > -0.55) cam.position.copy(c).add(p);
        this.idle = true;
      }
      return this.controls.update();
    }
    const l = this.look;
    const to = this.seatLens(this.seat), now = this.lens;
    const gap = Math.abs(l.toYaw - l.yaw) + Math.abs(l.toPitch - l.pitch)
      + Math.abs(to.half - now.half) + Math.abs(to.x - now.x) + Math.abs(to.y - now.y);
    if (gap === 0) return false;
    // Land exactly, so the view counts as at rest.
    if (gap < 1e-3) {
      l.yaw = l.toYaw;
      l.pitch = l.toPitch;
      this.setLens(to);
      cam.quaternion.copy(this.seatPose());
      return true;
    }
    const k = 1 - Math.exp(-dt * 16);
    l.yaw += (l.toYaw - l.yaw) * k;
    l.pitch += (l.toPitch - l.pitch) * k;
    this.setLens(mix(now, to, k));
    cam.quaternion.copy(this.seatPose());
    return true;
  }

  private fade(dt: number): boolean {
    const g = this.glow;
    const go = (v: { now: number; to: number }, rate: number): boolean => {
      const d = v.to - v.now;
      if (d === 0) return false;
      v.now = Math.abs(d) < 0.003 || still() ? v.to : v.now + d * (1 - Math.exp(-dt * rate));
      return true;
    };
    const house = go(this.house, 2.2);
    const glow = go(g, 3);
    const tint = !g.color.equals(g.toColor);
    if (tint) {
      const d = Math.abs(g.color.r - g.toColor.r) + Math.abs(g.color.g - g.toColor.g) + Math.abs(g.color.b - g.toColor.b);
      if (d < 0.01) g.color.copy(g.toColor);
      else g.color.lerp(g.toColor, 1 - Math.exp(-dt * 4));
    }
    const curtain = this.curtain.now !== this.curtain.to;
    if (curtain) {
      this.curtain.now = still() ? this.curtain.to : clamp(this.curtain.to, this.curtain.now - dt / 1.9, this.curtain.now + dt / 1.9);
      this.model.setCurtain(ease(this.curtain.now));
    }
    if (house) this.model.setHouse(this.house.now);
    if (!house && !glow && !tint && !curtain) return false;
    // The page lies over the canvas, so it may only light up once the curtain is out of its way.
    const lit = clamp((this.curtain.now - 0.8) / 0.2, 0, 1);
    this.screenEl.style.opacity = String(lit);
    this.screenEl.style.visibility = lit > 0 ? 'visible' : 'hidden';
    this.model.setScreenGlow(g.color, g.now * lit);
    return true;
  }

  private readonly resize = () => {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    if (this.mode === 'seat' && this.seat && !this.flight) this.lens = this.seatLens(this.seat);
    this.setLens(this.lens);
    // Resizing clears the canvas after this frame's tick has run; redraw now or it flashes.
    this.draw();
  };

  private applyRatio(r: number): void {
    this.ratio = r;
    this.renderer.setPixelRatio(r);
    this.composer.setPixelRatio(r);
    this.draw();
  }

  /* ---------- pointer ---------- */

  private hit(x: number, y: number): { section: number; seat: Seat | null } | null {
    const r = this.host.getBoundingClientRect();
    const ndc = new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2);
    this.ray.setFromCamera(ndc, this.camera);
    const sheet = this.ray.intersectObjects(this.model.proxies, false)[0];
    if (!sheet) return null;
    const section = sheet.object.userData.section as number;
    if (this.mode === 'orbit') return { section, seat: null };
    const exact = this.ray.intersectObject(this.model.seatMeshes[section], false)[0];
    if (exact?.instanceId !== undefined) return { section, seat: hall.sections[section].seats[exact.instanceId] };
    let best: Seat | null = null, bestD = 1;
    for (const s of hall.sections[section].seats) {
      const d = Math.hypot(s.x - sheet.point.x, s.y + 0.6 - sheet.point.y, s.z - sheet.point.z);
      if (d < bestD) [best, bestD] = [s, d];
    }
    return { section, seat: best };
  }

  private pick(x: number, y: number): void {
    const h = this.flight ? null : this.hit(x, y);
    this.setHover(h);
    if (h) this.cb.onHover({ ...h, x, y });
  }

  private setHover(h: { section: number; seat: Seat | null } | null): void {
    this.renderer.domElement.style.cursor = h?.seat && this.isTaken(h.seat) ? 'not-allowed' : h ? 'pointer' : this.mode === 'seat' ? 'grab' : '';
    if (!h && this.hover) this.cb.onHover(null);
    if (h?.section === this.hover?.section && h?.seat === this.hover?.seat) return;
    this.hover = h;
    this.repaint();
  }

  private readonly onDown = (e: PointerEvent) => {
    if (!e.isPrimary) return this.onCancel();
    this.down = { id: e.pointerId, x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, t: performance.now() };
    if (this.mode === 'seat') this.renderer.domElement.setPointerCapture(e.pointerId);
  };

  private readonly onMove = (e: PointerEvent) => {
    const d = this.down;
    if (!d) {
      if (e.pointerType === 'mouse') this.pointer = { x: e.clientX, y: e.clientY };
      return;
    }
    if (e.pointerId !== d.id) return;
    if (this.hover) this.setHover(null);
    if (this.mode !== 'seat' || this.flight) return;
    // Grab the world: it follows the pointer, so the head turns the other way.
    const per = (2 * Math.atan(this.lens.half)) / this.host.clientHeight;
    this.look.toYaw = clamp(this.look.toYaw + (e.clientX - d.lx) * per, -MAX_YAW, MAX_YAW);
    this.look.toPitch = clamp(this.look.toPitch + (e.clientY - d.ly) * per, -0.9, 0.9);
    d.lx = e.clientX;
    d.ly = e.clientY;
  };

  private readonly onUp = (e: PointerEvent) => {
    const d = this.down;
    this.down = null;
    if (!d || d.id !== e.pointerId || e.button > 0 || this.flight) return;
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6 || performance.now() - d.t > 700) return;
    const h = this.hit(e.clientX, e.clientY);
    if (!h) return;
    if (this.mode === 'orbit') this.goSection(h.section);
    else if (h.seat && this.isTaken(h.seat)) return;
    else if (h.seat && !(this.mode === 'seat' && h.seat === this.seat)) this.goSeat(h.seat);
    else if (!h.seat && this.mode === 'section') this.goSection(h.section);
  };

  private readonly onCancel = () => {
    this.down = null;
  };

  private readonly onLeave = () => {
    this.pointer = null;
    this.setHover(null);
  };

}

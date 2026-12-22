import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HALL, hall, polar, type Seat } from './layout';

export const BACKDROP = '#0c0a0d';
export const TIER_COLORS = ['#a3303c', '#b8743f', '#7a4874'];

const LED = new THREE.Color('#ffb765');
type V3 = [number, number, number];

/** Collects flat quads (counter-clockwise from the visible side) into one geometry. */
class Quads {
  private pos: number[] = [];
  private col: number[] = [];
  private idx: number[] = [];
  private readonly c = new THREE.Color();

  /** `top` shades the last two corners, for a cheap light falloff up a wall. */
  add(a: V3, b: V3, c: V3, d: V3, color: string, top = 1): void {
    const n = this.pos.length / 3;
    this.pos.push(...a, ...b, ...c, ...d);
    this.c.set(color);
    for (const k of [1, 1, top, top]) this.col.push(this.c.r * k, this.c.g * k, this.c.b * k);
    this.idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }

  /** Flat ring sector facing up (or down). */
  floor(r0: number, r1: number, y: number, a0: number, a1: number, color: string, down = false): void {
    this.arc(a0, a1, (p, q) => {
      const [ax, az] = polar(r0, p), [bx, bz] = polar(r0, q), [cx, cz] = polar(r1, q), [dx, dz] = polar(r1, p);
      if (down) this.add([ax, y, az], [bx, y, bz], [cx, y, cz], [dx, y, dz], color);
      else this.add([dx, y, dz], [cx, y, cz], [bx, y, bz], [ax, y, az], color);
    });
  }

  /** Curved wall facing the screen, or away from it when `outward`. */
  wall(r: number, y0: number, y1: number, a0: number, a1: number, color: string, outward = false, top = 1): void {
    this.arc(a0, a1, (p, q) => {
      const [ax, az] = polar(r, p), [bx, bz] = polar(r, q);
      if (outward) this.add([ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az], color, top);
      else this.add([bx, y0, bz], [ax, y0, az], [ax, y1, az], [bx, y1, bz], color, top);
    });
  }

  /** Straight wall along a side of the hall. */
  side(angle: number, r0: number, r1: number, y0: number, y1: number, color: string, outward = false, top = 1): void {
    const [ax, az] = polar(r0, angle), [bx, bz] = polar(r1, angle);
    const right = angle > 0;
    if (right !== outward) this.add([ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az], color, top);
    else this.add([bx, y0, bz], [ax, y0, az], [ax, y1, az], [bx, y1, bz], color, top);
  }

  private arc(a0: number, a1: number, fn: (p: number, q: number) => void): void {
    const n = Math.max(1, Math.ceil((a1 - a0) / 0.035));
    for (let i = 0; i < n; i++) fn(a0 + ((a1 - a0) * i) / n, a0 + ((a1 - a0) * (i + 1)) / n);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    return g;
  }
}

/** Paints a whole geometry one brightness, so one instance colour can tint velvet and leave the frame dark. */
function tone(g: THREE.BufferGeometry, k: number): THREE.BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g;
  flat.deleteAttribute('uv');
  flat.setAttribute('color', new THREE.Float32BufferAttribute(new Array(flat.getAttribute('position').count * 3).fill(k), 3));
  return flat;
}

/** Curves a part round the person sitting in it: its sides come forward. */
function wrap(g: THREE.BufferGeometry, halfWidth: number, by: number): THREE.BufferGeometry {
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + by * (p.getX(i) / halfWidth) ** 2);
  return g;
}

/**
 * Cinema chair: origin on the floor, local +Z towards the screen. Velvet parts are bright in the
 * vertex colours, so the tier colour shows on them; arms, shell and base stay dark.
 * `fine` is the rounded one for good graphics; the plain one keeps phones fast.
 */
function chairGeometry(fine: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const box = (w: number, h: number, d: number, round: number, segments = 2) =>
    fine ? new RoundedBoxGeometry(w, h, d, segments, round) : new THREE.BoxGeometry(w, h, d);
  const put = (g: THREE.BufferGeometry, k: number) => parts.push(tone(g, k));
  // Only the padded parts are rounded: the hard parts are plain boxes, which cost almost nothing.
  const plain = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
  // Cushion, tipped back a little.
  put(box(0.5, 0.15, 0.5, 0.06, 2).rotateX(-0.07).translate(0, 0.45, 0.07), 1);
  // Backrest, its sides brought forward round the sitter, and a thicker top.
  put(wrap(box(0.5, 0.74, 0.17, 0.07, 2), 0.25, 0.05).rotateX(-0.2).translate(0, 0.87, -0.23), 0.9);
  // Hard shell on the back, which is what the row behind looks at.
  put(plain(0.55, 0.8, 0.05).rotateX(-0.2).translate(0, 0.86, -0.33), 0.17);
  for (const x of [-0.3, 0.3]) {
    put(box(0.07, 0.05, 0.5, 0.025, 1).translate(x, 0.68, 0.03), 0.12);
    put(plain(0.05, 0.64, 0.42).translate(x, 0.34, -0.02), 0.08);
  }
  put(plain(0.42, 0.3, 0.32).translate(0, 0.19, -0.02), 0.07);
  return mergeGeometries(parts);
}

function instanced(geometry: THREE.BufferGeometry, material: THREE.Material, at: THREE.Matrix4[]): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, at.length);
  at.forEach((m, i) => mesh.setMatrixAt(i, m));
  mesh.computeBoundingSphere();
  return mesh;
}

/** Transform for something standing at radius r, angle a, turned to face the screen. */
function place(r: number, a: number, y: number, sx = 1, sy = 1, sz = 1): THREE.Matrix4 {
  const [x, z] = polar(r, a);
  return new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), a + Math.PI),
    new THREE.Vector3(sx, sy, sz),
  );
}

/**
 * Pleated velvet. Origin at its outer top corner; it hangs down and runs along +X.
 * Folds vary a little in depth and spacing, and flare towards the floor, as heavy cloth does.
 */
function drape(width: number, height: number, folds: number, depth: number, seed: number): { cloth: THREE.BufferGeometry; hem: THREE.Vector3[] } {
  const across = folds * 12, down = 18;
  const g = new THREE.PlaneGeometry(width, height, across, down).translate(width / 2, -height / 2, 0);
  const p = g.getAttribute('position');
  const colors: number[] = [];
  const hem: THREE.Vector3[] = [];
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) / width, v = -p.getY(i) / height;
    const wave = Math.sin(u * folds * Math.PI * 2 + 0.7 * Math.sin(u * 7.3 + seed));
    const amp = depth * (0.75 + 0.25 * Math.sin(u * 13.1 + seed * 2)) * (1 + 0.45 * v * v);
    p.setZ(i, wave * amp);
    const k = 0.32 + 0.68 * (wave * 0.5 + 0.5) ** 1.4;
    colors.push(k, k, k);
    if (i >= p.count - (across + 1)) hem.push(new THREE.Vector3(p.getX(i), p.getY(i), p.getZ(i)));
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  return { cloth: g, hem };
}

/** One festoon of the valance: deep in the middle, gathered up at both ends, with folds running across it. */
function swag(width: number, height: number, depth: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(width, height, 24, 14).translate(width / 2, -height / 2, 0);
  const p = g.getAttribute('position');
  const colors: number[] = [];
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) / width, v = -p.getY(i) / height;
    const sag = Math.sin(Math.PI * u);
    const fold = Math.sin(v * Math.PI * 7);
    p.setY(i, -v * height * (0.3 + 0.7 * sag));
    p.setZ(i, depth * sag * (0.35 + 0.65 * v) + 0.07 * sag * fold);
    const k = 0.62 + 0.38 * (fold * 0.5 + 0.5);
    colors.push(k, k, k);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  return g;
}

/** Gold fringe: fine strands, drawn rather than modelled. */
function fringeTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 32;
  const g = c.getContext('2d')!;
  for (let x = 0; x < 256; x += 3) {
    g.fillStyle = `hsl(40 ${55 + ((x * 37) % 25)}% ${48 + ((x * 53) % 20)}%)`;
    g.fillRect(x, 0, 2, 26 + ((x * 7) % 6));
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

/** Soft spot of light, for the glow a wall lamp throws on the wall. */
function washTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(32, 64, 0, 32, 64, 64);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.25, 'rgba(255,255,255,.45)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 128);
  return new THREE.CanvasTexture(c);
}

function text(label: string, size: number, fg: string, disc: string): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = disc;
  g.beginPath();
  g.arc(64, 64, 58, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = fg;
  g.font = `800 ${label.length > 1 ? 56 : 78}px "Big Shoulders Variable", sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(label, 64, 69);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthTest: false, toneMapped: false }));
  s.scale.setScalar(size);
  s.renderOrder = 10;
  return s;
}

/** The glow round someone's letter while they talk. One for everyone: only its sprites differ. */
let talkRing: THREE.SpriteMaterial | null = null;
function ringMaterial(): THREE.SpriteMaterial {
  if (talkRing) return talkRing;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.shadowColor = '#ffb21f';
  g.shadowBlur = 12;
  g.strokeStyle = '#ffd36b';
  g.lineWidth = 8;
  for (const r of [44, 56]) {
    g.globalAlpha = r === 44 ? 1 : 0.45;
    g.beginPath();
    g.arc(64, 64, r, 0, Math.PI * 2);
    g.stroke();
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  talkRing = new THREE.SpriteMaterial({ map, depthTest: false, toneMapped: false });
  return talkRing;
}

/** Someone sitting in the hall. */
export interface Sitter { seat: Seat; name: string; mine: boolean }

export interface PaintState {
  mode: 'orbit' | 'section' | 'seat';
  /** Looking from inside the hall, as at the entrance: no labels, and the ceiling cove lit. */
  inside: boolean;
  focused: number | null;
  hovered: number | null;
  hoveredSeat: Seat | null;
}

/** Everything you can see except the page shown on the screen. */
export class HallModel {
  readonly root = new THREE.Group();
  readonly seatMeshes: THREE.InstancedMesh[] = [];
  /** Undrawn sheets over each section: much cheaper to hit-test than every chair. */
  readonly proxies: THREE.Mesh[] = [];
  private readonly labels = new THREE.Group();
  private readonly glowing: { mat: THREE.MeshBasicMaterial; base: THREE.Color; min: number }[] = [];
  private readonly hemi = new THREE.HemisphereLight('#ffe3c7', '#2a1a22', 1);
  private readonly key = new THREE.DirectionalLight('#ffe9d2', 1);
  private readonly spots: THREE.SpotLight[] = [];
  private readonly screenLight = new THREE.PointLight('#ffffff', 0, 0, 1.3);
  private readonly curtains: THREE.Mesh[] = [];
  private readonly sitters = new Map<Seat, Sitter & { marker: THREE.Sprite; ring: THREE.Sprite }>();
  private talking = new Set<Seat>();
  private readonly gold = new THREE.MeshStandardMaterial({ color: '#c99a48', metalness: 0.85, roughness: 0.34 });
  private readonly velvet = new THREE.MeshPhysicalMaterial({
    color: '#8f1c28', vertexColors: true, roughness: 0.82, sheen: 0.8, sheenRoughness: 0.4, sheenColor: '#d9545c', side: THREE.DoubleSide,
  });
  private cove!: THREE.Mesh;
  private chairs: { fine?: THREE.BufferGeometry; plain?: THREE.BufferGeometry } = {};
  /** Each costly material and the flat one that stands in for it on low graphics. */
  private readonly plainOf = new Map<THREE.Material, THREE.Material>();
  private readonly fineOf = new Map<THREE.Material, THREE.Material>();
  private house = 1;

  constructor(fine = true) {
    this.pair(this.gold, new THREE.MeshLambertMaterial({ color: '#b98a42' }));
    this.pair(this.velvet, new THREE.MeshLambertMaterial({ color: '#8f1c28', vertexColors: true, side: THREE.DoubleSide }));
    this.structure();
    this.screenEnd();
    this.aisles();
    this.ceiling();
    this.walls();
    this.seats();
    this.lights();
    this.setCurtain(0);
    this.setHouse(1);
    this.setDetail(fine);
  }

  private pair<M extends THREE.Material>(fine: M, plain: THREE.Material): M {
    this.plainOf.set(fine, plain);
    this.fineOf.set(plain, fine);
    return fine;
  }

  /**
   * Unlit material that follows the house lights, never dropping below `min`. `hdr` makes it
   * brighter than white, so the bloom on good graphics picks it out as a light.
   */
  private glow(min: number, color: THREE.Color = LED, hdr = 2): THREE.MeshBasicMaterial {
    const mat = new THREE.MeshBasicMaterial({ color });
    this.glowing.push({ mat, base: color.clone().multiplyScalar(hdr), min });
    return mat;
  }

  private structure(): void {
    const q = new Quads();
    const strips = new Quads();
    const W = HALL.wallAngle;
    const base = -1.6;
    const { rows, backR } = hall;
    const carpet = '#3b2630', step = '#4a313b', shell = '#1e1820', plaster = '#54303a';

    q.floor(HALL.stage.to, HALL.firstRow, 0, -W, W, carpet);
    for (const s of [-1, 1]) q.side(s * W, HALL.stage.from, HALL.firstRow, base, 0, shell, true);

    rows.forEach((row, i) => {
      const prev = rows[i - 1];
      const end = rows[i + 1]?.r ?? backR;
      q.floor(row.r, end, row.y, -W, W, i % 2 ? carpet : '#402a34');
      if (prev && prev.tier === row.tier) q.wall(row.r, prev.y, row.y, -W, W, step);
      if (prev && prev.tier !== row.tier) {
        // Front of an upper tier: panelled fascia, low parapet, and a strip of light along it.
        const top = row.y + 0.62;
        q.wall(row.r - 0.25, prev.y, top, -W, W, plaster, false, 1.2);
        q.floor(row.r - 0.25, row.r, top, -W, W, '#8a5a3e');
        q.wall(row.r, row.y, top, -W, W, step, true);
        strips.wall(row.r - 0.28, top - 0.3, top - 0.2, -W, W, '#ffffff');
      }
      for (const s of [-1, 1]) q.side(s * W, row.r, end, base, row.y, shell, true);
    });
    const topY = rows[rows.length - 1].y;
    q.wall(backR, base, topY, -W, W, shell, true);

    // Inner walls. Single-sided, so from outside the near ones vanish and the hall is a cutaway.
    const H = HALL.height;
    for (const s of [-1, 1]) {
      q.side(s * W, HALL.stage.from + 3, backR, 0, H, '#1d1319');
      const inner = s * (W - 0.004);
      for (let r = 40.4; r + 3 < backR; r += 3.5) q.side(inner, r, r + 3, 0.6, H - 1.2, plaster, false, 0.4);
      // A dado rail of light along the bottom of the panels.
      strips.side(s * (W - 0.006), 40.4, backR, 0.45, 0.52, '#ffffff', false);
    }
    q.wall(backR, topY, H, -W, W, '#1d1319');
    for (let i = 0; i < 16; i++) {
      const a = -W + ((i + 0.08) * 2 * W) / 16;
      q.wall(backR - 0.1, topY + 0.6, H - 1.2, a, a + (0.84 * 2 * W) / 16, plaster, false, 0.4);
    }

    this.root.add(new THREE.Mesh(q.build(), new THREE.MeshLambertMaterial({ vertexColors: true })));
    const led = this.glow(0.015);
    led.vertexColors = true;
    this.root.add(new THREE.Mesh(strips.build(), led));

    // A line of light along the top of the walls, seen from inside only.
    const pts: THREE.Vector3[] = [];
    const point = (r: number, a: number) => {
      const [x, z] = polar(r, a);
      pts.push(new THREE.Vector3(x, H - 0.5, z));
    };
    point(HALL.stage.from + 3, -(W - 0.02));
    for (let i = 0; i <= 24; i++) point(backR - 0.3, -(W - 0.02) + (i * (W - 0.02)) / 12);
    point(HALL.stage.from + 3, W - 0.02);
    const path = new THREE.CurvePath<THREE.Vector3>();
    for (let i = 1; i < pts.length; i++) path.add(new THREE.LineCurve3(pts[i - 1], pts[i]));
    this.cove = new THREE.Mesh(new THREE.TubeGeometry(path, 260, 0.045, 5), this.glow(0.015, LED, 1.2));
    this.root.add(this.cove);

    // A pool of warm light the model stands in, fading into the dark.
    const disc = new THREE.CircleGeometry(120, 64).rotateX(-Math.PI / 2);
    const near = new THREE.Color('#33232c'), far = new THREE.Color(BACKDROP);
    const cols: number[] = [];
    for (let i = 0; i < disc.getAttribute('position').count; i++) cols.push(...(i === 0 ? near : far).toArray());
    disc.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    const ground = new THREE.Mesh(disc, new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }));
    ground.position.set(0, base, 18);
    this.root.add(ground);
  }

  private screenEnd(): void {
    const { width, height, bottom } = HALL.screen;
    const H = HALL.height;
    const W = HALL.wallAngle;
    const half = -HALL.apexZ * Math.tan(W);
    const mid = bottom + height / 2;
    const flat = (color: string) => new THREE.MeshLambertMaterial({ color });
    const box = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material, round = 0) => {
      const m: THREE.Mesh = new THREE.Mesh(round ? new RoundedBoxGeometry(w, h, d, 2, round) : new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      this.root.add(m);
      return m;
    };
    // The wall behind the stage and the screen's black surround: one-sided, so from the stage end
    // they vanish like the other walls and the seats can be seen from the front.
    const sheet = (w: number, h: number, y: number, z: number, mat: THREE.Material) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
      m.position.set(0, y, z);
      this.root.add(m);
    };
    sheet(half * 2, H + 1.6, (H - 1.6) / 2, -0.35, flat('#22141b'));
    sheet(width + 0.5, height + 0.5, mid, -0.05, new THREE.MeshBasicMaterial({ color: '#050405' }));

    const stage = new Quads();
    stage.floor(HALL.stage.from, HALL.stage.to, HALL.stage.height, -W, W, '#5c3a2a');
    stage.wall(HALL.stage.to, 0, HALL.stage.height, -W, W, '#2c1a22', true);
    this.root.add(new THREE.Mesh(stage.build(), new THREE.MeshLambertMaterial({ vertexColors: true })));
    const lip = new Quads();
    lip.wall(HALL.stage.to + 0.03, 0.72, 0.8, -W, W, '#ffffff', true);
    this.root.add(new THREE.Mesh(lip.build(), this.glow(0.05)));

    // Curtains, each with a gold fringe along its hem.
    const reach = width / 2 + 2.6;
    const tall = height + 2.3;
    const strands = fringeTexture();
    const fringe = this.pair(
      new THREE.MeshStandardMaterial({ map: strands, alphaTest: 0.5, metalness: 0.6, roughness: 0.45, side: THREE.DoubleSide }),
      new THREE.MeshLambertMaterial({ map: strands, alphaTest: 0.5, side: THREE.DoubleSide }),
    );
    for (const s of [-1, 1]) {
      const { cloth, hem } = drape(reach, tall, 11, 0.26, s > 0 ? 1.3 : 4.1);
      const c = new THREE.Mesh(cloth, this.velvet);
      const lifted = hem.map((v) => v.clone().setY(v.y + 0.06));
      const edge = new THREE.CatmullRomCurve3(lifted);
      c.add(new THREE.Mesh(new THREE.TubeGeometry(edge, hem.length * 2, 0.06, 6), this.gold));
      const hang = new THREE.PlaneGeometry(1, 0.34, hem.length - 1, 1);
      const sp = hang.getAttribute('position'), uv = hang.getAttribute('uv');
      for (let i = 0; i < sp.count; i++) {
        const k = i % hem.length, v = hem[k];
        sp.setXYZ(i, v.x, v.y + (i < hem.length ? 0.04 : -0.3), v.z);
        uv.setX(i, (v.x / reach) * 26);
      }
      hang.computeVertexNormals();
      c.add(new THREE.Mesh(hang, fringe));
      c.position.set(s * reach, bottom + height + 1, 0.75);
      c.userData.side = s;
      this.curtains.push(c);
      this.root.add(c);
    }

    // The valance: a pelmet with a row of swags, and tassels where they meet.
    const top = bottom + height + 3.4;
    const n = 7, each = (reach * 2) / n;
    for (let i = 0; i < n; i++) {
      const sw = new THREE.Mesh(swag(each * 1.12, 2.1, 0.55), this.velvet);
      sw.position.set(-reach + i * each - each * 0.06, top - 0.55, 1.3);
      this.root.add(sw);
    }
    const pelmet = box(reach * 2 + 0.4, 0.9, 0.5, 0, top - 0.25, 1.25, this.velvet);
    pelmet.geometry = tone(pelmet.geometry, 0.75);
    box(reach * 2 + 0.5, 0.12, 0.56, 0, top + 0.22, 1.25, this.gold, 0.04);
    box(reach * 2 + 0.5, 0.1, 0.56, 0, top - 0.68, 1.25, this.gold, 0.04);
    const tassel = mergeGeometries([
      new THREE.SphereGeometry(0.11, 12, 8).translate(0, 0.08, 0),
      new THREE.CylinderGeometry(0.035, 0.035, 0.14, 8).translate(0, -0.05, 0),
      new THREE.ConeGeometry(0.15, 0.5, 14, 1, true).rotateX(Math.PI).translate(0, -0.37, 0),
    ].map((g) => g.toNonIndexed()));
    for (let i = 0; i <= n; i++) {
      const t = new THREE.Mesh(tassel, this.gold);
      t.position.set(-reach + i * each, top - 1.05, 1.62);
      this.root.add(t);
    }

    // The gold proscenium: a fluted pilaster each side with a base and a capital, under a cornice.
    const pillarH = top + 0.4;
    for (const s of [-1, 1]) {
      const x = s * (reach + 0.45);
      box(0.9, pillarH, 0.7, x, pillarH / 2, 0.85, new THREE.MeshStandardMaterial({ color: '#3a2418', roughness: 0.6 }));
      box(0.7, pillarH - 1.6, 0.12, x, pillarH / 2, 1.22, this.gold, 0.04);
      for (const f of [-0.2, 0, 0.2]) box(0.07, pillarH - 2.2, 0.06, x + f, pillarH / 2, 1.3, new THREE.MeshStandardMaterial({ color: '#2a1810', roughness: 0.7 }));
      box(1.2, 0.5, 0.95, x, 0.25, 0.9, this.gold, 0.06);
      box(1.25, 0.45, 1, x, pillarH - 0.2, 0.9, this.gold, 0.06);
    }
    box(reach * 2 + 2.4, 0.7, 1.05, 0, top + 0.75, 0.9, this.gold, 0.08);
    box(reach * 2 + 2.1, 0.22, 1.15, 0, top + 0.32, 0.95, this.gold, 0.06);
  }

  private aisles(): void {
    const lights: THREE.Matrix4[] = [];
    const steps: THREE.Matrix4[] = [];
    const per = HALL.sectionsPerTier;
    hall.rows.forEach((row, i) => {
      const prev = hall.rows[i - 1];
      for (let s = 0; s <= per; s++) {
        const a = -HALL.seatAngle + (s * 2 * HALL.seatAngle) / per;
        const w = (HALL.aisle * 0.42) / row.r;
        for (const side of [-1, 1]) lights.push(place(row.r + 0.05, a + side * w, row.y + 0.03));
        if (prev && prev.tier === row.tier) {
          const rise = row.y - prev.y;
          steps.push(place(row.r - 0.2, a, prev.y + rise / 4, HALL.aisle * 0.9, rise / 2, 0.4));
        }
      }
    });
    this.root.add(instanced(new THREE.BoxGeometry(0.16, 0.05, 0.07), this.glow(0.22), lights));
    this.root.add(instanced(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: '#543842' }), steps));
  }

  private ceiling(): void {
    const q = new Quads();
    const dots = new Quads();
    const W = HALL.wallAngle;
    q.floor(HALL.stage.from + 3, hall.backR, HALL.height, -W, W, '#1c1319', true);
    for (let r = 42, k = 0; r < hall.backR; r += 2.4, k++) {
      const n = Math.floor((2 * W * r) / 2.6);
      for (let i = 0; i < n; i++) {
        const a = -W + ((i + (k % 2 ? 0.25 : 0.75)) * 2 * W) / n;
        dots.floor(r, r + 0.13, HALL.height - 0.03, a, a + 0.13 / r, '#ffffff', true);
      }
    }
    this.root.add(new THREE.Mesh(q.build(), new THREE.MeshLambertMaterial({ vertexColors: true })));
    this.root.add(new THREE.Mesh(dots.build(), this.glow(0.01, new THREE.Color('#ffdcae'))));
  }

  /** Wall lamps between the panels, each throwing a soft glow up and down the wall. */
  private walls(): void {
    const lamps: THREE.Matrix4[] = [];
    const washes: THREE.Matrix4[] = [];
    const W = HALL.wallAngle;
    for (const s of [-1, 1]) {
      const a = s * (W - 0.004);
      // The way into the room from this wall.
      const inward = new THREE.Vector3(-s * Math.cos(a), 0, s * Math.sin(a));
      const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(inward.x, inward.z));
      for (let r = 40.4 + 3.25; r + 3 < hall.backR; r += 3.5) {
        const [x, z] = polar(r, a);
        const at = new THREE.Vector3(x, 8, z);
        lamps.push(new THREE.Matrix4().compose(at.clone().addScaledVector(inward, 0.12), turn, new THREE.Vector3(1, 1, 1)));
        washes.push(new THREE.Matrix4().compose(at.clone().addScaledVector(inward, 0.03), turn, new THREE.Vector3(2.4, 7, 1)));
      }
    }
    const shade = new THREE.CylinderGeometry(0.16, 0.24, 0.5, 16, 1, false, -Math.PI / 2, Math.PI);
    this.root.add(instanced(shade, this.glow(0.02, new THREE.Color('#ffd7a3'), 2.6), lamps));
    const glowOnWall = this.glow(0, new THREE.Color('#ff9f57'), 0.55);
    Object.assign(glowOnWall, { map: washTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.root.add(instanced(new THREE.PlaneGeometry(1, 1), glowOnWall, washes));
  }

  private seats(): void {
    // Flat shading is plenty at this size, and far cheaper across a thousand chairs.
    const material = new THREE.MeshLambertMaterial({ vertexColors: true });
    const sheet = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    const geometry = this.chair(true);
    const tables: THREE.Matrix4[] = [];
    hall.sections.forEach((section, si) => {
      const { across, up } = HALL.chairScale;
      const at = section.seats.map((s) => place(Math.hypot(s.x, s.z - HALL.apexZ), s.angle, s.y, across, up, across));
      // A small table between each pair of neighbours, for a drink and a phone.
      section.seats.forEach((s, i) => {
        const next = section.seats[i + 1];
        if (next?.row === s.row) tables.push(place(Math.hypot(s.x, s.z - HALL.apexZ) - 0.1, (s.angle + next.angle) / 2, s.y));
      });
      const mesh = instanced(geometry, material, at);
      mesh.setColorAt(0, new THREE.Color());
      this.seatMeshes.push(mesh);
      this.root.add(mesh);

      const rows = hall.rows.filter((r) => r.tier === section.tier);
      const first = rows[0], last = rows[rows.length - 1];
      const pos: number[] = [], idx: number[] = [];
      for (let i = 0; i <= 6; i++) {
        const a = section.a0 + ((section.a1 - section.a0) * i) / 6;
        const [x0, z0] = polar(first.r + 0.4, a), [x1, z1] = polar(last.r + 1.1, a);
        pos.push(x0, first.y + 0.5, z0, x1, last.y + 1, z1);
        if (i < 6) idx.push(i * 2, i * 2 + 1, i * 2 + 3, i * 2, i * 2 + 3, i * 2 + 2);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      const proxy = new THREE.Mesh(g, sheet);
      proxy.userData.section = si;
      this.proxies.push(proxy);

      const middle = rows[Math.floor(rows.length / 2)];
      const [x, z] = polar(middle.r + 0.6, (section.a0 + section.a1) / 2);
      const label = text(section.id, 2.1, '#fff4e4', 'rgba(16,11,15,.82)');
      label.position.set(x, middle.y + 2.6, z);
      this.labels.add(label);
    });
    this.root.add(this.labels);
    const table = mergeGeometries([
      tone(new THREE.CylinderGeometry(0.05, 0.09, 0.62, 8).translate(0, 0.31, 0), 0.25),
      tone(new THREE.CylinderGeometry(0.2, 0.2, 0.05, 16).translate(0, 0.645, 0), 0.55),
    ]);
    this.root.add(instanced(table, new THREE.MeshLambertMaterial({ color: '#5a3b2c', vertexColors: true }), tables));
  }

  private chair(fine: boolean): THREE.BufferGeometry {
    const k = fine ? 'fine' : 'plain';
    return (this.chairs[k] ??= chairGeometry(fine));
  }

  /** Rounded chairs, velvet and real gold for good graphics; plain chairs and flat colours for phones. */
  setDetail(fine: boolean): void {
    const g = this.chair(fine);
    for (const m of this.seatMeshes) m.geometry = g;
    const swap = fine ? this.fineOf : this.plainOf;
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh && swap.has(o.material)) o.material = swap.get(o.material)!;
    });
  }

  /** Reflections for the gold. */
  setEnvironment(env: THREE.Texture): void {
    this.gold.envMap = env;
    this.gold.needsUpdate = true;
    this.setHouse(this.house);
  }

  private lights(): void {
    this.key.position.set(-20, 50, 70);
    this.key.target.position.set(0, 0, 16);
    this.root.add(this.hemi, this.key, this.key.target);
    for (const s of [-1, 1]) {
      // Stage lights on the curtain, from the ceiling over the front rows.
      const spot = new THREE.SpotLight('#ffcf9c', 0, 0, 0.3, 0.8, 1.2);
      spot.position.set(s * 9, HALL.height - 1, 24);
      spot.target.position.set(s * 4, HALL.screen.bottom + HALL.screen.height * 0.4, 0.8);
      this.spots.push(spot);
      this.root.add(spot, spot.target);
    }
    this.screenLight.position.set(0, HALL.screen.bottom + HALL.screen.height / 2, 5);
    this.root.add(this.screenLight);
  }

  /** House lights: 1 fully up, 0 as dark as a film: just the screen's glow and the aisle markers. */
  setHouse(v: number): void {
    this.house = v;
    this.hemi.intensity = 0.025 + v * 2.1;
    this.key.intensity = v * 1.5;
    for (const s of this.spots) s.intensity = 0.3 + v * 420;
    for (const g of this.glowing) g.mat.color.copy(g.base).multiplyScalar(g.min + (1 - g.min) * v);
    this.gold.envMapIntensity = 0.05 + v * 0.3;
  }

  setScreenGlow(color: THREE.Color, strength: number): void {
    this.screenLight.color.copy(color);
    this.screenLight.intensity = strength * 150;
  }

  /** 0 closed, 1 drawn back. Drawn-back velvet bunches up into deeper folds. */
  setCurtain(open: number): void {
    for (const c of this.curtains) {
      c.scale.x = -c.userData.side * (1 - open * 0.83);
      c.scale.z = 1 + open * 1.4;
    }
  }

  setSitters(list: Sitter[]): void {
    for (const { marker, ring } of this.sitters.values()) {
      this.root.remove(marker, ring);
      marker.material.map?.dispose();
      marker.material.dispose();
    }
    this.sitters.clear();
    for (const s of list) {
      const marker = text([...s.name][0]?.toUpperCase() ?? '?', 1, '#14100f', s.mine ? '#f6c766' : '#7fe3c6');
      marker.renderOrder = 11; // over the section numbers
      const ring = new THREE.Sprite(ringMaterial());
      ring.renderOrder = 12;
      this.sitters.set(s.seat, { ...s, marker, ring });
      this.root.add(marker, ring);
    }
  }

  /** Seats of the people talking right now. */
  setTalking(seats: Set<Seat>): void {
    this.talking = seats;
  }

  paint(s: PaintState): void {
    this.labels.visible = s.mode === 'orbit' && !s.inside;
    // From outside, the line along the top of the walls would draw a box round the model.
    this.cove.visible = s.inside || s.mode === 'seat';
    const far = s.mode === 'orbit';
    for (const { seat, mine, marker, ring } of this.sitters.values()) {
      marker.visible = !(mine && s.mode === 'seat');
      marker.scale.setScalar(far ? 2 : s.mode === 'section' ? 0.8 : 0.55);
      marker.position.set(seat.x, seat.y + (far ? 2.6 : s.mode === 'section' ? 2.2 : 2), seat.z);
      ring.visible = marker.visible && this.talking.has(seat);
      ring.position.copy(marker.position);
      ring.scale.setScalar(marker.scale.x * 1.9);
    }
    const c = new THREE.Color();
    const white = new THREE.Color('#fff'), dark = new THREE.Color('#1b151b'), gold = new THREE.Color('#ffc24d'), mint = new THREE.Color('#5fd6b4');
    hall.sections.forEach((section, si) => {
      const mesh = this.seatMeshes[si];
      section.seats.forEach((seat, i) => {
        c.set(TIER_COLORS[section.tier]);
        if (s.mode === 'section' && s.focused !== si) c.lerp(dark, 0.6);
        if (s.mode !== 'seat' && s.hovered === si && !s.hoveredSeat) c.lerp(white, 0.3);
        const sitter = this.sitters.get(seat);
        if (sitter) c.copy(sitter.mine ? gold : mint);
        else if (seat === s.hoveredSeat) c.copy(white);
        mesh.setColorAt(i, c);
      });
      mesh.instanceColor!.needsUpdate = true;
    });
  }

  dispose(): void {
    const drop = (o: THREE.Object3D) => {
      if (!(o instanceof THREE.Mesh || o instanceof THREE.Sprite)) return;
      o.geometry.dispose();
      const m = o.material as THREE.Material & { map?: THREE.Texture | null };
      m.map?.dispose();
      m.dispose();
    };
    for (const { ring } of this.sitters.values()) this.root.remove(ring);
    this.root.traverse(drop);
    this.proxies.forEach(drop);
    this.chairs.fine?.dispose();
    this.chairs.plain?.dispose();
    for (const [fine, plain] of this.plainOf) {
      fine.dispose();
      plain.dispose();
    }
  }
}

import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HALL, hall, polar } from '../hall/layout';
import type { Theme } from '../theme';

/**
 * Light on a dark page; ink on a light one, where glowing light would barely show. Every material
 * shares these two colours, so changing them recolours the whole model.
 */
const PALETTE: Record<Theme, { line: string; hot: string }> = {
  dark: { line: '#5fe9ff', hot: '#d9fbff' },
  light: { line: '#0a7c94', hot: '#0b4f60' },
};
const CYAN = new THREE.Color();
const HOT = new THREE.Color();
/** How tall the walls are drawn: the real ones would hide the seats. */
const WALL = 9;

/**
 * Glowing light with a band that sweeps up through it and a faint flicker. Fades towards the top
 * of the walls, as a hologram thins out away from its projector.
 */
function holo(color: THREE.Color, opacity: number, perVertex = false): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexColors: perVertex,
    uniforms: { color: { value: color }, opacity: { value: opacity }, time: { value: 0 } },
    vertexShader: `
      varying float vY;
      varying float vK;
      void main() {
        #ifdef USE_COLOR
          vK = color.r;
        #else
          vK = 1.0;
        #endif
        vec4 p = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          p = instanceMatrix * p;
        #endif
        vY = p.y;
        gl_Position = projectionMatrix * modelViewMatrix * p;
      }`,
    fragmentShader: `
      uniform vec3 color;
      uniform float opacity;
      uniform float time;
      varying float vY;
      varying float vK;
      void main() {
        float fade = 1.0 - 0.7 * smoothstep(0.0, ${WALL.toFixed(1)}, vY);
        float sweep = 0.75 + 0.45 * smoothstep(0.92, 1.0, sin(vY * 0.35 - time * 1.6));
        float lines = 0.85 + 0.15 * sin(gl_FragCoord.y * 1.6);
        float flicker = 0.94 + 0.06 * sin(time * 23.0) * sin(time * 7.0);
        float a = clamp(opacity * vK * fade * sweep * lines * flicker, 0.0, 1.0);
        // Premultiplied, so the page shows through wherever the hologram is faint.
        gl_FragColor = vec4(color * a, a);
      }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });
}

/** Line segments along an arc round the hall's centre point. */
function arc(points: number[], r: number, y: number, a0: number, a1: number): void {
  const n = Math.max(2, Math.ceil((a1 - a0) / 0.04));
  for (let i = 0; i < n; i++) {
    const [ax, az] = polar(r, a0 + ((a1 - a0) * i) / n), [bx, bz] = polar(r, a0 + ((a1 - a0) * (i + 1)) / n);
    points.push(ax, y, az, bx, y, bz);
  }
}

function lines(points: number[], mat: THREE.Material): THREE.LineSegments {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  return new THREE.LineSegments(g, mat);
}

/** The hall in light: its outline, its rows and seats, and the screen. */
function build(time: { value: number }[]): THREE.Group {
  const group = new THREE.Group();
  const mat = (color: THREE.Color, opacity: number) => {
    const m = holo(color, opacity);
    time.push(m.uniforms.time);
    return m;
  };
  const W = HALL.wallAngle;
  const { backR, rows } = hall;
  const front = HALL.stage.from + 3;

  // Room outline: floor edge, wall tops and corners, a few uprights along the walls.
  const frame: number[] = [];
  for (const y of [0, WALL]) arc(frame, backR, y, -W, W);
  for (const s of [-1, 1]) {
    const [ax, az] = polar(front, s * W), [bx, bz] = polar(backR, s * W);
    for (const y of [0, WALL]) frame.push(ax, y, az, bx, y, bz);
    for (let r = front; r <= backR + 0.01; r += (backR - front) / 5) {
      const [x, z] = polar(r, s * W);
      frame.push(x, 0, z, x, WALL, z);
    }
  }
  for (let i = 1; i < 8; i++) {
    const [x, z] = polar(backR, -W + (2 * W * i) / 8);
    frame.push(x, 0, z, x, WALL, z);
  }
  group.add(lines(frame, mat(CYAN, 0.8)));

  // Stage edge, and each row's step.
  const steps: number[] = [];
  arc(steps, HALL.stage.to, HALL.stage.height, -W, W);
  arc(steps, HALL.stage.from, HALL.stage.height, -W, W);
  for (const row of rows) arc(steps, row.r, row.y, -HALL.seatAngle, HALL.seatAngle);
  group.add(lines(steps, mat(CYAN, 0.5)));

  // Seats: a seat and a back, turned to the screen.
  const chair = mergeGeometries([
    new THREE.BoxGeometry(0.9, 0.18, 0.8).translate(0, 0.5, 0),
    new THREE.BoxGeometry(0.9, 0.8, 0.16).translate(0, 0.95, -0.36),
  ]);
  const seats = new THREE.InstancedMesh(chair, mat(CYAN, 0.5), hall.seats.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
  hall.seats.forEach((s, i) => seats.setMatrixAt(i, m.compose(new THREE.Vector3(s.x, s.y, s.z), q.setFromAxisAngle(up, s.angle + Math.PI), one)));
  group.add(seats);

  // The screen: a glowing sheet in a bright frame.
  const { width, height, bottom } = HALL.screen;
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat(HOT, 0.22));
  sheet.position.set(0, bottom + height / 2, 0.2);
  group.add(sheet);
  const x = width / 2, y0 = bottom, y1 = bottom + height;
  group.add(lines([-x, y0, 0.2, x, y0, 0.2, x, y0, 0.2, x, y1, 0.2, x, y1, 0.2, -x, y1, 0.2, -x, y1, 0.2, -x, y0, 0.2], mat(HOT, 0.9)));
  return group;
}

/** The projector the hall floats over: rings of light and a soft cone rising from them. */
function base(time: { value: number }[]): THREE.Group {
  const group = new THREE.Group();
  const ring = (r0: number, r1: number, opacity: number) => {
    const m = holo(CYAN, opacity);
    time.push(m.uniforms.time);
    return new THREE.Mesh(new THREE.RingGeometry(r0, r1, 96).rotateX(-Math.PI / 2), m);
  };
  group.add(ring(1.32, 1.35, 0.9), ring(1.12, 1.13, 0.45), ring(0.2, 1.32, 0.025));
  // The cone: bright at the base, gone by the top.
  const cone = new THREE.CylinderGeometry(1.3, 1.34, 0.45, 64, 1, true).translate(0, 0.225, 0);
  const cols: number[] = [];
  const p = cone.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const k = 0.07 * (1 - p.getY(i) / 0.45) ** 2;
    cols.push(k, k, k);
  }
  cone.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  const glow = holo(CYAN, 1, true);
  time.push(glow.uniforms.time);
  group.add(new THREE.Mesh(cone, glow));
  return group;
}

/** A small turning model of the hall, in light. Drag to turn it yourself. */
/** Glow adds light on a dark page; on a light page it's laid over like ink. */
function paint(scene: THREE.Scene, theme: Theme): void {
  CYAN.set(PALETTE[theme].line);
  HOT.set(PALETTE[theme].hot);
  scene.traverse((o) => {
    const m = (o as THREE.Mesh).material;
    if (m instanceof THREE.ShaderMaterial) m.blendDst = theme === 'light' ? THREE.OneMinusSrcAlphaFactor : THREE.OneFactor;
  });
}

export function Hologram({ theme, className = '' }: { theme: Theme; className?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const built = useRef<{ scene: THREE.Scene; theme: Theme }>(null);

  useEffect(() => {
    if (built.current) {
      built.current.theme = theme;
      paint(built.current.scene, theme);
    }
  }, [theme]);

  useEffect(() => {
    const el = host.current!;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
    } catch {
      return; // No WebGL: the page reads fine without it.
    }
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    const canvas = renderer.domElement;
    canvas.style.cssText = 'display:block;width:100%;height:100%;cursor:grab';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', 'A turning 3D model of the cinema hall. Drag to turn it.');
    el.append(canvas);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
    const time: { value: number }[] = [];
    const model = build(time);
    // Centre the hall over the projector and shrink it to fit.
    const [, back] = polar(hall.backR, 0);
    const halfWidth = hall.backR * Math.sin(HALL.wallAngle);
    const k = 1.25 / Math.max(halfWidth, back / 2);
    model.scale.setScalar(k);
    model.position.set(0, 0.12, -k * (back / 2));
    const spin = new THREE.Group();
    spin.add(model);
    scene.add(spin, base(time));
    built.current = { scene, theme };
    paint(scene, theme);

    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    camera.position.set(0, 2.1, 4.4);
    const controls = new OrbitControls(camera, canvas);
    Object.assign(controls, {
      enableZoom: false, enablePan: false, enableDamping: true, dampingFactor: 0.08, rotateSpeed: 0.7,
      autoRotate: !still, autoRotateSpeed: 1.4, minPolarAngle: 0.65, maxPolarAngle: 1.45,
    });
    controls.target.set(0, 0.45, 0);
    // Let go, and after a moment it goes back to turning on its own.
    let resume = 0;
    controls.addEventListener('start', () => {
      clearTimeout(resume);
      controls.autoRotate = false;
      canvas.style.cursor = 'grabbing';
    });
    controls.addEventListener('end', () => {
      canvas.style.cursor = 'grab';
      if (!still) resume = window.setTimeout(() => (controls.autoRotate = true), 2500);
    });

    const size = () => {
      const w = el.clientWidth, h = el.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      // Step back on narrow boxes so the whole hall stays in view.
      camera.position.setLength(5.1 * Math.max(1, 1.15 / camera.aspect));
      camera.updateProjectionMatrix();
    };
    const observer = new ResizeObserver(size);
    observer.observe(el);
    size();

    // Only draws while it can be seen.
    let shown = true;
    const seen = new IntersectionObserver(([e]) => (shown = e.isIntersecting));
    seen.observe(el);
    let frame = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      if (!shown || document.hidden) return;
      const t = (now - t0) / 1000;
      for (const u of time) u.value = still ? 0 : t;
      spin.position.y = still ? 0 : Math.sin(t * 0.9) * 0.04;
      controls.update();
      renderer.render(scene, camera);
    };
    frame = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(resume);
      observer.disconnect();
      seen.disconnect();
      controls.dispose();
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        }
      });
      renderer.dispose();
      canvas.remove();
      built.current = null;
    };
  }, []);

  return <div ref={host} className={className} />;
}

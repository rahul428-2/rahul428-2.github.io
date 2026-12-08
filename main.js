import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";

const root = document.documentElement;
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const fine = matchMedia("(pointer: fine)").matches;

/* ---------- loader ---------- */
const loaderCircle = document.querySelector(".loader circle");
const loaderN = document.querySelector(".loader-n");
let shown = 0, target = 0;
function tickLoader() {
  shown += (target - shown) * 0.12;
  const v = Math.min(100, Math.round(shown + 0.4));
  loaderN.textContent = v;
  loaderCircle.style.strokeDashoffset = 100 - v;
  if (v < 100) requestAnimationFrame(tickLoader);
  else setTimeout(start, 250);
}
const creep = setInterval(() => { target = Math.min(88, target + 6); }, 120);
requestAnimationFrame(tickLoader);

let started = false;
function start() {
  if (started) return;
  started = true;
  root.classList.add("is-loaded");
  requestAnimationFrame(() => root.classList.add("is-ready"));
  t0 = performance.now();
}
function finishLoading() { clearInterval(creep); target = 100; }

/* ---------- scene ---------- */
const IMG_W = 2400, IMG_H = 2780;              // cut-out portrait, same crop as the poster
const PH = 4, PW = PH * IMG_W / IMG_H;         // plane size in world units
const RING = { x: (1313 / IMG_W - 0.5) * PW, y: (0.5 - 1363 / IMG_H) * PH, r: 851 / IMG_H * PH };
const RING_Z = -0.55;
const TOP_CROP = 420 / IMG_H * PH;               // empty black above the ring, allowed off-screen

let renderer;
try {
  if (reduced) throw new Error("reduced motion");
  renderer = new THREE.WebGLRenderer({ canvas: document.getElementById("scene"), antialias: true, powerPreference: "high-performance" });
} catch {
  root.classList.add("no-webgl");
  finishLoading();
}

let t0 = performance.now();

if (renderer) {
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); // 2x on a 1080p-wide viewport = 4K backbuffer
  renderer.setClearColor(0x000000, 1);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.75, 0.4, 1.0);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  /* portrait */
  const hero = new THREE.Group();
  scene.add(hero);

  const fade = document.createElement("canvas");
  fade.width = 2; fade.height = 256;
  const fctx = fade.getContext("2d");
  const grad = fctx.createLinearGradient(0, 256, 0, 0);
  grad.addColorStop(0, "#000"); grad.addColorStop(0.2, "#fff"); grad.addColorStop(1, "#fff");
  fctx.fillStyle = grad; fctx.fillRect(0, 0, 2, 256);

  const portraitMat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, alphaMap: new THREE.CanvasTexture(fade), opacity: 0 });
  const portrait = new THREE.Mesh(new THREE.PlaneGeometry(PW, PH), portraitMat);
  hero.add(portrait);

  new THREE.TextureLoader().load("img/rahul.webp", (tex) => {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    portraitMat.map = tex;
    portraitMat.needsUpdate = true;
    finishLoading();
  }, undefined, finishLoading);

  /* halo rings: the poster's ring, made real */
  const ringMat = (color, strength) => new THREE.ShaderMaterial({
    uniforms: { uProgress: { value: 0 }, uTime: { value: 0 }, uColor: { value: new THREE.Color(color) }, uStrength: { value: strength } },
    vertexShader: `
      varying float vT;
      void main() {
        float a = atan(position.y, position.x);
        vT = fract((1.5707963 - a) / 6.2831853);   // 0 at 12 o'clock, clockwise
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform float uProgress, uTime, uStrength;
      uniform vec3 uColor;
      varying float vT;
      void main() {
        if (vT > uProgress) discard;
        float head = smoothstep(0.06, 0.0, uProgress - vT) * step(uProgress, 0.999);
        float spark = pow(max(0.0, cos((vT - uTime * 0.07) * 6.2831853)), 40.0);
        vec3 c = uColor * (uStrength + spark * 2.5 + head * 4.0);
        gl_FragColor = vec4(c, 1.0);
      }`,
  });

  const rings = new THREE.Group();
  rings.position.set(RING.x, RING.y, RING_Z);
  hero.add(rings);
  const halo = new THREE.Mesh(new THREE.TorusGeometry(RING.r, 0.011, 24, 512), ringMat(0xffd23f, 2.6));
  rings.add(halo);
  // two thinner orbits that appear as you scroll, turning the halo into a gyroscope
  const orbitA = new THREE.Mesh(new THREE.TorusGeometry(RING.r * 1.18, 0.005, 16, 512), ringMat(0xf29b38, 1.6));
  const orbitB = new THREE.Mesh(new THREE.TorusGeometry(RING.r * 1.36, 0.004, 16, 512), ringMat(0xffe7a3, 1.3));
  rings.add(orbitA, orbitB);

  /* dust */
  const N = 2200;
  const pos = new Float32Array(N * 3), seed = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    pos[i * 3] = (Math.random() - 0.5) * 18;
    pos[i * 3 + 1] = (Math.random() - 0.5) * 14;
    pos[i * 3 + 2] = -7 + Math.random() * 9;
    seed[i] = Math.random();
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  dustGeo.setAttribute("seed", new THREE.BufferAttribute(seed, 1));
  const dustMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uPx: { value: 1 }, uFade: { value: 0 } },
    vertexShader: `
      attribute float seed;
      uniform float uTime, uPx;
      varying float vA;
      void main() {
        vec3 p = position;
        p.y = mod(p.y + uTime * (0.05 + seed * 0.12) + 7.0, 14.0) - 7.0;
        p.x += sin(uTime * 0.3 + seed * 40.0) * 0.15;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = (1.0 + seed * 2.6) * uPx * (9.0 / -mv.z);
        vA = 0.25 + 0.75 * (0.5 + 0.5 * sin(uTime * (0.6 + seed * 2.0) + seed * 90.0));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform float uFade;
      varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.0, d) * vA * uFade;
        gl_FragColor = vec4(vec3(1.0, 0.78, 0.38) * a * 0.9, a);
      }`,
  });
  scene.add(new THREE.Points(dustGeo, dustMat));

  /* layout */
  let dist = 10, heroBaseY = 0;
  function resize() {
    const w = innerWidth, h = innerHeight, aspect = w / h;
    renderer.setSize(w, h, false);
    composer.setSize(w, h);
    composer.setPixelRatio(Math.min(devicePixelRatio, 2));
    bloom.resolution.set(w, h);
    dustMat.uniforms.uPx.value = Math.min(devicePixelRatio, 2) * h / 900;
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const visH = Math.max(PH - TOP_CROP, (PW * 1.04) / aspect); // fill height from the halo down, or fit width on phones
    dist = visH / (2 * tan);
    heroBaseY = -visH / 2 + PH / 2 + (aspect < 1 ? visH * 0.13 : 0); // phones: lift the face clear of the name, like the poster
    // keep the ring the size it is in the poster even though it sits behind the face
    rings.scale.setScalar((dist - RING_Z) / dist);
  }
  addEventListener("resize", resize);
  resize();

  /* input */
  const mouse = { x: 0, y: 0, sx: 0, sy: 0 };
  addEventListener("pointermove", (e) => {
    mouse.x = e.clientX / innerWidth * 2 - 1;
    mouse.y = e.clientY / innerHeight * 2 - 1;
  });

  const ease = (x) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
  const clamp01 = (x) => Math.min(1, Math.max(0, x));

  function frame(now) {
    const t = (now - t0) / 1000;
    const time = now / 1000;
    const p = scrollY / innerHeight;         // 0 at top, 1 one screen down

    // intro: ring draws, portrait rises, dust fades in
    const draw = started ? ease((t - 0.1) / 1.5) : 0;
    const rise = started ? ease((t - 0.45) / 1.4) : 0;
    halo.material.uniforms.uProgress.value = draw;

    // scroll: portrait lifts away, halo tilts into a gyroscope that sits beside the text
    const s1 = ease(p / 1.1);
    const s2 = clamp01((p - 1.2) / 1.2);
    hero.position.y = heroBaseY - (1 - rise) * 0.6;
    portrait.position.y = s1 * 2.2;
    portraitMat.opacity = rise * (1 - clamp01(p / 0.9));

    const wide = camera.aspect > 1;
    rings.position.x = RING.x + s1 * (wide ? 1.9 : 0.2) * (1 - s2) ;
    rings.position.y = RING.y + s1 * (wide ? 0.3 : 0.9) - heroBaseY * s1;
    rings.rotation.x = s1 * 1.05 + Math.sin(time * 0.3) * 0.05 * s1;
    rings.rotation.y = s1 * -0.45 + time * 0.12 * s1;
    rings.rotation.z = s1 * 0.2;
    orbitA.rotation.set(time * 0.35, time * 0.21, 0);
    orbitB.rotation.set(-time * 0.18, time * 0.3 + 1, 0.4);
    orbitA.material.uniforms.uProgress.value = clamp01(p * 1.4);
    orbitB.material.uniforms.uProgress.value = clamp01(p * 1.4 - 0.2);
    const dim = 1 - 0.72 * s2;
    halo.material.uniforms.uStrength.value = 2.6 * dim;
    orbitA.material.uniforms.uStrength.value = 1.6 * dim;
    orbitB.material.uniforms.uStrength.value = 1.3 * dim;
    for (const m of [halo, orbitA, orbitB]) m.material.uniforms.uTime.value = time;

    dustMat.uniforms.uTime.value = time;
    dustMat.uniforms.uFade.value = rise;
    scene.children[1].position.y = p * 1.6;

    // camera follows the pointer a little: real parallax between ring, face and dust
    mouse.sx += (mouse.x - mouse.sx) * 0.05;
    mouse.sy += (mouse.y - mouse.sy) * 0.05;
    camera.position.set(mouse.sx * 0.45, -mouse.sy * 0.3 + Math.sin(time * 0.5) * 0.03, dist);
    camera.lookAt(0, 0, 0);

    composer.render();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

/* ---------- reveals ---------- */
const io = new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting) { e.target.classList.add("is-in"); io.unobserve(e.target); }
}, { threshold: 0.25 });
document.querySelectorAll(".reveal").forEach((el) => io.observe(el));

/* ---------- tools orbit (CSS 3D) ---------- */
const orbit = document.querySelector(".orbit");
const words = [...orbit.children];
function spinOrbit(now) {
  const R = Math.min(innerWidth * 0.42, 620);
  const base = reduced ? 0 : now / 1000 * 9 + scrollY * 0.06;
  orbit.style.transform = "rotateX(-10deg) rotateZ(-4deg)";
  words.forEach((w, i) => {
    const a = base + i * 360 / words.length;
    const c = Math.cos(a * Math.PI / 180);
    w.style.transform = `rotateY(${a}deg) translateZ(${R}px)`;
    w.style.opacity = Math.pow(Math.max(0, c), 1.4).toFixed(3); // back half hidden: no mirrored text
    w.style.color = c > 0.96 ? "var(--halo)" : "var(--bone)";
  });
  if (!reduced) requestAnimationFrame(spinOrbit);
}
requestAnimationFrame(spinOrbit);

/* ---------- cursor + project peek ---------- */
if (fine && !reduced) {
  const cur = document.querySelector(".cursor");
  const peek = document.querySelector(".peek");
  const peekImg = peek.querySelector("img");
  let x = -100, y = -100, cx = x, cy = y, px = x, py = y, vx = 0;
  addEventListener("pointermove", (e) => { x = e.clientX; y = e.clientY; cur.classList.add("is-on"); });
  document.addEventListener("pointerleave", () => cur.classList.remove("is-on"));
  document.querySelectorAll("a").forEach((a) => {
    a.addEventListener("pointerenter", () => cur.classList.add("is-big"));
    a.addEventListener("pointerleave", () => cur.classList.remove("is-big"));
  });
  document.querySelectorAll(".project[data-shot]").forEach((li) => {
    const pre = new Image(); pre.src = li.dataset.shot;
    li.addEventListener("pointerenter", () => { peekImg.src = li.dataset.shot; peek.classList.add("is-on"); });
    li.addEventListener("pointerleave", () => peek.classList.remove("is-on"));
  });
  (function follow() {
    cx += (x - cx) * 0.35; cy += (y - cy) * 0.35;
    cur.style.transform = `translate(${cx}px, ${cy}px)`;
    const nx = px + (x - px) * 0.12, ny = py + (y - py) * 0.12;
    vx += ((nx - px) - vx) * 0.2;
    px = nx; py = ny;
    peek.style.transform = `translate(${px + 40}px, ${py}px)`;
    peekImg.style.transform = `rotateY(${vx * 0.6}deg) rotateZ(${vx * 0.12}deg)`;
    requestAnimationFrame(follow);
  })();
}

if (!renderer) start();

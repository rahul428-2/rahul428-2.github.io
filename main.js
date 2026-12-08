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
const CHIN = 2450;                               // image row just under the beard
const HALO_TOP = 470;                            // image row just above the ring's glow
const FACE_X = (1300 / IMG_W - 0.5) * PW;        // centre of the face, horizontally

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

  // the halo behind lights the hair and ears from behind: a rim light taken from the cut-out's own edge
  const portraitMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: {
      uMap: { value: null }, uOpacity: { value: 0 }, uRim: { value: 0 },
      uTexel: { value: new THREE.Vector2(1 / IMG_W, 1 / IMG_H) },
      uC: { value: new THREE.Vector2(1313 / IMG_W, 1 - 1363 / IMG_H) },
      uChin: { value: 1 - CHIN / IMG_H },
      uRimColor: { value: new THREE.Color(0xffc930) },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform float uOpacity, uRim, uChin;
      uniform vec2 uTexel, uC;
      uniform vec3 uRimColor;
      varying vec2 vUv;
      void main() {
        vec4 c = texture2D(uMap, vUv);
        vec2 dir = normalize((vUv - uC) / uTexel) * uTexel;
        float o = 0.0;
        for (int i = 1; i <= 6; i++) o += texture2D(uMap, vUv + dir * float(i) * 7.0).a;
        float rim = c.a * pow(1.0 - o / 6.0, 2.0);
        rim *= smoothstep(uChin - 0.02, uChin + 0.12, vUv.y);      // head only, not the shirt
        vec3 col = c.rgb + uRimColor * rim * uRim;
        float fade = smoothstep(0.0, 0.09, vUv.y);
        gl_FragColor = vec4(col, c.a * fade * uOpacity);
      }`,
  });
  const portrait = new THREE.Mesh(new THREE.PlaneGeometry(PW, PH), portraitMat);
  hero.add(portrait);

  new THREE.TextureLoader().load("img/rahul.webp", (tex) => {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    portraitMat.uniforms.uMap.value = tex;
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
  const N = fine ? 2200 : 1100;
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
  // Framing: the chin sits just above the top of the name, the halo fits under the nav,
  // and on narrow screens the halo fits the width. Measured from the real name element.
  const canvas = renderer.domElement;
  const nameEl = document.querySelector(".name");
  let dist = 10, heroBaseY = 0, heroX = 0, lastW = 0, lastH = 0;
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;   // canvas is 100lvh: mobile toolbars don't move it
    if (w === lastW && Math.abs(h - lastH) < 2) return;
    lastW = w; lastH = h;
    renderer.setSize(w, h, false);
    composer.setPixelRatio(Math.min(devicePixelRatio, 2));
    composer.setSize(w, h);
    dustMat.uniforms.uPx.value = Math.min(devicePixelRatio, 2) * h / 900;
    camera.aspect = w / h;
    bloom.strength = w < 600 ? 0.5 : 0.75;
    camera.updateProjectionMatrix();

    const nameTop = nameEl.getBoundingClientRect().top + scrollY;
    const chinY = nameTop - Math.max(10, h * 0.018);           // a little above the name
    const topPad = w < 760 ? 64 : 84;                            // clear of the nav
    const k = Math.min((chinY - topPad) / (CHIN - HALO_TOP),     // screen px per image px
                       (w * (w < 600 ? 1.0 : 0.94)) / (2 * 851 + 90)); // phones: halo just touches the sides for a bigger face
    const visH = h * (PH / IMG_H) / k;
    const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    dist = visH / (2 * tan);
    const chinWorld = visH / 2 - (chinY / h) * visH;
    heroBaseY = chinWorld - (0.5 - CHIN / IMG_H) * PH;
    heroX = -FACE_X;
    // keep the ring the size it is in the poster even though it sits behind the face
    rings.scale.setScalar((dist - RING_Z) / dist);
  }
  addEventListener("resize", resize);
  document.fonts.ready.then(() => { lastW = 0; resize(); });
  resize();

  /* input */
  const mouse = { x: 0, y: 0, sx: 0, sy: 0 };
  let tilt = false;
  addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    mouse.x = e.clientX / innerWidth * 2 - 1;
    mouse.y = e.clientY / innerHeight * 2 - 1;
  });
  // phones: tilt the phone to look around (Android gives this without a prompt); otherwise a slow drift
  addEventListener("deviceorientation", (e) => {
    if (e.gamma == null || fine) return;
    tilt = true;
    mouse.x = Math.max(-1, Math.min(1, e.gamma / 25));
    mouse.y = Math.max(-1, Math.min(1, (e.beta - 50) / 25));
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
    hero.position.x = heroX * (1 - s1);
    portraitMat.uniforms.uRim.value = rise * (0.28 + 0.1 * Math.sin(time * 1.3));
    portrait.position.y = s1 * 2.2;
    portraitMat.uniforms.uOpacity.value = rise * (1 - clamp01(p / 0.9));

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
    if (!fine && !tilt) { mouse.x = Math.sin(time * 0.35) * 0.6; mouse.y = Math.cos(time * 0.27) * 0.35; }
    mouse.sx += (mouse.x - mouse.sx) * 0.05;
    mouse.sy += (mouse.y - mouse.sy) * 0.05;
    camera.position.set(mouse.sx * 0.45, -mouse.sy * 0.3 + Math.sin(time * 0.5) * 0.03, dist);
    camera.lookAt(0, 0, 0);
    if (p < 1.2) nameEl.style.transform = `perspective(1000px) rotateY(${mouse.sx * 7}deg) rotateX(${mouse.sy * -5}deg)`;

    composer.render();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

/* ---------- nav ring fills as you scroll ---------- */
const dot = document.querySelector(".ring-dot");
addEventListener("scroll", () => {
  const max = document.documentElement.scrollHeight - innerHeight;
  dot.style.setProperty("--p", (scrollY / max).toFixed(3));
}, { passive: true });

/* ---------- reveals ---------- */
const io = new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting) { e.target.classList.add("is-in"); io.unobserve(e.target); }
}, { threshold: 0.25 });
document.querySelectorAll(".reveal").forEach((el) => io.observe(el));

/* ---------- tools orbit (CSS 3D) ---------- */
const orbit = document.querySelector(".orbit");
const words = [...orbit.children];
function spinOrbit(now) {
  // wide screens: a halo of words turning on its axis; phones: a drum rolling towards you
  const drum = innerWidth < 600;
  const R = drum ? words.length * 50 / (2 * Math.PI) : Math.min(innerWidth * 0.42, 620);
  const base = reduced ? 0 : now / 1000 * (drum ? 14 : 9) + scrollY * 0.06;
  orbit.style.transform = drum ? "rotateY(-8deg)" : "rotateX(-10deg) rotateZ(-4deg)";
  words.forEach((w, i) => {
    const a = base + i * 360 / words.length;
    const c = Math.cos(a * Math.PI / 180);
    w.style.transform = drum ? `rotateX(${-a}deg) translateZ(${R}px)` : `rotateY(${a}deg) translateZ(${R}px)`;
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

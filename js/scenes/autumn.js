// 秋：三层落叶盖满照片。摇手机时整堆叶子因为惯性跟着左右滑、越摊越开，滑出屏幕就掉了；
// 也可以直接用手指把叶子扫开。
// 叶子的贴图：assets/leaves/1.png … 10.png（整片枫叶连叶柄，透明背景，红、橙、黄都有），
// 载入后不染色，保持原色，只给每片叶子加一点边缘厚度和投影；
// 整堆叶子上再叠一层慢慢晃动的树荫和光斑。图片没到之前先用代码画的叶子顶上。
import { TAU, clamp, rand, pixelRatio, makeCanvas, onPointer, loop, fadeOut } from '../util.js';
import { rustle } from '../audio.js';

const COLORS = [
  ['#e7a62d', '#c9741a'], ['#c9521f', '#8f2f16'], ['#f2c64d', '#dc9824'],
  ['#a85a22', '#6f3513'], ['#dc6c2b', '#ad3f1b'],
];

const MAPLE = [[0, .55], [.12, .5], [.5, .66], [.46, .44], [.98, .2], [.74, .06], [.86, -.3], [.5, -.16], [.3, -.12], [.4, -.62], [.2, -.5], [0, -1]];

const SHAPES = [
  // 枫叶
  c => {
    c.beginPath();
    MAPLE.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    for (let i = MAPLE.length - 2; i >= 0; i--) c.lineTo(-MAPLE[i][0], MAPLE[i][1]);
    c.closePath();
    return [[0, .55, 0, -.9], [0, .3, .8, .16], [0, .3, -.8, .16], [0, .1, .7, -.24], [0, .1, -.7, -.24], [0, .55, .42, .58], [0, .55, -.42, .58]];
  },
  // 银杏
  c => {
    c.beginPath();
    c.moveTo(0, .45);
    c.quadraticCurveTo(-.5, .3, -.95, -.25);
    c.bezierCurveTo(-.85, -.85, -.35, -.8, -.08, -.62);
    c.lineTo(0, -.42);
    c.lineTo(.08, -.62);
    c.bezierCurveTo(.35, -.8, .85, -.85, .95, -.25);
    c.quadraticCurveTo(.5, .3, 0, .45);
    c.closePath();
    return [[0, .45, -.7, -.45], [0, .45, -.4, -.66], [0, .45, .4, -.66], [0, .45, .7, -.45], [0, .45, -.18, -.6], [0, .45, .18, -.6]];
  },
  // 椭圆叶
  c => {
    c.beginPath();
    c.moveTo(0, .8);
    c.bezierCurveTo(-.62, .4, -.56, -.5, 0, -.95);
    c.bezierCurveTo(.56, -.5, .62, .4, 0, .8);
    c.closePath();
    return [[0, .8, 0, -.9], [0, .45, -.36, .15], [0, .45, .36, .15], [0, .1, -.38, -.2], [0, .1, .38, -.2], [0, -.25, -.28, -.5], [0, -.25, .28, -.5]];
  },
];

function leafSprite(shape, colors, px) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = px;
  const c = cv.getContext('2d');
  c.translate(px / 2, px / 2);
  c.scale(px * 0.4, px * 0.4);
  c.save();
  c.shadowColor = 'rgba(45,20,0,.45)';
  c.shadowBlur = px * 0.05;
  c.shadowOffsetY = px * 0.025;
  const veins = shape(c);
  const g = c.createLinearGradient(-0.8, -0.9, 0.7, 0.8);
  g.addColorStop(0, colors[0]);
  g.addColorStop(1, colors[1]);
  c.fillStyle = g;
  c.fill();
  c.restore();
  c.lineCap = 'round';
  c.strokeStyle = 'rgba(70,30,5,.28)';
  c.lineWidth = 0.022;
  c.beginPath();
  for (const [x0, y0, x1, y1] of veins) { c.moveTo(x0, y0); c.lineTo(x1, y1); }
  c.stroke();
  c.strokeStyle = colors[1];
  c.lineWidth = 0.05;
  c.beginPath(); c.moveTo(0, 0.5); c.lineTo(0.03, 0.98); c.stroke();   // 叶柄
  return cv;
}

const LEAF_COUNT = 10;

// 一片摆好角度、打好光的叶子，外加它的影子。光固定从左上来，所以角度要先定下来再打光。
function litLeaf(img, mir, rot, px) {
  const D = px * 0.68, o = (px - D) / 2;                     // 四周留出旋转的余量
  const flat = document.createElement('canvas');
  flat.width = flat.height = px;
  const f = flat.getContext('2d');
  const sq = rand(0.84, 1);                                  // 叶子不是正对着镜头平躺的：压扁一点
  f.drawImage(img, o, o + D * (1 - sq) / 2, D, D * sq);
  // 叶子沿主脉微微对折：一半背光偏暗，一半受光略亮；再加一道从叶尖到叶柄的明暗，叶面就不是一张平的贴纸
  f.globalCompositeOperation = 'source-atop';
  const side = Math.random() < 0.5, dark = rand(0.06, 0.16);
  const g = f.createLinearGradient(o, 0, o + D, 0);
  const A = `rgba(52,16,0,${dark})`, B = 'rgba(255,232,180,0.07)';
  g.addColorStop(0, side ? A : B);
  g.addColorStop(0.47, side ? `rgba(52,16,0,${dark * 0.55})` : 'rgba(255,232,180,0.02)');
  g.addColorStop(0.53, side ? 'rgba(255,232,180,0.02)' : `rgba(52,16,0,${dark * 0.55})`);
  g.addColorStop(1, side ? B : A);
  f.fillStyle = g;
  f.fillRect(0, 0, px, px);
  const g2 = f.createLinearGradient(0, o, 0, o + D);
  g2.addColorStop(0, 'rgba(255,236,190,0.08)');
  g2.addColorStop(1, `rgba(40,10,0,${rand(0.04, 0.16)})`);
  f.fillStyle = g2;
  f.fillRect(0, 0, px, px);
  f.globalCompositeOperation = 'source-over';
  const leaf = document.createElement('canvas');
  leaf.width = leaf.height = px;
  const c = leaf.getContext('2d', { willReadFrequently: true });
  c.translate(px / 2, px / 2);
  c.rotate(rot);
  c.scale(mir, 1);
  c.drawImage(flat, -px / 2, -px / 2);
  c.setTransform(1, 0, 0, 1, 0, 0);

  // 把轮廓糊开当成“厚度”：缩小再放大就是一次便宜的模糊
  const sm = document.createElement('canvas');
  sm.width = sm.height = Math.max(8, Math.round(px / 24));
  sm.getContext('2d').drawImage(leaf, 0, 0, sm.width, sm.height);
  const bl = document.createElement('canvas');
  bl.width = bl.height = px;
  const b = bl.getContext('2d', { willReadFrequently: true });
  b.drawImage(sm, 0, 0, px, px);
  const H = b.getImageData(0, 0, px, px).data;
  const id = c.getImageData(0, 0, px, px), d = id.data;
  const step = Math.max(1, Math.round(px / 160)), row = px * 4;
  for (let y = step; y < px - step; y++) {
    for (let x = step; x < px - step; x++) {
      const i = (y * px + x) * 4;
      if (!d[i + 3]) continue;
      const gx = H[i + 3 + step * 4] - H[i + 3 - step * 4], gy = H[i + 3 + step * row] - H[i + 3 - step * row];
      const k = 1 + clamp((gx + gy) / 255 * 0.5, -0.12, 0.06);       // 只在边缘留一点厚度感，叶面颜色不动
      d[i] = clamp(d[i] * k, 0, 255);
      d[i + 1] = clamp(d[i + 1] * k, 0, 255);
      d[i + 2] = clamp(d[i + 2] * k, 0, 255);
    }
  }
  c.putImageData(id, 0, 0);

  const sp = Math.round(px / 2);                               // 影子本来就是糊的，半分辨率就够
  const shadow = document.createElement('canvas');           // 只留下 shadowBlur 画出的那层
  shadow.width = shadow.height = sp;
  const sc = shadow.getContext('2d');
  sc.shadowColor = 'rgba(30,6,0,.98)';
  sc.shadowBlur = sp * 0.045;
  sc.shadowOffsetX = sp * 2;
  sc.drawImage(leaf, -sp * 2, 0, sp, sp);
  return { leaf, shadow };
}

// 透过树冠漏下来的光斑：一簇一簇暖色的亮斑，背景透明。两张错开慢慢晃，就是风吹树叶时地上的光。
function flecks(w, h, n) {
  const lw = 256, lh = Math.max(64, Math.round(256 * h / w));
  const cv = document.createElement('canvas');
  cv.width = lw; cv.height = lh;
  const c = cv.getContext('2d');
  for (let i = 0; i < n; i++) {
    // 光斑成簇出现：先定一簇的中心，再在周围撒几个大小不一的
    const cx = rand(lw), cy = rand(lh);
    for (let j = 0, m = 2 + Math.floor(rand(4)); j < m; j++) {
      const x = cx + rand(-34, 34), y = cy + rand(-34, 34), r = rand(14, 44), a = rand(0.55, 1);
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(255,226,150,${a})`);
      g.addColorStop(0.45, `rgba(255,214,130,${a * 0.8})`);
      g.addColorStop(1, 'rgba(255,200,110,0)');
      c.fillStyle = g;
      c.fillRect(x - r, y - r, r * 2, r * 2);
    }
  }
  return cv;
}

export function create({ root, photo, w, h, setHint, onDone }) {
  const dpr = pixelRatio(2);
  const cv = makeCanvas(root, w, h, dpr);
  const ctx = cv.getContext('2d');
  const pile = document.createElement('canvas');             // 不动的叶子先画在这里，每帧只贴一次
  pile.width = cv.width; pile.height = cv.height;
  const pctx = pile.getContext('2d');
  const minDim = Math.min(w, h);
  const cell = clamp(minDim * 0.125, 44, 72);
  const size = cell * 4.6;
  const spritePx = Math.min(560, Math.ceil(size * dpr));
  let sprites = COLORS.map(col => ({ leaf: leafSprite(SHAPES[0], col, spritePx), shadow: null }));
  let alive = true, real = false, pileDirty = true;

  // 贴图：一张没到就重试几次；全部有了结果再一起换，少一两张也照样用到手的那些
  const imgs = [];
  let settled = 0;
  function build() {
    const ok = imgs.filter(Boolean);
    if (!alive || !ok.length) return;
    sprites = Array.from({ length: ok.length * 2 }, (_, k) =>          // 每片叶子两种摆法（角度、正反不同）
      litLeaf(ok[k % ok.length], Math.random() < 0.5 ? -1 : 1, rand(TAU), spritePx));
    real = true;
    pileDirty = true;
  }
  function load(i, tries) {
    const img = new Image();
    img.onload = () => { imgs[i] = img; if (++settled === LEAF_COUNT) build(); };
    img.onerror = () => {
      if (!alive) return;
      if (tries > 0) setTimeout(() => load(i, tries - 1), 350);
      else if (++settled === LEAF_COUNT) build();
    };
    img.src = `assets/leaves/${i + 1}.png?v=2${tries < 3 ? '&r=' + tries : ''}`;
  }
  for (let i = 0; i < LEAF_COUNT; i++) load(i, 3);
  // 阳光：一张和画面一样大的“光照图”，只留叶子所在的地方，再用叠加模式压到叶子上——
  // 亮斑里的叶子更亮更艳，树荫里的偏暗偏冷，整堆叶子就落在同一片光里了。
  const lit = document.createElement('canvas');
  lit.width = cv.width; lit.height = cv.height;
  const lctx = lit.getContext('2d');
  const sunA = flecks(w, h, 7), sunB = flecks(w, h, 6);

  // 三层叶子。最底下一层铺得密、保证盖满；上面两层越来越稀、越来越翘，整片整片看得见，压在下面的叶子上。
  // 每片叶子有自己的“抓力”（静摩擦）：晃得比它大才会滑动，越上层越容易动。
  const margin = size * 0.3;                                 // 叶子中心出屏幕这么远，就算掉了
  const LAYERS = [
    { step: 1.1, s: [1.0, 1.25], lift: [2, 5], grip: [900, 2600] },
    { step: 1.75, s: [0.82, 1.0], lift: [5, 9], grip: [600, 1700] },
    { step: 2.5, s: [0.74, 0.92], lift: [9, 15], grip: [350, 1000] },
  ];
  const SHADE = [0.36, 0.17, 0];                               // 压在下面的层整体暗一些
  const leaves = [];
  LAYERS.forEach((L, layer) => {
    const st = cell * L.step;
    for (let y = -st * 0.5; y < h + st; y += st) {
      for (let x = -st * 0.5; x < w + st; x += st) {
        leaves.push({
          layer,
          x: clamp(x + rand(-st, st) * 0.5, -margin * 0.7, w + margin * 0.7),
          y: clamp(y + rand(-st, st) * 0.5, -margin * 0.7, h + margin * 0.7),
          rot: rand(TAU), tilt: rand(-0.3, 0.3), s: rand(L.s[0], L.s[1]), k: Math.floor(rand(1000)),
          lift: rand(L.lift[0], L.lift[1]),                    // 翘起的高度：越高影子越远
          vx: 0, vy: 0, vr: 0, air: 0, flip: rand(TAU), ph: rand(TAU), moving: false, gone: false,
          grip: rand(L.grip[0], L.grip[1]), mass: rand(0.8, 1.25),
        });
      }
    }
  });

  // ---------- 物理 ----------
  // 摇手机：整堆叶子像放在托盘上，托盘往哪边猛地一动，叶子就因为惯性往反方向滑。
  // 手指：直接把手指经过的叶子扫走。动起来的叶子会离地飘起、带着翻转，慢下来再落回去。
  const PX_PER_MS2 = 230;          // 手机 1 m/s² 的加速度，相当于屏幕上叶子受到多少 px/s²
  const DRAG = 2.1;                // 空气阻力（1/s）：速度越快减得越多，滑行才顺
  const FRICTION = 260;            // 贴着地面的那一点摩擦（px/s²），让慢下来的叶子停住
  const shake = { ax: 0, ay: 0 };  // 当前晃动给叶子的加速度（屏幕坐标，px/s²）
  let agit = 0, loosen = 0, remaining = leaves.length, done = false, time = 0, lastRustle = 0, moved = false, gust = false;
  const total = leaves.length;
  const loose = [];                // 被扬起来过的叶子，按扬起的先后叠在最上面

  function wake(l) {
    if (l.moving) return;
    l.moving = true;
    pileDirty = true;
    if (!moved) { moved = true; setHint(''); }
  }

  function step(dt) {
    const amag = Math.hypot(shake.ax, shake.ay);
    agit += (clamp(amag / 4500, 0, 1) - agit) * Math.min(1, dt * 6);        // 晃得有多厉害（平滑过的）
    loosen = Math.min(1, loosen + agit * dt * 0.3);                        // 晃得越久，叶子之间越松
    if (agit > 0.18 && time - lastRustle > 0.16) { lastRustle = time; rustle(clamp(agit * 1.6, 0.5, 1.5)); }
    // 只剩零星几片时来一阵风，全部吹走，不用一片片去追
    if (!gust && moved && remaining <= total * 0.3) {
      gust = true;
      const dir = Math.random() < 0.5 ? -1 : 1;
      for (const l of leaves) if (!l.gone) { wake(l); l.blow = dir; l.vr = rand(-3, 3); }
      rustle(1.4);
    }
    let any = false;
    const kd = Math.exp(-DRAG * dt);
    for (const l of leaves) {
      if (l.gone) continue;
      const grip = l.grip * (1 - 0.75 * loosen);
      if (!l.moving && amag > grip) { wake(l); l.vr = rand(-2, 2); }
      if (!l.moving) continue;
      any = true;
      // 晃动的惯性力，加上一点往外散的趋势（一堆东西被晃的时候总是越摊越开）
      const ox = l.x - w / 2, oy = l.y - h / 2, od = Math.hypot(ox, oy) + 1, out = 800 * agit * (1 + 2.5 * loosen);
      let ax = shake.ax / l.mass + ox / od * out, ay = shake.ay / l.mass + oy / od * out;
      if (l.blow) { ax += l.blow * 2600; ay -= 500; }
      const sp = Math.hypot(l.vx, l.vy);
      if (sp > 1) { ax -= l.vx / sp * FRICTION; ay -= l.vy / sp * FRICTION; }
      l.vx = (l.vx + ax * dt) * kd; l.vy = (l.vy + ay * dt) * kd;
      l.air += (clamp(sp / 500, 0, 1) - l.air) * Math.min(1, dt * (sp > 250 ? 9 : 4));   // 快了就飘起来，慢了落回去
      if (!l.loose && l.air > 0.75) { l.loose = true; loose.push(l); }                 // 被扬起来了：从此在叶堆上面
      if (sp < 26 && !l.blow && !l.held && amag < grip * 0.6 && l.air < 0.06) {          // 停稳了，回到叶堆里
        l.vx = l.vy = 0; l.vr = 0; l.air = 0; l.moving = false; pileDirty = true;
        continue;
      }
      l.held = false;
      l.x += l.vx * dt; l.y += l.vy * dt;
      l.vr *= Math.exp(-1.6 * dt);
      const spin = l.vr * (0.25 + l.air);
      l.tilt += spin * dt; l.rot += spin * dt;
      l.flip += (2 + sp * 0.012) * l.air * dt;
      const m = margin * l.s;
      if (l.x < -m || l.x > w + m || l.y < -m || l.y > h + m) { l.gone = true; remaining--; }
    }
    shake.ax *= Math.pow(0.02, dt); shake.ay *= Math.pow(0.02, dt);          // 没有新的晃动数据就很快归零
    if (moved && !gust && remaining < total * 0.5 && agit < 0.05 && !sw.down) setHint(sweepHint);
    return any;
  }

  // ---------- 摇一摇 ----------
  const touch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  const needsAsk = typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function';
  const sweepHint = touch ? '再摇一摇，或者用手指扫开' : '继续扫，还剩一些';
  let listening = false, asked = false;
  const grav = { x: 0, y: 0, init: false };

  function onMotion(e) {
    let x, y;
    const a = e.acceleration;
    if (a && a.x != null) { x = a.x; y = a.y || 0; }
    else {                                   // 只有带重力的数据：先慢慢估出重力，再减掉
      const g = e.accelerationIncludingGravity;
      if (!g || g.x == null) return;
      if (!grav.init) { grav.x = g.x; grav.y = g.y; grav.init = true; }
      grav.x += (g.x - grav.x) * 0.08; grav.y += (g.y - grav.y) * 0.08;
      x = g.x - grav.x; y = g.y - grav.y;
    }
    // 手机往右加速 → 叶子相对屏幕往左；手机的 y 轴朝上，屏幕的 y 轴朝下
    shake.ax = -x * PX_PER_MS2;
    shake.ay = y * PX_PER_MS2;
  }
  function listen() {
    if (listening) return;
    listening = true;
    window.addEventListener('devicemotion', onMotion);
  }
  if (!needsAsk && typeof DeviceMotionEvent !== 'undefined') listen();

  // ---------- 手指 / 鼠标：像用手扫落叶，手指经过的叶子被带着走，扫得快就飞出去 ----------
  // 摄像头手势发来的是模拟事件（握拳左右摇）：那种还是当成在晃整块“托盘”。
  const REACH = cell * 1.75;
  const sw = { x: 0, y: 0, t: 0, vx: 0, vy: 0, down: false, whole: false };
  function sweep(x0, y0, x1, y1, vx, vy) {
    const dx = x1 - x0, dy = y1 - y0, len2 = dx * dx + dy * dy || 1;
    const v = Math.hypot(vx, vy);
    if (v < 30) return;
    const k = Math.min(1, 2400 / v);                         // 手再快，叶子也有个上限
    vx *= k; vy *= k;
    for (const l of leaves) {
      if (l.gone) continue;
      const u = clamp(((l.x - x0) * dx + (l.y - y0) * dy) / len2, 0, 1);
      const px = l.x - (x0 + dx * u), py = l.y - (y0 + dy * u), d = Math.hypot(px, py);
      if (d > REACH) continue;
      const fall = 1 - d / REACH, grab = Math.min(1, fall * 1.6) * (0.55 + 0.15 * l.layer) / l.mass;
      if (!l.moving) l.vr = rand(-1, 1) * (1.5 + v * 0.004);
      wake(l);
      l.held = true;
      // 速度被手带过去，再往两边散开一点：扫过去的叶子不会排成一条线
      const side = (px * -vy + py * vx) >= 0 ? 1 : -1, sc = rand(0.05, 0.3) * fall;
      l.vx += (vx * 1.15 - vy * side * sc - l.vx) * grab;
      l.vy += (vy * 1.15 + vx * side * sc - l.vy) * grab;
    }
    if (v > 260 && time - lastRustle > 0.14) { lastRustle = time; rustle(clamp(v / 1100, 0.5, 1.5)); }
  }
  const off = onPointer(root, {
    down(p, e) {
      Object.assign(sw, { x: p.x, y: p.y, t: p.t, vx: 0, vy: 0, down: true, whole: e?.isTrusted === false });
      if (needsAsk && !asked && e?.isTrusted !== false) {     // iPhone 要在真的点击里申请“动作与方向”权限
        asked = true;
        DeviceMotionEvent.requestPermission()
          .then(r => { if (r === 'granted') listen(); })
          .catch(() => {});
      }
    },
    move(p) {
      if (!sw.down) return;
      const dt = Math.max(4, p.t - sw.t) / 1000;
      const vx = (p.x - sw.x) / dt, vy = (p.y - sw.y) / dt;
      if (sw.whole) {
        // 手的速度变化就是加速度；叶子跟着手的方向被带过去
        shake.ax = clamp((vx - sw.vx) / dt * 0.5 + vx * 3, -9000, 9000);
        shake.ay = clamp((vy - sw.vy) / dt * 0.5 + vy * 3, -9000, 9000);
      } else {
        sweep(sw.x, sw.y, p.x, p.y, sw.vx * 0.4 + vx * 0.6, sw.vy * 0.4 + vy * 0.6);
      }
      Object.assign(sw, { x: p.x, y: p.y, t: p.t, vx, vy });
    },
    up() { sw.down = false; },
  });

  // 先画影子再画叶子：影子落在它下面的叶子上，一层压一层。
  // 飘起来的叶子略微变大、影子拉远变淡，并且一边飞一边翻（压扁再展开）。
  function drawLeaf(c, l) {
    const sp = sprites[l.k % sprites.length];
    const a = real ? l.tilt : l.rot;
    const s = l.s * (1 + 0.14 * l.air);
    const fl = 1 - 0.55 * l.air * (0.5 - 0.5 * Math.cos(l.flip));
    const co = Math.cos(a) * s, si = Math.sin(a) * s;
    const lift = l.lift + 22 * l.air;
    if (sp.shadow) {
      c.globalAlpha = clamp(0.92 - lift * 0.014, 0.22, 0.85);
      c.setTransform(co * dpr, si * dpr, -si * fl * dpr, co * fl * dpr, (l.x + lift * 0.8) * dpr, (l.y + lift * 1.15) * dpr);
      c.drawImage(sp.shadow, -size / 2, -size / 2, size, size);
      c.globalAlpha = 1;
    }
    c.setTransform(co * dpr, si * dpr, -si * fl * dpr, co * fl * dpr, l.x * dpr, l.y * dpr);
    c.drawImage(sp.leaf, -size / 2, -size / 2, size, size);
  }
  // 叶子的上下顺序是固定的：动的时候也留在自己那一层，从压着它的叶子底下滑过去，不会突然跳到上面来。
  // 只有被扬得够高的叶子才算离开叶堆，之后一直在最上面。一层画完就整体压暗一点，越往下越暗。
  function drawAll(c) {
    let layer = 0;
    const shade = n => {
      if (!real || !SHADE[n]) return;
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalCompositeOperation = 'source-atop';
      c.fillStyle = `rgba(46,14,0,${SHADE[n]})`;
      c.fillRect(0, 0, pile.width, pile.height);
      c.globalCompositeOperation = 'source-over';
    };
    for (const l of leaves) {
      while (l.layer > layer) shade(layer++);
      if (!l.gone && !l.loose) drawLeaf(c, l);
    }
    while (layer < SHADE.length) shade(layer++);
    for (const l of loose) if (!l.gone) drawLeaf(c, l);
  }

  const stop = loop((dt, t) => {
    time = t;
    const any = step(Math.min(dt, 0.033));
    if (done) return;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, cv.width, cv.height);
    if (any) {
      drawAll(ctx);
      pileDirty = true;
    } else {
      if (pileDirty) {                                         // 全都不动时画一次存起来，之后每帧只贴一张图
        pctx.setTransform(1, 0, 0, 1, 0, 0);
        pctx.clearRect(0, 0, pile.width, pile.height);
        drawAll(pctx);
        pileDirty = false;
      }
      ctx.drawImage(pile, 0, 0);
    }

    // 阳光只落在叶子上
    const k = 1.16, lw = w * k, lh = h * k, ox = (w - lw) / 2, oy = (h - lh) / 2, mx = w * 0.06, my = h * 0.04;
    const f = 0.5 + 0.5 * Math.sin(t * 0.5);
    lctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    lctx.globalCompositeOperation = 'source-over';
    lctx.globalAlpha = 1;
    lctx.fillStyle = '#585268';                                // 树荫：比中灰暗一点、偏冷
    lctx.fillRect(0, 0, w, h);
    const glow = lctx.createRadialGradient(w * 0.1, h * 0.05, 0, w * 0.1, h * 0.05, Math.max(w, h) * 0.95);
    glow.addColorStop(0, 'rgba(255,214,150,0.5)');             // 太阳在左上：那一侧整体更暖更亮
    glow.addColorStop(1, 'rgba(255,214,150,0)');
    lctx.fillStyle = glow;
    lctx.fillRect(0, 0, w, h);
    lctx.globalAlpha = 0.75 + 0.25 * f;
    lctx.drawImage(sunA, ox + Math.sin(t * 0.31) * mx, oy + Math.cos(t * 0.23) * my, lw, lh);
    lctx.globalAlpha = 0.9 - 0.3 * f;
    lctx.drawImage(sunB, ox - Math.cos(t * 0.19) * mx + lw, oy - Math.sin(t * 0.37) * my, -lw, lh);
    lctx.globalAlpha = 1;
    lctx.setTransform(1, 0, 0, 1, 0, 0);
    lctx.globalCompositeOperation = 'destination-in';
    lctx.drawImage(cv, 0, 0);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'overlay';
    ctx.globalAlpha = 0.9;
    ctx.drawImage(lit, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    if (remaining === 0 && !done) {
      done = true;
      fadeOut(cv, 300);
      onDone();
      setTimeout(stop, 400);
    }
  });

  setHint(touch ? '摇一摇手机，或者用手指把落叶扫开' : '按住鼠标，把落叶扫开');

  return {
    destroy() {
      alive = false;
      stop();
      off();
      window.removeEventListener('devicemotion', onMotion);
    },
  };
}

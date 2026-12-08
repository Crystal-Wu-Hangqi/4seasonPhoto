// 秋：落叶盖满照片。摇一摇手机把叶子抖掉；没有传感器或没给权限时，用手指快速来回划也可以。
import { TAU, clamp, rand, pixelRatio, makeCanvas, onPointer, loop, fadeOut } from '../util.js';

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

export function create({ root, photo, w, h, setHint, onDone }) {
  const dpr = pixelRatio(2);
  const cv = makeCanvas(root, w, h, dpr);
  const ctx = cv.getContext('2d');
  const minDim = Math.min(w, h);
  const cell = clamp(minDim * 0.11, 38, 64);
  const size = cell * 3.2;
  const spritePx = Math.ceil(size * dpr);
  const sprites = [];
  for (const sh of SHAPES) for (const col of COLORS) sprites.push(leafSprite(sh, col, spritePx));

  // 按格子铺叶子，保证盖满；每片叶子有自己的“抓力”，摇得越多掉得越多
  const leaves = [];
  for (let y = -cell * 0.5; y < h + cell; y += cell) {
    for (let x = -cell * 0.5; x < w + cell; x += cell) {
      leaves.push({
        x: x + rand(-cell, cell) * 0.5, y: y + rand(-cell, cell) * 0.5,
        rot: rand(TAU), s: rand(0.8, 1.15), sp: sprites[Math.floor(rand(sprites.length))],
        falling: false, vx: 0, vy: 0, vr: 0, ph: rand(TAU), flip: rand(3, 7), grip: 0,
      });
    }
  }
  const NEED = 5.4;
  const order = leaves.map((_, i) => i).sort(() => Math.random() - 0.5);
  order.forEach((idx, rank) => { leaves[idx].grip = 0.35 + (rank / leaves.length) * (NEED - 0.35); });

  let energy = 0, jiggle = 0, dirty = true, remaining = leaves.length, done = false, time = 0, lastShake = 0;

  function impulse(strength, dx) {
    energy += strength;
    jiggle = 1;
    dirty = true;
    setHint('');
    for (const l of leaves) {
      if (!l.falling && l.grip <= energy) {
        l.falling = true;
        l.vx = dx * rand(150, 520) + rand(-220, 220);
        l.vy = rand(-520, -80);
        l.vr = rand(-5, 5);
      }
    }
    if (energy < NEED && energy > 1.5) setHint('再用力一点');
  }

  // ---------- 摇一摇 ----------
  const touch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  const needsAsk = typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function';
  let listening = false, asked = false;

  function onMotion(e) {
    const a = e.acceleration && e.acceleration.x != null ? e.acceleration : null;
    let mag, dir = Math.random() < 0.5 ? -1 : 1;
    if (a) { mag = Math.hypot(a.x || 0, a.y || 0, a.z || 0); if (a.x) dir = Math.sign(a.x); }
    else {
      const g = e.accelerationIncludingGravity;
      if (!g || g.x == null) return;
      mag = Math.abs(Math.hypot(g.x, g.y, g.z) - 9.81);
    }
    const now = performance.now();
    if (mag > 11 && now - lastShake > 260) {
      lastShake = now;
      impulse(clamp(mag / 16, 0.8, 1.5), dir);
    }
  }
  function listen() {
    if (listening) return;
    listening = true;
    window.addEventListener('devicemotion', onMotion);
  }
  if (!needsAsk && typeof DeviceMotionEvent !== 'undefined') listen();

  // ---------- 手指来回划（备用） ----------
  const sw = { x: 0, y: 0, t: 0, acc: 0, last: 0 };
  const off = onPointer(root, {
    down(p) {
      Object.assign(sw, { x: p.x, y: p.y, t: p.t, acc: 0 });
      if (needsAsk && !asked) {          // iPhone 要在点击里申请“动作与方向”权限
        asked = true;
        DeviceMotionEvent.requestPermission()
          .then(r => { if (r === 'granted') { listen(); setHint('摇一摇手机'); } else setHint('用手指快速来回划'); })
          .catch(() => setHint('用手指快速来回划'));
      }
    },
    move(p) {
      const dx = p.x - sw.x, dy = p.y - sw.y, d = Math.hypot(dx, dy), dt = Math.max(1, p.t - sw.t);
      const fast = d / dt > 0.9;
      sw.acc = fast ? sw.acc + d : 0;
      if (sw.acc > 110 && p.t - sw.last > 170) {
        sw.acc = 0; sw.last = p.t;
        impulse(0.7, Math.sign(dx) || 1);
      }
      sw.x = p.x; sw.y = p.y; sw.t = p.t;
    },
  });

  function drawLeaf(l, ox, oy, sx) {
    const c = Math.cos(l.rot) * l.s, s = Math.sin(l.rot) * l.s;
    ctx.setTransform(c * sx * dpr, s * sx * dpr, -s * dpr, c * dpr, (l.x + ox) * dpr, (l.y + oy) * dpr);
    ctx.drawImage(l.sp, -size / 2, -size / 2, size, size);
  }

  const stop = loop((dt, t) => {
    time = t;
    let moving = false;
    for (const l of leaves) {
      if (!l.falling || l.gone) continue;
      moving = true;
      l.vy += 1500 * dt;
      l.vx *= Math.pow(0.35, dt);
      l.x += (l.vx + Math.sin(t * 3 + l.ph) * 70) * dt;
      l.y += l.vy * dt;
      l.rot += l.vr * dt;
      if (l.y > h + size) { l.gone = true; remaining--; }
    }
    if (jiggle > 0) { jiggle = Math.max(0, jiggle - dt * 2.4); moving = true; }
    if (!moving && !dirty) return;
    dirty = false;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const j = jiggle * jiggle * 7;
    for (const l of leaves) {
      if (l.falling) continue;
      drawLeaf(l, Math.sin(t * 38 + l.ph) * j, Math.cos(t * 33 + l.ph * 2) * j, 1);
    }
    for (const l of leaves) {
      if (!l.falling || l.gone) continue;
      drawLeaf(l, 0, 0, Math.cos(t * l.flip + l.ph));   // 下落时翻面
    }

    if (remaining === 0 && !done) {
      done = true;
      fadeOut(cv, 300);
      onDone();
      setTimeout(stop, 400);
    }
  });

  setHint(needsAsk ? '轻点一下，再摇一摇手机' : touch ? '摇一摇手机，把落叶抖掉' : '按住鼠标快速来回晃，把落叶抖掉');

  return {
    destroy() {
      stop();
      off();
      window.removeEventListener('devicemotion', onMotion);
    },
  };
}

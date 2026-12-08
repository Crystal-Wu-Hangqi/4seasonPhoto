// 冬：整屏积雪盖住照片。拖着雪球滚，滚过的地方雪被卷走、露出照片；
// 滚好一大一小两个，叠成雪人，雪人退到右上角，照片完整露出。
import { TAU, clamp, lerp, rand, easeOut, easeInOut, pixelRatio, makeCanvas, onPointer, loop, fadeOut } from '../util.js';

const SPOTS = Array.from({ length: 9 }, () => ({ u: Math.random(), v: Math.random(), r: rand(0.1, 0.22) }));
const mod1 = v => ((v % 1) + 1) % 1;

function snowTexture(c, w, h) {
  const g = c.createLinearGradient(0, 0, w * 0.3, h);
  g.addColorStop(0, '#fafcff');
  g.addColorStop(1, '#e4edf7');
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
  for (let i = 0; i < 46; i++) {        // 雪面起伏
    const x = rand(w), y = rand(h), r = rand(50, 170);
    const rg = c.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, i % 2 ? 'rgba(255,255,255,.75)' : 'rgba(150,178,212,.16)');
    rg.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = rg;
    c.fillRect(x - r, y - r, r * 2, r * 2);
  }
  c.fillStyle = 'rgba(255,255,255,.95)';
  for (let i = 0; i < w * h / 900; i++) c.fillRect(rand(w), rand(h), 1.2, 1.2);
}

function drawBall(c, b, scale = 1) {
  const r = b.r * scale;
  if (r < 1) return;
  const sx = b.x + r * 0.18, sy = b.y + r * 0.3;
  const sg = c.createRadialGradient(sx, sy, r * 0.4, sx, sy, r * 1.25);
  sg.addColorStop(0, 'rgba(70,100,145,.38)');
  sg.addColorStop(1, 'rgba(70,100,145,0)');
  c.fillStyle = sg;
  c.beginPath(); c.arc(sx, sy, r * 1.25, 0, TAU); c.fill();

  const g = c.createRadialGradient(b.x - r * 0.35, b.y - r * 0.4, r * 0.1, b.x, b.y, r);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.7, '#edf3fa');
  g.addColorStop(1, '#c9d8ea');
  c.fillStyle = g;
  c.beginPath(); c.arc(b.x, b.y, r, 0, TAU); c.fill();

  c.save();                             // 表面的小坑随滚动移动，看起来在转
  c.clip();
  c.fillStyle = 'rgba(150,175,208,.3)';
  for (const s of SPOTS) {
    const px = (mod1(s.u + b.ox / (r * 2.4)) - 0.5) * r * 2.4;
    const py = (mod1(s.v + b.oy / (r * 2.4)) - 0.5) * r * 2.4;
    c.beginPath(); c.arc(b.x + px, b.y + py, s.r * r, 0, TAU); c.fill();
  }
  c.restore();
}

// 正面的雪人。(x, y) 是身体球心，k 是整体缩放，f 是五官出现的进度 0..1。
function drawSnowman(c, x, y, r1, r2, k, f, head) {
  const body = { x, y, r: r1 * k, ox: 0, oy: 0 };
  const hd = head || { x, y: y - (r1 * 0.8 + r2 * 0.75) * k };
  const top = { x: hd.x, y: hd.y, r: r2 * k, ox: 30, oy: 12 };
  const R = r2 * k;
  if (f > 0) {                          // 树枝手臂
    c.strokeStyle = '#6b4a34';
    c.lineCap = 'round';
    c.lineWidth = Math.max(1.5, r1 * k * 0.06);
    const a = easeOut(f) * r1 * k;
    for (const s of [-1, 1]) {
      c.beginPath();
      c.moveTo(x + s * r1 * k * 0.82, y - r1 * k * 0.25);
      c.lineTo(x + s * (r1 * k * 0.82 + a * 0.62), y - r1 * k * 0.25 - a * 0.5);
      c.moveTo(x + s * (r1 * k * 0.82 + a * 0.4), y - r1 * k * 0.25 - a * 0.32);
      c.lineTo(x + s * (r1 * k * 0.82 + a * 0.5), y - r1 * k * 0.25 - a * 0.66);
      c.stroke();
    }
  }
  drawBall(c, body);
  drawBall(c, top);
  if (f <= 0) return;
  const pop = t => easeOut(clamp(t, 0, 1));
  c.fillStyle = '#2b2f38';
  for (const by of [-0.3, 0.12]) {      // 纽扣
    c.beginPath(); c.arc(x, y + by * r1 * k, r1 * k * 0.065 * pop(f * 3 - 1.4), 0, TAU); c.fill();
  }
  const sc = pop(f * 3 - 0.8);          // 围巾
  if (sc > 0) {
    c.strokeStyle = '#d0453c';
    c.lineWidth = R * 0.3;
    c.lineCap = 'round';
    c.beginPath();
    c.arc(hd.x, hd.y, R * 0.98, Math.PI * 0.5 - 1.05 * sc, Math.PI * 0.5 + 1.05 * sc);
    c.stroke();
    c.beginPath();
    c.moveTo(hd.x + R * 0.42, hd.y + R * 0.9);
    c.lineTo(hd.x + R * 0.56, hd.y + R * (0.9 + 0.62 * sc));
    c.stroke();
  }
  c.fillStyle = '#2b2f38';
  const e = pop(f * 3);
  for (const s of [-1, 1]) { c.beginPath(); c.arc(hd.x + s * R * 0.32, hd.y - R * 0.18, R * 0.085 * e, 0, TAU); c.fill(); }
  for (let i = -2; i <= 2; i++) {       // 微笑
    c.beginPath(); c.arc(hd.x + i * R * 0.15, hd.y + R * 0.38 - Math.abs(i) * R * 0.055, R * 0.04 * pop(f * 3 - 0.6), 0, TAU); c.fill();
  }
  const n = pop(f * 3 - 0.3);           // 胡萝卜鼻子
  c.fillStyle = '#f08a2c';
  c.beginPath();
  c.moveTo(hd.x - R * 0.02, hd.y - R * 0.02);
  c.lineTo(hd.x + R * 0.5 * n, hd.y + R * 0.1);
  c.lineTo(hd.x - R * 0.02, hd.y + R * 0.17);
  c.closePath(); c.fill();
}

export function create({ root, photo, w, h, setHint, onDone }) {
  const dpr = pixelRatio(2);
  const minDim = Math.min(w, h);
  const snow = makeCanvas(root, w, h, dpr);
  const sctx = snow.getContext('2d');
  sctx.scale(dpr, dpr);
  snowTexture(sctx, w, h);
  sctx.lineCap = 'round';
  sctx.lineJoin = 'round';
  const top = makeCanvas(root, w, h, dpr);
  const ctx = top.getContext('2d');

  const R0 = 15, R1 = minDim * 0.19, R2 = minDim * 0.135;
  const b1 = { x: w / 2, y: h * 0.62, r: R0, max: R1, grow: (R1 - R0) / ((w + h) * 1.25), ox: 0, oy: 0, born: 0 };
  let b2 = null;
  let active = b1;
  let phase = 'roll1';   // roll1 → roll2 → stack → build → final → done
  let phaseT = 0, time = 0, target = null, done = false, pulse = -9;
  const flakes = Array.from({ length: 70 }, () => ({ x: rand(w), y: rand(h), r: rand(1, 2.8), v: rand(18, 50), ph: rand(TAU) }));
  let stackFrom = null, final = null;

  function carve(x0, y0, x1, y1, r) {
    const wd = r * 1.9;
    sctx.globalCompositeOperation = 'source-atop';   // 轨迹两侧被压实的雪边
    sctx.strokeStyle = 'rgba(132,160,198,.3)';
    sctx.lineWidth = wd + 12;
    sctx.beginPath(); sctx.moveTo(x0, y0); sctx.lineTo(x1, y1); sctx.stroke();
    sctx.globalCompositeOperation = 'destination-out';
    sctx.strokeStyle = '#000';
    sctx.lineWidth = wd;
    sctx.beginPath(); sctx.moveTo(x0, y0); sctx.lineTo(x1, y1); sctx.stroke();
  }

  function setPhase(p) { phase = p; phaseT = time; }

  function spawnSecond() {
    let best = null, bd = -1;
    for (let i = 0; i < 24; i++) {
      const x = rand(w * 0.18, w * 0.82), y = rand(h * 0.2, h * 0.8), d = Math.hypot(x - b1.x, y - b1.y);
      if (d > bd) { bd = d; best = { x, y }; }
    }
    b2 = { x: best.x, y: best.y, r: R0, max: R2, grow: (R2 - R0) / ((w + h) * 0.75), ox: 0, oy: 0, born: time };
    active = b2;
    target = null;
    setPhase('roll2');
    setHint('再滚一个小一点的');
  }

  const off = onPointer(root, {
    down(p) { if (phase === 'roll1' || phase === 'roll2') { target = p; if (phase === 'roll1' && b1.r === R0) setHint(''); } },
    move(p) { if (target) target = p; },
    up() { target = null; },
  });

  function roll(dt) {
    const b = active;
    if (!target) return;
    const k = Math.min(1, dt * 11);
    let nx = b.x + (target.x - b.x) * k, ny = b.y + (target.y - b.y) * k;
    nx = clamp(nx, b.r * 0.5, w - b.r * 0.5);
    ny = clamp(ny, b.r * 0.5, h - b.r * 0.5);
    if (b === b2) {                       // 小雪球碰到大雪球：滚够大了就叠上去，否则被挡住
      const dx = nx - b1.x, dy = ny - b1.y, d = Math.hypot(dx, dy) || 1, min = b1.r + b.r;
      if (d < min + 4 && b.r >= b.max) {
        stackFrom = { x: b.x, y: b.y };
        target = null;
        setPhase('stack');
        setHint('');
        return;
      }
      if (d < min) { nx = b1.x + dx / d * min; ny = b1.y + dy / d * min; }
    }
    const dist = Math.hypot(nx - b.x, ny - b.y);
    if (dist < 0.05) return;
    carve(b.x, b.y, nx, ny, b.r);
    b.ox += nx - b.x; b.oy += ny - b.y;
    b.x = nx; b.y = ny;
    if (b.r < b.max) {
      b.r = Math.min(b.max, b.r + dist * b.grow);
      if (b.r >= b.max) {
        pulse = time;
        if (b === b1) spawnSecond();
        else setHint('把它推到大雪球上');
      }
    }
  }

  const headOf = (bx, by, k) => ({ x: bx, y: by - (R1 * 0.8 + R2 * 0.75) * k });

  const stop = loop((dt, t) => {
    time = t;
    if (phase === 'roll1' || phase === 'roll2') roll(dt);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    if (phase === 'roll1' || phase === 'roll2') {
      drawBall(ctx, b1);
      if (b2) drawBall(ctx, b2, easeOut(clamp((t - b2.born) / 0.4, 0, 1)));
      const p = (t - pulse) / 0.6;        // 滚够大时闪一圈
      if (p >= 0 && p < 1) {
        const b = phase === 'roll2' && b2.r < b2.max ? b1 : active;
        ctx.strokeStyle = `rgba(255,255,255,${1 - p})`;
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(b.x, b.y, b.r + 6 + p * 26, 0, TAU); ctx.stroke();
      }
    } else if (phase === 'stack') {
      const k = easeInOut(clamp((t - phaseT) / 0.55, 0, 1));
      const hd = headOf(b1.x, b1.y, 1);
      const hop = Math.sin(k * Math.PI) * R2 * 0.9;
      drawSnowman(ctx, b1.x, b1.y, R1, R2, 1, 0, { x: lerp(stackFrom.x, hd.x, k), y: lerp(stackFrom.y, hd.y, k) - hop });
      if (k >= 1) setPhase('build');
    } else if (phase === 'build') {
      const f = clamp((t - phaseT) / 1.0, 0, 1);
      drawSnowman(ctx, b1.x, b1.y, R1, R2, 1, f);
      if (t - phaseT > 1.5) {
        const k = clamp(minDim * 0.3 / (R1 * 1.8 + R2 * 1.75), 0.3, 0.7);
        final = { k, x: w - 20 - R1 * k * 1.5, y: 66 + (R2 * 1.75 + R1 * 0.8) * k };
        fadeOut(snow, 1300);
        setPhase('final');
      }
    } else {
      const k = phase === 'final' ? easeInOut(clamp((t - phaseT) / 1.4, 0, 1)) : 1;
      ctx.save();
      ctx.shadowColor = `rgba(20,40,70,${0.28 * k})`;
      ctx.shadowBlur = 14 * dpr;
      drawSnowman(ctx, lerp(b1.x, final.x, k), lerp(b1.y, final.y, k), R1, R2, lerp(1, final.k, k), 1);
      ctx.restore();
      if (k >= 1 && !done) { done = true; phase = 'done'; onDone(); }
    }

    ctx.fillStyle = 'rgba(255,255,255,.9)';   // 一直在下的小雪
    for (const f of flakes) {
      f.y += f.v * dt;
      f.x += Math.sin(t * 0.8 + f.ph) * 12 * dt;
      if (f.y > h + 4) { f.y = -4; f.x = rand(w); }
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, TAU); ctx.fill();
    }
  });

  setHint('按住雪球，把它滚大');

  return { destroy() { stop(); off(); } };
}

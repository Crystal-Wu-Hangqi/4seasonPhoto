// 夏：从空中俯看海边。沙滩上铺着一张照片，被黄色遮阳伞挡住，点一下收起一把伞。
import { TAU, clamp, lerp, rand, easeOut, easeInOut, pixelRatio, makeCanvas, coverRect, onPointer, loop, fadeOut } from '../util.js';

const LIGHT = -2.2; // 光从左上方来

function roundRect(c, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

function sandTexture(w, h) {
  const cv = document.createElement('canvas');
  cv.width = Math.ceil(w); cv.height = Math.ceil(h);
  const c = cv.getContext('2d');
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#ead9b8');
  g.addColorStop(0.4, '#f1e2c6');
  g.addColorStop(1, '#ecd9b6');
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
  const n = Math.round(w * h / 90);
  for (let i = 0; i < n; i++) {
    c.fillStyle = Math.random() < 0.5 ? 'rgba(140,105,60,.10)' : 'rgba(255,255,255,.22)';
    c.fillRect(rand(w), rand(h), rand(0.6, 1.6), rand(0.6, 1.6));
  }
  for (let i = 0; i < 26; i++) {   // 沙面起伏的柔和明暗
    const x = rand(w), y = rand(h), r = rand(40, 130);
    const rg = c.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, i % 2 ? 'rgba(255,255,255,.10)' : 'rgba(150,115,65,.07)');
    rg.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = rg;
    c.fillRect(x - r, y - r, r * 2, r * 2);
  }
  return cv;
}

function drawUmbrella(c, u, t) {
  const o = u.open;
  const R = u.R * (0.17 + 0.83 * o);
  const n = 8;
  const depth = lerp(0.46, 0.075, o);            // 收起时伞沿向内折成星形
  const rot = u.rot + (1 - o) * 1.1 + Math.sin(t * 0.7 + u.ph) * 0.012 * o;

  // 影子
  const sx = u.x + R * 0.16 + 6 * o, sy = u.y + R * 0.2 + 8 * o;
  const sg = c.createRadialGradient(sx, sy, 0, sx, sy, R * 1.1);
  sg.addColorStop(0, 'rgba(70,45,10,.34)');
  sg.addColorStop(0.72, 'rgba(70,45,10,.28)');
  sg.addColorStop(1, 'rgba(70,45,10,0)');
  c.fillStyle = sg;
  c.beginPath(); c.arc(sx, sy, R * 1.1, 0, TAU); c.fill();

  for (let i = 0; i < n; i++) {
    const a0 = rot + i * TAU / n, a1 = rot + (i + 1) * TAU / n, am = (a0 + a1) / 2;
    c.beginPath();
    c.moveTo(u.x, u.y);
    c.lineTo(u.x + Math.cos(a0) * R, u.y + Math.sin(a0) * R);
    c.quadraticCurveTo(
      u.x + Math.cos(am) * R * (1 - depth), u.y + Math.sin(am) * R * (1 - depth),
      u.x + Math.cos(a1) * R, u.y + Math.sin(a1) * R);
    c.closePath();
    c.fillStyle = i % 2 ? u.c1 : u.c2;
    c.fill();
    const lit = 0.5 + 0.5 * Math.cos(am - LIGHT);
    c.fillStyle = lit > 0.5 ? `rgba(255,255,255,${(lit - 0.5) * 0.36})` : `rgba(135,80,0,${(0.5 - lit) * 0.42})`;
    c.fill();
  }
  c.strokeStyle = 'rgba(150,95,10,.32)';
  c.lineWidth = 1;
  c.beginPath();
  for (let i = 0; i < n; i++) {
    const a = rot + i * TAU / n;
    c.moveTo(u.x, u.y);
    c.lineTo(u.x + Math.cos(a) * R, u.y + Math.sin(a) * R);
  }
  c.stroke();
  c.fillStyle = '#fff8e0';
  c.beginPath(); c.arc(u.x, u.y, Math.max(2.5, u.R * 0.045), 0, TAU); c.fill();
}

export function create({ root, photo, w, h, setHint, onDone }) {
  const dpr = pixelRatio(2);
  const cv = makeCanvas(root, w, h, dpr);
  const ctx = cv.getContext('2d');
  const sand = sandTexture(w, h);
  const seaH = h * 0.25;
  const iw = photo.naturalWidth || 900, ih = photo.naturalHeight || 1600;

  // 铺在沙滩上的照片
  const landscape = w > h;
  const mat = landscape
    ? { x: w * 0.2, y: h * 0.36, w: w * 0.6, h: h * 0.54 }
    : { x: w * 0.085, y: h * 0.335, w: w * 0.83, h: h * 0.555 };

  // 遮阳伞：按格子排，半径略大于格子对角线的一半，保证整张照片被盖住
  const cols = landscape ? 3 : 2, rows = landscape ? 2 : 3;
  const cw = mat.w / cols, ch = mat.h / rows;
  const baseR = Math.hypot(cw, ch) / 2 * 1.14;
  const palettes = [['#f7c62f', '#f3b71c'], ['#f8cd3a', '#fdeaa6'], ['#f5c127', '#f0b318']];
  const umbrellas = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const p = palettes[(r + c) % palettes.length];
      umbrellas.push({
        x: mat.x + cw * (c + 0.5) + rand(-5, 5), y: mat.y + ch * (r + 0.5) + rand(-5, 5),
        R: baseR * rand(1, 1.08), rot: rand(TAU), ph: rand(TAU),
        c1: p[0], c2: p[1], open: 1, state: 'open', t0: 0,
      });
    }
  }

  let time = 0, closed = 0, finaleT = -1, done = false;

  const off = onPointer(root, {
    down(p) {
      if (finaleT >= 0) return;
      for (let i = umbrellas.length - 1; i >= 0; i--) {
        const u = umbrellas[i];
        if (u.state === 'open' && Math.hypot(p.x - u.x, p.y - u.y) < u.R) {
          u.state = 'closing'; u.t0 = time;
          setHint('');
          break;
        }
      }
    },
  });

  function shore(x, t, k = 0) {
    return seaH + Math.sin(t * 0.55 - k * 0.5) * 15
      + Math.sin(x * 0.012 + t * 0.7 + k) * 9 + Math.sin(x * 0.031 - t * 1.1 + k * 2) * 4;
  }

  function seaPath(t, k, dy) {
    ctx.beginPath();
    ctx.moveTo(0, -2);
    for (let x = 0; x <= w + 8; x += 8) ctx.lineTo(x, shore(x, t, k) + dy);
    ctx.lineTo(w, -2);
    ctx.closePath();
  }

  function shoreLine(t, k, dy) {
    ctx.beginPath();
    for (let x = -8; x <= w + 8; x += 8) {
      const y = shore(x, t, k) + dy;
      x < 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
  }

  const stop = loop((dt, t) => {
    time = t;
    for (const u of umbrellas) {
      if (u.state === 'closing') {
        const k = clamp((t - u.t0) / 0.6, 0, 1);
        u.open = 1 - easeInOut(k);
        if (k >= 1) { u.state = 'closed'; closed++; }
      }
    }
    if (closed === umbrellas.length && finaleT < 0) finaleT = t + 0.45;
    const fin = finaleT >= 0 ? easeInOut(clamp((t - finaleT) / 1.3, 0, 1)) : 0;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.drawImage(sand, 0, 0, w, h);

    // 湿沙 → 海水 → 浪花
    seaPath(t - 1.6, 0, 26);
    ctx.fillStyle = 'rgba(176,142,96,.34)';
    ctx.fill();
    seaPath(t, 0, 0);
    const sg = ctx.createLinearGradient(0, 0, 0, seaH + 30);
    sg.addColorStop(0, '#1c9aa5');
    sg.addColorStop(0.6, '#45bdb8');
    sg.addColorStop(1, '#9fe3d6');
    ctx.fillStyle = sg;
    ctx.fill();
    ctx.lineCap = 'round';
    for (let i = 0; i < 4; i++) {   // 海面上几道浅浅的波光
      shoreLine(t * 0.8 + i, i * 1.3, -seaH * (0.2 + i * 0.2));
      ctx.strokeStyle = `rgba(255,255,255,${0.1 + i * 0.02})`;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    shoreLine(t, 0, -16); ctx.strokeStyle = 'rgba(255,255,255,.3)'; ctx.lineWidth = 3; ctx.stroke();
    shoreLine(t, 0, -5); ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 5; ctx.stroke();
    shoreLine(t, 0, 1); ctx.strokeStyle = 'rgba(255,255,255,.95)'; ctx.lineWidth = 7; ctx.stroke();

    // 照片：最后从沙滩上放大到铺满全屏
    const border = lerp(7, 0, fin);
    const rx = lerp(mat.x, 0, fin), ry = lerp(mat.y, 0, fin);
    const rw = lerp(mat.w, w, fin), rh = lerp(mat.h, h, fin);
    ctx.save();
    ctx.shadowColor = 'rgba(80,55,15,.35)';
    ctx.shadowBlur = 22; ctx.shadowOffsetY = 8;
    ctx.fillStyle = '#fffdf7';
    roundRect(ctx, rx - border, ry - border, rw + border * 2, rh + border * 2, lerp(10, 0, fin));
    ctx.fill();
    ctx.restore();
    const s = coverRect(iw, ih, rw, rh);
    ctx.save();
    roundRect(ctx, rx, ry, rw, rh, lerp(5, 0, fin));
    ctx.clip();
    ctx.drawImage(photo, s.sx, s.sy, s.sw, s.sh, rx, ry, rw, rh);
    ctx.restore();

    // 伞
    ctx.globalAlpha = 1 - easeOut(clamp(fin * 2.2, 0, 1));
    const baseAlpha = ctx.globalAlpha;
    for (const u of umbrellas) {             // 收起的伞直接消失，不留在照片上
      if (u.state === 'closed') continue;
      ctx.globalAlpha = baseAlpha * clamp(u.open * 3.5, 0, 1);
      drawUmbrella(ctx, u, t);
    }
    ctx.globalAlpha = 1;

    if (fin >= 1 && !done) {
      done = true;
      fadeOut(cv, 500);
      onDone();
      setTimeout(stop, 600);
    }
  });

  setHint('点一下，收起遮阳伞');

  return { destroy() { stop(); off(); } };
}

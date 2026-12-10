// 夏：海边。背景是一张真实的海滩照片（虚化的海 + 近处的沙丘），海面上的光斑一直在闪、在漂；
// 前景沙滩上斜插着一把黄白条纹的大遮阳伞，伞下放着一颗大青椰子。
// 点一下椰子削掉一层盖子（青皮顶 → 白椰尖 → 开小口 → 开大口），一共四下；盖子掉在沙滩上。
// 第四下开出大口，照片从里面往上滑出来，再铺满全屏。
// 素材：assets/beach/bg.jpg（背景照片）、sand.png（同一张照片里的沙丘，盖在光斑上面）、umbrella.png（从另一张照片里抠出来的伞）；
//       assets/coconut/ 是从一张“椰子一步步削开”的图里拆出来的：body0–4.png 五个阶段的椰子身，lid1–4.png 四个盖子，
//       front.png 是开口前沿以下的那一半（盖在照片上面）。
import { TAU, clamp, lerp, rand, easeOut, easeInOut, pixelRatio, makeCanvas, coverRect, onPointer, loop, fadeOut } from '../util.js';
import { noiseLoop, slice } from '../audio.js';

// 五个椰子身同一个画布：420×480，底部对齐、最宽处一样宽（原图里大小不一，cut.py 统一过）。下面的数字都是这张画布里的像素位置。
const IW = 420, IH = 480, BODY_W = 394;
const BODY_CX = 210, BODY_BOTTOM = 472;      // 椰子的中线和着地点
const HOLE_Y = 110, HOLE_RY = 40;            // 开口（椰子水面）椭圆的中心和半高
const CARD_W = 196;                          // 照片的宽度（比开口略窄）
const TOPS = [18, 46, 47, 45, 57];           // 每个阶段椰子顶的位置
const LID_SIZE = [[247, 84], [253, 100], [276, 113], [286, 127]];
const STAGES = 4;
// 伞的图 990×811：杆底在最下面、x=411 的地方
const UW = 990, UH = 811, POLE_X = 411;
// 背景照片 1080×1548；sand.png 是它从第 843 行往下的那一截（1080×705），沙丘的轮廓大约在第 880 行
const BW = 1080, BH = 1548, SAND_Y0 = 843, SH = 705, RIDGE = 880, SEA_TOP = 250;

const load = src => { const i = new Image(); i.src = src; return i; };
const BODY = [0, 1, 2, 3, 4].map(i => load(`assets/coconut/body${i}.png`)), FRONT = load('assets/coconut/front.png');
const LID = [1, 2, 3, 4].map(i => load(`assets/coconut/lid${i}.png`));
const BG = load('assets/beach/bg.jpg'), SAND = load('assets/beach/sand.png'), UMBRELLA = load('assets/beach/umbrella.png');
const ready = i => i.complete && i.naturalWidth > 0;

// 让棚拍的椰子融进沙滩：整体染一点暖色，背光的右侧和靠近沙子的下半截压暗并带上沙子的反光；
// 椰子身的底边再用一排不规则的软点擦掉，看起来是陷在沙里，而不是一条整齐的边贴在沙上。
// 每张图只处理一次，结果存起来。
const gradedCache = new Map();
function graded(im, body) {
  if (!ready(im)) return null;
  let c = gradedCache.get(im);
  if (c) return c;
  const W = im.naturalWidth, H = im.naturalHeight;
  c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.drawImage(im, 0, 0);
  g.globalCompositeOperation = 'source-atop';
  g.fillStyle = 'rgba(255,176,92,.11)'; g.fillRect(0, 0, W, H);                 // 午后的暖光
  let gr = g.createLinearGradient(W * 0.3, 0, W, 0);                               // 太阳在左上，右边背光
  gr.addColorStop(0, 'rgba(70,40,12,0)'); gr.addColorStop(1, `rgba(70,40,12,${body ? 0.3 : 0.16})`);
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  if (body) {
    gr = g.createLinearGradient(0, H * 0.52, 0, BODY_BOTTOM);                      // 越靠近沙子越暗、越偏沙色
    gr.addColorStop(0, 'rgba(120,78,34,0)'); gr.addColorStop(0.7, 'rgba(120,78,34,.34)'); gr.addColorStop(1, 'rgba(70,40,14,.74)');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = 'destination-out';
    for (let x = 70; x <= 350; x += 9) {                                           // 陷进沙里的底边
      const n = Math.sin(x * 12.9898) * 43758.5453, f = n - Math.floor(n);
      const r = 11 + f * 11, y = BODY_BOTTOM + 5 - f * 5;
      const rg = g.createRadialGradient(x, y, r * 0.35, x, y, r);
      rg.addColorStop(0, 'rgba(0,0,0,1)'); rg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = rg; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
    }
  }
  gradedCache.set(im, c);
  return c;
}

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

export function create({ root, photo, w, h, setHint, onDone }) {
  const dpr = pixelRatio(2);
  const iw = photo.naturalWidth || 900, ih = photo.naturalHeight || 1600;
  const cv = makeCanvas(root, w, h, dpr);
  const ctx = cv.getContext('2d');

  // ---------- 布局：背景照片铺满屏幕、底边对齐，其余东西都按它的比例摆 ----------
  const bs = Math.max(w / BW, h / BH);
  const bgW = BW * bs, bgH = BH * bs, bgX = (w - bgW) / 2, bgY = h - bgH;
  const baseY = h * 0.935;                                           // 椰子着地的那条线
  const cw = clamp(Math.min(w * 0.76, h * 0.37), 170, 560), k = cw / BODY_W;   // 椰子图片像素 → 屏幕
  const ix = w * 0.5 - BODY_CX * k, iy = baseY - BODY_BOTTOM * k;
  const us = Math.min(w * 1.3, h * 0.9) / UW, uh = UH * us;       // 伞：比椰子大得多，把椰子罩在下面
  const poleX = w * 0.5 - cw * 0.14, poleY = baseY - cw * 0.45;   // 杆底插在椰子后面的沙里，被椰子挡住
  const P = (x, y) => [ix + x * k, iy + y * k];
  const [holeX, waterY] = P(BODY_CX, HOLE_Y + HOLE_RY);   // 照片在这条线以下的部分看不见；再往上由 front.png 的弧形边挡住
  const cw0 = CARD_W * k, ch0 = cw0 * 1.36;

  // 海面上的光斑：和照片里虚化的光斑一个样子（一个个柔和的圆），各自忽明忽暗、慢慢漂
  const sparks = [];
  const place = sp => {
    do { sp.u = rand(0, 1); sp.v = Math.pow(rand(0, 1), 0.8); } while (sp.u > 0.62 && sp.v < 0.22);   // 右上角是棕榈叶，不放
    sp.r = rand(13, 30) * (0.75 + 0.5 * sp.v);                      // 越靠近岸边越大
  };
  for (let i = 0; i < 54; i++) { const sp = { ph: rand(TAU), w: rand(0.5, 1.5), cyc: -1 }; place(sp); sparks.push(sp); }

  let time = 0, cutT = -1, done = false, stage = 0, flashT = -9;
  const lids = [];                                                  // 削下来的盖子：飞出去，落在沙滩上
  const drops = [];                                                 // 溅出来的椰子水
  const surf = noiseLoop({ type: 'lowpass', freq: 600, q: 0.5 });   // 海浪声：一阵一阵地涌上来

  const off = onPointer(root, {
    down(p) {
      if (stage >= STAGES) return;
      const [bx, by] = P(BODY_CX, 270);
      if (Math.hypot(p.x - bx, p.y - by) > cw * 0.75) return;
      const [lw, lh] = LID_SIZE[stage], [lx, ly] = P(BODY_CX, TOPS[stage] + lh * 0.5);
      const dir = stage % 2 ? 1 : -1, u = cw / 240;                 // 一左一右地掉，后掉的叠在先掉的上面
      lids.push({ im: LID[stage], lw: lw * k, lh: lh * k, x: lx, y: ly, vx: dir * rand(70, 100) * u, vy: -rand(430, 520) * u,
        rot: 0, vr: dir * rand(3, 5), ground: baseY - (rand(0, 0.04) + (stage >> 1) * 0.1) * cw, rest: false });
      stage++;
      flashT = time;
      slice();
      if (stage >= 3) {                                             // 开了口，椰子水溅出来
        for (let i = 0; i < (stage === STAGES ? 26 : 10); i++) {
          const a = -Math.PI / 2 + rand(-0.9, 0.9), s = rand(120, 420) * u;
          drops.push({ x: holeX + rand(-60, 60) * k, y: waterY - 50 * k, vx: Math.cos(a) * s, vy: Math.sin(a) * s, r: rand(1.5, 4.5), life: 1, delay: rand(0.05, 0.18) });
        }
      }
      if (stage === STAGES) { cutT = time; setHint(''); }
      else setHint('再点一下');
    },
  });

  // 椰子脚下拥起来的一小圈沙：从背景照片的同一个位置取沙子的纹理，压暗（在椰子的影子里），盖在椰子底边上
  let mound = null;
  const mx = ix + IW * k * 0.1, mw = IW * k * 0.8, mh = cw * 0.16, my = baseY - mh * 0.62;
  function buildMound() {
    const c = document.createElement('canvas'); c.width = Math.ceil(mw * dpr); c.height = Math.ceil(mh * dpr);
    const g = c.getContext('2d');
    g.scale(dpr, dpr);
    g.drawImage(BG, bgX - mx, bgY - my, bgW, bgH);
    g.fillStyle = 'rgba(70,40,14,.66)'; g.fillRect(0, 0, mw, mh);
    g.globalCompositeOperation = 'destination-in';
    const m = document.createElement('canvas'); m.width = c.width; m.height = c.height;
    const q = m.getContext('2d');
    q.scale(dpr, dpr);
    for (let i = 0; i <= 26; i++) {
      const u = i / 26, n = Math.sin(i * 78.233) * 43758.5453, f = n - Math.floor(n);
      const x = mw * (0.14 + 0.72 * u), r = cw * (0.03 + 0.028 * f) * (0.65 + 0.35 * Math.sin(u * Math.PI));
      const y = mh * 0.62 + cw * 0.012 - r * 0.2 - Math.pow(Math.abs(u - 0.5) * 2, 2.2) * cw * 0.035;   // 两头顺着椰子底的弧度往上翘
      const rg = q.createRadialGradient(x, y, r * 0.2, x, y, r);
      rg.addColorStop(0, 'rgba(0,0,0,.95)'); rg.addColorStop(1, 'rgba(0,0,0,0)');
      q.fillStyle = rg; q.beginPath(); q.arc(x, y, r, 0, TAU); q.fill();
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(m, 0, 0);
    return c;
  }
  const img = (im, a = 1) => { const c = graded(im, true); if (c && a > 0) { ctx.globalAlpha = a; ctx.drawImage(c, ix, iy, IW * k, IH * k); ctx.globalAlpha = 1; } };
  function softShadow(x, y, rx, ry, a) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1, ry / rx);
    const g = ctx.createRadialGradient(0, 0, rx * 0.15, 0, 0, rx);
    g.addColorStop(0, `rgba(80,45,15,${a})`);
    g.addColorStop(1, 'rgba(80,45,15,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, rx, 0, TAU); ctx.fill();
    ctx.restore();
  }
  const stop = loop((dt, t) => {
    time = t;
    const sp = cutT >= 0 ? t - cutT : -1;
    const fin = sp >= 0 ? easeInOut(clamp((sp - 2.3) / 1.3, 0, 1)) : 0;
    const ph = (t / 6.5) % 1, up = ph < 0.36 ? Math.sin(ph / 0.36 * Math.PI / 2) : Math.cos((ph - 0.36) / 0.64 * Math.PI / 2);
    const rush = ph < 0.36 ? up : up * 0.45;
    surf.set((0.03 + 0.15 * rush * rush) * (1 - fin), 380 + 1500 * rush);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, w, h);
    const fade = 1 - easeOut(clamp(fin * 2, 0, 1));

    // 背景照片
    if (ready(BG)) ctx.drawImage(BG, bgX, bgY, bgW, bgH);
    else {
      const g0 = ctx.createLinearGradient(0, 0, 0, h);
      g0.addColorStop(0, '#bfe0ee'); g0.addColorStop(0.5, '#8fc8e6'); g0.addColorStop(0.56, '#e8c898'); g0.addColorStop(1, '#d9a868');
      ctx.fillStyle = g0; ctx.fillRect(0, 0, w, h);
    }
    // 海面在动：一道道横着的亮带慢慢扫过去，光斑此起彼伏
    ctx.save();
    ctx.beginPath(); ctx.rect(0, bgY + (SEA_TOP - 40) * bs, w, (RIDGE - SEA_TOP + 60) * bs); ctx.clip();
    ctx.globalCompositeOperation = 'screen';
    const seaTop = bgY + SEA_TOP * bs, seaH = (RIDGE - 30 - SEA_TOP) * bs;
    for (let i = 0; i < 4; i++) {                 // 涌过来的亮带
      const ph = (t * 0.045 + i / 4) % 1, y = seaTop + seaH * ph, bh = seaH * (0.05 + 0.07 * ph);
      const g = ctx.createLinearGradient(0, y - bh, 0, y + bh);
      const a = 0.16 * Math.sin(ph * Math.PI);
      g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, `rgba(255,255,255,${a})`); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g; ctx.fillRect(0, y - bh, w, bh * 2);
    }
    for (const sp of sparks) {
      const cyc = Math.floor((t * sp.w + sp.ph) / TAU);
      if (cyc !== sp.cyc) { if (sp.cyc >= 0) place(sp); sp.cyc = cyc; }      // 每暗下去一次就换个地方再亮
      const a = Math.pow(Math.max(0, Math.sin(t * sp.w + sp.ph)), 1.5) * 0.62;
      if (a < 0.01) continue;
      const x = bgX + sp.u * bgW + Math.sin(t * 0.3 + sp.ph) * 6, y = seaTop + sp.v * seaH, r = sp.r * bs;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(240,249,255,${a * 0.8})`);
      g.addColorStop(0.78, `rgba(240,249,255,${a})`);                       // 虚化的光斑边上比中间略亮
      g.addColorStop(1, 'rgba(240,249,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    }
    ctx.restore();

    // 沙丘盖回到光斑上面
    if (ready(SAND)) ctx.drawImage(SAND, bgX, bgY + SAND_Y0 * bs, bgW, SH * bs);

    // 伞：先在沙上落一大片伞影（椰子就在这片阴凉里），伞被海风吹得轻轻晃
    softShadow(poleX + UW * us * 0.2, poleY + uh * 0.1, UW * us * 0.5, UW * us * 0.13, 0.34);
    if (ready(UMBRELLA)) {
      ctx.save();
      ctx.translate(poleX, poleY);
      ctx.rotate(Math.sin(t * 0.9) * 0.01 + Math.sin(t * 2.3) * 0.003);
      ctx.drawImage(UMBRELLA, -POLE_X * us, -uh, UW * us, uh);
      ctx.restore();
    }

    // 椰子
    {
      const [sx, sy] = P(BODY_CX + 45, BODY_BOTTOM - 10);              // 照片里太阳在左上，影子落向右边
      softShadow(sx + cw * 0.08, sy, cw * 0.82, cw * 0.17, 0.6);
      softShadow(ix + BODY_CX * k, baseY - cw * 0.012, cw * 0.44, cw * 0.065, 0.8);   // 贴着地的那一圈最暗
    }
    img(BODY[stage]);

    // 照片：从豁口里往上滑出来（出水线以下的部分看不见），停一下，再铺满全屏
    if (sp > 0.35) {
      const rise = easeOut(clamp((sp - 0.35) / 1.25, 0, 1));
      const top0 = lerp(waterY, waterY - ch0 * 0.94, rise);      // 照片上边在屏幕上的位置
      const pw = lerp(cw0, w, fin), ph2 = lerp(ch0, h, fin);
      const px = lerp(holeX, w / 2, fin), py = lerp(top0 + ch0 / 2, h / 2, fin);
      const border = lerp(4, 0, fin);
      ctx.save();
      if (fin <= 0) { ctx.beginPath(); ctx.rect(0, 0, w, waterY); ctx.clip(); }
      ctx.translate(px, py);
      ctx.fillStyle = '#fffdf7';
      roundRect(ctx, -pw / 2 - border, -ph2 / 2 - border, pw + border * 2, ph2 + border * 2, lerp(7, 0, fin));
      ctx.fill();
      const cr = coverRect(iw, ih, pw, ph2);
      roundRect(ctx, -pw / 2, -ph2 / 2, pw, ph2, lerp(4, 0, fin));
      ctx.clip();
      ctx.drawImage(photo, cr.sx, cr.sy, cr.sw, cr.sh, -pw / 2, -ph2 / 2, pw, ph2);
      ctx.restore();
      img(FRONT, fade);
    }

    if (!mound && ready(BG)) mound = buildMound();
    if (mound && fade > 0) { ctx.globalAlpha = fade; ctx.drawImage(mound, mx, my, mw, mh); ctx.globalAlpha = 1;
      softShadow(ix + BODY_CX * k, baseY - cw * 0.03, cw * 0.4, cw * 0.045, 0.4 * fade); }   // 椰子底和沙交界的地方最暗

    // 盖子：翻着飞出去，落到沙滩上弹一下、躺平
    for (const L of lids) {
      if (!L.rest) {
        L.vy += 1700 * (cw / 240) * dt; L.x += L.vx * dt; L.y += L.vy * dt; L.rot += L.vr * dt;
        if (L.y > L.ground && L.vy > 0) {
          L.y = L.ground;
          if (L.vy < 160) { L.rest = true; L.target = Math.round(L.rot / Math.PI) * Math.PI; }
          else { L.vy *= -0.28; L.vx *= 0.45; L.vr *= 0.35; }
        }
      } else L.rot = lerp(L.rot, L.target, Math.min(1, dt * 10));
      const lc = graded(L.im, false);
      if (!lc || fade <= 0) continue;
      if (L.y > L.ground - L.lh) softShadow(L.x + L.lw * 0.08, L.ground + L.lh * 0.3, L.lw * 0.6, L.lw * 0.12, 0.4 * fade);
      ctx.save();
      ctx.globalAlpha = fade;
      ctx.translate(L.x, L.y);
      ctx.rotate(L.rot);
      ctx.drawImage(lc, -L.lw / 2, -L.lh / 2, L.lw, L.lh);
      ctx.restore();
    }

    // 刀光：一道从右划到左的亮线
    const fq = (t - flashT) / 0.22;
    if (fq >= 0 && fq < 1) {
      const q = fq, yy = TOPS[stage], [x0, y0] = P(400, yy - 6), [x1, y1] = P(20, yy + 26);
      const hx = lerp(x0, x1, easeOut(q)), hy = lerp(y0, y1, easeOut(q));
      const tx = lerp(x0, x1, easeOut(q) * 0.6), ty = lerp(y0, y1, easeOut(q) * 0.6);
      const g = ctx.createLinearGradient(tx, ty, hx, hy);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(1, `rgba(255,255,255,${1 - q})`);
      ctx.strokeStyle = g; ctx.lineWidth = 3.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(hx, hy); ctx.stroke();
    }

    // 椰子水：溅出去，受重力落下
    for (let i = drops.length - 1; i >= 0; i--) {
      const p = drops[i];
      if (p.delay > 0) { p.delay -= dt; continue; }
      p.life -= dt * 0.9;
      if (p.life <= 0) { drops.splice(i, 1); continue; }
      p.vy += 1100 * dt; p.vx *= Math.pow(0.5, dt); p.x += p.vx * dt; p.y += p.vy * dt;
      ctx.globalAlpha = clamp(p.life * 2.5, 0, 1) * fade * 0.85;
      const g = ctx.createRadialGradient(p.x - p.r * 0.3, p.y - p.r * 0.35, p.r * 0.1, p.x, p.y, p.r);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.7, 'rgba(240,244,240,.9)');
      g.addColorStop(1, 'rgba(190,205,200,.7)');
      ctx.fillStyle = g;
      const st = clamp(Math.hypot(p.vx, p.vy) / 500, 0, 0.8), a = Math.atan2(p.vy, p.vx);   // 飞得快的水珠拉长
      ctx.beginPath(); ctx.ellipse(p.x, p.y, p.r * (1 + st), p.r * (1 - st * 0.35), a, 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = 1;

    if (fin >= 1 && !done) {
      done = true;
      fadeOut(cv, 500);
      onDone();
      surf.stop();
      setTimeout(stop, 600);
    }
  });

  setHint('点一下椰子');

  return {
    tap: { x: ix + BODY_CX * k, y: iy + 270 * k },     // 手势玩法里“挥一下”等于点这里（椰子正中）
    destroy() {
      stop(); off(); surf.stop();
    },
  };
}

// 冬：整屏积雪盖住照片。手指在雪地上搓出雪球、拖着它滚，滚过的地方雪被卷走、露出照片；
// 滚好一大一小两个，叠成雪人，雪人退到右上角，照片完整露出。
// 雪面是一段 WebGL 片元着色器：一张起伏的高度场按斜射的阳光打光（迎光面白、背光面蓝），
// 加上风吹出的雪纹、雪粒反光、贴着雪面流动的雪雾，雪沟有立体的雪壁和投影。
// 雪球、雪人、飘雪、雪沫画在上面的 2D 画布里，都按速度和受力来动。
import { TAU, clamp, lerp, rand, easeOut, easeInOut, pixelRatio, makeCanvas, onPointer, loop, fadeOut } from '../util.js';
import { noiseLoop, crunch, thump } from '../audio.js';

const VERT = `
attribute vec2 a;
varying vec2 v;
void main(){ v = vec2(a.x*.5+.5, .5-a.y*.5); gl_Position = vec4(a,0.,1.); }`;

const FRAG = `
precision highp float;
varying vec2 v;
uniform vec2 uRes, uMaskPx;
uniform float uTime, uPA;
uniform sampler2D uPhoto, uMask;

float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(hash(i), hash(i+vec2(1.,0.)), f.x), mix(hash(i+vec2(0.,1.)), hash(i+vec2(1.,1.)), f.x), f.y);
}
float fbm(vec2 p){ return noise(p)*.55 + noise(p*2.1+7.)*.3 + noise(p*4.3+3.)*.15; }
// 雪面高度：顺着风向拉长的平缓雪丘 + 很浅的风纹 + 细小的坑洼
float height(vec2 p){
  vec2 d = vec2(p.x*.55 + p.y*.35, p.y*1.25 - p.x*.2);
  float drift = noise(d*1.05)*.62 + noise(d*2.3+5.)*.28 + noise(d*4.9+11.)*.07;
  float rip = noise(vec2(p.x*2.6 + p.y*1.1, p.y*13. - p.x*2.));
  return drift + rip*.011 + noise(p*24.)*.0045;
}

void main(){
  float asp = uRes.x/uRes.y;
  vec2 p = vec2(v.x*asp, v.y)*2.4;

  const float e = .012;
  float h0 = height(p);
  vec3 n = normalize(vec3(-(height(p+vec2(e,0.))-h0)/e*.55, -(height(p+vec2(0.,e))-h0)/e*.55, 1.));
  vec3 Ld = normalize(vec3(-.62,-.6,.5));        // 低角度的阳光，从左上来
  float diff = max(dot(n, Ld), 0.);
  float lit = smoothstep(.12,.88,diff);
  vec3 col = mix(vec3(.775,.845,.945), vec3(1.,.995,.985), lit);
  col *= .95 + .08*smoothstep(.3,.7,h0);         // 低洼处略暗
  // 雪的颗粒感
  col += (noise(p*150.)-.5)*.035 + (hash(gl_FragCoord.xy)-.5)*.03;
  // 贴着雪面被风吹着走的雪雾
  float sd = fbm(vec2(p.x*2.2 - uTime*.32, p.y*8. + sin(p.x*1.7)*.6 - uTime*.04));
  sd = smoothstep(.52,.78,sd) * (.55+.45*sin(uTime*.21+p.x*.8));
  col = mix(col, vec3(1.), sd*.2);
  // 雪粒反光：迎光的坡上一闪一闪
  vec2 cell = floor(gl_FragCoord.xy/max(1.5, uRes.y/560.));
  float hs = hash(cell);
  float tw = pow(max(0., sin(uTime*(1.2+hs*3.)+hs*60.)), 10.);
  col += step(.982,hs) * tw * smoothstep(.4,.8,lit) * 1.1;

  // 被雪球卷走的地方：露出照片
  vec2 px = uMaskPx;
  float m = texture2D(uMask, v).a*.4 + (texture2D(uMask, v+vec2(px.x,0.)).a + texture2D(uMask, v-vec2(px.x,0.)).a
          + texture2D(uMask, v+vec2(0.,px.y)).a + texture2D(uMask, v-vec2(0.,px.y)).a)*.15;
  float open = smoothstep(.35,.65,m);
  vec2 grad = vec2(texture2D(uMask, v+vec2(px.x*2.,0.)).a - texture2D(uMask, v-vec2(px.x*2.,0.)).a,
                   texture2D(uMask, v+vec2(0.,px.y*2.)).a - texture2D(uMask, v-vec2(0.,px.y*2.)).a);
  vec2 L = normalize(Ld.xy);
  float edge = m*(1.-m)*4.;
  // 雪沟两侧的雪壁：迎光的一侧亮，背光的一侧暗，沟边被压实的雪偏蓝
  col *= 1. + clamp(dot(grad, L), -1., 1.)*.4*edge;
  col = mix(col, col*vec3(.76,.86,.97), smoothstep(.02,.3,m)*.3);

  vec2 pu = v;                                   // 与 CSS object-fit: cover 一致
  if(asp>uPA) pu.y = (v.y-.5)*(uPA/asp)+.5; else pu.x = (v.x-.5)*(asp/uPA)+.5;
  vec3 photo = texture2D(uPhoto, pu).rgb;
  // 雪有厚度：雪壁在沟底投下一道影子
  float wall = 1. - smoothstep(.35,.65, texture2D(uMask, v + L*px*3.5).a);
  photo *= mix(vec3(1.), vec3(.55,.64,.78), wall*.7);

  gl_FragColor = vec4(mix(col, photo, open), 1.);
}`;

function compile(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
  return s;
}

function texture(gl, unit, source) {
  const t = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}

// 一个柔边的白点，雪花和雪沫都用它。
function softDot(rgb = '255,255,255') {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 32;
  const c = cv.getContext('2d');
  const g = c.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, `rgba(${rgb},1)`);
  g.addColorStop(0.35, `rgba(${rgb},.85)`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  c.fillStyle = g;
  c.fillRect(0, 0, 32, 32);
  return cv;
}

// ---------- 雪球 ----------
// 照着真实雪球来做：阳光从左上照过来，迎光面亮白、背光面是蓝色阴影；
// 表面是一粒粒的雪，轮廓是毛糙不规则的，受光面上有雪晶一闪一闪。
// 三张预先算好的小图：表面颗粒（可平铺，滚动时跟着走）、光影（固定不转）、毛边轮廓（跟着转）。
const hash2 = (x, y) => { const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return v - Math.floor(v); };
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), w = yf * yf * (3 - 2 * yf);
  return lerp(lerp(hash2(xi, yi), hash2(xi + 1, yi), u), lerp(hash2(xi, yi + 1), hash2(xi + 1, yi + 1), u), w);
}
function pixels(S, fn) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const c = cv.getContext('2d'), id = c.createImageData(S, S), d = id.data;
  for (let y = 0, i = 0; y < S; y++) for (let x = 0; x < S; x++, i += 4) {
    const [r, g, b, a] = fn(x, y);
    d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = a;
  }
  c.putImageData(id, 0, 0);
  return cv;
}

const BALL_S = 320, TILE_S = 192, EDGE = 0.86;     // EDGE：轮廓平均半径占小图半边的比例
let BALL = null;
function ballAssets() {
  // 表面颗粒：白底上一团团松雪的浅坑 + 一粒粒雪晶的明暗
  const tile = document.createElement('canvas');
  tile.width = tile.height = TILE_S;
  const t = tile.getContext('2d');
  t.fillStyle = '#fff';
  t.fillRect(0, 0, TILE_S, TILE_S);
  for (let i = 0; i < 2600; i++) {
    const lump = i < 40, x = rand(TILE_S), y = rand(TILE_S), r = lump ? rand(3, 8) : rand(0.35, 1.05);
    t.fillStyle = lump ? `rgba(120,150,200,${rand(0.03, 0.08)})`
      : i % 3 ? `rgba(115,145,195,${rand(0.08, 0.2)})` : `rgba(255,255,255,${rand(0.5, 1)})`;
    for (const ox of [-TILE_S, 0, TILE_S]) for (const oy of [-TILE_S, 0, TILE_S]) {
      t.beginPath(); t.arc(x + ox, y + oy, r, 0, TAU); t.fill();
    }
  }
  // 光影：把雪球当成表面坑坑洼洼的球来打光
  const L = [-0.56, -0.62, 0.55], H = BALL_S / 2;
  const shade = pixels(BALL_S, (x, y) => {
    let nx = (x - H) / (H * EDGE), ny = (y - H) / (H * EDGE);
    const rr = Math.min(0.98, Math.hypot(nx, ny)), k = rr / (Math.hypot(nx, ny) || 1);
    nx *= k; ny *= k;
    const bump = 0.2;
    nx += (vnoise(x * 0.1, y * 0.1) - 0.5) * bump + (vnoise(x * 0.3 + 9, y * 0.3) - 0.5) * bump * 0.5;
    ny += (vnoise(x * 0.1 + 31, y * 0.1 + 7) - 0.5) * bump + (vnoise(x * 0.3, y * 0.3 + 5) - 0.5) * bump * 0.5;
    const nz = Math.sqrt(Math.max(0.02, 1 - Math.min(0.98, nx * nx + ny * ny)));
    const diff = nx * L[0] + ny * L[1] + nz * L[2];
    let a = clamp((diff + 0.28) / 0.95, 0, 1);
    a = a * a * (3 - 2 * a);
    const bounce = clamp((ny - 0.45) / 0.5, 0, 1) * 0.3;          // 雪地反上来的光，球底不会死黑
    const g = (hash2(x, y) - 0.5) * 9;                           // 细颗粒
    return [lerp(146, 255, a) + bounce * 60 + g, lerp(172, 254, a) + bounce * 48 + g, lerp(224, 251, a) + bounce * 18 + g, 255];
  });
  // 轮廓：半径随角度起伏，边缘是一粒粒的，不是一条光滑的线
  const mask = pixels(BALL_S, (x, y) => {
    const dx = (x - H) / H, dy = (y - H) / H, r = Math.hypot(dx, dy), ang = Math.atan2(dy, dx);
    const cx = Math.cos(ang), sy = Math.sin(ang);
    const R = EDGE + (vnoise(cx * 2.2 + 5, sy * 2.2 + 5) - 0.5) * 0.05 + (vnoise(cx * 9 + 20, sy * 9 + 20) - 0.5) * 0.03
      + (vnoise(x * 0.3, y * 0.3) - 0.5) * 0.025;
    const a = clamp((R - r) / 0.022 + (hash2(x * 1.7, y * 1.3) - 0.5) * 1.1, 0, 1);
    return [255, 255, 255, a * 255];
  });
  const scratch = document.createElement('canvas');
  scratch.width = scratch.height = BALL_S;
  const sctx = scratch.getContext('2d');
  // 受光面上的雪晶：位置固定在球上，各闪各的
  const glints = Array.from({ length: 26 }, () => {
    const a = rand(TAU), d = Math.sqrt(Math.random()) * 0.7;
    return { x: Math.cos(a) * d - 0.2, y: Math.sin(a) * d - 0.22, ph: rand(TAU), sp: rand(1.3, 3.4), s: rand(0.5, 1.2) };
  });
  return { tile, shade, mask, scratch, sctx, pattern: sctx.createPattern(tile, 'repeat'), glints, dot: softDot() };
}

function drawBall(c, x, y, r, ox, oy) {
  if (r < 1) return;
  const B = BALL || (BALL = ballAssets());
  // 落在雪上的影子：偏蓝，往右下拉长
  c.save();
  c.translate(x + r * 0.34, y + r * 0.42);
  c.rotate(0.75);
  c.scale(1.25, 0.8);
  const sg = c.createRadialGradient(0, 0, r * 0.25, 0, 0, r * 1.12);
  sg.addColorStop(0, 'rgba(58,96,170,.5)');
  sg.addColorStop(0.6, 'rgba(70,110,180,.28)');
  sg.addColorStop(1, 'rgba(80,120,190,0)');
  c.fillStyle = sg;
  c.beginPath(); c.arc(0, 0, r * 1.12, 0, TAU); c.fill();
  c.restore();

  const g = B.sctx, S = BALL_S, k = S * EDGE / (2 * r);            // 屏幕上 1 点 = 小图里 k 个像素
  const tile = Math.max(S * 0.3, 120 * k), ts = tile / TILE_S;    // 雪粒在屏幕上大小固定，球再大也是细的
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'source-over';
  g.clearRect(0, 0, S, S);
  g.save();                                                        // 颗粒跟着滚动走
  g.translate(((ox * k) % tile + tile) % tile - tile, ((oy * k) % tile + tile) % tile - tile);
  g.scale(ts, ts);
  g.fillStyle = B.pattern;
  g.fillRect(0, 0, (S + tile * 2) / ts, (S + tile * 2) / ts);
  g.restore();
  g.globalCompositeOperation = 'multiply';                         // 光影不跟着转
  g.drawImage(B.shade, 0, 0);
  g.globalCompositeOperation = 'destination-in';                   // 毛边轮廓跟着转
  g.translate(S / 2, S / 2);
  g.rotate((ox - oy) / (r * 2.2));
  g.drawImage(B.mask, -S / 2, -S / 2);

  const half = r / EDGE;
  c.drawImage(B.scratch, x - half, y - half, half * 2, half * 2);

  const t = performance.now() / 1000, a0 = c.globalAlpha;         // 雪晶反射阳光
  c.globalCompositeOperation = 'lighter';
  for (const q of B.glints) {
    const tw = Math.pow(Math.max(0, Math.sin(t * q.sp + q.ph)), 6);
    if (tw < 0.05) continue;
    const s = Math.max(1.2, r * 0.045) * q.s * (0.6 + tw);
    c.globalAlpha = a0 * tw;
    c.drawImage(B.dot, x + q.x * r - s, y + q.y * r - s, s * 2, s * 2);
  }
  c.globalCompositeOperation = 'source-over';
  c.globalAlpha = a0;
}

// 正面的雪人，照真实的小雪人来：细树枝手臂、红围巾、两粒小黑眼睛、一小截胡萝卜鼻子、一道细细的笑。
// (x, y) 是身体球心，k 是整体缩放，f 是五官出现的进度 0..1。
function twig(c, x0, y0, len, ang, wd, forks) {
  const ex = x0 + Math.cos(ang) * len, ey = y0 + Math.sin(ang) * len;
  const seg = (ax, ay, bx, by, w) => {
    c.lineWidth = w; c.strokeStyle = '#6b3f22';
    c.beginPath(); c.moveTo(ax, ay); c.lineTo(bx, by); c.stroke();
    c.lineWidth = w * 0.4; c.strokeStyle = 'rgba(214,150,96,.85)';      // 朝阳的一侧有一道亮边
    c.beginPath(); c.moveTo(ax - w * 0.2, ay - w * 0.25); c.lineTo(bx - w * 0.2, by - w * 0.25); c.stroke();
  };
  for (const [at, da, fl] of forks) {     // 分叉：在主枝的 at 处，偏 da 弧度，长 fl
    const bx = x0 + Math.cos(ang) * len * at, by = y0 + Math.sin(ang) * len * at;
    seg(bx, by, bx + Math.cos(ang + da) * len * fl, by + Math.sin(ang + da) * len * fl, wd * 0.7);
  }
  seg(x0, y0, ex, ey, wd);
}

function drawSnowman(c, x, y, r1, r2, k, f, head) {
  const hd = head || { x, y: y - (r1 * 0.8 + r2 * 0.75) * k };
  const R = r2 * k, B = r1 * k;
  drawBall(c, x, y, B, 0, 0);
  drawBall(c, hd.x, hd.y, R, 30, 12);
  if (f <= 0) return;
  const pop = t => easeOut(clamp(t, 0, 1));
  c.lineCap = 'round';

  const a = pop(f * 1.6);               // 树枝手臂：插在身体两侧，末端分叉
  if (a > 0) {
    const wd = Math.max(1.2, B * 0.045);
    twig(c, x - B * 0.78, y - B * 0.22, B * 0.85 * a, Math.PI + 0.38, wd, [[0.55, 0.6, 0.32], [0.72, -0.5, 0.26]]);
    twig(c, x + B * 0.8, y - B * 0.05, B * 0.9 * a, -0.06, wd, [[0.6, -0.62, 0.34], [0.68, 0.5, 0.28]]);
  }

  const sc = pop(f * 2.2 - 0.5);        // 围巾：一条红色的针织围巾绕在脖子上，一头垂下来
  if (sc > 0) {
    const ny = (hd.y + R * 0.82 + (y - B * 0.78)) / 2, nw = Math.min(R * 0.98, B * 0.8), th = R * 0.34;
    const band = (x0, x1, sag, wd) => {   // 一段有厚度的弧形织带
      c.beginPath();
      c.moveTo(x0, ny - wd / 2);
      c.quadraticCurveTo((x0 + x1) / 2, ny - wd / 2 + sag, x1, ny - wd / 2);
      c.lineTo(x1, ny + wd / 2);
      c.quadraticCurveTo((x0 + x1) / 2, ny + wd / 2 + sag * 1.25, x0, ny + wd / 2);
      c.closePath();
    };
    const knit = (x0, y0, x1, y1, n, ang) => {   // 针织的一道道罗纹
      c.strokeStyle = 'rgba(90,10,14,.33)';
      c.lineWidth = Math.max(0.6, R * 0.014);
      for (let i = 1; i < n; i++) {
        const t = i / n, px = lerp(x0, x1, t), py = lerp(y0, y1, t);
        c.beginPath(); c.moveTo(px - Math.cos(ang) * th * 0.5, py - Math.sin(ang) * th * 0.5);
        c.lineTo(px + Math.cos(ang) * th * 0.5, py + Math.sin(ang) * th * 0.5); c.stroke();
      }
    };
    c.save();
    c.globalAlpha *= clamp(sc * 1.5, 0, 1);
    c.shadowColor = 'rgba(40,60,110,.45)';
    c.shadowBlur = R * 0.12; c.shadowOffsetX = R * 0.05; c.shadowOffsetY = R * 0.07;
    // 垂下来的一头（先画，压在围脖下面）
    const tx = hd.x + nw * 0.42, tl = R * 0.95 * sc, tw = th * 0.86;
    const tg = c.createLinearGradient(tx - tw / 2, 0, tx + tw / 2, 0);
    tg.addColorStop(0, '#d8473f'); tg.addColorStop(0.55, '#c12f2d'); tg.addColorStop(1, '#8e1c20');
    c.fillStyle = tg;
    c.beginPath();
    c.moveTo(tx - tw / 2, ny);
    c.lineTo(tx + tw / 2, ny);
    c.lineTo(tx + tw / 2 + R * 0.1, ny + tl);
    c.lineTo(tx - tw / 2 + R * 0.06, ny + tl);
    c.closePath(); c.fill();
    c.shadowColor = 'transparent';
    c.save(); c.clip();
    knit(tx + R * 0.02, ny + th * 0.4, tx + R * 0.08, ny + tl, 8, 0);
    c.restore();
    c.strokeStyle = '#a82226';             // 流苏
    c.lineWidth = Math.max(0.8, R * 0.022);
    c.lineCap = 'round';
    for (let i = 0; i <= 5; i++) {
      const fx = tx - tw / 2 + R * 0.06 + (tw + R * 0.04) * i / 5;
      c.beginPath(); c.moveTo(fx, ny + tl - 1); c.lineTo(fx + R * 0.02, ny + tl + R * 0.13); c.stroke();
    }
    // 围脖
    c.shadowColor = 'rgba(40,60,110,.45)';
    const bg = c.createLinearGradient(0, ny - th / 2, 0, ny + th * 0.9);
    bg.addColorStop(0, '#e2554a'); bg.addColorStop(0.5, '#c8322f'); bg.addColorStop(1, '#8a1a1f');
    c.fillStyle = bg;
    band(hd.x - nw, hd.x + nw, th * 0.55, th);
    c.fill();
    c.shadowColor = 'transparent';
    c.save(); c.clip();
    for (let i = 1; i < 16; i++) {         // 罗纹跟着弧度走
      const t = i / 16, px = lerp(hd.x - nw, hd.x + nw, t), sag = th * 0.55 * 4 * t * (1 - t);
      c.strokeStyle = 'rgba(90,10,14,.33)';
      c.lineWidth = Math.max(0.6, R * 0.014);
      c.beginPath(); c.moveTo(px - (t - 0.5) * th * 0.5, ny - th * 0.6 + sag); c.lineTo(px + (t - 0.5) * th * 0.5, ny + th * 0.7 + sag * 1.25); c.stroke();
    }
    const hl = c.createLinearGradient(hd.x - nw, 0, hd.x + nw, 0);   // 左边受光
    hl.addColorStop(0, 'rgba(255,220,200,.3)'); hl.addColorStop(0.5, 'rgba(255,220,200,0)'); hl.addColorStop(1, 'rgba(40,0,20,.25)');
    c.fillStyle = hl;
    c.fillRect(hd.x - nw, ny - th, nw * 2, th * 3);
    c.restore();
    c.restore();
  }

  const e = pop(f * 3);                 // 眼睛：两粒小小的黑石子，带一点反光
  for (const s of [-1, 1]) {
    const ex = hd.x + s * R * 0.3 + R * 0.04, ey = hd.y - R * 0.12, er = R * 0.07 * e;
    if (er < 0.3) continue;
    c.fillStyle = '#1d1f26';
    c.beginPath(); c.ellipse(ex, ey, er * (s < 0 ? 0.8 : 1.05), er, 0, 0, TAU); c.fill();
    c.fillStyle = 'rgba(255,255,255,.75)';
    c.beginPath(); c.arc(ex - er * 0.3, ey - er * 0.35, er * 0.28, 0, TAU); c.fill();
  }

  const n = pop(f * 3 - 0.3);           // 鼻子：一小截胡萝卜头
  if (n > 0) {
    const nx = hd.x + R * 0.04, ny = hd.y + R * 0.06, nr = R * 0.075 * n;
    const g = c.createRadialGradient(nx - nr * 0.3, ny - nr * 0.4, nr * 0.1, nx, ny, nr * 1.2);
    g.addColorStop(0, '#ffb066');
    g.addColorStop(0.6, '#ee7a26');
    g.addColorStop(1, '#b8500f');
    c.fillStyle = g;
    c.beginPath(); c.ellipse(nx, ny, nr * 0.85, nr * 1.15, 0.2, 0, TAU); c.fill();
  }

  const m = pop(f * 3 - 0.6);           // 嘴：一道细细的弧线
  if (m > 0) {
    c.strokeStyle = '#2a2026';
    c.lineWidth = Math.max(1, R * 0.03);
    c.beginPath();
    c.arc(hd.x + R * 0.03, hd.y + R * 0.02, R * 0.36, Math.PI * 0.5 - 0.52 * m, Math.PI * 0.5 + 0.52 * m);
    c.stroke();
  }
}

export function create({ root, photo, w, h, setHint, onDone }) {
  const minDim = Math.min(w, h);
  const DOT = softDot();

  // ---------- 雪地 ----------  // ---------- 雪地和极光 ----------
  const glDpr = pixelRatio(1.5);
  const glCanvas = makeCanvas(root, w, h, glDpr);
  const gl = glCanvas.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'high-performance' });

  // 滚过的轨迹画在一张小画布上，传给着色器当遮罩
  const mk = clamp(360 / Math.max(w, h), 0.2, 0.5);
  const mask = document.createElement('canvas');
  mask.width = Math.round(w * mk); mask.height = Math.round(h * mk);
  const mctx = mask.getContext('2d');
  mctx.lineCap = 'round';
  mctx.strokeStyle = '#fff';
  let maskDirty = true;

  let U = null;
  let flat = null, fctx = null;           // 没有 WebGL 时的普通画布
  if (gl) {
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'a');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    const iw = photo.naturalWidth || 900, ih = photo.naturalHeight || 1600;
    const k = Math.min(1, 1600 / Math.max(iw, ih));
    const pc = document.createElement('canvas');
    pc.width = Math.round(iw * k); pc.height = Math.round(ih * k);
    pc.getContext('2d').drawImage(photo, 0, 0, pc.width, pc.height);
    texture(gl, 0, pc);
    texture(gl, 1, mask);

    U = {};
    for (const n of ['uRes', 'uMaskPx', 'uTime', 'uPA', 'uPhoto', 'uMask']) U[n] = gl.getUniformLocation(prog, n);
    gl.uniform1i(U.uPhoto, 0);
    gl.uniform1i(U.uMask, 1);
    gl.uniform2f(U.uRes, glCanvas.width, glCanvas.height);
    gl.uniform2f(U.uMaskPx, 1 / mask.width, 1 / mask.height);
    gl.uniform1f(U.uPA, iw / ih);
    gl.viewport(0, 0, glCanvas.width, glCanvas.height);
  } else {
    glCanvas.remove();
    flat = makeCanvas(root, w, h, 1);
    fctx = flat.getContext('2d');
  }

  function paintFlat() {                   // 普通画布：铺一层雪色，再按轨迹挖掉
    if (!fctx) return;
    fctx.globalCompositeOperation = 'source-over';
    const g = fctx.createLinearGradient(0, 0, flat.width * 0.3, flat.height);
    g.addColorStop(0, '#f7fafe');
    g.addColorStop(1, '#dbe6f3');
    fctx.fillStyle = g;
    fctx.fillRect(0, 0, flat.width, flat.height);
    fctx.globalCompositeOperation = 'destination-out';
    fctx.drawImage(mask, 0, 0, flat.width, flat.height);
  }
  paintFlat();

  // ---------- 雪球、雪花 ----------
  const dpr = pixelRatio(2);
  const top = makeCanvas(root, w, h, dpr);
  const ctx = top.getContext('2d');

  const R0 = 15, R1 = minDim * 0.19, R2 = minDim * 0.135;
  const ball = (x, y, max, grow, born) => ({ x, y, vx: 0, vy: 0, r: R0, max, grow, ox: 0, oy: 0, born });
  // 一开始雪地上什么都没有：手指按在哪里、搓起来，雪球就从哪里冒出来
  let b1 = null, b2 = null, active = null;
  let phase = 'roll1';   // roll1 → roll2 → stack → build → final → done
  let phaseT = 0, time = 0, target = null, done = false, pulse = -9;
  let stackFrom = null, final = null;
  const er = b => b.r;

  // 雪花分远近：近的大、落得快、被风带得多
  const flakes = Array.from({ length: clamp(Math.round(w * h / 2600), 110, 320) }, () => {
    const z = Math.pow(Math.random(), 1.6);
    return { x: rand(w), y: rand(h), vx: 0, vy: 0, z, r: lerp(1.4, 6.5, z * z), ph: rand(TAU) };
  });
  const puffs = [];      // 雪球扬起的雪沫
  const rumble = noiseLoop({ type: 'lowpass', freq: 500, q: 0.6 });   // 滚雪球的沙沙声
  let sinceCrunch = 0;

  function carve(x0, y0, x1, y1, r) {
    mctx.lineWidth = r * 1.85 * mk;
    mctx.beginPath(); mctx.moveTo(x0 * mk, y0 * mk); mctx.lineTo(x1 * mk, y1 * mk); mctx.stroke();
    maskDirty = true;
  }

  function setPhase(p) { phase = p; phaseT = time; }

  function spawnSecond() {                 // 大雪球滚好了，等手指再搓出一个小的
    b1.vx = b1.vy = 0;
    active = null;
    target = null;
    setPhase('roll2');
    setHint('再搓一个小一点的');
  }

  function begin(p) {                      // 手指落下的地方搓出一个小雪球
    if (phase === 'roll1' && !b1) {
      b1 = active = ball(p.x, p.y, R1, (R1 - R0) / ((w + h) * 1.25), time);
      crunch(0.8);
      setHint('');
    } else if (phase === 'roll2' && !b2) {
      let x = p.x, y = p.y;                // 不能搓在大雪球身上，挪到它旁边
      const dx = x - b1.x, dy = y - b1.y, d = Math.hypot(dx, dy) || 1, min = b1.r + R0 + 6;
      if (d < min) { x = b1.x + dx / d * min; y = b1.y + dy / d * min; }
      b2 = active = ball(clamp(x, R0, w - R0), clamp(y, R0, h - R0), R2, (R2 - R0) / ((w + h) * 0.75), time);
      crunch(0.8);
      setHint('');
    }
  }

  const off = onPointer(root, {
    down(p) { if (phase === 'roll1' || phase === 'roll2') { begin(p); target = p; } },
    move(p) { if (target) target = p; },
    up() { target = null; },
  });

  // 雪球有分量：被手指像弹簧一样拉着走，越大越沉；松手后还会滚一小段
  function roll(dt) {
    const b = active;
    if (!b) return;
    const heavy = lerp(1, 0.5, clamp((b.r - R0) / (R1 - R0), 0, 1));
    if (target) {
      b.vx += ((target.x - b.x) * 70 * heavy - b.vx * 13) * dt;
      b.vy += ((target.y - b.y) * 70 * heavy - b.vy * 13) * dt;
    } else {
      const f = Math.pow(0.012, dt);
      b.vx *= f; b.vy *= f;
    }
    const speed = Math.hypot(b.vx, b.vy);
    if (speed < 2) return;
    // 滚得越快越响，球越大声音越沉；每滚一小段“咯吱”一下
    rumble.set(clamp(speed / 900, 0, 1) * 0.22, lerp(900, 380, heavy < 1 ? (1 - heavy) * 2 : 0));
    const R = er(b);
    let nx = b.x + b.vx * dt, ny = b.y + b.vy * dt;
    const cx = clamp(nx, R * 0.5, w - R * 0.5), cy = clamp(ny, R * 0.5, h - R * 0.5);
    if (cx !== nx) b.vx = 0;
    if (cy !== ny) b.vy = 0;
    nx = cx; ny = cy;
    if (b === b2) {                       // 小雪球碰到大雪球：滚够大了就叠上去，否则被挡住
      const dx = nx - b1.x, dy = ny - b1.y, d = Math.hypot(dx, dy) || 1, min = er(b1) + R;
      if (d < min + 4 && b.r >= b.max) {
        stackFrom = { x: b.x, y: b.y };
        target = null;
        setPhase('stack');
        setHint('');
        return;
      }
      if (d < min) {
        nx = b1.x + dx / d * min; ny = b1.y + dy / d * min;
        const vn = (b.vx * dx + b.vy * dy) / d;
        if (vn < 0) { b.vx -= vn * dx / d; b.vy -= vn * dy / d; }
      }
    }
    const mx = nx - b.x, my = ny - b.y, dist = Math.hypot(mx, my);
    if (dist < 0.05) return;
    carve(b.x, b.y, nx, ny, R);
    sinceCrunch += dist;
    if (sinceCrunch > 26) { sinceCrunch = 0; crunch(clamp(0.35 + speed / 900, 0.35, 1)); }
    // 两侧扬起雪沫，滚得越快越多
    const n = Math.min(4, Math.floor(dist * 0.12 + Math.random()));
    for (let i = 0; i < n && puffs.length < 160; i++) {
      const s = Math.random() < 0.5 ? -1 : 1, ux = mx / dist, uy = my / dist, sp = rand(30, 110) + speed * 0.15;
      puffs.push({
        x: b.x + (-uy * s * rand(0.7, 1.05) - ux * rand(0, 0.5)) * R, y: b.y + (ux * s * rand(0.7, 1.05) - uy * rand(0, 0.5)) * R,
        vx: -uy * s * sp + ux * speed * 0.2, vy: ux * s * sp + uy * speed * 0.2 - rand(10, 40),
        r: rand(1.1, 3), life: 1, d: rand(1.2, 2.4),
      });
    }
    b.ox += mx; b.oy += my;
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
    const rolling = phase === 'roll1' || phase === 'roll2';
    if (rolling) roll(dt);
    if (!rolling || !active || Math.hypot(active.vx, active.vy) < 2) rumble.set(0);

    if (gl) {
      if (maskDirty) {
        gl.activeTexture(gl.TEXTURE1);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, mask);
      }
      if (phase !== 'done') {
        gl.uniform1f(U.uTime, t);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    } else if (maskDirty) paintFlat();
    maskDirty = false;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    if (rolling) {
      if (b1) drawBall(ctx, b1.x, b1.y, er(b1) * easeOut(clamp((t - b1.born) / 0.35, 0, 1)), b1.ox, b1.oy);
      if (b2) drawBall(ctx, b2.x, b2.y, er(b2) * easeOut(clamp((t - b2.born) / 0.4, 0, 1)), b2.ox, b2.oy);
      const p = (t - pulse) / 0.6;        // 滚够大时闪一圈
      if (p >= 0 && p < 1) {
        const b = phase === 'roll2' && (!b2 || b2.r < b2.max) ? b1 : active;
        ctx.strokeStyle = `rgba(255,255,255,${1 - p})`;
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(b.x, b.y, er(b) + 6 + p * 26, 0, TAU); ctx.stroke();
      }
    } else if (phase === 'stack') {
      const k = easeInOut(clamp((t - phaseT) / 0.55, 0, 1)), P = 1;
      const hd = headOf(b1.x, b1.y, P);
      const hop = Math.sin(k * Math.PI) * R2 * P * 0.9;
      drawSnowman(ctx, b1.x, b1.y, R1, R2, P, 0, { x: lerp(stackFrom.x, hd.x, k), y: lerp(stackFrom.y, hd.y, k) - hop });
      if (k >= 1) { setPhase('build'); thump(); }
    } else if (phase === 'build') {
      const f = clamp((t - phaseT) / 1.0, 0, 1);
      drawSnowman(ctx, b1.x, b1.y, R1, R2, 1, f);
      if (t - phaseT > 1.5) {
        const k = clamp(minDim * 0.3 / (R1 * 1.8 + R2 * 1.75), 0.3, 0.7);
        final = { k, x: w - 20 - R1 * k * 1.5, y: 66 + (R2 * 1.75 + R1 * 0.8) * k };
        fadeOut(gl ? glCanvas : flat, 1300);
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

    // 雪沫：飞出去、慢下来、散掉
    for (let i = puffs.length - 1; i >= 0; i--) {
      const p = puffs[i];
      p.life -= dt * p.d;
      if (p.life <= 0) { puffs.splice(i, 1); continue; }
      const f = Math.pow(0.03, dt);
      p.vx *= f; p.vy = p.vy * f + 60 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      const s = p.r * (2.2 - p.life);
      ctx.globalAlpha = p.life * 0.8;
      ctx.drawImage(DOT, p.x - s, p.y - s, s * 2, s * 2);
    }

    // 一直在下的雪：有下落的末速度、一阵阵的风，雪球滚过时会把附近的雪花带起来
    const wind = Math.sin(t * 0.23) * 22 + Math.sin(t * 0.61 + 1.3) * 16 + Math.max(0, Math.sin(t * 0.11)) * 34;
    const mv = rolling ? active : null, mr = mv ? er(mv) : 0;
    for (const f of flakes) {
      const fall = lerp(26, 105, f.z);
      const tx = wind * (0.35 + f.z) + Math.sin(t * 1.3 + f.ph + f.y * 0.01) * 14, ty = fall + Math.cos(t * 0.9 + f.ph) * 6;
      f.vx += (tx - f.vx) * dt * 2.2;
      f.vy += (ty - f.vy) * dt * 2.2;
      if (mv) {
        const dx = f.x - mv.x, dy = f.y - mv.y, d = Math.hypot(dx, dy), reach = mr * 2.4 + 30;
        if (d < reach) {
          const k = (1 - d / reach) * f.z, sp = Math.hypot(mv.vx, mv.vy);
          f.vx += (mv.vx * 2.2 + dx / (d + 1) * (120 + sp * 0.6)) * k * dt * 4;
          f.vy += (mv.vy * 2.2 + dy / (d + 1) * (120 + sp * 0.6)) * k * dt * 4;
        }
      }
      f.x += f.vx * dt; f.y += f.vy * dt;
      if (f.y > h + 6) { f.y = -6; f.x = rand(w); f.vy = fall; }
      if (f.x > w + 6) f.x = -6; else if (f.x < -6) f.x = w + 6;
      ctx.globalAlpha = lerp(0.6, 1, f.z);
      ctx.drawImage(DOT, f.x - f.r, f.y - f.r, f.r * 2, f.r * 2);
    }
    ctx.globalAlpha = 1;
  });

  setHint('用手指在雪地上搓，搓出一个雪球');

  return {
    destroy() {
      stop(); off(); rumble.stop();
      if (gl) { const ext = gl.getExtension('WEBGL_lose_context'); if (ext) ext.loseContext(); }
    },
  };
}

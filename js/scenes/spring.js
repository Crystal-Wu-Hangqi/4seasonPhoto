// 春：樱花漂在清透的池水上。手指划开花，水波荡开，水底的照片透出来。
// 水面是一段 WebGL 片元着色器：底图用真实水面照片 assets/water/pool.jpg，再加折射晃动、流动的光网和闪光；
// 没有这张图时退回纯代码画的水。花是叠在上面的 2D 画布。
// 花的贴图：assets/flowers/1.png … 6.png（透明背景的单朵花）存在就用它们，否则用代码画的花。
import { TAU, clamp, rand, easeInOut, pixelRatio, makeCanvas, onPointer, loop, fadeOut } from '../util.js';
import { noiseLoop, drip, splash } from '../audio.js';

const MAX_DROPS = 10;
const ASSET_COUNT = 6;
const WATER_SRC = 'assets/water/pool.jpg';

const VERT = `
attribute vec2 a;
varying vec2 v;
void main(){ v = vec2(a.x*.5+.5, .5-a.y*.5); gl_Position = vec4(a,0.,1.); }`;

const FRAG = `
precision highp float;
varying vec2 v;
uniform vec2 uRes;
uniform float uTime, uPA, uReveal, uWA, uHasWater;
uniform sampler2D uPhoto, uMask, uWater;
uniform vec4 uDrops[${MAX_DROPS}];
#define TAU 6.28318530718

// 焦散光网：Shadertoy 上流传很广的 "Tileable Water Caustic" 写法（David Hoskins / joltz0r）。
float caustic(vec2 uv, float t){
  vec2 p = mod(uv*TAU, TAU) - 250.0;
  vec2 i = p; float c = 1.0; const float inten = .005;
  for(int n=0;n<3;n++){
    float tt = t*(1.0-(3.5/float(n+1)));
    i = p + vec2(cos(tt-i.x)+sin(tt+i.y), sin(tt-i.y)+cos(tt+i.x));
    c += 1.0/length(vec2(p.x/(sin(i.x+tt)/inten), p.y/(cos(i.y+tt)/inten)));
  }
  c /= 3.0; c = 1.17 - pow(c, 1.4);
  return pow(abs(c), 8.0);
}

void main(){
  float asp = uRes.x/uRes.y;
  vec2 q = vec2(v.x*asp, v.y);
  float calm = 1.0 - uReveal;

  // 水面坡度 g：缓慢的环境波 + 每个落点扩散出去的涟漪
  vec2 g = vec2(0.);
  g += vec2(.8,.6)   * cos(dot(q,vec2(.8,.6))*8.   + uTime*1.0)     * .11;
  g += vec2(-.5,.86) * cos(dot(q,vec2(-.5,.86))*13. - uTime*1.3+1.7) * .07;
  g += vec2(.3,-.95) * cos(dot(q,vec2(.3,-.95))*27. + uTime*1.9+.6)  * .035;
  g += vec2(-.9,-.4) * cos(dot(q,vec2(-.9,-.4))*41. - uTime*2.3)     * .02;
  for(int i=0;i<${MAX_DROPS};i++){
    vec4 d = uDrops[i];
    float age = uTime - d.z;
    if(age>0. && age<4.){
      vec2 r = q - d.xy; float len = length(r)+1e-4;
      float x = len - age*.32;
      g += r/len * sin(x*44.)*exp(-x*x*70.)*exp(-age*1.2)*d.w;
    }
  }
  g *= calm;

  vec2 off = vec2(g.x/asp, g.y)*.035;
  vec2 uv = v + off;
  vec2 pu = uv;                       // 与 CSS object-fit: cover 一致
  if(asp>uPA) pu.y = (uv.y-.5)*(uPA/asp)+.5; else pu.x = (uv.x-.5)*(asp/uPA)+.5;
  vec3 photo = texture2D(uPhoto, pu).rgb;

  float m = texture2D(uMask, v + off*.5).r;
  m = smoothstep(.25,.8,m);
  float clear = max(m, uReveal);

  // 两层不同尺度的光网叠在一起，像阳光照进浅池
  float c1 = caustic(q*1.05 + g*.06, uTime*.5);
  float c2 = caustic(q*2.3 + 3.7 - g*.04, uTime*.7);
  float ca = c1*.75 + c2*.35;

  vec3 n = normalize(vec3(-g*2.2, 1.));
  vec3 pool;
  if(uHasWater > .5){
    // 真实水面照片：跟着水波折射晃动，两份错开的取样慢慢交替，光网就像在流动
    vec2 wv = v + off*2.2;
    vec2 d1 = vec2(sin(q.y*5.+uTime*.55), cos(q.x*4.6-uTime*.47))*.007;
    vec2 d2 = vec2(cos(q.y*3.7-uTime*.38), sin(q.x*4.1+uTime*.5))*.009;
    vec2 a = wv + d1, b = vec2(1.-wv.x, wv.y)*.92 + vec2(.04,.03) + d2;
    if(asp>uWA){ a.y=(a.y-.5)*(uWA/asp)+.5; b.y=(b.y-.5)*(uWA/asp)+.5; }
    else       { a.x=(a.x-.5)*(asp/uWA)+.5; b.x=(b.x-.5)*(asp/uWA)+.5; }
    vec3 wa = texture2D(uWater, a).rgb, wb = texture2D(uWater, b).rgb;
    float k = .5 + .5*sin(uTime*.22);
    pool = mix(wa, max(wa, wb), .1 + .14*k);
    pool += ca*.16*vec3(.85,1.,.97);
  } else {
    vec3 shallow = vec3(.42,.83,.79), deepc = vec3(.08,.55,.57);
    float depth = .5 + .5*sin(q.x*2.1+q.y*1.3+uTime*.12)*cos(q.y*2.7-q.x*.8);
    pool = mix(deepc, shallow, depth*.55+.2) + min(ca*1.5,1.2)*vec3(.9,1.,.97);
  }
  pool = mix(pool, photo*vec3(.6,.95,.9), .05);
  vec3 seen = photo*(1.+ca*.32*calm) + vec3(.02,.06,.06)*calm;
  vec3 col = mix(pool, seen, clear);

  // 高光与碎闪
  float sp = pow(max(dot(n, normalize(vec3(.35,-.5,.8))),0.), 80.);
  float glint = smoothstep(.55,1.,c1) * smoothstep(.2,.9,c2);
  col += (sp*.5 + glint*.3) * calm;
  col += vec3(.9,1.,.98)*(m*(1.-m))*.2*calm;   // 清开区域边缘的一圈柔光
  gl_FragColor = vec4(col,1.);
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

// 一片花瓣（尖端带小缺口），从花心 (0,0) 朝 -y 方向伸出，长度 R。
function petalPath(c, R, wide = 0.52) {
  c.beginPath();
  c.moveTo(0, -R * 0.05);
  c.bezierCurveTo(-R * wide, -R * 0.2, -R * wide, -R * 0.92, -R * 0.1, -R * 0.98);
  c.lineTo(0, -R * 0.88);
  c.lineTo(R * 0.1, -R * 0.98);
  c.bezierCurveTo(R * wide, -R * 0.92, R * wide, -R * 0.2, 0, -R * 0.05);
  c.closePath();
}

const PALETTES = [
  { core: '#e2466f', mid: '#f7a3bb', edge: '#fde6ec' },
  { core: '#d62c5e', mid: '#f283a5', edge: '#f9cdd9' },
  { core: '#ee88a4', mid: '#fbe0e7', edge: '#ffffff' },
  { core: '#e55a80', mid: '#f9b9cb', edge: '#fff1f4' },
];

function blank(half, dpr) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = Math.ceil(half * 2 * dpr);
  const c = cv.getContext('2d');
  c.scale(dpr, dpr);
  c.translate(half, half);
  return [cv, c];
}

// 整朵樱花：五片半透明花瓣 + 细脉 + 金色花蕊。
function flowerSprite(half, dpr, pal) {
  const [cv, c] = blank(half, dpr);
  const R = half * 0.94;
  const base = rand(TAU);
  for (let i = 0; i < 5; i++) {
    c.save();
    c.rotate(base + i * TAU / 5 + rand(-0.08, 0.08));
    const len = R * rand(0.9, 1);
    c.shadowColor = 'rgba(150,30,70,.28)';
    c.shadowBlur = R * 0.07;
    petalPath(c, len, rand(0.5, 0.58));
    const g = c.createLinearGradient(0, 0, 0, -len);
    g.addColorStop(0, pal.core);
    g.addColorStop(0.38, pal.mid);
    g.addColorStop(1, pal.edge);
    c.globalAlpha = 0.95;
    c.fillStyle = g;
    c.fill();
    c.shadowColor = 'transparent';
    c.globalAlpha = 1;
    c.save();
    c.clip();
    c.lineWidth = Math.max(0.5, R * 0.008);
    for (let k = -4; k <= 4; k++) {        // 花瓣上的细脉
      c.strokeStyle = k % 2 ? 'rgba(255,255,255,.26)' : 'rgba(214,60,105,.2)';
      c.beginPath();
      c.moveTo(0, -len * 0.08);
      c.quadraticCurveTo(k * len * 0.06, -len * 0.5, k * len * 0.11, -len * 0.96);
      c.stroke();
    }
    const hl = c.createRadialGradient(-len * 0.14, -len * 0.62, 0, -len * 0.14, -len * 0.62, len * 0.4);
    hl.addColorStop(0, 'rgba(255,255,255,.4)');
    hl.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = hl;
    c.fillRect(-len, -len, len * 2, len);
    c.restore();
    c.restore();
  }
  const cg = c.createRadialGradient(0, 0, 0, 0, 0, R * 0.34);
  cg.addColorStop(0, pal.core);
  cg.addColorStop(1, 'rgba(226,70,111,0)');
  c.fillStyle = cg;
  c.beginPath(); c.arc(0, 0, R * 0.34, 0, TAU); c.fill();
  c.lineCap = 'round';
  for (let i = 0; i < 15; i++) {            // 花蕊
    const a = rand(TAU), l = R * rand(0.14, 0.34), x = Math.cos(a) * l, y = Math.sin(a) * l;
    c.strokeStyle = 'rgba(255,226,196,.9)';
    c.lineWidth = Math.max(0.6, R * 0.014);
    c.beginPath(); c.moveTo(0, 0); c.lineTo(x, y); c.stroke();
    c.fillStyle = '#f2c14f';
    c.beginPath(); c.arc(x, y, R * 0.034, 0, TAU); c.fill();
    c.fillStyle = 'rgba(255,246,205,.9)';
    c.beginPath(); c.arc(x - R * 0.01, y - R * 0.012, R * 0.014, 0, TAU); c.fill();
  }
  return cv;
}

// 水光：从水面照片里取出亮的光网（白）和暗处（青绿），之后只画在花身上，
// 花就和水处在同一片光里，而不是贴在水上。
function lightLayer(img) {
  const lw = 256, lh = Math.round(256 * img.naturalHeight / img.naturalWidth);
  const cv = document.createElement('canvas');
  cv.width = lw; cv.height = lh;
  const c = cv.getContext('2d', { willReadFrequently: true });
  c.drawImage(img, 0, 0, lw, lh);
  const id = c.getImageData(0, 0, lw, lh), d = id.data;
  for (let i = 0; i < d.length; i += 4) {
    const L = (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) / 255;
    const hi = clamp((L - 0.66) / 0.26, 0, 1);
    if (hi > 0) { d[i] = 255; d[i + 1] = 255; d[i + 2] = 244; d[i + 3] = hi * hi * 235; }
    else { d[i] = 24; d[i + 1] = 138; d[i + 2] = 140; d[i + 3] = clamp((0.66 - L) / 0.3, 0, 1) * 105; }
  }
  c.putImageData(id, 0, 0);
  return cv;
}

// 影子：用贴图自己的轮廓投到水里（只留下 shadowBlur 画出的那层），花转影子也跟着转。
function shadowOf(src, half, dpr) {
  const [cv, c] = blank(half, dpr);
  const S = cv.width;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.shadowColor = 'rgba(0,70,78,.8)';
  c.shadowBlur = S * 0.075;
  c.shadowOffsetX = S * 2;
  c.drawImage(src, S * 0.08 - S * 2, S * 0.08, S * 0.84, S * 0.84);
  return cv;
}

export function create({ root, photo, w, h, setHint, onDone }) {
  const minDim = Math.min(w, h);
  const cleanups = [];
  let alive = true;

  // ---------- 水面 ----------
  const glDpr = pixelRatio(1.25);
  const glCanvas = makeCanvas(root, w, h, glDpr);
  const gl = glCanvas.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'high-performance' });

  // 清开的范围画在一张小画布上，传给着色器当遮罩
  const mw = 128, mh = Math.max(32, Math.round(128 * h / w));
  const mask = document.createElement('canvas');
  mask.width = mw; mask.height = mh;
  const mctx = mask.getContext('2d', { willReadFrequently: true });
  mctx.fillStyle = '#000';
  mctx.fillRect(0, 0, mw, mh);
  let maskDirty = true;

  let U = null;
  const drops = new Float32Array(MAX_DROPS * 4).fill(-99);
  let dropIdx = 0;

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

    // 照片先画到普通画布再上传，限制最长边，兼容各种来源
    const iw = photo.naturalWidth || 900, ih = photo.naturalHeight || 1600;
    const k = Math.min(1, 1600 / Math.max(iw, ih));
    const pc = document.createElement('canvas');
    pc.width = Math.round(iw * k); pc.height = Math.round(ih * k);
    pc.getContext('2d').drawImage(photo, 0, 0, pc.width, pc.height);
    texture(gl, 0, pc);
    texture(gl, 1, mask);
    texture(gl, 2, mask);                 // 水面照片载入前先占位

    U = {};
    for (const n of ['uRes', 'uTime', 'uPA', 'uReveal', 'uPhoto', 'uMask', 'uDrops', 'uWater', 'uWA', 'uHasWater']) U[n] = gl.getUniformLocation(prog, n);
    gl.uniform1i(U.uPhoto, 0);
    gl.uniform1i(U.uMask, 1);
    gl.uniform1i(U.uWater, 2);
    gl.uniform1f(U.uHasWater, 0);
    gl.uniform1f(U.uWA, 1);
    gl.uniform2f(U.uRes, glCanvas.width, glCanvas.height);
    gl.uniform1f(U.uPA, iw / ih);
    gl.viewport(0, 0, glCanvas.width, glCanvas.height);
  } else {
    // 没有 WebGL 的设备：退回成一层能擦开的水色，没有水波但玩法完整
    glCanvas.remove();
  }

  let light = null;
  const water = new Image();
  water.onload = () => {
    if (!alive) return;
    light = lightLayer(water);
    if (!gl) return;
    texture(gl, 2, water);
    gl.uniform1f(U.uWA, water.naturalWidth / water.naturalHeight);
    gl.uniform1f(U.uHasWater, 1);
  };
  water.src = WATER_SRC;

  // ---------- 花 ----------
  const dpr = pixelRatio(2);
  const cv = makeCanvas(root, w, h, dpr);
  const ctx = cv.getContext('2d');
  const fHalf = clamp(minDim * 0.14, 44, 96);     // 整朵花的半径
  const flowerSprites = PALETTES.map(p => flowerSprite(fHalf, dpr, p));
  const flowerShadows = flowerSprites.map(sp => shadowOf(sp, fHalf, dpr));

  // 如果放了透明背景的花朵图片，就换成图片
  for (let i = 0; i < ASSET_COUNT; i++) {
    const img = new Image();
    img.onload = () => {
      if (!alive) return;
      const [c2, x2] = blank(fHalf, dpr);
      const s = (fHalf * 2) / Math.max(img.naturalWidth, img.naturalHeight);
      x2.drawImage(img, -img.naturalWidth * s / 2, -img.naturalHeight * s / 2, img.naturalWidth * s, img.naturalHeight * s);
      const k = i < PALETTES.length ? i : flowerSprites.length;
      flowerSprites[k] = c2;
      flowerShadows[k] = shadowOf(c2, fHalf, dpr);
    };
    img.src = `assets/flowers/${i + 1}.png`;
  }

  const items = [];
  // 一朵一朵随机摆：整朵都在画面里，彼此不叠在一起（否则看起来像半朵花）
  const scatter = (count, half, kind) => {
    for (let n = 0; n < count; n++) {
      for (let tries = 0; tries < 60; tries++) {
        const sc = rand(0.7, 1.12), r = half * sc;
        const x = rand(r, w - r), y = rand(r, h - r);
        if (items.some(q => Math.hypot(q.x - x, q.y - y) < (q.half * q.s + r) * 0.92)) continue;
        items.push({
          x, y, vx: 0, vy: 0, rot: rand(TAU), vr: rand(-0.15, 0.15),
          s: sc, ph: rand(TAU), kind, half, idx: Math.floor(rand(PALETTES.length)),
        });
        break;
      }
    }
  };
  // 只有整朵的花，疏疏地漂着，露出大片水面
  scatter(clamp(Math.round(w * h / (fHalf * fHalf * 7.5)), 8, 40), fHalf, 1);

  // ---------- 交互 ----------
  const ptr = { x: 0, y: 0, vx: 0, vy: 0, down: false, lastT: 0, lastDrop: 0 };
  let time = 0, touched = false, finishing = false, finishT = 0, done = false, frame = 0;
  const pushR = minDim * 0.24;

  function addDrop(x, y, amp) {
    const i = dropIdx++ % MAX_DROPS;
    drops[i * 4] = x / w * (w / h);
    drops[i * 4 + 1] = y / h;
    drops[i * 4 + 2] = time;
    drops[i * 4 + 3] = amp;
  }

  function paint(x, y) {
    const mx = x / w * mw, my = y / h * mh, r = mw * 0.18;
    const g = mctx.createRadialGradient(mx, my, 0, mx, my, r);
    g.addColorStop(0, 'rgba(255,255,255,.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    mctx.globalCompositeOperation = 'lighter';
    mctx.fillStyle = g;
    mctx.fillRect(mx - r, my - r, r * 2, r * 2);
    maskDirty = true;
  }

  cleanups.push(onPointer(root, {
    down(p) {
      if (finishing) return;
      Object.assign(ptr, { x: p.x, y: p.y, vx: 0, vy: 0, down: true, lastT: p.t });
      addDrop(p.x, p.y, 1.5);
      splash(0.8); drip(1);
      paint(p.x, p.y);
      if (!touched) { touched = true; setHint(''); }
    },
    move(p) {
      if (!ptr.down || finishing) return;
      const dt = Math.max(1, p.t - ptr.lastT) / 1000;
      const dx = p.x - ptr.x, dy = p.y - ptr.y, dist = Math.hypot(dx, dy);
      ptr.vx = clamp(dx / dt, -2400, 2400);
      ptr.vy = clamp(dy / dt, -2400, 2400);
      const steps = Math.max(1, Math.ceil(dist / (pushR * 0.35)));
      for (let i = 1; i <= steps; i++) paint(ptr.x + dx * i / steps, ptr.y + dy * i / steps);
      ptr.x = p.x; ptr.y = p.y; ptr.lastT = p.t;
      if (p.t - ptr.lastDrop > 130) { ptr.lastDrop = p.t; addDrop(p.x, p.y, 1.0); }
    },
    up() { ptr.down = false; },
  }));

  function cleared() {
    const d = mctx.getImageData(0, 0, mw, mh).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 16) if (d[i] > 120) n++;
    return n / (d.length / 16);
  }

  function finish() {
    finishing = true;
    finishT = time;
    ptr.down = false;
    setHint('');
    addDrop(w / 2, h / 2, 2.2);
    splash(1.4);
    for (const p of items) {
      const dx = p.x - w / 2, dy = p.y - h / 2, d = Math.hypot(dx, dy) + 1;
      p.vx += dx / d * rand(450, 800);
      p.vy += dy / d * rand(450, 800);
    }
  }

  const swash = noiseLoop({ type: 'lowpass', freq: 300, q: 0.6 });       // 划水时很低的一层水流声垫底
  let bubbleAcc = 0;
  cleanups.push(() => swash.stop());
  let nextAmbient = 0.6;
  const stop = loop((dt, t) => {
    time = t;
    frame++;

    if (!finishing && t > nextAmbient) {       // 偶尔自己落下一点涟漪，水面一直是活的
      nextAmbient = t + rand(1.4, 2.6);
      addDrop(rand(w), rand(h), 0.5);
    }
    if (!finishing && touched && frame % 30 === 0 && cleared() > 0.55) finish();

    const reveal = finishing ? easeInOut(clamp((t - finishT) / 1.8, 0, 1)) : 0;

    if (gl) {
      if (maskDirty) {
        gl.activeTexture(gl.TEXTURE1);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, mask);
        maskDirty = false;
      }
      gl.uniform1f(U.uTime, t);
      gl.uniform1f(U.uReveal, reveal);
      gl.uniform4fv(U.uDrops, drops);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    // 花被手指推开，带一点惯性，在水面上慢慢漂、慢慢转
    const damp = Math.pow(0.06, dt);
    const speedDecay = Math.pow(0.02, dt);
    ptr.vx *= speedDecay; ptr.vy *= speedDecay;
    const sv = ptr.down && !finishing ? clamp(Math.hypot(ptr.vx, ptr.vy) / 1500, 0, 1) : 0;
    swash.set(sv * 0.1, 260 + sv * 260);
    bubbleAcc += sv * dt * 26;                 // 划得越快，水泡声越密
    while (bubbleAcc > 1) { bubbleAcc -= 1; drip(0.25 + sv * 0.5 * Math.random()); }
    for (const p of items) {
      if (ptr.down) {
        const dx = p.x - ptr.x, dy = p.y - ptr.y, d = Math.hypot(dx, dy);
        if (d < pushR) {
          const f = 1 - d / pushR, inv = 1 / (d + 0.01);
          p.vx += (dx * inv * 2400 * f + ptr.vx * 5 * f) * dt;
          p.vy += (dy * inv * 2400 * f + ptr.vy * 5 * f) * dt;
          p.vr += rand(-4, 4) * f * dt;
        }
      }
      p.vx += Math.sin(p.y * 0.011 + t * 0.5 + p.ph) * 5 * dt;
      p.vy += Math.cos(p.x * 0.013 + t * 0.4 + p.ph) * 5 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.rot += p.vr * dt;
      if (!finishing) { p.vx *= damp; p.vy *= damp; }
      p.vr *= Math.pow(0.4, dt);
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!gl) {
      ctx.globalAlpha = 1 - reveal;
      ctx.fillStyle = '#3fb7b0';
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'destination-out';
      ctx.drawImage(mask, 0, 0, w, h);
      ctx.globalCompositeOperation = 'source-over';
    }
    const alpha = finishing ? 1 - clamp((t - finishT) / 1.3, 0, 1) : 1;
    if (alpha > 0.01) {
      // 先画花，再把水光只叠在花身上，最后把影子垫到花的下面
      for (let pass = 1; pass >= 0; pass--) {
        ctx.globalCompositeOperation = pass === 0 ? 'destination-over' : 'source-over';
        ctx.globalAlpha = (pass === 0 ? 0.42 : 0.94) * alpha;      // 花瓣略微透一点水
        for (const p of items) {
          const m = p.half * 1.4;
          if (p.x < -m || p.x > w + m || p.y < -m || p.y > h + m) continue;
          const bob = 1 + Math.sin(t * 0.9 + p.ph) * 0.015;
          const r = p.rot + Math.sin(t * 0.6 + p.ph) * 0.06;
          const c = Math.cos(r) * p.s * bob, s = Math.sin(r) * p.s * bob;
          const o = pass === 0 ? p.half * 0.12 : 0;
          ctx.setTransform(c * dpr, s * dpr, -s * dpr, c * dpr, (p.x + o) * dpr, (p.y + o * 1.3) * dpr);
          const img = pass === 0 ? flowerShadows[p.idx] : flowerSprites[p.idx];
          ctx.drawImage(img, -p.half, -p.half, p.half * 2, p.half * 2);
        }
        if (pass === 1 && light && gl) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.globalCompositeOperation = 'source-atop';
          const k = Math.max(w / light.width, h / light.height) * 1.16;
          const lw = light.width * k, lh = light.height * k, ox = (w - lw) / 2, oy = (h - lh) / 2;
          const mx = w * 0.035, my = h * 0.035, f = 0.5 + 0.5 * Math.sin(t * 0.5);
          ctx.globalAlpha = (0.3 + 0.3 * f) * alpha;
          ctx.drawImage(light, ox + Math.sin(t * 0.31) * mx, oy + Math.cos(t * 0.27) * my, lw, lh);
          ctx.globalAlpha = (0.6 - 0.3 * f) * alpha;
          ctx.drawImage(light, ox - Math.cos(t * 0.23) * mx, oy - Math.sin(t * 0.37) * my, lw, lh);
        }
      }
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.globalAlpha = 1;

    if (finishing && !done && t - finishT > 1.9) {
      done = true;
      fadeOut(cv, 500);
      if (gl) fadeOut(glCanvas, 500);
      onDone();
      setTimeout(stop, 600);
    }
  });

  setHint('用手指划开樱花');

  return {
    destroy() {
      alive = false;
      stop();
      cleanups.forEach(f => f());
      if (gl) { const ext = gl.getExtension('WEBGL_lose_context'); if (ext) ext.loseContext(); }
    },
  };
}

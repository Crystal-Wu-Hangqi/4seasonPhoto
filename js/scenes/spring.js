// 春：樱花铺满水塘。手指划开花瓣，水波荡开，水底的照片透出来。
// 水面是一段 WebGL 片元着色器（折射 + 焦散 + 高光），花瓣是叠在上面的 2D 画布。
import { TAU, clamp, lerp, rand, easeInOut, pixelRatio, makeCanvas, onPointer, loop, fadeOut } from '../util.js';

const MAX_DROPS = 16;

const VERT = `
attribute vec2 a;
varying vec2 v;
void main(){ v = vec2(a.x*.5+.5, .5-a.y*.5); gl_Position = vec4(a,0.,1.); }`;

const FRAG = `
precision highp float;
varying vec2 v;
uniform vec2 uRes;
uniform float uTime, uPA, uReveal;
uniform sampler2D uPhoto, uMask;
uniform vec4 uDrops[${MAX_DROPS}];
#define TAU 6.28318530718

// 焦散光纹：Shadertoy 上流传很广的 "Tileable Water Caustic" 写法（David Hoskins / joltz0r）。
float caustic(vec2 uv, float t){
  vec2 p = mod(uv*TAU, TAU) - 250.0;
  vec2 i = p; float c = 1.0; const float inten = .005;
  for(int n=0;n<4;n++){
    float tt = t*(1.0-(3.5/float(n+1)));
    i = p + vec2(cos(tt-i.x)+sin(tt+i.y), sin(tt-i.y)+cos(tt+i.x));
    c += 1.0/length(vec2(p.x/(sin(i.x+tt)/inten), p.y/(cos(i.y+tt)/inten)));
  }
  c /= 4.0; c = 1.17 - pow(c, 1.4);
  return pow(abs(c), 8.0);
}

void main(){
  float asp = uRes.x/uRes.y;
  vec2 q = vec2(v.x*asp, v.y);
  float calm = 1.0 - uReveal;

  // 水面坡度 g：三层缓慢的环境波 + 每个落点扩散出去的一圈圈涟漪
  vec2 g = vec2(0.);
  g += vec2(.8,.6)   * cos(dot(q,vec2(.8,.6))*9.   + uTime*1.1)     * .10;
  g += vec2(-.5,.86) * cos(dot(q,vec2(-.5,.86))*14. - uTime*1.4+1.7) * .07;
  g += vec2(.2,-.98) * cos(dot(q,vec2(.2,-.98))*23. + uTime*1.9+4.)  * .04;
  for(int i=0;i<${MAX_DROPS};i++){
    vec4 d = uDrops[i];
    float age = uTime - d.z;
    if(age>0. && age<5.){
      vec2 r = q - d.xy; float len = length(r)+1e-4;
      float x = len - age*.32;
      g += r/len * sin(x*46.)*exp(-x*x*70.)*exp(-age*1.1)*d.w;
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

  float ca = caustic(q*1.3 + g*.05, uTime*.55);
  vec3 deep = mix(vec3(.04,.22,.25), vec3(.12,.42,.40), v.y*.6+.2);
  vec3 pond = mix(deep, photo*vec3(.55,.85,.82), .16) + ca*vec3(.55,.75,.7)*.35;
  vec3 seen = photo*(1.+ca*.28*calm) + vec3(.02,.05,.05)*calm;
  vec3 col = mix(pond, seen, clear);

  vec3 n = normalize(vec3(-g*2.2, 1.));
  float sp = pow(max(dot(n, normalize(vec3(.35,-.5,.8))),0.), 90.);
  col += sp*.55*calm;
  col += vec3(.9,1.,.98)*(m*(1.-m))*.18*calm;   // 清开区域边缘的一圈柔光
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

// 一片花瓣的轮廓：尖端带小缺口。
function petalPath(c, L, W) {
  c.beginPath();
  c.moveTo(0, L * 0.5);
  c.bezierCurveTo(-W, L * 0.25, -W * 0.95, -L * 0.45, -W * 0.18, -L * 0.5);
  c.lineTo(0, -L * 0.36);
  c.lineTo(W * 0.18, -L * 0.5);
  c.bezierCurveTo(W * 0.95, -L * 0.45, W, L * 0.25, 0, L * 0.5);
  c.closePath();
}

function petalSprite(size, dpr, tint) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = Math.ceil(size * 2 * dpr);
  const c = cv.getContext('2d');
  c.scale(dpr, dpr);
  c.translate(size, size);
  const L = size * 0.92, W = size * 0.6;
  petalPath(c, L, W);
  const g = c.createRadialGradient(0, L * 0.35, 0, 0, 0, L);
  g.addColorStop(0, `rgba(255,${244 - tint},${248 - tint},.97)`);
  g.addColorStop(0.55, `rgba(255,${212 - tint},${226 - tint},.93)`);
  g.addColorStop(1, `rgba(247,${168 - tint},${196 - tint},.9)`);
  c.fillStyle = g;
  c.fill();
  c.strokeStyle = 'rgba(255,255,255,.4)';
  c.lineWidth = 0.8;
  c.beginPath(); c.moveTo(0, L * 0.42); c.lineTo(0, -L * 0.3); c.stroke();
  return cv;
}

function shadowSprite(size, dpr) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = Math.ceil(size * 2 * dpr);
  const c = cv.getContext('2d');
  c.scale(dpr, dpr);
  c.translate(size, size);
  c.shadowColor = 'rgba(2,34,40,.9)';
  c.shadowBlur = size * 0.22;
  c.fillStyle = 'rgba(2,34,40,.9)';
  petalPath(c, size * 0.86, size * 0.56);
  c.fill();
  return cv;
}

export function create({ root, photo, w, h, setHint, onDone }) {
  const minDim = Math.min(w, h);
  const cleanups = [];

  // ---------- 水面 ----------
  const glDpr = pixelRatio(1.5);
  const glCanvas = makeCanvas(root, w, h, glDpr);
  const gl = glCanvas.getContext('webgl', { antialias: false, alpha: false });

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

    U = {};
    for (const n of ['uRes', 'uTime', 'uPA', 'uReveal', 'uPhoto', 'uMask', 'uDrops']) U[n] = gl.getUniformLocation(prog, n);
    gl.uniform1i(U.uPhoto, 0);
    gl.uniform1i(U.uMask, 1);
    gl.uniform2f(U.uRes, glCanvas.width, glCanvas.height);
    gl.uniform1f(U.uPA, iw / ih);
    gl.viewport(0, 0, glCanvas.width, glCanvas.height);
  } else {
    // 没有 WebGL 的设备：退回成一层能擦开的水色，没有水波但玩法完整
    glCanvas.remove();
  }

  // ---------- 花瓣 ----------
  const dpr = pixelRatio(2);
  const cv = makeCanvas(root, w, h, dpr);
  const ctx = cv.getContext('2d');
  const size = clamp(minDim * 0.094, 30, 56);
  const sprites = [0, 10, 22, 34].map(t => petalSprite(size, dpr, t));
  const shadow = shadowSprite(size, dpr);
  const cell = size * 0.7;
  const petals = [];
  for (let y = -cell; y < h + cell; y += cell) {
    for (let x = -cell; x < w + cell; x += cell) {
      if (petals.length >= 760) break;
      petals.push({
        x: x + rand(-cell, cell) * 0.6, y: y + rand(-cell, cell) * 0.6,
        vx: 0, vy: 0, rot: rand(TAU), vr: rand(-0.3, 0.3),
        s: rand(0.72, 1.2), ph: rand(TAU), sp: sprites[Math.floor(rand(sprites.length))],
      });
    }
  }

  // ---------- 交互 ----------
  const ptr = { x: 0, y: 0, vx: 0, vy: 0, down: false, lastT: 0, lastDrop: 0 };
  let time = 0, touched = false, finishing = false, finishT = 0, done = false, frame = 0;
  const pushR = minDim * 0.19;

  function addDrop(x, y, amp) {
    const i = dropIdx++ % MAX_DROPS;
    drops[i * 4] = x / w * (w / h);
    drops[i * 4 + 1] = y / h;
    drops[i * 4 + 2] = time;
    drops[i * 4 + 3] = amp;
  }

  function paint(x, y) {
    const mx = x / w * mw, my = y / h * mh, r = mw * 0.17;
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
      paint(p.x, p.y);
      if (!touched) { touched = true; setHint(''); }
    },
    move(p) {
      if (!ptr.down || finishing) return;
      const dt = Math.max(1, p.t - ptr.lastT) / 1000;
      const dx = p.x - ptr.x, dy = p.y - ptr.y, dist = Math.hypot(dx, dy);
      ptr.vx = clamp(dx / dt, -2400, 2400);
      ptr.vy = clamp(dy / dt, -2400, 2400);
      const steps = Math.max(1, Math.ceil(dist / (pushR * 0.4)));
      for (let i = 1; i <= steps; i++) paint(ptr.x + dx * i / steps, ptr.y + dy * i / steps);
      ptr.x = p.x; ptr.y = p.y; ptr.lastT = p.t;
      if (p.t - ptr.lastDrop > 90) { ptr.lastDrop = p.t; addDrop(p.x, p.y, 1.0); }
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
    for (const p of petals) {
      const dx = p.x - w / 2, dy = p.y - h / 2, d = Math.hypot(dx, dy) + 1;
      p.vx += dx / d * rand(500, 900);
      p.vy += dy / d * rand(500, 900);
    }
  }

  let nextAmbient = 0.6;
  const stop = loop((dt, t) => {
    time = t;
    frame++;

    if (!finishing && t > nextAmbient) {       // 偶尔自己落下一点涟漪，水面一直是活的
      nextAmbient = t + rand(1.1, 2.2);
      addDrop(rand(w), rand(h), 0.55);
    }
    if (!finishing && touched && frame % 20 === 0 && cleared() > 0.55) finish();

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

    // 花瓣：被手指推开，带一点惯性，在水面上慢慢漂
    const damp = Math.pow(0.05, dt);
    const speedDecay = Math.pow(0.02, dt);
    ptr.vx *= speedDecay; ptr.vy *= speedDecay;
    for (const p of petals) {
      if (ptr.down) {
        const dx = p.x - ptr.x, dy = p.y - ptr.y, d = Math.hypot(dx, dy);
        if (d < pushR) {
          const f = 1 - d / pushR, inv = 1 / (d + 0.01);
          p.vx += (dx * inv * 2600 * f + ptr.vx * 5 * f) * dt;
          p.vy += (dy * inv * 2600 * f + ptr.vy * 5 * f) * dt;
          p.vr += rand(-6, 6) * f * dt;
        }
      }
      p.vx += Math.sin(p.y * 0.011 + t * 0.5 + p.ph) * 5 * dt;
      p.vy += Math.cos(p.x * 0.013 + t * 0.4 + p.ph) * 5 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.rot += p.vr * dt;
      if (!finishing) { p.vx *= damp; p.vy *= damp; }
      p.vr *= Math.pow(0.3, dt);
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!gl) {
      ctx.globalAlpha = 1 - reveal;
      ctx.fillStyle = '#17595c';
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'destination-out';
      ctx.drawImage(mask, 0, 0, w, h);
      ctx.globalCompositeOperation = 'source-over';
    }
    const alpha = 1 - clamp((t - finishT) / 1.3, 0, 1) * (finishing ? 1 : 0);
    const m = size * 1.3;
    for (let pass = 0; pass < 2; pass++) {
      ctx.globalAlpha = (pass === 0 ? 0.26 : 0.9) * alpha;
      for (const p of petals) {
        if (p.x < -m || p.x > w + m || p.y < -m || p.y > h + m) continue;
        const r = p.rot + Math.sin(t * 0.8 + p.ph) * 0.1;
        const c = Math.cos(r) * p.s, s = Math.sin(r) * p.s;
        const ox = pass === 0 ? size * 0.12 : 0, oy = pass === 0 ? size * 0.17 : 0;
        ctx.setTransform(c * dpr, s * dpr, -s * dpr, c * dpr, (p.x + ox) * dpr, (p.y + oy) * dpr);
        ctx.drawImage(pass === 0 ? shadow : p.sp, -size, -size, size * 2, size * 2);
      }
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
      stop();
      cleanups.forEach(f => f());
      if (gl) { const ext = gl.getExtension('WEBGL_lose_context'); if (ext) ext.loseContext(); }
    },
  };
}

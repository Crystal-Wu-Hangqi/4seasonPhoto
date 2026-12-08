// 四个季节共用的小工具：数值、画布、指针、动画循环。

export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const rand = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
export const easeOut = t => 1 - Math.pow(1 - t, 3);
export const easeInOut = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const wait = ms => new Promise(r => setTimeout(r, ms));

export function pixelRatio(max = 2) {
  return Math.min(window.devicePixelRatio || 1, max);
}

// 在 root 里铺一张全屏画布。
export function makeCanvas(root, w, h, dpr) {
  const c = document.createElement('canvas');
  c.width = Math.round(w * dpr);
  c.height = Math.round(h * dpr);
  c.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;';
  root.appendChild(c);
  return c;
}

// 与 CSS object-fit: cover 一致的取图区域：把 iw×ih 的图铺满 w×h。
export function coverRect(iw, ih, w, h) {
  const s = Math.max(w / iw, h / ih);
  const sw = w / s, sh = h / s;
  return { sx: (iw - sw) / 2, sy: (ih - sh) / 2, sw, sh };
}

// 统一的指针事件（鼠标 + 触摸），坐标相对于 el 左上角。返回取消监听的函数。
export function onPointer(el, { down, move, up }) {
  let active = null;
  const pos = e => {
    const r = el.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top, t: performance.now() };
  };
  const d = e => {
    if (active !== null) return;
    active = e.pointerId;
    try { el.setPointerCapture(e.pointerId); } catch { /* 合成事件没有可捕获的指针 */ }
    down && down(pos(e), e);
  };
  const m = e => { if (e.pointerId === active) move && move(pos(e), e); };
  const u = e => {
    if (e.pointerId !== active) return;
    active = null;
    up && up(pos(e), e);
  };
  el.addEventListener('pointerdown', d);
  el.addEventListener('pointermove', m);
  el.addEventListener('pointerup', u);
  el.addEventListener('pointercancel', u);
  return () => {
    el.removeEventListener('pointerdown', d);
    el.removeEventListener('pointermove', m);
    el.removeEventListener('pointerup', u);
    el.removeEventListener('pointercancel', u);
  };
}

// 动画循环：fn(dt 秒, t 秒)。返回停止函数。
export function loop(fn) {
  let id = 0, run = true, last = performance.now();
  const t0 = last;
  const tick = now => {
    if (!run) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    fn(dt, (now - t0) / 1000);
    id = requestAnimationFrame(tick);
  };
  id = requestAnimationFrame(tick);
  return () => { run = false; cancelAnimationFrame(id); };
}

export function fadeOut(el, ms = 700) {
  el.style.transition = `opacity ${ms}ms ease`;
  el.style.opacity = '0';
  el.style.pointerEvents = 'none';
}

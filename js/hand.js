// 手势玩法：打开前置摄像头，识别一只手的 21 个关键点，在画面上画出点和线，
// 再把手势翻译成和触屏一样的指针事件发给场景，所以各个季节的玩法代码不用另写一套。
//   finger（春、冬）：伸出食指，指尖就是手指；食指收回去等于抬手。
//   palm  （夏）    ：张开手掌横着挥一下，等于在场景给的位置点一下。
//   fist  （秋）    ：握拳，拳头就是按住的手指，左右晃就是来回划。
// 画面只在本机识别，不上传。识别库在 vendor/vision/（MediaPipe，Apache 2.0）。
// 后台线程 / 主线程两种跑法改自 ~/Projects/Christmas-Photo-Booth/dist/tracking.mjs。

const visionUrl = new URL('../vendor/vision/', import.meta.url).href;
const detectorUrl = new URL('./hand/detector.mjs', import.meta.url).href;
const INPUT_LONG = 384;          // 送去识别的画面长边（像素），越小越快
const ZOOM = 1.18;               // 手不用伸到镜头最边上也能够到屏幕边缘
const POINTER_ID = 77;

// 骨架：手腕 → 每根手指的四个关节，再把掌根连起来
const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];
const FINGERS = [[8, 6], [12, 10], [16, 14], [20, 18]];      // [指尖, 第二关节]

function inputSize(video) {
  const s = INPUT_LONG / Math.max(video.videoWidth, video.videoHeight);
  return [Math.round(video.videoWidth * s), Math.round(video.videoHeight * s)];
}

async function mainBackend() {
  const { createDetector } = await import(detectorUrl);
  const detector = await createDetector(visionUrl);
  const canvas = document.createElement('canvas'), context = canvas.getContext('2d');
  return {
    kind: 'main',
    async detect(video) {
      const [width, height] = inputSize(video);
      if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
      context.drawImage(video, 0, 0, width, height);
      return detector.detect(canvas);
    },
  };
}

function workerBackend() {
  return new Promise((resolve, reject) => {
    if (typeof Worker !== 'function' || typeof createImageBitmap !== 'function') { reject(new Error('no worker')); return; }
    const worker = new Worker(new URL('./hand/worker.js', import.meta.url));
    const pending = new Map();
    let nextId = 0, started = false;
    const fail = error => {
      pending.forEach(job => job.reject(error));
      pending.clear();
      if (!started) { worker.terminate(); reject(error); }
    };
    worker.onerror = event => fail(new Error(event.message || 'worker error'));
    worker.onmessage = ({ data }) => {
      if (data.type === 'ready') {
        started = true;
        resolve({
          kind: 'worker',
          async detect(video) {
            const [width, height] = inputSize(video);
            const bitmap = await createImageBitmap(video, { resizeWidth: width, resizeHeight: height, resizeQuality: 'low' });
            return new Promise((done, failed) => {
              const id = ++nextId;
              pending.set(id, { resolve: done, reject: failed });
              worker.postMessage({ type: 'detect', id, bitmap }, [bitmap]);
            });
          },
        });
      } else if (data.type === 'failed') fail(new Error(data.message));
      else {
        const job = pending.get(data.id);
        pending.delete(data.id);
        if (data.type === 'result') job?.resolve(data.hand); else job?.reject(new Error(data.message));
      }
    };
    worker.postMessage({ type: 'init', visionUrl, detectorUrl });
  });
}

let loading;
function loadBackend() {
  if (!loading) {
    loading = (async () => (await workerBackend().catch(() => undefined)) || mainBackend())()
      .catch(e => { loading = undefined; throw e; });
  }
  return loading;
}

// ---------- 从 21 个点看出手型（pts 已经换算成屏幕上的像素） ----------
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export function readPose(pts) {
  const wrist = pts[0];
  const ratio = FINGERS.map(([tip, pip]) => dist(pts[tip], wrist) / Math.max(1, dist(pts[pip], wrist)));   // >1 伸直，<1 弯回来
  const straight = ratio.filter(r => r > 1.18).length, curled = ratio.filter(r => r < 1.02).length;
  return {
    index: ratio[0] > 1.12,              // 食指伸着
    open: straight === 4,                // 四指都伸直：手掌
    fist: curled >= 3 && ratio[0] < 1.05, // 至少三指弯回来、食指也收着：拳头
    size: dist(pts[0], pts[9]),          // 手掌大小，用来定画线的粗细
  };
}

export function createHand({ stage, layer, video, onState = () => {} }) {
  const ctx = layer.getContext('2d');
  let stream = null, backend = null, running = false, busy = false, raf = 0, session = 0;
  let mode = null, tapPoint = null;
  let w = 1, h = 1, dpr = 1;
  let pts = null;                 // 平滑后的 21 个点（屏幕像素）
  let pose = null, lastSeen = 0, lastDetect = 0, lastFrame = 0;
  let held = false, wantOn = 0, wantOff = 0;
  const ptr = { x: 0, y: 0, tx: 0, ty: 0 };
  const trail = [];               // 手掌最近一小段时间的位置，用来判断“挥了一下”
  let cooldown = 0, flash = 0;

  function resize() {
    const r = stage.getBoundingClientRect();
    w = r.width; h = r.height; dpr = Math.min(2, window.devicePixelRatio || 1);
    layer.width = Math.round(w * dpr); layer.height = Math.round(h * dpr);
  }

  function emit(type, x, y) {
    const r = stage.getBoundingClientRect();
    stage.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: POINTER_ID, pointerType: 'touch', clientX: r.left + x, clientY: r.top + y }));
  }
  function press(x, y) { if (!held) { held = true; ptr.x = ptr.tx = x; ptr.y = ptr.ty = y; emit('pointerdown', x, y); } }
  function release() { if (held) { held = false; emit('pointerup', ptr.x, ptr.y); } }

  // 摄像头画面里的比例坐标 → 屏幕像素：左右镜像、按“铺满”对齐、再放大一点
  function toScreen(lm) {
    const vw = video.videoWidth || 3, vh = video.videoHeight || 4;
    const s = Math.max(w / vw, h / vh) * ZOOM;
    return lm.map(p => ({ x: w / 2 + (0.5 - p.x) * vw * s, y: h / 2 + (p.y - 0.5) * vh * s }));
  }

  // 每来一帧识别结果：更新骨架，并按当前玩法决定按下 / 抬起 / 点一下
  function handle(lm, now) {
    if (!lm) {
      if (now - lastSeen > 260) { pose = null; if (++wantOff >= 2) release(); trail.length = 0; }
      return;
    }
    const raw = toScreen(lm);
    if (!pts || now - lastSeen > 400) pts = raw;
    else pts = pts.map((p, i) => ({ x: p.x + (raw[i].x - p.x) * 0.6, y: p.y + (raw[i].y - p.y) * 0.6 }));
    lastSeen = now;
    pose = readPose(raw);

    if (mode === 'finger' || mode === 'fist') {
      const want = mode === 'finger' ? pose.index : pose.fist;
      const at = mode === 'finger' ? pts[8] : pts[9];
      const x = Math.min(w - 2, Math.max(2, at.x)), y = Math.min(h - 2, Math.max(2, at.y));
      if (want) { wantOff = 0; if (++wantOn >= 2) { press(x, y); ptr.tx = x; ptr.ty = y; } }
      else { wantOn = 0; if (++wantOff >= 3) release(); }
    } else if (mode === 'palm') {
      trail.push({ t: now, x: raw[9].x, open: pose.open });
      while (trail.length && now - trail[0].t > 300) trail.shift();
      const far = trail.reduce((a, b) => (Math.abs(b.x - raw[9].x) > Math.abs(a.x - raw[9].x) ? b : a), trail[0]);
      if (pose.open && far.open && now > cooldown && Math.abs(raw[9].x - far.x) > Math.min(w, h) * 0.24) {
        const p = (tapPoint && tapPoint()) || { x: w / 2, y: h * 0.7 };
        emit('pointerdown', p.x, p.y); emit('pointerup', p.x, p.y);
        cooldown = now + 650; flash = now; trail.length = 0;
      }
    }
  }

  function draw(now) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!pts || !pose) return;
    const fade = Math.max(0, 1 - (now - lastSeen) / 400);
    if (fade <= 0) return;
    const on = mode === 'finger' ? pose.index : mode === 'fist' ? pose.fist : mode === 'palm' ? pose.open : false;
    const lw = Math.max(1.6, Math.min(4, pose.size * 0.03));
    ctx.globalAlpha = fade;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 6;
    ctx.strokeStyle = on ? 'rgba(255,226,140,.95)' : 'rgba(255,255,255,.8)';
    ctx.lineWidth = lw;
    ctx.beginPath();
    for (const [a, b] of BONES) { ctx.moveTo(pts[a].x, pts[a].y); ctx.lineTo(pts[b].x, pts[b].y); }
    ctx.stroke();
    ctx.shadowBlur = 0;
    for (let i = 0; i < pts.length; i++) {
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(pts[i].x, pts[i].y, lw * 1.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = on ? '#f2a93b' : '#5fb7e8';
      ctx.beginPath(); ctx.arc(pts[i].x, pts[i].y, lw * 0.85, 0, Math.PI * 2); ctx.fill();
    }
    // 起作用的那个点：食指尖 / 拳心 / 掌心，画一个圈
    const c = mode === 'finger' ? pts[8] : mode ? pts[9] : null;
    if (c) {
      const swing = mode === 'palm' ? Math.max(0, 1 - (now - flash) / 350) : 0;
      ctx.strokeStyle = on ? 'rgba(255,226,140,.95)' : 'rgba(255,255,255,.6)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(c.x, c.y, lw * 5 + swing * lw * 10, 0, Math.PI * 2); ctx.stroke();
      if (on && held) { ctx.fillStyle = 'rgba(255,226,140,.3)'; ctx.fill(); }
    }
    ctx.globalAlpha = 1;
  }

  function frame() {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    const now = performance.now(), dt = Math.min(0.05, (now - lastFrame) / 1000); lastFrame = now;
    if (backend && !busy && video.readyState >= 2 && video.videoWidth && now - lastDetect > 45) {
      busy = true; lastDetect = now;
      const my = session;
      backend.detect(video).then(lm => { if (my === session && running) handle(lm, performance.now()); })
        .catch(() => {}).finally(() => { busy = false; });
    }
    if (held) {                                   // 识别一秒只有十几二十次，中间的位置补出来，擦得才连贯
      const k = Math.min(1, dt * 20), nx = ptr.x + (ptr.tx - ptr.x) * k, ny = ptr.y + (ptr.ty - ptr.y) * k;
      if (Math.abs(nx - ptr.x) + Math.abs(ny - ptr.y) > 0.4) { ptr.x = nx; ptr.y = ny; emit('pointermove', nx, ny); }
    }
    draw(now);
  }

  function begin() {                              // 开始逐帧识别和画骨架
    resize();
    running = true; lastFrame = performance.now();
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(frame);
  }

  return {
    get on() { return running; },
    async start() {
      if (running) return;
      const my = ++session;
      if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('unsupported'), { code: 'unsupported' });
      onState('camera');
      let next;
      try {
        next = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
      } catch (e) {
        throw Object.assign(new Error('camera'), { code: e?.name === 'NotAllowedError' || e?.name === 'SecurityError' ? 'denied' : 'camera' });
      }
      if (my !== session) { next.getTracks().forEach(t => t.stop()); return; }
      stream = next;
      video.srcObject = stream;
      await video.play().catch(() => {});
      onState('loading');
      try { backend = await loadBackend(); }
      catch (e) { this.stop(); throw Object.assign(new Error('model'), { code: 'model' }); }
      if (my !== session) return;
      begin();
      onState('on');
    },
    stop() {
      session++;
      running = false;
      cancelAnimationFrame(raf);
      release();
      if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
      video.srcObject = null;
      pts = null; pose = null; trail.length = 0; wantOn = wantOff = 0;
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, layer.width, layer.height);
      onState('off');
    },
    // mode: 'finger' | 'palm' | 'fist' | null（只画骨架，不操作）；tap：palm 模式下“点一下”的位置
    setMode(next, tap) {
      if (next !== mode) { release(); wantOn = wantOff = 0; trail.length = 0; }
      mode = next; tapPoint = tap || null;
    },
    // 测试用：不开摄像头，直接喂一帧关键点（画面比例坐标，和模型输出一样）
    feed(lm, now = performance.now()) {
      if (!running) begin();
      handle(lm, now);
    },
    resize,
  };
}

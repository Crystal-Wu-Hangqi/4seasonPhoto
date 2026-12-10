// “我的照片”的业务逻辑：从用户选的一批照片里按季节自动挑片、给照片打分、存到本机（IndexedDB）。
// 不联网、不调用模型：分数来自画面本身（色彩、对比、清晰度、曝光），人物 / 风景靠浏览器自带的人脸检测（有的话）加肤色估算。
import { readMeta, placeName, seasonOf } from './photometa.js';

export const YEAR = 2026;
const IDS = ['spring', 'summer', 'autumn', 'winter'];
const PER_SEASON = 30;        // 每个季节最多细看这么多张（太多会慢）
const STORE_MAX = 2000;       // 存下来的照片长边像素

// ---------- 本机存储 ----------
function db() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open('chai2026', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('photos', { keyPath: 'id' });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function tx(mode, fn) {
  const d = await db();
  try {
    return await new Promise((resolve, reject) => {
      const t = d.transaction('photos', mode), req = fn(t.objectStore('photos'));
      t.oncomplete = () => resolve(req && req.result);
      t.onerror = t.onabort = () => reject(t.error);
    });
  } finally { d.close(); }
}
export const loadAll = () => tx('readonly', s => s.getAll()).catch(() => []);
export const save = rec => tx('readwrite', s => s.put(rec));
export const remove = id => tx('readwrite', s => s.delete(id));

// ---------- 解码 ----------
async function decode(file, maxSide) {
  if (window.createImageBitmap) {
    try { return await createImageBitmap(file, { resizeWidth: maxSide, resizeQuality: 'low' }); } catch { /* 不支持缩放参数或解不开，换下面的办法 */ }
    try { return await createImageBitmap(file); } catch { /* 再试 <img> */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}
const sizeOf = s => [s.naturalWidth || s.width, s.naturalHeight || s.height];

function draw(source, maxSide) {
  const [sw, sh] = sizeOf(source), k = Math.min(1, maxSide / Math.max(sw, sh));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(sw * k)); c.height = Math.max(1, Math.round(sh * k));
  c.getContext('2d', { willReadFrequently: maxSide < 400 }).drawImage(source, 0, 0, c.width, c.height);
  return c;
}

// 把照片缩到合适大小存起来（原图动辄十几兆，四张就会把本机存储占满）
export async function toBlob(file) {
  const src = await decode(file, STORE_MAX);
  const c = draw(src, STORE_MAX);
  if (src.close) src.close();
  return new Promise((resolve, reject) => c.toBlob(b => (b ? resolve(b) : reject(new Error('encode'))), 'image/jpeg', 0.88));
}

// ---------- 给一张照片打分 ----------
let faceDetector;
function detector() {
  if (faceDetector === undefined) {
    try { faceDetector = 'FaceDetector' in window ? new window.FaceDetector({ fastMode: true, maxDetectedFaces: 3 }) : null; } catch { faceDetector = null; }
  }
  return faceDetector;
}

async function look(file) {
  const src = await decode(file, 160);
  const c = draw(src, 160), w = c.width, h = c.height;
  const [fw, fh] = sizeOf(src);
  let faces = -1;
  const fd = detector();
  if (fd) { try { faces = (await fd.detect(c)).length; } catch { faces = -1; } }
  if (src.close) src.close();
  const px = c.getContext('2d').getImageData(0, 0, w, h).data, n = w * h;
  const luma = new Float32Array(n);
  let sum = 0, sum2 = 0, rg = 0, rg2 = 0, yb = 0, yb2 = 0, skin = 0, mid = 0;
  for (let y = 0, i = 0, p = 0; y < h; y++) for (let x = 0; x < w; x++, i++, p += 4) {
    const r = px[p], g = px[p + 1], b = px[p + 2];
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    luma[i] = l; sum += l; sum2 += l * l;
    const a = r - g, bb = 0.5 * (r + g) - b;
    rg += a; rg2 += a * a; yb += bb; yb2 += bb * bb;
    if (x > w * 0.2 && x < w * 0.8 && y > h * 0.1 && y < h * 0.85) {          // 画面中间：人一般在这
      mid++;
      const cb = 128 - 0.169 * r - 0.331 * g + 0.5 * b, cr = 128 + 0.5 * r - 0.419 * g - 0.081 * b;
      if (cb > 80 && cb < 124 && cr > 136 && cr < 170 && l > 60) skin++;
    }
  }
  const mean = sum / n, std = Math.sqrt(Math.max(0, sum2 / n - mean * mean));
  const colour = Math.sqrt(Math.max(0, rg2 / n - (rg / n) ** 2) + Math.max(0, yb2 / n - (yb / n) ** 2)) + 0.3 * Math.hypot(rg / n, yb / n);
  let lap = 0, lap2 = 0, ln = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x, v = 4 * luma[i] - luma[i - 1] - luma[i + 1] - luma[i - w] - luma[i + w];
    lap += v; lap2 += v * v; ln++;
  }
  const sharp = ln ? lap2 / ln - (lap / ln) ** 2 : 0;
  const skinRatio = mid ? skin / mid : 0;
  const c01 = (v, m) => Math.min(1, Math.max(0, v / m));
  const quality = 0.35 * c01(colour, 70) + 0.25 * c01(std, 60) + 0.25 * c01(sharp, 500) + 0.15 * (1 - Math.min(1, Math.abs(mean - 128) / 128));
  return {
    quality, portrait: fh >= fw,
    kind: faces > 0 || (faces < 0 && skinRatio > 0.2) ? 'people' : 'scenery',
    kindSure: faces >= 0,                       // 用了真正的人脸检测才算有把握
  };
}

function total(c, pref) {
  let s = c.quality;
  if (c.camera) s += 0.15;                      // 相机拍的优先
  if (!c.camera && c.dateFromFile) s -= 0.4;    // 没有任何拍摄信息：多半是截图、表情包、存下来的图
  if (c.portrait) s += 0.05;                    // 竖图铺满手机更好看
  if (pref !== 'any' && c.kind === pref) s += 0.3;
  return s;
}
export function rank(cands, pref) {
  return [...cands].sort((a, b) => total(b, pref) - total(a, pref));
}

// ---------- 从一批照片里按季节挑 ----------
// 返回 { total, dated, located, usedOtherYears, seasons: { spring: [候选…], … } }；候选未排序，用 rank() 排。
export async function analyse(files, onProgress = () => {}) {
  const imgs = [...files].filter(f => /^image\//.test(f.type) || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name));
  const items = [];
  for (let i = 0; i < imgs.length; i++) {
    const m = await readMeta(imgs[i]);
    items.push({ file: imgs[i], ...m, season: seasonOf(m.date, m.lat) });
    if (i % 8 === 0) onProgress({ step: 'read', done: i + 1, total: imgs.length });
  }
  const out = { total: imgs.length, dated: items.filter(x => !x.dateFromFile).length, located: items.filter(x => x.lat != null).length, usedOtherYears: [], seasons: {} };
  const picked = {};
  let todo = 0;
  for (const id of IDS) {
    const all = items.filter(x => x.season === id);
    let pool = all.filter(x => x.date.getFullYear() === YEAR);
    if (!pool.length && all.length) { pool = all; out.usedOtherYears.push(id); }      // 今年这个季节没有照片，才用别的年份
    const exact = pool.filter(x => !x.dateFromFile);
    if (exact.length) pool = exact;                                                    // 有真实拍摄时间的优先
    pool.sort((a, b) => a.date - b.date);
    const step = Math.max(1, pool.length / PER_SEASON);
    picked[id] = Array.from({ length: Math.min(PER_SEASON, pool.length) }, (_, k) => pool[Math.floor(k * step)]);   // 均匀取样，整个季节都照顾到
    todo += picked[id].length;
  }
  let done = 0;
  for (const id of IDS) {
    out.seasons[id] = [];
    for (const it of picked[id]) {
      try {
        const l = await look(it.file);
        out.seasons[id].push({ ...it, ...l, place: placeName(it.lat, it.lon) });
      } catch { /* 浏览器打不开的格式（比如电脑上的 HEIC）跳过 */ }
      onProgress({ step: 'look', done: ++done, total: todo });
    }
  }
  return out;
}

// 单独上传的一张：只读拍摄信息，不打分
export async function describe(file) {
  const m = await readMeta(file);
  return { file, ...m, place: placeName(m.lat, m.lon), kind: null };
}

// 候选 → 可以存进本机的一条记录
export async function toRecord(id, cand, source) {
  return {
    id, source, blob: await toBlob(cand.file),
    date: cand.date && !cand.dateFromFile ? cand.date.getTime() : null,   // 只保留真实的拍摄时间，文件时间不拿来显示
    place: cand.place || '', kind: cand.kind || null,
  };
}

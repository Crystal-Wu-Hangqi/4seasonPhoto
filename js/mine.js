// “我的照片”页面：从相册选一批自动挑，或者每个季节自己上传一张。选好的照片存在本机，刷新后还在。
import { SEASONS } from './config.js';
import { analyse, describe, toRecord, rank, loadAll, save, remove, YEAR } from './library.js';
import { dateLabel } from './photometa.js';

const $ = s => document.querySelector(s);
const mine = new Map();          // 季节 id → { rec, url }
let cands = {};                  // 这一次自动挑出来的候选（只在本次打开期间有）
let order = {}, at = {};         // 每个季节候选的排序和当前用到第几张
let pref = 'scenery';
let busy = false;
let say = () => {};
let pendingSeason = null;

const captionOf = rec => (rec ? [rec.date ? dateLabel(new Date(rec.date)) : '', rec.place].filter(Boolean).join(' · ') : '');

// 给主流程用：这个季节现在该显示哪张照片、配什么说明
export function photoFor(season) {
  const m = mine.get(season.id);
  return m ? { src: m.url, caption: captionOf(m.rec), custom: true } : { src: season.photo, caption: '', custom: false };
}

function setMine(rec) {
  const old = mine.get(rec.id);
  if (old) URL.revokeObjectURL(old.url);
  mine.set(rec.id, { rec, url: URL.createObjectURL(rec.blob) });
}

async function apply(id, cand, source) {
  const rec = await toRecord(id, cand, source);
  setMine(rec);
  try { await save(rec); } catch { say('这台设备存不下照片，关掉页面后需要重新选'); }
}

function status(text) { $('#mine-status').textContent = text; }

function render() {
  const ul = $('#mine-list');
  ul.innerHTML = '';
  for (const s of SEASONS) {
    const m = mine.get(s.id), p = photoFor(s);
    const li = document.createElement('li');
    const img = document.createElement('img');
    img.src = p.src; img.alt = `${s.name}天的照片`;
    const info = document.createElement('div');
    info.className = 'mine-info';
    const name = document.createElement('p');
    name.className = 'mine-name';
    name.textContent = `${s.name} · ${s.months}`;
    const meta = document.createElement('p');
    meta.className = 'mine-meta';
    if (!m) meta.textContent = '还是默认的画';
    else {
      const kind = m.rec.kind === 'people' ? '人物' : m.rec.kind === 'scenery' ? '风景' : '';
      meta.textContent = [captionOf(m.rec) || '这张照片没有带拍摄时间和地点', kind, m.rec.source === 'auto' ? '自动挑的' : '自己选的'].filter(Boolean).join(' · ');
    }
    const acts = document.createElement('div');
    acts.className = 'mine-acts';
    const btn = (label, fn) => { const b = document.createElement('button'); b.textContent = label; b.addEventListener('click', fn); acts.appendChild(b); };
    if (order[s.id] && order[s.id].length > 1) btn('换一张', () => next(s.id));
    btn('自己选', () => { pendingSeason = s.id; $('#file-one').click(); });
    if (m) btn('恢复默认', () => reset(s.id));
    info.append(name, meta, acts);
    li.append(img, info);
    ul.appendChild(li);
  }
  for (const b of document.querySelectorAll('#mine-pref button')) b.classList.toggle('on', b.dataset.pref === pref);
}

async function guard(fn) {
  if (busy) return;
  busy = true;
  $('#mine').classList.add('busy');
  try { await fn(); } catch (e) { console.error(e); say('这张照片打不开，换一张试试'); }
  busy = false;
  $('#mine').classList.remove('busy');
  render();
}

const next = id => guard(async () => {
  at[id] = (at[id] + 1) % order[id].length;
  await apply(id, order[id][at[id]], 'auto');
});

const reset = id => guard(async () => {
  const old = mine.get(id);
  if (old) URL.revokeObjectURL(old.url);
  mine.delete(id);
  delete order[id];
  await remove(id).catch(() => {});
});

async function useRanking(ids) {
  for (const id of ids) {
    order[id] = rank(cands[id], pref);
    at[id] = 0;
    await apply(id, order[id][0], 'auto');
  }
}

const onMany = files => guard(async () => {
  if (!files.length) return;
  status('正在看照片…');
  const res = await analyse(files, p => status(p.step === 'read' ? `正在读拍摄时间 ${p.done} / ${p.total}` : `正在挑照片 ${p.done} / ${p.total}`));
  cands = res.seasons;
  const got = SEASONS.filter(s => cands[s.id] && cands[s.id].length);
  await useRanking(got.map(s => s.id));
  const missing = SEASONS.filter(s => !got.includes(s)).map(s => s.name);
  const parts = [`看了 ${res.total} 张`];
  parts.push(got.length ? `挑好了 ${got.map(s => s.name).join('、')}` : '没有挑出照片');
  if (missing.length) parts.push(`${missing.join('、')}没有找到这个季节拍的照片，可以自己选一张`);
  if (res.usedOtherYears.length) parts.push(`${res.usedOtherYears.map(id => SEASONS.find(s => s.id === id).name).join('、')}没有 ${YEAR} 年的照片，用了别的年份的`);
  if (res.total && !res.dated) parts.push('这些照片都没有带拍摄时间，是按文件时间分的季节，可能不准');
  else if (res.total && !res.located) parts.push('这些照片都没有带拍摄地点');
  status(parts.join('；') + '。');
});

const onOne = file => guard(async () => {
  if (!file || !pendingSeason) return;
  const id = pendingSeason;
  pendingSeason = null;
  delete order[id];
  await apply(id, await describe(file), 'manual');
});

export async function initMine({ toast, onClose }) {
  say = toast;
  for (const rec of await loadAll()) if (rec && rec.blob && SEASONS.some(s => s.id === rec.id)) setMine(rec);
  $('#mine-auto').addEventListener('click', () => $('#file-many').click());
  $('#file-many').addEventListener('change', e => { const f = [...e.target.files]; e.target.value = ''; onMany(f); });
  $('#file-one').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; onOne(f); });
  $('#mine-close').addEventListener('click', onClose);
  $('#mine-done').addEventListener('click', onClose);
  $('#mine-pref').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b || busy || b.dataset.pref === pref) return;
    pref = b.dataset.pref;
    const ids = SEASONS.map(s => s.id).filter(id => cands[id] && cands[id].length && order[id]);   // 只重排这次自动挑的
    if (ids.length) guard(() => useRanking(ids)); else render();
  });
  render();
}
export const refreshMine = render;

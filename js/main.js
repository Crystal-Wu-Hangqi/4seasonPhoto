// 流程：首页 → 季节标题卡 → 玩法 → 照片完整露出 → 再点一下出现留言 → 再拆一个。
import { SEASONS } from './config.js';
import { wait } from './util.js';

const SCENES = {
  spring: () => import('./scenes/spring.js'),
  summer: () => import('./scenes/summer.js'),
  autumn: () => import('./scenes/autumn.js'),
  winter: () => import('./scenes/winter.js'),
};
const SEEN_KEY = 'chai2026.seen';
const $ = s => document.querySelector(s);

const el = {
  home: $('#home'), play: $('#play'), photo: $('#photo'), stage: $('#stage'), card: $('#card'),
  hint: $('#hint'), tapHint: $('#tap-hint'), note: $('#note'), toast: $('#toast'), dots: $('#dots'),
  again: $('#btn-again'),
};

let seen = loadSeen();
let scene = null;
let current = null;
let phase = 'home'; // home | loading | playing | revealed | note
let token = 0;      // 每次打开季节 +1，用来丢弃过期的异步回调

function loadSeen() {
  try {
    const ids = JSON.parse(localStorage.getItem(SEEN_KEY) || '[]');
    return new Set(Array.isArray(ids) ? ids.filter(id => SCENES[id]) : []);
  } catch { return new Set(); }
}
function saveSeen() {
  try { localStorage.setItem(SEEN_KEY, JSON.stringify([...seen])); } catch { /* 隐私模式下存不了也不影响玩 */ }
}

function renderDots() {
  el.dots.innerHTML = '';
  for (const s of SEASONS) {
    const b = document.createElement('button');
    b.textContent = s.name;
    b.setAttribute('aria-label', `拆开${s.name}天`);
    if (seen.has(s.id)) b.classList.add('seen');
    b.addEventListener('click', () => open(s));
    el.dots.appendChild(b);
  }
}

function pickRandom(exclude) {
  let pool = SEASONS.filter(s => !seen.has(s.id));
  if (!pool.length) { seen.clear(); saveSeen(); pool = SEASONS.filter(s => s.id !== exclude); }
  return pool[Math.floor(Math.random() * pool.length)];
}

let toastTimer = 0;
function toast(text) {
  el.toast.textContent = text;
  el.toast.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.remove('on'), 2600);
}

function setHint(text) {
  if (text) { el.hint.textContent = text; el.hint.classList.add('on'); }
  else el.hint.classList.remove('on');
}

function closeScene() {
  token++;
  if (scene) { try { scene.destroy(); } catch (e) { console.error(e); } scene = null; }
  el.stage.innerHTML = '';
  el.stage.style.cssText = '';
  setHint('');
  el.tapHint.classList.remove('on');
  el.note.classList.remove('on');
}

function loadPhoto(src) {
  return new Promise((resolve, reject) => {
    el.photo.onload = () => resolve();
    el.photo.onerror = () => reject(new Error('photo'));
    el.photo.src = src;
  });
}

async function open(season) {
  closeScene();
  const my = token;
  current = season;
  phase = 'loading';

  el.play.dataset.season = season.id;
  el.card.querySelector('.card-en').textContent = season.en;
  el.card.querySelector('.card-name').textContent = season.name;
  el.card.querySelector('.card-months').textContent = season.months;
  el.card.classList.add('on');
  el.home.classList.remove('on');
  el.play.classList.add('on');

  const shown = wait(1500);
  try {
    await loadPhoto(season.photo);
    const mod = await SCENES[season.id]();
    if (my !== token) return;
    const r = el.stage.getBoundingClientRect();
    scene = mod.create({
      root: el.stage, photo: el.photo, w: r.width, h: r.height, setHint,
      onDone: () => { if (my === token) revealed(); },
    });
  } catch (e) {
    console.error(e);
    if (my !== token) return;
    goHome();
    toast('这个季节没能打开，换一个试试');
    return;
  }
  await shown;
  if (my !== token) return;
  el.card.classList.remove('on');
  phase = 'playing';
}

function revealed() {
  phase = 'revealed';
  seen.add(current.id);
  saveSeen();
  setHint('');
  el.tapHint.classList.add('on');
}

function showNote() {
  phase = 'note';
  el.tapHint.classList.remove('on');
  el.note.querySelector('.note-label').textContent = `${current.en} · 2026`;
  el.note.querySelector('.note-text').textContent = current.note;
  el.again.textContent = SEASONS.every(s => seen.has(s.id)) ? '再拆一遍' : '再拆一个';
  el.note.classList.add('on');
}

function goHome() {
  closeScene();
  phase = 'home';
  el.card.classList.remove('on');
  el.play.classList.remove('on');
  el.home.classList.add('on');
  renderDots();
}

$('#btn-random').addEventListener('click', () => open(pickRandom()));
$('#btn-close').addEventListener('click', goHome);
el.again.addEventListener('click', () => open(pickRandom(current && current.id)));
$('#btn-mine').addEventListener('click', () => toast('「做我的 2026」还在做，很快开放'));
el.play.addEventListener('click', e => {
  if (phase === 'revealed' && !e.target.closest('button')) showNote();
});
document.addEventListener('contextmenu', e => e.preventDefault());

renderDots();

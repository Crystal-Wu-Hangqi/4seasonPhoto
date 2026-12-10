// 流程：首页 → 季节标题卡 → 玩法 → 照片完整露出 → 再点一下出现留言 → 再拆一个。
import { SEASONS } from './config.js';
import { wait } from './util.js';
import { unlock, chime } from './audio.js';
import { initMine, photoFor, refreshMine } from './mine.js';
import { createHand } from './hand.js';

const SCENES = {
  spring: () => import('./scenes/spring.js'),
  summer: () => import('./scenes/summer.js'),
  autumn: () => import('./scenes/autumn.js?v=1210h'),
  winter: () => import('./scenes/winter.js'),
};
const SEEN_KEY = 'chai2026.seen';
const $ = s => document.querySelector(s);

const el = {
  home: $('#home'), play: $('#play'), photo: $('#photo'), stage: $('#stage'), card: $('#card'),
  mine: $('#mine'), caption: $('#caption'),
  hint: $('#hint'), tapHint: $('#tap-hint'), note: $('#note'), toast: $('#toast'), dots: $('#dots'),
  again: $('#btn-again'), handBtn: $('#btn-hand'), cam: $('#cam'), handLayer: $('#hand-layer'),
};

// 手势玩法：每个季节认哪种手势，以及打开手势后提示语怎么说（没列出的提示语原样显示）
const HAND = {
  spring: { mode: 'finger', hints: [[/划开樱花/, '伸出一根手指，对着镜头划开樱花']] },
  winter: { mode: 'finger', hints: [[/搓出一个雪球/, '伸出一根手指，在镜头前搓出雪球'], [/再搓一个/, '收回手指再伸出来，搓一个小一点的']] },
  summer: { mode: 'palm', hints: [[/^点一下椰子/, '张开手掌，横着挥一下'], [/^再点一下/, '再挥一下']] },
  autumn: { mode: 'fist', hints: [[/把落叶扫开/, '握紧拳头，左右摇晃，把落叶抖掉'], [/再摇一摇|继续扫/, '握拳再晃一晃，还剩一些']] },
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

let hintRaw = '';
function setHint(text) {
  hintRaw = text || '';
  if (text && hand.on && current && phase !== 'revealed') {
    const hit = HAND[current.id].hints.find(([re]) => re.test(text));
    if (hit) text = hit[1];
  }
  if (text) { el.hint.textContent = text; el.hint.classList.add('on'); }
  else el.hint.classList.remove('on');
}

// ---------- 手势玩法 ----------
let handWanted = false;           // 用户打开过手势，之后每个季节都自动开
const hand = createHand({
  stage: el.stage, layer: el.handLayer, video: el.cam,
  onState(state) {
    el.cam.classList.toggle('on', state === 'loading' || state === 'on');
    el.handBtn.setAttribute('aria-pressed', state === 'on');
    el.handBtn.toggleAttribute('data-busy', state === 'camera' || state === 'loading');
    el.handBtn.textContent = state === 'camera' ? '打开中' : state === 'loading' ? '加载中' : state === 'on' ? '手势 开' : '手势';
  },
});
const HAND_ERRORS = {
  unsupported: '这个浏览器开不了摄像头，继续用手指玩',
  denied: '没有拿到摄像头权限，继续用手指玩',
  camera: '摄像头没能打开，继续用手指玩',
  model: '手势识别没能加载，继续用手指玩',
};
function applyHandMode() {
  const on = hand.on && phase === 'playing' && current;
  hand.setMode(on ? HAND[current.id].mode : null, () => scene && scene.tap);
  setHint(hintRaw);
}
let handNoticed = false;
async function startHand() {
  try {
    await hand.start();
    if (!handNoticed) { handNoticed = true; toast('画面只在这台设备上识别，不会上传'); }
  } catch (e) {
    handWanted = false;
    hand.stop();                     // 按钮和小窗回到关闭的样子
    toast(HAND_ERRORS[e.code] || HAND_ERRORS.camera);
  }
  applyHandMode();
}
el.handBtn.addEventListener('click', () => {
  handWanted = !hand.on;
  if (handWanted) startHand(); else { hand.stop(); applyHandMode(); }
});
window.addEventListener('resize', () => hand.resize());
if (new URLSearchParams(location.search).has('handtest')) window.__hand = hand;   // 测试用：?handtest 时可以直接喂关键点

function closeScene() {
  token++;
  hand.stop();
  el.play.classList.remove('playing');
  if (scene) { try { scene.destroy(); } catch (e) { console.error(e); } scene = null; }
  el.stage.innerHTML = '';
  el.stage.style.cssText = '';
  setHint('');
  el.tapHint.classList.remove('on');
  el.note.classList.remove('on');
  el.caption.classList.remove('on');
}

function loadPhoto(src) {
  return new Promise((resolve, reject) => {
    el.photo.onload = () => resolve();
    el.photo.onerror = () => reject(new Error('photo'));
    el.photo.src = src;
  });
}

async function open(season) {
  unlock();                             // 这一下点击让浏览器允许出声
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
    const mine = photoFor(season);
    el.caption.textContent = mine.caption;
    await loadPhoto(mine.src);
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
  el.play.classList.add('playing');
  if (handWanted) startHand(); else applyHandMode();
}

function revealed() {
  phase = 'revealed';
  hand.stop();                       // 照片露出来就关掉摄像头
  el.play.classList.remove('playing');
  chime();
  seen.add(current.id);
  saveSeen();
  setHint('');
  el.tapHint.classList.add('on');
  if (el.caption.textContent) el.caption.classList.add('on');     // 拍摄时间和地点
}

function showNote() {
  phase = 'note';
  el.tapHint.classList.remove('on');
  el.caption.classList.remove('on');
  el.note.querySelector('.note-label').textContent = `${current.en} · ${el.caption.textContent || '2026'}`;
  el.note.querySelector('.note-text').textContent = current.note;
  el.again.textContent = SEASONS.every(s => seen.has(s.id)) ? '再拆一遍' : '再拆一个';
  el.note.classList.add('on');
}

function goHome() {
  closeScene();
  phase = 'home';
  el.card.classList.remove('on');
  el.play.classList.remove('on');
  el.mine.classList.remove('on');
  el.home.classList.add('on');
  renderDots();
}

$('#btn-random').addEventListener('click', () => open(pickRandom()));
$('#btn-close').addEventListener('click', goHome);
el.again.addEventListener('click', () => open(pickRandom(current && current.id)));
function openMine() {
  closeScene();
  phase = 'mine';
  el.play.classList.remove('on');
  el.home.classList.remove('on');
  refreshMine();
  el.mine.classList.add('on');
}
$('#btn-mine').addEventListener('click', openMine);
$('#btn-photos').addEventListener('click', openMine);
el.play.addEventListener('click', e => {
  if (phase === 'revealed' && !e.target.closest('button')) showNote();
});
document.addEventListener('contextmenu', e => e.preventDefault());
document.addEventListener('pointerdown', unlock);

renderDots();
initMine({ toast, onClose: goHome }).catch(e => console.error(e));

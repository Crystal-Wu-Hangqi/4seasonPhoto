// 全部声音都用 Web Audio 现场合成（白噪声 + 滤波 + 包络），不需要任何音频文件。
// 浏览器要求先有一次点击才能出声：main.js 在点开季节时调用 unlock()。
const AC = window.AudioContext || window.webkitAudioContext;
let ac = null, master = null, buf = null;

function ensure() {
  if (!AC) return null;
  if (!ac) {
    ac = new AC();
    master = ac.createGain();
    master.gain.value = 0.9;
    master.connect(ac.destination);
    const n = ac.sampleRate * 2;
    buf = ac.createBuffer(1, n, ac.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ac.state === 'suspended') ac.resume().catch(() => {});
  return ac;
}
export const unlock = ensure;

const rnd = (a, b) => a + Math.random() * (b - a);

// 一小粒声音：一段噪声过滤波器，快起慢落。sweep 是滤波频率在这一粒里滑到的倍数。
export function grain({ freq = 3000, q = 1, type = 'bandpass', gain = 0.2, attack = 0.004, decay = 0.06, delay = 0, sweep = 1 } = {}) {
  if (!ensure() || ac.state !== 'running') return;
  const t = ac.currentTime + delay, src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  src.buffer = buf;
  f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(freq, t);
  if (sweep !== 1) f.frequency.exponentialRampToValueAtTime(Math.max(40, freq * sweep), t + attack + decay);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  src.connect(f); f.connect(g); g.connect(master);
  src.start(t, Math.random() * 1.5, attack + decay + 0.05);
}

// 一直响着的噪声底，音量和音色随时可调（滚雪球、海浪）。返回 { set(音量, 频率), stop() }。
export function noiseLoop({ type = 'lowpass', freq = 800, q = 0.7 } = {}) {
  if (!ensure()) return { set() {}, stop() {} };
  const src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  src.buffer = buf; src.loop = true;
  f.type = type; f.frequency.value = freq; f.Q.value = q;
  g.gain.value = 0;
  src.connect(f); f.connect(g); g.connect(master);
  src.start(0, Math.random() * 1.5);
  let lastV = 0, lastF = freq;
  return {
    set(v, fr) {                           // 每帧都会被调用，变化不大就不重复排程
      if (Math.abs(v - lastV) > 0.004 || (v === 0 && lastV !== 0)) { lastV = v; g.gain.setTargetAtTime(v, ac.currentTime, 0.07); }
      if (fr && Math.abs(fr - lastF) > 12) { lastF = fr; f.frequency.setTargetAtTime(fr, ac.currentTime, 0.07); }
    },
    stop() {
      g.gain.setTargetAtTime(0, ac.currentTime, 0.05);
      try { src.stop(ac.currentTime + 0.3); } catch { /* 已经停了 */ }
    },
  };
}

// 落叶沙沙：一串又干又脆的高频小颗粒，摇得越用力越密越响。
export function rustle(strength = 1) {
  const n = Math.round(10 + strength * 14);
  for (let i = 0; i < n; i++) {
    grain({
      freq: rnd(2600, 7500), q: rnd(0.6, 2.2), gain: rnd(0.04, 0.13) * strength,
      attack: 0.002, decay: rnd(0.025, 0.09), delay: Math.pow(Math.random(), 1.4) * 0.5,
    });
  }
  grain({ type: 'highpass', freq: 3200, q: 0.5, gain: 0.07 * strength, attack: 0.03, decay: 0.42 });   // 一层连着的“唰”
}

// 踩雪、压雪的“咯吱”一下。
export function crunch(strength = 1) {
  grain({ freq: rnd(900, 1700), q: rnd(1.5, 3.5), gain: rnd(0.05, 0.11) * strength, attack: 0.003, decay: rnd(0.03, 0.07) });
  grain({ type: 'lowpass', freq: rnd(380, 620), q: 0.8, gain: 0.07 * strength, attack: 0.004, decay: 0.06 });
}

// 闷闷的一声“噗”：雪球叠上去。
export function thump(strength = 1) {
  grain({ type: 'lowpass', freq: 260, q: 0.9, gain: 0.5 * strength, attack: 0.004, decay: 0.2, sweep: 0.4 });
  for (let i = 0; i < 5; i++) crunch(0.7 * strength);
}

// 照片露出来的那一下：几个清亮的音依次响起，像风铃。
export function chime() {
  if (!ensure() || ac.state !== 'running') return;
  const t0 = ac.currentTime + 0.02;
  [[783.99, 0], [1046.5, 0.09], [1318.5, 0.18], [1568, 0.27], [2093, 0.4]].forEach(([hz, at], i) => {
    for (const [mul, vol] of [[1, 0.16], [2.76, 0.035]]) {   // 基音 + 一点金属泛音
      const o = ac.createOscillator(), g = ac.createGain(), t = t0 + at;
      o.type = 'sine';
      o.frequency.value = hz * mul;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vol * (i === 4 ? 1.2 : 1), t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + (mul === 1 ? 1.5 : 0.5));
      o.connect(g); g.connect(master);
      o.start(t); o.stop(t + 1.6);
    }
  });
}

// 一刀削开椰子：刀划过去的“嚓”，壳断开的一声闷响，接着椰子水晃出来。
export function slice() {
  grain({ type: 'highpass', freq: 2600, q: 0.8, gain: 0.34, attack: 0.012, decay: 0.13, sweep: 2.2 });
  grain({ type: 'lowpass', freq: 300, q: 1, gain: 0.5, attack: 0.003, decay: 0.16, delay: 0.07, sweep: 0.5 });
  grain({ freq: 900, q: 1.4, gain: 0.24, attack: 0.002, decay: 0.08, delay: 0.07 });
  splash(1.1);
  for (let i = 0; i < 4; i++) setTimeout(() => drip(0.6), 140 + i * 90 + Math.random() * 60);
}

// 水泡“咕咚”一声：很短的正弦音，音高往上滑。水声主要靠它，不用嘶嘶的噪声（那个听起来像雪）。
export function drip(strength = 1, hz = rnd(380, 900)) {
  if (!ensure() || ac.state !== 'running') return;
  const t = ac.currentTime + 0.005 + Math.random() * 0.02, o = ac.createOscillator(), g = ac.createGain();
  const len = rnd(0.05, 0.11);
  o.type = 'sine';
  o.frequency.setValueAtTime(hz, t);
  o.frequency.exponentialRampToValueAtTime(hz * rnd(1.5, 2.4), t + len * 0.7);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(0.13 * strength, t + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g); g.connect(master);
  o.start(t); o.stop(t + len + 0.03);
}

// 手拨进水里：一声低低的“噗通”，后面跟一串大小不一的水泡。
export function splash(strength = 1) {
  grain({ type: 'lowpass', freq: 420, q: 0.8, gain: 0.3 * strength, attack: 0.008, decay: 0.2, sweep: 0.5 });
  drip(1.2 * strength, rnd(240, 340));
  const n = Math.round(4 + strength * 4);
  for (let i = 0; i < n; i++) setTimeout(() => drip(rnd(0.3, 0.8) * strength), 40 + i * rnd(30, 70));
}

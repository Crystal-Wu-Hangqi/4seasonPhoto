// 读照片自带的信息：拍摄时间、经纬度；再把经纬度换成地名。全部在本机完成，不联网。
// distanceKm 复制自 ~/Projects/zuji-map/js/geo.js；城市坐标来自 js/cities.js（同样复制自 zuji-map）。
import { CITIES, regionLabel } from './cities.js';

const HEAD_BYTES = 256 * 1024;      // 拍摄信息都在文件开头，只读这一段就够

// 在一段字节里找 TIFF 头（JPEG 的 APP1、HEIC、PNG、WebP 里的拍摄信息都是这个格式）
function findTiff(v) {
  // JPEG：顺着段走，找到 APP1 "Exif\0\0"
  if (v.byteLength > 4 && v.getUint16(0) === 0xffd8) {
    let p = 2;
    while (p + 4 < v.byteLength) {
      if (v.getUint8(p) !== 0xff) break;
      const marker = v.getUint8(p + 1), len = v.getUint16(p + 2);
      if (marker === 0xe1 && p + 10 < v.byteLength && v.getUint32(p + 4) === 0x45786966 && v.getUint16(p + 8) === 0) return p + 10;
      if (marker === 0xda) break;
      p += 2 + len;
    }
    return -1;
  }
  // 其他格式：直接搜 "Exif\0\0" 后面跟着的 TIFF 头，搜不到再找裸的 TIFF 头
  const n = v.byteLength - 8;
  for (let i = 0; i < n; i++) {
    if (v.getUint32(i) === 0x45786966 && v.getUint16(i + 4) === 0) {
      const a = v.getUint32(i + 6);
      if (a === 0x49492a00 || a === 0x4d4d002a) return i + 6;
    }
  }
  return -1;
}

function parseTiff(v, t0) {
  const le = v.getUint16(t0) === 0x4949;
  const u16 = o => v.getUint16(o, le), u32 = o => v.getUint32(o, le);
  const inside = (o, n) => o >= 0 && o + n <= v.byteLength;
  const out = {};
  const str = (o, n) => { let s = ''; for (let i = 0; i < n && inside(o + i, 1); i++) { const c = v.getUint8(o + i); if (!c) break; s += String.fromCharCode(c); } return s; };
  const rat = o => (inside(o, 8) ? u32(o) / (u32(o + 4) || 1) : NaN);
  function ifd(off, kind) {
    if (!inside(off, 2)) return;
    const n = u16(off);
    for (let i = 0; i < n; i++) {
      const e = off + 2 + i * 12;
      if (!inside(e, 12)) return;
      const tag = u16(e), type = u16(e + 2), count = u32(e + 4);
      const size = ({ 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 }[type] || 1) * count;
      const vo = size <= 4 ? e + 8 : t0 + u32(e + 8);
      if (kind === 'main') {
        if (tag === 0x8769) ifd(t0 + u32(e + 8), 'exif');
        else if (tag === 0x8825) ifd(t0 + u32(e + 8), 'gps');
        else if (tag === 0x010f) out.make = str(vo, count);
        else if (tag === 0x0132 && !out.dt) out.dt = str(vo, count);
      } else if (kind === 'exif') {
        if (tag === 0x9003) out.dt = str(vo, count);                // 拍摄时间
        else if (tag === 0x9004 && !out.dtAlt) out.dtAlt = str(vo, count);
      } else if (kind === 'gps') {
        if (tag === 1) out.latRef = str(vo, count);
        else if (tag === 3) out.lonRef = str(vo, count);
        else if (tag === 2 && count === 3) out.lat = rat(vo) + rat(vo + 8) / 60 + rat(vo + 16) / 3600;
        else if (tag === 4 && count === 3) out.lon = rat(vo) + rat(vo + 8) / 60 + rat(vo + 16) / 3600;
      }
    }
  }
  ifd(t0 + u32(t0 + 4), 'main');
  return out;
}

function parseDate(s) {
  const m = /^(\d{4})[:\-/](\d{2})[:\-/](\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(s || '');
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
  return isNaN(d) || +m[1] < 1990 ? null : d;
}

// 读一个文件的拍摄信息。返回 { date, dateFromFile, lat, lon, camera }；读不到的项是 null。
export async function readMeta(file) {
  const meta = { date: null, dateFromFile: false, lat: null, lon: null, camera: false };
  try {
    const buf = await file.slice(0, HEAD_BYTES).arrayBuffer();
    const v = new DataView(buf);
    const t0 = findTiff(v);
    if (t0 >= 0) {
      const x = parseTiff(v, t0);
      meta.date = parseDate(x.dt) || parseDate(x.dtAlt);
      meta.camera = !!x.make;
      if (Number.isFinite(x.lat) && Number.isFinite(x.lon) && (x.lat || x.lon) && x.lat <= 90 && x.lon <= 180) {
        meta.lat = x.latRef === 'S' ? -x.lat : x.lat;
        meta.lon = x.lonRef === 'W' ? -x.lon : x.lon;
      }
    }
  } catch { /* 读不了就当没有拍摄信息 */ }
  if (!meta.date && file.lastModified) { meta.date = new Date(file.lastModified); meta.dateFromFile = true; }   // 退而用文件时间，可能不准
  return meta;
}

function distanceKm(a, b) {
  const toRad = d => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat), dLon = toRad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

// 经纬度 → 地名。离得近就写城市，远一点写“某城市附近”，再远只写经纬度（不乱猜）。
export function placeName(lat, lon) {
  if (lat == null || lon == null) return '';
  let best = null, bd = Infinity;
  for (const c of CITIES) {
    if (Math.abs(c.lat - lat) > 4) continue;
    const d = distanceKm({ lat, lon }, c);
    if (d < bd) { bd = d; best = c; }
  }
  if (best && bd <= 250) {
    const region = regionLabel(best);
    const city = region.endsWith(best.name) ? '' : best.name;
    return [region, city].filter(Boolean).join(' ') + (bd > 70 ? '附近' : '');
  }
  return `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? 'N' : 'S'}  ${Math.abs(lon).toFixed(2)}°${lon >= 0 ? 'E' : 'W'}`;
}

export function dateLabel(d) {
  return d ? `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日` : '';
}

// 这张照片算哪个季节：按拍摄月份；在南半球拍的（有经纬度且纬度为负）季节反过来。
export function seasonOf(date, lat) {
  if (!date) return null;
  const m = date.getMonth() + 1;
  let i = m >= 3 && m <= 5 ? 0 : m >= 6 && m <= 8 ? 1 : m >= 9 && m <= 11 ? 2 : 3;
  if (lat != null && lat < -5) i = (i + 2) % 4;
  return ['spring', 'summer', 'autumn', 'winter'][i];
}

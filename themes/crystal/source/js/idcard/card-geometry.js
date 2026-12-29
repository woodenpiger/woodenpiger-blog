/*!
 * Crystal · idcard/card-geometry.js  (v9 · Noir Titanium · DOM-Free / Worker-Safe)
 *   - 黄金比例 1 : 1.618 实体厚卡体（THICKNESS = 0.034, BEVEL = 0.011, 3 段光滑倒角）
 *   - 材质分组拆分：直立侧面与隐藏底面 = 阳极氧化黑 (group 0)；正反边缘与腰圆挂孔 45° 倒角 = 抛光钛银 (group 1)
 *   - 扁平工业级钛银夹扣 + 加粗穿孔银环
 *   - 纯 Uint8Array 程序化横向拉丝法线贴图（128×128）+ 尼龙经纬织带法线贴图（64×64）
 */
import * as THREE from '../lib/three-idcard.min.js';

export const PHI = 1.618;
export const CARD_W = 1.6;
export const CARD_H = CARD_W * PHI;         // 2.5888
export const THICKNESS = 0.034;             // 加厚钛金属实体感
export const BEVEL = 0.011;                 // 清晰精致的 45° 抛光银色倒角
export const CORNER_R = 0.115;

export const RING_RADIUS = 0.098;
export const RING_TUBE = 0.0175;
export const EYELET_RADIUS = 0.034;
export const CLAMP_BODY = 0.125;            // 更扁平、更方正的工业夹扣
export const STRAP_WIDTH = 0.34;

export const SLOT_W = 0.34;
export const SLOT_H = 0.074;
export const SLOT_Y = CARD_H / 2 - 0.132;
export const RING_Y = CARD_H / 2 - 0.056;
export const HANG_Y = RING_Y + RING_RADIUS + 0.012;

/** 在 Web Worker 或主线程统一创建画布 */
export function createOffscreenOrCanvas(w, h) {
  if (typeof OffscreenCanvas === 'function') {
    return new OffscreenCanvas(w, h);
  }
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function seeded(start) {
  let state = start >>> 0;
  return function () {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function traceRoundedRect(path, x, y, width, height, radius) {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  const k = r * 0.4477;
  path.moveTo(x + r, y);
  path.lineTo(x + width - r, y);
  path.bezierCurveTo(x + width - k, y, x + width, y + k, x + width, y + r);
  path.lineTo(x + width, y + height - r);
  path.bezierCurveTo(x + width, y + height - k, x + width - k, y + height, x + width - r, y + height);
  path.lineTo(x + r, y + height);
  path.bezierCurveTo(x + k, y + height, x, y + height - k, x, y + height - r);
  path.lineTo(x, y + r);
  path.bezierCurveTo(x, y + k, x + k, y, x + r, y);
}

/** 将 ExtrudeGeometry 三角面按 Z 坐标精准拆分为：group 0 = 直立侧面/底面(黑)，group 1 = 正反边缘与挂孔 45° 倒角(银) */
function splitBevelGroups(rawGeo) {
  const geo = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo;
  const posAttr = geo.getAttribute('position');
  const normAttr = geo.getAttribute('normal');
  const uvAttr = geo.getAttribute('uv');
  const vertCount = posAttr.count;
  const triCount = Math.floor(vertCount / 3);

  const halfT = THICKNESS / 2 + 0.0005;          // 0.0175
  const capZ = THICKNESS / 2 + BEVEL - 0.0005;   // 0.0275

  const posArr = posAttr.array;
  const normArr = normAttr ? normAttr.array : null;
  const uvArr = uvAttr ? uvAttr.array : null;

  const isBevel = new Uint8Array(triCount);
  let bevelTriCount = 0;
  for (let t = 0; t < triCount; t++) {
    const i0 = t * 9;
    const z0 = Math.abs(posArr[i0 + 2]);
    const z1 = Math.abs(posArr[i0 + 5]);
    const z2 = Math.abs(posArr[i0 + 8]);
    const maxZ = Math.max(z0, z1, z2);
    const minZ = Math.min(z0, z1, z2);
    if (maxZ > halfT && minZ < capZ) {
      isBevel[t] = 1;
      bevelTriCount++;
    }
  }

  const sideTriCount = triCount - bevelTriCount;
  const newPos = new Float32Array(posArr.length);
  const newNorm = normArr ? new Float32Array(normArr.length) : null;
  const newUv = uvArr ? new Float32Array(uvArr.length) : null;

  let sCursor = 0;
  let bCursor = sideTriCount;
  for (let t = 0; t < triCount; t++) {
    const dstTri = isBevel[t] ? bCursor++ : sCursor++;
    const sp = t * 9;
    const dp = dstTri * 9;
    for (let k = 0; k < 9; k++) {
      newPos[dp + k] = posArr[sp + k];
      if (newNorm) newNorm[dp + k] = normArr[sp + k];
    }
    if (newUv) {
      const su = t * 6;
      const du = dstTri * 6;
      for (let k = 0; k < 6; k++) {
        newUv[du + k] = uvArr[su + k];
      }
    }
  }

  geo.setAttribute('position', new THREE.BufferAttribute(newPos, 3));
  if (newNorm) geo.setAttribute('normal', new THREE.BufferAttribute(newNorm, 3));
  if (newUv) geo.setAttribute('uv', new THREE.BufferAttribute(newUv, 2));
  geo.clearGroups();
  geo.addGroup(0, sideTriCount * 3, 0);
  geo.addGroup(sideTriCount * 3, bevelTriCount * 3, 1);

  if (geo !== rawGeo) rawGeo.dispose();
  return geo;
}

/** 构建双材质组卡体（黑色阳极氧化侧面 + 抛光钛银边缘/挂孔倒角）与正/背面贴图平面 */
export function buildCardGeometries() {
  const outline = new THREE.Shape();
  traceRoundedRect(
    outline,
    -CARD_W / 2 + BEVEL,
    -CARD_H / 2 + BEVEL,
    CARD_W - BEVEL * 2,
    CARD_H - BEVEL * 2,
    Math.max(CORNER_R - BEVEL, 0.01)
  );
  const hole = new THREE.Path();
  traceRoundedRect(
    hole,
    -SLOT_W / 2 - BEVEL,
    SLOT_Y - SLOT_H / 2 - BEVEL,
    SLOT_W + BEVEL * 2,
    SLOT_H + BEVEL * 2,
    SLOT_H / 2 + BEVEL
  );
  outline.holes.push(hole);

  const rawBody = new THREE.ExtrudeGeometry(outline, {
    depth: THICKNESS,
    bevelEnabled: true,
    bevelThickness: BEVEL,
    bevelSize: BEVEL,
    bevelSegments: 3,
    curveSegments: 16
  });
  rawBody.translate(0, 0, -THICKNESS / 2);
  const body = splitBevelGroups(rawBody);

  const face = new THREE.ShapeGeometry(outline, 16);
  const pos = face.getAttribute('position');
  const uv = face.getAttribute('uv');
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, (pos.getX(i) + CARD_W / 2) / CARD_W, (pos.getY(i) + CARD_H / 2) / CARD_H);
  }
  uv.needsUpdate = true;

  return { body, face };
}

/** 构建扁平、方正的工业级钛银夹扣主体 */
export function buildClampGeometry(strapWidth) {
  const w = (strapWidth || STRAP_WIDTH) * 1.14;
  const shape = new THREE.Shape();
  traceRoundedRect(shape, -w / 2 + 0.01, -CLAMP_BODY / 2 + 0.01, w - 0.02, CLAMP_BODY - 0.02, 0.016);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.020,
    bevelEnabled: true,
    bevelThickness: 0.010,
    bevelSize: 0.010,
    bevelSegments: 2,
    curveSegments: 10
  });
  geo.translate(0, 0, -0.010);
  return geo;
}

/** 程序化 128×128 横向拉丝钛金属法线贴图（纯 Uint8Array，零 Canvas，约 1–2ms） */
export function buildBrushedNormalTexture() {
  const size = 128;
  const rand = seeded(409);
  const rowBase = new Float32Array(size);
  for (let y = 0; y < size; y++) {
    rowBase[y] = (rand() - 0.5) * 0.85;
  }

  // 高度场：柔和克制的横向拉丝肌理（不切断雕刻文字笔画）
  const heightField = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const rb = rowBase[y] * 0.42;
    let streak = 0;
    for (let x = 0; x < size; x++) {
      streak = streak * 0.88 + (rand() - 0.5) * 0.20;
      heightField[y * size + x] = rb + streak;
    }
  }

  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const nx = (heightField[y * size + xm] - heightField[y * size + xp]) * 0.40;
      const ny = (heightField[ym * size + x] - heightField[yp * size + x]) * 0.85;
      const len = Math.hypot(nx, ny, 1);
      const idx = (y * size + x) * 4;
      data[idx] = ((nx / len) * 0.5 + 0.5) * 255;
      data[idx + 1] = ((ny / len) * 0.5 + 0.5) * 255;
      data[idx + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 6);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/** 程序化 64×64 经纬交错尼龙织带法线贴图 */
export function buildWeaveNormalTexture() {
  const size = 64;
  const threads = 6;
  const rand = seeded(19);
  const fiber = new Float32Array(size * size);
  for (let i = 0; i < fiber.length; i++) fiber[i] = rand();

  function profile(f) {
    return Math.sqrt(Math.max(0, 1 - 4 * f * f));
  }
  function height(x, y) {
    const px = ((x % size) + size) % size;
    const py = ((y % size) + size) % size;
    const u = (px / size) * threads;
    const v = (py / size) * threads;
    const cu = Math.floor(u);
    const cv = Math.floor(v);
    const fu = u - cu - 0.5;
    const fv = v - cv - 0.5;
    const lift = (cu + cv) % 2 === 0;
    const warp = profile(fu) * (0.55 + 0.45 * Math.cos(fv * Math.PI * (lift ? 1 : 0.6)));
    const weft = profile(fv) * (0.55 + 0.45 * Math.cos(fu * Math.PI * (lift ? 0.6 : 1)));
    return (lift ? Math.max(warp, weft * 0.7) : Math.max(weft, warp * 0.7)) + fiber[py * size + px] * 0.08;
  }

  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = (height(x - 1, y) - height(x + 1, y)) * 1.5;
      const ny = (height(x, y - 1) - height(x, y + 1)) * 1.5;
      const len = Math.hypot(nx, ny, 1);
      const idx = (y * size + x) * 4;
      data[idx] = ((nx / len) * 0.5 + 0.5) * 255;
      data[idx + 1] = ((ny / len) * 0.5 + 0.5) * 255;
      data[idx + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

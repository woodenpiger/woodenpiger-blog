/*!
 * Crystal · idcard/theme-noir-titanium.js  (v10 · 墨钛 Noir Titanium · 超清双贴图 · DOM-Free / Worker-Safe)
 *   - 双贴图物理雕刻：2048×3312 超清颜色贴图（TEX_SCALE=2）+ 768×1242 粗糙度/金属度贴图（同源直绘，零 getImageData）
 *   - 小中号字仅绘制在颜色贴图（消除半分辨率 PBR 高光光晕），大字/框线/图标/二维码保留物理雕刻反光
 *   - 正面极简 5 元素 + ~45% 留白；背面 2×3 单色雕刻图标网格（含第 6 格博客首页）+ ISO/IEC 18004 真可扫描雕刻二维码
 */
import * as THREE from '../lib/three-idcard.min.js';
import { createOffscreenOrCanvas } from './card-geometry.js';

export const TW = 1024;
export const TH = 1656;
export const TEX_SCALE = 2;
const CTW = Math.round(TW * TEX_SCALE);
const CTH = Math.round(TH * TEX_SCALE);
export const RW = 768;
export const RH = 1242;
const PBR_SCALE = RW / TW;

const PAD = 78;
export const TILE_W = 274;
export const TILE_H = 232;
export const HOVER_PAD = 18;
const pathCache = new Map();

const FONT_DISPLAY = '-apple-system,BlinkMacSystemFont,"SF Pro Display","PingFang SC","HarmonyOS Sans SC","Microsoft YaHei UI","Microsoft YaHei",sans-serif';
const FONT_SANS = '-apple-system,BlinkMacSystemFont,"SF Pro Text","PingFang SC","HarmonyOS Sans SC","Microsoft YaHei UI","Microsoft YaHei",sans-serif';
const FONT_MONO = '"JetBrains Mono","SF Mono","Cascadia Code",ui-monospace,Menlo,Consolas,monospace';

export const NOIR_TOKENS = {
  base: '#121418',
  raise: '#1D2026',
  line: 'rgba(255, 255, 255, 0.14)',
  engrave: '#DCE0E6',
  engraveHi: '#F5F6F8',
  chamfer: '#DCE0E7',
  accent: '#2F8CFF',
  qrPad: '#DCE0E6',
  dimIcon: '#7B818C',
  // PBR 灰度编码（材质 base metalness=1.0, roughness=1.0）
  mBase: '#7a7a7a',       // 0.48 哑光阳极氧化黑钛（避免过暗死黑）
  rBase: '#969696',       // 0.59
  mRaise: '#737373',      // 0.45
  rRaise: '#8a8a8a',      // 0.54
  mLine: '#e6e6e6',       // 0.90
  rLine: '#4a4a4a',       // 0.29
  mEngrave: '#ebebeb',    // 0.92
  rEngrave: '#303030',    // 0.19
  mName: '#f0f0f0',       // 0.94
  rName: '#262626',       // 0.15
  mAvatar: '#0d0d0d',     // 0.05
  rAvatar: '#6b6b6b',     // 0.42
  mSilver: '#ffffff',     // 1.00
  rSilver: '#2a2a2a',     // 0.165
  mDim: '#808080',        // 0.50
  rDim: '#808080'         // 0.50
};

function ph(v, fallback) {
  const s = (v || '').toString().trim();
  return s || fallback;
}

function hasCJK(str) {
  return /[^\x00-\x7F]/.test(String(str || ''));
}

function getPath(d) {
  if (!d || typeof Path2D !== 'function') return null;
  if (!pathCache.has(d)) {
    try {
      pathCache.set(d, new Path2D(d));
    } catch (e) {
      pathCache.set(d, null);
    }
  }
  return pathCache.get(d);
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawLogo(ctx, d, cx, cy, size, color, evenodd) {
  const p = getPath(d);
  if (!p) return;
  ctx.save();
  ctx.translate(cx - size / 2, cy - size / 2);
  ctx.scale(size / 24, size / 24);
  ctx.fillStyle = color;
  ctx.fill(p, evenodd ? 'evenodd' : 'nonzero');
  ctx.restore();
}

function measureSpacedText(ctx, text, spacingPx) {
  const chars = Array.from(String(text || ''));
  if (!chars.length) return 0;
  let w = 0;
  for (let i = 0; i < chars.length; i++) {
    w += ctx.measureText(chars[i]).width;
    if (i < chars.length - 1) w += spacingPx;
  }
  return w;
}

function drawSpacedText(ctx, text, x, y, spacingPx, align) {
  const chars = Array.from(String(text || ''));
  if (!chars.length) return;
  const totalW = measureSpacedText(ctx, text, spacingPx);
  let cursor = x;
  if (align === 'center') cursor = x - totalW / 2;
  else if (align === 'right') cursor = x - totalW;
  const prevAlign = ctx.textAlign;
  ctx.textAlign = 'left';
  for (let i = 0; i < chars.length; i++) {
    ctx.fillText(chars[i], cursor, y);
    cursor += ctx.measureText(chars[i]).width + spacingPx;
  }
  ctx.textAlign = prevAlign;
}

function wrapText(ctx, text, x, y, maxW, lineH, maxLines) {
  const chars = Array.from(String(text || ''));
  let lineChars = [];
  let lines = 0;
  for (let i = 0; i < chars.length; i++) {
    const test = lineChars.join('') + chars[i];
    if (ctx.measureText(test).width > maxW && lineChars.length) {
      if (lines === maxLines - 1) {
        while (lineChars.length > 1 && ctx.measureText(lineChars.join('') + '…').width > maxW) {
          lineChars.pop();
        }
        ctx.fillText(lineChars.join('') + '…', x, y + lines * lineH);
        return lines + 1;
      }
      ctx.fillText(lineChars.join(''), x, y + lines * lineH);
      lineChars = [chars[i]];
      lines++;
    } else {
      lineChars.push(chars[i]);
    }
  }
  if (lineChars.length && lines < maxLines) {
    ctx.fillText(lineChars.join(''), x, y + lines * lineH);
    lines++;
  }
  return lines;
}

function drawAvatarFallback(ctx, cx, cy, r) {
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
  ctx.fillStyle = '#1D2026';
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  ctx.fillStyle = '#6E737D';
  ctx.beginPath(); ctx.arc(cx, cy - r * 0.16, r * 0.30, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(cx, cy + r * 0.86, r * 0.68, Math.PI, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawAvatarImage(ctx, img, cx, cy, r) {
  const iw = img.width || img.naturalWidth || 0;
  const ih = img.height || img.naturalHeight || 0;
  if (!(iw > 0 && ih > 0)) {
    drawAvatarFallback(ctx, cx, cy, r);
    return;
  }
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
  const scale = Math.max((r * 2) / iw, (r * 2) / ih);
  const dw = iw * scale;
  const dh = ih * scale;
  ctx.drawImage(img, cx - dw / 2, cy - dh / 2, dw, dh);
  // 压暗 10%，避免亮白像素风头像抢走名字视觉重心
  ctx.fillStyle = 'rgba(14, 15, 18, 0.10)';
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  ctx.restore();
}

function paintBaseSurface(cCtx, rCtx, mCtx) {
  cCtx.setTransform(1, 0, 0, 1, 0, 0);
  cCtx.fillStyle = NOIR_TOKENS.base;
  cCtx.fillRect(0, 0, CTW, CTH);
  cCtx.setTransform(TEX_SCALE, 0, 0, TEX_SCALE, 0, 0);

  // 极轻微中性明暗过渡（零蓝色、零紫色色偏）
  const vig = cCtx.createRadialGradient(TW * 0.48, TH * 0.30, 80, TW * 0.5, TH * 0.5, TH * 0.72);
  vig.addColorStop(0, 'rgba(255, 255, 255, 0.032)');
  vig.addColorStop(0.55, 'rgba(255, 255, 255, 0.0)');
  vig.addColorStop(1, 'rgba(0, 0, 0, 0.24)');
  cCtx.fillStyle = vig;
  cCtx.fillRect(0, 0, TW, TH);

  // 粗糙度 & 金属度底板（768×1242，坐标统一 scale(0.75, 0.75)）
  rCtx.setTransform(1, 0, 0, 1, 0, 0);
  rCtx.fillStyle = NOIR_TOKENS.rBase;
  rCtx.fillRect(0, 0, RW, RH);
  rCtx.setTransform(PBR_SCALE, 0, 0, PBR_SCALE, 0, 0);

  mCtx.setTransform(1, 0, 0, 1, 0, 0);
  mCtx.fillStyle = NOIR_TOKENS.mBase;
  mCtx.fillRect(0, 0, RW, RH);
  mCtx.setTransform(PBR_SCALE, 0, 0, PBR_SCALE, 0, 0);

  // 随光浮现的同心光学几何环暗纹（正对极淡不抢字，倾斜/扫光时金属暗纹浮现）
  function drawOpticalRings(ctx, stroke, lw) {
    ctx.save();
    roundRect(ctx, 38, 38, TW - 76, TH - 76, 44);
    ctx.clip();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;

    const ringsTop = [212, 344, 496];
    for (let i = 0; i < ringsTop.length; i++) {
      ctx.beginPath();
      if (i === 1) ctx.setLineDash([6, 12]);
      else ctx.setLineDash([]);
      ctx.arc(TW * 0.5, 416, ringsTop[i], 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.setLineDash([]);
    const ringsBot = [310, 456];
    for (let i = 0; i < ringsBot.length; i++) {
      ctx.beginPath();
      ctx.arc(TW * 0.86, TH * 0.92, ringsBot[i], 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawOpticalRings(cCtx, 'rgba(255, 255, 255, 0.026)', 1.5);
  drawOpticalRings(rCtx, '#5e5e5e', 2.2);
  drawOpticalRings(mCtx, '#bdbdbd', 2.2);

  // 极细内框线
  cCtx.save();
  roundRect(cCtx, 38, 38, TW - 76, TH - 76, 44);
  cCtx.lineWidth = 2;
  cCtx.strokeStyle = NOIR_TOKENS.line;
  cCtx.stroke();
  cCtx.restore();

  // 内框线同步微弱金属反光
  rCtx.save();
  roundRect(rCtx, 38, 38, TW - 76, TH - 76, 44);
  rCtx.lineWidth = 2.5;
  rCtx.strokeStyle = NOIR_TOKENS.rLine;
  rCtx.stroke();
  rCtx.restore();

  mCtx.save();
  roundRect(mCtx, 38, 38, TW - 76, TH - 76, 44);
  mCtx.lineWidth = 2.5;
  mCtx.strokeStyle = NOIR_TOKENS.mLine;
  mCtx.stroke();
  mCtx.restore();

  // 四角 L 型工业激光对位准星 + 中轴微刻度
  function drawCornerMarks(ctx, stroke, lw) {
    const ins = 64;
    const arm = 18;
    const corners = [
      [ins, ins, 1, 1],
      [TW - ins, ins, -1, 1],
      [ins, TH - ins, 1, -1],
      [TW - ins, TH - ins, -1, -1]
    ];
    ctx.save();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.lineCap = 'square';
    ctx.beginPath();
    for (let i = 0; i < corners.length; i++) {
      const [cx0, cy0, sx, sy] = corners[i];
      ctx.moveTo(cx0 + sx * arm, cy0);
      ctx.lineTo(cx0, cy0);
      ctx.lineTo(cx0, cy0 + sy * arm);
    }
    // 左右腰线刻度短线
    ctx.moveTo(38, TH * 0.5); ctx.lineTo(50, TH * 0.5);
    ctx.moveTo(TW - 38, TH * 0.5); ctx.lineTo(TW - 50, TH * 0.5);
    ctx.stroke();
    ctx.restore();
  }

  drawCornerMarks(cCtx, 'rgba(220, 224, 231, 0.26)', 2);
  drawCornerMarks(rCtx, NOIR_TOKENS.rLine, 2.4);
  drawCornerMarks(mCtx, NOIR_TOKENS.mLine, 2.4);
}

/* ==================== ISO/IEC 18004 零依赖纯 JS 真二维码编码器（V1-M ~ V5-L） ==================== */
const QR_GF_EXP = new Uint8Array(512);
const QR_GF_LOG = new Uint8Array(256);
(function initQrGf() {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    QR_GF_EXP[i] = x;
    QR_GF_LOG[x] = i;
    x = (x << 1) ^ (x & 0x80 ? 0x11d : 0);
  }
  for (let i = 255; i < 512; i++) QR_GF_EXP[i] = QR_GF_EXP[i - 255];
})();

function qrGfMul(a, b) {
  return (a === 0 || b === 0) ? 0 : QR_GF_EXP[QR_GF_LOG[a] + QR_GF_LOG[b]];
}

function qrRsCompute(data, ecCount) {
  let poly = [1];
  for (let i = 0; i < ecCount; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = QR_GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= qrGfMul(poly[j], factor);
    }
    poly = next;
  }
  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i++) {
    const coef = data[i] ^ rem[0];
    for (let j = 0; j < ecCount - 1; j++) rem[j] = rem[j + 1];
    rem[ecCount - 1] = 0;
    if (coef !== 0) {
      for (let j = 0; j < ecCount; j++) {
        rem[j] ^= qrGfMul(poly[j + 1], coef);
      }
    }
  }
  return rem;
}

function qrFormatBits(eccBits, maskId) {
  const data = (eccBits << 3) | maskId;
  let rem = data << 10;
  for (let i = 14; i >= 10; i--) {
    if ((rem >>> i) & 1) rem ^= 0x537 << (i - 10);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function qrMaskPred(maskId, r, c) {
  switch (maskId) {
    case 0: return ((r + c) & 1) === 0;
    case 1: return (r & 1) === 0;
    case 2: return (c % 3) === 0;
    case 3: return ((r + c) % 3) === 0;
    case 4: return (((r >> 1) + Math.floor(c / 3)) & 1) === 0;
    case 5: return ((r * c) % 2 + (r * c) % 3) === 0;
    case 6: return ((((r * c) % 2 + (r * c) % 3) & 1) === 0);
    default: return ((((r + c) % 2 + (r * c) % 3) & 1) === 0);
  }
}

function qrPenalty(mat, n) {
  let score = 0;
  let dark = 0;
  for (let r = 0; r < n; r++) {
    let runC = 1;
    let runR = 1;
    for (let c = 0; c < n; c++) {
      if (mat[r * n + c]) dark++;
      if (c > 0) {
        if (mat[r * n + c] === mat[r * n + c - 1]) {
          runC++;
          if (runC === 5) score += 3;
          else if (runC > 5) score += 1;
        } else {
          runC = 1;
        }
        if (mat[c * n + r] === mat[(c - 1) * n + r]) {
          runR++;
          if (runR === 5) score += 3;
          else if (runR > 5) score += 1;
        } else {
          runR = 1;
        }
      }
      if (r < n - 1 && c < n - 1) {
        const v = mat[r * n + c];
        if (v === mat[r * n + c + 1] && v === mat[(r + 1) * n + c] && v === mat[(r + 1) * n + c + 1]) {
          score += 3;
        }
      }
    }
  }
  const ratioDiff = Math.abs((dark * 100) / (n * n) - 50);
  score += Math.floor(ratioDiff / 5) * 10;
  return score;
}

/** 单 RS 块档位表（V1-M/V2-M 具 15% 纠错，V3-L~V5-L 覆盖最长 106 字节 URL） */
const QR_TIERS = [
  { ver: 1, data: 16, ec: 10, eccBits: 0 },   // 21×21, 1-M, <= 14B
  { ver: 2, data: 28, ec: 16, eccBits: 0 },   // 25×25, 2-M, <= 26B
  { ver: 3, data: 55, ec: 15, eccBits: 1 },   // 29×29, 3-L, <= 53B
  { ver: 4, data: 80, ec: 20, eccBits: 1 },   // 33×33, 4-L, <= 78B
  { ver: 5, data: 108, ec: 26, eccBits: 1 }   // 37×37, 5-L, <= 106B
];

export function encodeQrMatrix(text) {
  let bytes;
  const str = String(text || '/');
  if (typeof TextEncoder === 'function') {
    bytes = new TextEncoder().encode(str);
  } else {
    const arr = [];
    for (let i = 0; i < str.length; i++) arr.push(str.charCodeAt(i) & 0xff);
    bytes = new Uint8Array(arr);
  }
  if (bytes.length > 106) bytes = bytes.subarray(0, 106);

  let tier = QR_TIERS[QR_TIERS.length - 1];
  for (let i = 0; i < QR_TIERS.length; i++) {
    if (bytes.length <= QR_TIERS[i].data - 2) {
      tier = QR_TIERS[i];
      break;
    }
  }

  // 字节模式位流：0100 + 8-bit 长度 + payload + 0000 终止符 + 0xEC/0x11 填充
  const bits = [];
  function pushBits(val, len) {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  }
  pushBits(0b0100, 4);
  pushBits(bytes.length, 8);
  for (let i = 0; i < bytes.length; i++) pushBits(bytes[i], 8);
  const capBits = tier.data * 8;
  for (let i = 0; i < 4 && bits.length < capBits; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);
  const dataCW = new Uint8Array(tier.data);
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let k = 0; k < 8; k++) b = (b << 1) | bits[i + k];
    dataCW[i >> 3] = b;
  }
  let padIdx = 0;
  for (let i = bits.length >> 3; i < tier.data; i++) {
    dataCW[i] = (padIdx++ & 1) === 0 ? 0xec : 0x11;
  }

  const ecCW = qrRsCompute(dataCW, tier.ec);
  const allCW = new Uint8Array(tier.data + tier.ec);
  allCW.set(dataCW, 0);
  allCW.set(ecCW, tier.data);

  const n = 17 + 4 * tier.ver;
  const base = new Uint8Array(n * n);
  const fixed = new Uint8Array(n * n);

  function setFixed(r, c, v) {
    if (r < 0 || r >= n || c < 0 || c >= n) return;
    fixed[r * n + c] = 1;
    base[r * n + c] = v ? 1 : 0;
  }

  function placeFinder(r0, c0) {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const dark =
          dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6 &&
          (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
        setFixed(r0 + dr, c0 + dc, dark);
      }
    }
  }
  placeFinder(0, 0);
  placeFinder(0, n - 7);
  placeFinder(n - 7, 0);

  if (tier.ver >= 2) {
    const ac = n - 7;
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const d = Math.max(Math.abs(dr), Math.abs(dc));
        setFixed(ac + dr, ac + dc, d !== 1);
      }
    }
  }

  for (let i = 8; i < n - 8; i++) {
    if (!fixed[6 * n + i]) setFixed(6, i, (i & 1) === 0);
    if (!fixed[i * n + 6]) setFixed(i, 6, (i & 1) === 0);
  }

  // 预留格式信息区 + 固定暗模块 (4*ver+9, 8)
  for (let i = 0; i <= 8; i++) {
    if (!fixed[8 * n + i]) fixed[8 * n + i] = 1;
    if (!fixed[i * n + 8]) fixed[i * n + 8] = 1;
  }
  for (let i = n - 8; i < n; i++) {
    fixed[8 * n + i] = 1;
    if (i >= n - 7) fixed[i * n + 8] = 1;
  }
  setFixed(4 * tier.ver + 9, 8, 1);

  // 之字形填充数据与纠错位
  let bitIdx = 0;
  const totalBits = allCW.length * 8;
  let upward = true;
  for (let col = n - 1; col >= 1; col -= 2) {
    if (col === 6) col--;
    for (let step = 0; step < n; step++) {
      const r = upward ? (n - 1 - step) : step;
      for (let dc = 0; dc < 2; dc++) {
        const c = col - dc;
        if (fixed[r * n + c]) continue;
        const bit = bitIdx < totalBits ? ((allCW[bitIdx >> 3] >>> (7 - (bitIdx & 7))) & 1) : 0;
        base[r * n + c] = bit;
        bitIdx++;
      }
    }
    upward = !upward;
  }

  function applyFormat(mat, fmt) {
    const bit = function (i) { return (fmt >>> i) & 1; };
    for (let i = 0; i <= 5; i++) mat[8 * n + i] = bit(14 - i);
    mat[8 * n + 7] = bit(8);
    mat[8 * n + 8] = bit(7);
    mat[7 * n + 8] = bit(6);
    for (let i = 0; i <= 5; i++) mat[(5 - i) * n + 8] = bit(5 - i);
    for (let i = 0; i <= 6; i++) mat[(n - 1 - i) * n + 8] = bit(14 - i);
    for (let i = 0; i <= 7; i++) mat[8 * n + (n - 8 + i)] = bit(7 - i);
  }

  let bestMat = null;
  let bestScore = Infinity;
  for (let m = 0; m < 8; m++) {
    const cand = new Uint8Array(base);
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (!fixed[r * n + c] && qrMaskPred(m, r, c)) {
          cand[r * n + c] ^= 1;
        }
      }
    }
    applyFormat(cand, qrFormatBits(tier.eccBits, m));
    const sc = qrPenalty(cand, n);
    if (sc < bestScore) {
      bestScore = sc;
      bestMat = cand;
    }
  }

  return { size: n, data: bestMat };
}

/** ISO/IEC 18004 真·高对比可扫描雕刻二维码（亮钛银底板 + 深黑阳极氧化模块 + 标准静区） */
function drawEngravedQr(cCtx, rCtx, mCtx, x, y, size, qrContent) {
  roundRect(cCtx, x, y, size, size, 24);
  cCtx.fillStyle = NOIR_TOKENS.raise;
  cCtx.fill();
  cCtx.lineWidth = 2;
  cCtx.strokeStyle = NOIR_TOKENS.line;
  cCtx.stroke();

  roundRect(rCtx, x, y, size, size, 24);
  rCtx.fillStyle = NOIR_TOKENS.rRaise;
  rCtx.fill();
  roundRect(mCtx, x, y, size, size, 24);
  mCtx.fillStyle = NOIR_TOKENS.mRaise;
  mCtx.fill();

  // 金属亮银二维码铭牌底板（确保任意手机扫码器正对秒扫）
  const innerPad = 12;
  roundRect(cCtx, x + innerPad, y + innerPad, size - innerPad * 2, size - innerPad * 2, 14);
  cCtx.fillStyle = NOIR_TOKENS.qrPad;
  cCtx.fill();

  roundRect(rCtx, x + innerPad, y + innerPad, size - innerPad * 2, size - innerPad * 2, 14);
  rCtx.fillStyle = NOIR_TOKENS.rEngrave;
  rCtx.fill();
  roundRect(mCtx, x + innerPad, y + innerPad, size - innerPad * 2, size - innerPad * 2, 14);
  mCtx.fillStyle = NOIR_TOKENS.mEngrave;
  mCtx.fill();

  const qr = encodeQrMatrix(qrContent);
  const N = qr.size;
  const quiet = 2;
  const innerW = size - innerPad * 2;
  const cell = innerW / (N + quiet * 2);
  const originX = x + innerPad + quiet * cell;
  const originY = y + innerPad + quiet * cell;

  cCtx.fillStyle = NOIR_TOKENS.base;
  rCtx.fillStyle = NOIR_TOKENS.rBase;
  mCtx.fillStyle = NOIR_TOKENS.mBase;
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      if (!qr.data[r * N + c]) continue;
      const rx = originX + c * cell;
      const ry = originY + r * cell;
      const sz = cell + 0.35; // 微量重叠消除子像素缝隙
      cCtx.fillRect(rx, ry, sz, sz);
      rCtx.fillRect(rx, ry, sz, sz);
      mCtx.fillRect(rx, ry, sz, sz);
    }
  }
}

export function createNoirTextureSet(maxAniso) {
  const aniso = maxAniso || 8;

  const frontCanvas = createOffscreenOrCanvas(CTW, CTH);
  const frontRoughCanvas = createOffscreenOrCanvas(RW, RH);
  const frontMetalCanvas = createOffscreenOrCanvas(RW, RH);

  const frontMap = new THREE.CanvasTexture(frontCanvas);
  frontMap.colorSpace = THREE.SRGBColorSpace;
  frontMap.anisotropy = aniso;

  const frontRough = new THREE.CanvasTexture(frontRoughCanvas);
  frontRough.anisotropy = Math.min(4, aniso);

  const frontMetal = new THREE.CanvasTexture(frontMetalCanvas);
  frontMetal.anisotropy = Math.min(4, aniso);

  const backCanvas = createOffscreenOrCanvas(CTW, CTH);
  const backRoughCanvas = createOffscreenOrCanvas(RW, RH);
  const backMetalCanvas = createOffscreenOrCanvas(RW, RH);

  const backMap = new THREE.CanvasTexture(backCanvas);
  backMap.colorSpace = THREE.SRGBColorSpace;
  backMap.anisotropy = aniso;

  const backRough = new THREE.CanvasTexture(backRoughCanvas);
  backRough.anisotropy = Math.min(4, aniso);

  const backMetal = new THREE.CanvasTexture(backMetalCanvas);
  backMetal.anisotropy = Math.min(4, aniso);

  const hoverCanvas = createOffscreenOrCanvas(TILE_W + HOVER_PAD * 2, TILE_H + HOVER_PAD * 2);
  const hoverMap = new THREE.CanvasTexture(hoverCanvas);
  hoverMap.colorSpace = THREE.SRGBColorSpace;
  hoverMap.anisotropy = aniso;

  return {
    frontCanvas, frontRoughCanvas, frontMetalCanvas,
    frontMap, frontRough, frontMetal,
    backCanvas, backRoughCanvas, backMetalCanvas,
    backMap, backRough, backMetal,
    hoverCanvas, hoverMap
  };
}

/** 绘制墨钛正面：严格 5 个核心元素 + ~45% 留白 + 上 2/5 视觉重心 */
export function paintNoirFront(texSet, card, brandText, avatarBitmap) {
  const cCtx = texSet.frontCanvas.getContext('2d');
  const rCtx = texSet.frontRoughCanvas.getContext('2d');
  const mCtx = texSet.frontMetalCanvas.getContext('2d');

  paintBaseSurface(cCtx, rCtx, mCtx);

  const brand = ph(brandText, 'Blog');
  const serial = 'N°' + ph(card.serial, '0001');
  const name = ph(card.name, 'Author');
  const handle = ph(card.handle, '');
  const title = ph(card.title, '');
  const location = ph(card.location, '');

  // 1) 顶栏品牌 + 编号（位于腰圆挂孔下方）
  cCtx.textBaseline = 'alphabetic';
  rCtx.textBaseline = 'alphabetic';
  mCtx.textBaseline = 'alphabetic';

  const brandFont = '500 40px ' + FONT_SANS;
  const serialFont = '500 38px ' + FONT_MONO;

  cCtx.font = brandFont;
  cCtx.fillStyle = '#EDF1F7';
  drawSpacedText(cCtx, brand, PAD, 178, hasCJK(brand) ? 2 : 4.2, 'left');

  cCtx.font = serialFont;
  cCtx.fillStyle = '#C4CCD8';
  drawSpacedText(cCtx, serial, TW - PAD, 178, 4.5, 'right');

  // 2) 圆形头像（20% 卡宽，压暗 10%，4px 黑色内圈 + 抛光银外圈 + 唯一博客蓝小点）
  const cx = TW / 2;
  const cy = 416;
  const ar = 102;

  // 外抛光银环
  cCtx.save();
  cCtx.beginPath(); cCtx.arc(cx, cy, ar + 8, 0, Math.PI * 2);
  cCtx.fillStyle = NOIR_TOKENS.base;
  cCtx.fill();
  cCtx.lineWidth = 3;
  cCtx.strokeStyle = NOIR_TOKENS.chamfer;
  cCtx.stroke();
  cCtx.restore();

  rCtx.save();
  rCtx.beginPath(); rCtx.arc(cx, cy, ar + 8, 0, Math.PI * 2);
  rCtx.lineWidth = 4; rCtx.strokeStyle = NOIR_TOKENS.rSilver; rCtx.stroke();
  rCtx.restore();

  mCtx.save();
  mCtx.beginPath(); mCtx.arc(cx, cy, ar + 8, 0, Math.PI * 2);
  mCtx.lineWidth = 4; mCtx.strokeStyle = NOIR_TOKENS.mSilver; mCtx.stroke();
  mCtx.restore();

  // 头像照片非金属区域
  if (avatarBitmap) {
    try {
      drawAvatarImage(cCtx, avatarBitmap, cx, cy, ar);
    } catch (e) {
      drawAvatarFallback(cCtx, cx, cy, ar);
    }
  } else {
    drawAvatarFallback(cCtx, cx, cy, ar);
  }

  rCtx.save();
  rCtx.beginPath(); rCtx.arc(cx, cy, ar, 0, Math.PI * 2);
  rCtx.fillStyle = NOIR_TOKENS.rAvatar; rCtx.fill();
  rCtx.restore();

  mCtx.save();
  mCtx.beginPath(); mCtx.arc(cx, cy, ar, 0, Math.PI * 2);
  mCtx.fillStyle = NOIR_TOKENS.mAvatar; mCtx.fill();
  mCtx.restore();

  // 全卡唯一点缀色：博客蓝在线状态点
  const dotX = cx + (ar + 2) * 0.72;
  const dotY = cy + (ar + 2) * 0.72;
  cCtx.save();
  cCtx.beginPath(); cCtx.arc(dotX, dotY, 17, 0, Math.PI * 2);
  cCtx.fillStyle = NOIR_TOKENS.base; cCtx.fill();
  cCtx.beginPath(); cCtx.arc(dotX, dotY, 11.5, 0, Math.PI * 2);
  cCtx.fillStyle = NOIR_TOKENS.accent; cCtx.fill();
  cCtx.restore();

  // 3) 超大雕刻名字（视觉中心，保留 PBR 雕刻高光；长英文名自动等比缩放防越界）
  const maxNameW = TW - PAD * 2;
  let nameSize = 142;
  const trackRatio = hasCJK(name) ? 0.02 : 0.05;
  let nameTrack = nameSize * trackRatio;
  let nameFont = '700 ' + nameSize + 'px ' + FONT_DISPLAY;
  cCtx.font = nameFont;
  const rawNameW = measureSpacedText(cCtx, name, nameTrack);
  if (rawNameW > maxNameW && rawNameW > 0) {
    nameSize = Math.max(64, Math.floor(nameSize * (maxNameW / rawNameW)));
    nameTrack = nameSize * trackRatio;
    nameFont = '700 ' + nameSize + 'px ' + FONT_DISPLAY;
  }

  cCtx.font = nameFont;
  cCtx.fillStyle = '#F5F6F8';
  drawSpacedText(cCtx, name, cx, 668, nameTrack, 'center');

  rCtx.font = nameFont; rCtx.fillStyle = NOIR_TOKENS.rName;
  drawSpacedText(rCtx, name, cx, 668, nameTrack, 'center');
  mCtx.font = nameFont; mCtx.fillStyle = NOIR_TOKENS.mName;
  drawSpacedText(mCtx, name, cx, 668, nameTrack, 'center');

  // 4) Handle（仅颜色贴图直绘，清晰中等字重与高对比度）
  const handleFont = (hasCJK(handle) ? '500 48px ' + FONT_SANS : '500 48px ' + FONT_MONO);
  cCtx.font = handleFont;
  cCtx.textAlign = 'center';
  cCtx.fillStyle = '#D4DAE4';
  cCtx.fillText(handle, cx, 748);

  // 5) 细分隔线 + 一句话头衔 + 微雕技术标签胶囊组
  const divW = 540;
  cCtx.fillStyle = NOIR_TOKENS.line;
  cCtx.fillRect(cx - divW / 2, 868, divW, 2.5);
  rCtx.fillStyle = NOIR_TOKENS.rLine;
  rCtx.fillRect(cx - divW / 2, 868, divW, 2.5);
  mCtx.fillStyle = NOIR_TOKENS.mLine;
  mCtx.fillRect(cx - divW / 2, 868, divW, 2.5);

  const maxTitleW = TW - PAD * 2;
  let titleSize = 46;
  let titleFont = '500 ' + titleSize + 'px ' + FONT_SANS;
  cCtx.font = titleFont;
  const rawTitleW = cCtx.measureText(title).width;
  if (rawTitleW > maxTitleW && rawTitleW > 0) {
    titleSize = Math.max(34, Math.floor(titleSize * (maxTitleW / rawTitleW)));
    titleFont = '500 ' + titleSize + 'px ' + FONT_SANS;
    cCtx.font = titleFont;
  }
  cCtx.textAlign = 'center';
  cCtx.fillStyle = '#E8EDF5';
  cCtx.fillText(title, cx, 944);

  const rawTags = Array.isArray(card.tags) && card.tags.length
    ? card.tags.slice(0, 4).map(function (t) { return String(t || '').trim(); }).filter(Boolean)
    : ['Hexo', '前端', '液态玻璃', '写作'];
  if (rawTags.length) {
    const maxTagRowW = TW - PAD * 2;
    let tagFontSize = 34;
    let pillPadX = 26;
    let pillGap = 16;
    let tagFont = '500 ' + tagFontSize + 'px ' + FONT_SANS;
    cCtx.font = tagFont;
    let pillWidths = rawTags.map(function (t) { return Math.ceil(cCtx.measureText(t).width) + pillPadX * 2; });
    let rowW = pillWidths.reduce(function (a, b) { return a + b; }, 0) + pillGap * (rawTags.length - 1);
    if (rowW > maxTagRowW && rowW > 0) {
      const k = maxTagRowW / rowW;
      tagFontSize = Math.max(26, Math.floor(tagFontSize * k));
      pillPadX = Math.max(16, Math.floor(pillPadX * k));
      pillGap = Math.max(10, Math.floor(pillGap * k));
      tagFont = '500 ' + tagFontSize + 'px ' + FONT_SANS;
      cCtx.font = tagFont;
      pillWidths = rawTags.map(function (t) { return Math.ceil(cCtx.measureText(t).width) + pillPadX * 2; });
      rowW = pillWidths.reduce(function (a, b) { return a + b; }, 0) + pillGap * (rawTags.length - 1);
    }
    const pillH = 60;
    let px = cx - rowW / 2;
    const py = 1012;

    for (let i = 0; i < rawTags.length; i++) {
      const pw = pillWidths[i];
      roundRect(cCtx, px, py, pw, pillH, 30);
      cCtx.fillStyle = 'rgba(255, 255, 255, 0.048)';
      cCtx.fill();
      cCtx.lineWidth = 2;
      cCtx.strokeStyle = 'rgba(220, 224, 231, 0.26)';
      cCtx.stroke();

      roundRect(rCtx, px, py, pw, pillH, 30);
      rCtx.fillStyle = NOIR_TOKENS.rRaise;
      rCtx.fill();
      rCtx.lineWidth = 2.2;
      rCtx.strokeStyle = NOIR_TOKENS.rLine;
      rCtx.stroke();

      roundRect(mCtx, px, py, pw, pillH, 30);
      mCtx.fillStyle = NOIR_TOKENS.mRaise;
      mCtx.fill();
      mCtx.lineWidth = 2.2;
      mCtx.strokeStyle = NOIR_TOKENS.mLine;
      mCtx.stroke();

      cCtx.font = tagFont;
      cCtx.textAlign = 'center';
      cCtx.textBaseline = 'middle';
      cCtx.fillStyle = '#E2E8F2';
      cCtx.fillText(rawTags[i], px + pw / 2, py + pillH / 2 + 1);
      px += pw + pillGap;
    }
    cCtx.textBaseline = 'alphabetic';
  }

  // 6) 精密游标微刻度标尺 + 经纬度/材质微码
  const coords = ph(card.coords, 'TI-NOIR');
  const specCode = 'TI-6AL-4V · SPEC';
  cCtx.font = '500 30px ' + FONT_MONO;
  cCtx.fillStyle = '#A8B1C0';
  drawSpacedText(cCtx, coords, PAD, 1392, 1.5, 'left');
  cCtx.fillStyle = '#929BA9';
  drawSpacedText(cCtx, specCode, TW - PAD, 1392, 1.5, 'right');

  const ruleY = 1422;
  const ruleW = TW - PAD * 2;
  cCtx.fillStyle = 'rgba(255, 255, 255, 0.11)';
  cCtx.fillRect(PAD, ruleY, ruleW, 1.8);
  rCtx.fillStyle = NOIR_TOKENS.rLine;
  rCtx.fillRect(PAD, ruleY, ruleW, 2);
  mCtx.fillStyle = NOIR_TOKENS.mLine;
  mCtx.fillRect(PAD, ruleY, ruleW, 2);

  const ticks = 24;
  for (let i = 0; i <= ticks; i++) {
    const tx0 = PAD + (ruleW * i) / ticks;
    const major = i % 6 === 0;
    const th0 = major ? 10 : 5;
    cCtx.fillStyle = major ? 'rgba(220, 224, 231, 0.36)' : 'rgba(220, 224, 231, 0.16)';
    cCtx.fillRect(tx0 - 0.8, ruleY - th0, 1.6, th0);
    if (major) {
      rCtx.fillRect(tx0 - 1, ruleY - th0, 2, th0);
      mCtx.fillRect(tx0 - 1, ruleY - th0, 2, th0);
    }
  }

  // 底栏：城市/建站时间（右侧留出 3D 全息棱镜菱形徽章安全区，过长自动等比缩字）
  if (location) {
    const maxLocW = 720 - PAD;
    let locSize = 40;
    cCtx.font = '500 ' + locSize + 'px ' + FONT_SANS;
    const rawLocW = measureSpacedText(cCtx, location, 1.4);
    if (rawLocW > maxLocW && rawLocW > 0) {
      locSize = Math.max(26, Math.floor(locSize * (maxLocW / rawLocW)));
      cCtx.font = '500 ' + locSize + 'px ' + FONT_SANS;
    }
    cCtx.textAlign = 'left';
    cCtx.fillStyle = '#D6DCE6';
    drawSpacedText(cCtx, location, PAD, 1524, 1.4, 'left');
  }

  texSet.frontMap.needsUpdate = true;
  texSet.frontRough.needsUpdate = true;
  texSet.frontMetal.needsUpdate = true;
}

/** 绘制墨钛背面：2×3 单色雕刻图标网格（含第 6 格博客首页）+ 简介 + 邮箱 + 可扫雕刻二维码 */
export function paintNoirBack(texSet, card, platforms, brandText, strapText) {
  const cCtx = texSet.backCanvas.getContext('2d');
  const rCtx = texSet.backRoughCanvas.getContext('2d');
  const mCtx = texSet.backMetalCanvas.getContext('2d');

  paintBaseSurface(cCtx, rCtx, mCtx);

  const brand = ph(brandText, 'Blog');
  const mark = ph(strapText, 'WOODENPIGER').toUpperCase();
  const serial = 'N°' + ph(card.serial, '0001');
  const bio = ph(card.bio, '');
  const email = ph(card.email, '');
  const backNote = ph(card.back_note, '点击空白处翻回正面');

  cCtx.textBaseline = 'alphabetic';
  rCtx.textBaseline = 'alphabetic';
  mCtx.textBaseline = 'alphabetic';

  // 顶栏 CONNECT（仅绘制颜色贴图，清晰中等字重与高对比度）
  const headFont = '600 36px ' + FONT_MONO;
  cCtx.font = headFont;
  cCtx.fillStyle = '#EFF3F9';
  drawSpacedText(cCtx, 'CONNECT', PAD, 178, 5.5, 'left');

  cCtx.font = '500 48px ' + FONT_SANS;
  cCtx.textAlign = 'left';
  cCtx.fillStyle = '#E4EAF3';
  cCtx.fillText(ph(card.back_title, '在这些地方找到我'), PAD, 250);

  // 2 行 × 3 列单色雕刻图标网格（6 格饱满对称）
  const COLS = 3;
  const GAP = 24;
  const TOP = 310;
  const rects = {};

  platforms.slice(0, 6).forEach(function (p, i) {
    const col = i % COLS;
    const row = Math.floor(i / COLS);
    const x = PAD + col * (TILE_W + GAP);
    const y = TOP + row * (TILE_H + GAP);
    const hasUrl = !!(p.url && String(p.url).trim());
    const pHandle = (p.handle || '').toString().trim();
    rects[p.key] = { x, y, w: TILE_W, h: TILE_H, hasUrl, name: p.name || p.key, handle: pHandle };

    // 抬升底座（已配置项外框略提亮并附右上角常驻 ↗ 雕刻微标）
    roundRect(cCtx, x, y, TILE_W, TILE_H, 28);
    cCtx.fillStyle = NOIR_TOKENS.raise;
    cCtx.fill();
    cCtx.lineWidth = 2;
    cCtx.strokeStyle = hasUrl ? 'rgba(220, 224, 231, 0.24)' : NOIR_TOKENS.line;
    cCtx.stroke();

    roundRect(rCtx, x, y, TILE_W, TILE_H, 28);
    rCtx.fillStyle = NOIR_TOKENS.rRaise;
    rCtx.fill();
    roundRect(mCtx, x, y, TILE_W, TILE_H, 28);
    mCtx.fillStyle = NOIR_TOKENS.mRaise;
    mCtx.fill();

    if (hasUrl) {
      const mx = x + TILE_W - 28;
      const my = y + 28;
      cCtx.save();
      cCtx.strokeStyle = '#AEB6C4';
      cCtx.lineWidth = 2.4;
      cCtx.lineCap = 'round';
      cCtx.lineJoin = 'round';
      cCtx.beginPath();
      cCtx.moveTo(mx - 6, my - 6); cCtx.lineTo(mx + 6, my - 6);
      cCtx.moveTo(mx + 6, my - 6); cCtx.lineTo(mx + 6, my + 6);
      cCtx.moveTo(mx + 6, my - 6); cCtx.lineTo(mx - 7, my + 7);
      cCtx.stroke();
      cCtx.restore();
    }

    // 单色雕刻图标（无品牌彩底）
    const iconColor = (hasUrl || pHandle) ? NOIR_TOKENS.engrave : NOIR_TOKENS.dimIcon;
    const hasSubLine = !hasUrl;
    const icx = x + TILE_W / 2;
    const icy = y + (hasSubLine ? 84 : 96);
    drawLogo(cCtx, p.path, icx, icy, 66, iconColor, p.key === 'bilibili');
    drawLogo(rCtx, p.path, icx, icy, 66, (hasUrl || pHandle) ? NOIR_TOKENS.rEngrave : NOIR_TOKENS.rDim, p.key === 'bilibili');
    drawLogo(mCtx, p.path, icx, icy, 66, (hasUrl || pHandle) ? NOIR_TOKENS.mEngrave : NOIR_TOKENS.mDim, p.key === 'bilibili');

    // 平台名（提高字号与对比度，在 2× 整数分辨率下保持边缘锐利）
    const pLabel = p.name || p.key;
    cCtx.textAlign = 'center';
    if (hasUrl || pHandle) {
      cCtx.font = hasCJK(pLabel) ? ('500 38px ' + FONT_SANS) : ('600 37px ' + FONT_DISPLAY);
      cCtx.fillStyle = '#F5F7FB';
    } else {
      cCtx.font = '500 36px ' + FONT_SANS;
      cCtx.fillStyle = '#B0B8C6';
    }
    cCtx.fillText(pLabel, icx, y + (hasSubLine ? 164 : 184));

    if (hasSubLine) {
      const subText = pHandle || '待配置';
      let subSize = pHandle ? 26 : 30;
      cCtx.font = (pHandle ? '500 ' + subSize + 'px ' + FONT_MONO : '500 ' + subSize + 'px ' + FONT_SANS);
      const maxSubW = TILE_W - 28;
      const subW = cCtx.measureText(subText).width;
      if (subW > maxSubW && subW > 0) {
        subSize = Math.max(18, Math.floor(subSize * (maxSubW / subW)));
        cCtx.font = (pHandle ? '500 ' + subSize + 'px ' + FONT_MONO : '500 ' + subSize + 'px ' + FONT_SANS);
      }
      cCtx.fillStyle = pHandle ? '#B6BFCE' : '#9098A6';
      cCtx.fillText(subText, icx, y + 206);
    }
  });

  // 简介 + 可点击一键复制雕刻邮箱槽（邮箱留空时不捏造假邮箱）
  cCtx.fillStyle = NOIR_TOKENS.line;
  cCtx.fillRect(PAD, 838, TW - PAD * 2, 2);

  if (bio) {
    cCtx.textAlign = 'left';
    cCtx.font = '500 39px ' + FONT_SANS;
    cCtx.fillStyle = '#DFE5EE';
    wrapText(cCtx, bio, PAD, 906, TW - PAD * 2, 58, email ? 2 : 3);
  }

  let emailBox = null;
  if (email) {
    emailBox = { x: PAD, y: 1032, w: TW - PAD * 2, h: 82, email };
    roundRect(cCtx, emailBox.x, emailBox.y, emailBox.w, emailBox.h, 22);
    cCtx.fillStyle = 'rgba(255, 255, 255, 0.045)';
    cCtx.fill();
    cCtx.lineWidth = 2;
    cCtx.strokeStyle = 'rgba(220, 224, 231, 0.24)';
    cCtx.stroke();

    roundRect(rCtx, emailBox.x, emailBox.y, emailBox.w, emailBox.h, 22);
    rCtx.fillStyle = NOIR_TOKENS.rRaise;
    rCtx.fill();
    rCtx.lineWidth = 2.2;
    rCtx.strokeStyle = NOIR_TOKENS.rLine;
    rCtx.stroke();

    roundRect(mCtx, emailBox.x, emailBox.y, emailBox.w, emailBox.h, 22);
    mCtx.fillStyle = NOIR_TOKENS.mRaise;
    mCtx.fill();
    mCtx.lineWidth = 2.2;
    mCtx.strokeStyle = NOIR_TOKENS.mLine;
    mCtx.stroke();

    // 右侧复制微图标 + 文案提示
    const copyTextX = emailBox.x + emailBox.w - 26;
    cCtx.font = '500 30px ' + FONT_SANS;
    cCtx.textAlign = 'right';
    cCtx.fillStyle = '#B8C0CE';
    cCtx.fillText('点击复制', copyTextX, emailBox.y + 52);
    const copyW = cCtx.measureText('点击复制').width;
    const icX = copyTextX - copyW - 28;
    const icY = emailBox.y + 41;
    cCtx.save();
    cCtx.strokeStyle = '#C0C8D6';
    cCtx.lineWidth = 2.4;
    roundRect(cCtx, icX - 9, icY - 7, 15, 16, 3.5);
    cCtx.stroke();
    cCtx.beginPath();
    cCtx.moveTo(icX - 13, icY + 4);
    cCtx.lineTo(icX - 13, icY - 10);
    cCtx.lineTo(icX + 1, icY - 10);
    cCtx.stroke();
    cCtx.restore();

    // 邮箱自适应缩字，避免长邮箱覆盖右侧「点击复制」
    const maxEmailW = Math.max(200, (icX - 24) - (emailBox.x + 26));
    let emailSize = 40;
    cCtx.font = '500 ' + emailSize + 'px ' + FONT_MONO;
    const rawEmailW = cCtx.measureText(email).width;
    if (rawEmailW > maxEmailW && rawEmailW > 0) {
      emailSize = Math.max(24, Math.floor(emailSize * (maxEmailW / rawEmailW)));
      cCtx.font = '500 ' + emailSize + 'px ' + FONT_MONO;
    }
    cCtx.textAlign = 'left';
    cCtx.fillStyle = '#F5F8FC';
    cCtx.fillText(email, emailBox.x + 26, emailBox.y + 55, maxEmailW);
  }

  // 底栏：ISO/IEC 18004 真可扫描雕刻二维码 + 品牌提示
  cCtx.fillStyle = NOIR_TOKENS.line;
  cCtx.fillRect(PAD, 1170, TW - PAD * 2, 2);

  drawEngravedQr(cCtx, rCtx, mCtx, PAD, 1226, 232, ph(card.qr, '/'));

  const tx = PAD + 276;
  const maxFooterTextW = TW - PAD - tx;
  cCtx.textAlign = 'left';
  let brandSize = 46;
  cCtx.font = '500 ' + brandSize + 'px ' + FONT_SANS;
  const rawBrandW = cCtx.measureText(brand).width;
  if (rawBrandW > maxFooterTextW && rawBrandW > 0) {
    brandSize = Math.max(28, Math.floor(brandSize * (maxFooterTextW / rawBrandW)));
    cCtx.font = '500 ' + brandSize + 'px ' + FONT_SANS;
  }
  cCtx.fillStyle = '#F5F7FB';
  cCtx.fillText(brand, tx, 1304, maxFooterTextW);

  let noteSize = 34;
  cCtx.font = '500 ' + noteSize + 'px ' + FONT_SANS;
  const rawNoteW = cCtx.measureText(backNote).width;
  if (rawNoteW > maxFooterTextW && rawNoteW > 0) {
    noteSize = Math.max(22, Math.floor(noteSize * (maxFooterTextW / rawNoteW)));
    cCtx.font = '500 ' + noteSize + 'px ' + FONT_SANS;
  }
  cCtx.fillStyle = '#CAD2DF';
  cCtx.fillText(backNote, tx, 1366, maxFooterTextW);

  cCtx.font = '500 32px ' + FONT_MONO;
  cCtx.fillStyle = '#AEB6C5';
  drawSpacedText(cCtx, serial + ' · ' + mark, tx, 1448, 1.8, 'left');

  // 悬停高亮贴片：全分辨率 1.0× 细银框 + 轻微抬亮 + 右上角 ↗
  const hwTotal = TILE_W + HOVER_PAD * 2;
  const hhTotal = TILE_H + HOVER_PAD * 2;
  const hCanvas = texSet.hoverCanvas;
  if (hCanvas.width !== hwTotal || hCanvas.height !== hhTotal) {
    hCanvas.width = hwTotal;
    hCanvas.height = hhTotal;
  }
  const hctx = hCanvas.getContext('2d');
  hctx.setTransform(1, 0, 0, 1, 0, 0);
  hctx.clearRect(0, 0, hwTotal, hhTotal);

  roundRect(hctx, HOVER_PAD, HOVER_PAD, TILE_W, TILE_H, 28);
  hctx.fillStyle = 'rgba(255, 255, 255, 0.055)';
  hctx.fill();
  hctx.lineWidth = 4;
  hctx.strokeStyle = NOIR_TOKENS.chamfer;
  hctx.stroke();

  // 右上角细斜箭头
  const ax = HOVER_PAD + TILE_W - 32;
  const ay = HOVER_PAD + 32;
  hctx.strokeStyle = NOIR_TOKENS.engraveHi;
  hctx.lineWidth = 4;
  hctx.lineCap = 'round';
  hctx.lineJoin = 'round';
  hctx.beginPath();
  hctx.moveTo(ax - 8, ay - 8); hctx.lineTo(ax + 8, ay - 8);
  hctx.moveTo(ax + 8, ay - 8); hctx.lineTo(ax + 8, ay + 8);
  hctx.moveTo(ax + 8, ay - 8); hctx.lineTo(ax - 9, ay + 9);
  hctx.stroke();

  texSet.backMap.needsUpdate = true;
  texSet.backRough.needsUpdate = true;
  texSet.backMetal.needsUpdate = true;
  texSet.hoverMap.needsUpdate = true;

  return { width: hwTotal, height: hhTotal, rects, emailRect: emailBox };
}

export function hitBadge(rects, uv) {
  if (!rects || !uv) return null;
  const px = uv.x * TW;
  const py = (1 - uv.y) * TH;
  for (const key in rects) {
    const r = rects[key];
    if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) {
      return { key, hasUrl: r.hasUrl, name: r.name, handle: r.handle || '' };
    }
  }
  return null;
}

export function hitEmail(emailRect, uv) {
  if (!emailRect || !uv) return null;
  const px = uv.x * TW;
  const py = (1 - uv.y) * TH;
  if (px >= emailRect.x && px <= emailRect.x + emailRect.w && py >= emailRect.y && py <= emailRect.y + emailRect.h) {
    return emailRect.email;
  }
  return null;
}

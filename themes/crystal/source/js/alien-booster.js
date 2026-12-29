/*!
 * Crystal · alien-booster.js  (v3 · 电影级 HDR Bloom + 体积等离子体卡冈图雅黑洞 + 3D 星辰粒子 + 底部 3D 好评轮盘)
 * 零外部依赖：
 *   1. 原生 WebGL 4-Pass 渲染管线：
 *      - Pass 1：史瓦西测地线光线弯曲 + 3D 无缝体积等离子体吸积盘 + 真实星等银河星空（软 HDR 编码进离屏 FBO）
 *      - Pass 2：1/4 分辨率亮部提取 + 水平 9-tap 高斯 Bloom 模糊
 *      - Pass 3：1/4 分辨率垂直 9-tap 高斯 Bloom 模糊
 *      - Pass 4：HDR 物理泛光合成 + 微光学镜头横晕 + ACES 电影级胶片色调映射 + 抗断层微噪点
 *   2. 同管线 3D 穿梭星辰微粒（gl.POINTS）
 *   3. 网页最底部 3D 星轨环绕好评轮盘（自动播放 / 拖拽惯性吸附 / 点击居中与原生 <dialog closedby="any"> 灯箱）
 */
(function () {
  'use strict';

  var canvas = document.getElementById('cosmos-canvas');
  var heroEl = document.getElementById('space-hero');
  var telemetryEl = document.getElementById('space-telemetry');
  var reduceMotion = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  var isLite = document.documentElement.getAttribute('data-perf') === 'lite';
  var isCoarse = !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);

  var diag = window.__abDiag = {
    renderer: 'none',
    frameCount: 0,
    running: false,
    paused: reduceMotion || isLite,
    renderScale: 1,
    width: 0,
    height: 0,
    bloomActive: false,
    wheelIndex: 0,
    wheelTotal: 11,
    wheelAutoplay: !reduceMotion
  };

  /* ------------------------------------------------------------------
   * 轻量 Toast 反馈
   * ------------------------------------------------------------------ */
  var toastTimer = 0;
  function showToast(msg) {
    var toast = document.getElementById('crystal-toast');
    if (!toast || !msg) return;
    var textEl = toast.querySelector('.toast__text');
    if (textEl) textEl.textContent = msg;
    toast.classList.add('is-shown');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toast.classList.remove('is-shown');
    }, 2200);
  }

  /* ------------------------------------------------------------------
   * 1. 原生 WebGL 4-Pass HDR Bloom 电影级卡冈图雅黑洞引擎
   * ------------------------------------------------------------------ */
  var VS_QUAD = [
    'attribute vec2 aPos;',
    'varying vec2 vUv;',
    'void main() {',
    '  vUv = aPos * 0.5 + 0.5;',
    '  gl_Position = vec4(aPos, 0.0, 1.0);',
    '}'
  ].join('\n');

  /* Pass 1: 广义相对论体积黑洞 + 真实银河星空，输出软 HDR 编码（color / (1 + color/HDR_MAX)） */
  var FS_BLACKHOLE_HDR = [
    'precision highp float;',
    'uniform vec2 uRes;',
    'uniform float uTime;',
    'uniform vec2 uOffset;',
    'uniform float uYaw;',
    'uniform float uPitch;',
    'uniform float uDist;',
    'uniform float uSurge;',
    'uniform float uScrollDim;',
    '',
    'float hash21(vec2 p) {',
    '  p = fract(p * vec2(123.34, 456.21));',
    '  p += dot(p, p + 45.32);',
    '  return fract(p.x * p.y);',
    '}',
    '',
    'float hash31(vec3 p) {',
    '  p = fract(p * 0.1031);',
    '  p += dot(p, p.yzx + 33.33);',
    '  return fract((p.x + p.y) * p.z);',
    '}',
    '',
    'vec3 hash33(vec3 p) {',
    '  p = fract(p * vec3(0.1031, 0.1030, 0.0973));',
    '  p += dot(p, p.yxz + 33.33);',
    '  return fract((p.xxy + p.yxx) * p.zyx);',
    '}',
    '',
    'float noise3(vec3 p) {',
    '  vec3 i = floor(p);',
    '  vec3 f = fract(p);',
    '  f = f * f * (3.0 - 2.0 * f);',
    '  float n000 = hash31(i);',
    '  float n100 = hash31(i + vec3(1.0, 0.0, 0.0));',
    '  float n010 = hash31(i + vec3(0.0, 1.0, 0.0));',
    '  float n110 = hash31(i + vec3(1.0, 1.0, 0.0));',
    '  float n001 = hash31(i + vec3(0.0, 0.0, 1.0));',
    '  float n101 = hash31(i + vec3(1.0, 0.0, 1.0));',
    '  float n011 = hash31(i + vec3(0.0, 1.0, 1.0));',
    '  float n111 = hash31(i + vec3(1.0, 1.0, 1.0));',
    '  float nx00 = mix(n000, n100, f.x);',
    '  float nx10 = mix(n010, n110, f.x);',
    '  float nx01 = mix(n001, n101, f.x);',
    '  float nx11 = mix(n011, n111, f.x);',
    '  return mix(mix(nx00, nx10, f.y), mix(nx01, nx11, f.y), f.z);',
    '}',
    '',
    'float fbm3(vec3 p) {',
    '  float v = 0.0;',
    '  float a = 0.54;',
    '  for (int i = 0; i < 4; i++) {',
    '    v += a * noise3(p);',
    '    p = p * 2.04 + vec3(13.7, -9.2, 21.4);',
    '    a *= 0.49;',
    '  }',
    '  return v;',
    '}',
    '',
    '/* 电影级《星际穿越》原片黑体辐射色谱（深褐尘烬 -> 克制暖琥珀 -> 高级淡香槟金 -> 冰润白金） */',
    'vec3 blackbody(float t) {',
    '  vec3 c0 = vec3(0.14, 0.032, 0.012);',
    '  vec3 c1 = vec3(0.62, 0.25, 0.075);',
    '  vec3 c2 = vec3(0.96, 0.68, 0.38);',
    '  vec3 c3 = vec3(1.00, 0.92, 0.80);',
    '  vec3 c4 = vec3(0.94, 0.97, 1.00);',
    '  vec3 col = mix(c0, c1, smoothstep(0.0, 0.36, t));',
    '  col = mix(col, c2, smoothstep(0.32, 0.78, t));',
    '  col = mix(col, c3, smoothstep(0.74, 1.24, t));',
    '  col = mix(col, c4, smoothstep(1.22, 1.88, t));',
    '  return col;',
    '}',
    '',
    '/* 针尖恒星层（真实星等分布 + 赫罗图色温，细腻克制绝不杂乱） */',
    'vec3 starLayer(vec3 dir, float scale, float density, float gain) {',
    '  vec3 p = dir * scale;',
    '  vec3 id = floor(p);',
    '  vec3 f = fract(p) - 0.5;',
    '  vec3 rnd = hash33(id);',
    '  if (rnd.x < density) return vec3(0.0);',
    '  vec3 jitter = (rnd - 0.5) * 0.76;',
    '  float d = length(f - jitter);',
    '  float mag = pow(fract(rnd.y * 23.17), 3.6);',
    '  float radius = mix(0.024, 0.072, mag);',
    '  float core = smoothstep(radius, 0.0, d);',
    '  float halo = exp(-d * mix(28.0, 11.0, mag)) * (0.20 + 0.62 * mag);',
    '  float star = core * core * 1.55 + halo * 0.36;',
    '  float twinkle = 0.88 + 0.12 * sin(uTime * (0.9 + rnd.z * 2.1) + rnd.y * 62.8);',
    '  vec3 tint = mix(vec3(0.72, 0.84, 1.0), vec3(1.0, 0.85, 0.66), rnd.z);',
    '  tint = mix(tint, vec3(1.0, 0.99, 0.97), 0.45);',
    '  return tint * star * (0.26 + 1.95 * mag) * gain * twinkle;',
    '}',
    '',
    '/* 真实深邃宇宙天球：深墨真空 + 克制银蓝银河暗云尘带 + 多星等繁星 */',
    'vec3 sampleDeepSpace(vec3 dir) {',
    '  vec3 gDir = normalize(vec3(',
    '    dir.x * 0.82 - dir.y * 0.57,',
    '    dir.x * 0.57 + dir.y * 0.82,',
    '    dir.z',
    '  ));',
    '  float band = exp(-abs(gDir.y + 0.06) * 5.2);',
    '  float cloud1 = noise3(gDir * 3.6 + vec3(1.4, -0.7, 2.1));',
    '  float cloud2 = noise3(gDir * 8.2 + vec3(-3.1, 2.4, 0.8));',
    '  float dustRift = smoothstep(0.28, 0.66, noise3(gDir * 6.5 + vec3(0.0, 4.1, -1.2)));',
    '  float mw = band * (0.32 + 0.68 * cloud1) * (0.40 + 0.60 * cloud2);',
    '  mw *= (1.0 - 0.74 * dustRift * exp(-abs(gDir.y + 0.06) * 14.0));',
    '  vec3 nebula = mix(vec3(0.045, 0.078, 0.155), vec3(0.15, 0.11, 0.095), cloud1 * 0.42) * mw * 0.72;',
    '  vec3 baseVoid = vec3(0.0018, 0.0028, 0.0062);',
    '  vec3 stars = vec3(0.0);',
    '  stars += starLayer(dir, 56.0, 0.82, 1.30);',
    '  stars += starLayer(dir, 118.0, 0.74, 0.88);',
    '  stars += starLayer(dir, 225.0, 0.68, 0.54) * (0.50 + 1.50 * band);',
    '  return baseVoid + nebula + stars;',
    '}',
    '',
    '/* 3D 连续无缝体积等离子体涡流吸积盘（零条带、零接缝、柔和外缘融进深空） */',
    'vec4 sampleVolumetricDisk(vec3 p, vec3 rayDir, float r) {',
    '  float halfH = 0.042 + 0.055 * smoothstep(2.0, 9.5, r);',
    '  float vert = exp(-pow(p.y / halfH, 2.0));',
    '  if (vert < 0.003) return vec4(0.0);',
    '',
    '  // 柔和向深空消散的径向包络，彻底告别生硬截断边界',
    '  float inner = smoothstep(1.86, 2.65, r);',
    '  float outer = exp(-pow(max(r - 2.6, 0.0) / 3.85, 1.48));',
    '  float env = inner * outer * vert;',
    '  if (env < 0.002) return vec4(0.0);',
    '',
    '  // 开普勒差动剪切旋涡（3D 笛卡尔平滑旋转，无任何接缝）',
    '  float twist = 4.6 / pow(max(r, 1.2), 0.60) + uTime * (0.28 + uSurge * 0.36) * pow(3.0 / max(r, 1.5), 0.70);',
    '  float cs = cos(twist), sn = sin(twist);',
    '  vec2 sp = vec2(p.x * cs - p.z * sn, p.x * sn + p.z * cs);',
    '',
    '  float warp = fbm3(vec3(sp * 0.28, p.y * 1.4 + uTime * 0.05));',
    '  float gasA = fbm3(vec3(sp * 0.62 + vec2(warp * 1.8, -warp * 1.4), p.y * 2.0));',
    '  float gasB = noise3(vec3(sp * 1.45 + vec2(-warp * 2.2, warp * 1.6), r * 0.55));',
    '',
    '  float filaments = pow(clamp(gasA * 0.74 + gasB * 0.36, 0.0, 1.0), 1.32);',
    '  float innerHot = exp(-pow((r - 2.42) * 1.25, 2.0)) * 0.78;',
    '  float density = env * (0.22 + 0.98 * filaments + innerHot * (0.42 + 0.58 * gasA));',
    '',
    '  // 左侧迎向画面中央微炽白金，右侧柔和旋离渐隐入深空，视觉重心高级稳定',
    '  vec3 vel = normalize(vec3(p.z, 0.0, -p.x));',
    '  float doppler = dot(vel, -rayDir);',
    '  float beaming = pow(clamp(1.0 + doppler * 0.42, 0.42, 1.72), 1.95);',
    '',
    '  float temp = pow(2.75 / max(r, 1.65), 0.84) * (0.66 + 0.54 * filaments + 0.30 * innerHot) * (0.86 + 0.24 * doppler) + uSurge * 0.22;',
    '  vec3 emit = blackbody(temp) * density * beaming * (2.35 + uSurge * 0.85);',
    '  float sigma = density * (0.56 + 0.22 * beaming);',
    '  return vec4(emit, sigma);',
    '}',
    '',
    'void main() {',
    '  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);',
    '  uv -= uOffset;',
    '',
    '  float cy = cos(uYaw), sy = sin(uYaw);',
    '  float cp = cos(uPitch), sp = sin(uPitch);',
    '  vec3 ro = vec3(sy * cp, sp, cy * cp) * uDist;',
    '  vec3 fwd = normalize(-ro);',
    '  vec3 worldUp = vec3(0.0, 1.0, 0.0);',
    '  vec3 right = normalize(cross(fwd, worldUp));',
    '  vec3 up = cross(right, fwd);',
    '',
    '  // 电影水平地平线微倾（+6.5° 优雅舒展）',
    '  float roll = 0.11;',
    '  float cr = cos(roll), sr = sin(roll);',
    '  vec3 camRight = right * cr - up * sr;',
    '  vec3 camUp = right * sr + up * cr;',
    '  vec3 dir = normalize(fwd * 1.56 + camRight * uv.x + camUp * uv.y);',
    '',
    '  vec3 p = ro;',
    '  // 微量起始步长抖动彻底消除体积光条带与锯齿',
    '  float jitter = hash21(gl_FragCoord.xy + fract(uTime * 0.37) * 19.0);',
    '  p += dir * (jitter * 0.28);',
    '  vec3 hVec = cross(p, dir);',
    '  float h2 = dot(hVec, hVec);',
    '',
    '  vec3 accum = vec3(0.0);',
    '  float trans = 1.0;',
    '  float frontTrans = 1.0;',
    '  bool captured = false;',
    '',
    '  // 84 步全连续史瓦西测地线积分：近场吸积盘与光子球 (r <= 13) 100% 原版精度，远场空旷真空连续放大步长 + 离去射线早退（无损提速 3~4×）',
    '  for (int i = 0; i < 84; i++) {',
    '    float r2 = dot(p, p);',
    '    float r = sqrt(r2);',
    '    if (r < 1.02) {',
    '      captured = true;',
    '      break;',
    '    }',
    '    if (r > 46.0 || (r > 24.0 && dot(p, dir) > 0.0 && i > 4)) {',
    '      break;',
    '    }',
    '',
    '    // 100% 连续平滑步长（r <= 13 与原版一致；r > 13 远场真空连续平滑加速，零画质损失与接缝）',
    '    float planeSmooth = mix(0.42, 1.0, smoothstep(0.12, 1.65, abs(p.y)));',
    '    float rSmooth = mix(planeSmooth, 1.0, smoothstep(8.5, 13.0, r));',
    '    float farMaxStep = mix(0.95, 3.6, smoothstep(13.0, 24.0, r));',
    '    float stepSize = clamp(r * 0.11 * rSmooth, 0.042, farMaxStep);',
    '',
    '    vec3 accel = -1.5 * h2 * p / (r2 * r2 * r);',
    '    vec3 prevP = p;',
    '    dir = normalize(dir + accel * stepSize);',
    '    p += dir * stepSize;',
    '',
    '    // 连续体积发光等离子体吸积云积分（trans <= 0.015 后跳过体积采样，继续走轻量化测地线以精确判定圆润事件视界）',
    '    if (trans > 0.015 && r > 1.72 && r < 12.2 && abs(p.y) < 0.88) {',
    '      vec3 midP = 0.5 * (prevP + p);',
    '      float midR = length(midP.xz);',
    '      vec4 vol = sampleVolumetricDisk(midP, dir, midR);',
    '      if (vol.w > 0.0004) {',
    '        float segOp = 1.0 - exp(-vol.w * stepSize * 2.05);',
    '        accum += trans * vol.rgb * stepSize * 1.38;',
    '        if (dot(midP, ro) > 0.0) {',
    '          frontTrans *= (1.0 - segOp);',
    '        }',
    '        trans *= (1.0 - segOp);',
    '      }',
    '    }',
    '',
    '    // 仅在切向掠过光子球 r ≈ 1.50 时发光（径向落入阴影中心 graze=0 保持绝对死黑，前方吸积盘自然遮挡零伪影！）',
    '    if (trans > 0.015 && r < 2.25) {',
    '      float graze = pow(max(0.0, 1.0 - abs(dot(p / r, dir))), 6.0);',
    '      float pRing = exp(-pow((r - 1.50) * 14.0, 2.0)) * graze;',
    '      float pHalo = exp(-pow((r - 1.55) * 4.5, 2.0)) * graze;',
    '      accum += trans * vec3(1.0, 0.91, 0.78) * pRing * stepSize * (0.95 + uSurge * 0.55);',
    '      accum += trans * vec3(0.95, 0.68, 0.38) * pHalo * stepSize * (0.20 + uSurge * 0.16);',
    '    }',
    '  }',
    '',
    '  // 逃逸光线采样经黑洞引力弯曲后的深邃星空与银河',
    '  if (!captured) {',
    '    vec3 bg = sampleDeepSpace(dir);',
    '    accum += trans * bg;',
    '  }',
    '',
    '  // 滚动至底部轮盘时柔降亮度，保持深空呼吸感',
    '  accum *= (1.0 - uScrollDim * 0.36);',
    '',
    '  // 软 HDR 编码到 [0, 1]；alpha 专门存放前景吸积流不透明度（仅 dot(midP, ro) > 0），深色模式完全不读取 alpha',
    '  vec3 enc = accum / (1.0 + accum * 0.22);',
    '  float frontOp = clamp(1.0 - frontTrans, 0.0, 1.0);',
    '  gl_FragColor = vec4(enc, frontOp);',
    '}'
  ].join('\n');

  /* Pass 2 & Pass 3: 1/4 分辨率可分离 9-tap 高斯 Bloom 辉光模糊 */
  var FS_BLOOM_BLUR = [
    'precision highp float;',
    'varying vec2 vUv;',
    'uniform sampler2D uTex;',
    'uniform vec2 uDir;',
    'uniform float uThreshold;',
    '',
    'vec3 decodeHDR(vec3 enc) {',
    '  return enc / max(1.0 - enc * 0.22, 0.04);',
    '}',
    '',
    'vec3 sampleBright(vec2 uv) {',
    '  vec3 raw = texture2D(uTex, clamp(uv, 0.002, 0.998)).rgb;',
    '  if (uThreshold > 0.0) {',
    '    vec3 hdr = decodeHDR(raw);',
    '    float lum = dot(hdr, vec3(0.2126, 0.7152, 0.0722));',
    '    float soft = smoothstep(uThreshold, uThreshold + 0.95, lum);',
    '    return hdr * soft * 0.28;',
    '  }',
    '  return raw;',
    '}',
    '',
    'void main() {',
    '  vec3 sum = sampleBright(vUv) * 0.204164;',
    '  sum += sampleBright(vUv + uDir * 1.407333) * 0.304005;',
    '  sum += sampleBright(vUv - uDir * 1.407333) * 0.304005;',
    '  sum += sampleBright(vUv + uDir * 3.294215) * 0.093913;',
    '  sum += sampleBright(vUv - uDir * 3.294215) * 0.093913;',
    '  gl_FragColor = vec4(sum, 1.0);',
    '}'
  ].join('\n');

  /* Pass 4: 终极电影合成（深色模式 100% 保持原版卡冈图雅；浅色模式无缝形变为高调白昼星轨黑洞） */
  var FS_COMPOSITE = [
    'precision highp float;',
    'varying vec2 vUv;',
    'uniform sampler2D uScene;',
    'uniform sampler2D uBloom;',
    'uniform vec2 uRes;',
    'uniform vec2 uOffset;',
    'uniform float uDist;',
    'uniform float uSurge;',
    'uniform float uScrollDim;',
    'uniform float uThemeLight;',
    '',
    'vec3 decodeHDR(vec3 enc) {',
    '  return enc / max(1.0 - enc * 0.22, 0.04);',
    '}',
    '',
    'vec3 acesToneMap(vec3 x) {',
    '  const float a = 2.51;',
    '  const float b = 0.03;',
    '  const float c = 2.43;',
    '  const float d = 0.59;',
    '  const float e = 0.14;',
    '  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);',
    '}',
    '',
    'void main() {',
    '  vec4 sceneSample = texture2D(uScene, vUv);',
    '  vec3 hdr = decodeHDR(sceneSample.rgb);',
    '  // 混合紧致核心 Bloom 与超柔和广域大气泛光，让黑洞自然融于宇宙而绝不突兀',
    '  vec3 bloomTight = texture2D(uBloom, vUv).rgb;',
    '  vec2 wideOff = vec2(6.0 / uRes.x, 6.0 / uRes.y);',
    '  vec3 bloomWide = 0.25 * (',
    '    texture2D(uBloom, clamp(vUv + vec2(wideOff.x, wideOff.y), 0.002, 0.998)).rgb +',
    '    texture2D(uBloom, clamp(vUv + vec2(-wideOff.x, wideOff.y), 0.002, 0.998)).rgb +',
    '    texture2D(uBloom, clamp(vUv + vec2(wideOff.x, -wideOff.y), 0.002, 0.998)).rgb +',
    '    texture2D(uBloom, clamp(vUv + vec2(-wideOff.x, -wideOff.y), 0.002, 0.998)).rgb',
    '  );',
    '',
    '  vec3 col = hdr + bloomTight * (1.10 + uSurge * 0.38) + bloomWide * (1.05 + uSurge * 0.34);',
    '',
    '  // 一缕极克制的电影变形镜头横向光学微晕（与 +0.11 地平线倾角对齐）',
    '  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y) - uOffset;',
    '  float anam = exp(-abs(uv.y - uv.x * 0.11) * 18.0) * exp(-abs(uv.x) * 2.8) * (0.055 + uSurge * 0.055) * (1.0 - uScrollDim * 0.5);',
    '  col += vec3(1.0, 0.82, 0.58) * anam;',
    '',
    '  col = acesToneMap(col);',
    '  col = pow(col, vec3(1.0 / 2.2));',
    '',
    '  // 白昼太空主题（uThemeLight = 1.0）：博物馆级日蚀卡冈图雅黑洞（零灰脏边缘、零背景划痕、360°正圆纯黑奇点 + 熔金等离子吸积日冕）',
    '  if (uThemeLight > 0.001) {',
    '    // 1. 解析碰撞参数 b（100% 旋转对称，360° 完美正圆事件视界）',
    '    float b = uDist * length(uv) / sqrt(2.4336 + dot(uv, uv));',
    '    float ehR = 3.92;',
    '    float isHorizon = smoothstep(ehR + 0.055, ehR - 0.045, b);',
    '    float frontOp = sceneSample.a;',
    '',
    '    // 2. 纯净象牙银白昼太空画布 + 极克制引力透镜空间曲率微环（彻底去除背景拉伸划痕）',
    '    vec2 sUv = gl_FragCoord.xy / max(uRes, vec2(1.0));',
    '    vec3 sky = mix(vec3(0.992, 0.993, 0.997), vec3(0.948, 0.958, 0.978), smoothstep(0.05, 0.98, sUv.x * 0.58 + (1.0 - sUv.y) * 0.42));',
    '    float gravWave = exp(-pow((b - 6.8) * 0.42, 2.0)) * 0.055 + exp(-pow((b - 9.8) * 0.35, 2.0)) * 0.025;',
    '    sky = mix(sky, vec3(0.84, 0.88, 0.95), gravWave);',
    '',
    '    // 3. 太阳日蚀熔金等离子吸积盘色谱：外缘香槟暖金自然融进纯白（零灰脏雾！）-> 炽铜琥珀 -> 立体深烬涡丝 -> 灿白金热核',
    '    float bloomL = dot(bloomTight, vec3(0.30, 0.52, 0.18));',
    '    float wideL = dot(bloomWide, vec3(0.30, 0.52, 0.18));',
    '    float dSharp = dot(hdr, vec3(0.30, 0.52, 0.18));',
    '    float dE = dSharp + bloomL * 0.32;',
    '    // 干净阈值抑制微弱背景噪声，仅让真实等离子吸积流与上下爱因斯坦拱弧立体浮现',
    '    float dClean = max(dE - 0.028, 0.0);',
    '    float diskAlpha = 1.0 - exp(-pow(dClean * 2.35, 1.14));',
    '    float warmth = clamp((hdr.r - hdr.b * 0.70) / (dSharp + 0.12), 0.0, 1.0);',
    '    // 涡流立体纵深因子：中密度纤维偏深熔铜增加层次，最外缘轻柔过渡为香槟暖雾',
    '    float filamentDepth = smoothstep(0.08, 0.38, dSharp) * (1.0 - smoothstep(0.55, 1.25, dSharp));',
    '    vec3 cMist   = vec3(0.95, 0.84, 0.68);',
    '    vec3 cGoldW  = vec3(0.91, 0.57, 0.18);',
    '    vec3 cCopper = vec3(0.74, 0.31, 0.07);',
    '    vec3 cEmber  = vec3(0.34, 0.13, 0.04);',
    '    vec3 cSun    = vec3(0.99, 0.78, 0.34);',
    '    vec3 cCore   = vec3(1.00, 0.96, 0.84);',
    '    vec3 diskCol = mix(cMist, cGoldW, smoothstep(0.02, 0.22, dClean));',
    '    diskCol = mix(diskCol, cCopper, smoothstep(0.18, 0.52, dClean) * (0.70 + 0.30 * warmth));',
    '    diskCol = mix(diskCol, cEmber, filamentDepth * 0.42);',
    '    diskCol = mix(diskCol, cSun, smoothstep(0.54, 1.25, dClean));',
    '    diskCol = mix(diskCol, cCore, smoothstep(1.18, 2.25, dClean) * 0.88);',
    '',
    '    // 外圈柔暖日蚀大气光晕（暖象牙金而非灰蓝脏雾）',
    '    vec3 outSky = mix(sky, vec3(0.985, 0.945, 0.885), clamp(wideL * 0.58, 0.0, 0.42));',
    '    vec3 outCol = mix(outSky, diskCol, clamp(diskAlpha * 0.98, 0.0, 0.99));',
    '',
    '    // 4. 视界内部：深邃 3D 丝绒黑曜奇点（#04050a），前景赤道熔金等离子流自然柔滑横贯黑洞前方',
    '    float innerCurve = smoothstep(ehR - 0.52, ehR, b);',
    '    vec3 horizonBlack = mix(vec3(0.014, 0.017, 0.028), vec3(0.085, 0.042, 0.018), innerCurve * innerCurve * 0.78);',
    '    // 柔化前景热流边缘，杜绝硬剪贴感：核心亮白金 + 上下柔和熔铜热雾包裹黑洞赤道',
    '    float frontGlow = smoothstep(0.015, 0.42, frontOp) * smoothstep(0.015, 0.26, dSharp + bloomL * 0.24);',
    '    float frontCore = smoothstep(0.08, 0.65, frontOp) * smoothstep(0.10, 0.52, dSharp);',
    '    vec3 frontCol = mix(cEmber, cCopper, smoothstep(0.02, 0.28, dSharp));',
    '    frontCol = mix(frontCol, cSun, smoothstep(0.24, 0.82, dSharp));',
    '    frontCol = mix(frontCol, cCore, smoothstep(0.75, 1.65, dSharp) * 0.92);',
    '    vec3 inCol = mix(horizonBlack, frontCol, clamp(frontGlow * 0.86 + frontCore * 0.28, 0.0, 0.99));',
    '',
    '    // 5. 融合 360° 正圆事件视界与外部吸积盘',
    '    vec3 lightCol = mix(outCol, inCol, isHorizon);',
    '',
    '    // 6. 日蚀级双重爱因斯坦光子环：紧贴视界的纤细炽白金环 + 向外柔和漫射的日蚀金冕',
    '    float outerCorona = exp(-pow((b - (ehR + 0.14)) * 3.8, 2.0)) * smoothstep(ehR - 0.04, ehR + 0.12, b) * 0.42;',
    '    float photonHalo  = exp(-pow((b - (ehR + 0.02)) * 10.5, 2.0)) * 0.62;',
    '    float photonHair  = exp(-pow((b - ehR) * 34.0, 2.0)) * 0.96;',
    '    float ringVis = 1.0 - clamp(frontCore * 0.94, 0.0, 0.94);',
    '    vec3 ringColor = mix(vec3(0.95, 0.58, 0.16), vec3(1.0, 0.96, 0.84), clamp(photonHair * 1.15, 0.0, 1.0));',
    '    lightCol = mix(lightCol, vec3(0.99, 0.82, 0.52), clamp(outerCorona * ringVis, 0.0, 0.46));',
    '    lightCol = mix(lightCol, ringColor, clamp((photonHalo + photonHair) * ringVis, 0.0, 0.96));',
    '',
    '    // 左侧极轻柔纯白护读层，让标题排版如杂志封面般利落清透',
    '    float readMist = smoothstep(0.38, 0.02, sUv.x) * (1.0 - uScrollDim * 0.25);',
    '    lightCol = mix(lightCol, vec3(0.992, 0.993, 0.997), readMist * 0.48);',
    '    lightCol = mix(lightCol, vec3(0.986, 0.989, 0.995), uScrollDim * 0.44);',
    '    col = mix(col, clamp(lightCol, 0.0, 1.0), uThemeLight);',
    '  }',
    '',
    '  // 极轻微抖动消除暗部/亮部 8-bit 色彩断层',
    '  float dither = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;',
    '  col += dither / 255.0;',
    '  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);',
    '}'
  ].join('\n');

  /* 前景 3D 穿梭星辰尘埃微粒（gl.POINTS，极克制细微，提供飞船视差纵深） */
  var VS_STARS = [
    'precision highp float;',
    'attribute vec4 aOrbit;',
    'attribute vec3 aStyle;',
    'uniform vec2 uRes;',
    'uniform vec2 uOffset;',
    'uniform float uTime;',
    'uniform float uYaw;',
    'uniform float uPitch;',
    'uniform float uDist;',
    'uniform float uSurge;',
    'uniform float uDpr;',
    'uniform float uThemeLight;',
    'varying float vAlpha;',
    'varying float vTemp;',
    'varying float vSparkle;',
    '',
    'void main() {',
    '  float kind = aStyle.z;',
    '  // kind >= 1.5 为浅色白昼模式专属全景星辰粒子层，深色模式下完全跳过，确保深色主题 100% 不变',
    '  if (kind > 1.5 && uThemeLight < 0.01) {',
    '    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);',
    '    gl_PointSize = 0.0;',
    '    vAlpha = 0.0;',
    '    vTemp = 0.0;',
    '    vSparkle = 0.0;',
    '    return;',
    '  }',
    '  vec3 pos;',
    '  if (kind < 0.5) {',
    '    float r = aOrbit.x * (1.0 - uSurge * 0.18);',
    '    float ang = aOrbit.y + uTime * aOrbit.w * (1.0 + uSurge * 1.35);',
    '    pos = vec3(cos(ang) * r, aOrbit.z * (1.0 - uSurge * 0.25), sin(ang) * r);',
    '  } else if (kind < 1.5) {',
    '    float ang = aOrbit.y + uTime * aOrbit.w * 0.12;',
    '    pos = vec3(cos(ang) * aOrbit.x, aOrbit.z, sin(ang) * aOrbit.x);',
    '  } else {',
    '    float r = aOrbit.x * (1.0 - uSurge * 0.12);',
    '    float ang = aOrbit.y + uTime * aOrbit.w * (1.0 + uSurge * 0.85);',
    '    pos = vec3(cos(ang) * r, aOrbit.z, sin(ang) * r);',
    '  }',
    '',
    '  float cy = cos(uYaw), sy = sin(uYaw);',
    '  float cp = cos(uPitch), sp = sin(uPitch);',
    '  vec3 ro = vec3(sy * cp, sp, cy * cp) * uDist;',
    '  vec3 fwd = normalize(-ro);',
    '  vec3 right = normalize(cross(fwd, vec3(0.0, 1.0, 0.0)));',
    '  vec3 up = cross(right, fwd);',
    '  float roll = 0.11;',
    '  float cr = cos(roll), sr = sin(roll);',
    '  vec3 camRight = right * cr - up * sr;',
    '  vec3 camUp = right * sr + up * cr;',
    '',
    '  vec3 rel = pos - ro;',
    '  float z = dot(rel, fwd);',
    '  if (z < 1.0) {',
    '    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);',
    '    gl_PointSize = 0.0;',
    '    vAlpha = 0.0;',
    '    vTemp = aStyle.y;',
    '    vSparkle = 0.0;',
    '    return;',
    '  }',
    '  float x = dot(rel, camRight) * 1.56 / z;',
    '  float y = dot(rel, camUp) * 1.56 / z;',
    '  vec2 uv = vec2(x, y) + uOffset;',
    '  float minDim = min(uRes.x, uRes.y);',
    '  vec2 ndc = (uv * minDim) / (0.5 * uRes);',
    '  gl_Position = vec4(ndc, 0.0, 1.0);',
    '  float depthScale = clamp(18.0 / z, 0.45, 1.85);',
    '  float darkSize = clamp(aStyle.x * depthScale * uDpr, 1.2, 4.0);',
    '  float isHeroStar = step(2.45, aStyle.x);',
    '  float lightDepth = clamp(26.0 / z, 0.72, 1.85);',
    '  float lightSize = clamp((aStyle.x * 2.1 + isHeroStar * 4.2) * lightDepth * max(uDpr, 0.85), 2.8, 15.5);',
    '  gl_PointSize = mix(darkSize, lightSize, uThemeLight);',
    '  float centerDist = length(vec2(x, y));',
    '  float bhScreenR = mix(2.68, 4.06, uThemeLight) / uDist * 1.56;',
    '  float behindBH = (z > uDist && centerDist < bhScreenR) ? 0.0 : 1.0;',
    '  // 白昼模式下保护事件视界纯黑深渊纯净度，仅允许近景高轨星辰穿梭前方，消除视界内杂点',
    '  float horizonClean = (uThemeLight > 0.5 && centerDist < bhScreenR * 0.95 && z > uDist - 4.5) ? 0.0 : 1.0;',
    '  float twinkle = 0.72 + 0.28 * sin(uTime * 1.8 + aOrbit.y * 9.0);',
    '  float darkA = kind > 1.5 ? 0.0 : (behindBH * twinkle * (kind < 0.5 ? 0.58 : 0.46) * smoothstep(46.0, 10.0, z));',
    '  float lightFade = smoothstep(68.0, 4.5, z);',
    '  float lightA = behindBH * horizonClean * (0.76 + 0.24 * twinkle) * (kind < 0.5 ? 0.96 : 0.94) * lightFade;',
    '  vAlpha = mix(darkA, lightA, uThemeLight);',
    '  vTemp = aStyle.y;',
    '  vSparkle = isHeroStar;',
    '}'
  ].join('\n');

  var FS_STARS = [
    'precision highp float;',
    'uniform float uThemeLight;',
    'varying float vAlpha;',
    'varying float vTemp;',
    'varying float vSparkle;',
    'void main() {',
    '  vec2 c = gl_PointCoord - 0.5;',
    '  float d = length(c);',
    '  if (d > 0.5) discard;',
    '  float core = smoothstep(0.5, 0.0, d);',
    '  float darkCore = core * core * core;',
    '  // 白昼 3D 环绕星辰粒子：饱满清晰炭黑/深靛蓝/熔金星点 + 主星锐利四角星芒（白底通透立体）',
    '  float dotShape = smoothstep(0.42, 0.14, d);',
    '  float spikeX = exp(-abs(c.y) * 22.0) * smoothstep(0.50, 0.04, abs(c.x));',
    '  float spikeY = exp(-abs(c.x) * 22.0) * smoothstep(0.50, 0.04, abs(c.y));',
    '  float sparkleShape = clamp(smoothstep(0.24, 0.04, d) * 1.15 + (spikeX + spikeY) * 0.95, 0.0, 1.0);',
    '  float lightShape = mix(dotShape, sparkleShape, vSparkle);',
    '  vec3 cold = vec3(0.76, 0.87, 1.0);',
    '  vec3 warm = vec3(1.0, 0.82, 0.58);',
    '  vec3 darkStar = mix(cold, warm, vTemp);',
    '  darkStar = mix(darkStar, vec3(1.0, 0.99, 0.96), smoothstep(0.24, 0.0, d));',
    '  vec3 inkStar = vec3(0.06, 0.09, 0.16);',
    '  vec3 slateStar = vec3(0.20, 0.27, 0.42);',
    '  vec3 amberStar = vec3(0.78, 0.36, 0.06);',
    '  vec3 lightStar = vTemp < 0.48 ? mix(inkStar, slateStar, vTemp / 0.48) : mix(slateStar, amberStar, (vTemp - 0.48) / 0.52);',
    '  lightStar = mix(lightStar, vec3(0.04, 0.06, 0.12), smoothstep(0.16, 0.0, d) * (1.0 - vTemp * 0.65));',
    '  vec3 col = mix(darkStar, lightStar, uThemeLight);',
    '  float shape = mix(darkCore, lightShape, uThemeLight);',
    '  gl_FragColor = vec4(col, shape * vAlpha);',
    '}'
  ].join('\n');

  function startProgramAsync(gl, vsSrc, fsSrc) {
    var vs = gl.createShader(gl.VERTEX_SHADER);
    gl.shaderSource(vs, vsSrc);
    gl.compileShader(vs);
    var fs = gl.createShader(gl.FRAGMENT_SHADER);
    gl.shaderSource(fs, fsSrc);
    gl.compileShader(fs);
    var prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    return { prog: prog, vs: vs, fs: fs };
  }

  function finishProgramCheck(gl, entry) {
    if (!gl.getProgramParameter(entry.prog, gl.LINK_STATUS)) {
      var err = gl.getProgramInfoLog(entry.prog) || gl.getShaderInfoLog(entry.fs) || gl.getShaderInfoLog(entry.vs);
      gl.deleteProgram(entry.prog);
      gl.deleteShader(entry.vs);
      gl.deleteShader(entry.fs);
      throw new Error('Program link failed: ' + err);
    }
    gl.deleteShader(entry.vs);
    gl.deleteShader(entry.fs);
    return entry.prog;
  }

  function createRenderTarget(gl, w, h) {
    var tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);

    var fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { fbo: fbo, tex: tex, w: w, h: h };
  }

  // 共享观测轨道状态（电影级近侧视 3.8° + 33.0 Rs 宏阔宇宙尺度，左右吸积盘双翼完全舒展于浩瀚星空！）
  var BASE_DIST = 33.0;
  var BASE_PITCH = 0.066; // ~3.8° 经典《星际穿越》卡冈图雅平视角度
  var camYaw = 0.18;
  var targetYaw = 0.18;
  var camPitch = BASE_PITCH;
  var targetPitch = BASE_PITCH;
  var camDist = BASE_DIST;
  var targetDist = BASE_DIST;
  var surge = 0;
  var pulseSurge = 0;
  var scrollDim = 0;
  var isHolding = false;
  var isDraggingOrbit = false;
  var dragLastX = 0;
  var dragLastY = 0;
  var pointerMovedDist = 0;
  var hoverX = 0;
  var hoverY = 0;
  var hoverActive = false;
  var cosmosPaused = reduceMotion || isLite;
  var themeLightTarget = document.documentElement.getAttribute('data-theme') === 'light' ? 1.0 : 0.0;
  var themeLightCur = themeLightTarget;
  var simTime = 18.0;
  var rafId = 0;
  var lastTs = 0;
  var telemetryTick = 0;

  function initCosmos() {
    if (!canvas) return;
    var gl = null;
    try {
      gl = canvas.getContext('webgl', {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: false
      }) || canvas.getContext('experimental-webgl');
    } catch (e) {
      gl = null;
    }

    if (!gl) {
      initFallback2D();
      return;
    }

    // 与 getContext 分帧提交 4 个着色器程序给 GPU/ANGLE 后台线程并行编译，零阻塞首屏主线程！
    requestAnimationFrame(function () {
      var pendingProgs = [
        startProgramAsync(gl, VS_QUAD, FS_BLACKHOLE_HDR),
        startProgramAsync(gl, VS_QUAD, FS_BLOOM_BLUR),
        startProgramAsync(gl, VS_QUAD, FS_COMPOSITE),
        startProgramAsync(gl, VS_STARS, FS_STARS)
      ];

      var parallelExt = gl.getExtension('KHR_parallel_shader_compile');
      function bootWhenShadersReady() {
        if (parallelExt) {
          for (var pi = 0; pi < pendingProgs.length; pi++) {
            if (!gl.getProgramParameter(pendingProgs[pi].prog, parallelExt.COMPLETION_STATUS_KHR)) {
              requestAnimationFrame(bootWhenShadersReady);
              return;
            }
          }
        }
        var bhProg, blurProg, compProg, starProg;
        try {
          bhProg = finishProgramCheck(gl, pendingProgs[0]);
          blurProg = finishProgramCheck(gl, pendingProgs[1]);
          compProg = finishProgramCheck(gl, pendingProgs[2]);
          starProg = finishProgramCheck(gl, pendingProgs[3]);
        } catch (e) {
          initFallback2D();
          return;
        }
        setupCosmosPipeline(gl, bhProg, blurProg, compProg, starProg);
      }

      if (parallelExt) {
        requestAnimationFrame(bootWhenShadersReady);
      } else {
        bootWhenShadersReady();
      }
    });
  }

  function setupCosmosPipeline(gl, bhProg, blurProg, compProg, starProg) {
    diag.renderer = 'webgl-hdr-bloom';
    diag.bloomActive = true;

    // 全屏单三角形
    var quadBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

    // 生成 3D 穿梭星辰粒子静态缓冲（前 BASE_STARS 维持深色原版清幽星尘；追加白昼专属全景 3D 星群与四角主星）
    var BASE_STARS = isCoarse ? 180 : 280;
    var LIGHT_EXTRA_STARS = isCoarse ? 280 : 540;
    var STAR_COUNT = BASE_STARS + LIGHT_EXTRA_STARS;
    var orbitArr = new Float32Array(STAR_COUNT * 4);
    var styleArr = new Float32Array(STAR_COUNT * 3);
    var seed = 51093;
    function rng() {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    }
    for (var i = 0; i < BASE_STARS; i++) {
      var isDeep = i >= Math.floor(BASE_STARS * 0.52);
      if (!isDeep) {
        var r = 3.2 + Math.pow(rng(), 1.3) * 9.5;
        orbitArr[i * 4] = r;
        orbitArr[i * 4 + 1] = rng() * Math.PI * 2;
        orbitArr[i * 4 + 2] = (rng() - 0.5) * (0.24 + r * 0.10);
        orbitArr[i * 4 + 3] = 0.24 * Math.pow(3.6 / r, 1.15) * (0.8 + rng() * 0.4);
        styleArr[i * 3] = 1.3 + rng() * 1.9;
        styleArr[i * 3 + 1] = 0.52 + rng() * 0.48;
        styleArr[i * 3 + 2] = 0.0;
      } else {
        var dr = 13.0 + rng() * 18.0;
        orbitArr[i * 4] = dr;
        orbitArr[i * 4 + 1] = rng() * Math.PI * 2;
        orbitArr[i * 4 + 2] = (rng() - 0.5) * 20.0;
        orbitArr[i * 4 + 3] = 0.06 + rng() * 0.12;
        styleArr[i * 3] = 1.1 + rng() * 1.7;
        styleArr[i * 3 + 1] = rng() * 0.58;
        styleArr[i * 3 + 2] = 1.0;
      }
    }
    for (var j = BASE_STARS; j < STAR_COUNT; j++) {
      var isOrbital = (j - BASE_STARS) < Math.floor(LIGHT_EXTRA_STARS * 0.46);
      var isSparkle = rng() > 0.85;
      if (isOrbital) {
        var orR = 4.6 + Math.pow(rng(), 1.15) * 14.5;
        orbitArr[j * 4] = orR;
        orbitArr[j * 4 + 1] = rng() * Math.PI * 2;
        orbitArr[j * 4 + 2] = (rng() - 0.5) * (0.9 + orR * 0.48);
        orbitArr[j * 4 + 3] = 0.20 * Math.pow(4.2 / orR, 1.05) * (0.75 + rng() * 0.5);
        styleArr[j * 3] = isSparkle ? (2.55 + rng() * 0.75) : (1.15 + rng() * 1.15);
        styleArr[j * 3 + 1] = rng() > 0.45 ? (0.62 + rng() * 0.38) : (rng() * 0.35);
      } else {
        var skyR = 11.0 + rng() * 24.0;
        orbitArr[j * 4] = skyR;
        orbitArr[j * 4 + 1] = rng() * Math.PI * 2;
        orbitArr[j * 4 + 2] = (rng() - 0.5) * 26.0;
        orbitArr[j * 4 + 3] = 0.04 + rng() * 0.09;
        styleArr[j * 3] = isSparkle ? (2.55 + rng() * 0.85) : (1.05 + rng() * 1.15);
        styleArr[j * 3 + 1] = rng() > 0.72 ? (0.65 + rng() * 0.35) : (rng() * 0.42);
      }
      styleArr[j * 3 + 2] = 2.0;
    }

    var orbitBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, orbitBuf);
    gl.bufferData(gl.ARRAY_BUFFER, orbitArr, gl.STATIC_DRAW);

    var styleBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, styleBuf);
    gl.bufferData(gl.ARRAY_BUFFER, styleArr, gl.STATIC_DRAW);

    // Uniform 缓存
    var bhLoc = {
      aPos: gl.getAttribLocation(bhProg, 'aPos'),
      uRes: gl.getUniformLocation(bhProg, 'uRes'),
      uTime: gl.getUniformLocation(bhProg, 'uTime'),
      uOffset: gl.getUniformLocation(bhProg, 'uOffset'),
      uYaw: gl.getUniformLocation(bhProg, 'uYaw'),
      uPitch: gl.getUniformLocation(bhProg, 'uPitch'),
      uDist: gl.getUniformLocation(bhProg, 'uDist'),
      uSurge: gl.getUniformLocation(bhProg, 'uSurge'),
      uScrollDim: gl.getUniformLocation(bhProg, 'uScrollDim')
    };

    var blurLoc = {
      aPos: gl.getAttribLocation(blurProg, 'aPos'),
      uTex: gl.getUniformLocation(blurProg, 'uTex'),
      uDir: gl.getUniformLocation(blurProg, 'uDir'),
      uThreshold: gl.getUniformLocation(blurProg, 'uThreshold')
    };

    var compLoc = {
      aPos: gl.getAttribLocation(compProg, 'aPos'),
      uScene: gl.getUniformLocation(compProg, 'uScene'),
      uBloom: gl.getUniformLocation(compProg, 'uBloom'),
      uRes: gl.getUniformLocation(compProg, 'uRes'),
      uOffset: gl.getUniformLocation(compProg, 'uOffset'),
      uDist: gl.getUniformLocation(compProg, 'uDist'),
      uSurge: gl.getUniformLocation(compProg, 'uSurge'),
      uScrollDim: gl.getUniformLocation(compProg, 'uScrollDim'),
      uThemeLight: gl.getUniformLocation(compProg, 'uThemeLight')
    };

    var stLoc = {
      aOrbit: gl.getAttribLocation(starProg, 'aOrbit'),
      aStyle: gl.getAttribLocation(starProg, 'aStyle'),
      uRes: gl.getUniformLocation(starProg, 'uRes'),
      uOffset: gl.getUniformLocation(starProg, 'uOffset'),
      uTime: gl.getUniformLocation(starProg, 'uTime'),
      uYaw: gl.getUniformLocation(starProg, 'uYaw'),
      uPitch: gl.getUniformLocation(starProg, 'uPitch'),
      uDist: gl.getUniformLocation(starProg, 'uDist'),
      uSurge: gl.getUniformLocation(starProg, 'uSurge'),
      uDpr: gl.getUniformLocation(starProg, 'uDpr'),
      uThemeLight: gl.getUniformLocation(starProg, 'uThemeLight')
    };

    var sceneRT = null;
    var bloomRT1 = null;
    var bloomRT2 = null;

    function destroyTargets() {
      [sceneRT, bloomRT1, bloomRT2].forEach(function (rt) {
        if (!rt) return;
        gl.deleteTexture(rt.tex);
        gl.deleteFramebuffer(rt.fbo);
      });
      sceneRT = bloomRT1 = bloomRT2 = null;
    }

    var qualityScale = isCoarse ? Math.min(window.devicePixelRatio || 1, 1.0) : Math.min(window.devicePixelRatio || 1, 1.15);
    var slowFrameStreak = 0;
    var viewW = window.innerWidth || 1280;
    var viewH = window.innerHeight || 800;
    var cachedScrollY = window.scrollY || 0;
    var lastTelemetryText = '';
    window.addEventListener('scroll', function () {
      cachedScrollY = window.scrollY || 0;
    }, { passive: true });

    function resizeCanvas() {
      viewW = window.innerWidth || 1280;
      viewH = window.innerHeight || 800;
      var maxRenderW = isCoarse ? 600 : 1120;
      var effScale = Math.min(qualityScale, maxRenderW / Math.max(viewW, 1));
      var rw = Math.max(320, Math.round(viewW * effScale));
      var rh = Math.max(240, Math.round(viewH * effScale));
      if (canvas.width !== rw || canvas.height !== rh || !sceneRT) {
        canvas.width = rw;
        canvas.height = rh;
        destroyTargets();
        sceneRT = createRenderTarget(gl, rw, rh);
        var bw = Math.max(120, Math.round(rw * 0.25));
        var bh = Math.max(90, Math.round(rh * 0.25));
        bloomRT1 = createRenderTarget(gl, bw, bh);
        bloomRT2 = createRenderTarget(gl, bw, bh);
      }
      diag.renderScale = +effScale.toFixed(2);
      diag.width = rw;
      diag.height = rh;
    }

    function computeOffset() {
      var scrollRatio = Math.min(1, cachedScrollY / Math.max(viewH, 500));
      scrollDim = scrollRatio;
      if (viewW < 760) {
        return [0.0, 0.06 - scrollRatio * 0.08];
      }
      // 桌面端：黑洞从容悬浮于视口右侧深空，宽广纤薄吸积盘横贯画幅，绝不贴脸压迫
      return [0.24, 0.04 + scrollRatio * 0.08];
    }

    function drawFullQuad(attrLoc) {
      gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
      gl.enableVertexAttribArray(attrLoc);
      gl.vertexAttribPointer(attrLoc, 2, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    function renderWebGL(dt) {
      if (!sceneRT || !bloomRT1 || !bloomRT2) return;
      simTime += dt;
      diag.frameCount++;

      if (!isDraggingOrbit && !cosmosPaused) {
        targetYaw += dt * 0.026;
      }
      var effYaw = targetYaw + (hoverActive && !isDraggingOrbit ? hoverX * 0.16 : 0);
      var effPitch = Math.max(-0.28, Math.min(0.46, targetPitch + (hoverActive && !isDraggingOrbit ? hoverY * 0.11 : 0)));

      pulseSurge *= Math.exp(-dt * 2.1);
      var curSurgeTarget = Math.min(1.2, (isHolding ? 1.0 : 0.0) + pulseSurge);
      surge += (curSurgeTarget - surge) * (1 - Math.exp(-dt * (isHolding ? 3.5 : 4.5)));
      themeLightCur += (themeLightTarget - themeLightCur) * (1 - Math.exp(-dt * 5.8));
      if (Math.abs(themeLightTarget - themeLightCur) < 0.002) themeLightCur = themeLightTarget;

      var mobileBoost = viewW < 760 ? 3.5 : 0.0;
      targetDist = BASE_DIST + mobileBoost - surge * 6.2 + scrollDim * 2.5;
      camDist += (targetDist - camDist) * (1 - Math.exp(-dt * 4.2));
      camYaw += (effYaw - camYaw) * (1 - Math.exp(-dt * 5.0));
      camPitch += (effPitch - camPitch) * (1 - Math.exp(-dt * 5.0));

      var off = computeOffset();

      // Pass 1: 体积卡冈图雅黑洞 & 银河星空 -> 离屏 HDR FBO
      gl.bindFramebuffer(gl.FRAMEBUFFER, sceneRT.fbo);
      gl.viewport(0, 0, sceneRT.w, sceneRT.h);
      gl.disable(gl.BLEND);
      gl.useProgram(bhProg);
      gl.uniform2f(bhLoc.uRes, sceneRT.w, sceneRT.h);
      gl.uniform1f(bhLoc.uTime, simTime);
      gl.uniform2f(bhLoc.uOffset, off[0], off[1]);
      gl.uniform1f(bhLoc.uYaw, camYaw);
      gl.uniform1f(bhLoc.uPitch, camPitch);
      gl.uniform1f(bhLoc.uDist, camDist);
      gl.uniform1f(bhLoc.uSurge, surge);
      gl.uniform1f(bhLoc.uScrollDim, scrollDim);
      drawFullQuad(bhLoc.aPos);

      // Pass 2 & Pass 3: 全平台保留完整两轮乒乓宽核高斯 Bloom，营造真实 IMAX 柔和大气泛光
      gl.bindFramebuffer(gl.FRAMEBUFFER, bloomRT1.fbo);
      gl.viewport(0, 0, bloomRT1.w, bloomRT1.h);
      gl.useProgram(blurProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, sceneRT.tex);
      gl.uniform1i(blurLoc.uTex, 0);
      gl.uniform2f(blurLoc.uDir, 2.2 / bloomRT1.w, 0.0);
      gl.uniform1f(blurLoc.uThreshold, 0.26);
      drawFullQuad(blurLoc.aPos);

      gl.bindFramebuffer(gl.FRAMEBUFFER, bloomRT2.fbo);
      gl.viewport(0, 0, bloomRT2.w, bloomRT2.h);
      gl.bindTexture(gl.TEXTURE_2D, bloomRT1.tex);
      gl.uniform2f(blurLoc.uDir, 0.0, 2.2 / bloomRT2.h);
      gl.uniform1f(blurLoc.uThreshold, 0.0);
      drawFullQuad(blurLoc.aPos);

      // 第二轮宽范围柔和散射
      gl.bindFramebuffer(gl.FRAMEBUFFER, bloomRT1.fbo);
      gl.bindTexture(gl.TEXTURE_2D, bloomRT2.tex);
      gl.uniform2f(blurLoc.uDir, 3.8 / bloomRT1.w, 0.0);
      drawFullQuad(blurLoc.aPos);

      gl.bindFramebuffer(gl.FRAMEBUFFER, bloomRT2.fbo);
      gl.bindTexture(gl.TEXTURE_2D, bloomRT1.tex);
      gl.uniform2f(blurLoc.uDir, 0.0, 3.8 / bloomRT2.h);
      drawFullQuad(blurLoc.aPos);

      // Pass 4: 终极电影级 HDR + Bloom 泛光 + 横向镜头微晕合成到屏幕
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(compProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, sceneRT.tex);
      gl.uniform1i(compLoc.uScene, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, bloomRT2.tex);
      gl.uniform1i(compLoc.uBloom, 1);
      gl.uniform2f(compLoc.uRes, canvas.width, canvas.height);
      gl.uniform2f(compLoc.uOffset, off[0], off[1]);
      gl.uniform1f(compLoc.uDist, camDist);
      gl.uniform1f(compLoc.uSurge, surge);
      gl.uniform1f(compLoc.uScrollDim, scrollDim);
      gl.uniform1f(compLoc.uThemeLight, themeLightCur);
      drawFullQuad(compLoc.aPos);

      // Pass 5: 极克制 3D 穿梭星辰粒子微尘（叠加飞船立体景深）
      gl.enable(gl.BLEND);
      if (themeLightCur > 0.5) gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      else gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.useProgram(starProg);

      gl.bindBuffer(gl.ARRAY_BUFFER, orbitBuf);
      gl.enableVertexAttribArray(stLoc.aOrbit);
      gl.vertexAttribPointer(stLoc.aOrbit, 4, gl.FLOAT, false, 0, 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, styleBuf);
      gl.enableVertexAttribArray(stLoc.aStyle);
      gl.vertexAttribPointer(stLoc.aStyle, 3, gl.FLOAT, false, 0, 0);

      gl.uniform2f(stLoc.uRes, canvas.width, canvas.height);
      gl.uniform2f(stLoc.uOffset, off[0], off[1]);
      gl.uniform1f(stLoc.uTime, simTime);
      gl.uniform1f(stLoc.uYaw, camYaw);
      gl.uniform1f(stLoc.uPitch, camPitch);
      gl.uniform1f(stLoc.uDist, camDist);
      gl.uniform1f(stLoc.uSurge, surge);
      gl.uniform1f(stLoc.uDpr, diag.renderScale);
      gl.uniform1f(stLoc.uThemeLight, themeLightCur);
      gl.drawArrays(gl.POINTS, 0, STAR_COUNT);

      telemetryTick++;
      if (telemetryEl && (telemetryTick % 30 === 0)) {
        var dilation = 1.0 / Math.sqrt(Math.max(0.18, 1.0 - 1.0 / Math.max(camDist * 0.48, 1.1)));
        var nextTel = 'ORBIT ' + camDist.toFixed(1) + ' Rs · DILATION ' + dilation.toFixed(2) + '×';
        if (nextTel !== lastTelemetryText) {
          lastTelemetryText = nextTel;
          telemetryEl.textContent = nextTel;
        }
      }
    }

    function stopCosmos() {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      diag.running = false;
    }

    function tick(ts) {
      if (document.hidden || cosmosPaused) {
        stopCosmos();
        return;
      }
      // 统一 60fps 节流，防止 144Hz 屏多做 2.4 倍 WebGL 片元着色
      if (lastTs && (ts - lastTs) < 15.5) {
        rafId = requestAnimationFrame(tick);
        return;
      }
      if (!lastTs) lastTs = ts;
      var rawMs = ts - lastTs;
      lastTs = ts;

      // 自适应防卡顿守护：仅当真实设备连续掉帧时温和回调内部渲染比例，好设备始终保持高清满帧
      if (rawMs > 28 && rawMs < 140 && qualityScale > 0.68) {
        slowFrameStreak++;
        if (slowFrameStreak >= 16) {
          qualityScale = Math.max(0.68, qualityScale * 0.86);
          slowFrameStreak = 0;
          resizeCanvas();
        }
      } else {
        slowFrameStreak = Math.max(0, slowFrameStreak - 1);
      }

      var dt = Math.min(0.05, Math.max(0.004, rawMs / 1000));
      renderWebGL(dt);
      rafId = requestAnimationFrame(tick);
    }

    function wakeCosmos() {
      if (document.hidden || cosmosPaused) return;
      if (!rafId) {
        lastTs = 0;
        diag.running = true;
        rafId = requestAnimationFrame(tick);
      }
    }

    var resizeTimer = 0;
    window.addEventListener('resize', function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        resizeCanvas();
        renderWebGL(0.016);
      }, 100);
    });

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) stopCosmos();
      else wakeCosmos();
    });

    // 监听全站「地球 ⇄ 黑洞」主题切换：实时在 WebGL 内平滑形变昼夜黑洞！
    window.addEventListener('crystal-theme-change', function (e) {
      var isLight = e && e.detail ? e.detail.theme === 'light' : document.documentElement.getAttribute('data-theme') === 'light';
      themeLightTarget = isLight ? 1.0 : 0.0;
      if (cosmosPaused) {
        themeLightCur = themeLightTarget;
        renderWebGL(0.016);
      } else {
        wakeCosmos();
      }
    });

    bindCosmosInteractions(renderWebGL, wakeCosmos, stopCosmos);

    resizeCanvas();
    renderWebGL(0.016);
    canvas.classList.add('is-ready');
    if (!cosmosPaused) wakeCosmos();
  }

  /* 极端无 WebGL 环境下的 2D 柔光黑洞降级 */
  function initFallback2D() {
    diag.renderer = '2d-fallback';
    var ctx = canvas.getContext('2d');
    if (!ctx) return;

    function drawStatic() {
      var w = window.innerWidth || 1280;
      var h = window.innerHeight || 800;
      canvas.width = w;
      canvas.height = h;
      var isLight = document.documentElement.getAttribute('data-theme') === 'light';
      var cx = w < 760 ? w * 0.5 : w * 0.64;
      var cy = w < 760 ? h * 0.34 : h * 0.46;
      var r = Math.min(w, h) * 0.11;

      ctx.fillStyle = isLight ? '#f5f8fd' : '#020307';
      ctx.fillRect(0, 0, w, h);

      var glow = ctx.createRadialGradient(cx, cy, r * 0.85, cx, cy, r * 4.2);
      glow.addColorStop(0, isLight ? 'rgba(56,139,253,0.36)' : 'rgba(255,214,158,0.42)');
      glow.addColorStop(0.28, isLight ? 'rgba(245,158,11,0.16)' : 'rgba(210,104,28,0.18)');
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);

      ctx.fillStyle = isLight ? '#0f172a' : '#000000';
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = isLight ? 'rgba(14,116,184,0.85)' : 'rgba(255,242,218,0.88)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(cx, cy, r * 3.1, r * 0.24, -0.14, 0, Math.PI * 2);
      ctx.stroke();
    }

    drawStatic();
    canvas.classList.add('is-ready');
    window.addEventListener('resize', drawStatic);
    window.addEventListener('crystal-theme-change', drawStatic);
  }

  function bindCosmosInteractions(renderOnce, wakeCosmos, stopCosmos) {
    if (heroEl) {
      function isInteractiveControl(target) {
        return target && target.closest && target.closest('a, button, .space-hero__body, .space-hero__bar');
      }

      window.addEventListener('pointermove', function (e) {
        var vw = window.innerWidth || 1;
        var vh = window.innerHeight || 1;
        hoverX = (e.clientX / vw) * 2 - 1;
        hoverY = (e.clientY / vh) * 2 - 1;
        hoverActive = true;

        if (isDraggingOrbit) {
          var dx = e.clientX - dragLastX;
          var dy = e.clientY - dragLastY;
          dragLastX = e.clientX;
          dragLastY = e.clientY;
          pointerMovedDist += Math.hypot(dx, dy);
          targetYaw -= dx * 0.0055;
          targetPitch = Math.max(-0.26, Math.min(0.44, targetPitch + dy * 0.0040));
          if (pointerMovedDist > 10) {
            isHolding = false;
          }
          if (cosmosPaused) renderOnce(0.016);
        }
      }, { passive: true });

      heroEl.addEventListener('pointerdown', function (e) {
        if (e.button > 0 || isInteractiveControl(e.target)) return;
        isDraggingOrbit = true;
        isHolding = true;
        dragLastX = e.clientX;
        dragLastY = e.clientY;
        pointerMovedDist = 0;
        heroEl.classList.add('is-grabbing');
        wakeCosmos();
      });

      window.addEventListener('pointerup', function () {
        if (!isDraggingOrbit && !isHolding) return;
        var wasTidalHold = isHolding && pointerMovedDist <= 10;
        isDraggingOrbit = false;
        isHolding = false;
        heroEl.classList.remove('is-grabbing');
        if (wasTidalHold) {
          pulseSurge = Math.max(pulseSurge, 0.90);
          if (cosmosPaused) renderOnce(0.016);
        }
      });
    }

    var surgeBtn = document.querySelector('[data-cosmos-action="surge"]');
    if (surgeBtn) {
      surgeBtn.addEventListener('click', function () {
        pulseSurge = 1.15;
        targetYaw += 0.42;
        if (cosmosPaused) renderOnce(0.016);
        else wakeCosmos();
      });
    }

    var resetBtn = document.querySelector('[data-cosmos-action="reset"]');
    if (resetBtn) {
      resetBtn.addEventListener('click', function () {
        targetYaw = 0.18;
        targetPitch = BASE_PITCH;
        pulseSurge = 0;
        if (cosmosPaused) renderOnce(0.016);
        else wakeCosmos();
      });
    }

    var pauseBtn = document.getElementById('cosmos-pause-btn');
    var pauseLabel = document.getElementById('cosmos-pause-label');
    if (pauseBtn) {
      pauseBtn.setAttribute('aria-pressed', cosmosPaused ? 'true' : 'false');
      if (pauseLabel) pauseLabel.textContent = cosmosPaused ? '恢复运转' : '暂停运转';
      pauseBtn.addEventListener('click', function () {
        cosmosPaused = !cosmosPaused;
        diag.paused = cosmosPaused;
        pauseBtn.setAttribute('aria-pressed', cosmosPaused ? 'true' : 'false');
        if (pauseLabel) pauseLabel.textContent = cosmosPaused ? '恢复运转' : '暂停运转';
        if (cosmosPaused) stopCosmos();
        else wakeCosmos();
      });
    }
  }

  // 延后到首帧文字与排版绘制完成后再创建 WebGL 并异步并行编译，彻底消除移动端切进外星仔页 1–2 秒顿帧
  requestAnimationFrame(function () {
    setTimeout(initCosmos, 40);
  });

  /* ------------------------------------------------------------------
   * 2. 网页最底部：零穿模星轨 3D 好评轮盘（持续丝滑自动公转 + 拖拽甩动惯性 + 居中细读柔和减速 + 灯箱）
   * ------------------------------------------------------------------ */
  var wheelStage = document.getElementById('wheel-stage');
  var wheelTrack = document.getElementById('wheel-track');
  var wheelDots = document.getElementById('wheel-dots');
  var wheelCounter = document.getElementById('wheel-counter');
  var prevWheelBtn = document.getElementById('wheel-prev');
  var nextWheelBtn = document.getElementById('wheel-next');
  var autoplayBtn = document.getElementById('wheel-autoplay-btn');
  var autoplayLabel = document.getElementById('wheel-autoplay-label');
  var filterBtns = Array.prototype.slice.call(document.querySelectorAll('[data-wheel-filter]'));
  var allCards = wheelTrack ? Array.prototype.slice.call(wheelTrack.querySelectorAll('.wheel-card')) : [];

  var activeCards = allCards.slice();
  var wheelPos = 0;
  var wheelTarget = 0;
  var wheelMode = 'orbit'; // 'orbit' 持续丝滑自动公转 | 'snap' 手动点选/拖拽阻尼定位后恢复公转
  var wheelSpeed = 0.30;   // 约 3.3 秒丝滑流转过一张卡片，入屏即动绝不呆滞
  var wheelSpeedCur = 0.30;
  var wheelResumeAt = 0;
  var wheelLastTs = 0;
  var wheelLastIdx = -1;
  var wheelRaf = 0;
  var wheelAutoplay = !reduceMotion;
  var wheelCenterHover = false;
  var wheelInView = false;
  var wheelDragging = false;
  var wDragStartX = 0;
  var wDragStartPos = 0;
  var wDragMoved = 0;
  var wDragLastX = 0;
  var wDragLastTs = 0;
  var wDragVel = 0;
  var lbOpen = false;

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function mod(n, m) {
    return ((n % m) + m) % m;
  }

  function shortestDelta(idx, center, count) {
    var d = idx - center;
    var half = count * 0.5;
    while (d > half) d -= count;
    while (d < -half) d += count;
    return d;
  }

  function smoothstep(edge0, edge1, x) {
    var t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
  }

  function rebuildDots() {
    if (!wheelDots) return;
    wheelDots.innerHTML = '';
    activeCards.forEach(function (card, i) {
      var dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'wheel-dot';
      dot.setAttribute('role', 'tab');
      dot.setAttribute('aria-label', '切换到第 ' + (i + 1) + ' 条好评');
      dot.addEventListener('click', function () {
        goToIndex(i);
      });
      wheelDots.appendChild(dot);
    });
    wheelLastIdx = -1;
  }

  function syncWheelUI(force) {
    var count = activeCards.length;
    if (!count) return;
    var idx = mod(Math.round(wheelMode === 'snap' ? wheelTarget : wheelPos), count);
    if (!force && idx === wheelLastIdx) return;
    wheelLastIdx = idx;
    diag.wheelIndex = idx;
    diag.wheelTotal = count;
    if (wheelCounter) {
      wheelCounter.textContent = pad2(idx + 1) + ' / ' + pad2(count);
    }
    if (wheelDots) {
      var dots = wheelDots.children;
      for (var i = 0; i < dots.length; i++) {
        var on = i === idx;
        dots[i].classList.toggle('is-active', on);
        dots[i].setAttribute('aria-selected', on ? 'true' : 'false');
      }
    }
  }

  function layoutWheel() {
    var count = activeCards.length;
    if (!count || !wheelStage) return;
    var sw = wheelStage.clientWidth || 960;
    var isSmall = sw < 640;
    var baseGap = isSmall ? Math.min(172, sw * 0.48) : Math.min(246, sw * 0.275);
    var maxVisible = isSmall ? 2.25 : 2.75;

    var centerNorm = mod(wheelPos, count);
    var nearestIdx = mod(Math.round(wheelPos), count);

    for (var i = 0; i < count; i++) {
      var card = activeCards[i];
      var d = shortestDelta(i, centerNorm, count);
      var absD = Math.abs(d);
      var st = card._wSt || (card._wSt = {
        hidden: false, z: '', pe: '', center: false,
        veilEl: card.querySelector('.wheel-card__veil'), lastVeil: ''
      });

      if (absD > maxVisible) {
        if (!st.hidden) {
          st.hidden = true;
          card.style.opacity = '0';
          card.style.visibility = 'hidden';
          card.style.pointerEvents = 'none';
          card.style.zIndex = '1';
          st.pe = 'none';
          st.z = '1';
          if (st.center) {
            st.center = false;
            card.classList.remove('is-center');
          }
        }
        continue;
      }
      if (st.hidden) {
        st.hidden = false;
        card.style.visibility = 'visible';
      }

      var sign = d < 0 ? -1 : 1;
      var spread = absD <= 1 ? absD : (1 + (absD - 1) * (isSmall ? 0.66 : 0.72));
      var tx = sign * baseGap * spread;
      var ty = Math.min(34, absD * absD * (isSmall ? 11 : 10) + absD * 5);
      var rotY = -sign * Math.min(isSmall ? 18 : 22, absD * (isSmall ? 12 : 13.5));
      var sc = Math.max(0.68, 1 - absD * (isSmall ? 0.15 : 0.128));

      var edgeFadeStart = isSmall ? 1.55 : 1.95;
      var op = 1 - smoothstep(edgeFadeStart, maxVisible, absD);
      var veilVal = Math.min(0.72, smoothstep(0.08, 1.85, absD) * 0.68);
      var veilStr = veilVal.toFixed(2);

      card.style.transform =
        'translate3d(' + tx.toFixed(1) + 'px,' + ty.toFixed(1) + 'px,0) ' +
        'perspective(1200px) rotateY(' + rotY.toFixed(2) + 'deg) scale(' + sc.toFixed(3) + ')';
      card.style.opacity = op.toFixed(3);

      if (st.veilEl && veilStr !== st.lastVeil) {
        st.lastVeil = veilStr;
        st.veilEl.style.opacity = veilStr;
      }

      var nextZ = String(200 - Math.round(absD * 40));
      if (nextZ !== st.z) {
        st.z = nextZ;
        card.style.zIndex = nextZ;
      }
      var nextPe = absD < 1.85 ? 'auto' : 'none';
      if (nextPe !== st.pe) {
        st.pe = nextPe;
        card.style.pointerEvents = nextPe;
      }
      var nextCenter = i === nearestIdx && absD < 0.42;
      if (nextCenter !== st.center) {
        st.center = nextCenter;
        card.classList.toggle('is-center', nextCenter);
      }
    }
  }

  function stopWheelLoop() {
    if (wheelRaf) {
      cancelAnimationFrame(wheelRaf);
      wheelRaf = 0;
    }
    wheelLastTs = 0;
  }

  function stepWheel(ts) {
    wheelRaf = 0;
    if (!wheelInView || document.hidden || lbOpen || activeCards.length <= 1) {
      wheelLastTs = 0;
      return;
    }
    if (!wheelDragging && wheelLastTs && (ts - wheelLastTs) < 15.5) {
      wheelRaf = requestAnimationFrame(stepWheel);
      return;
    }
    if (!wheelLastTs) wheelLastTs = ts;
    var dt = Math.min(0.05, Math.max(0.004, (ts - wheelLastTs) / 1000));
    wheelLastTs = ts;

    if (wheelDragging) {
      layoutWheel();
      syncWheelUI(false);
      wheelRaf = requestAnimationFrame(stepWheel);
      return;
    }

    var now = performance.now();
    if (wheelMode === 'snap') {
      var diff = wheelTarget - wheelPos;
      if (Math.abs(diff) < 0.0015) {
        wheelPos = wheelTarget;
        layoutWheel();
        syncWheelUI(false);
        if (wheelAutoplay && !wheelCenterHover) {
          if (now >= wheelResumeAt) {
            wheelMode = 'orbit';
            wheelSpeedCur = 0.03;
          }
          wheelRaf = requestAnimationFrame(stepWheel);
        }
        return;
      }
      wheelPos += diff * (1 - Math.exp(-dt * 8.5));
      layoutWheel();
      syncWheelUI(false);
      wheelRaf = requestAnimationFrame(stepWheel);
      return;
    }

    // 持续丝滑自动公转模式：仅桌面鼠标精准停在居中卡片上细读时柔和减速停驻
    var targetSpd = (wheelAutoplay && !wheelCenterHover) ? wheelSpeed : 0;
    wheelSpeedCur += (targetSpd - wheelSpeedCur) * (1 - Math.exp(-dt * 5.0));

    if (wheelSpeedCur < 0.001 && targetSpd === 0) {
      wheelSpeedCur = 0;
      wheelTarget = Math.round(wheelPos);
      if (Math.abs(wheelTarget - wheelPos) > 0.002) {
        wheelPos += (wheelTarget - wheelPos) * (1 - Math.exp(-dt * 7.5));
        layoutWheel();
        syncWheelUI(false);
        wheelRaf = requestAnimationFrame(stepWheel);
      } else {
        wheelPos = wheelTarget;
        layoutWheel();
        syncWheelUI(true);
      }
      return;
    }

    wheelPos += wheelSpeedCur * dt;
    wheelTarget = wheelPos;
    layoutWheel();
    syncWheelUI(false);
    wheelRaf = requestAnimationFrame(stepWheel);
  }

  function wakeWheel() {
    if (!wheelInView || document.hidden || lbOpen || activeCards.length <= 1) return;
    if (!wheelRaf) {
      wheelLastTs = 0;
      wheelRaf = requestAnimationFrame(stepWheel);
    }
  }

  function goToDelta(delta) {
    if (!activeCards.length) return;
    wheelMode = 'snap';
    wheelTarget = Math.round(wheelPos) + delta;
    wheelResumeAt = performance.now() + 1600;
    syncWheelUI(true);
    wakeWheel();
  }

  function goToIndex(idx) {
    var count = activeCards.length;
    if (!count) return;
    var cur = mod(Math.round(wheelPos), count);
    var delta = shortestDelta(idx, cur, count);
    goToDelta(delta);
  }

  function applyWheelFilter(cat, activeBtn) {
    activeCards = [];
    allCards.forEach(function (card) {
      var hit = cat === 'all' || card.getAttribute('data-category') === cat;
      card.hidden = !hit;
      card.style.visibility = hit ? 'visible' : 'hidden';
      if (card._wSt) {
        card._wSt.hidden = false;
        card._wSt.z = '';
        card._wSt.pe = '';
        card._wSt.center = false;
        card._wSt.lastVeil = '';
      }
      if (hit) activeCards.push(card);
    });
    filterBtns.forEach(function (b) {
      var on = b === activeBtn;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    wheelPos = 0;
    wheelTarget = 0;
    wheelMode = wheelAutoplay ? 'orbit' : 'snap';
    wheelSpeedCur = wheelAutoplay ? wheelSpeed : 0;
    rebuildDots();
    syncWheelUI(true);
    layoutWheel();
    wakeWheel();
  }

  if (wheelStage && allCards.length) {
    rebuildDots();
    syncWheelUI(true);
    layoutWheel();

    if (prevWheelBtn) prevWheelBtn.addEventListener('click', function () { goToDelta(-1); });
    if (nextWheelBtn) nextWheelBtn.addEventListener('click', function () { goToDelta(1); });

    if (autoplayBtn) {
      autoplayBtn.setAttribute('aria-pressed', wheelAutoplay ? 'false' : 'true');
      if (autoplayLabel) autoplayLabel.textContent = wheelAutoplay ? '暂停轮盘' : '自动播放';
      autoplayBtn.addEventListener('click', function () {
        wheelAutoplay = !wheelAutoplay;
        diag.wheelAutoplay = wheelAutoplay;
        autoplayBtn.setAttribute('aria-pressed', wheelAutoplay ? 'false' : 'true');
        if (autoplayLabel) autoplayLabel.textContent = wheelAutoplay ? '暂停轮盘' : '自动播放';
        if (wheelAutoplay) {
          wheelMode = 'orbit';
          wheelResumeAt = 0;
          wakeWheel();
        } else {
          wheelMode = 'snap';
          wheelTarget = Math.round(wheelPos);
          wakeWheel();
        }
      });
    }

    filterBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        applyWheelFilter(btn.getAttribute('data-wheel-filter') || 'all', btn);
      });
    });

    // 仅桌面鼠标精准停在居中焦点卡细读时才柔和减速停驻，绝不因触屏或普通划过误冻整个轮盘
    allCards.forEach(function (card) {
      card.addEventListener('pointerenter', function (e) {
        if (e && e.pointerType === 'touch') return;
        if (card.classList.contains('is-center')) {
          wheelCenterHover = true;
        }
      });
      card.addEventListener('pointerleave', function (e) {
        if (e && e.pointerType === 'touch') return;
        if (wheelCenterHover) {
          wheelCenterHover = false;
          if (wheelAutoplay && wheelMode === 'orbit') wakeWheel();
        }
      });
    });

    wheelStage.addEventListener('pointerleave', function (e) {
      if (e && e.pointerType === 'touch') return;
      if (wheelCenterHover) {
        wheelCenterHover = false;
        if (wheelAutoplay && wheelMode === 'orbit') wakeWheel();
      }
    });

    wheelStage.addEventListener('pointerdown', function (e) {
      if (e.button > 0) return;
      wheelDragging = true;
      wDragStartX = e.clientX;
      wDragLastX = e.clientX;
      wDragLastTs = performance.now();
      wDragVel = 0;
      wDragStartPos = wheelPos;
      wDragMoved = 0;
      wheelStage.classList.add('is-dragging');
      wakeWheel();
    });

    window.addEventListener('pointermove', function (e) {
      if (!wheelDragging) return;
      var now = performance.now();
      var dx = e.clientX - wDragStartX;
      var stepDx = e.clientX - wDragLastX;
      var stepDt = Math.max(8, now - wDragLastTs);
      var dragUnit = (wheelStage.clientWidth || 960) < 640 ? 190 : 250;
      wDragVel = (-stepDx / dragUnit) / (stepDt / 1000);
      wDragLastX = e.clientX;
      wDragLastTs = now;
      wDragMoved = Math.max(wDragMoved, Math.abs(dx));
      if (wDragMoved > 4) {
        wheelPos = wDragStartPos - dx / dragUnit;
        wheelTarget = wheelPos;
        layoutWheel();
        syncWheelUI(false);
      }
    }, { passive: true });

    function finishWheelDrag() {
      if (!wheelDragging) return;
      wheelDragging = false;
      wheelStage.classList.remove('is-dragging');
      var target = Math.round(wheelPos);
      if (wDragMoved > 14 && Math.abs(wDragVel) > 0.55) {
        var dir = wDragVel > 0 ? 1 : -1;
        if (target === Math.round(wDragStartPos)) {
          target = Math.round(wDragStartPos) + dir;
        }
      }
      wheelMode = 'snap';
      wheelTarget = target;
      wheelResumeAt = performance.now() + 1400;
      syncWheelUI(true);
      wakeWheel();
    }

    window.addEventListener('pointerup', finishWheelDrag);
    window.addEventListener('pointercancel', finishWheelDrag);

    allCards.forEach(function (card) {
      var btn = card.querySelector('.wheel-card__btn');
      if (!btn) return;
      btn.addEventListener('click', function () {
        if (wDragMoved > 10) {
          wDragMoved = 0;
          return;
        }
        var idx = activeCards.indexOf(card);
        if (idx < 0) return;
        var cur = mod(Math.round(wheelPos), activeCards.length);
        if (idx !== cur) {
          goToIndex(idx);
        } else {
          openLightbox(idx, btn);
        }
      });
    });

    wheelStage.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowLeft') { e.preventDefault(); goToDelta(-1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); goToDelta(1); }
    });

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) stopWheelLoop();
      else wakeWheel();
    });

    function checkWheelVisible() {
      var r = wheelStage.getBoundingClientRect();
      var vh = window.innerHeight || 900;
      var vis = r.bottom >= -120 && r.top <= vh + 120;
      if (vis !== wheelInView) {
        wheelInView = vis;
        if (wheelInView) {
          layoutWheel();
          wakeWheel();
        } else {
          stopWheelLoop();
        }
      }
    }

    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (entries) {
        wheelInView = !!(entries[0] && entries[0].isIntersecting);
        if (wheelInView) {
          layoutWheel();
          wakeWheel();
        } else {
          stopWheelLoop();
        }
      }, { rootMargin: '120px 0px', threshold: 0.01 }).observe(wheelStage);
    }
    window.addEventListener('scroll', checkWheelVisible, { passive: true });
    checkWheelVisible();

    window.addEventListener('resize', function () {
      layoutWheel();
    }, { passive: true });
  }

  /* ------------------------------------------------------------------
   * 3. 原生 <dialog closedby="any"> 高清大图灯箱
   * ------------------------------------------------------------------ */
  var dialog = document.getElementById('ab-lightbox');
  var lbImg = document.getElementById('ab-lightbox-img');
  var lbCap = document.getElementById('ab-lightbox-caption');
  var lbTag = document.getElementById('ab-lightbox-tag');
  var lbCounter = document.getElementById('ab-lightbox-counter');
  var lbIndex = 0;
  var lbTrigger = null;

  function renderLightbox(idx) {
    if (!activeCards.length || !lbImg) return;
    lbIndex = mod(idx, activeCards.length);
    var card = activeCards[lbIndex];
    lbImg.src = card.getAttribute('data-full-src') || '';
    var inner = card.querySelector('img');
    lbImg.alt = (inner && inner.alt) || card.getAttribute('data-caption') || '';
    if (lbCap) lbCap.textContent = card.getAttribute('data-caption') || '';
    if (lbTag) lbTag.textContent = card.getAttribute('data-tag') || '';
    if (lbCounter) lbCounter.textContent = pad2(lbIndex + 1) + ' / ' + pad2(activeCards.length);
  }

  function openLightbox(idx, trigger) {
    if (!dialog || !activeCards.length) return;
    lbTrigger = trigger;
    lbOpen = true;
    stopWheelLoop();
    renderLightbox(idx);
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  }

  if (dialog) {
    var closeBtn = dialog.querySelector('[data-ab-close]');
    var prevLb = dialog.querySelector('[data-ab-prev]');
    var nextLb = dialog.querySelector('[data-ab-next]');

    if (closeBtn) closeBtn.addEventListener('click', function () { dialog.close(); });
    if (prevLb) prevLb.addEventListener('click', function () { renderLightbox(lbIndex - 1); });
    if (nextLb) nextLb.addEventListener('click', function () { renderLightbox(lbIndex + 1); });

    dialog.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowLeft') { e.preventDefault(); renderLightbox(lbIndex - 1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); renderLightbox(lbIndex + 1); }
    });

    dialog.addEventListener('close', function () {
      lbOpen = false;
      wakeWheel();
      if (lbTrigger && typeof lbTrigger.focus === 'function') {
        try { lbTrigger.focus({ preventScroll: true }); } catch (err) { /* ignore */ }
      }
    });

    if (!('closedBy' in HTMLDialogElement.prototype)) {
      dialog.addEventListener('click', function (event) {
        if (event.target !== dialog) return;
        var rect = dialog.getBoundingClientRect();
        var inside = (
          rect.top <= event.clientY &&
          event.clientY <= rect.top + rect.height &&
          rect.left <= event.clientX &&
          event.clientX <= rect.left + rect.width
        );
        if (!inside) dialog.close();
      });
    }
  }

  /* ------------------------------------------------------------------
   * 4. SHA-256 一键复制
   * ------------------------------------------------------------------ */
  var copyBtns = Array.prototype.slice.call(document.querySelectorAll('[data-ab-copy]'));
  copyBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      var val = btn.getAttribute('data-ab-copy') || '';
      if (!val) return;
      function done(ok) {
        showToast(ok ? '已复制 SHA-256 校验值' : '复制失败，请手动复制');
      }
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(val).then(function () { done(true); }, function () { done(false); });
      } else {
        var ta = document.createElement('textarea');
        ta.value = val;
        ta.setAttribute('readonly', '');
        ta.style.cssText = 'position:fixed;opacity:0';
        document.body.appendChild(ta);
        ta.select();
        try { done(document.execCommand('copy')); } catch (e) { done(false); }
        ta.remove();
      }
    });
  });

  /* ------------------------------------------------------------------
   * 5. 全屏无序飞行小组件：外星仔开着星环飞船随机自由穿梭 + 边飞边说 + 按住拖动随便飞
   * ------------------------------------------------------------------ */
  var airspace = document.getElementById('alien-airspace');
  if (airspace && airspace.parentNode !== document.body) {
    document.body.appendChild(airspace);
  }
  var roamerWrap = document.getElementById('alien-roamer-wrap');
  var roamer = document.getElementById('alien-roamer');
  var whisperEl = document.getElementById('alien-whisper');
  var whisperTextEl = document.getElementById('alien-whisper-text');
  var trailLayer = document.getElementById('alien-trail-layer');

  if (roamer && roamerWrap) {
    var rW = window.innerWidth || 1280;
    var rH = window.innerHeight || 800;

    // 初始落在黑洞附近开阔星空中，自然融入画面不遮挡主标题与名片
    var rx = rW < 760 ? rW * 0.66 : rW * 0.68;
    var ry = rW < 760 ? rH * 0.20 : rH * 0.28;
    var rvx = (Math.random() - 0.5) * 90;
    var rvy = (Math.random() - 0.5) * 70;
    var rTilt = 0;
    var rDepthPhase = Math.random() * Math.PI * 2;
    var rBobPhase = Math.random() * Math.PI * 2;

    // 无序飞行状态机：随机航点 + 游走扰动角 + 随机冲刺/悬停/切向拐弯
    var wanderAngle = Math.random() * Math.PI * 2;
    var wpX = rx;
    var wpY = ry;
    var wpTimer = 0;
    var cruiseSpeed = 125;
    var hoverPause = 0;
    var boostTimer = 0;

    // 拖拽与抛甩状态
    var rDragging = false;
    var rDragDownX = 0;
    var rDragDownY = 0;
    var rDragMoved = 0;
    var rCapturedId = null;
    var rSuppressClick = false;
    var rDragOffX = 0;
    var rDragOffY = 0;
    var rLastPtrX = 0;
    var rLastPtrY = 0;
    var rLastPtrTs = 0;
    var rThrowVx = 0;
    var rThrowVy = 0;
    var rFreeGlide = 0;

    // 边飞边说轻盈微频播报节奏（始终紧扣「外星仔加速器自动看广告开源免费」）
    var WHISPER_LINES = [
      '外星仔加速器自动看广告 · <em>开源免费</em>',
      '外星仔加速器自动看广告，<em>开源免费</em>',
      '外星仔加速器 · 自动看广告<em>永久开源免费</em>',
      '外星仔加速器自动看广告 · <em>开源免费</em>'
    ];
    var whisperIdx = 0;
    var whisperVisible = true;
    var whisperTimer = 4.6;

    function setWhisperHtml(html) {
      if (whisperTextEl) whisperTextEl.innerHTML = html;
    }

    function showWhisper(html, duration) {
      if (!whisperEl) return;
      if (html) setWhisperHtml(html);
      whisperVisible = true;
      whisperTimer = duration || 4.8;
      whisperEl.classList.add('is-visible');
    }

    function hideWhisper(quietSec) {
      if (!whisperEl) return;
      whisperVisible = false;
      whisperTimer = quietSec || 1.3;
      whisperEl.classList.remove('is-visible');
    }

    function pickRandomWaypoint(avoidNear) {
      var padX = rW < 760 ? 64 : 110;
      var padY = rW < 760 ? 84 : 96;
      var minX = padX;
      var maxX = Math.max(minX + 60, rW - padX);
      var minY = padY;
      var maxY = Math.max(minY + 60, rH - padY);
      var candX = minX + Math.random() * (maxX - minX);
      var candY = minY + Math.random() * (maxY - minY);

      for (var tries = 0; tries < 5; tries++) {
        var dist = Math.hypot(candX - rx, candY - ry);
        if (!avoidNear || dist > Math.min(rW, rH) * 0.24) break;
        candX = minX + Math.random() * (maxX - minX);
        candY = minY + Math.random() * (maxY - minY);
      }

      wpX = candX;
      wpY = candY;
      cruiseSpeed = 88 + Math.random() * 145;
      wpTimer = 1.6 + Math.random() * 2.9;
      hoverPause = Math.random() < 0.24 ? (0.45 + Math.random() * 0.65) : 0;
    }

    pickRandomWaypoint(false);

    // 预建 10 颗固定池深空星尘尾迹（零 GC）
    var TRAIL_N = 10;
    var trailPool = [];
    var trailIdx = 0;
    var trailEmitTimer = 0;
    if (trailLayer) {
      for (var t = 0; t < TRAIL_N; t++) {
        var dot = document.createElement('span');
        dot.className = 'alien-trail-dot';
        trailLayer.appendChild(dot);
        trailPool.push({ el: dot, x: rx, y: ry, life: 0 });
      }
    }

    function emitTrail(x, y) {
      if (!trailPool.length) return;
      var p = trailPool[trailIdx];
      trailIdx = (trailIdx + 1) % TRAIL_N;
      p.x = x + (Math.random() - 0.5) * 6;
      p.y = y + 20 + (Math.random() - 0.5) * 5;
      p.life = 1.0;
    }

    function updateTrail(dt) {
      for (var i = 0; i < trailPool.length; i++) {
        var p = trailPool[i];
        if (p.life <= 0) {
          if (p.visible) {
            p.visible = false;
            p.el.style.opacity = '0';
          }
          continue;
        }
        p.visible = true;
        p.life = Math.max(0, p.life - dt * 1.95);
        var sc = 0.35 + p.life * 0.85;
        p.el.style.transform = 'translate3d(' + p.x.toFixed(1) + 'px,' + p.y.toFixed(1) + 'px,0) scale(' + sc.toFixed(2) + ')';
        p.el.style.opacity = (p.life * 0.62).toFixed(3);
      }
    }

    function clampShipBounds() {
      var padX = 48;
      var padY = 52;
      if (rx < padX) { rx = padX; rvx = Math.abs(rvx) * 0.72 + 25; }
      else if (rx > rW - padX) { rx = rW - padX; rvx = -Math.abs(rvx) * 0.72 - 25; }
      if (ry < padY) { ry = padY; rvy = Math.abs(rvy) * 0.72 + 20; }
      else if (ry > rH - padY) { ry = rH - padY; rvy = -Math.abs(rvy) * 0.72 - 20; }
    }

    var wBelow = false, wLeft = false, wRight = false;
    function updateWhisperAnchor() {
      if (!whisperEl) return;
      var nb = ry < 118;
      var edgeX = rW < 760 ? 128 : 168;
      var nl = rx < edgeX;
      var nr = rx > rW - edgeX;
      if (nb !== wBelow) { wBelow = nb; whisperEl.classList.toggle('is-below', nb); }
      if (nl !== wLeft) { wLeft = nl; whisperEl.classList.toggle('is-left', nl); }
      if (nr !== wRight) { wRight = nr; whisperEl.classList.toggle('is-right', nr); }
    }

    function renderRoamerTransform(bobY, depthScale) {
      var sc = depthScale || 1;
      roamerWrap.style.transform = 'translate3d(' + rx.toFixed(1) + 'px,' + (ry + (bobY || 0)).toFixed(1) + 'px,0)';
      roamer.style.transform = 'rotate(' + rTilt.toFixed(1) + 'deg) scale(' + sc.toFixed(3) + ')';
      updateWhisperAnchor();
    }

    var rRaf = 0;
    var rLastTs = 0;

    function stepRoamer(ts) {
      rRaf = 0;
      if (document.hidden) {
        rLastTs = 0;
        return;
      }
      if (!rDragging && rLastTs && (ts - rLastTs) < 15.5) {
        rRaf = requestAnimationFrame(stepRoamer);
        return;
      }
      if (!rLastTs) rLastTs = ts;
      var dt = Math.min(0.05, Math.max(0.004, (ts - rLastTs) / 1000));
      rLastTs = ts;

      rBobPhase += dt * 2.4;
      rDepthPhase += dt * 0.42;

      if (!rDragging && !reduceMotion && whisperEl) {
        whisperTimer -= dt;
        if (whisperTimer <= 0) {
          if (whisperVisible) {
            hideWhisper(1.15 + Math.random() * 1.15);
          } else {
            whisperIdx = (whisperIdx + 1) % WHISPER_LINES.length;
            showWhisper(WHISPER_LINES[whisperIdx], 4.4 + Math.random() * 1.6);
          }
        }
      }

      if (rDragging) {
        var dragTilt = Math.max(-26, Math.min(26, rThrowVx * 0.030));
        rTilt += (dragTilt - rTilt) * (1 - Math.exp(-dt * 14));
        trailEmitTimer += dt;
        if (trailEmitTimer > 0.045) {
          trailEmitTimer = 0;
          emitTrail(rx, ry);
        }
        updateTrail(dt);
        renderRoamerTransform(0, 1.04);
        diag.roamer = { x: Math.round(rx), y: Math.round(ry), dragging: true, whisper: whisperTextEl ? whisperTextEl.textContent : '' };
        rRaf = requestAnimationFrame(stepRoamer);
        return;
      }

      if (rFreeGlide > 0) {
        rFreeGlide = Math.max(0, rFreeGlide - dt);
        rx += rvx * dt;
        ry += rvy * dt;
        var damp = Math.exp(-dt * 2.0);
        rvx *= damp;
        rvy *= damp;
        clampShipBounds();
        if (rFreeGlide === 0) {
          pickRandomWaypoint(true);
        }
        trailEmitTimer += dt;
        if (trailEmitTimer > 0.055 && Math.hypot(rvx, rvy) > 55) {
          trailEmitTimer = 0;
          emitTrail(rx, ry);
        }
      } else if (!reduceMotion) {
        // 真正的无序自由飞行：随机航点 + 游走角随机扰动 + 偶发轻悬停与跃迁变向
        wpTimer -= dt;
        var dx = wpX - rx;
        var dy = wpY - ry;
        var distToWp = Math.hypot(dx, dy);

        if (wpTimer <= 0 || distToWp < 58) {
          pickRandomWaypoint(true);
          dx = wpX - rx;
          dy = wpY - ry;
          distToWp = Math.max(1, Math.hypot(dx, dy));
        }

        wanderAngle += (Math.random() - 0.5) * 4.8 * dt;
        var desiredSpeed = hoverPause > 0 ? 22 : (boostTimer > 0 ? 290 : cruiseSpeed);
        if (hoverPause > 0) hoverPause = Math.max(0, hoverPause - dt);
        if (boostTimer > 0) boostTimer = Math.max(0, boostTimer - dt);

        var dirX = dx / Math.max(1, distToWp);
        var dirY = dy / Math.max(1, distToWp);
        var steerX = dirX * desiredSpeed + Math.cos(wanderAngle) * 58;
        var steerY = dirY * desiredSpeed + Math.sin(wanderAngle) * 52;

        var margin = 95;
        if (rx < margin) steerX += (margin - rx) * 1.4;
        else if (rx > rW - margin) steerX -= (rx - (rW - margin)) * 1.4;
        if (ry < margin) steerY += (margin - ry) * 1.4;
        else if (ry > rH - margin) steerY -= (ry - (rH - margin)) * 1.4;

        var turnRate = boostTimer > 0 ? 4.2 : 1.75;
        rvx += (steerX - rvx) * (1 - Math.exp(-dt * turnRate));
        rvy += (steerY - rvy) * (1 - Math.exp(-dt * turnRate));

        rx += rvx * dt;
        ry += rvy * dt;
        clampShipBounds();

        trailEmitTimer += dt;
        var spd = Math.hypot(rvx, rvy);
        if (trailEmitTimer > (spd > 150 ? 0.07 : 0.13)) {
          trailEmitTimer = 0;
          emitTrail(rx, ry);
        }
      }

      var targetTilt = Math.max(-22, Math.min(22, rvx * 0.088));
      rTilt += (targetTilt - rTilt) * (1 - Math.exp(-dt * 6.5));
      var bob = reduceMotion ? 0 : Math.sin(rBobPhase) * 4.0;
      var depthScale = reduceMotion ? 1 : (0.95 + Math.sin(rDepthPhase) * 0.07);
      updateTrail(dt);
      renderRoamerTransform(bob, depthScale);

      diag.roamer = {
        x: Math.round(rx),
        y: Math.round(ry),
        dragging: false,
        whisperVisible: whisperVisible,
        whisper: whisperTextEl ? whisperTextEl.textContent : ''
      };
      if (!reduceMotion || rFreeGlide > 0) {
        rRaf = requestAnimationFrame(stepRoamer);
      }
    }

    function wakeRoamer() {
      if (document.hidden) return;
      if (!rRaf) {
        rLastTs = 0;
        rRaf = requestAnimationFrame(stepRoamer);
      }
    }

    roamer.addEventListener('pointerdown', function (e) {
      if (e.button > 0) return;
      e.stopPropagation();
      rDragging = true;
      rDragDownX = e.clientX;
      rDragDownY = e.clientY;
      rDragMoved = 0;
      rCapturedId = null;
      rSuppressClick = false;
      rDragOffX = rx - e.clientX;
      rDragOffY = ry - e.clientY;
      rLastPtrX = e.clientX;
      rLastPtrY = e.clientY;
      rLastPtrTs = performance.now();
      rThrowVx = 0;
      rThrowVy = 0;
      wakeRoamer();
    });

    window.addEventListener('pointermove', function (e) {
      if (!rDragging) return;
      var moved = Math.hypot(e.clientX - rDragDownX, e.clientY - rDragDownY);
      if (moved > rDragMoved) rDragMoved = moved;
      if (rDragMoved > 4 && rCapturedId === null) {
        rCapturedId = e.pointerId;
        roamer.classList.add('is-dragging');
        showWhisper('外星仔加速器自动看广告 · <em>开源免费</em>', 5.0);
        try { roamer.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      }
      if (rDragMoved <= 4) return;
      var now = performance.now();
      var dtMs = Math.max(8, now - rLastPtrTs);
      rThrowVx = ((e.clientX - rLastPtrX) / dtMs) * 1000;
      rThrowVy = ((e.clientY - rLastPtrY) / dtMs) * 1000;
      rLastPtrX = e.clientX;
      rLastPtrY = e.clientY;
      rLastPtrTs = now;

      rx = e.clientX + rDragOffX;
      ry = e.clientY + rDragOffY;
      clampShipBounds();
      renderRoamerTransform(0, 1.04);
    });

    function finishRoamerDrag(e) {
      if (!rDragging) return;
      rDragging = false;
      roamer.classList.remove('is-dragging');
      if (rCapturedId !== null) {
        try { roamer.releasePointerCapture(rCapturedId); } catch (err) { /* ignore */ }
        rCapturedId = null;
      }

      if (rDragMoved > 7) {
        rSuppressClick = true;
        rvx = Math.max(-880, Math.min(880, rThrowVx * 0.55));
        rvy = Math.max(-880, Math.min(880, rThrowVy * 0.55));
        rFreeGlide = 1.45;
        wakeRoamer();
      }
    }

    window.addEventListener('pointerup', finishRoamerDrag);
    window.addEventListener('pointercancel', finishRoamerDrag);

    // 轻点飞船：轻快随机加速拐弯 + 刷新播报（无笨重弹窗）
    roamer.addEventListener('click', function (e) {
      e.stopPropagation();
      if (rSuppressClick) {
        rSuppressClick = false;
        return;
      }
      pickRandomWaypoint(true);
      hoverPause = 0;
      boostTimer = 0.65;
      whisperIdx = (whisperIdx + 1) % WHISPER_LINES.length;
      showWhisper(WHISPER_LINES[whisperIdx], 4.8);
      emitTrail(rx, ry);
      wakeRoamer();
    });

    window.addEventListener('resize', function () {
      rW = window.innerWidth || 1280;
      rH = window.innerHeight || 800;
      clampShipBounds();
      renderRoamerTransform(0, 1);
    });

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        if (rRaf) { cancelAnimationFrame(rRaf); rRaf = 0; }
      } else {
        wakeRoamer();
      }
    });

    renderRoamerTransform(0, 1);
    wakeRoamer();
  }
})();

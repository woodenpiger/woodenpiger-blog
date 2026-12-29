/*!
 * Crystal · intro-starfish.js
 * 深海星幕开屏引擎（零外部依赖，HiDPI 自适应，退场自动彻底销毁）：
 *   1. 3D 有机生物荧光粒子线条海星（DeepSeek 式克制网格连线 + 空间雾波“若隐若现” + 神经光脉 + 鼠标视差）
 *   2. 屏幕边缘从下到上流动虹彩光效（底边点亮 → 左右贴边自下而上涌升 + 同步掀幕露博客 → 顶部汇合围合消散）
 */
(function () {
  'use strict';

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function smoothstep(a, b, x) {
    var t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  }
  function easeOutCubic(t) { return 1 - Math.pow(1 - clamp(t, 0, 1), 3); }
  function easeInOutCubic(t) {
    t = clamp(t, 0, 1);
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  /* ==========================================================================
   * 3D 有机五腕海星拓扑构建（圆润弯曲触腕 + 背脊线 + 预计算三角连线网，零闪烁）
   * ========================================================================== */
  function starfishRadius(theta) {
    var arm = 0.5 + 0.5 * Math.cos(5 * theta);
    return 0.25 + 0.75 * Math.pow(arm, 1.52);
  }

  function buildStarfishModel(isMobile) {
    var nodes = [];
    var edges = [];

    var shells = isMobile
      ? [
          { r: 0.18, n: 15 },
          { r: 0.38, n: 25 },
          { r: 0.60, n: 40 },
          { r: 0.80, n: 55 },
          { r: 1.00, n: 75 }
        ]
      : [
          { r: 0.16, n: 15 },
          { r: 0.33, n: 25 },
          { r: 0.50, n: 40 },
          { r: 0.68, n: 55 },
          { r: 0.85, n: 70 },
          { r: 1.00, n: 95 }
        ];

    nodes.push({
      bx: 0, by: 0, bz: 0.24,
      rNorm: 0, armIdx: -1,
      size: 2.1, isRim: false, isSpine: true
    });

    for (var s = 0; s < shells.length; s++) {
      var sh = shells[s];
      var startIdx = nodes.length;
      var isRim = s === shells.length - 1;
      for (var i = 0; i < sh.n; i++) {
        var theta = (Math.PI * 2 * i) / sh.n;
        var baseR = starfishRadius(theta);
        var armFactor = 0.5 + 0.5 * Math.cos(5 * theta);
        var armIdx = Math.floor((((theta + Math.PI / 5) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) / (Math.PI * 2 / 5)) % 5;

        var curl = 0.11 * sh.r * sh.r * Math.sin(armIdx * 1.8 + 0.7);
        var ang = theta + curl;

        var jitter = isRim ? 0 : (Math.sin(i * 12.9898 + s * 78.233) * 0.018);
        var rr = baseR * sh.r * (1 + jitter);
        var bx = Math.cos(ang) * rr;
        var by = Math.sin(ang) * rr;

        var dome = Math.pow(Math.max(0, 1 - sh.r * sh.r), 0.68);
        var ridge = 0.42 + 0.58 * Math.pow(armFactor, 1.3);
        var bz = dome * ridge * 0.24;

        nodes.push({
          bx: bx, by: by, bz: bz,
          rNorm: sh.r,
          armIdx: armIdx,
          size: isRim ? 1.55 : (1.15 + ridge * 0.85),
          isRim: isRim,
          isSpine: armFactor > 0.94
        });
      }

      for (var k = 0; k < sh.n; k++) {
        var a = startIdx + k;
        var b = startIdx + ((k + 1) % sh.n);
        edges.push({ a: a, b: b, kind: isRim ? 'rim' : 'ring', weight: isRim ? 1.0 : 0.62 });
      }
    }

    var spineSteps = isMobile ? 8 : 11;
    for (var arm = 0; arm < 5; arm++) {
      var baseTheta = (arm * Math.PI * 2) / 5;
      var prev = 0;
      for (var step = 1; step <= spineSteps; step++) {
        var t = step / spineSteps;
        var curlA = 0.11 * t * t * Math.sin(arm * 1.8 + 0.7);
        var angA = baseTheta + curlA;
        var rrA = t * 0.985;
        var bzA = Math.pow(Math.max(0, 1 - t * t), 0.62) * 0.255;
        var idx = nodes.length;
        nodes.push({
          bx: Math.cos(angA) * rrA,
          by: Math.sin(angA) * rrA,
          bz: bzA,
          rNorm: t,
          armIdx: arm,
          size: 1.45 + (1 - t) * 0.85,
          isRim: false,
          isSpine: true
        });
        edges.push({ a: prev, b: idx, kind: 'spine', weight: 0.95 });
        prev = idx;
      }
    }

    var edgeSet = {};
    for (var e = 0; e < edges.length; e++) {
      var k1 = Math.min(edges[e].a, edges[e].b) + ':' + Math.max(edges[e].a, edges[e].b);
      edgeSet[k1] = true;
    }

    var maxDist = isMobile ? 0.235 : 0.215;
    var maxDistSq = maxDist * maxDist;
    for (var m = 0; m < nodes.length; m++) {
      var nm = nodes[m];
      var cands = [];
      for (var n = m + 1; n < nodes.length; n++) {
        var nn = nodes[n];
        var dx = nm.bx - nn.bx;
        var dy = nm.by - nn.by;
        var dz = nm.bz - nn.bz;
        var d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > 0.0004 && d2 < maxDistSq) {
          cands.push({ idx: n, d2: d2 });
        }
      }
      cands.sort(function (u, v) { return u.d2 - v.d2; });
      var limit = Math.min(3, cands.length);
      for (var c = 0; c < limit; c++) {
        var target = cands[c].idx;
        var key = m + ':' + target;
        if (!edgeSet[key]) {
          edgeSet[key] = true;
          edges.push({
            a: m,
            b: target,
            kind: 'mesh',
            weight: clamp(1 - Math.sqrt(cands[c].d2) / maxDist, 0.2, 0.85)
          });
        }
      }
    }

    return { nodes: nodes, edges: edges };
  }

  /* ==========================================================================
   * 屏幕边缘路径采样器：底边中点(0) → 左右底角 → 沿左右边缘自下而上 → 顶角 → 顶边中点(1)
   * ========================================================================== */
  function sampleEdgePoint(w, h, s, side) {
    var halfW = w * 0.5;
    var total = halfW + h + halfW;
    var d = clamp(s, 0, 1) * total;
    var inset = 1.5;

    if (d <= halfW) {
      var bx = halfW + side * d;
      return { x: clamp(bx, inset, w - inset), y: h - inset, seg: 'bottom' };
    }
    d -= halfW;
    if (d <= h) {
      var sy = h - d;
      return { x: side < 0 ? inset : (w - inset), y: clamp(sy, inset, h - inset), seg: 'side' };
    }
    d -= h;
    var tx = side < 0 ? d : (w - d);
    return { x: clamp(tx, inset, w - inset), y: inset, seg: 'top' };
  }

  function buildEdgePolyline(w, h, sStart, sEnd, side, steps) {
    var pts = [];
    if (sEnd <= sStart) return pts;
    var halfW = w * 0.5;
    var total = w + h;
    var corner1 = halfW / total;
    var corner2 = (halfW + h) / total;

    var stops = [sStart];
    if (sStart < corner1 && corner1 < sEnd) stops.push(corner1);
    if (sStart < corner2 && corner2 < sEnd) stops.push(corner2);
    stops.push(sEnd);

    for (var i = 0; i < stops.length - 1; i++) {
      var a = stops[i];
      var b = stops[i + 1];
      var subSteps = Math.max(2, Math.round(steps * (b - a)));
      for (var j = 0; j < subSteps; j++) {
        pts.push(sampleEdgePoint(w, h, lerp(a, b, j / subSteps), side));
      }
    }
    pts.push(sampleEdgePoint(w, h, sEnd, side));
    return pts;
  }

  function tracePolyline(ctx, pts) {
    if (pts.length < 2) return;
    ctx.moveTo(pts[0].x, pts[0].y);
    for (var i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i].x, pts[i].y);
    }
  }

  function createGlowSprite() {
    var sprite = document.createElement('canvas');
    sprite.width = 64;
    sprite.height = 64;
    var sctx = sprite.getContext('2d');
    if (!sctx) return null;
    var g = sctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(186,230,253,0.48)');
    g.addColorStop(0.48, 'rgba(56,189,248,0.18)');
    g.addColorStop(1, 'rgba(56,189,248,0)');
    sctx.fillStyle = g;
    sctx.fillRect(0, 0, 64, 64);
    return sprite;
  }

  /* ==========================================================================
   * 主引擎：深海星幕粒子海星 + 屏幕边缘从下到上虹彩流光
   * ========================================================================== */
  function createIntroExperience(opts) {
    var stageEl = opts.stageEl;
    var bgCanvas = opts.bgCanvas;
    var edgeCanvas = opts.edgeCanvas;

    var bgCtx = bgCanvas ? bgCanvas.getContext('2d') : null;
    var edgeCtx = edgeCanvas ? edgeCanvas.getContext('2d') : null;
    if (!bgCtx || !edgeCtx) {
      return null;
    }

    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = window.innerWidth || 1280;
    var h = window.innerHeight || 800;
    var cx = w * 0.5;
    var cy = h * 0.5;
    var isMobile = w < 640;

    var model = buildStarfishModel(isMobile);
    var glowSprite = createGlowSprite();
    var dust = [];
    var projected = new Array(model.nodes.length);
    for (var pi = 0; pi < projected.length; pi++) {
      projected[pi] = { x: 0, y: 0, vis: 0, pulse: 0, size: 1 };
    }
    var darkBgGrad = null;

    var mouse = { tx: 0, ty: 0, x: 0, y: 0, px: -9999, py: -9999, active: false };
    var startTime = performance.now();
    var lastFrameTime = startTime;
    var exitStart = 0;
    var exitDuration = 1420;
    var raf = 0;
    var resizeRaf = 0;
    var destroyed = false;

    function seedDust() {
      dust = [];
      var count = isMobile ? 28 : 54;
      for (var i = 0; i < count; i++) {
        dust.push({
          x: Math.random() * w,
          y: Math.random() * h,
          vx: (Math.random() - 0.5) * 0.24,
          vy: (Math.random() - 0.5) * 0.2 - 0.05,
          r: 0.75 + Math.random() * 1.45,
          phase: Math.random() * Math.PI * 2,
          speed: 0.0011 + Math.random() * 0.0014
        });
      }
    }

    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth || 1280;
      h = window.innerHeight || 800;
      cx = w * 0.5;
      cy = h * 0.5;
      isMobile = w < 640;

      bgCanvas.width = Math.round(w * dpr);
      bgCanvas.height = Math.round(h * dpr);
      edgeCanvas.width = Math.round(w * dpr);
      edgeCanvas.height = Math.round(h * dpr);
      darkBgGrad = bgCtx.createRadialGradient(cx, cy * 0.96, 0, cx, cy, Math.hypot(cx, cy) * 1.05);
      darkBgGrad.addColorStop(0, '#0c1c3a');
      darkBgGrad.addColorStop(0.46, '#071124');
      darkBgGrad.addColorStop(1, '#030711');
      seedDust();
    }

    function onResize() {
      if (destroyed || resizeRaf) return;
      resizeRaf = requestAnimationFrame(function () {
        resizeRaf = 0;
        if (!destroyed) resize();
      });
    }

    function onPointerMove(e) {
      mouse.active = true;
      mouse.px = e.clientX;
      mouse.py = e.clientY;
      mouse.tx = clamp((e.clientX / (w || 1)) * 2 - 1, -1, 1);
      mouse.ty = clamp((e.clientY / (h || 1)) * 2 - 1, -1, 1);
    }

    /* ---------------- 渲染 1：深海 3D 粒子线条海星（若隐若现） ---------------- */
    function renderStarfish(now, elapsed, exitT, dt) {
      bgCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      bgCtx.globalCompositeOperation = 'source-over';
      bgCtx.globalAlpha = 1;
      bgCtx.clearRect(0, 0, w, h);

      if (exitStart && exitT > 0.72) return;

      var enterAlpha = 0.22 + 0.78 * smoothstep(0, 0.55, elapsed);
      var exitFade = exitStart ? (1 - smoothstep(0.18, 0.68, exitT)) : 1;
      var globalVis = enterAlpha * exitFade;

      bgCtx.fillStyle = darkBgGrad || '#071124';
      bgCtx.fillRect(0, 0, w, h);

      if (globalVis <= 0.004) return;

      var step60 = dt * 60;
      var mouseLerp = 1 - Math.exp(-dt * 3.1);
      mouse.x += (mouse.tx - mouse.x) * mouseLerp;
      mouse.y += (mouse.ty - mouse.y) * mouseLerp;

      // 环境漂浮星海微尘 + 极淡连线
      var dustConnectDist = isMobile ? 86 : 112;
      var dustConnectSq = dustConnectDist * dustConnectDist;
      for (var dIdx = 0; dIdx < dust.length; dIdx++) {
        var dp = dust[dIdx];
        dp.x += dp.vx * step60;
        dp.y += (dp.vy - (exitStart ? exitT * 2.2 : 0)) * step60;
        if (dp.x < -16) dp.x = w + 16;
        if (dp.x > w + 16) dp.x = -16;
        if (dp.y < -16) dp.y = h + 16;
        if (dp.y > h + 16) dp.y = -16;

        var dBreath = 0.22 + 0.78 * Math.pow(0.5 + 0.5 * Math.sin(now * dp.speed + dp.phase), 1.6);
        var da = 0.34 * dBreath * globalVis;
        bgCtx.fillStyle = 'rgba(125,211,252,' + da.toFixed(3) + ')';
        bgCtx.beginPath();
        bgCtx.arc(dp.x, dp.y, dp.r, 0, Math.PI * 2);
        bgCtx.fill();
      }

      bgCtx.lineWidth = 0.65;
      for (var d1 = 0; d1 < dust.length; d1++) {
        for (var d2 = d1 + 1; d2 < dust.length; d2++) {
          var ddx = dust[d1].x - dust[d2].x;
          var ddy = dust[d1].y - dust[d2].y;
          var dd2 = ddx * ddx + ddy * ddy;
          if (dd2 < dustConnectSq) {
            var lineA = (1 - Math.sqrt(dd2) / dustConnectDist) * 0.13 * globalVis;
            bgCtx.strokeStyle = 'rgba(56,189,248,' + lineA.toFixed(3) + ')';
            bgCtx.beginPath();
            bgCtx.moveTo(dust[d1].x, dust[d1].y);
            bgCtx.lineTo(dust[d2].x, dust[d2].y);
            bgCtx.stroke();
          }
        }
      }

      // 3D 海星投影与有机呼吸律动
      var scale = Math.min(w, h) * (isMobile ? 0.44 : 0.48);
      var liftY = exitStart ? -easeInOutCubic(exitT) * h * 0.14 : 0;
      var rotX = 0.42 + 0.09 * Math.sin(elapsed * 0.52) - mouse.y * 0.16;
      var rotY = 0.18 * Math.cos(elapsed * 0.44) + mouse.x * 0.18;
      var rotZ = -0.32 + elapsed * 0.055;

      var cosX = Math.cos(rotX), sinX = Math.sin(rotX);
      var cosY = Math.cos(rotY), sinY = Math.sin(rotY);
      var cosZ = Math.cos(rotZ), sinZ = Math.sin(rotZ);
      var fov = 2.85;

      for (var i = 0; i < model.nodes.length; i++) {
        var nd = model.nodes[i];
        var armWave = Math.sin(elapsed * 1.15 - nd.rNorm * 3.1 + nd.armIdx * 1.25);
        var swimZ = nd.bz + armWave * 0.085 * nd.rNorm * nd.rNorm;
        var radialPulse = 1 + 0.025 * Math.sin(elapsed * 0.9 + nd.armIdx * 0.9) * nd.rNorm;

        var x0 = nd.bx * radialPulse;
        var y0 = nd.by * radialPulse;
        var z0 = swimZ;

        var x1 = x0 * cosZ - y0 * sinZ;
        var y1 = x0 * sinZ + y0 * cosZ;
        var z1 = z0;

        var y2 = y1 * cosX - z1 * sinX;
        var z2 = y1 * sinX + z1 * cosX;
        var x2 = x1;

        var x3 = x2 * cosY + z2 * sinY;
        var z3 = -x2 * sinY + z2 * cosY;
        var y3 = y2;

        var persp = fov / (fov - z3);
        var sx = cx + x3 * scale * persp;
        var sy = cy + liftY + y3 * scale * persp;

        var mistA = 0.5 + 0.5 * Math.sin(x3 * 2.35 + y3 * 1.55 - elapsed * 0.88);
        var mistB = 0.5 + 0.5 * Math.cos(x3 * 1.6 - y3 * 2.25 + elapsed * 0.62);
        var mist = 0.14 + 0.86 * Math.pow(mistA * 0.58 + mistB * 0.42, 1.38);

        var pulsePos = ((elapsed * 0.42 + (nd.armIdx >= 0 ? nd.armIdx * 0.2 : 0)) % 1.35) - 0.15;
        var pulseDist = Math.abs(nd.rNorm - pulsePos);
        var nervePulse = Math.exp(-(pulseDist * pulseDist) / (2 * 0.085 * 0.085));

        var depthVis = clamp(0.45 + (z3 + 0.45) * 0.65, 0.25, 1.0);

        var cursorBoost = 0;
        if (mouse.active) {
          var md = Math.hypot(sx - mouse.px, sy - mouse.py);
          if (md < 180) cursorBoost = (1 - md / 180) * 0.42;
        }

        var slot = projected[i];
        slot.x = sx;
        slot.y = sy;
        slot.vis = clamp((mist * depthVis + nervePulse * 0.42 + cursorBoost) * globalVis, 0, 1);
        slot.pulse = nervePulse;
        slot.size = nd.size * persp;
      }

      bgCtx.save();
      bgCtx.globalCompositeOperation = 'lighter';

      for (var eIdx = 0; eIdx < model.edges.length; eIdx++) {
        var ed = model.edges[eIdx];
        var pa = projected[ed.a];
        var pb = projected[ed.b];
        var eVis = (pa.vis + pb.vis) * 0.5;
        if (eVis < 0.03) continue;

        var ePulse = Math.max(pa.pulse, pb.pulse);
        var baseLineAlpha = ed.kind === 'rim' ? 0.52 : (ed.kind === 'spine' ? 0.56 : 0.24);
        var alpha = clamp(eVis * ed.weight * (baseLineAlpha + ePulse * 0.26), 0, 0.82);

        bgCtx.strokeStyle = ePulse > 0.45
          ? 'rgba(186,230,253,' + alpha.toFixed(3) + ')'
          : (ed.kind === 'rim'
              ? 'rgba(56,189,248,' + alpha.toFixed(3) + ')'
              : 'rgba(59,130,246,' + alpha.toFixed(3) + ')');

        bgCtx.lineWidth = ed.kind === 'rim' ? 1.15 : (ed.kind === 'spine' ? 1.05 : 0.68);
        bgCtx.beginPath();
        bgCtx.moveTo(pa.x, pa.y);
        bgCtx.lineTo(pb.x, pb.y);
        bgCtx.stroke();
      }

      for (var pIdx = 0; pIdx < model.nodes.length; pIdx++) {
        var pt = projected[pIdx];
        var node = model.nodes[pIdx];
        if (pt.vis < 0.04) continue;

        var nAlpha = clamp(pt.vis * 0.92, 0, 1);
        var rad = pt.size * (1 + pt.pulse * 0.42);

        if ((node.isSpine || node.isRim || pt.pulse > 0.5) && nAlpha > 0.25) {
          var glowR = rad * 4.2;
          if (glowSprite) {
            bgCtx.globalAlpha = nAlpha;
            bgCtx.drawImage(glowSprite, pt.x - glowR, pt.y - glowR, glowR * 2, glowR * 2);
            bgCtx.globalAlpha = 1;
          } else {
            var ng = bgCtx.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, glowR);
            ng.addColorStop(0, 'rgba(186,230,253,' + (nAlpha * 0.45).toFixed(3) + ')');
            ng.addColorStop(0.5, 'rgba(56,189,248,' + (nAlpha * 0.16).toFixed(3) + ')');
            ng.addColorStop(1, 'rgba(56,189,248,0)');
            bgCtx.fillStyle = ng;
            bgCtx.beginPath();
            bgCtx.arc(pt.x, pt.y, glowR, 0, Math.PI * 2);
            bgCtx.fill();
          }
        }

        bgCtx.fillStyle = pt.pulse > 0.5
          ? 'rgba(255,255,255,' + nAlpha.toFixed(3) + ')'
          : 'rgba(125,211,252,' + nAlpha.toFixed(3) + ')';
        bgCtx.beginPath();
        bgCtx.arc(pt.x, pt.y, rad, 0, Math.PI * 2);
        bgCtx.fill();
      }
      bgCtx.restore();
    }

    /* ---------------- 渲染 2：沿着屏幕边缘从下到上流动虹彩光效 ---------------- */
    function renderEdgeLight(exitT) {
      edgeCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      edgeCtx.globalCompositeOperation = 'source-over';
      edgeCtx.globalAlpha = 1;
      edgeCtx.clearRect(0, 0, w, h);

      if (!exitStart) return;

      var climbRaw = clamp(exitT / 0.72, 0, 1);
      var sHead = easeInOutCubic(climbRaw);

      var halfW = w * 0.5;
      var totalLen = w + h;
      var corner1 = halfW / totalLen;
      var corner2 = (halfW + h) / totalLen;

      var yFront = h;
      if (sHead <= corner1) {
        yFront = h;
      } else if (sHead <= corner2) {
        var sideFrac = (sHead - corner1) / (corner2 - corner1);
        yFront = h * (1 - sideFrac);
      } else {
        yFront = 0;
      }

      if (stageEl) {
        var risePct = ((yFront / (h || 1)) * 100) + 6;
        if (sHead > corner2) {
          var topFrac = (sHead - corner2) / (1 - corner2);
          risePct = lerp(6, -18, topFrac);
        } else if (sHead <= corner1) {
          risePct = lerp(118, 106, sHead / Math.max(0.001, corner1));
        }
        stageEl.style.setProperty('--intro-rise', risePct.toFixed(2) + '%');
      }

      var fadeIn = smoothstep(0, 0.08, exitT);
      var fadeOut = 1 - smoothstep(0.76, 1.0, exitT);
      var alpha = fadeIn * fadeOut;
      if (alpha <= 0.003) return;

      var sTail = smoothstep(0.84, 1.0, exitT) * 0.35;

      // 流动虹彩边缘光带（深海蓝 → 青 → 极光紫 → 玫瑰粉 → 冰蓝波峰）
      var phaseShift = Math.sin(exitT * Math.PI * 2.2) * 0.14;
      var edgeGrad = edgeCtx.createLinearGradient(0, h, 0, 0);
      edgeGrad.addColorStop(0, 'rgba(41,112,255,' + (0.95 * alpha).toFixed(3) + ')');
      edgeGrad.addColorStop(clamp(0.28 + phaseShift, 0.1, 0.45), 'rgba(34,211,238,' + (0.98 * alpha).toFixed(3) + ')');
      edgeGrad.addColorStop(clamp(0.56 + phaseShift, 0.38, 0.72), 'rgba(139,92,246,' + (0.96 * alpha).toFixed(3) + ')');
      edgeGrad.addColorStop(clamp(0.8 + phaseShift * 0.6, 0.68, 0.92), 'rgba(236,72,153,' + (0.94 * alpha).toFixed(3) + ')');
      edgeGrad.addColorStop(1, 'rgba(125,211,252,' + (0.98 * alpha).toFixed(3) + ')');

      // A. 左右两翼内侧屏幕边缘光晕渗入（椭圆柔化包络）
      var bleedW = clamp(w * 0.09, 64, 136);
      var bleedTop = clamp(yFront, 0, h);
      var bleedHeight = h - bleedTop;

      if (bleedHeight > 6) {
        var bMidY = (h + bleedTop) * 0.5;
        var bRadY = Math.max(48, bleedHeight * 0.58);
        var bAlpha = 0.36 * alpha;
        for (var sideIdx = 0; sideIdx < 2; sideIdx++) {
          var ex = sideIdx === 0 ? 0 : w;
          edgeCtx.save();
          edgeCtx.translate(ex, bMidY);
          edgeCtx.scale(bleedW, bRadY);
          var eg = edgeCtx.createRadialGradient(0, 0, 0, 0, 0, 1);
          eg.addColorStop(0, 'rgba(56,189,248,' + (bAlpha * 1.15).toFixed(3) + ')');
          eg.addColorStop(0.32, 'rgba(139,92,246,' + (bAlpha * 0.68).toFixed(3) + ')');
          eg.addColorStop(0.66, 'rgba(236,72,153,' + (bAlpha * 0.24).toFixed(3) + ')');
          eg.addColorStop(1, 'rgba(56,189,248,0)');
          edgeCtx.fillStyle = eg;
          edgeCtx.beginPath();
          edgeCtx.arc(0, 0, 1, 0, Math.PI * 2);
          edgeCtx.fill();
          edgeCtx.restore();
        }
      }

      // 底边内侧起势微光
      var bottomBleedH = 68;
      var bottomAlpha = 0.32 * alpha * (1 - smoothstep(0.45, 0.92, exitT));
      if (bottomAlpha > 0.004) {
        var bgG = edgeCtx.createLinearGradient(0, h, 0, h - bottomBleedH);
        bgG.addColorStop(0, 'rgba(41,112,255,' + bottomAlpha.toFixed(3) + ')');
        bgG.addColorStop(0.45, 'rgba(139,92,246,' + (bottomAlpha * 0.44).toFixed(3) + ')');
        bgG.addColorStop(1, 'rgba(56,189,248,0)');
        edgeCtx.fillStyle = bgG;
        edgeCtx.fillRect(0, h - bottomBleedH, w, bottomBleedH);
      }

      // 顶边汇合后的轻柔上边缘内光晕
      if (sHead > corner2) {
        var topConv = clamp((sHead - corner2) / (1 - corner2), 0, 1);
        var topBleedH = 72;
        var topAlpha = 0.36 * topConv * alpha;
        var tg = edgeCtx.createLinearGradient(0, 0, 0, topBleedH);
        tg.addColorStop(0, 'rgba(236,72,153,' + (topAlpha * 0.85).toFixed(3) + ')');
        tg.addColorStop(0.38, 'rgba(139,92,246,' + (topAlpha * 0.48).toFixed(3) + ')');
        tg.addColorStop(1, 'rgba(56,189,248,0)');
        edgeCtx.fillStyle = tg;
        edgeCtx.fillRect(0, 0, w, topBleedH);
      }

      // A2. 深海暗幕向纯白博客掀开时的轻盈青白光雾前沿
      if (sHead > corner1 && sHead < corner2) {
        var mistSpan = clamp(h * 0.14, 72, 130);
        var frontierA = 0.62 * alpha * Math.sin(clamp((sHead - corner1) / (corner2 - corner1), 0, 1) * Math.PI);
        if (frontierA > 0.005) {
          var fg = edgeCtx.createLinearGradient(0, yFront - mistSpan, 0, yFront + mistSpan * 0.55);
          fg.addColorStop(0, 'rgba(56,189,248,0)');
          fg.addColorStop(0.38, 'rgba(99,102,241,' + (frontierA * 0.28).toFixed(3) + ')');
          fg.addColorStop(0.68, 'rgba(186,230,253,' + (frontierA * 0.68).toFixed(3) + ')');
          fg.addColorStop(0.84, 'rgba(255,255,255,' + (frontierA * 0.92).toFixed(3) + ')');
          fg.addColorStop(1, 'rgba(255,255,255,0)');
          edgeCtx.fillStyle = fg;
          edgeCtx.fillRect(0, yFront - mistSpan, w, mistSpan * 1.55);
        }
      }

      // B. 多层柔光贴边流光带（零 shadowBlur 全屏高斯模糊开销，保持高帧率虹彩发光）
      var leftPts = buildEdgePolyline(w, h, sTail, sHead, -1, 48);
      var rightPts = buildEdgePolyline(w, h, sTail, sHead, 1, 48);

      edgeCtx.save();
      edgeCtx.globalCompositeOperation = 'lighter';
      edgeCtx.lineCap = 'round';
      edgeCtx.lineJoin = 'round';

      edgeCtx.beginPath();
      tracePolyline(edgeCtx, leftPts);
      tracePolyline(edgeCtx, rightPts);

      edgeCtx.strokeStyle = edgeGrad;
      edgeCtx.globalAlpha = 0.14;
      edgeCtx.lineWidth = 54;
      edgeCtx.stroke();

      edgeCtx.globalAlpha = 0.24;
      edgeCtx.lineWidth = 34;
      edgeCtx.stroke();

      edgeCtx.globalAlpha = 0.46;
      edgeCtx.lineWidth = 18;
      edgeCtx.stroke();

      edgeCtx.globalAlpha = 0.84;
      edgeCtx.lineWidth = 8;
      edgeCtx.stroke();

      edgeCtx.strokeStyle = 'rgba(255,255,255,' + (0.96 * alpha).toFixed(3) + ')';
      edgeCtx.globalAlpha = 1;
      edgeCtx.lineWidth = 3.2;
      edgeCtx.stroke();
      edgeCtx.restore();

      // C. 攀升波峰高亮彗星头
      if (climbRaw > 0.02 && climbRaw < 0.99) {
        var crestFade = smoothstep(0.02, 0.12, climbRaw) * (1 - smoothstep(0.88, 0.99, climbRaw));
        var heads = [sampleEdgePoint(w, h, sHead, -1), sampleEdgePoint(w, h, sHead, 1)];

        for (var hi = 0; hi < heads.length; hi++) {
          var hp = heads[hi];
          var rx = hp.seg === 'side' ? 48 : 128;
          var ry = hp.seg === 'side' ? 196 : 46;
          edgeCtx.save();
          edgeCtx.translate(hp.x, hp.y);
          edgeCtx.scale(rx, ry);
          var hg = edgeCtx.createRadialGradient(0, 0, 0, 0, 0, 1);
          hg.addColorStop(0, 'rgba(255,255,255,' + (0.98 * crestFade).toFixed(3) + ')');
          hg.addColorStop(0.22, 'rgba(186,230,253,' + (0.82 * crestFade).toFixed(3) + ')');
          hg.addColorStop(0.52, 'rgba(168,85,247,' + (0.4 * crestFade).toFixed(3) + ')');
          hg.addColorStop(1, 'rgba(56,189,248,0)');
          edgeCtx.fillStyle = hg;
          edgeCtx.beginPath();
          edgeCtx.arc(0, 0, 1, 0, Math.PI * 2);
          edgeCtx.fill();
          edgeCtx.restore();
        }
      }

      // D. 顶边中央汇合微光
      if (exitT > 0.65 && exitT < 0.96) {
        var meetT = (exitT - 0.65) / 0.31;
        var meetA = Math.sin(meetT * Math.PI) * 0.9;
        var mw = lerp(w * 0.14, w * 0.44, easeOutCubic(meetT));
        var mh = 56;
        var mg = edgeCtx.createRadialGradient(cx, 2, 0, cx, 2, mw * 0.5);
        mg.addColorStop(0, 'rgba(255,255,255,' + Math.min(1, meetA * 1.1).toFixed(3) + ')');
        mg.addColorStop(0.32, 'rgba(186,230,253,' + (meetA * 0.62).toFixed(3) + ')');
        mg.addColorStop(0.68, 'rgba(168,85,247,' + (meetA * 0.25).toFixed(3) + ')');
        mg.addColorStop(1, 'rgba(56,189,248,0)');
        edgeCtx.save();
        edgeCtx.fillStyle = mg;
        edgeCtx.beginPath();
        edgeCtx.ellipse(cx, 2, mw * 0.5, mh, 0, 0, Math.PI * 2);
        edgeCtx.fill();
        edgeCtx.restore();
      }
    }

    function tick(now) {
      raf = 0;
      if (destroyed || document.hidden) return;
      var dt = clamp((now - lastFrameTime) * 0.001, 0.001, 0.05);
      lastFrameTime = now;
      var elapsed = (now - startTime) * 0.001;
      var exitT = exitStart ? clamp((now - exitStart) / exitDuration, 0, 1) : 0;

      renderStarfish(now, elapsed, exitT, dt);
      renderEdgeLight(exitT);

      if (exitStart && exitT >= 1) {
        bgCtx.clearRect(0, 0, w, h);
        edgeCtx.clearRect(0, 0, w, h);
        return;
      }
      raf = requestAnimationFrame(tick);
    }

    function onVisibilityChange() {
      if (destroyed) return;
      if (document.hidden) {
        if (raf) { cancelAnimationFrame(raf); raf = 0; }
      } else if (!raf) {
        lastFrameTime = performance.now();
        raf = requestAnimationFrame(tick);
      }
    }

    resize();
    renderStarfish(startTime, 0, 0, 1 / 60);
    window.addEventListener('resize', onResize);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('visibilitychange', onVisibilityChange);
    if (!document.hidden) raf = requestAnimationFrame(tick);

    return {
      exitDuration: exitDuration,
      startExit: function () {
        if (!destroyed && !exitStart) {
          exitStart = performance.now();
        }
      },
      destroy: function () {
        if (destroyed) return;
        destroyed = true;
        if (raf) cancelAnimationFrame(raf);
        if (resizeRaf) cancelAnimationFrame(resizeRaf);
        raf = 0;
        resizeRaf = 0;
        window.removeEventListener('resize', onResize);
        window.removeEventListener('pointermove', onPointerMove);
        document.removeEventListener('visibilitychange', onVisibilityChange);
        bgCanvas.width = 0;
        bgCanvas.height = 0;
        edgeCanvas.width = 0;
        edgeCanvas.height = 0;
      }
    };
  }

  window.CrystalIntroStarfish = {
    create: createIntroExperience
  };
})();

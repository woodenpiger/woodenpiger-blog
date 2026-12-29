/*!
 * Crystal · crystal.js
 * 个人博客液态玻璃交互引擎（零外部依赖）：
 *   1. 开屏介绍横幅（深海 3D 粒子线条海星 + 屏幕边缘虹彩流光揭幕 + 支持跳过与页脚一键重播）
 *   2. 液态玻璃指针镜面反光追踪 + 3D 流体阻尼微倾
 *   3. 左栏垂直滑动液态导航胶囊 + 移动端折叠展开
 *   4. 博文全站分类实时筛选（按需加载 posts-index.json）
 *   5. 粘性目录高亮 + 阅读进度条 + 回到顶部 + 滚动/切后台暂停背景动画
 *   6. 代码复制 Toast + 正文图片灯箱（原生 <dialog>）+ 原生 <dialog> 搜索 + 跨平台快捷键提示
 */
(function () {
  'use strict';

  var doc = document;
  var root = doc.documentElement;
  var CFG = window.CRYSTAL || {};
  var I18N = CFG.i18n || {};
  var reduceMotion = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var isMobileNav = function () { return !!(window.matchMedia && matchMedia('(max-width: 960px)').matches); };
  var $ = function (s, c) { return (c || doc).querySelector(s); };
  var $$ = function (s, c) { return Array.prototype.slice.call((c || doc).querySelectorAll(s)); };

  function syncScrim() {
    var scrim = $('#nav-scrim');
    if (!scrim) return;
    var rail = $('#left-rail');
    var rightToc = $('#right-toc');
    var active = (rail && rail.classList.contains('is-expanded')) ||
      (rightToc && rightToc.classList.contains('is-sheet-open'));
    scrim.classList.toggle('is-open', !!(active && isMobileNav()));
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ------------------------------------------------------------------
   * Toast 轻量反馈
   * ------------------------------------------------------------------ */
  var toastTimer = null;
  function showToast(msg) {
    var el = $('#crystal-toast');
    if (!el || !msg) return;
    var t = $('.toast__text', el);
    if (t) t.textContent = msg;
    el.classList.add('is-shown');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('is-shown'); }, 2200);
  }
  window.crystalToast = showToast;

  /* ------------------------------------------------------------------
   * 跨平台快捷键标签（Windows/Linux 默认 Ctrl K，Apple 设备切换为 ⌘K）
   * ------------------------------------------------------------------ */
  function initShortcuts() {
    if (root.dataset.platform !== 'mac') return;
    $$('[data-kbd-search]').forEach(function (el) { el.textContent = '⌘K'; });
    $$('[data-kbd-mod]').forEach(function (el) { el.textContent = '⌘'; });
    $$('[data-action="search"][title]').forEach(function (el) {
      el.title = el.title.replace(/Ctrl K/g, '⌘K');
    });
  }

  /* ------------------------------------------------------------------
   * 1. 开屏介绍横幅：深海 3D 粒子线条海星 + 屏幕边缘从下到上虹彩流光揭幕
   * ------------------------------------------------------------------ */
  var introHtmlBackup = null;
  var activeIntroCancel = null;

  function snapshotIntroHtml(intro) {
    var clone = intro.cloneNode(true);
    clone.style.removeProperty('display');
    clone.classList.remove('is-leaving');
    clone.removeAttribute('data-intro-managed');
    clone.removeAttribute('data-intro-fallback');
    clone.removeAttribute('data-intro-force');
    var stage = clone.querySelector('.intro__stage');
    if (stage) stage.style.removeProperty('--intro-rise');
    return clone.outerHTML;
  }

  function playIntro(intro, onDone, opts) {
    if (activeIntroCancel) {
      activeIntroCancel();
      activeIntroCancel = null;
    }

    var forcePlay = !!(opts && opts.force);
    intro.dataset.introManaged = '1';
    if (forcePlay) intro.dataset.introForce = '1';

    var isLite = root.getAttribute('data-perf') === 'lite';
    var done = +intro.dataset.done || 1200;
    var hold = intro.dataset.hold != null ? +intro.dataset.hold : 450;
    var leaving = false;
    var finished = false;
    var doneCalled = false;
    var revealTimer = 0;
    var removeTimer = 0;
    var bindTimer = 0;
    var motionGuardUntil = performance.now() + 380;

    var engine = null;
    if (!isLite && (forcePlay || !reduceMotion) && window.CrystalIntroStarfish && typeof window.CrystalIntroStarfish.create === 'function') {
      engine = window.CrystalIntroStarfish.create({
        stageEl: $('.intro__stage', intro),
        bgCanvas: $('.intro__bg-canvas', intro),
        edgeCanvas: $('.intro__edge-canvas', intro)
      });
    }
    var simpleExit = isLite || !engine;
    if (simpleExit) intro.dataset.introFallback = '1';

    var timer = setTimeout(leave, done + hold);

    function fireDone() {
      if (doneCalled) return;
      doneCalled = true;
      if (onDone) onDone();
    }

    function detachListeners() {
      if (bindTimer) {
        clearTimeout(bindTimer);
        bindTimer = 0;
      }
      intro.removeEventListener('click', leave);
      doc.removeEventListener('keydown', onKey);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('touchmove', onTouch);
    }

    function cleanup() {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      clearTimeout(revealTimer);
      clearTimeout(removeTimer);
      detachListeners();
      if (engine) engine.destroy();
      intro.remove();
      root.classList.remove('has-intro');
      fireDone();
    }

    activeIntroCancel = cleanup;

    function leave() {
      if (leaving || finished) return;
      leaving = true;
      clearTimeout(timer);
      detachListeners();
      intro.classList.add('is-leaving');
      if (engine) engine.startExit();

      var revealDelay = simpleExit ? 160 : 260;
      var removeDelay = simpleExit ? 400 : ((engine && engine.exitDuration) ? engine.exitDuration + 40 : 1460);

      revealTimer = setTimeout(function () {
        if (finished) return;
        root.classList.remove('has-intro');
        fireDone();
      }, revealDelay);

      removeTimer = setTimeout(function () {
        if (finished) return;
        finished = true;
        if (engine) engine.destroy();
        intro.remove();
        if (activeIntroCancel === cleanup) activeIntroCancel = null;
        try {
          if (CFG.intro && CFG.intro.once) sessionStorage.setItem('crystal-intro', '1');
        } catch (e) {}
        window.dispatchEvent(new Event('resize'));
      }, removeDelay);
    }

    function onKey(e) {
      if (leaving || finished) return detachListeners();
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
        if (e.key === ' ') e.preventDefault();
        leave();
      }
    }
    function onWheel() {
      if (performance.now() < motionGuardUntil) return;
      leave();
    }
    function onTouch() {
      if (performance.now() < motionGuardUntil) return;
      leave();
    }

    bindTimer = setTimeout(function () {
      bindTimer = 0;
      if (leaving || finished) return;
      intro.addEventListener('click', leave);
      doc.addEventListener('keydown', onKey);
      window.addEventListener('wheel', onWheel, { passive: true });
      window.addEventListener('touchmove', onTouch, { passive: true });
    }, 0);
  }

  function replayIntro() {
    if (!introHtmlBackup) return;

    if (activeIntroCancel) {
      activeIntroCancel();
      activeIntroCancel = null;
    }

    $$('[data-reveal]').forEach(function (el) { el.classList.remove('is-in'); });

    var wrap = doc.createElement('div');
    wrap.innerHTML = introHtmlBackup;
    var fresh = wrap.firstElementChild;
    if (!fresh) return;
    doc.body.appendChild(fresh);
    root.classList.add('has-intro');

    playIntro(fresh, function () {
      initReveal();
    }, { force: true });
  }

  var replayBound = false;
  function initIntro(onDone) {
    var intro = $('#intro');
    if (intro) introHtmlBackup = snapshotIntroHtml(intro);

    if (!intro || !root.classList.contains('has-intro')) {
      if (intro) intro.remove();
      onDone();
    } else {
      playIntro(intro, onDone);
    }

    // 页脚“重播开屏”按钮（使用事件委托，避免浏览器翻译或 DOM 更新导致监听失效）
    if (!replayBound) {
      replayBound = true;
      doc.addEventListener('click', function (e) {
        var btn = e.target instanceof Element ? e.target.closest('[data-action="replay-intro"]') : null;
        if (!btn) return;
        e.preventDefault();
        replayIntro();
      });
    }
  }

  /* ------------------------------------------------------------------
   * 2. 滚动渐显（重播开屏时断开旧 Observer，避免重复观测泄漏）
   * ------------------------------------------------------------------ */
  var revealObserver = null;
  function initReveal() {
    if (revealObserver) {
      revealObserver.disconnect();
      revealObserver = null;
    }
    var items = $$('[data-reveal]');
    if (!('IntersectionObserver' in window) || reduceMotion || root.classList.contains('is-vt-nav') || root.classList.contains('is-fast-nav')) {
      items.forEach(function (el) { el.classList.add('is-in'); });
      return;
    }
    revealObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        var passedTop = en.rootBounds && en.boundingClientRect.bottom <= en.rootBounds.top;
        if (en.isIntersecting || passedTop) {
          en.target.classList.add('is-in');
          if (revealObserver) revealObserver.unobserve(en.target);
        }
      });
    }, { rootMargin: '0px 0px -4% 0px', threshold: 0 });
    items.forEach(function (el) { revealObserver.observe(el); });
  }

  /* ------------------------------------------------------------------
   * 3. 液态玻璃真·流体阻尼交互（rAF 物理 LERP 插值 + 静止休眠）
   * ------------------------------------------------------------------ */
  var opticsEnabled = !!(
    CFG.tilt &&
    !reduceMotion &&
    root.getAttribute('data-perf') !== 'lite' &&
    window.matchMedia &&
    window.matchMedia('(hover: hover)').matches
  );
  var opticsRectVersion = 0;
  var isPageScrolling = false;
  if (opticsEnabled) {
    var bumpOpticsRect = function () { opticsRectVersion++; };
    window.addEventListener('scroll', bumpOpticsRect, { passive: true });
    window.addEventListener('resize', bumpOpticsRect, { passive: true });
  }

  function bindGlassOptics(card) {
    if (!opticsEnabled || !card || card.dataset.opticsBound) return;
    card.dataset.opticsBound = '1';

    var noTilt = card.hasAttribute('data-no-tilt');
    var st = {
      rx: 0, ry: 0, lift: 0, hl: 0, mx: 120, my: 0, angle: 138,
      trx: 0, try: 0, tlift: 0, thl: 0, tmx: 120, tmy: 0, tangle: 138,
      raf: 0, rect: null, rv: -1, active: false
    };

    function step() {
      st.raf = 0;
      if (!card.isConnected) {
        st.active = false;
        st.rect = null;
        return;
      }
      if (isPageScrolling) {
        st.active = false;
        st.rect = null;
        st.rx = st.ry = st.lift = st.hl = 0;
        st.trx = st.try = st.tlift = st.thl = 0;
        st.angle = st.tangle = 138;
        if (!noTilt) {
          card.style.removeProperty('--rx');
          card.style.removeProperty('--ry');
          card.style.removeProperty('--lift');
        }
        card.style.removeProperty('--hl');
        card.style.removeProperty('--rim-angle');
        return;
      }
      var k = st.active ? 0.14 : 0.1;
      st.rx += (st.trx - st.rx) * k;
      st.ry += (st.try - st.ry) * k;
      st.lift += (st.tlift - st.lift) * k;
      st.hl += (st.thl - st.hl) * (st.active ? 0.16 : 0.08);
      st.mx += (st.tmx - st.mx) * 0.18;
      st.my += (st.tmy - st.my) * 0.18;
      var da = ((st.tangle - st.angle + 540) % 360) - 180;
      st.angle += da * 0.12;

      if (!noTilt) {
        card.style.setProperty('--rx', st.rx.toFixed(3) + 'deg');
        card.style.setProperty('--ry', st.ry.toFixed(3) + 'deg');
        card.style.setProperty('--lift', st.lift.toFixed(2) + 'px');
      }
      card.style.setProperty('--hl', st.hl.toFixed(3));
      card.style.setProperty('--mx', st.mx.toFixed(1) + 'px');
      card.style.setProperty('--my', st.my.toFixed(1) + 'px');
      card.style.setProperty('--rim-angle', st.angle.toFixed(1) + 'deg');

      var diff = Math.abs(st.trx - st.rx) + Math.abs(st.try - st.ry) +
                 Math.abs(st.tlift - st.lift) + Math.abs(st.thl - st.hl) +
                 Math.abs(da) * 0.01;
      if (st.active || diff > 0.015) {
        st.raf = requestAnimationFrame(step);
      }
    }

    function wake() {
      if (!st.raf && card.isConnected) st.raf = requestAnimationFrame(step);
    }

    card.addEventListener('pointerenter', function (e) {
      if (isPageScrolling) return;
      st.rect = card.getBoundingClientRect();
      st.rv = opticsRectVersion;
      if (!st.rect.width || !st.rect.height) return;
      st.active = true;
      st.tlift = noTilt ? 0 : -3;
      st.thl = 1;
      st.tmx = e.clientX - st.rect.left;
      st.tmy = e.clientY - st.rect.top;
      st.mx = st.tmx;
      st.my = st.tmy;
      wake();
    });

    card.addEventListener('pointermove', function (e) {
      if (isPageScrolling) return;
      if (!st.rect || st.rv !== opticsRectVersion) {
        st.rect = card.getBoundingClientRect();
        st.rv = opticsRectVersion;
      }
      if (!st.rect.width || !st.rect.height) return;
      // 滚停后若指针已在卡片内，自动恢复 active、浮起与高光目标，避免移出时卡在倾斜态
      if (!st.active) {
        st.active = true;
        st.tlift = noTilt ? 0 : -3;
        st.thl = 1;
      }
      var x = e.clientX - st.rect.left;
      var y = e.clientY - st.rect.top;
      var nx = Math.max(-1, Math.min(1, (x / st.rect.width) * 2 - 1));
      var ny = Math.max(-1, Math.min(1, (y / st.rect.height) * 2 - 1));
      st.tmx = x;
      st.tmy = y;
      if (!noTilt) {
        st.trx = -ny * 1.8;
        st.try = nx * 1.8;
      }
      st.tangle = (Math.atan2(ny, nx) * 180 / Math.PI + 90 + 360) % 360;
      wake();
    }, { passive: true });

    card.addEventListener('pointerleave', function () {
      if (!st.active && !st.raf && !st.rx && !st.ry && !st.lift && !st.hl) return;
      st.active = false;
      st.rect = null;
      st.trx = 0;
      st.try = 0;
      st.tlift = 0;
      st.thl = 0;
      st.tangle = 138;
      wake();
    });
  }

  function initGlassOptics() {
    if (!opticsEnabled) return;
    $$('.crystal-interactive').forEach(bindGlassOptics);
  }

  /* ------------------------------------------------------------------
   * 4. 共享滑动液态胶囊 & 移动端浮层抽屉工具 + 导航栏初始化
   * ------------------------------------------------------------------ */
  function createSlidingPill(opts) {
    var container = opts.container;
    var pill = opts.pill;
    if (!container || !pill) return null;

    var vars = opts.vars;
    var active = opts.initialActive !== undefined ? opts.initialActive : null;
    var hovered = null;

    function setHovered(el) {
      if (hovered === el) return;
      if (opts.hoverClass && hovered) hovered.classList.remove(opts.hoverClass);
      hovered = el || null;
      if (opts.hoverClass && hovered) hovered.classList.add(opts.hoverClass);
    }

    function move(item, instant) {
      if (!item) {
        pill.classList.remove('is-on');
        return;
      }
      var x, y, w, h;
      if (opts.useOffset) {
        if (!item.offsetWidth || !item.offsetHeight) {
          pill.classList.remove('is-on');
          return;
        }
        x = item.offsetLeft;
        y = item.offsetTop;
        w = item.offsetWidth;
        h = item.offsetHeight;
      } else {
        var ir = item.getBoundingClientRect();
        var cr = container.getBoundingClientRect();
        if (!ir.width || !ir.height || !cr.width) {
          pill.classList.remove('is-on');
          return;
        }
        var left = ir.left;
        var right = ir.right;
        if (opts.getClipRect) {
          var clip = opts.getClipRect(item);
          if (clip) {
            left = Math.max(left, clip.left);
            right = Math.min(right, clip.right);
            if (right - left < 14) {
              pill.classList.remove('is-on');
              return;
            }
          }
        }
        x = left - cr.left - container.clientLeft;
        y = ir.top - cr.top - container.clientTop;
        w = right - left;
        h = ir.height;
      }

      var wasOn = pill.classList.contains('is-on');
      var snap = Boolean(instant || (!opts.useOffset && !wasOn && parseFloat(window.getComputedStyle(pill).opacity) < 0.08));
      if (snap) pill.style.transition = 'none';
      pill.style.setProperty(vars[0], (opts.useOffset ? x : x.toFixed(2)) + 'px');
      pill.style.setProperty(vars[1], (opts.useOffset ? y : y.toFixed(2)) + 'px');
      pill.style.setProperty(vars[2], (opts.useOffset ? w : w.toFixed(2)) + 'px');
      pill.style.setProperty(vars[3], (opts.useOffset ? h : h.toFixed(2)) + 'px');
      if (snap) {
        pill.offsetHeight;
        pill.style.transition = '';
      }
      pill.classList.add('is-on');
    }

    function sync(instant) {
      if (opts.clearHoverOnSync) setHovered(null);
      move(hovered || active, instant);
    }

    if (opts.markHasPill) container.classList.add('has-pill');

    $$(opts.itemSelector, container).forEach(function (el) {
      el.addEventListener('pointerenter', function (e) {
        if (e.pointerType === 'touch') return;
        setHovered(el);
        move(el, false);
      });
      el.addEventListener('pointerdown', function () {
        if (opts.hoverOnPointerDown) setHovered(el);
        move(el, false);
      });
      el.addEventListener('focus', function () {
        if (!el.matches || el.matches(':focus-visible')) {
          setHovered(el);
          move(el, false);
        }
      });
    });

    function resetPillToActive() {
      setHovered(null);
      move(active, false);
    }

    if (opts.touchDrag) {
      container.addEventListener('touchmove', function (e) {
        if (!e.touches || !e.touches.length) return;
        var t = e.touches[0];
        var hit = doc.elementFromPoint(t.clientX, t.clientY);
        var item = hit && hit.closest ? hit.closest(opts.itemSelector) : null;
        if (item && container.contains(item)) {
          setHovered(item);
          move(item, false);
        }
      }, { passive: true });
      container.addEventListener('touchend', resetPillToActive, { passive: true });
      container.addEventListener('touchcancel', resetPillToActive, { passive: true });
      container.addEventListener('pointercancel', resetPillToActive);
    }

    if (opts.resetOnEnter) {
      opts.resetOnEnter.addEventListener('pointerenter', function (e) {
        if (e.pointerType === 'touch') return;
        resetPillToActive();
      });
    }

    container.addEventListener('mouseleave', resetPillToActive);
    container.addEventListener('focusout', function (e) {
      if (!container.contains(e.relatedTarget)) {
        resetPillToActive();
      }
    });

    if (opts.observeResize) {
      if ('ResizeObserver' in window) {
        var lastW = container.offsetWidth;
        var lastH = container.offsetHeight;
        new ResizeObserver(function () {
          if (container.offsetWidth === lastW && container.offsetHeight === lastH) return;
          lastW = container.offsetWidth;
          lastH = container.offsetHeight;
          sync(true);
        }).observe(container);
      }
      window.addEventListener('resize', function () { sync(true); });
    }

    if (opts.observeFonts && doc.fonts && doc.fonts.ready) {
      doc.fonts.ready.then(function () { sync(true); }).catch(function () {});
    }

    sync(true);

    return {
      move: move,
      sync: sync,
      setActive: function (el) { active = el || null; },
      clearHover: function () { setHovered(null); }
    };
  }

  function bindMobilePanel(opts) {
    var panel = opts.panel;
    var toggle = opts.toggle;
    var openClass = opts.openClass || 'is-expanded';
    if (!panel) return null;

    function isOpen() {
      return panel.classList.contains(openClass);
    }

    function setOpen(open, restoreFocus) {
      panel.classList.toggle(openClass, open);
      if (toggle) toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (opts.useScrim) syncScrim();
      if (opts.onToggle) opts.onToggle(open);
      if (!open && restoreFocus && toggle) toggle.focus();
    }

    if (toggle) {
      toggle.addEventListener('click', function (e) {
        e.stopPropagation();
        if (opts.mobileOnly && !isMobileNav()) return;
        setOpen(!isOpen(), false);
      });
    }

    if (opts.scrim) {
      opts.scrim.addEventListener('click', function () {
        if (isOpen()) setOpen(false, false);
      });
    }

    if (opts.closeSelector) {
      var scope = opts.closeScope || panel;
      scope.addEventListener('click', function (e) {
        if (opts.mobileOnly && !isMobileNav()) return;
        var hit = e.target instanceof Element ? e.target.closest(opts.closeSelector) : null;
        if (hit) {
          if (opts.onItemClick) opts.onItemClick();
          // 跨页跳转链接：立即无动画收起抽屉与遮罩（避免 240ms 模糊退场动画与页面卸载争抢手机 GPU，且保证返回 BFCache 时抽屉处于关闭态）
          var isPageLink = hit.tagName === 'A' && hit.getAttribute('href') && hit.getAttribute('href').charAt(0) !== '#';
          if (isPageLink) {
            panel.style.transition = 'none';
            if (opts.scrim) opts.scrim.style.transition = 'none';
            setOpen(false, false);
            requestAnimationFrame(function () {
              panel.style.transition = '';
              if (opts.scrim) opts.scrim.style.transition = '';
            });
          } else {
            setOpen(false, false);
          }
        }
      });
    }

    if (opts.closeOnOutsideClick) {
      doc.addEventListener('click', function (e) {
        if (!isOpen()) return;
        if (e.target instanceof Node && !panel.contains(e.target) && (!toggle || !toggle.contains(e.target))) {
          setOpen(false, false);
        }
      });
    }

    doc.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && isOpen()) {
        setOpen(false, true);
      }
    });

    window.addEventListener('resize', function () {
      if (!isMobileNav()) {
        if (opts.onDesktopReset) opts.onDesktopReset();
        if (isOpen()) setOpen(false, false);
      }
    });

    return { isOpen: isOpen, setOpen: setOpen };
  }

  var topbarPanelCtrl = null;
  var tocSheetPanelCtrl = null;

  function initRailNav() {
    var nav = $('#rail-nav');
    var railPill = nav ? createSlidingPill({
      container: nav,
      pill: $('.rail-nav__pill', nav),
      itemSelector: '.rail-nav__link',
      vars: ['--nx', '--ny', '--nw', '--nh'],
      initialActive: $('.rail-nav__link.is-active', nav),
      hoverClass: 'is-hovered',
      hoverOnPointerDown: true,
      clearHoverOnSync: true,
      useOffset: true,
      touchDrag: true
    }) : null;
    if (railPill) {
      window.addEventListener('resize', function () { railPill.sync(true); });
    }

    var rail = $('#left-rail');
    var railToggle = $('[data-action="rail-toggle"]');
    if (rail && railToggle) {
      bindMobilePanel({
        panel: rail,
        toggle: railToggle,
        scrim: $('#nav-scrim'),
        useScrim: true,
        closeSelector: 'a, [data-action="search"]',
        closeOnOutsideClick: true,
        onToggle: function (open) {
          if (open && railPill) requestAnimationFrame(function () { railPill.sync(true); });
        }
      });
    }

    var topNav = $('#post-topbar-nav');
    var topPillCtrl = topNav ? createSlidingPill({
      container: topNav,
      pill: $('.post-topbar__pill', topNav),
      itemSelector: '.post-topbar__link',
      vars: ['--px', '--py', '--pw', '--ph'],
      initialActive: $('.post-topbar__link.is-active', topNav),
      markHasPill: true,
      observeResize: true,
      observeFonts: true
    }) : null;

    var topbar = $('#post-topbar');
    var topToggle = $('[data-action="topbar-toggle"]');
    if (topbar && topToggle) {
      topbarPanelCtrl = bindMobilePanel({
        panel: topbar,
        toggle: topToggle,
        closeSelector: '.post-topbar__link, [data-action="search"]',
        closeOnOutsideClick: true,
        onToggle: function (open) {
          if (open && tocSheetPanelCtrl && tocSheetPanelCtrl.isOpen()) {
            tocSheetPanelCtrl.setOpen(false, false);
          }
          if (open && topPillCtrl) requestAnimationFrame(function () { topPillCtrl.sync(true); });
        }
      });
    }

    // 归档时间轴磁吸行高亮滑动胶囊
    $$('.timeline__wrap').forEach(function (wrap) {
      var tPill = $('.timeline__pill', wrap);
      var tLinks = $$('.timeline__link', wrap);
      if (!tPill || !tLinks.length) return;
      wrap.classList.add('has-pill');
      tLinks.forEach(function (a) {
        function snap() {
          var wr = wrap.getBoundingClientRect();
          var lr = a.getBoundingClientRect();
          tPill.style.setProperty('--tyy', (lr.top - wr.top).toFixed(1) + 'px');
          tPill.style.setProperty('--tyh', lr.height.toFixed(1) + 'px');
          tPill.classList.add('is-on');
        }
        a.addEventListener('mouseenter', snap);
        a.addEventListener('focus', snap);
      });
      wrap.addEventListener('mouseleave', function () { tPill.classList.remove('is-on'); });
    });
  }

  /* ------------------------------------------------------------------
   * 5. 博文全站分类实时筛选 + 可扩展标签横向滚动与展开/收起
   * ------------------------------------------------------------------ */
  var ICON_ARROW_RIGHT = '<svg class="icon icon-arrow-right" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';

  function initFilters() {
    var stream = $('#post-stream');
    var dock = $('#filter-dock');
    var countEl = $('#stream-count');
    if (!stream || !dock) return;

    var initialCards = $$('.post-glass', stream);
    var pagination = $('.pagination');
    var totalCount = (countEl && Number(countEl.dataset.total)) || initialCards.length;
    var postsIndex = null;
    var postsLoading = null;
    var filterSeq = 0;

    function getButtons() {
      return $$('[data-filter]', dock);
    }

    function loadPostsIndex() {
      if (postsIndex) return Promise.resolve(postsIndex);
      if (postsLoading) return postsLoading;
      if (!CFG.postsIndex) return Promise.reject(new Error('No posts index'));
      postsLoading = fetch(CFG.postsIndex)
        .then(function (r) {
          if (!r.ok) throw new Error('HTTP ' + r.status);
          return r.json();
        })
        .then(function (d) {
          postsIndex = Array.isArray(d) ? d : [];
          return postsIndex;
        })
        .catch(function (err) {
          postsLoading = null;
          throw err;
        });
      return postsLoading;
    }

    function buildPostCardHtml(post, idx) {
      var cat = post.categories && post.categories.length ? post.categories[0] : null;
      var catNames = JSON.stringify((post.categories || []).map(function (c) { return c.name; }));
      var tagsHtml = (post.tags || []).slice(0, 2).map(function (t) {
        return '<a class="chip" href="' + esc(t.url) + '">#' + esc(t.name) + '</a>';
      }).join('');

      return '<article class="post-glass crystal-glass crystal-interactive is-in"' +
        ' data-category="' + esc(cat ? cat.name : '') + '"' +
        ' data-categories="' + esc(catNames) + '"' +
        ' data-reveal style="--ri: ' + idx + '">' +
        '<span class="post-glass__caustic" aria-hidden="true"></span>' +
        '<div class="glass-inner">' +
          '<div class="post-glass__top">' +
            '<div class="post-glass__meta">' +
              (post.sticky ? '<span class="post-glass__badge">' + esc(I18N.pinned || '置顶') + '</span>' : '') +
              (cat ? '<a class="chip chip--accent" href="' + esc(cat.url) + '">' + esc(cat.name) + '</a>' : '') +
              '<time datetime="' + esc(post.dateXml || post.date) + '">' + esc(post.date) + '</time>' +
            '</div>' +
            (CFG.readingTime && post.readMin != null
              ? '<span class="post-glass__meta">' + esc(post.readMin) + ' ' + esc(I18N.minRead || '分钟') + '</span>'
              : '') +
          '</div>' +
          '<h2 class="post-glass__title"><a class="card-link" href="' + esc(post.url) + '">' + esc(post.title) + '</a></h2>' +
          '<p class="post-glass__excerpt">' + esc(post.excerpt) + '</p>' +
          '<div class="post-glass__foot">' +
            '<div class="post-glass__tags">' + tagsHtml + '</div>' +
            '<span class="post-glass__read" aria-hidden="true"><span>' + esc(I18N.readMore || '阅读全文') + '</span>' + ICON_ARROW_RIGHT + '</span>' +
          '</div>' +
        '</div>' +
      '</article>';
    }

    function fmtTpl(tpl, map) {
      return String(tpl || '').replace(/\{(\w+)\}/g, function (_, k) {
        return map[k] != null ? String(map[k]) : '';
      });
    }

    function readCardCategories(card) {
      var raw = card.getAttribute('data-categories') || '';
      if (raw && raw.charAt(0) === '[') {
        try {
          var parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) return parsed;
        } catch (e) {}
      }
      var fallback = card.getAttribute('data-category') || '';
      return fallback ? [fallback] : [];
    }

    function restoreInitial() {
      stream.innerHTML = '';
      initialCards.forEach(function (card) {
        card.hidden = false;
        card.classList.add('is-in');
        stream.appendChild(card);
        if (card.hasAttribute('data-liquid-lens') && typeof window.crystalAttachLiquidLens === 'function') {
          window.crystalAttachLiquidLens(card);
        }
      });
      if (typeof refreshSpotTargets === 'function') refreshSpotTargets();
      if (pagination) pagination.hidden = false;
      if (countEl) countEl.textContent = countEl.dataset.totalLabel || ('共 ' + totalCount + ' ' + (I18N.postsUnit || '篇'));
      showToast(fmtTpl(I18N.allPostsLabel || '显示全部 {n} 篇博文', { n: totalCount }));
    }

    function fallbackDomFilter(cat) {
      stream.innerHTML = '';
      var count = 0;
      initialCards.forEach(function (card) {
        var cats = readCardCategories(card);
        var hit = cats.indexOf(cat) >= 0;
        card.hidden = !hit;
        card.classList.add('is-in');
        stream.appendChild(card);
        if (hit) count++;
      });
      if (typeof refreshSpotTargets === 'function') refreshSpotTargets();
      if (pagination) pagination.hidden = true;
      if (countEl) countEl.textContent = cat + ' · ' + count + ' ' + (I18N.postsUnit || '篇');
      showToast(fmtTpl(I18N.catPostsLabel || '「{cat}」分类下共 {n} 篇博文', { cat: cat, n: count }));
    }

    var viewport = $('#filter-viewport', dock);
    var track = $('#filter-track', dock);
    var controls = $('#filter-controls', dock);
    var toggle = $('#filter-toggle', dock);
    var prevBtn = $('[data-filter-scroll="-1"]', dock);
    var nextBtn = $('[data-filter-scroll="1"]', dock);
    var activeFilterBtn = $('[data-filter][aria-pressed="true"]', dock) || getButtons()[0] || null;
    var filterPillCtrl = createSlidingPill({
      container: dock,
      pill: $('.filter-dock__pill', dock),
      itemSelector: '[data-filter]',
      vars: ['--fx', '--fy', '--fw', '--fh'],
      initialActive: activeFilterBtn,
      markHasPill: true,
      resetOnEnter: controls,
      observeFonts: true,
      getClipRect: function (btn) {
        var expanded = dock.getAttribute('data-expanded') === 'true';
        if (!expanded && viewport && track && track.contains(btn)) {
          return viewport.getBoundingClientRect();
        }
        return null;
      }
    });

    dock.addEventListener('click', function (e) {
      var btn = e.target instanceof Element ? e.target.closest('[data-filter]') : null;
      if (!btn) return;
      var cat = btn.getAttribute('data-filter');
      var seq = ++filterSeq;

      activeFilterBtn = btn;
      getButtons().forEach(function (b) {
        b.setAttribute('aria-pressed', b === btn ? 'true' : 'false');
      });
      if (filterPillCtrl) {
        filterPillCtrl.clearHover();
        filterPillCtrl.setActive(btn);
        filterPillCtrl.move(btn, false);
      }

      if (dock.getAttribute('data-expanded') === 'false' && btn.scrollIntoView) {
        btn.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', inline: 'nearest', block: 'nearest' });
      }

      if (cat === 'all') {
        restoreInitial();
        return;
      }

      loadPostsIndex().then(function (list) {
        if (seq !== filterSeq) return;
        var matched = list.filter(function (post) {
          return (post.categories || []).some(function (c) { return c.name === cat; });
        });
        stream.innerHTML = matched.map(buildPostCardHtml).join('');
        $$('.crystal-interactive', stream).forEach(bindGlassOptics);
        if (typeof refreshSpotTargets === 'function') refreshSpotTargets();
        if (pagination) pagination.hidden = true;
        if (countEl) countEl.textContent = cat + ' · ' + matched.length + ' ' + (I18N.postsUnit || '篇');
        showToast(fmtTpl(I18N.catPostsLabel || '「{cat}」分类下共 {n} 篇博文', { cat: cat, n: matched.length }));
      }).catch(function () {
        if (seq !== filterSeq) return;
        fallbackDomFilter(cat);
      });
    });

    // 横向溢出检测、左右翻页按钮、滚轮横滑与展开/收起
    if (!viewport || !track || !controls) return;

    function syncDock() {
      var expanded = dock.getAttribute('data-expanded') === 'true';
      if (expanded) {
        controls.hidden = false;
        viewport.removeAttribute('data-fade-left');
        viewport.removeAttribute('data-fade-right');
        return;
      }
      var overflow = track.scrollWidth > track.clientWidth + 4;
      controls.hidden = !overflow;
      if (!overflow) {
        viewport.removeAttribute('data-fade-left');
        viewport.removeAttribute('data-fade-right');
        return;
      }
      var atStart = track.scrollLeft <= 2;
      var atEnd = track.scrollLeft + track.clientWidth >= track.scrollWidth - 2;
      viewport.setAttribute('data-fade-left', atStart ? 'false' : 'true');
      viewport.setAttribute('data-fade-right', atEnd ? 'false' : 'true');
      if (prevBtn) prevBtn.disabled = atStart;
      if (nextBtn) nextBtn.disabled = atEnd;
    }

    track.addEventListener('scroll', function () {
      syncDock();
      if (filterPillCtrl) {
        filterPillCtrl.clearHover();
        filterPillCtrl.move(activeFilterBtn, true);
      }
    }, { passive: true });
    track.addEventListener('wheel', function (e) {
      if (dock.getAttribute('data-expanded') === 'true') return;
      if (track.scrollWidth <= track.clientWidth + 4) return;
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        track.scrollLeft += e.deltaY;
      }
    }, { passive: false });

    $$('[data-filter-scroll]', dock).forEach(function (arrow) {
      arrow.addEventListener('click', function () {
        var dir = Number(arrow.getAttribute('data-filter-scroll')) || 1;
        var step = Math.max(160, Math.round(track.clientWidth * 0.65));
        track.scrollBy({ left: dir * step, behavior: reduceMotion ? 'auto' : 'smooth' });
      });
    });

    if (toggle) {
      toggle.addEventListener('click', function () {
        var next = dock.getAttribute('data-expanded') !== 'true';
        dock.setAttribute('data-expanded', next ? 'true' : 'false');
        toggle.setAttribute('aria-expanded', next ? 'true' : 'false');
        toggle.textContent = next ? (I18N.collapse || '收起') : (I18N.expandAll || '展开全部');
        requestAnimationFrame(function () {
          syncDock();
          if (filterPillCtrl) filterPillCtrl.sync(true);
        });
      });
    }

    if ('ResizeObserver' in window) {
      var lastDockW = dock.offsetWidth;
      var lastDockH = dock.offsetHeight;
      var ro = new ResizeObserver(function () {
        syncDock();
        if (dock.offsetWidth !== lastDockW || dock.offsetHeight !== lastDockH) {
          lastDockW = dock.offsetWidth;
          lastDockH = dock.offsetHeight;
          if (filterPillCtrl) filterPillCtrl.sync(true);
        }
      });
      ro.observe(dock);
      ro.observe(track);
    }
    window.addEventListener('resize', function () {
      syncDock();
      if (filterPillCtrl) filterPillCtrl.sync(true);
    });
    syncDock();
    if (filterPillCtrl) filterPillCtrl.move(activeFilterBtn, true);
  }

  /* ------------------------------------------------------------------
   * 6. 滚动进度 / 回到顶部 / 目录高亮 / 滚动与切后台暂停背景动画
   * ------------------------------------------------------------------ */
  var scrollFns = [];
  function onScroll(fn) { scrollFns.push(fn); fn(scrollY); }
  (function () {
    var ticking = false;
    var scrollEndTimer = null;
    var pauseTargets = null;

    function getPauseTargets() {
      if (!pauseTargets) pauseTargets = $$('.light-canvas, .status-pulse, .post-stream');
      return pauseTargets;
    }

    function setScrollPaused(paused) {
      if (isPageScrolling === paused) return;
      isPageScrolling = paused;
      getPauseTargets().forEach(function (el) {
        el.classList.toggle('is-scrolling', paused);
      });
    }

    window.addEventListener('scroll', function () {
      setScrollPaused(true);
      clearTimeout(scrollEndTimer);
      scrollEndTimer = setTimeout(function () {
        setScrollPaused(false);
      }, 160);

      if (ticking) return;
      ticking = true;
      requestAnimationFrame(function () {
        var y = scrollY;
        scrollFns.forEach(function (fn) { fn(y); });
        ticking = false;
      });
    }, { passive: true });

    doc.addEventListener('visibilitychange', function () {
      root.classList.toggle('is-hidden', doc.hidden);
    });
  })();

  function initProgressAndToc() {
    var bar = $('.read-progress span');
    var topBtn = $('.to-top');
    var topBarFill = topBtn ? $('.to-top__bar i', topBtn) : null;
    var tocPct = $('#toc-pct');
    var tocMeter = $('#toc-meter-bar');
    var isPost = doc.body.classList.contains('page-post');
    var maxScroll = Math.max(0, root.scrollHeight - innerHeight);
    var lastBarP = -1;
    var lastTopP = -1;
    var lastMeterP = -1;
    var lastTocPct = -1;
    var topShown = false;

    function syncMaxScroll() {
      maxScroll = Math.max(0, root.scrollHeight - innerHeight);
    }
    window.addEventListener('resize', syncMaxScroll, { passive: true });
    if ('ResizeObserver' in window && doc.body) {
      new ResizeObserver(syncMaxScroll).observe(doc.body);
    }
    if (bar && !isPost) {
      bar.style.setProperty('--p', '0');
    }

    onScroll(function (y) {
      var p = maxScroll > 0 ? Math.max(0, Math.min(1, y / maxScroll)) : 0;
      if (bar && isPost && (Math.abs(p - lastBarP) >= 0.002 || p === 0 || p === 1)) {
        lastBarP = p;
        bar.style.setProperty('--p', p.toFixed(4));
      }
      var pctInt = Math.round(p * 100);
      if (tocPct && pctInt !== lastTocPct) {
        lastTocPct = pctInt;
        tocPct.textContent = pctInt + '%';
      }
      if (tocMeter && (Math.abs(p - lastMeterP) >= 0.002 || p === 0 || p === 1)) {
        lastMeterP = p;
        tocMeter.style.setProperty('--p', p.toFixed(4));
      }
      if (topBtn) {
        var shouldShow = y > innerHeight * 0.5;
        if (shouldShow !== topShown) {
          topShown = shouldShow;
          topBtn.classList.toggle('is-on', shouldShow);
        }
        if (shouldShow && topBarFill && (Math.abs(p - lastTopP) >= 0.015 || p === 0 || p === 1)) {
          lastTopP = p;
          topBarFill.style.transform = 'scaleX(' + p.toFixed(3) + ')';
        }
      }
    });

    topBtn && topBtn.addEventListener('click', function () {
      window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
    });

    var toc = $('#toc');
    if (!toc) return;
    var rightToc = $('#right-toc');
    var tocToggle = $('#toc-toggle');
    var tocCurrent = $('#toc-current');
    var tocFab = $('#mobile-toc-fab');
    var scrim = $('#nav-scrim');

    if (rightToc) {
      var tocSheet = bindMobilePanel({
        panel: rightToc,
        openClass: 'is-sheet-open',
        toggle: tocFab,
        scrim: scrim,
        useScrim: true,
        mobileOnly: true,
        closeScope: toc,
        closeSelector: '.toc-link',
        onItemClick: function () { rightToc.classList.remove('is-open'); },
        onDesktopReset: function () { rightToc.classList.remove('is-open'); },
        onToggle: function (open) {
          if (open) {
            rightToc.classList.remove('is-open');
            if (topbarPanelCtrl && topbarPanelCtrl.isOpen()) {
              topbarPanelCtrl.setOpen(false, false);
            }
          }
          if (tocToggle) {
            tocToggle.setAttribute('aria-expanded', (open || rightToc.classList.contains('is-open')) ? 'true' : 'false');
          }
        }
      });
      tocSheetPanelCtrl = tocSheet;

      if (tocToggle) {
        tocToggle.addEventListener('click', function () {
          if (!isMobileNav()) return;
          if (tocSheet && tocSheet.isOpen()) {
            tocSheet.setOpen(false, false);
            return;
          }
          var open = rightToc.classList.toggle('is-open');
          tocToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        });
      }

      var tocFabShown = false;
      function syncTocFab(y) {
        if (!tocFab) return;
        var shouldShow = isMobileNav() && y > 240;
        if (shouldShow !== tocFabShown) {
          tocFabShown = shouldShow;
          tocFab.classList.toggle('is-on', shouldShow);
          if (!shouldShow && tocSheet && tocSheet.isOpen()) {
            tocSheet.setOpen(false, false);
          }
        }
      }
      onScroll(syncTocFab);
      window.addEventListener('resize', function () { syncTocFab(scrollY); }, { passive: true });
    }

    var links = $$('.toc-link', toc);
    var map = new Map();
    var linkToHead = new Map();
    links.forEach(function (a) {
      var rawId = (a.getAttribute('href') || '').slice(1);
      var id = rawId;
      try { id = decodeURIComponent(rawId); } catch (e) {}
      var h = id && doc.getElementById(id);
      if (h) {
        if (!h.hasAttribute('tabindex')) h.setAttribute('tabindex', '-1');
        map.set(h, a);
        linkToHead.set(a, h);
      }
    });
    var heads = Array.from(map.keys());
    if (!heads.length) return;

    var cachedHeadingOffset = 110;
    function updateHeadingOffset() {
      var rootPad = parseFloat(getComputedStyle(root).scrollPaddingTop) || 0;
      var elMargin = heads[0] ? (parseFloat(getComputedStyle(heads[0]).scrollMarginTop) || 0) : 0;
      cachedHeadingOffset = Math.max(110, Math.ceil(rootPad + elMargin) + 20);
    }
    updateHeadingOffset();
    window.addEventListener('resize', updateHeadingOffset, { passive: true });

    var cur = null;
    function setActive(next) {
      if (!next || next === cur) return;
      if (cur) {
        cur.classList.remove('is-active');
        cur.removeAttribute('aria-current');
      }
      cur = next;
      cur.classList.add('is-active');
      cur.setAttribute('aria-current', 'location');
      if (tocCurrent) tocCurrent.textContent = (cur.textContent || '').trim();
      var box = toc.getBoundingClientRect();
      var r = cur.getBoundingClientRect();
      if (box.height > 0 && (r.top < box.top || r.bottom > box.bottom)) {
        toc.scrollTop += r.top - box.top - box.height / 3;
      }
    }

    var lockedLink = null;
    var pinnedBottomLink = null;
    var lockTimer = 0;

    function clearLock() {
      lockedLink = null;
      if (lockTimer) {
        clearTimeout(lockTimer);
        lockTimer = 0;
      }
    }

    function releaseManualOverride() {
      clearLock();
      pinnedBottomLink = null;
    }

    window.addEventListener('wheel', releaseManualOverride, { passive: true });
    window.addEventListener('touchstart', releaseManualOverride, { passive: true });
    doc.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'PageDown' || e.key === 'PageUp' || e.key === 'Home' || e.key === 'End' || e.key === ' ') {
        releaseManualOverride();
      }
    });

    function syncToc(y) {
      if (lockedLink) {
        setActive(lockedLink);
        return;
      }
      var atBottom = maxScroll > 0 && y >= maxScroll - 2;
      if (pinnedBottomLink) {
        var pinnedHead = linkToHead.get(pinnedBottomLink);
        if (atBottom && pinnedHead) {
          var pr = pinnedHead.getBoundingClientRect();
          if (pr.top >= 0 && pr.top < innerHeight) {
            setActive(pinnedBottomLink);
            return;
          }
        }
        pinnedBottomLink = null;
      }

      var offset = cachedHeadingOffset;
      var hit = null;
      for (var i = 0; i < heads.length; i++) {
        if (heads[i].getBoundingClientRect().top - offset <= 0) hit = heads[i];
        else break;
      }
      if (atBottom) {
        var lastHead = heads[heads.length - 1];
        if (lastHead && lastHead.getBoundingClientRect().top < innerHeight) {
          hit = lastHead;
        }
      }
      setActive(map.get(hit || heads[0]));
    }

    function finishProgrammaticScroll() {
      var target = lockedLink;
      clearLock();
      if (!target) return;
      var targetHead = linkToHead.get(target);
      var atBottom = maxScroll > 0 && scrollY >= maxScroll - 2;
      if (atBottom && targetHead) {
        var tr = targetHead.getBoundingClientRect();
        if (tr.top >= 0 && tr.top < innerHeight) {
          pinnedBottomLink = target;
          setActive(target);
          return;
        }
      }
      syncToc(scrollY);
    }

    var hasScrollEnd = 'onscrollend' in window;
    if (hasScrollEnd) {
      window.addEventListener('scrollend', function () {
        if (lockedLink) finishProgrammaticScroll();
      }, { passive: true });
    }

    toc.addEventListener('click', function (e) {
      var link = e.target instanceof Element ? e.target.closest('.toc-link') : null;
      if (!link || !linkToHead.has(link)) return;
      pinnedBottomLink = null;
      lockedLink = link;
      setActive(link);
      if (lockTimer) clearTimeout(lockTimer);
      var lockMs = reduceMotion ? 80 : (hasScrollEnd ? 2400 : 1200);
      lockTimer = setTimeout(finishProgrammaticScroll, lockMs);
    });

    onScroll(syncToc);

    if (location.hash) {
      var hashId = location.hash.slice(1);
      try { hashId = decodeURIComponent(hashId); } catch (e) {}
      var hashHead = hashId && doc.getElementById(hashId);
      if (hashHead && map.has(hashHead)) {
        setActive(map.get(hashHead));
      }
    }
  }

  /* ------------------------------------------------------------------
   * 6.5 正文数据表格自适应横向滚动包裹（覆盖所有嵌套场景与平板/手机断点）
   * ------------------------------------------------------------------ */
  function initProseTables() {
    $$('.prose table').forEach(function (table) {
      if (table.closest('figure.highlight') || table.closest('.table-wrap')) return;
      var wrap = doc.createElement('div');
      wrap.className = 'table-wrap';
      wrap.tabIndex = 0;
      wrap.setAttribute('role', 'region');
      wrap.setAttribute('aria-label', '表格内容');
      table.parentNode.insertBefore(wrap, table);
      wrap.appendChild(table);
    });
  }

  /* ------------------------------------------------------------------
   * 7. 正文图片点击放大（原生 <dialog> Lightbox + Safari closedby 降级）
   * ------------------------------------------------------------------ */
  function initLightbox() {
    if (CFG.lightbox === false) return;
    var dialog = $('#crystal-lightbox');
    if (!dialog) return;
    var lbImg = $('#lightbox-img', dialog);
    var lbCaption = $('#lightbox-caption', dialog);
    if (!lbImg) return;

    function syncZoomable() {
      var canZoom = lbImg.naturalWidth > lbImg.clientWidth + 8 || lbImg.naturalHeight > lbImg.clientHeight + 8;
      lbImg.dataset.zoomable = canZoom ? 'true' : 'false';
      if (!canZoom) lbImg.classList.remove('is-zoomed');
    }

    function open(sourceImg) {
      var src = sourceImg.currentSrc || sourceImg.getAttribute('src');
      if (!src) return;
      lbImg.classList.remove('is-zoomed');
      lbImg.dataset.zoomable = 'false';
      lbImg.src = src;
      lbImg.alt = sourceImg.alt || '';

      var captionText = (sourceImg.getAttribute('title') || sourceImg.alt || '').trim();
      if (lbCaption) {
        lbCaption.textContent = captionText;
        lbCaption.hidden = !captionText;
      }

      if (!dialog.open) dialog.showModal();
      if (lbImg.complete) requestAnimationFrame(syncZoomable);
    }

    lbImg.addEventListener('load', syncZoomable);
    lbImg.addEventListener('click', function () {
      if (lbImg.dataset.zoomable !== 'true' && !lbImg.classList.contains('is-zoomed')) return;
      lbImg.classList.toggle('is-zoomed');
    });

    dialog.addEventListener('click', function (e) {
      if (e.target instanceof Element && e.target.closest('[data-action="lightbox-close"]')) {
        dialog.close();
      }
    });

    dialog.addEventListener('close', function () {
      lbImg.classList.remove('is-zoomed');
      dialog.returnValue = '';
    });

    // Safari 等暂不支持 <dialog closedby="any"> 时的点击遮罩关闭降级
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      var pressedOutside = false;
      var isOutside = function (e) {
        var r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      dialog.addEventListener('pointerdown', function (e) {
        pressedOutside = isOutside(e);
      });
      dialog.addEventListener('pointerup', function (e) {
        if (pressedOutside && isOutside(e) && dialog.open) dialog.close();
        pressedOutside = false;
      });
    }

    $$('.prose img').forEach(function (img) {
      if (img.closest('a') || img.hasAttribute('data-no-lightbox')) return;
      img.setAttribute('data-lightbox', '');
      img.tabIndex = 0;
      img.setAttribute('role', 'button');
      img.setAttribute('aria-label', (img.alt ? img.alt + ' - ' : '') + (I18N.zoomImage || '查看大图'));
      img.addEventListener('click', function () { open(img); });
      img.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          open(img);
        }
      });
    });
  }

  /* ------------------------------------------------------------------
   * 8. 代码复制按钮
   * ------------------------------------------------------------------ */
  var ICON_COPY = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2.5"/><path d="M5 15V5a2 2 0 0 1 2-2h8"/></svg>';
  var ICON_OK = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5 10 17l9-10"/></svg>';

  function initCode() {
    if (CFG.copyCode === false) return;
    $$('.prose figure.highlight').forEach(function (fig) {
      var lang = (fig.className.replace('highlight', '').trim().split(/\s+/)[0] || 'code');
      if (lang === 'plaintext' || lang === 'plain') lang = 'text';
      if (!$('figcaption', fig)) fig.setAttribute('data-lang', lang);

      var btn = doc.createElement('button');
      var resetTimer = 0;
      btn.type = 'button';
      btn.className = 'code-copy';
      btn.innerHTML = ICON_COPY + '<span>' + esc(I18N.copy || '复制') + '</span>';

      function fallbackCopy(text, onOk) {
        var ta = doc.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;pointer-events:none';
        doc.body.appendChild(ta);
        ta.select();
        try {
          if (doc.execCommand('copy')) onOk();
        } catch (e) {}
        ta.remove();
      }

      btn.addEventListener('click', function () {
        var code = $('td.code pre', fig) || $('pre', fig);
        if (!code) return;
        var text = $$('.line', code).map(function (l) { return l.textContent; }).join('\n') || code.textContent || '';
        var ok = function () {
          btn.classList.add('is-done');
          btn.innerHTML = ICON_OK + '<span>' + esc(I18N.copied || '已复制') + '</span>';
          showToast(I18N.codeCopied || '代码已复制到剪贴板');
          clearTimeout(resetTimer);
          resetTimer = setTimeout(function () {
            btn.classList.remove('is-done');
            btn.innerHTML = ICON_COPY + '<span>' + esc(I18N.copy || '复制') + '</span>';
          }, 1500);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(ok).catch(function () { fallbackCopy(text, ok); });
        } else {
          fallbackCopy(text, ok);
        }
      });
      fig.appendChild(btn);
    });
  }

  /* ------------------------------------------------------------------
   * 9. 原生 <dialog> 本地搜索
   * ------------------------------------------------------------------ */
  function initSearch() {
    var dialog = $('#search-dialog');
    if (!dialog || !CFG.search) return;
    var input = $('#search-input', dialog);
    var box = $('#search-results', dialog);
    var data = null;
    var loading = null;
    var activeIdx = -1;
    var returnFocus = null;
    var closeTimer = 0;

    function load() {
      if (data) return Promise.resolve(data);
      if (loading) return loading;
      box.innerHTML = '<p class="search__state">' + esc(I18N.searchLoading || '...') + '</p>';
      loading = fetch(CFG.search)
        .then(function (r) {
          if (!r.ok) throw new Error('HTTP ' + r.status);
          return r.json();
        })
        .then(function (d) {
          data = Array.isArray(d) ? d : [];
          return data;
        })
        .catch(function () {
          loading = null;
          box.innerHTML = '<p class="search__state">' + esc(I18N.searchError || '搜索索引加载失败，请重试') + '</p>';
          return null;
        });
      return loading;
    }

    function open() {
      if (closeTimer) {
        clearTimeout(closeTimer);
        closeTimer = 0;
        dialog.removeAttribute('data-closing');
      }
      if (!dialog.open) {
        var trigger = doc.activeElement;
        // 若从移动端折叠抽屉内触发搜索，关闭抽屉后原按钮不可见，焦点应回退至可见触发按钮
        if (isMobileNav() && trigger instanceof Element && trigger.closest('#left-rail')) {
          trigger = $('[data-action="rail-toggle"]') || $('[data-action="search"]');
        }
        returnFocus = trigger;
        dialog.removeAttribute('data-closing');
        dialog.showModal();
      }
      input.focus();
      input.select();
      load().then(function (d) {
        if (d) render(input.value);
      });
    }

    function close() {
      if (!dialog.open || closeTimer) return;
      var done = function () {
        closeTimer = 0;
        dialog.removeAttribute('data-closing');
        if (dialog.open) dialog.close();
        if (returnFocus && returnFocus.focus && returnFocus.isConnected && (returnFocus.offsetParent !== null || returnFocus === doc.body)) {
          returnFocus.focus();
        }
      };
      if (reduceMotion) return done();
      dialog.setAttribute('data-closing', '1');
      closeTimer = setTimeout(done, 210);
    }

    function escRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
    function mark(text, words) {
      var raw = String(text == null ? '' : text);
      if (!raw || !words || !words.length) return esc(raw);
      var uniq = [];
      words.forEach(function (w) {
        if (w && uniq.indexOf(w) < 0) uniq.push(w);
      });
      if (!uniq.length) return esc(raw);
      uniq.sort(function (a, b) { return b.length - a.length; });
      var re = new RegExp(uniq.map(escRe).join('|'), 'gi');
      var out = '';
      var last = 0;
      var m;
      while ((m = re.exec(raw)) !== null) {
        if (!m[0].length) { re.lastIndex++; continue; }
        if (m.index > last) out += esc(raw.slice(last, m.index));
        out += '<mark>' + esc(m[0]) + '</mark>';
        last = re.lastIndex;
      }
      if (last < raw.length) out += esc(raw.slice(last));
      return out;
    }

    function render(q) {
      q = (q || '').trim();
      activeIdx = -1;
      input.removeAttribute('aria-activedescendant');
      if (!q) {
        var recent = data && data.length ? data.slice(0, 6) : [];
        if (!recent.length) {
          input.setAttribute('aria-expanded', 'false');
          box.innerHTML = '<p class="search__state">' + esc(I18N.searchHint || '') + '</p>';
          return;
        }
        input.setAttribute('aria-expanded', 'true');
        box.innerHTML = '<div class="search__section">最近博文 · 快速直达</div>' + recent.map(function (item, idx) {
          var cats = Array.isArray(item.categories) ? item.categories : [];
          var meta = [item.date].concat(cats).filter(Boolean).join(' · ');
          return '<a class="search__item" id="search-opt-' + idx + '" role="option" aria-selected="false" href="' + esc(item.url) + '">' +
            '<div class="search__item-title">' + esc(item.title || '') + '</div>' +
            (meta ? '<div class="search__item-meta">' + esc(meta) + '</div>' : '') + '</a>';
        }).join('');
        return;
      }
      if (!data) return;
      var words = q.toLowerCase().split(/\s+/).filter(Boolean);
      var res = [];
      data.forEach(function (item) {
        var title = String(item.title || '');
        var content = String(item.content || '');
        var tags = Array.isArray(item.tags) ? item.tags : [];
        var cats = Array.isArray(item.categories) ? item.categories : [];
        var t = title.toLowerCase();
        var c = content.toLowerCase();
        var extra = tags.concat(cats).join(' ').toLowerCase();
        var score = 0;
        var first = -1;
        for (var i = 0; i < words.length; i++) {
          var w = words[i];
          var ti = t.indexOf(w);
          var ci = c.indexOf(w);
          var ei = extra.indexOf(w);
          if (ti < 0 && ci < 0 && ei < 0) return;
          score += (ti >= 0 ? 10 : 0) + (ei >= 0 ? 4 : 0) + (ci >= 0 ? 1 : 0);
          if (ci >= 0 && (first < 0 || ci < first)) first = ci;
        }
        var start = Math.max(0, first - 28);
        var snippet = first >= 0 ? (start > 0 ? '…' : '') + content.slice(start, start + 115) + '…' : content.slice(0, 100);
        res.push({ item: item, score: score, snippet: snippet });
      });
      res.sort(function (a, b) { return b.score - a.score; });
      if (!res.length) {
        input.setAttribute('aria-expanded', 'false');
        box.innerHTML = '<p class="search__state">' + esc(I18N.searchEmpty || '') + '</p>';
        return;
      }
      input.setAttribute('aria-expanded', 'true');
      box.innerHTML = res.slice(0, 18).map(function (r, idx) {
        var cats = Array.isArray(r.item.categories) ? r.item.categories : [];
        var meta = [r.item.date].concat(cats).filter(Boolean).join(' · ');
        return '<a class="search__item" id="search-opt-' + idx + '" role="option" aria-selected="false" href="' + esc(r.item.url) + '">' +
          '<div class="search__item-title">' + mark(r.item.title || '', words) + '</div>' +
          (meta ? '<div class="search__item-meta">' + esc(meta) + '</div>' : '') +
          '<div class="search__item-snippet">' + mark(r.snippet, words) + '</div></a>';
      }).join('');
    }

    function move(d) {
      var items = $$('.search__item', box);
      if (!items.length) return;
      if (items[activeIdx]) {
        items[activeIdx].classList.remove('is-active');
        items[activeIdx].setAttribute('aria-selected', 'false');
      }
      activeIdx = (activeIdx + d + items.length) % items.length;
      items[activeIdx].classList.add('is-active');
      items[activeIdx].setAttribute('aria-selected', 'true');
      input.setAttribute('aria-activedescendant', items[activeIdx].id);
      items[activeIdx].scrollIntoView({ block: 'nearest' });
    }

    var debounce = 0;
    input.addEventListener('input', function () {
      clearTimeout(debounce);
      debounce = setTimeout(function () {
        debounce = 0;
        render(input.value);
      }, 80);
    });
    input.addEventListener('keydown', function (e) {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
      else if (e.key === 'Enter') {
        if (debounce) {
          clearTimeout(debounce);
          debounce = 0;
          render(input.value);
        }
        var a = $$('.search__item', box)[Math.max(activeIdx, 0)];
        if (a) location.href = a.href;
      }
    });
    dialog.addEventListener('cancel', function (e) { e.preventDefault(); close(); });
    dialog.addEventListener('click', function (e) {
      if (e.target instanceof Element && e.target.closest('[data-action="search-close"]')) close();
    });
    // Safari 等暂不支持 <dialog closedby="any"> 时的点击遮罩关闭降级（避免输入框拖选滑出误关）
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      var searchPressedOutside = false;
      var isOutsideSearch = function (e) {
        var r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      dialog.addEventListener('pointerdown', function (e) {
        searchPressedOutside = e.target === dialog && isOutsideSearch(e);
      });
      dialog.addEventListener('pointerup', function (e) {
        if (searchPressedOutside && e.target === dialog && isOutsideSearch(e) && dialog.open) close();
        searchPressedOutside = false;
      });
    }
    $$('[data-action="search"]').forEach(function (b) { b.addEventListener('click', open); });
    doc.addEventListener('keydown', function (e) {
      var target = e.target;
      var tag = (target && target.tagName || '').toLowerCase();
      var editable = !!(target && (target.isContentEditable || tag === 'input' || tag === 'textarea' || tag === 'select'));
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        open();
      } else if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !editable && !dialog.open) {
        e.preventDefault();
        open();
      }
    });
  }

  /* ------------------------------------------------------------------
   * 10. 轻松一刻游戏舞台（全屏切换 + 重新载入）
   * ------------------------------------------------------------------ */
  function initPlayStage() {
    var wrap = $('#play-frame-wrap');
    var frame = $('#play-frame');
    if (!wrap || !frame) return;

    var fsBtn = $('[data-action="play-fullscreen"]');
    if (fsBtn) {
      if (!(wrap.requestFullscreen || wrap.webkitRequestFullscreen)) {
        fsBtn.hidden = true;
      } else {
        var labelSpan = $('span', fsBtn);
        var enterText = fsBtn.getAttribute('data-label-enter') || '全屏游玩';
        var exitText = fsBtn.getAttribute('data-label-exit') || '退出全屏';

        function isFsActive() {
          var el = doc.fullscreenElement || doc.webkitFullscreenElement;
          return el === wrap || el === frame;
        }

        function syncFs() {
          if (labelSpan) labelSpan.textContent = isFsActive() ? exitText : enterText;
        }

        fsBtn.addEventListener('click', function () {
          if (isFsActive()) {
            var exit = doc.exitFullscreen || doc.webkitExitFullscreen;
            if (exit) {
              try {
                var ep = exit.call(doc);
                if (ep && typeof ep.catch === 'function') ep.catch(function () {});
              } catch (e) {}
            }
          } else {
            var req = wrap.requestFullscreen || wrap.webkitRequestFullscreen;
            if (req) {
              try {
                var rp = req.call(wrap);
                if (rp && typeof rp.catch === 'function') {
                  rp.catch(function () { showToast(I18N.playFsUnsupported || '当前浏览器不支持内嵌全屏，请点击新窗口打开'); });
                }
              } catch (e) {
                showToast(I18N.playFsUnsupported || '当前浏览器不支持内嵌全屏，请点击新窗口打开');
              }
            } else {
              showToast(I18N.playFsUnsupported || '当前浏览器不支持内嵌全屏，请点击新窗口打开');
            }
          }
        });

        doc.addEventListener('fullscreenchange', syncFs);
        doc.addEventListener('webkitfullscreenchange', syncFs);
      }
    }

    var reloadBtn = $('[data-action="play-reload"]');
    if (reloadBtn) {
      reloadBtn.addEventListener('click', function () {
        try {
          frame.contentWindow.location.reload();
        } catch (e) {
          frame.src = frame.src;
        }
        showToast(I18N.playReloaded || '小游戏已重新载入');
      });
    }
  }

  /* ------------------------------------------------------------------
   * 11. 全视口一体化 60fps 粒子+24px点阵高光画布 + 标签实时筛选 + 零重算叶节点边缘聚光
   * ------------------------------------------------------------------ */
  var refreshSpotTargets = null;

  function initCanvasParticles() {
    if (reduceMotion || root.getAttribute('data-perf') === 'lite') return;
    var cv = $('#light-canvas-particles');
    if (!cv) return;
    var ctx = cv.getContext('2d', { alpha: true });
    if (!ctx) return;

    var isCoarsePtr = !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);
    var isDark = root.getAttribute('data-theme') === 'dark';
    var w = 0, h = 0, dpr = 1;
    var raf = 0;
    var lastTs = 0;
    var lastScrollY = window.scrollY || 0;
    var scrollVel = 0;
    var ptrX = -999, ptrY = -999;
    var glowX = -999, glowY = -999;
    var glowAlpha = 0;
    var glowTarget = 0;
    var ptrActive = false;
    var lastWasTouch = false;
    var touchFadeTimer = 0;
    var lastInteractTs = 0;

    var particles = [];
    var SPARK_MAX = 24;
    var sparks = [];
    var sparkIdx = 0;
    for (var s = 0; s < SPARK_MAX; s++) {
      sparks.push({ x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 0.65, r: 1.4, kind: 0 });
    }

    function getColor(kind, dark) {
      if (dark) {
        if (kind === 1) return '243, 181, 107';
        if (kind === 2) return '110, 190, 255';
        return '245, 248, 255';
      }
      if (kind === 1) return '0, 113, 227';
      if (kind === 2) return '56, 189, 248';
      return '71, 85, 105';
    }

    function seedParticles() {
      var targetCount = (w <= 960 || isCoarsePtr) ? 30 : 48;
      particles = [];
      for (var i = 0; i < targetCount; i++) {
        var z = 0.35 + Math.random() * 0.65;
        var edgeBias = i < Math.floor(targetCount * 0.44);
        var px = edgeBias
          ? (Math.random() < 0.5 ? Math.random() * w * 0.24 : w - Math.random() * w * 0.24)
          : Math.random() * w;
        var kindRoll = Math.random();
        var kind = kindRoll > 0.72 ? 1 : (kindRoll > 0.44 ? 2 : 0);
        particles.push({
          x: px,
          y: Math.random() * h,
          z: z,
          vx: (Math.random() - 0.5) * 14 * z,
          vy: -(6 + Math.random() * 14) * z,
          r: (0.9 + Math.random() * 1.3) * (0.65 + z * 0.45),
          phase: Math.random() * Math.PI * 2,
          twinkle: 1.1 + Math.random() * 2.1,
          alpha: 0.24 + z * 0.42,
          kind: kind
        });
      }
    }

    function resize() {
      var nw = window.innerWidth || 1280;
      var nh = window.innerHeight || 800;
      var ndpr = Math.min(window.devicePixelRatio || 1, 1.25);
      if (nw === w && nh === h && ndpr === dpr) return;
      w = nw;
      h = nh;
      dpr = ndpr;
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (!particles.length) seedParticles();
    }

    function emitSpark(x, y, vx, vy) {
      var sp = sparks[sparkIdx];
      sparkIdx = (sparkIdx + 1) % SPARK_MAX;
      sp.x = x + (Math.random() - 0.5) * 14;
      sp.y = y + (Math.random() - 0.5) * 14;
      sp.vx = vx + (Math.random() - 0.5) * 34;
      sp.vy = vy + (Math.random() - 0.5) * 34;
      sp.maxLife = 0.55 + Math.random() * 0.45;
      sp.life = sp.maxLife;
      sp.r = 1.05 + Math.random() * 1.35;
      sp.kind = Math.random() > 0.55 ? 1 : (Math.random() > 0.45 ? 2 : 0);
    }

    var lastSparkTs = 0;
    function onPointer(x, y, isTouch) {
      var now = performance.now();
      var dx = ptrActive ? (x - ptrX) : 0;
      var dy = ptrActive ? (y - ptrY) : 0;
      ptrX = x;
      ptrY = y;
      if (glowX < -300 || glowY < -300) {
        glowX = x;
        glowY = y;
      }
      ptrActive = true;
      glowTarget = 1;
      lastWasTouch = !!isTouch;
      lastInteractTs = now;
      clearTimeout(touchFadeTimer);
      if (isTouch) {
        touchFadeTimer = setTimeout(function () {
          glowTarget = 0;
          ptrActive = false;
        }, 1200);
      }
      var speed = Math.hypot(dx, dy);
      if (speed > 4 && now - lastSparkTs > (isTouch ? 28 : 34)) {
        lastSparkTs = now;
        emitSpark(x, y, -dx * 0.35, -dy * 0.35);
      }
      wake();
    }

    window.addEventListener('pointermove', function (e) {
      onPointer(e.clientX, e.clientY, e.pointerType === 'touch');
    }, { passive: true });

    window.addEventListener('touchstart', function (e) {
      var t = e.touches && e.touches[0];
      if (t) onPointer(t.clientX, t.clientY, true);
    }, { passive: true });

    window.addEventListener('touchmove', function (e) {
      var t = e.touches && e.touches[0];
      if (t) onPointer(t.clientX, t.clientY, true);
    }, { passive: true });

    doc.addEventListener('pointerleave', function (e) {
      if (e && e.pointerType === 'touch') return;
      ptrActive = false;
      glowTarget = 0;
    });

    window.addEventListener('scroll', function () {
      var sy = window.scrollY || 0;
      var delta = sy - lastScrollY;
      lastScrollY = sy;
      if (delta) {
        scrollVel = Math.max(-1400, Math.min(1400, scrollVel + delta * 4.2));
        var now = performance.now();
        lastInteractTs = now;
        if (ptrX < -300 || ptrY < -300) {
          onPointer(Math.round(w * 0.5), Math.round(h * 0.42), true);
        } else if (!ptrActive || lastWasTouch) {
          onPointer(ptrX, ptrY, true);
        }
        if (Math.abs(delta) > 3 && now - lastSparkTs > 40) {
          lastSparkTs = now;
          var sx = ptrActive ? ptrX : (Math.random() < 0.5 ? w * (0.06 + Math.random() * 0.14) : w * (0.80 + Math.random() * 0.14));
          var syPos = ptrActive ? ptrY : (Math.random() * h);
          emitSpark(sx, syPos, (Math.random() - 0.5) * 18, -delta * 1.1);
        }
        wake();
      }
    }, { passive: true });

    window.addEventListener('crystal-theme-change', function (e) {
      isDark = e && e.detail ? e.detail.theme === 'dark' : root.getAttribute('data-theme') === 'dark';
    });

    window.addEventListener('resize', function () {
      resize();
      seedParticles();
    }, { passive: true });

    doc.addEventListener('visibilitychange', function () {
      if (doc.hidden) {
        if (raf) { cancelAnimationFrame(raf); raf = 0; }
        lastTs = 0;
      } else {
        wake();
      }
    });

    function tick(ts) {
      raf = 0;
      if (doc.hidden) {
        lastTs = 0;
        return;
      }
      if (root.classList.contains('is-theme-vt')) {
        lastTs = ts;
        raf = requestAnimationFrame(tick);
        return;
      }
      // 桌面与移动端统一 60fps 节流（避免 144Hz 屏空转 2.4 倍重绘），触屏静止时降为 30fps
      var activeNow = (ts - lastInteractTs) < 1200 || Math.abs(scrollVel) > 6;
      var minFrameMs = (isCoarsePtr && !activeNow) ? 32 : 15.5;
      if (lastTs && (ts - lastTs) < minFrameMs) {
        raf = requestAnimationFrame(tick);
        return;
      }
      if (!lastTs) lastTs = ts;
      var dt = Math.min(0.05, Math.max(0.004, (ts - lastTs) / 1000));
      lastTs = ts;

      scrollVel *= Math.exp(-dt * 6.5);
      if (Math.abs(scrollVel) < 0.4) scrollVel = 0;

      glowAlpha += (glowTarget - glowAlpha) * (1 - Math.exp(-dt * 9.5));
      if (ptrActive) {
        glowX += (ptrX - glowX) * (1 - Math.exp(-dt * 16));
        glowY += (ptrY - glowY) * (1 - Math.exp(-dt * 16));
      }

      ctx.clearRect(0, 0, w, h);

      var darkNow = isDark;

      // 1. 像素级对齐 24×24 建筑点阵高光（替代 CSS mask-image，0 次 RecalcStyle）
      if (glowAlpha > 0.015 && glowX > -280 && glowY > -280) {
        var GR = 265;
        var GR2 = GR * GR;
        var startGx = Math.floor((glowX - GR - 12) / 24) * 24 + 12;
        var endGx = glowX + GR;
        var startGy = Math.floor((glowY - GR - 12) / 24) * 24 + 12;
        var endGy = glowY + GR;
        var dotRgb = darkNow ? '255,255,255' : '0,113,227';
        var dotMaxA = (darkNow ? 0.56 : 0.48) * glowAlpha;
        for (var gy = startGy; gy <= endGy; gy += 24) {
          if (gy < 0 || gy > h) continue;
          var dyG = gy - glowY;
          var dy2 = dyG * dyG;
          for (var gx = startGx; gx <= endGx; gx += 24) {
            if (gx < 0 || gx > w) continue;
            var dxG = gx - glowX;
            var d2 = dxG * dxG + dy2;
            if (d2 >= GR2) continue;
            var falloff = 1 - Math.sqrt(d2) / GR;
            var da = falloff * falloff * dotMaxA;
            if (da < 0.02) continue;
            ctx.fillStyle = 'rgba(' + dotRgb + ',' + da.toFixed(3) + ')';
            ctx.beginPath();
            ctx.arc(gx, gy, 1.35, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      // 2. 全视口流动星尘微粒子 + 滚屏视差
      var scrollBoost = Math.min(1, Math.abs(scrollVel) / 280);
      var baseAlphaScale = darkNow ? 0.92 : 0.62;

      for (var i = 0; i < particles.length; i++) {
        var p = particles[i];
        p.phase += dt * p.twinkle;
        p.x += (p.vx + Math.sin(p.phase * 0.7) * 4.5) * dt;
        p.y += (p.vy - scrollVel * p.z * 0.45) * dt;

        if (ptrActive) {
          var dx = p.x - ptrX;
          var dy = p.y - ptrY;
          var dist = Math.hypot(dx, dy);
          if (dist < 175 && dist > 1) {
            var force = (1 - dist / 175);
            p.x += (dx / dist) * force * 24 * dt;
            p.y += (dy / dist) * force * 24 * dt;
          }
        }

        if (p.x < -12) p.x = w + 12;
        else if (p.x > w + 12) p.x = -12;
        if (p.y < -12) p.y = h + 12;
        else if (p.y > h + 12) p.y = -12;

        var tw = 0.58 + 0.42 * Math.sin(p.phase);
        var prox = 0;
        if (ptrActive) {
          var pd = Math.hypot(p.x - ptrX, p.y - ptrY);
          if (pd < 210) prox = 1 - pd / 210;
        }
        var a = Math.min(0.95, p.alpha * tw * baseAlphaScale + prox * 0.42 + scrollBoost * 0.24);
        var rad = p.r * (1 + prox * 0.45 + scrollBoost * 0.18);
        var rgb = getColor(p.kind, darkNow);

        if (prox > 0.18 || scrollBoost > 0.2 || p.r > 1.75) {
          ctx.fillStyle = 'rgba(' + rgb + ',' + (a * 0.22).toFixed(3) + ')';
          ctx.beginPath();
          ctx.arc(p.x, p.y, rad * 3.0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = 'rgba(' + rgb + ',' + a.toFixed(3) + ')';
        ctx.beginPath();
        ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
        ctx.fill();
      }

      // 3. 滑动/光标星尘拖尾微光
      for (var k = 0; k < SPARK_MAX; k++) {
        var sp = sparks[k];
        if (sp.life <= 0) continue;
        sp.life = Math.max(0, sp.life - dt);
        var tNorm = sp.life / sp.maxLife;
        sp.x += sp.vx * dt;
        sp.y += (sp.vy - scrollVel * 0.22) * dt;
        sp.vx *= Math.exp(-dt * 3.2);
        sp.vy *= Math.exp(-dt * 3.2);
        var sa = tNorm * tNorm * (darkNow ? 0.86 : 0.65);
        var sr = sp.r * (0.45 + 0.65 * tNorm);
        var sRgb = getColor(sp.kind, darkNow);
        ctx.fillStyle = 'rgba(' + sRgb + ',' + (sa * 0.26).toFixed(3) + ')';
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, sr * 3.0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(' + sRgb + ',' + sa.toFixed(3) + ')';
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, sr, 0, Math.PI * 2);
        ctx.fill();
      }

      raf = requestAnimationFrame(tick);
    }

    function wake() {
      if (doc.hidden) return;
      if (!raf) {
        lastTs = 0;
        raf = requestAnimationFrame(tick);
      }
    }

    resize();
    wake();
  }

  function initTagFilter() {
    var input = $('#tag-filter-input');
    var wall = $('#tag-wall');
    if (!input || !wall) return;
    var items = $$('[data-tag-name]', wall);
    var empty = $('#tag-wall-empty');
    input.addEventListener('input', function () {
      var q = input.value.trim().toLowerCase();
      var hits = 0;
      items.forEach(function (a) {
        var ok = !q || (a.getAttribute('data-tag-name') || '').indexOf(q) >= 0;
        a.hidden = !ok;
        if (ok) hits++;
      });
      if (empty) empty.hidden = hits > 0;
    });
  }

  function initGridSpotlight() {
    if (reduceMotion || root.getAttribute('data-perf') === 'lite') return;
    var SPOT_SEL = '.post-glass, .cat-card, .related-card, .rail-nav-card, .profile-card, .stream-bar, .toc-card, .comments-card, .timeline__card, .tag-wall, .pagination, .blog-footer';
    var isCoarsePtr = !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);
    var minInterval = isCoarsePtr ? 32 : 16;
    var targets = [];
    var rectDirty = true;
    var raf = 0;
    var lastPaintTs = 0;
    var cx = -999, cy = -999;
    var active = false;
    var clearTimer = 0;

    function buildTargets() {
      var nodes = $$(SPOT_SEL);
      targets = [];
      for (var i = 0; i < nodes.length; i++) {
        var el = nodes[i];
        var rim = el.querySelector(':scope > .spot-rim');
        var orb = rim ? rim.querySelector(':scope > .spot-rim__orb') : null;
        if (!rim) {
          rim = doc.createElement('span');
          rim.className = 'spot-rim';
          rim.setAttribute('aria-hidden', 'true');
          el.appendChild(rim);
        }
        if (!orb) {
          orb = doc.createElement('i');
          orb.className = 'spot-rim__orb';
          rim.appendChild(orb);
        }
        targets.push({ el: el, orb: orb, rect: null, lastGl: '0', lastX: -9999, lastY: -9999 });
      }
      rectDirty = true;
    }

    refreshSpotTargets = buildTargets;
    buildTargets();

    function paint(ts) {
      raf = 0;
      if (lastPaintTs && (ts - lastPaintTs) < minInterval) {
        raf = requestAnimationFrame(paint);
        return;
      }
      lastPaintTs = ts;
      if (!targets.length) return;
      if (!active) {
        for (var j = 0; j < targets.length; j++) {
          var tj = targets[j];
          if (tj.lastGl !== '0') {
            tj.lastGl = '0';
            tj.orb.style.opacity = '0';
          }
        }
        return;
      }
      var vh = window.innerHeight || 900;
      if (rectDirty) {
        for (var k = 0; k < targets.length; k++) {
          var tk = targets[k];
          if (!tk.el.isConnected || tk.el.hidden) {
            tk.rect = null;
            continue;
          }
          var br = tk.el.getBoundingClientRect();
          tk.rect = (br.width > 0 && br.height > 0 && br.bottom >= -260 && br.top <= vh + 260) ? br : null;
        }
        rectDirty = false;
      }
      for (var i = 0; i < targets.length; i++) {
        var t = targets[i];
        var r = t.rect;
        if (!r) {
          if (t.lastGl !== '0') {
            t.lastGl = '0';
            t.orb.style.opacity = '0';
          }
          continue;
        }
        var rx = Math.round(cx - r.left);
        var ry = Math.round(cy - r.top);
        var dx = rx < 0 ? -rx : (rx > r.width ? rx - r.width : 0);
        var dy = ry < 0 ? -ry : (ry > r.height ? ry - r.height : 0);
        var dist = Math.hypot(dx, dy);
        if (dist < 260) {
          var glStr = (Math.round(Math.max(0, 1 - dist / 260) * 40) / 40).toFixed(2);
          if (Math.abs(rx - t.lastX) >= 3 || Math.abs(ry - t.lastY) >= 3) {
            t.lastX = rx;
            t.lastY = ry;
            t.orb.style.transform = 'translate3d(' + rx + 'px,' + ry + 'px,0)';
          }
          if (glStr !== t.lastGl) {
            t.lastGl = glStr;
            t.orb.style.opacity = glStr;
          }
        } else if (t.lastGl !== '0') {
          t.lastGl = '0';
          t.orb.style.opacity = '0';
        }
      }
    }

    function schedule() {
      if (!raf) raf = requestAnimationFrame(paint);
    }

    function updatePos(x, y, isTouch) {
      cx = x;
      cy = y;
      active = true;
      clearTimeout(clearTimer);
      if (isTouch) {
        clearTimer = setTimeout(function () {
          active = false;
          schedule();
        }, 1200);
      }
      schedule();
    }

    window.addEventListener('pointermove', function (e) {
      updatePos(e.clientX, e.clientY, e.pointerType === 'touch');
    }, { passive: true });

    window.addEventListener('touchstart', function (e) {
      var t = e.touches && e.touches[0];
      if (t) updatePos(t.clientX, t.clientY, true);
    }, { passive: true });

    window.addEventListener('touchmove', function (e) {
      var t = e.touches && e.touches[0];
      if (t) updatePos(t.clientX, t.clientY, true);
    }, { passive: true });

    window.addEventListener('scroll', function () {
      rectDirty = true;
      if (active) {
        schedule();
      } else {
        updatePos(Math.round(window.innerWidth * 0.5), Math.round(window.innerHeight * 0.42), true);
      }
    }, { passive: true });

    window.addEventListener('resize', function () {
      rectDirty = true;
    }, { passive: true });

    doc.addEventListener('pointerleave', function (e) {
      if (e && e.pointerType === 'touch') return;
      active = false;
      schedule();
    });
  }

  /* ------------------------------------------------------------------
   * 12. 全站「地球 ⇄ 黑洞」动态滑动主题切换 + Giscus 评论主题联动
   * ------------------------------------------------------------------ */
  function initThemeToggle() {
    var btns = $$('[data-theme-toggle]');
    var labels = $$('[data-theme-label]');
    var subs = $$('[data-theme-sub]');
    var metaColor = $('#meta-theme-color');
    var metaScheme = $('#meta-color-scheme');

    function getTheme() {
      return root.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
    }

    function syncGiscusTheme(theme) {
      var giscusTheme = theme === 'dark' ? 'transparent_dark' : 'noborder_light';
      var giscusFrame = $('iframe.giscus-frame');
      if (giscusFrame && giscusFrame.contentWindow) {
        try {
          giscusFrame.contentWindow.postMessage(
            { giscus: { setConfig: { theme: giscusTheme } } },
            'https://giscus.app'
          );
        } catch (e) {}
      }
    }

    function syncUI(theme) {
      var isDark = theme === 'dark';
      btns.forEach(function (b) {
        b.setAttribute('aria-checked', isDark ? 'true' : 'false');
        b.setAttribute('aria-label', isDark ? '当前黑洞深色主题，点击滑动切换至地球浅色主题' : '当前地球浅色主题，点击滑动切换至黑洞深色主题');
      });
      labels.forEach(function (el) { el.textContent = isDark ? '黑洞深空' : '地球浅色'; });
      subs.forEach(function (el) { el.textContent = isDark ? 'BLACK HOLE · DARK' : 'EARTH · LIGHT'; });
      if (metaColor) {
        metaColor.setAttribute('content', isDark ? (doc.body.classList.contains('page-alien-booster') ? '#04060d' : '#0b0b0d') : '#ffffff');
      }
      if (metaScheme) metaScheme.setAttribute('content', isDark ? 'dark' : 'light');
    }

    function applyTheme(next, announce) {
      var theme = next === 'dark' ? 'dark' : 'light';
      root.setAttribute('data-theme', theme);
      try { localStorage.setItem('crystal-theme', theme); } catch (e) {}
      syncUI(theme);
      syncGiscusTheme(theme);
      try {
        window.dispatchEvent(new CustomEvent('crystal-theme-change', { detail: { theme: theme } }));
      } catch (e) {}
      if (announce) {
        showToast(theme === 'dark' ? '已切换至黑洞深空主题' : '已切换至地球浅色主题');
      }
    }

    function resyncFromStorage() {
      var saved = null;
      try { saved = localStorage.getItem('crystal-theme'); } catch (e) {}
      if ((saved === 'dark' || saved === 'light') && saved !== getTheme()) {
        applyTheme(saved, false);
      } else {
        syncUI(getTheme());
        syncGiscusTheme(getTheme());
      }
    }

    syncUI(getTheme());
    doc.addEventListener('prerenderingchange', resyncFromStorage);
    window.addEventListener('pageshow', resyncFromStorage);

    var activeThemeVT = null;
    var vtSeq = 0;
    var toastDelayTimer = 0;
    var fallbackPulseEl = null;
    var fallbackPulseAnim = null;

    function playFallbackEclipse(btn, toDark) {
      if (reduceMotion || typeof doc.body.animate !== 'function') return;
      if (!fallbackPulseEl) {
        fallbackPulseEl = doc.createElement('div');
        fallbackPulseEl.setAttribute('aria-hidden', 'true');
        doc.body.appendChild(fallbackPulseEl);
      }
      fallbackPulseEl.className = 'theme-eclipse-fallback ' + (toDark ? 'theme-eclipse-fallback--to-dark' : 'theme-eclipse-fallback--to-light');
      var r = btn.getBoundingClientRect();
      var cx = Math.round(r.left + r.width * 0.5);
      var cy = Math.round(r.top + r.height * 0.5);
      if (fallbackPulseAnim) {
        try { fallbackPulseAnim.cancel(); } catch (e) {}
      }
      try {
        fallbackPulseAnim = fallbackPulseEl.animate([
          { transform: 'translate3d(' + cx + 'px,' + cy + 'px,0) scale(0.03)', opacity: 0.92 },
          { transform: 'translate3d(' + cx + 'px,' + cy + 'px,0) scale(1)', opacity: 0 }
        ], {
          duration: 420,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          fill: 'none'
        });
      } catch (e) {}
    }

    btns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var next = getTheme() === 'dark' ? 'light' : 'dark';
        var isWebGLPage = doc.body.classList.contains('page-alien-booster');
        var useVT = typeof doc.startViewTransition === 'function' && !reduceMotion && !isWebGLPage && root.getAttribute('data-perf') !== 'lite';
        if (!useVT) {
          window.__crystalThemeSwitchUntil = performance.now() + 450;
          applyTheme(next, false);
          if (!isWebGLPage) playFallbackEclipse(btn, next === 'dark');
          clearTimeout(toastDelayTimer);
          toastDelayTimer = setTimeout(function () {
            showToast(next === 'dark' ? '已切换至黑洞深空主题' : '已切换至地球浅色主题');
          }, 120);
          return;
        }

        clearTimeout(toastDelayTimer);
        if (activeThemeVT) {
          try { activeThemeVT.skipTransition(); } catch (e) {}
        }
        var mySeq = ++vtSeq;
        var r = btn.getBoundingClientRect();
        var cx = Math.round(r.left + r.width * 0.5);
        var cy = Math.round(r.top + r.height * 0.5);
        var maxR = Math.ceil(Math.hypot(Math.max(cx, window.innerWidth - cx), Math.max(cy, window.innerHeight - cy)));

        if (typeof window.crystalDetachLiquidLensAll === 'function') {
          window.crystalDetachLiquidLensAll();
        }
        window.__crystalThemeSwitchUntil = performance.now() + 560;
        root.classList.add('is-theme-vt');

        var vt = null;
        try {
          vt = doc.startViewTransition(function () {
            applyTheme(next, false);
          });
        } catch (err) {
          root.classList.remove('is-theme-vt');
          applyTheme(next, true);
          return;
        }
        activeThemeVT = vt;
        window.__crystalActiveVT = vt;
        vt.ready.then(function () {
          if (mySeq !== vtSeq) return;
          root.animate(
            {
              clipPath: [
                'circle(0px at ' + cx + 'px ' + cy + 'px)',
                'circle(' + maxR + 'px at ' + cx + 'px ' + cy + 'px)'
              ]
            },
            {
              duration: 420,
              easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
              pseudoElement: '::view-transition-new(root)'
            }
          );
        }).catch(function () {});
        vt.finished.finally(function () {
          if (mySeq !== vtSeq) return;
          activeThemeVT = null;
          window.__crystalActiveVT = null;
          root.classList.remove('is-theme-vt');
          showToast(next === 'dark' ? '已切换至黑洞深空主题' : '已切换至地球浅色主题');
        });
      });
    });

    window.addEventListener('storage', function (e) {
      if (e.key === 'crystal-theme' && (e.newValue === 'dark' || e.newValue === 'light')) {
        applyTheme(e.newValue, false);
      }
    });
  }

  /* ------------------------------------------------------------------
   * 13. 全站 Cloudflare 流量快照 + 单篇博文 Vercount 阅读量（空闲异步，零阻塞首屏）
   * ------------------------------------------------------------------ */
  function initTrafficCounter() {
    var cfg = CFG.counter;
    if (!cfg) return;

    var siteUvEl = $('#busuanzi_value_site_uv');
    var sitePvEl = $('#busuanzi_value_site_pv');
    var postPvNodes = cfg.postPv ? $$('[data-post-pv]') : [];
    if (!siteUvEl && !sitePvEl && !postPvNodes.length) return;

    var TIMEOUT = 6000;
    var DEDUPE_MS = 3000;
    var CACHE_TTL = 5 * 60 * 1000;
    var LOCAL_HOSTS = ['localhost', '127.0.0.1', '::1', '0.0.0.0', ''];
    var isLocal = LOCAL_HOSTS.indexOf(window.location.hostname) !== -1;

    function formatShort(n) {
      if (typeof n !== 'number' || !isFinite(n) || n < 0) return null;
      if (n < 10000) return String(Math.round(n));
      var wan = n / 10000;
      var text = wan >= 100 ? String(Math.round(wan)) : wan.toFixed(1).replace(/\.0$/, '');
      return text + ' 万';
    }

    function formatUpdatedAt(value) {
      if (!value) return '';
      try {
        var date = new Date(value);
        if (!isFinite(date.getTime())) return String(value);
        return date.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false });
      } catch (e) {
        return String(value);
      }
    }

    function fetchJson(url, opts) {
      return new Promise(function (resolve) {
        var ac = typeof AbortController === 'function' ? new AbortController() : null;
        var timer = setTimeout(function () { if (ac) ac.abort(); }, TIMEOUT);
        var reqOpts = Object.assign({ headers: { Accept: 'application/json' } }, opts || {});
        if (ac) reqOpts.signal = ac.signal;
        fetch(url, reqOpts)
          .then(function (res) { clearTimeout(timer); if (!res.ok) throw new Error('HTTP ' + res.status); return res.json(); })
          .then(function (json) { resolve(json); })
          .catch(function () { clearTimeout(timer); resolve(null); });
      });
    }

    function renderSiteVal(el, val, label, updatedAt) {
      if (!el) return;
      if (val === null || typeof val === 'undefined' || !isFinite(val) || val < 0) {
        el.textContent = '暂无数据';
        el.classList.add('pv-unavailable');
        el.removeAttribute('title');
        return;
      }
      var numText = Number(val).toLocaleString('zh-CN');
      var tip = 'Cloudflare · ' + label;
      var upd = formatUpdatedAt(updatedAt);
      if (upd) tip += ' · 更新于 ' + upd;
      el.classList.remove('pv-unavailable');
      el.textContent = numText;
      el.setAttribute('title', tip);
      el.setAttribute('aria-label', label + ' ' + numText);
    }

    function renderPostVal(el, val) {
      if (!el) return;
      if (val === null || typeof val === 'undefined' || !isFinite(val) || val < 0) {
        el.textContent = '暂无数据';
        el.classList.add('pv-unavailable');
        el.removeAttribute('title');
        return;
      }
      el.classList.remove('pv-unavailable');
      el.textContent = formatShort(val) || '暂无数据';
      el.setAttribute('title', '完整阅读量 ' + Number(val).toLocaleString('zh-CN'));
    }

    function cacheGet(key) {
      try {
        var raw = sessionStorage.getItem(key);
        if (!raw) return null;
        var obj = JSON.parse(raw);
        if (!obj || Date.now() - obj.t > CACHE_TTL) return null;
        return obj.v;
      } catch (e) { return null; }
    }

    function cacheSet(key, val) {
      try { sessionStorage.setItem(key, JSON.stringify({ v: val, t: Date.now() })); } catch (e) {}
    }

    function shouldPost(url) {
      try {
        var k = 'wp-pv-post:' + url;
        var last = Number(sessionStorage.getItem(k) || 0);
        if (Date.now() - last < DEDUPE_MS) return false;
        sessionStorage.setItem(k, String(Date.now()));
        return true;
      } catch (e) { return true; }
    }

    function toFiniteNonNeg(raw) {
      if (raw === null || raw === '' || typeof raw === 'undefined') return null;
      var n = Number(raw);
      return isFinite(n) && n >= 0 ? n : null;
    }

    function runCounter() {
      // 1. 全站 Cloudflare Zone Analytics 每日快照
      if (siteUvEl || sitePvEl) {
        var snapUrl = cfg.snapshotUrl || '/data/cloudflare-traffic.json';
        var cachedSnap = cacheGet('wp-cf-snap');
        if (cachedSnap && typeof cachedSnap.visitors === 'number' && typeof cachedSnap.pageViews === 'number') {
          renderSiteVal(siteUvEl, cachedSnap.visitors, '访问人数', cachedSnap.updatedAt);
          renderSiteVal(sitePvEl, cachedSnap.pageViews, '总访问量', cachedSnap.updatedAt);
        } else {
          fetchJson(snapUrl, { method: 'GET', credentials: 'same-origin', cache: 'no-store' }).then(function (json) {
            var v = json ? toFiniteNonNeg(json.visitors) : null;
            var p = json ? toFiniteNonNeg(json.pageViews) : null;
            var u = json && typeof json.updatedAt === 'string' ? json.updatedAt : '';
            if (v !== null && p !== null) cacheSet('wp-cf-snap', { visitors: v, pageViews: p, updatedAt: u });
            renderSiteVal(siteUvEl, v, '访问人数', u);
            renderSiteVal(sitePvEl, p, '总访问量', u);
          });
        }
      }

      // 2. 单篇文章阅读量（Vercount API：与 canonical 地址对齐，仅正式生产域名 POST 累加，本地与预览域名只读不污染数据）
      if (postPvNodes.length && cfg.vercountApi) {
        var isArticlePage = doc.body.classList.contains('page-post');
        var canonicalLink = $('link[rel="canonical"]');
        var canonicalHref = canonicalLink ? (canonicalLink.getAttribute('href') || '').trim() : '';
        var isProdOrigin = !isLocal && (!canonicalHref || canonicalHref.indexOf(window.location.origin + '/') === 0);
        postPvNodes.forEach(function (el) {
          var rawPath = el.getAttribute('data-post-pv');
          if (!rawPath) return;
          var targetUrl = '';
          try {
            targetUrl = (isArticlePage && canonicalHref) ? canonicalHref : new URL(rawPath, window.location.origin).href;
          } catch (e) { return; }
          var ck = 'wp-pv-cache:' + targetUrl;
          var cachedPv = cacheGet(ck);
          if (cachedPv !== null) {
            renderPostVal(el, cachedPv);
            return;
          }
          var usePost = isArticlePage && isProdOrigin && shouldPost(targetUrl);
          var reqUrl = usePost ? cfg.vercountApi : (cfg.vercountApi + '?url=' + encodeURIComponent(targetUrl));
          var reqOpts = usePost
            ? { method: 'POST', credentials: 'omit', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify({ url: targetUrl, isNewUv: false }) }
            : { method: 'GET', credentials: 'omit' };
          fetchJson(reqUrl, reqOpts).then(function (json) {
            var d = json && json.data && typeof json.data === 'object' ? json.data : json;
            var pv = d ? toFiniteNonNeg(d.page_pv) : null;
            if (pv !== null) cacheSet(ck, pv);
            renderPostVal(el, pv);
          });
        });
      }
    }

    setTimeout(runCounter, 120);
  }

  function runSafe(fn) {
    try { fn(); } catch (err) { if (window.console && console.error) console.error(err); }
  }

  function boot() {
    window.__crystalBooted = true;
    try {
      runSafe(initShortcuts);
      runSafe(initThemeToggle);
      initIntro(initReveal);
      // 将涉及布局测量的导航胶囊、筛选栏与目录进度推迟至首帧绘制窗口，彻底消除切页 DCL 前强制重排
      requestAnimationFrame(function () {
        runSafe(initRailNav);
        runSafe(initFilters);
        runSafe(initProgressAndToc);
        runSafe(initCanvasParticles);
        runSafe(initTagFilter);
        runSafe(initGlassOptics);
        runSafe(initGridSpotlight);
        runSafe(initProseTables);
        runSafe(initLightbox);
        runSafe(initCode);
        runSafe(initSearch);
        runSafe(initPlayStage);
        runSafe(initTrafficCounter);
      });
    } catch (err) {
      if (window.__crystalFallback) window.__crystalFallback();
      throw err;
    }
  }

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', boot);
  else boot();
})();

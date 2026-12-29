/* global hexo */
'use strict';

const { countWords, makeExcerpt, toArray } = require('../lib/utils');

const IMAGE_MIME = {
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.avif': 'image/avif'
};

function resolveAvatar(theme) {
  return (theme && theme.profile && theme.profile.avatar) || '/images/avatar.png';
}

function resolveFavicon(theme) {
  return (theme && theme.favicon) || resolveAvatar(theme);
}

function detectImageMime(src) {
  const clean = String(src || '').split(/[?#]/)[0].toLowerCase();
  const dot = clean.lastIndexOf('.');
  return dot >= 0 ? (IMAGE_MIME[clean.slice(dot)] || '') : '';
}

hexo.extend.helper.register('crystal_words', function (content) {
  const n = countWords(content);
  return n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(n);
});

hexo.extend.helper.register('crystal_read_min', function (content) {
  const wpm = (this.theme.post && this.theme.post.wpm) || 320;
  return Math.max(1, Math.round(countWords(content) / wpm));
});

hexo.extend.helper.register('crystal_excerpt', function (post, length) {
  return makeExcerpt(post, length || this.theme.excerpt_length || 76);
});

hexo.extend.helper.register('crystal_first_cat', function (post) {
  const list = toArray(post && post.categories);
  return list.length ? list[0] : null;
});

hexo.extend.helper.register('crystal_related_posts', function (post, limit) {
  if (!post || !this.site || !this.site.posts) return [];
  const max = Number(limit) || (this.theme.post && this.theme.post.related_count) || 3;
  const tagSet = new Set(toArray(post.tags).map((t) => t.name));
  const catSet = new Set(toArray(post.categories).map((c) => c.name));

  const scored = [];
  this.site.posts.forEach((p) => {
    if (!p || p.published === false) return;
    if ((post._id && p._id === post._id) || p.path === post.path) return;

    let score = 0;
    toArray(p.tags).forEach((t) => {
      if (tagSet.has(t.name)) score += 3;
    });
    toArray(p.categories).forEach((c) => {
      if (catSet.has(c.name)) score += 2;
    });

    scored.push({
      post: p,
      score,
      time: p.date ? p.date.valueOf() : 0
    });
  });

  scored.sort((a, b) => (b.score - a.score) || (b.time - a.time));
  return scored.slice(0, max).map((item) => item.post);
});

hexo.extend.helper.register('crystal_page_title', function () {
  const { page, config } = this;
  const __ = this.__.bind(this);
  const _p = this._p.bind(this);
  let t = page.title;
  if (this.is_archive()) {
    if (page.year) {
      const ym = page.month ? `${page.year}-${String(page.month).padStart(2, '0')}` : String(page.year);
      t = `${ym} · ${__('archives')}`;
    } else {
      t = __('archives');
    }
  }
  if (this.is_category()) t = page.category;
  if (this.is_tag()) t = '#' + page.tag;
  if (this.is_home() && page.current > 1) t = _p('page_num', page.current);
  return t ? `${t} · ${config.title}` : config.title;
});

hexo.extend.helper.register('crystal_avatar', function () {
  return resolveAvatar(this.theme);
});

hexo.extend.helper.register('crystal_favicon', function () {
  return resolveFavicon(this.theme);
});

hexo.extend.helper.register('crystal_image_mime', function (src) {
  return detectImageMime(src);
});

hexo.extend.helper.register('crystal_safe_json', function (value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
});

hexo.extend.helper.register('crystal_intro_here', function () {
  const intro = this.theme && this.theme.intro;
  if (!intro || !intro.enable) return false;
  return !intro.home_only || (this.is_home() && (this.page.current || 1) === 1);
});

hexo.extend.helper.register('crystal_menu_items', function () {
  const menu = (this.theme && this.theme.menu) || {};
  const normPath = '/' + String((this.page && this.page.path) || '').replace(/^\/+/, '');
  const site = this.site || {};
  return Object.keys(menu).map((key) => {
    const item = menu[key];
    const href = typeof item === 'string' ? item : item.path;
    const icon = typeof item === 'string' ? 'home' : (item.icon || 'home');
    const normHref = '/' + String(href || '/').replace(/^\/+/, '');
    const prefix = normHref.endsWith('/') ? normHref : normHref + '/';
    const active = normHref === '/'
      ? this.is_home()
      : (normPath === normHref || normPath === prefix || normPath.indexOf(prefix) === 0);
    const count = key === 'home'
      ? (site.posts ? site.posts.length : '')
      : key === 'categories'
        ? (site.categories ? site.categories.length : '')
        : key === 'tags'
          ? (site.tags ? site.tags.length : '')
          : '';
    return { key, href, icon, active, count };
  });
});

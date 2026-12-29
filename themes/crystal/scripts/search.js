/* global hexo */
'use strict';

const { deepMerge } = require('hexo-util');
const { cleanText, countWords, makeExcerpt, toArray } = require('../lib/utils');

function resolveThemeConfig(ctx) {
  return deepMerge(ctx.theme.config || {}, ctx.config.theme_config || {});
}

hexo.extend.generator.register('crystal-search', function (locals) {
  const theme = resolveThemeConfig(this);
  const cfg = theme.search || {};
  if (!cfg.enable) return;

  const limit = cfg.content_length || 4000;
  const urlFor = hexo.extend.helper.get('url_for').bind(this);
  const items = [];

  const push = (doc) => {
    if (doc.indexing === false || doc.search === false) return;
    let bodyText = cleanText(doc.content, true);
    if (!bodyText) {
      const parts = [doc.subtitle, doc.description];
      if (doc.card && typeof doc.card === 'object') {
        parts.push(doc.card.name, doc.card.title, doc.card.bio);
        if (Array.isArray(doc.card.tags)) parts.push(doc.card.tags.join(' '));
      }
      bodyText = cleanText(parts.filter(Boolean).join(' · '), true);
    }
    items.push({
      title: doc.title || '',
      url: urlFor(doc.path),
      date: doc.date ? doc.date.format('YYYY-MM-DD') : '',
      tags: toArray(doc.tags).map((t) => t.name),
      categories: toArray(doc.categories).map((c) => c.name),
      content: bodyText.slice(0, limit)
    });
  };

  locals.posts.sort('-date').filter((p) => p.published !== false).forEach(push);
  locals.pages.filter((p) => p.title && !/^(categories|tags|404)$/.test(p.layout || '')).forEach(push);

  return {
    path: cfg.path || 'search.json',
    data: JSON.stringify(items)
  };
});

hexo.extend.generator.register('crystal-posts-index', function (locals) {
  const theme = resolveThemeConfig(this);
  const postCfg = theme.post || {};
  const wpm = postCfg.wpm || 320;
  const showReadMin = !!postCfg.reading_time;
  const excerptLen = theme.excerpt_length || 76;
  const dateFmt = this.config.date_format || 'YYYY-MM-DD';
  const orderBy = (this.config.index_generator && this.config.index_generator.order_by) || '-date';
  const urlFor = hexo.extend.helper.get('url_for').bind(this);

  const sorted = locals.posts.sort(orderBy).toArray().filter((p) => p.published !== false);
  sorted.sort((a, b) => (b.sticky || 0) - (a.sticky || 0));

  const items = sorted.map((p) => ({
    title: p.title || '',
    url: urlFor(p.path),
    date: p.date ? p.date.format(dateFmt) : '',
    dateXml: p.date ? p.date.toISOString() : '',
    sticky: !!p.sticky,
    readMin: showReadMin ? Math.max(1, Math.round(countWords(p.content) / wpm)) : null,
    excerpt: makeExcerpt(p, excerptLen),
    categories: toArray(p.categories).map((c) => ({ name: c.name, url: urlFor(c.path) })),
    tags: toArray(p.tags).slice(0, 2).map((t) => ({ name: t.name, url: urlFor(t.path) }))
  }));

  return {
    path: 'posts-index.json',
    data: JSON.stringify(items)
  };
});

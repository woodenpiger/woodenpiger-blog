/* global hexo */
'use strict';

const { makeExcerpt } = require('../lib/utils');

function escXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function getBaseUrl(config) {
  return String((config && config.url) || '').replace(/\/+$/, '');
}

function toAbsUrl(base, rawPath) {
  const clean = String(rawPath || '')
    .replace(/(^|\/)index\.html$/, '$1')
    .replace(/^\/+/, '');
  const encoded = clean
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  return base + '/' + encoded;
}

function toIsoDate(d) {
  if (!d) return new Date().toISOString();
  if (typeof d.toISOString === 'function') return d.toISOString();
  const parsed = new Date(d);
  return Number.isNaN(parsed.valueOf()) ? new Date().toISOString() : parsed.toISOString();
}

hexo.extend.generator.register('crystal_seo', function (locals) {
  const base = getBaseUrl(this.config);
  if (!base) return [];

  const posts = locals.posts
    .filter((p) => p && p.published !== false)
    .sort('-date')
    .toArray();

  const latestPostDate = posts.length
    ? toIsoDate(posts[0].updated || posts[0].date)
    : new Date().toISOString();

  /* 1. robots.txt */
  const robotsTxt = [
    'User-agent: *',
    'Allow: /',
    'Disallow: /404.html',
    '',
    'Sitemap: ' + base + '/sitemap.xml',
    ''
  ].join('\n');

  /* 2. sitemap.xml */
  const urlMap = new Map();
  const addUrl = (loc, lastmod, changefreq, priority) => {
    if (!loc || urlMap.has(loc)) return;
    urlMap.set(loc, { loc, lastmod, changefreq, priority });
  };

  addUrl(base + '/', latestPostDate, 'daily', '1.0');

  posts.forEach((p) => {
    addUrl(
      toAbsUrl(base, p.path),
      toIsoDate(p.updated || p.date),
      'monthly',
      '0.8'
    );
  });

  locals.pages.forEach((pg) => {
    if (!pg || pg.layout === '404' || /^404(?:\.html)?$/i.test(String(pg.path || ''))) return;
    if (/^(?:games|data)\//i.test(String(pg.path || ''))) return;
    addUrl(
      toAbsUrl(base, pg.path),
      toIsoDate(pg.updated || pg.date || latestPostDate),
      'monthly',
      pg.layout === 'alien-booster' || pg.layout === 'about-card' ? '0.8' : '0.6'
    );
  });

  [
    this.config.archive_dir || 'archives',
    this.config.category_dir || 'categories',
    this.config.tag_dir || 'tags'
  ].forEach((dir) => {
    addUrl(toAbsUrl(base, String(dir).replace(/^\/+|\/+$/g, '') + '/'), latestPostDate, 'weekly', '0.5');
  });

  const sitemapEntries = Array.from(urlMap.values()).map((u) => [
    '  <url>',
    '    <loc>' + escXml(u.loc) + '</loc>',
    '    <lastmod>' + escXml(u.lastmod) + '</lastmod>',
    '    <changefreq>' + escXml(u.changefreq) + '</changefreq>',
    '    <priority>' + escXml(u.priority) + '</priority>',
    '  </url>'
  ].join('\n'));

  const sitemapXml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    sitemapEntries.join('\n'),
    '</urlset>',
    ''
  ].join('\n');

  /* 3. atom.xml (Atom 1.0 RSS) */
  const siteTitle = this.config.title || 'Blog';
  const siteSubtitle = this.config.subtitle || this.config.description || '';
  const authorName = (this.theme && this.theme.profile && this.theme.profile.name) || this.config.author || siteTitle;

  const feedEntries = posts.slice(0, 20).map((p) => {
    const link = toAbsUrl(base, p.path);
    const published = toIsoDate(p.date);
    const updated = toIsoDate(p.updated || p.date);
    const summary = p.description || makeExcerpt(p, 180) || '';
    const cats = (p.categories && typeof p.categories.toArray === 'function')
      ? p.categories.toArray().map((c) => '    <category term="' + escXml(c.name) + '"/>').join('\n')
      : '';
    return [
      '  <entry>',
      '    <title>' + escXml(p.title || '') + '</title>',
      '    <link href="' + escXml(link) + '"/>',
      '    <id>' + escXml(link) + '</id>',
      '    <published>' + escXml(published) + '</published>',
      '    <updated>' + escXml(updated) + '</updated>',
      summary ? '    <summary type="text">' + escXml(summary) + '</summary>' : '',
      cats,
      '  </entry>'
    ].filter(Boolean).join('\n');
  });

  const atomXml = [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<feed xmlns="http://www.w3.org/2005/Atom">',
    '  <title>' + escXml(siteTitle) + '</title>',
    siteSubtitle ? '  <subtitle>' + escXml(siteSubtitle) + '</subtitle>' : '',
    '  <link href="' + escXml(base + '/atom.xml') + '" rel="self" type="application/atom+xml"/>',
    '  <link href="' + escXml(base + '/') + '" rel="alternate" type="text/html"/>',
    '  <id>' + escXml(base + '/') + '</id>',
    '  <updated>' + escXml(latestPostDate) + '</updated>',
    '  <author><name>' + escXml(authorName) + '</name></author>',
    feedEntries.join('\n'),
    '</feed>',
    ''
  ].filter(Boolean).join('\n');

  return [
    { path: 'robots.txt', data: robotsTxt },
    { path: 'sitemap.xml', data: sitemapXml },
    { path: 'atom.xml', data: atomXml }
  ];
});

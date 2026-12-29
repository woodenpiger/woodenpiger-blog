'use strict';

const { stripHTML } = require('hexo-util');

const CJK_RE = /[\u2E80-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF]/g;

function safeFromCodePoint(cp) {
  if (!Number.isInteger(cp) || cp < 0 || cp > 0x10FFFF) return '';
  return String.fromCodePoint(cp);
}

function decodeEntities(str) {
  return String(str || '')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => safeFromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => safeFromCodePoint(parseInt(d, 10)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

function cleanText(html, stripFigcaption) {
  let raw = String(html || '').replace(/<td class="gutter">[\s\S]*?<\/td>/gi, ' ');
  if (stripFigcaption) {
    raw = raw.replace(/<figcaption>[\s\S]*?<\/figcaption>/gi, ' ');
  }
  return decodeEntities(stripHTML(raw)).replace(/\s+/g, ' ').trim();
}

function countWords(html) {
  const text = cleanText(html);
  const cjk = (text.match(CJK_RE) || []).length;
  const latin = (text.replace(CJK_RE, ' ').match(/[A-Za-z0-9_\-']+/g) || []).length;
  return cjk + latin;
}

function makeExcerpt(post, len) {
  const limit = len || 112;
  const raw = post.description || post.excerpt || post.content || '';
  let text = cleanText(raw);
  if (text.length > limit) {
    text = text.slice(0, limit).replace(/[，。,.;；:：!！?？\s]+$/, '') + '…';
  }
  return text;
}

function toArray(collection) {
  if (!collection) return [];
  if (typeof collection.toArray === 'function') return collection.toArray();
  return Array.isArray(collection) ? collection : [];
}

module.exports = {
  decodeEntities,
  cleanText,
  countWords,
  makeExcerpt,
  toArray
};

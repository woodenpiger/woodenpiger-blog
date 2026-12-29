/* global hexo */
'use strict';

const { escapeHTML } = require('hexo-util');

hexo.extend.tag.register('note', function (args, content) {
  const type = ['info', 'tip', 'warn', 'danger'].includes(args[0]) ? args.shift() : 'info';
  const title = args.join(' ');
  const body = hexo.render.renderSync({ text: content, engine: 'markdown' });
  const head = title ? `<p class="note__title">${escapeHTML(title)}</p>` : '';
  return `<div class="note note--${type}">${head}${body}</div>`;
}, { ends: true });

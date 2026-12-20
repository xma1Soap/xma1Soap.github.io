/* Inline cards work immediately. Download the per-paragraph index on first intent. */
(function () {
  'use strict';

  const { fold, reduce, readFilters, query } = window.soap;
  const byId = id => document.getElementById(id);
  const grid = byId('grid');
  const input = byId('searchInput');
  const clear = byId('searchClear');
  const sort = byId('sortBtn');
  const hint = byId('searchHint');
  const copy = byId('copySearch');
  const retry = byId('retrySearch');
  const chips = Array.from(document.querySelectorAll('.chip'));
  const state = readFilters();

  const records = Array.from(grid.querySelectorAll('.card'), card => {
    const file = card.getAttribute('href');
    card.dataset.file = file;
    return {
      file, card, row: card.parentElement,
      game: card.dataset.game,
      version: fold(card.dataset.ver),
      text: fold([card.textContent, card.dataset.key, card.dataset.alias, card.dataset.ver].join(' ')),
      desc: card.querySelector('.card-desc'),
      hit: card.querySelector('.card-hit'),
      blocks: []
    };
  });

  const filters = document.querySelector('.filters');
  const pill = filters.querySelector('.filter-pill');
  function placePill(instant = false) {
    const on = filters.querySelector('.is-on');
    if (!on || !on.offsetWidth) return;
    // offsetLeft is relative to the positioned container and ignores the chip's pop transform.
    if (instant) pill.style.transition = 'none';
    pill.style.width = on.offsetWidth + 'px';
    pill.style.height = on.offsetHeight + 'px';
    pill.style.transform = 'translate(' + on.offsetLeft + 'px,' + on.offsetTop + 'px)';
    if (instant) {
      void pill.offsetWidth;
      pill.style.transition = '';
    }
  }

  let indexStatus = 'idle';
  let pending;
  let aliases = Object.create(null);
  function loadIndex() {
    if (indexStatus !== 'idle') return pending;
    indexStatus = 'loading';
    const script = document.createElement('script');
    // A classic script works on file:// as well as GitHub Pages.
    pending = new Promise(resolve => {
      const finish = ok => {
        clearTimeout(timeout);
        script.onload = script.onerror = null;
        script.remove();
        const data = window.soapArchive;
        if (ok && data?.aliases && records.every(r => Array.isArray(data.pages?.[r.file]))) {
          aliases = Object.assign(Object.create(null), data.aliases);
          for (const r of records) {
            r.blocks = data.pages[r.file].map(([id, section, source, names = []]) => ({
              id, section, source, names: names.map(fold),
              // A heading may include a sample of its next two lines for the preview.
              text: fold(source.split('　')[0])
            }));
          }
          indexStatus = 'ready';
        } else {
          indexStatus = 'failed';
        }
        if (state.q) render();
        resolve();
      };
      const timeout = setTimeout(() => finish(false), 8000);
      script.onload = () => finish(true);
      script.onerror = () => finish(false);
      script.src = grid.dataset.index;
      document.head.appendChild(script);
    });
    return pending;
  }

  function excerpt(source, term) {
    const el = document.createElement('span');
    const index = fold(source).indexOf(term);
    if (!term || index < 0) {
      el.textContent = source;
      return el;
    }
    // Locate the corresponding characters in the original, including spaces and full-width forms.
    let cursor = 0, start = -1, end = 0;
    for (const ch of source) {
      const width = fold(ch).length;
      if (start < 0 && cursor + width > index) start = end;
      end += ch.length;
      cursor += width;
      if (cursor >= index + term.length) break;
    }
    if (start < 0) { el.textContent = source; return el; }
    const lo = start > 28 ? start - 20 : 0;
    const hi = Math.min(source.length, Math.max(lo + 104, end + 34));
    const mark = document.createElement('mark');
    mark.textContent = source.slice(start, end);
    el.append((lo ? '…' : '') + source.slice(lo, start), mark,
      source.slice(end, hi) + (hi < source.length ? '…' : ''));
    return el;
  }

  function appendHit(node, match) {
    if (match.section && match.section !== match.source) {
      const label = document.createElement('small');
      label.textContent = match.section;
      node.append(label);
    }
    node.append(excerpt(match.source, match.term));
  }

  function showRecord(r, hits, params) {
    const url = r.file + params;
    const first = hits[0];
    r.card.setAttribute('href', url + (first ? '#' + first.id : ''));
    r.desc.hidden = !!first;
    r.hit.hidden = !first;
    r.hit.replaceChildren();
    r.row.querySelector('details')?.remove();
    if (!first) return;
    appendHit(r.hit, first);
    if (hits.length < 2) return;
    const more = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = '本版另有 ' + (hits.length - 1) + ' 处匹配';
    more.append(summary);
    more.addEventListener('toggle', () => {
      if (!more.open || more.children.length > 1) return;
      for (const hit of hits.slice(1)) {
        const link = document.createElement('a');
        link.className = 'more-hit';
        link.href = url + '#' + hit.id;
        appendHit(link, hit);
        more.append(link);
      }
    });
    r.row.append(more);
  }

  function updateHint(words, count) {
    const active = !!query(state);
    byId('searchMeta').hidden = !active;
    retry.hidden = !(state.q && indexStatus === 'failed');
    copy.hidden = location.protocol === 'file:';
    hint.replaceChildren();
    if (!active) return;
    if (!retry.hidden) {
      hint.textContent = '全文暂时加载失败，正在查卡片和关键词。';
    } else if (state.q && indexStatus === 'loading') {
      hint.textContent = '正在加载全文…';
    } else {
      hint.textContent = (state.q ? '改动记录' : '筛选结果') + ' · ' + count + ' 篇';
      if (words.length) {
        hint.append('　中英对照 ');
        for (const word of words) {
          const link = document.createElement('a');
          link.textContent = word;
          link.href = query({ ...state, q: word }) + '#archive';
          hint.append(link);
        }
      }
    }
  }

  // FLIP uses finite animations; no stale transform, transition listeners or will-change.
  function animateRows(visible, before) {
    if (reduce.matches) return;
    const moves = visible.map(r => [r, r.row.getBoundingClientRect()]);
    let step = 0;
    for (const [r, rect] of moves) {
      const old = before.get(r);
      if (rect.top > innerHeight + 100 || rect.bottom < -50) continue;
      const dx = old ? old.left - rect.left : 0;
      const dy = old ? old.top - rect.top : 9;
      if (old && Math.abs(dx) + Math.abs(dy) < 1) continue;
      r.animation = r.row.animate([
        { transform: 'translate(' + dx + 'px,' + dy + 'px)', opacity: old ? 1 : 0 },
        { transform: 'none', opacity: 1 }
      ], { duration: old ? 360 : 270, delay: old ? 0 : Math.min(step++, 7) * 22,
           easing: 'cubic-bezier(.22,.61,.36,1)', fill: 'backwards' });
    }
  }

  function render(animate = false) {
    const q = fold(state.q);
    const params = query(state);
    const before = new Map();
    for (const r of records) {
      if (animate && !reduce.matches && !r.row.hidden) before.set(r, r.row.getBoundingClientRect());
    }
    const words = state.game === 'rim' ? [] : (aliases[q] || []);
    const terms = [q, ...words.map(fold)];
    const prefix = /^\d+\.\d+\.?$/.test(q) && records.some(r => r.version.startsWith(q));
    const exact = /^\d+\.\d+\.\d+/.test(q);
    let ordered = state.dir === 'asc' ? records.slice().reverse() : records.slice();
    if (exact) {
      ordered.sort((a, b) => Number(b.version === q) - Number(a.version === q));
    }
    const visible = [];
    for (const r of ordered) {
      r.animation?.cancel();
      const sameGame = state.game === 'all' || r.game === state.game;
      const needles = r.game === 'sts2' ? terms : [q];
      const hits = [];
      const matchesVersion = r.version.startsWith(q);
      const matchesGame = q && ['sts2','slaythespire2','杀戮尖塔2','边缘世界','rimworld','环世界'].includes(q);
      if (sameGame && q && !prefix && !matchesVersion && !matchesGame) {
        for (const block of r.blocks) {
          const term = needles.find(t => block.text.includes(t));
          if (term) hits.push({ ...block, term, direct: block.names.includes(term) || block.text === term });
        }
        hits.sort((a, b) => Number(b.direct) - Number(a.direct));
      }
      const show = sameGame && (!q || hits.length || needles.some(t => r.text.includes(t)));
      r.row.hidden = !show;
      r.card.classList.toggle('is-hidden', !show);
      if (show) {
        showRecord(r, hits, params);
        visible.push(r);
      }
    }
    if (ordered.some((r,i) => grid.children[i] !== r.row)) {
      grid.append(...ordered.map(r => r.row));
    }
    grid.classList.toggle('is-searching', !!q);
    byId('resultNote').textContent = visible.length === records.length ? records.length + ' 篇'
      : '筛出 ' + visible.length + ' / ' + records.length + ' 篇';
    byId('empty').hidden = visible.length > 0 || (!!q && indexStatus === 'loading');
    updateHint(words, visible.length);
    if (animate) animateRows(visible, before);
  }

  function update(animate = true) {
    for (const chip of chips) {
      const on = chip.dataset.filter === state.game;
      chip.classList.toggle('is-on', on);
      chip.setAttribute('aria-pressed', String(on));
    }
    placePill(!animate);
    sort.dataset.dir = state.dir;
    sort.querySelector('.sort-label').textContent = state.dir === 'asc' ? '旧→新' : '新→旧';
    sort.setAttribute('aria-label', state.dir === 'asc' ?
      '当前从旧到新，切换为从新到旧' : '当前从新到旧，切换为从旧到新');
    clear.hidden = !input.value;
    const url = location.pathname + query(state) + location.hash;
    if (url !== location.pathname + location.search + location.hash) {
      try { history.replaceState(null, '', url); } catch (_) {}
    }
    if (state.q) window.soap.ready = loadIndex();
    render(animate);
  }

  let composing = false;
  let timer;
  function applyInput() {
    clearTimeout(timer);
    state.q = input.value.trim();
    update();
    // Filters stay sticky even at the last card. Show the start of the new result set.
    const head = document.querySelector('.archive-head').getBoundingClientRect();
    if (head.top < -1 || head.top > innerHeight / 3) {
      window.scrollTo({ top: Math.max(0, scrollY + head.top - 16), behavior: 'instant' });
    }
  }
  input.addEventListener('focus', loadIndex);
  input.addEventListener('compositionstart', () => { composing = true; clearTimeout(timer); });
  input.addEventListener('compositionend', () => { composing = false; applyInput(); });
  input.addEventListener('input', () => {
    clear.hidden = !input.value;
    clearTimeout(timer);
    if (!composing) timer = setTimeout(applyInput, 90);
  });
  input.addEventListener('keydown', e => {
    if (e.isComposing || composing) return;
    if (e.key === 'Enter') { e.preventDefault(); applyInput(); }
    if (e.key === 'Escape') {
      e.preventDefault();
      input.value = '';
      applyInput();
      input.blur();
    }
  });
  clear.addEventListener('click', () => { input.value = ''; applyInput(); input.focus(); });
  byId('emptyReset').addEventListener('click', () => {
    input.value = '';
    state.game = 'all';
    applyInput();
    input.focus();
  });
  retry.addEventListener('click', () => { indexStatus = 'idle'; update(false); });
  for (const chip of chips) {
    chip.addEventListener('click', () => {
      if (state.game === chip.dataset.filter) return;
      state.game = chip.dataset.filter;
      applyInput();
    });
  }
  sort.addEventListener('click', () => {
    state.dir = state.dir === 'desc' ? 'asc' : 'desc';
    applyInput();
  });
  let copyTimer;
  copy.addEventListener('click', async () => {
    const url = new URL('index.html' + query(state) + '#archive', location.href);
    try {
      await navigator.clipboard.writeText(url.href);
      clearTimeout(copyTimer);
      copy.textContent = '已复制';
      copyTimer = setTimeout(() => { copy.textContent = '复制检索链接'; }, 1700);
    } catch (_) {
      window.prompt('复制检索链接', url.href);
    }
  });

  document.addEventListener('keydown', e => {
    if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
    if (e.target.matches('input,textarea,select') || e.target.isContentEditable) return;
    e.preventDefault();
    input.focus();
    input.select();
  });
  window.addEventListener('pageshow', e => {
    if (e.persisted) { input.value = state.q; placePill(true); }
  });

  input.value = state.q;
  update(false);
  requestAnimationFrame(() => filters.classList.add('is-ready'));
  window.addEventListener('resize', () => placePill(true), { passive: true });
  document.fonts?.ready.then(() => placePill(true));

  const toolbar = document.querySelector('.toolbar');
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(([entry]) => {
      toolbar.classList.toggle('is-stuck', entry.boundingClientRect.bottom <= 0);
    });
    observer.observe(document.querySelector('.archive-head'));
    if (!reduce.matches && !query(state) && !document.documentElement.classList.contains('vt-enter-home')) {
      const intro = new IntersectionObserver(entries => {
        let step = 0;
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          intro.unobserve(e.target);
          if (query(state) || reduce.matches) continue;
          e.target.style.setProperty('--d', Math.min(step++, 6) * 45 + 'ms');
          e.target.classList.add('reveal');
          e.target.addEventListener('animationend', () => e.target.classList.remove('reveal'), { once: true });
        }
      }, { rootMargin: '100px 0px', threshold: 0 });
      for (const r of records) intro.observe(r.card);
    }
  }

  if (!reduce.matches && !query(state)) {
    const counter = byId('statCount');
    const start = performance.now();
    const tick = now => {
      const p = reduce.matches ? 1 : Math.min(1, (now - start) / 720);
      counter.textContent = Math.round(records.length * (1 - Math.pow(1 - p, 3)));
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
})();

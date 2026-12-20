(function () {
  'use strict';
  const { fold } = window.soap;
  const input = document.getElementById('glossQuery');
  const select = document.getElementById('glossCategory');
  const count = document.getElementById('glossCount');
  const tables = Array.from(document.querySelectorAll('.gloss-table'), section => ({
    section,
    label: section.querySelector('h2 span'),
    rows: Array.from(section.querySelectorAll('tbody tr'), tr => ({
      tr, text: Array.from(tr.cells, cell => fold(cell.textContent)).join('|')
    }))
  }));

  const params = new URLSearchParams(location.search);
  input.value = (params.get('term') || '').slice(0, 100);
  if (tables.some(t => t.section.dataset.category === params.get('category'))) {
    select.value = params.get('category');
  }

  function filter(scroll) {
    const q = fold(input.value);
    let total = 0;
    for (const {section, label, rows} of tables) {
      const active = !select.value || section.dataset.category === select.value;
      let n = 0;
      if (active) {
        for (const {tr, text} of rows) {
          const show = text.includes(q);
          if (tr.hidden === show) tr.hidden = !show;
          if (show) n++;
        }
      }
      label.textContent = n;
      section.hidden = !n;
      total += n;
    }
    count.textContent = total ? '共 ' + total + ' 条 · 点中文名查看相关补丁' : '没有匹配条目，请更换关键词或类别。';
    const state = new URLSearchParams();
    if (input.value.trim()) state.set('term', input.value.trim());
    if (select.value) state.set('category', select.value);
    const url = location.pathname + (state.size ? '?' + state : '');
    try { history.replaceState(null, '', url + (scroll ? '' : location.hash)); } catch (_) {}
    if (scroll && count.getBoundingClientRect().top < 110) {
      count.scrollIntoView({ behavior: 'instant', block: 'start' });
    }
  }
  input.addEventListener('input', e => { if (!e.isComposing) filter(true); });
  input.addEventListener('compositionend', () => filter(true));
  select.addEventListener('change', () => filter(true));
  filter(false);
})();

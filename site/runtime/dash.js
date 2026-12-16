/*
 * Crypto Radar: a small stand-in for the dashboard runtime, so the page runs as a static site.
 * It offers the part of the `dash` API the page uses: datasets (CSV files and live Binance candles),
 * calculations, drawings, parameters and links.
 */
(function () {
  'use strict';

  // ---------- Datasets ----------
  const FILES = {
    prezzi: 'data/prezzi.csv',
    eventi: 'data/eventi.csv',
  };
  const SYMBOLS = ['BTC', 'ETH', 'SOL', 'ONDO', 'XRP', 'LINK', 'XLM', 'AAVE', 'AVAX', 'HYPE', 'NEAR', 'SUI', 'DOT', 'ADA', 'ALGO'];
  const LIVE_API = 'https://data-api.binance.vision/api/v3/klines';
  const LIVE_EVERY = 5 * 60 * 1000;
  const DEFAULT_PARAMS = { giorni: 3, rsiBuy: 30, rsiSell: 70, vista: '1D' };

  const calcs = {};     // name -> { inputs, fn }
  const draws = {};     // name -> fn | { mount, update, unmount }
  const state = {};     // dataset name -> { status, data, error }
  const cache = {};     // calc name -> { status, data, error }
  const onData = [];

  const numeric = /^-?\d+(\.\d+)?([eE][-+]?\d+)?$/;
  const parseCsv = (text) => d3.csvParse(text, (row) => {
    for (const k in row) if (k !== 'date' && numeric.test(row[k])) row[k] = +row[k];
    return row;
  });

  const setState = (name, s) => { state[name] = s; invalidate(); };

  const loadFile = (name) => {
    state[name] = { status: 'loading', data: null };
    fetch(FILES[name], { cache: 'no-cache' })
      .then((r) => { if (!r.ok) throw new Error(r.status + ' ' + r.statusText); return r.text(); })
      .then((t) => setState(name, { status: 'ok', data: parseCsv(t) }))
      .catch((e) => { console.error('Crypto Radar: dataset', name, e); setState(name, { status: 'error', data: null, error: String(e) }); });
  };

  // Recent daily candles from Binance's public market-data API, in the shape the page expects
  // from its "cdc_<SYMBOL>_1d" sources. If the API can't be reached the list is empty and the
  // page falls back to the history file.
  const loadLive = (name, symbol) => {
    if (!state[name]) state[name] = { status: 'loading', data: null };
    const url = `${LIVE_API}?symbol=${symbol}USDT&interval=1d&limit=14`;
    fetch(url)
      .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then((rows) => setState(name, {
        status: 'ok',
        data: rows.map((k) => ({
          date: new Date(k[0]).toISOString().slice(0, 10),
          open: +k[1], high: +k[2], low: +k[3], close: +k[4], volume_usd: +k[7],
        })),
      }))
      .catch(() => setState(name, { status: 'ok', data: [] }));
  };

  const liveName = (name) => { const m = /^cdc_([A-Z0-9]+)_1d$/.exec(name); return m && m[1]; };

  const dataset = (name) => {
    if (state[name]) return state[name];
    if (FILES[name]) { loadFile(name); return state[name]; }
    const sym = liveName(name);
    if (sym) { loadLive(name, sym); return state[name]; }
    if (name === 'richieste') return (state[name] = { status: 'ok', data: [] });
    return (state[name] = { status: 'error', data: null, error: 'Fonte sconosciuta: ' + name });
  };

  const compute = (name) => {
    if (cache[name]) return cache[name];
    const c = calcs[name];
    const ins = c.inputs.map(get);
    let out;
    if (ins.some((d) => d.status === 'error')) out = { status: 'error', data: null, error: 'Un dato di partenza non è disponibile.' };
    else if (ins.some((d) => d.status !== 'ok')) out = { status: 'loading', data: null };
    else {
      try { out = { status: 'ok', data: c.fn(...ins.map((d) => d.data)) }; }
      catch (e) { console.error('Crypto Radar: calcolo', name, e); out = { status: 'error', data: null, error: String(e) }; }
    }
    if (out.status !== 'loading') cache[name] = out;
    return out;
  };

  const get = (name) => (calcs[name] ? compute(name) : dataset(name));

  // ---------- Parameters ----------
  const PKEY = 'crypto-radar.params';
  let params = Object.assign({}, DEFAULT_PARAMS);
  try { Object.assign(params, JSON.parse(localStorage.getItem(PKEY) || '{}')); } catch (e) { /* private mode */ }

  // ---------- Drawings ----------
  const made = new WeakMap();
  const widths = new WeakMap();
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver((entries) => {
    for (const e of entries) {
      const w = Math.round(e.contentRect.width);
      if (widths.get(e.target) !== w) { widths.set(e.target, w); runOne(e.target); }
    }
  }) : null;

  const runOne = (el) => {
    const name = el.getAttribute('data-draw');
    const d = draws[name];
    if (!d || !el.isConnected || el.closest('[hidden]')) return;
    if (el.parentElement && el.parentElement.closest('[data-draw]')) return; // a drawing inside another is never called
    try {
      if (typeof d === 'function') d(el);
      else {
        if (!made.has(el)) { el.replaceChildren(); made.set(el, d.mount ? d.mount(el) : undefined); }
        if (d.update) d.update(el, made.get(el));
      }
    } catch (e) {
      console.error('Crypto Radar: disegno', name, e);
      if (d && typeof d === 'object' && d.unmount) { try { d.unmount(el, made.get(el)); } catch (_) { /* ignore */ } made.delete(el); }
    }
    if (ro && !widths.has(el)) { widths.set(el, Math.round(el.getBoundingClientRect().width)); ro.observe(el); }
  };

  const runName = (name) => document.querySelectorAll(`[data-draw="${CSS.escape(name)}"]`).forEach(runOne);

  let pending = null, ready = false;
  const schedule = (name) => {
    if (!ready) return;
    if (pending === null) {
      pending = new Set();
      requestAnimationFrame(() => {
        const names = pending; pending = null;
        if (names.has('*')) {
          onData.forEach((f) => { try { f(); } catch (e) { console.error(e); } });
          Object.keys(draws).forEach(runName);
        } else names.forEach(runName);
      });
    }
    pending.add(name);
  };

  function invalidate() { for (const k in cache) delete cache[k]; schedule('*'); }

  // ---------- Public API ----------
  window.dash = {
    calc(name, spec) { calcs[name] = { inputs: spec.inputs || [], fn: spec.fn }; delete cache[name]; schedule('*'); },
    loader() { /* the static site reads live candles straight from Binance */ },
    draw(name, fn) { if (fn !== undefined) draws[name] = fn; schedule(name); },
    data(name) { const s = get(name); return { status: s.status, data: s.data, error: s.error }; },
    params() { return Object.assign({}, params); },
    setParams(p) {
      for (const k in p) { if (p[k] == null) delete params[k]; else params[k] = p[k]; }
      try { localStorage.setItem(PKEY, JSON.stringify(params)); } catch (e) { /* private mode */ }
      invalidate();
    },
    setLink(id) { if (id && location.hash.slice(1) !== id) history.replaceState(null, '', '#' + id); },
    onData(fn) { onData.push(fn); schedule('*'); },
  };

  // The "Add Crypto" box saved requests into Claude's database: on the static site that store is not there.
  window.claude = { use: async () => { throw new Error('Non disponibile sul sito statico'); } };

  // ---------- Start ----------
  const start = () => {
    ready = true;
    schedule('*');
    // Showing a hidden section starts its drawings.
    new MutationObserver((list) => { if (list.some((m) => m.attributeName === 'hidden')) schedule('*'); })
      .observe(document.body, { attributes: true, attributeFilter: ['hidden'], subtree: true });
    // Live candles refresh every few minutes.
    setInterval(() => SYMBOLS.forEach((s) => { const n = `cdc_${s}_1d`; if (state[n]) loadLive(n, s); }), LIVE_EVERY);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else setTimeout(start);
})();

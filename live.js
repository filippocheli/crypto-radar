// ---------- Live prices for ONDO, BTC, ETH, SOL: the history file plus Crypto.com's recent daily candles ----------
(function () {
  const MAIN = ['BTC', 'ETH', 'SOL', 'ONDO', 'XRP', 'LINK', 'XLM', 'AAVE', 'AVAX', 'HYPE', 'NEAR', 'SUI', 'DOT', 'ADA', 'ALGO'];
  const leggi = ({ answer, items }) => {
    const pick = (a) => {
      if (a == null) return null;
      if (typeof a === 'object' && Array.isArray(a.data)) return a;
      const s = typeof a === 'string' ? a : (a.text || (Array.isArray(a.content) && a.content[0] && a.content[0].text) || '');
      const i = s.indexOf('{');
      if (i < 0) { if (s) throw new Error(s); return null; }
      return JSON.parse(s.slice(i));
    };
    let j = pick(answer);
    if (!j && Array.isArray(items)) for (const it of items) { j = pick(it); if (j) break; }
    if (!j || !Array.isArray(j.data)) throw new Error('Crypto.com non ha restituito candele');
    return j.data.map((c) => ({ date: String(c.timestamp).slice(0, 10), open: +c.open, high: +c.high, low: +c.low, close: +c.close, volume_usd: +c.volume_usd }))
      .sort((a, b) => (a.date < b.date ? -1 : 1));
  };
  MAIN.forEach((s) => dash.loader(`cdc_${s}_1d`, {
    description: 'Crypto.com risponde con una frase seguita dal JSON delle candele (dalla più recente): qui si legge il JSON e si ordinano le candele dalla più vecchia, con la data del giorno di apertura.',
    fn: leggi
  }));

  dash.calc('prezzi_live', {
    title: 'Prezzi giornalieri: storico più ultimi giorni da Crypto.com',
    description: 'Per ogni token: le candele giornaliere del file storico (Binance, in USDT) e, dopo l’ultima data del file, le candele giornaliere chiuse di Crypto.com (in USD). La candela di oggi, ancora aperta, è esclusa: le regole decidono a candela chiusa. Se tra il file e i dati di Crypto.com mancano giorni, restano mancanti.',
    inputs: ['prezzi', 'cdc_BTC_1d', 'cdc_ETH_1d', 'cdc_SOL_1d', 'cdc_ONDO_1d', 'cdc_XRP_1d', 'cdc_LINK_1d', 'cdc_XLM_1d', 'cdc_AAVE_1d', 'cdc_AVAX_1d', 'cdc_HYPE_1d', 'cdc_NEAR_1d', 'cdc_SUI_1d', 'cdc_DOT_1d', 'cdc_ADA_1d', 'cdc_ALGO_1d'],
    fn: (prezzi, ...recenti) => {
      const oggi = new Date().toISOString().slice(0, 10);
      const live = Object.fromEntries(MAIN.map((s, i) => [s, recenti[i]]));
      const out = prezzi.filter((p) => p.date < oggi).map((p) => Object.assign({ fonte: 'storico' }, p));
      Object.entries(live).forEach(([symbol, rows]) => {
        const ultima = out.filter((p) => p.symbol === symbol).reduce((m, p) => (p.date > m ? p.date : m), '');
        rows.filter((c) => c.date > ultima && c.date < oggi).forEach((c) => out.push({ symbol, date: c.date, open: c.open, high: c.high, low: c.low, close: c.close, volume_usdt: c.volume_usd, fonte: 'Crypto.com' }));
      });
      return out.sort((a, b) => (a.symbol === b.symbol ? (a.date < b.date ? -1 : 1) : a.symbol < b.symbol ? -1 : 1));
    }
  });

  dash.calc('prezzo_ora', {
    title: 'Prezzo adesso (candela di oggi, non ancora chiusa)',
    description: 'Per ogni token: l’ultimo prezzo della candela giornaliera di oggi su Crypto.com e la variazione dalla chiusura di ieri. Non entra nei verdetti, che usano solo candele chiuse.',
    inputs: ['cdc_BTC_1d', 'cdc_ETH_1d', 'cdc_SOL_1d', 'cdc_ONDO_1d', 'cdc_XRP_1d', 'cdc_LINK_1d', 'cdc_XLM_1d', 'cdc_AAVE_1d', 'cdc_AVAX_1d', 'cdc_HYPE_1d', 'cdc_NEAR_1d', 'cdc_SUI_1d', 'cdc_DOT_1d', 'cdc_ADA_1d', 'cdc_ALGO_1d'],
    fn: (...recenti) => {
      const oggi = new Date().toISOString().slice(0, 10);
      return MAIN.map((s, i) => [s, recenti[i]]).map(([symbol, rows]) => {
        const t = rows.filter((c) => c.date >= oggi).pop(), y = rows.filter((c) => c.date < oggi).pop();
        return t ? { symbol, date: t.date, prezzo: t.close, chiusuraIeri: y ? y.close : null, varOggi: y ? t.close / y.close - 1 : null } : null;
      }).filter(Boolean);
    }
  });

  const ora = (name, f) => dash.draw(name, (el) => {
    const w = (el.getAttribute('data-where') || '').match(/symbol=([A-Z]+)/), d = dash.data('prezzo_ora');
    const r = d.status === 'ok' && w ? d.data.find((x) => x.symbol === w[1]) : null;
    el.textContent = r ? f(r) : '—';
    el.style.color = r && name === 'rd-ora-var' ? od.signColor(r.varOggi) || '' : '';
  });
  ora('rd-ora', (r) => od.fP(r.prezzo));
  ora('rd-ora-var', (r) => (r.varOggi != null ? od.fPct(r.varOggi) : 'n/d'));
})();

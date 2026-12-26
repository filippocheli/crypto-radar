// ---------- Radar: one rule to decide whether to enter or exit ----------
// Trend: close vs a ~50-day average. Entry: in an uptrend, when price crosses back above the average or the RSI 14
// climbs back above 40 after a pullback. Exit: close below the average, or below a stop 3 ATR under the highest close
// of the last 22 candles (chandelier stop). Same rule on daily, weekly, monthly and custom N-day candles.
dash.calc('radar', {
  title: 'Regola Radar: candele, indicatori e segnali per orizzonte',
  description: 'Per ogni token e orizzonte (giornaliero, settimanale lun–dom UTC, mensile, e candele personalizzate di N giorni allineate all’ultima chiusura): media di circa 50 giorni (50 candele giornaliere, 7 settimanali, minimo 3), RSI 14 e ATR 14 di Wilder, stop a 3 ATR sotto la chiusura più alta delle ultime 22 candele. Ingresso: prezzo sopra la media e (chiusura che torna sopra la media, o RSI che risale sopra 40). Uscita: chiusura sotto la media o sotto lo stop. Valore di 1 investito dalla prima candela con la media (l’RSI e lo stop entrano in gioco quando ci sono abbastanza candele): regola, tenere il token, e regola RSI semplice (compra quando risale sopra 30, vende quando riscende sotto 70); 0,1% di commissione per operazione.',
  inputs: ['prezzi_live'],
  fn: (prezzi) => {
    const N = Math.max(2, Math.min(60, Math.round(Number(dash.params().giorni) || 3)));
    const fee = 0.001, out = [];
    const dow = (d) => (new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7;
    const monday = (d) => new Date(Date.parse(d + 'T00:00:00Z') - dow(d) * 864e5).toISOString().slice(0, 10);
    const nextDay = (d) => new Date(Date.parse(d + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10);
    const make = (g, done) => ({ date: g[g.length - 1].date, inizio: g[0].date, open: g[0].open, high: d3.max(g, (x) => x.high), low: d3.min(g, (x) => x.low), close: g[g.length - 1].close, inCorso: !done });
    d3.group(prezzi, (p) => p.symbol).forEach((list, symbol) => {
      const days = list.map((p) => ({ date: p.date, open: +p.open, high: +p.high, low: +p.low, close: +p.close }))
        .filter((p) => p.date && isFinite(p.close)).sort((a, b) => (a.date < b.date ? -1 : 1));
      const custom = [];
      for (let e = days.length; e > 0; e -= N) custom.unshift(make(days.slice(Math.max(0, e - N), e), true));
      const tfs = {
        '1D': [days.map((d) => make([d], true)), 1],
        '1W': [d3.groups(days, (d) => monday(d.date)).map(([, g]) => make(g, dow(g[g.length - 1].date) === 6)), 7],
        '1M': [d3.groups(days, (d) => d.date.slice(0, 7)).map(([, g]) => make(g, nextDay(g[g.length - 1].date).slice(0, 7) !== g[g.length - 1].date.slice(0, 7))), 30],
        'C': [custom, N]
      };
      Object.entries(tfs).forEach(([tf, [b, len]]) => {
        const L = Math.max(3, Math.round(50 / len));
        let g = 0, l = 0, a = 0, pos = false, rpos = false, eq = null, bh = null, er = null;
        b.forEach((x, i) => {
          const p = i > 0 ? b[i - 1] : null, prev = out.length && i > 0 ? out[out.length - 1] : null;
          const row = { symbol, tf, candela: len, mediaN: L, date: x.date, inizio: x.inizio, open: x.open, high: x.high, low: x.low, close: x.close, inCorso: x.inCorso,
            sma: i >= L - 1 ? d3.mean(b.slice(i - L + 1, i + 1), (y) => y.close) : null, rsi: null, mediaGuadagni: null, mediaPerdite: null, atr: null, stop: null,
            trend: null, segnale: null, motivo: null, investito: false, eqRegola: null, eqTenere: null, eqRsi: null };
          if (p) {
            const ch = x.close - p.close, tr = Math.max(x.high - x.low, Math.abs(x.high - p.close), Math.abs(x.low - p.close));
            if (i <= 14) { g += Math.max(ch, 0) / 14; l += Math.max(-ch, 0) / 14; a += tr / 14; } else { g = (g * 13 + Math.max(ch, 0)) / 14; l = (l * 13 + Math.max(-ch, 0)) / 14; a = (a * 13 + tr) / 14; }
            if (i >= 14) { row.rsi = l === 0 ? 100 : 100 - 100 / (1 + g / l); row.mediaGuadagni = g; row.mediaPerdite = l; row.atr = a; }
          }
          if (row.atr != null) row.stop = d3.max(b.slice(Math.max(0, i - 21), i + 1), (y) => y.close) - 3 * row.atr;
          if (row.sma != null) row.trend = x.close > row.sma ? 'positivo' : 'negativo';
          if (prev && row.sma != null) {
            const r = x.close / p.close - 1;
            if (eq == null) { eq = 1; bh = 1; er = 1; } else { if (pos) eq *= 1 + r; if (rpos) er *= 1 + r; bh *= 1 + r; }
            if (!pos) {
              const crossUp = row.trend === 'positivo' && prev.sma != null && p.close <= prev.sma;
              const pull = row.trend === 'positivo' && prev.rsi != null && row.rsi != null && prev.rsi < 40 && row.rsi >= 40;
              if (crossUp || pull) { pos = true; eq *= 1 - fee; row.segnale = 'entra'; row.motivo = crossUp ? 'il prezzo torna sopra la media' : 'fine del ritracciamento: l’RSI risale sopra 40'; }
            } else if (row.trend === 'negativo' || (row.stop != null && x.close < row.stop)) {
              pos = false; eq *= 1 - fee; row.segnale = 'esci'; row.motivo = row.trend === 'negativo' ? 'chiusura sotto la media: il trend si è rotto' : 'chiusura sotto lo stop di protezione';
            }
            if (prev.rsi == null || row.rsi == null) { /* RSI not yet available on this horizon */ } else if (!rpos && prev.rsi < 30 && row.rsi >= 30) { rpos = true; er *= 1 - fee; } else if (rpos && prev.rsi > 70 && row.rsi <= 70) { rpos = false; er *= 1 - fee; }
            row.eqRegola = eq; row.eqTenere = bh; row.eqRsi = er;
          }
          row.investito = pos;
          out.push(row);
        });
      });
    });
    return out;
  }
});

dash.calc('radar_oggi', {
  title: 'Regola Radar: la decisione di oggi',
  description: 'Per ogni token, sull’ultima candela giornaliera: trend, RSI, stop, verdetto per chi è fuori (entra, preparati, attendi, stai fuori) e per chi è dentro (tieni, esci), la chiusura che domani rimetterebbe il prezzo sopra la media (media delle ultime 49 chiusure) e quella che porterebbe l’RSI a 40, la quota di capitale che rischia l’1% se lo stop viene toccato, e trend e RSI dell’ultima candela settimanale e mensile.',
  inputs: ['radar'],
  fn: (radar) => {
    const out = [];
    d3.group(radar, (r) => r.symbol).forEach((rows, symbol) => {
      const D = rows.filter((r) => r.tf === '1D'), L = D[D.length - 1], P = D[D.length - 2];
      if (!L || L.sma == null || L.rsi == null) return;
      const W = rows.filter((r) => r.tf === '1W').pop(), M = rows.filter((r) => r.tf === '1M').pop();
      const n = L.mediaN, last = D.slice(-(n - 1));
      const livelloTrend = d3.mean(last, (r) => r.close);
      const lvl = (p) => (L.rsi < p * 100 ? L.close + 13 * ((p / (1 - p)) * L.mediaPerdite - L.mediaGuadagni) : L.close - 13 * (((1 - p) / p) * L.mediaGuadagni - L.mediaPerdite));
      let fuori, fuoriPerche, fuoriTipo;
      if (L.segnale === 'entra') { fuori = 'Entra'; fuoriTipo = 'ok'; fuoriPerche = `Segnale di ingresso: ${L.motivo}.`; }
      else if (L.trend === 'negativo') { fuori = 'Stai fuori'; fuoriTipo = 'bad'; fuoriPerche = 'Il prezzo è sotto la media: il mercato scende e la regola non compra contro il trend.'; }
      else if (L.rsi < 40) { fuori = 'Preparati'; fuoriTipo = 'warn'; fuoriPerche = 'Trend positivo e ritracciamento in corso: il segnale arriva quando l’RSI risale sopra 40.'; }
      else { fuori = 'Attendi'; fuoriTipo = 'warn'; fuoriPerche = 'Trend positivo ma nessun punto di ingresso: comprare adesso vuol dire inseguire il prezzo. Si aspetta un ritracciamento.'; }
      let dentro, dentroPerche, dentroTipo;
      if (L.trend === 'negativo') { dentro = 'Esci'; dentroTipo = 'bad'; dentroPerche = 'Chiusura sotto la media: il trend che giustificava la posizione non c’è più.'; }
      else if (L.stop != null && L.close < L.stop) { dentro = 'Esci'; dentroTipo = 'bad'; dentroPerche = 'Chiusura sotto lo stop di protezione.'; }
      else { dentro = 'Tieni'; dentroTipo = 'ok'; dentroPerche = 'Trend intatto e prezzo sopra lo stop: si resta dentro e si alza lo stop man mano che il prezzo sale.'; }
      const distStop = L.stop != null ? L.close / L.stop - 1 : null;
      out.push({ symbol, date: L.date, chiusura: L.close, varGiorno: P ? L.close / P.close - 1 : null, media: L.sma, mediaN: n, distMedia: L.close / L.sma - 1, trend: L.trend,
        rsi: L.rsi, rsiIeri: P ? P.rsi : null, atr: L.atr, atrPct: L.atr / L.close, stop: L.stop, distStop,
        quotaRischio1: distStop > 0 ? Math.min(1, 0.01 / (1 - L.stop / L.close)) : null,
        livelloTrend, varLivelloTrend: livelloTrend / L.close - 1, livelloRsi40: Math.max(0, lvl(0.4)), varLivelloRsi40: Math.max(0, lvl(0.4)) / L.close - 1,
        fuori, fuoriTipo, fuoriPerche, dentro, dentroTipo, dentroPerche, regolaInvestita: L.investito ? 'dentro' : 'fuori',
        settTrend: W ? W.trend : null, settRsi: W ? W.rsi : null, settData: W ? W.date : null, settInCorso: W ? W.inCorso : null,
        menTrend: M ? M.trend : null, menRsi: M ? M.rsi : null, menData: M ? M.date : null,
        accordo: W && W.trend ? (W.trend === L.trend ? 'concorde' : 'discorde') : null });
    });
    return out;
  }
});

dash.calc('radar_bt', {
  title: 'Regola Radar: risultati per orizzonte',
  description: 'Per ogni token e orizzonte, dalla prima candela con la media all’ultima: rendimento della regola Radar, del tenere il token e della regola RSI semplice; calo massimo dal picco di regola e token; operazioni, quota di candele investite.',
  inputs: ['radar'],
  fn: (radar) => {
    const out = [];
    d3.group(radar, (r) => r.symbol, (r) => r.tf).forEach((byTf, symbol) => byTf.forEach((rows, tf) => {
      const v = rows.filter((r) => r.eqRegola != null);
      if (!v.length) { out.push({ symbol, tf, candele: 0 }); return; }
      const dd = (k) => { let pk = -Infinity, m = 0; v.forEach((r) => { pk = Math.max(pk, r[k]); m = Math.min(m, r[k] / pk - 1); }); return m; };
      const L = v[v.length - 1];
      out.push({ symbol, tf, candele: v.length, dal: v[0].date, al: L.date, retRegola: L.eqRegola - 1, retTenere: L.eqTenere - 1, retRsi: v.some((r) => r.rsi != null) ? L.eqRsi - 1 : null,
        differenza: L.eqRegola - L.eqTenere, ddRegola: dd('eqRegola'), ddTenere: dd('eqTenere'), operazioni: v.filter((r) => r.segnale === 'entra').length,
        tempoInvestito: v.filter((r) => r.investito).length / v.length });
    }));
    return out;
  }
});

dash.calc('radar_operazioni', {
  title: 'Regola Radar: le operazioni',
  description: 'Per ogni token e orizzonte, ogni ingresso della regola Radar con il motivo, l’uscita con il motivo (o “aperta” se è ancora in corso, valutata all’ultima chiusura), il rendimento al netto delle commissioni e quante candele è durata.',
  inputs: ['radar'],
  fn: (radar) => {
    const out = [];
    d3.group(radar, (r) => r.symbol, (r) => r.tf).forEach((byTf, symbol) => byTf.forEach((rows, tf) => {
      let open = null;
      rows.forEach((r, i) => {
        if (r.segnale === 'entra') open = { symbol, tf, entrata: r.date, prezzoEntrata: r.close, motivoEntrata: r.motivo, i };
        else if (r.segnale === 'esci' && open) {
          out.push({ ...open, uscita: r.date, prezzoUscita: r.close, motivoUscita: r.motivo, stato: 'chiusa', rendimento: (r.close / open.prezzoEntrata) * 0.998 - 1, candele: i - open.i });
          open = null;
        }
      });
      if (open) { const L = rows[rows.length - 1]; out.push({ ...open, uscita: null, prezzoUscita: L.close, motivoUscita: 'aperta', stato: 'aperta', rendimento: (L.close / open.prezzoEntrata) * 0.999 - 1, candele: rows.length - 1 - open.i }); }
    }));
    return out.map(({ i, ...r }) => r).sort((a, b) => (a.entrata < b.entrata ? 1 : -1));
  }
});

// ---------- Radar drawings ----------
(function () {
  const ok = od.ok;
  const TIPO = { ok: 'is-ok', warn: 'is-warn', bad: 'is-bad' };
  const vista = () => { const v = dash.params().vista; return ['1D', '1W', '1M', 'C'].includes(v) ? v : '1D'; };
  const oggi = (name, fmt, color) => od.val(name, 'radar_oggi', fmt, color);
  const trendColor = (t) => (t === 'positivo' ? 'var(--color-ok)' : t === 'negativo' ? 'var(--color-bad)' : '');
  const fRsi = (v) => (ok(v) ? od.fN1(v) : 'n/d');

  // Verdicts: the word, coloured by its kind, and the reason.
  const verdict = (name, field, kind) => dash.draw(name, (el) => {
    const { st, r } = od.one('radar_oggi', od.sym(el));
    el.textContent = r ? r[field] : st === 'error' ? 'n/d' : '—';
    el.classList.remove('is-ok', 'is-warn', 'is-bad');
    if (r) el.classList.add(TIPO[r[kind]]);
  });
  verdict('rd-fuori', 'fuori', 'fuoriTipo');
  verdict('rd-dentro', 'dentro', 'dentroTipo');
  oggi('rd-fuori-perche', (r) => r.fuoriPerche);
  oggi('rd-dentro-perche', (r) => r.dentroPerche);
  oggi('rd-data', (r) => od.fDate(od.parse(r.date)));
  oggi('rd-chiusura', (r) => od.fP(r.chiusura));
  oggi('rd-trend', (r) => r.trend, (r) => trendColor(r.trend));
  oggi('rd-dist-media', (r) => od.fPct(r.distMedia), (r) => od.signColor(r.distMedia));
  oggi('rd-media', (r) => od.fP(r.media));
  oggi('rd-liv-trend', (r) => od.fP(r.livelloTrend));
  oggi('rd-liv-trend-var', (r) => od.fPct(r.varLivelloTrend));
  oggi('rd-rsi', (r) => od.fN1(r.rsi), (r) => (r.rsi < 30 || r.rsi > 70 ? 'var(--color-warn)' : ''));
  oggi('rd-rsi-ieri', (r) => fRsi(r.rsiIeri));
  oggi('rd-liv-rsi', (r) => od.fP(r.livelloRsi40));
  oggi('rd-liv-rsi-var', (r) => od.fPct(r.varLivelloRsi40));
  oggi('rd-stop', (r) => (ok(r.stop) ? od.fP(r.stop) : 'n/d'));
  oggi('rd-dist-stop', (r) => (ok(r.stop) ? od.fPct(r.stop / r.chiusura - 1) + (r.stop > r.chiusura ? ', il prezzo è già sotto' : '') : 'n/d'), (r) => (r.stop > r.chiusura ? 'var(--color-bad)' : ''));
  oggi('rd-atr', (r) => (r.atrPct * 100).toFixed(1).replace('.', ',') + '%');
  oggi('rd-quota', (r) => (ok(r.quotaRischio1) ? od.fPct0(r.quotaRischio1) + ' del capitale' : 'nessuna, il prezzo è sotto lo stop'));
  oggi('rd-w-trend', (r) => r.settTrend || 'n/d', (r) => trendColor(r.settTrend));
  oggi('rd-w-rsi', (r) => fRsi(r.settRsi));
  oggi('rd-m-trend', (r) => r.menTrend || 'n/d', (r) => trendColor(r.menTrend));
  oggi('rd-m-rsi', (r) => fRsi(r.menRsi));
  oggi('rd-accordo', (r) => (r.accordo === 'concorde' ? 'vanno nella stessa direzione' : r.accordo === 'discorde' ? 'sono in disaccordo: prudenza' : 'n/d'));
  // Traffic lights: green, amber or red for each check.
  dash.draw('rd-dot', (el) => {
    const { r } = od.one('radar_oggi', od.sym(el));
    el.classList.remove('is-ok', 'is-warn', 'is-bad');
    if (!r) return;
    const k = el.dataset.k;
    const t = k === 'trend' ? (r.trend === 'positivo' ? 'ok' : 'bad')
      : k === 'rsi' ? (r.rsi < 40 && r.trend === 'positivo' ? 'warn' : r.rsi >= 40 && r.rsi <= 70 ? 'ok' : r.rsi > 70 ? 'warn' : 'bad')
      : (!ok(r.distStop) || r.distStop < 0 ? 'bad' : r.atrPct > 0.06 ? 'warn' : 'ok');
    el.classList.add(TIPO[t]);
  });

  // ----- Chosen horizon: price with average, stop, signals; RSI; value of 1 invested -----
  const rowsOf = (el) => {
    const d = dash.data('radar');
    if (d.status !== 'ok') return { st: d.status, rows: [] };
    const tf = vista(), sym = od.sym(el);
    let rows = d.data.filter((r) => r.symbol === sym && r.tf === tf).map((r) => Object.assign({ t: od.parse(r.date), stopInv: r.investito || r.segnale === 'esci' ? r.stop : null }, r));
    if (tf === '1D') rows = rows.slice(-180);
    return { st: 'ok', rows };
  };
  const spans = (rows) => {
    const out = []; let s = null;
    rows.forEach((r, i) => { if (r.investito && !s) s = r.t; if (!r.investito && s) { out.push({ t0: s, t1: r.t }); s = null; } if (s && i === rows.length - 1) out.push({ t0: s, t1: r.t }); });
    return out;
  };
  const notes = (r) => (r.segnale === 'entra' ? ['▲ Entra: ' + r.motivo] : r.segnale === 'esci' ? ['▼ Esci: ' + r.motivo] : []).concat(r.inCorso ? ['Candela non ancora chiusa'] : []);
  const H = (el, big, small) => ((el.clientWidth || 600) < 520 ? small : big);
  dash.draw('rd-price', (el) => {
    const { st, rows } = rowsOf(el);
    if (st !== 'ok') { od.fail(el, st); return; }
    od.chart(el, {
      rows, height: H(el, 340, 260), label: `Prezzo di ${od.sym(el)} con la media di circa 50 giorni, lo stop di protezione e i segnali della regola Radar`,
      series: [{ key: 'sma', color: od.C[2], width: 1.75 }, { key: 'stopInv', color: od.SELL, width: 1.25, dash: '4 3' }, { key: 'close', color: od.C[0], width: 2.25 }],
      spans: spans(rows), marks: rows.filter((r) => r.segnale).map((r) => ({ t: r.t, y: r.close, type: r.segnale === 'entra' ? 'buy' : 'sell' })), notes,
      yFmt: od.fP, tip: (r) => [['Chiusura', od.fP(r.close)], ['Media', ok(r.sma) ? od.fP(r.sma) : 'n/d'], ['Stop', ok(r.stop) ? od.fP(r.stop) : 'n/d'], ['RSI 14', fRsi(r.rsi)], ['Regola', r.investito ? 'dentro' : 'fuori']]
    });
  });
  dash.draw('rd-rsi-chart', (el) => {
    const { st, rows } = rowsOf(el);
    if (st !== 'ok') { od.fail(el, st); return; }
    if (!rows.some((r) => ok(r.rsi))) {
      el.replaceChildren(); el.classList.remove('dash-skeleton');
      const p = document.createElement('p'); p.className = 'od-err'; p.textContent = 'RSI non ancora calcolabile su questo orizzonte: servono almeno 15 candele.'; el.append(p);
      return;
    }
    od.chart(el, {
      rows, height: H(el, 170, 140), label: `RSI 14 di ${od.sym(el)} con le soglie 30, 40 e 70`,
      series: [{ key: 'rsi', color: od.C[0], width: 1.75 }], refs: [30, 40, 70], yDomain: [0, 100], spans: spans(rows),
      marks: rows.filter((r) => r.segnale && ok(r.rsi)).map((r) => ({ t: r.t, y: r.rsi, type: r.segnale === 'entra' ? 'buy' : 'sell' })), notes,
      yFmt: (v) => String(v), tip: (r) => [['RSI 14', fRsi(r.rsi)], ['Chiusura', od.fP(r.close)]]
    });
  });
  dash.draw('rd-equity', (el) => {
    const d = dash.data('radar');
    if (d.status !== 'ok') { od.fail(el, d.status); return; }
    const sym = od.sym(el), tf = vista();
    const rows = d.data.filter((r) => r.symbol === sym && r.tf === tf && r.eqRegola != null).map((r) => ({ t: od.parse(r.date), date: r.date, regola: 100 * r.eqRegola, tenere: 100 * r.eqTenere, rsi: 100 * r.eqRsi }));
    od.chart(el, {
      rows, height: H(el, 220, 180), label: `Valore di 100 dollari: regola Radar, tenere ${sym} e regola RSI semplice`,
      series: [{ key: 'tenere', color: od.C[3], width: 1.75, dash: '5 4' }, { key: 'rsi', color: od.C[2], width: 1.5 }, { key: 'regola', color: od.C[0], width: 2.25 }],
      refs: [100], yFmt: (v) => od.fN0(v), tip: (r) => [['Regola Radar', od.fUsd(r.regola)], ['Tenere ' + sym, od.fUsd(r.tenere)], ['RSI semplice', od.fUsd(r.rsi)]]
    });
  });
  const bt = (name, fmt, color) => dash.draw(name, (el) => {
    const { st, r } = od.one('radar_bt', od.sym(el), (x) => x.tf === vista());
    el.textContent = r && r.candele ? fmt(r) : st === 'error' ? 'n/d' : st === 'ok' ? 'n/d' : '—';
    el.style.color = r && r.candele && color ? color(r) || '' : '';
  });
  bt('rd-bt-dal', (r) => od.fDate(od.parse(r.dal)));
  bt('rd-bt-regola', (r) => od.fPct(r.retRegola), (r) => od.signColor(r.retRegola));
  bt('rd-bt-tenere', (r) => od.fPct(r.retTenere), (r) => od.signColor(r.retTenere));
  bt('rd-bt-rsi', (r) => (ok(r.retRsi) ? od.fPct(r.retRsi) : 'n/d'), (r) => od.signColor(r.retRsi));
  bt('rd-bt-ddr', (r) => od.fPct(r.ddRegola));
  bt('rd-bt-ddt', (r) => od.fPct(r.ddTenere));
  bt('rd-bt-op', (r) => String(r.operazioni));
  bt('rd-bt-inv', (r) => od.fPct0(r.tempoInvestito));
  dash.draw('rd-ops', (tb) => {
    const d = dash.data('radar_operazioni'), sym = od.sym(tb), tf = vista();
    tb.replaceChildren();
    if (d.status !== 'ok') return;
    const rows = d.data.filter((r) => r.symbol === sym && r.tf === tf);
    rows.forEach((r) => {
      const tr = tb.insertRow();
      tr.setAttribute('data-key', [sym, tf, r.entrata].map(encodeURIComponent).join(','));
      const cell = (t, cls, color) => { const td = tr.insertCell(); td.textContent = t; if (cls) td.className = cls; if (color) td.style.color = color; };
      cell(od.fDate(od.parse(r.entrata)), 'num'); cell(r.motivoEntrata);
      cell(r.uscita ? od.fDate(od.parse(r.uscita)) : 'aperta', 'num'); cell(r.uscita ? r.motivoUscita : '—');
      cell(od.fPct(r.rendimento), 'num', od.signColor(r.rendimento)); cell(String(r.candele), 'num');
    });
    if (!rows.length) { const td = tb.insertRow().insertCell(); td.colSpan = 6; td.className = 'od-err'; td.textContent = 'Nessuna operazione su questo orizzonte.'; }
  });
  dash.draw('rd-vista-nome', (el) => {
    const v = vista(), n = Math.round(Number(dash.params().giorni) || 3);
    el.textContent = { '1D': 'giornaliere', '1W': 'settimanali', '1M': 'mensili', C: `di ${n} giorni` }[v];
  });

  // Horizon controls: they only set the filters; the drawings above read them.
  const mark = () => {
    const v = vista();
    document.querySelectorAll('button[data-vista]').forEach((b) => { const on = b.dataset.vista === v; b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
    document.querySelectorAll('.rd-giorni').forEach((l) => { l.hidden = v !== 'C'; });
    document.querySelectorAll('select[data-giorni]').forEach((s) => { s.value = String(Math.round(Number(dash.params().giorni) || 3)); });
  };
  document.querySelectorAll('button[data-vista]').forEach((b) => b.addEventListener('click', () => { dash.setParams({ vista: b.dataset.vista }); mark(); }));
  document.querySelectorAll('select[data-giorni]').forEach((s) => s.addEventListener('change', () => { dash.setParams({ giorni: Number(s.value) }); mark(); }));
  mark();
})();

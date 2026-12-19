// ---------- RSI on three horizons: daily, weekly, monthly ----------
// Signals use the standard thresholds: buy when the RSI climbs back above 30, sell when it falls back below 70.
dash.calc('rsi_tf', {
  title: 'RSI su candele giornaliere, settimanali e mensili',
  description: 'Per ogni token raggruppa i prezzi giornalieri in candele settimanali (lunedì–domenica, UTC) e mensili; su ciascun orizzonte calcola l’RSI 14 con la media di Wilder, la media di lungo periodo (200 giorni, 40 settimane, 10 mesi) e i segnali: acquisto quando l’RSI risale sopra 30, vendita quando riscende sotto 70. Una candela non ancora chiusa è segnata “in corso”.',
  inputs: ['prezzi_live'],
  fn: (prezzi) => {
    const LO = 30, HI = 70, out = [];
    const LUNGO = { '1D': 200, '1W': 40, '1M': 10 };
    const dow = (d) => (new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7; // 0 = Monday ... 6 = Sunday
    const nextDay = (d) => new Date(Date.parse(d + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10);
    const monday = (d) => new Date(Date.parse(d + 'T00:00:00Z') - dow(d) * 864e5).toISOString().slice(0, 10);
    d3.group(prezzi, (p) => p.symbol).forEach((list, symbol) => {
      const days = list.map((p) => ({ date: p.date, open: +p.open, high: +p.high, low: +p.low, close: +p.close }))
        .filter((p) => p.date && isFinite(p.close)).sort((a, b) => (a.date < b.date ? -1 : 1));
      const bucket = (key, done) => {
        const bars = [];
        d3.group(days, key).forEach((g, k) => {
          const L = g[g.length - 1];
          bars.push({ periodo: k, date: L.date, open: g[0].open, high: d3.max(g, (x) => x.high), low: d3.min(g, (x) => x.low), close: L.close, inCorso: !done(L.date) });
        });
        return bars;
      };
      const tfs = {
        '1D': days.map((d) => ({ periodo: d.date, date: d.date, open: d.open, high: d.high, low: d.low, close: d.close, inCorso: false })),
        '1W': bucket((d) => monday(d.date), (d) => dow(d) === 6),
        '1M': bucket((d) => d.date.slice(0, 7), (d) => nextDay(d).slice(0, 7) !== d.slice(0, 7))
      };
      Object.entries(tfs).forEach(([tf, bars]) => {
        let g = 0, l = 0;
        bars.forEach((b, i) => {
          const w = LUNGO[tf];
          const row = { symbol, tf, periodo: b.periodo, date: b.date, open: b.open, high: b.high, low: b.low, close: b.close, inCorso: b.inCorso,
            variazione: null, guadagno: null, perdita: null, mediaGuadagni: null, mediaPerdite: null, rsi: null, zona: null, segnale: null,
            mediaLunga: i >= w - 1 ? d3.mean(bars.slice(i - w + 1, i + 1), (x) => x.close) : null };
          if (i > 0) {
            row.variazione = b.close - bars[i - 1].close;
            row.guadagno = Math.max(row.variazione, 0);
            row.perdita = Math.max(-row.variazione, 0);
            if (i <= 14) { g += row.guadagno / 14; l += row.perdita / 14; } else { g = (g * 13 + row.guadagno) / 14; l = (l * 13 + row.perdita) / 14; }
            if (i >= 14) {
              row.mediaGuadagni = g; row.mediaPerdite = l;
              row.rsi = l === 0 ? 100 : 100 - 100 / (1 + g / l);
              row.zona = row.rsi < LO ? 'ipervenduto' : row.rsi > HI ? 'ipercomprato' : 'neutra';
              const prev = out[out.length - 1];
              if (prev && prev.rsi != null) {
                if (prev.rsi < LO && row.rsi >= LO) row.segnale = 'acquisto';
                else if (prev.rsi > HI && row.rsi <= HI) row.segnale = 'vendita';
              }
            }
          }
          out.push(row);
        });
      });
    });
    return out;
  }
});

dash.calc('rsi_tf_stato', {
  title: 'RSI: situazione attuale per orizzonte',
  description: 'Per ogni token e orizzonte: RSI dell’ultima candela, zona, ultimo segnale con prezzo e variazione da allora, e i prezzi di chiusura della candela in corso (o della prossima, se l’ultima è chiusa) che porterebbero l’RSI esattamente a 30 e a 70, ricavati invertendo la formula di Wilder.',
  inputs: ['rsi_tf'],
  fn: (rsi_tf) => {
    const out = [];
    const nomi = { '1D': 'Giornaliero', '1W': 'Settimanale', '1M': 'Mensile' };
    d3.group(rsi_tf, (r) => r.symbol, (r) => r.tf).forEach((byTf, symbol) => byTf.forEach((v, tf) => {
      const L = v[v.length - 1];
      // The averages the next close is added to: the previous bar's if the last one is still forming.
      const base = L.inCorso ? v[v.length - 2] : L;
      const row = { symbol, tf, orizzonte: nomi[tf], date: L.date, periodo: L.periodo, inCorso: L.inCorso, chiusura: L.close, candele: v.length,
        rsi: L.rsi, zona: L.zona, segnaleOra: L.segnale, rsiBase: base ? base.rsi : null, chiusuraBase: base ? base.close : null,
        soglia30: null, var30: null, soglia70: null, var70: null, mediaLunga: L.mediaLunga, trend: L.mediaLunga == null ? null : L.close >= L.mediaLunga ? 'sopra' : 'sotto',
        ultimoSegnale: null, dataUltimo: null, prezzoUltimo: null, varDaUltimo: null, stato: null };
      if (base && base.mediaGuadagni != null) {
        const g = base.mediaGuadagni, l = base.mediaPerdite, c = base.close;
        // Close at which the new RSI equals level p: up move if the RSI must rise, down move if it must fall.
        const level = (p) => (base.rsi < p * 100 ? c + 13 * ((p / (1 - p)) * l - g) : c - 13 * (((1 - p) / p) * g - l));
        row.soglia30 = Math.max(0, level(0.3)); row.soglia70 = Math.max(0, level(0.7));
        row.var30 = row.soglia30 / L.close - 1; row.var70 = row.soglia70 / L.close - 1;
      }
      const s = v.filter((r) => r.segnale);
      const U = s[s.length - 1];
      if (U) { row.ultimoSegnale = U.segnale; row.dataUltimo = U.date; row.prezzoUltimo = U.close; row.varDaUltimo = L.close / U.close - 1; }
      row.stato = L.rsi == null ? 'Storico insufficiente'
        : L.segnale === 'acquisto' ? (L.inCorso ? 'Acquisto (provvisorio)' : 'Segnale di acquisto')
        : L.segnale === 'vendita' ? (L.inCorso ? 'Vendita (provvisoria)' : 'Segnale di vendita')
        : L.zona === 'ipervenduto' ? 'Ipervenduto: attesa conferma'
        : L.zona === 'ipercomprato' ? 'Ipercomprato: attesa conferma' : 'Nessun segnale';
      out.push(row);
    }));
    return out;
  }
});

dash.calc('rsi_diario', {
  title: 'Diario dei segnali RSI',
  description: 'Ogni segnale di acquisto o vendita su candele giornaliere, settimanali e mensili, con prezzo, posizione rispetto alla media di lungo periodo, variazione fino all’ultima chiusura e dopo 30 giorni. Esito: un acquisto è “corretto” se dopo 30 giorni il prezzo è più alto, una vendita se è più basso.',
  inputs: ['rsi_tf'],
  fn: (rsi_tf) => {
    const nomi = { '1D': 'Giornaliero', '1W': 'Settimanale', '1M': 'Mensile' };
    const out = [];
    d3.group(rsi_tf, (r) => r.symbol).forEach((rows, symbol) => {
      const daily = rows.filter((r) => r.tf === '1D');
      const byDate = new Map(daily.map((r, i) => [r.date, i]));
      const last = daily[daily.length - 1];
      rows.filter((r) => r.segnale).forEach((r) => {
        const i = byDate.get(r.date);
        const r30 = i != null && i + 30 < daily.length ? daily[i + 30].close / r.close - 1 : null;
        const esito = r30 == null ? 'in corso' : (r.segnale === 'acquisto' ? r30 > 0 : r30 < 0) ? 'corretto' : 'sbagliato';
        out.push({ symbol, date: r.date, tf: r.tf, orizzonte: nomi[r.tf], segnale: r.segnale + (r.inCorso ? ' (provvisorio)' : ''), rsi: r.rsi, prezzo: r.close,
          contesto: r.mediaLunga == null ? 'n/d' : r.close >= r.mediaLunga ? 'sopra la media lunga' : 'sotto la media lunga',
          daAllora: last.close / r.close - 1, dopo30g: r30, esito });
      });
    });
    return out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.tf < b.tf ? -1 : 1));
  }
});

dash.calc('rsi_affidabilita', {
  title: 'Affidabilità dei segnali RSI',
  description: 'Per token, orizzonte e tipo di segnale: quanti segnali hanno già 30 giorni di storia e quanti erano corretti (acquisto seguito da un rialzo, vendita da un ribasso).',
  inputs: ['rsi_diario'],
  fn: (rsi_diario) => {
    const out = [];
    d3.group(rsi_diario.filter((r) => r.esito !== 'in corso'), (r) => r.symbol, (r) => r.orizzonte, (r) => r.segnale).forEach((a, symbol) => a.forEach((b, orizzonte) => b.forEach((v, segnale) => {
      const ok = v.filter((r) => r.esito === 'corretto').length;
      out.push({ symbol, chiave: orizzonte + ' · ' + segnale, orizzonte, segnale, segnali: v.length, corretti: ok, quota: ok / v.length, mediaDopo30g: d3.mean(v, (r) => r.dopo30g) });
    })));
    return out;
  }
});

dash.calc('rsi_lezione', {
  title: 'RSI passo per passo: ultimi 14 giorni',
  description: 'Per ogni token, le ultime 14 candele giornaliere con chiusura, variazione dal giorno prima, guadagno, perdita e le medie di Wilder che ne risultano.',
  inputs: ['rsi_tf'],
  fn: (rsi_tf) => {
    const out = [];
    d3.group(rsi_tf.filter((r) => r.tf === '1D'), (r) => r.symbol).forEach((v, symbol) => {
      v.slice(-14).forEach((r) => out.push({ symbol, date: r.date, chiusura: r.close, variazione: r.variazione, guadagno: r.guadagno, perdita: r.perdita,
        mediaGuadagni: r.mediaGuadagni, mediaPerdite: r.mediaPerdite, rsi: r.rsi }));
    });
    return out;
  }
});

dash.calc('rsi_conti', {
  title: 'RSI passo per passo: i conti di oggi',
  description: 'Per ogni token, sull’ultima candela giornaliera: medie di Wilder del giorno prima, guadagno e perdita del giorno, nuove medie, RS, RSI, quota del movimento al rialzo e al ribasso, e lo stesso calcolo con medie semplici sugli ultimi 14 giorni.',
  inputs: ['rsi_tf'],
  fn: (rsi_tf) => {
    const out = [];
    d3.group(rsi_tf.filter((r) => r.tf === '1D'), (r) => r.symbol).forEach((v, symbol) => {
      const L = v[v.length - 1], P = v[v.length - 2];
      if (!L || L.rsi == null || !P || P.mediaGuadagni == null) return;
      const last14 = v.slice(-14);
      const sg = d3.sum(last14, (r) => r.guadagno), sp = d3.sum(last14, (r) => r.perdita);
      out.push({ symbol, date: L.date, ieriData: P.date, ieriMediaGuadagni: P.mediaGuadagni, ieriMediaPerdite: P.mediaPerdite, guadagno: L.guadagno, perdita: L.perdita,
        mediaGuadagni: L.mediaGuadagni, mediaPerdite: L.mediaPerdite, rs: L.mediaGuadagni / L.mediaPerdite, rsi: L.rsi,
        quotaRialzi: L.mediaGuadagni / (L.mediaGuadagni + L.mediaPerdite), quotaRibassi: L.mediaPerdite / (L.mediaGuadagni + L.mediaPerdite),
        perditeSuGuadagni: L.mediaPerdite / L.mediaGuadagni, sommaGuadagni14: sg, sommaPerdite14: sp, rsiSemplice: (100 * sg) / (sg + sp) });
    });
    return out;
  }
});

dash.calc('lezione_ind', {
  title: 'Altri indicatori: i conti di oggi',
  description: 'Per ogni token: deviazione standard delle ultime 20 chiusure (larghezza delle Bande di Bollinger), posizione del prezzo tra le bande (%B), MACD meno segnale, e un livello a 2 ATR sotto l’ultima chiusura.',
  inputs: ['kpi'],
  fn: (kpi) => kpi.map((k) => ({ symbol: k.symbol, sigma: (k.bbUp - k.bbLow) / 4, pctB: (k.prezzo - k.bbLow) / (k.bbUp - k.bbLow),
    dueAtr: 2 * k.atr14, livello2Atr: k.prezzo - 2 * k.atr14, dueAtrPct: (2 * k.atr14) / k.prezzo }))
});

dash.calc('sma_incroci', {
  title: 'Incroci delle medie mobili',
  description: 'Per ogni token: l’ultima volta che la chiusura ha attraversato la SMA 200 e l’ultimo incrocio tra SMA 50 e SMA 200 (golden cross se la 50 sale sopra la 200, death cross se scende sotto), con i giorni trascorsi.',
  inputs: ['ind'],
  fn: (ind) => {
    const out = [];
    d3.group(ind, (r) => r.symbol).forEach((s, symbol) => {
      const L = s[s.length - 1];
      const last = (f) => { for (let i = s.length - 1; i > 0; i--) { const a = f(s[i - 1]), b = f(s[i]); if (a != null && b != null && Math.sign(a) !== Math.sign(b) && b !== 0) return { i, su: b > 0 }; } return null; };
      const p = last((r) => (r.sma200 == null ? null : r.close - r.sma200));
      const c = last((r) => (r.sma200 == null || r.sma50 == null ? null : r.sma50 - r.sma200));
      const days = (i) => Math.round((Date.parse(L.date) - Date.parse(s[i].date)) / 864e5);
      out.push({ symbol, prezzoSma200: p ? (p.su ? 'sopra' : 'sotto') : null, dataPrezzoSma200: p ? s[p.i].date : null, giorniPrezzoSma200: p ? days(p.i) : null,
        incrocio: c ? (c.su ? 'golden cross' : 'death cross') : null, dataIncrocio: c ? s[c.i].date : null, giorniIncrocio: c ? days(c.i) : null });
    });
    return out;
  }
});

// ---------- Drawings for the RSI signals, the lesson and the indicator guide ----------
(function () {
  const ok = od.ok;
  // Small values (RSI averages of a token worth cents) need more decimals than a price.
  const fSm = (v) => (!ok(v) ? '—' : Math.abs(v) >= 1 ? od.fNum(v) : v.toFixed(5).replace('.', ',').replace('-', '−'));
  const fSigned = (v) => (!ok(v) ? '—' : (v > 0 ? '+' : v < 0 ? '−' : '') + fSm(Math.abs(v)));
  const fN2 = (v) => (ok(v) ? v.toFixed(2).replace('.', ',') : '—');
  const tfOf = (el) => { const h = el.closest('[data-tf]'); return h ? h.dataset.tf : '1D'; };
  const stato = (el) => od.one('rsi_tf_stato', od.sym(el), (r) => r.tf === tfOf(el));
  // od.val finds the row by symbol only, so these use the tile's horizon explicitly.
  const tv = (name, fmt, color) => dash.draw(name, (el) => {
    const { st, r } = stato(el);
    const t = r ? fmt(r, el) : null;
    el.textContent = t == null ? (st === 'error' ? 'n/d' : '—') : t;
    el.style.color = r && color ? color(r) || '' : '';
    if (st !== 'loading') el.classList.remove('dash-skeleton');
  });
  const zonaColor = (r) => (r.zona === 'ipervenduto' || r.zona === 'ipercomprato' ? 'var(--color-warn)' : '');
  tv('sg-rsi', (r) => (ok(r.rsi) ? od.fN1(r.rsi) : null), zonaColor);
  tv('sg-zona', (r) => (r.zona ? 'zona ' + r.zona : 'non ancora calcolabile'), zonaColor);
  tv('sg-data', (r) => od.fDate(od.parse(r.date)));
  tv('sg-corso', (r) => (r.inCorso ? 'candela in corso' : 'candela chiusa'));
  tv('sg-ult', (r) => r.ultimoSegnale || 'nessuno finora', (r) => (r.ultimoSegnale === 'acquisto' ? 'var(--color-ok)' : r.ultimoSegnale === 'vendita' ? 'var(--color-bad)' : ''));
  tv('sg-ult-data', (r) => (r.dataUltimo ? od.fDate(od.parse(r.dataUltimo)) : '—'));
  tv('sg-ult-prezzo', (r) => (ok(r.prezzoUltimo) ? od.fP(r.prezzoUltimo) : '—'));
  tv('sg-ult-var', (r) => (ok(r.varDaUltimo) ? od.fPct(r.varDaUltimo) : '—'), (r) => od.signColor(r.varDaUltimo));
  tv('sg-quando', (r) => ({ '1D': r.inCorso ? 'oggi' : 'domani', '1W': r.inCorso ? 'questa settimana' : 'la prossima settimana', '1M': r.inCorso ? 'questo mese' : 'il prossimo mese' }[r.tf]));
  tv('sg-s30', (r) => (ok(r.soglia30) ? od.fP(r.soglia30) : null));
  tv('sg-v30', (r) => (ok(r.var30) ? od.fPct(r.var30) : null));
  tv('sg-s70', (r) => (ok(r.soglia70) ? od.fP(r.soglia70) : null));
  tv('sg-v70', (r) => (ok(r.var70) ? od.fPct(r.var70) : null));
  tv('sg-trend', (r) => r.trend || 'non ancora calcolabile', (r) => (r.trend === 'sopra' ? 'var(--color-ok)' : r.trend === 'sotto' ? 'var(--color-bad)' : ''));
  tv('sg-barre', (r) => String(r.candele));
  dash.draw('sg-stato', (el) => {
    const { st, r } = stato(el);
    el.textContent = r ? r.stato : st === 'error' ? 'n/d' : '—';
    const s = r ? r.stato : '';
    el.className = 'sg-chip' + (/acquisto/i.test(s) ? ' is-buy' : /vendita/i.test(s) ? ' is-sell' : /attesa/.test(s) ? ' is-wait' : '');
  });
  // Shows the "not enough history" note only while the RSI can't be computed.
  dash.draw('sg-need', (el) => {
    const { st, r } = stato(el);
    const note = el.previousElementSibling;
    if (note) note.hidden = st === 'ok' && !!r && ok(r.rsi);
  });
  // Daily tile: today's RSI on a 0–100 dial. Weekly and monthly tiles: that horizon's RSI, day by day, over the last 7 and 30 days.
  const gauge = (el, r, ieri) => {
    el.replaceChildren(); el.classList.remove('dash-skeleton');
    const W = Math.max(220, Math.min(360, el.clientWidth || 300)), R = Math.min(W / 2 - 16, 120), H = R + 46, cx = W / 2, cy = R + 12;
    const svg = d3.select(el).append('svg').attr('width', W).attr('height', H).attr('viewBox', `0 0 ${W} ${H}`).style('margin', '0 auto')
      .attr('role', 'img').attr('aria-label', `RSI giornaliero di oggi: ${od.fN1(r.rsi)} su una scala da 0 a 100`);
    const a = d3.scaleLinear().domain([0, 100]).range([-Math.PI / 2, Math.PI / 2]);
    const arc = d3.arc().innerRadius(R * 0.72).outerRadius(R);
    [[0, 30, od.BUY], [30, 70, 'var(--cds-chart-muted)'], [70, 100, od.SELL]].forEach(([s, e, c]) =>
      svg.append('path').attr('transform', `translate(${cx},${cy})`).attr('d', arc({ startAngle: a(s), endAngle: a(e) })).style('fill', c).style('opacity', 0.35));
    [0, 30, 70, 100].forEach((v) => {
      const t = a(v);
      svg.append('text').attr('class', 'od-lbl').attr('x', cx + Math.sin(t) * (R + 10)).attr('y', cy - Math.cos(t) * (R + 10) + 4)
        .attr('text-anchor', v === 0 ? 'end' : v === 100 ? 'start' : 'middle').text(String(v));
    });
    const needle = (v, col, w, len) => {
      const t = a(Math.max(0, Math.min(100, v)));
      svg.append('line').attr('x1', cx).attr('y1', cy).attr('x2', cx + Math.sin(t) * len).attr('y2', cy - Math.cos(t) * len)
        .style('stroke', col).attr('stroke-width', w).attr('stroke-linecap', 'round');
    };
    if (ok(ieri)) needle(ieri, 'var(--cds-chart-reference)', 2, R * 0.66);
    needle(r.rsi, 'var(--color-fg)', 3.5, R * 0.9);
    svg.append('circle').attr('cx', cx).attr('cy', cy).attr('r', 5).style('fill', 'var(--color-fg)');
    svg.append('text').attr('class', 'od-lbl').attr('x', cx).attr('y', cy + 28).attr('text-anchor', 'middle')
      .text(ok(ieri) ? `giorno prima ${od.fN1(ieri)} → ultima chiusura ${od.fN1(r.rsi)}` : `ultima chiusura ${od.fN1(r.rsi)}`);
  };
  dash.draw('sg-chart', (el) => {
    const sym = od.sym(el), tf = tfOf(el);
    if (tf === '1D') {
      const { st, r } = stato(el), d = dash.data('rsi_rolling');
      if (st !== 'ok' || d.status !== 'ok') { od.fail(el, st !== 'ok' ? st : d.status); return; }
      if (!r || !ok(r.rsi)) { od.fail(el, 'missing'); return; }
      const days = d.data.filter((x) => x.symbol === sym && x.tf === '1D');
      gauge(el, r, days.length > 1 ? days[days.length - 2].rsi : null);
      return;
    }
    const d = dash.data('rsi_rolling');
    if (d.status !== 'ok') { od.fail(el, d.status); return; }
    const n = tf === '1W' ? 7 : 30;
    const rows = d.data.filter((r) => r.symbol === sym && r.tf === tf).slice(-n).map((r) => Object.assign({ t: od.parse(r.date) }, r));
    if (!rows.some((r) => ok(r.rsi))) {
      el.replaceChildren(); el.classList.remove('dash-skeleton');
      const p = document.createElement('p'); p.className = 'od-err'; p.textContent = 'RSI non ancora calcolabile: il grafico comparirà da solo con uno storico più lungo.'; el.append(p);
      return;
    }
    const per = tf === '1W' ? 'settimanale' : 'mensile';
    od.chart(el, {
      rows, height: (el.clientWidth || 300) < 360 ? 150 : 170, label: `RSI 14 ${per} di ${sym}, ricalcolato a ogni chiusura giornaliera negli ultimi ${n} giorni, con le soglie 30 e 70`,
      series: [{ key: 'rsi', color: od.C[0], width: 2 }], refs: [30, 70], yDomain: [0, 100],
      marks: [], yFmt: (v) => String(v), tip: (r) => [['RSI ' + per, ok(r.rsi) ? od.fN1(r.rsi) : 'n/d'], ['Chiusura del giorno', od.fP(r.close)]]
    });
  });

  // ---------- Lesson: how today's RSI is computed ----------
  const lv = (name, field, fmt, color) => od.val(name, 'rsi_conti', (r) => fmt(r[field], r), color ? (r) => color(r[field]) : null);
  lv('lz-data', 'date', (v) => od.fDate(od.parse(v)));
  lv('lz-ieri', 'ieriData', (v) => od.fDate(od.parse(v)));
  lv('lz-ieri-mg', 'ieriMediaGuadagni', fSm);
  lv('lz-ieri-mp', 'ieriMediaPerdite', fSm);
  lv('lz-g', 'guadagno', fSm);
  lv('lz-p', 'perdita', fSm);
  lv('lz-mg', 'mediaGuadagni', fSm);
  lv('lz-mp', 'mediaPerdite', fSm);
  lv('lz-rs', 'rs', (v) => fN2(v));
  lv('lz-rsi', 'rsi', (v) => od.fN1(v), (v) => (v < 30 || v > 70 ? 'var(--color-warn)' : ''));
  lv('lz-qr', 'quotaRialzi', (v) => od.fPct0(v));
  lv('lz-qb', 'quotaRibassi', (v) => od.fPct0(v));
  lv('lz-ratio', 'perditeSuGuadagni', (v) => fN2(v));
  lv('lz-sg', 'sommaGuadagni14', fSm);
  lv('lz-sp', 'sommaPerdite14', fSm);
  lv('lz-rsis', 'rsiSemplice', (v) => od.fN1(v));
  // Next-day thresholds come from the daily row of the state table.
  const d1 = (name, fmt, color) => dash.draw(name, (el) => {
    const { st, r } = od.one('rsi_tf_stato', od.sym(el), (x) => x.tf === '1D');
    el.textContent = r ? fmt(r) : st === 'error' ? 'n/d' : '—';
    el.style.color = r && color ? color(r) || '' : '';
  });
  d1('lz-s30', (r) => od.fP(r.soglia30));
  d1('lz-v30', (r) => od.fPct(r.var30), (r) => od.signColor(r.var30));
  d1('lz-chiusura', (r) => od.fP(r.chiusura));

  // ---------- Tables ----------
  const PILL = { acquisto: 'is-ok', vendita: 'is-bad', corretto: 'is-ok', sbagliato: 'is-bad', 'in corso': 'is-mid' };
  const pill = (td, v) => { const s = document.createElement('span'); s.className = 'od-pill ' + (PILL[String(v).replace(/ \(.*\)$/, '')] || 'is-mid'); s.textContent = v || '—'; td.append(s); };
  const table = (name, src, keys, cols, empty) => dash.draw(name, (tb) => {
    const sym = od.sym(tb), d = dash.data(src);
    tb.replaceChildren();
    if (d.status !== 'ok') {
      if (d.status === 'error') { const td = tb.insertRow().insertCell(); td.colSpan = cols.length; td.className = 'od-err'; td.textContent = 'Impossibile caricare i dati.'; }
      return;
    }
    const rows = d.data.filter((r) => r.symbol === sym);
    rows.forEach((r) => {
      const tr = tb.insertRow();
      tr.setAttribute('data-key', keys.map((k) => encodeURIComponent(r[k])).join(','));
      cols.forEach((c) => { const td = tr.insertCell(); if (c.num) td.className = 'num'; c.fill(td, r); });
    });
    if (!rows.length && empty) { const td = tb.insertRow().insertCell(); td.colSpan = cols.length; td.className = 'od-err'; td.textContent = empty; }
  });
  const pct = (k) => ({ num: true, fill: (td, r) => { td.textContent = od.fPct(r[k]); td.style.color = od.signColor(r[k]); } });
  table('lz-righe', 'rsi_lezione', ['symbol', 'date'], [
    { fill: (td, r) => { td.textContent = od.fDate(od.parse(r.date)); td.style.whiteSpace = 'nowrap'; } },
    { num: true, fill: (td, r) => { td.textContent = od.fP(r.chiusura); } },
    { num: true, fill: (td, r) => { td.textContent = fSigned(r.variazione); td.style.color = od.signColor(r.variazione); } },
    { num: true, fill: (td, r) => { td.textContent = fSm(r.guadagno); if (r.guadagno > 0) td.style.color = 'var(--color-ok)'; } },
    { num: true, fill: (td, r) => { td.textContent = fSm(r.perdita); if (r.perdita > 0) td.style.color = 'var(--color-bad)'; } },
    { num: true, fill: (td, r) => { td.textContent = od.fN1(r.rsi); } }
  ]);
  table('sg-diario', 'rsi_diario', ['symbol', 'date', 'tf'], [
    { fill: (td, r) => { td.textContent = od.fDate(od.parse(r.date)); td.style.whiteSpace = 'nowrap'; } },
    { fill: (td, r) => { td.textContent = r.orizzonte; } },
    { fill: (td, r) => pill(td, r.segnale) },
    { num: true, fill: (td, r) => { td.textContent = od.fN1(r.rsi); } },
    { num: true, fill: (td, r) => { td.textContent = od.fP(r.prezzo); } },
    { fill: (td, r) => { td.textContent = r.contesto; } },
    pct('daAllora'), pct('dopo30g'),
    { fill: (td, r) => pill(td, r.esito) }
  ], 'Nessun segnale nel periodo.');
  table('sg-aff', 'rsi_affidabilita', ['symbol', 'chiave'], [
    { fill: (td, r) => { td.textContent = r.orizzonte; } },
    { fill: (td, r) => pill(td, r.segnale) },
    { num: true, fill: (td, r) => { td.textContent = String(r.segnali); } },
    { num: true, fill: (td, r) => { td.textContent = String(r.corretti); } },
    { num: true, fill: (td, r) => { td.textContent = od.fPct0(r.quota); } },
    pct('mediaDopo30g')
  ], 'Nessun segnale con almeno 30 giorni di storia.');
  // Headline of the journal: daily buy signals that were right after 30 days.
  const aff = (name, fmt) => dash.draw(name, (el) => {
    const { st, r } = od.one('rsi_affidabilita', od.sym(el), (x) => x.chiave === 'Giornaliero · acquisto');
    el.textContent = r ? fmt(r) : st === 'ok' ? '0' : st === 'error' ? 'n/d' : '—';
  });
  aff('sg-aff-ok', (r) => String(r.corretti));
  aff('sg-aff-n', (r) => String(r.segnali));

  // ---------- Other indicators, explained with today's numbers ----------
  od.val('ix-prezzo', 'kpi', (k) => od.fP(k.prezzo));
  od.val('ix-sma20', 'kpi', (k) => od.fP(k.sma20));
  od.val('ix-sma50', 'kpi', (k) => od.fP(k.sma50));
  od.val('ix-sma200', 'kpi', (k) => od.fP(k.sma200));
  od.val('ix-bbup', 'kpi', (k) => od.fP(k.bbUp));
  od.val('ix-bblow', 'kpi', (k) => od.fP(k.bbLow));
  od.val('ix-macd', 'kpi', (k) => od.fNum(k.macd));
  od.val('ix-signal', 'kpi', (k) => od.fNum(k.signal));
  od.val('ix-hist', 'kpi', (k) => od.fNum(k.hist), (k) => od.signColor(k.hist));
  od.val('ix-atr', 'kpi', (k) => od.fP(k.atr14));
  od.val('ix-atrpct', 'kpi', (k) => (k.atrPct * 100).toFixed(1).replace('.', ',') + '%');
  od.val('ix-sigma', 'lezione_ind', (k) => od.fP(k.sigma));
  od.val('ix-pctb', 'lezione_ind', (k) => od.fPct0(k.pctB));
  od.val('ix-2atr', 'lezione_ind', (k) => od.fP(k.dueAtr));
  od.val('ix-2atrpct', 'lezione_ind', (k) => od.fPct0(k.dueAtrPct));
  od.val('ix-liv2atr', 'lezione_ind', (k) => od.fP(k.livello2Atr));
  od.val('ix-p200', 'sma_incroci', (k) => k.prezzoSma200 || '—', (k) => (k.prezzoSma200 === 'sopra' ? 'var(--color-ok)' : 'var(--color-bad)'));
  od.val('ix-p200-data', 'sma_incroci', (k) => (k.dataPrezzoSma200 ? od.fDate(od.parse(k.dataPrezzoSma200)) : '—'));
  od.val('ix-p200-gg', 'sma_incroci', (k) => (k.giorniPrezzoSma200 == null ? '—' : String(k.giorniPrezzoSma200)));
  od.val('ix-cross', 'sma_incroci', (k) => k.incrocio || 'nessuno', (k) => (k.incrocio === 'golden cross' ? 'var(--color-ok)' : k.incrocio ? 'var(--color-bad)' : ''));
  od.val('ix-cross-data', 'sma_incroci', (k) => (k.dataIncrocio ? od.fDate(od.parse(k.dataIncrocio)) : '—'));
  od.val('ix-cross-gg', 'sma_incroci', (k) => (k.giorniIncrocio == null ? '—' : String(k.giorniIncrocio)));
  od.val('ix-mtipo', 'macd_stato', (m) => m.tipoIncrocio, (m) => (m.tipoIncrocio === 'rialzista' ? 'var(--color-ok)' : 'var(--color-bad)'));
  od.val('ix-mdata', 'macd_stato', (m) => od.fDate(od.parse(m.ultimoIncrocio)));
})();

// ---------- RSI of each horizon, recomputed day by day over the last 30 days ----------
dash.calc('rsi_rolling', {
  title: 'RSI di ogni orizzonte, giorno per giorno',
  description: 'Per ogni token e per ciascuno degli ultimi 30 giorni: l’RSI 14 giornaliero, e l’RSI 14 settimanale e mensile come sarebbe stato a quella chiusura, trattando la settimana o il mese in corso come candela non ancora chiusa (media di Wilder dell’ultima candela chiusa aggiornata con la chiusura del giorno).',
  inputs: ['rsi_tf'],
  fn: (rsi_tf) => {
    const out = [];
    const dow = (d) => (new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7;
    const key = { '1W': (d) => new Date(Date.parse(d + 'T00:00:00Z') - dow(d) * 864e5).toISOString().slice(0, 10), '1M': (d) => d.slice(0, 7) };
    const zona = (v) => (v == null ? null : v < 30 ? 'ipervenduto' : v > 70 ? 'ipercomprato' : 'neutra');
    d3.group(rsi_tf, (r) => r.symbol).forEach((rows, symbol) => {
      const days = rows.filter((r) => r.tf === '1D').slice(-30);
      days.forEach((d) => out.push({ symbol, tf: '1D', date: d.date, close: d.close, rsi: d.rsi, zona: zona(d.rsi) }));
      ['1W', '1M'].forEach((tf) => {
        const done = rows.filter((r) => r.tf === tf && !r.inCorso);
        days.forEach((d) => {
          const k = key[tf](d.date);
          const own = done.find((b) => b.periodo === k && b.date === d.date);
          const prev = done.filter((b) => b.periodo < k).pop();
          let rsi = null;
          if (own) rsi = own.rsi;
          else if (prev && prev.mediaGuadagni != null) {
            const ch = d.close - prev.close;
            const g = (prev.mediaGuadagni * 13 + Math.max(ch, 0)) / 14, l = (prev.mediaPerdite * 13 + Math.max(-ch, 0)) / 14;
            rsi = l === 0 ? 100 : 100 - 100 / (1 + g / l);
          }
          out.push({ symbol, tf, date: d.date, close: d.close, rsi, zona: zona(rsi) });
        });
      });
    });
    return out;
  }
});

// ---------- Backtest over the last 30 periods of each horizon ----------
dash.calc('rsi_bt_periodi', {
  title: 'Backtest RSI per orizzonte: periodo per periodo',
  description: 'Per ogni token e orizzonte, sulle ultime 30 candele: la strategia RSI (entra alla chiusura della candela con segnale di acquisto, esce a quella con segnale di vendita, commissione 0,1% per operazione) contro tenere il token. Per ogni candela: se si era investiti, il rendimento della strategia, quello del mercato e l’esito (battuto, pari o perso). La storia delle posizioni parte dalla prima candela con RSI.',
  inputs: ['rsi_tf'],
  fn: (rsi_tf) => {
    const fee = 0.001, out = [];
    d3.group(rsi_tf, (r) => r.symbol, (r) => r.tf).forEach((byTf, symbol) => byTf.forEach((bars, tf) => {
      const start = bars.findIndex((b) => b.rsi != null);
      if (start < 0) return;
      let inPos = false;
      const res = [];
      for (let i = start + 1; i < bars.length; i++) {
        const b = bars[i], mkt = b.close / bars[i - 1].close - 1;
        let strat = inPos ? mkt : 0;
        const dentro = inPos;
        if (!inPos && b.segnale === 'acquisto') { inPos = true; strat = (1 + strat) * (1 - fee) - 1; }
        else if (inPos && b.segnale === 'vendita') { inPos = false; strat = (1 + strat) * (1 - fee) - 1; }
        const d = strat - mkt;
        res.push({ symbol, tf, date: b.date, periodo: b.periodo, inCorso: b.inCorso, posizione: dentro ? 'investito' : 'fuori', segnale: b.segnale,
          retStrategia: strat, retMercato: mkt, esito: Math.abs(d) < 1e-9 ? 'pari' : d > 0 ? 'battuto' : 'perso' });
      }
      res.slice(-30).forEach((r) => out.push(r));
    }));
    return out;
  }
});

dash.calc('rsi_bt_tf', {
  title: 'Backtest RSI per orizzonte: riepilogo',
  description: 'Per ogni token e orizzonte, sulle ultime 30 candele (o meno, se lo storico è più corto): in quante la strategia RSI ha reso più del mercato, quante pari e quante meno, e il rendimento composto della strategia e del mercato sull’intero tratto.',
  inputs: ['rsi_bt_periodi'],
  fn: (rsi_bt_periodi) => {
    const nomi = { '1D': 'Giornaliero', '1W': 'Settimanale', '1M': 'Mensile' };
    const out = [];
    d3.group(rsi_bt_periodi, (r) => r.symbol, (r) => r.tf).forEach((byTf, symbol) => byTf.forEach((v, tf) => {
      const comp = (k) => v.reduce((a, r) => a * (1 + r[k]), 1) - 1;
      const rs = comp('retStrategia'), rm = comp('retMercato');
      out.push({ symbol, tf, orizzonte: nomi[tf], periodi: v.length, dal: v[0].date, al: v[v.length - 1].date,
        battuti: v.filter((r) => r.esito === 'battuto').length, pari: v.filter((r) => r.esito === 'pari').length, persi: v.filter((r) => r.esito === 'perso').length,
        investiti: v.filter((r) => r.posizione === 'investito').length, retStrategia: rs, retMercato: rm, differenza: rs - rm });
    }));
    return out;
  }
});

// ---------- Drawings for the 30-period backtest ----------
(function () {
  const bt = (el) => { const h = el.closest('[data-tf]'); return od.one('rsi_bt_tf', od.sym(el), (r) => r.tf === (h ? h.dataset.tf : '1D')); };
  const bv = (name, fmt, color) => dash.draw(name, (el) => {
    const { st, r } = bt(el);
    el.textContent = r ? fmt(r) : st === 'ok' || st === 'error' ? 'n/d' : '—';
    el.style.color = r && color ? color(r) || '' : '';
  });
  bv('bt-battuti', (r) => String(r.battuti), () => 'var(--color-ok)');
  bv('bt-periodi', (r) => String(r.periodi));
  bv('bt-pari', (r) => String(r.pari));
  bv('bt-persi', (r) => String(r.persi), (r) => (r.persi ? 'var(--color-bad)' : ''));
  bv('bt-inv', (r) => String(r.investiti));
  bv('bt-rs', (r) => od.fPct(r.retStrategia), (r) => od.signColor(r.retStrategia));
  bv('bt-rm', (r) => od.fPct(r.retMercato), (r) => od.signColor(r.retMercato));
  bv('bt-diff', (r) => od.fPP(r.differenza), (r) => od.signColor(r.differenza));
  bv('bt-dal', (r) => od.fDate(od.parse(r.dal)));
  // Need-more-history note: hidden once the horizon has periods to test.
  dash.draw('bt-need', (el) => {
    const { st, r } = bt(el);
    const note = el.previousElementSibling;
    if (note) note.hidden = st === 'ok' && !!r;
  });
  // One square per period: beaten, even or lost against holding the token.
  dash.draw('bt-strip', (el) => {
    const h = el.closest('[data-tf]'), tf = h ? h.dataset.tf : '1D', sym = od.sym(el), d = dash.data('rsi_bt_periodi');
    el.replaceChildren(); el.classList.remove('dash-skeleton');
    if (d.status !== 'ok') return;
    const rows = d.data.filter((r) => r.symbol === sym && r.tf === tf);
    if (!rows.length) return;
    const W = Math.max(200, el.clientWidth || 300), gap = 2, s = Math.max(5, Math.min(18, (W - gap * 29) / 30)), H = s + 4;
    const col = { battuto: od.BUY, pari: 'var(--cds-chart-muted)', perso: od.SELL };
    const svg = d3.select(el).append('svg').attr('width', W).attr('height', H).attr('viewBox', `0 0 ${W} ${H}`)
      .attr('role', 'img').attr('aria-label', `Esito della strategia RSI in ciascuno degli ultimi ${rows.length} periodi`);
    const tip = document.createElement('div'); tip.className = 'od-tip'; tip.hidden = true; el.append(tip);
    svg.selectAll('rect').data(rows).join('rect').attr('x', (r, i) => i * (s + gap)).attr('y', 2).attr('width', s).attr('height', s).attr('rx', 3)
      .style('fill', (r) => col[r.esito]).style('opacity', (r) => (r.posizione === 'investito' ? 0.9 : 0.55))
      .on('pointerenter', (ev, r) => {
        tip.replaceChildren();
        const t = document.createElement('div'); t.className = 'od-tip-d'; t.textContent = od.fDate(od.parse(r.date)) + (r.inCorso ? ' (in corso)' : ''); tip.append(t);
        [['Posizione', r.posizione], ['Strategia', od.fPct(r.retStrategia)], ['Mercato', od.fPct(r.retMercato)], ['Esito', r.esito]].forEach(([k, v]) => {
          const row = document.createElement('div'); row.className = 'od-tip-r';
          const a = document.createElement('span'); a.textContent = k; const b = document.createElement('b'); b.textContent = v;
          row.append(a, b); tip.append(row);
        });
        tip.hidden = false;
        const x = rows.indexOf(r) * (s + gap), tw = tip.offsetWidth;
        tip.style.left = Math.max(0, Math.min(W - tw, x - tw / 2)) + 'px'; tip.style.top = H + 4 + 'px';
      })
      .on('pointerleave', () => { tip.hidden = true; });
  });
})();

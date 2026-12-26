// ---------- One layout for every token: the Ondo card and the Ondo tab, kept in templates, cloned for each token ----------
// Runs before the other scripts, so their listeners and drawings find every clone.
(function () {
  // Order of the Home and of the tabs. Symbol, name, what it is, logo.
  const TOKENS = [
    ['BTC', 'Bitcoin', 'Riserva di valore · layer 1', 'assets/token/btc.png'],
    ['ETH', 'Ethereum', 'Smart contract · layer 1', 'assets/token/eth.png'],
    ['SOL', 'Solana', 'Layer 1 ad alte prestazioni', 'assets/token/sol.png'],
    ['ONDO', 'Ondo', 'Tokenizzazione di asset reali', 'assets/token/ondo.png'],
    ['XRP', 'XRP', 'Pagamenti internazionali · XRP Ledger', 'assets/token/xrp.png'],
    ['LINK', 'Chainlink', 'Oracoli e dati per gli smart contract', 'assets/token/link.png'],
    ['XLM', 'Stellar', 'Pagamenti e asset tokenizzati', 'assets/token/xlm.png'],
    ['AAVE', 'Aave', 'Prestiti DeFi', 'assets/token/aave.png'],
    ['AVAX', 'Avalanche', 'Smart contract · layer 1', 'assets/token/avax.png'],
    ['HYPE', 'Hyperliquid', 'Exchange decentralizzato di derivati', 'assets/token/hype.png'],
    ['NEAR', 'NEAR Protocol', 'Smart contract · layer 1', 'assets/token/near.png'],
    ['SUI', 'Sui', 'Smart contract · layer 1', 'assets/token/sui.png'],
    ['DOT', 'Polkadot', 'Rete di blockchain interoperabili', 'assets/token/dot.png'],
    ['ADA', 'Cardano', 'Smart contract · layer 1', 'assets/token/ada.png'],
    ['ALGO', 'Algorand', 'Smart contract · layer 1', 'assets/token/algo.png']];
  window.crTokens = TOKENS;
  const ONDO_LOGO = 'assets/token/ondo.png';

  // Rewrites a clone of an Ondo part for another token: marks, ids, links, logo and words.
  const adatta = (root, [s, name, desc, logo]) => {
    if (s === 'ONDO') return root;
    const low = s.toLowerCase();
    const txt = (v) => v.replace(/ONDO/g, s).replace(/Ondo/g, name);
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) if (/ONDO|Ondo/.test(n.nodeValue)) n.nodeValue = txt(n.nodeValue);
    [root, ...root.querySelectorAll('*')].filter((el) => el.nodeType === 1).forEach((el) => {
      if (el.id && el.id.startsWith('ondo-')) el.id = low + '-' + el.id.slice(5);
      else if (el.id === 'card-ondo') el.id = 'card-' + low;
      const w = el.getAttribute('data-where'); if (w && w.includes('symbol=ONDO')) el.setAttribute('data-where', w.replace('symbol=ONDO', 'symbol=' + s));
      if (el.getAttribute('data-sym') === 'ONDO') el.setAttribute('data-sym', s);
      if (el.getAttribute('data-go') === 'ondo') el.setAttribute('data-go', low);
      ['aria-label', 'alt', 'title'].forEach((a) => { const v = el.getAttribute(a); if (v && /ONDO|Ondo/.test(v)) el.setAttribute(a, txt(v)); });
      if (el.tagName === 'IMG' && (el.getAttribute('src') || '').includes(ONDO_LOGO)) { el.setAttribute('src', logo); el.classList.add('fill'); }
    });
    // Ondo-only: token unlocks. Elsewhere the card shows the distance from the high, the tab drops the unlock card.
    root.querySelectorAll('[data-draw="h-sblocco"]').forEach((b) => {
      const p = b.parentElement; p.firstChild.nodeValue = 'Dal massimo';
      b.setAttribute('data-draw', 'h-max'); b.setAttribute('data-source', 'kpi'); b.setAttribute('data-field', 'distMax');
    });
    const sb = root.querySelector('#' + low + '-kpi-sblocco'); if (sb) sb.remove();
    return root;
  };

  // Home: one card per token, in order, where the old cards were.
  const tCard = document.getElementById('tpl-carte'), slot = document.getElementById('carte-token');
  const card = tCard && tCard.content.querySelector('#card-ondo');
  if (card && slot) {
    TOKENS.forEach((t) => {
      const c = adatta(card.cloneNode(true), t);
      const p = c.querySelector('.cl-token-head p'); if (p) p.textContent = `${t[0]} / USDT · ${t[2]}`;
      slot.before(c);
    });
  }

  // Tabs: the Ondo tab for every token.
  const tTab = document.getElementById('tpl-scheda');
  if (tTab) {
    TOKENS.forEach((t) => {
      const sec = document.getElementById(t[0].toLowerCase());
      if (!sec || sec.querySelector('.od')) return;
      sec.append(adatta(tTab.content.cloneNode(true), t));
    });
  }
})();

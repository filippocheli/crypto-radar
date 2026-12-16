# Crypto Radar

Analisi tecnica, segnali RSI e market pulse per 15 token (BTC, ETH, SOL, ONDO, XRP, LINK, XLM, AAVE, AVAX, HYPE, NEAR, SUI, DOT, ADA, ALGO).

> Crypto Radar offre informazioni, non consulenza finanziaria: sintesi di dati pubblici di prezzo e notizie, non un invito a comprare o vendere.

## Come è fatto

- `site/` è il sito statico pubblicato su GitHub Pages.
  - `index.html`, `*.js`, `*.css`: la dashboard (pagina Accedi, home a mosaico, una scheda per token).
  - `runtime/dash.js`: il piccolo motore che carica i dati, esegue i calcoli e disegna i grafici.
  - `data/prezzi.csv`: candele giornaliere spot Binance contro USDT dal 1° gennaio 2024.
  - `data/eventi.csv`: eventi e notizie (per ora solo ONDO).
  - `vendor/d3.min.js`: la libreria dei grafici.
- `scripts/update_prices.py` scarica da [data.binance.vision](https://data.binance.vision) le candele che mancano.
- `tokens.json` è l'elenco dei token di cui scaricare i prezzi.
- `.github/workflows/pages.yml` ogni notte aggiorna i prezzi, salva il CSV nel repository e ripubblica il sito sul ramo `gh-pages` (GitHub Pages: Source "Deploy from a branch", ramo `gh-pages`, cartella `/`).

Nel browser, la pagina prova anche a leggere le candele più recenti dall'API pubblica di Binance
(`data-api.binance.vision`) per mostrare il prezzo di adesso; se non risponde, usa solo il file storico.

## Provarlo in locale

```bash
cd site && python3 -m http.server 8000
```

Poi apri http://localhost:8000.

## Aggiornare i prezzi a mano

```bash
python3 scripts/update_prices.py
```

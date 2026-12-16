#!/usr/bin/env python3
"""Aggiorna site/data/prezzi.csv con le candele giornaliere spot Binance (contro USDT).

Legge i token da tokens.json, scarica da data.binance.vision i file mensili e
giornalieri che mancano dopo l'ultima data già presente per ogni token e riscrive
il CSV ordinato (symbol, date, open, high, low, close, volume_usdt).

Uso: python3 scripts/update_prices.py            # aggiornamento incrementale
     python3 scripts/update_prices.py --full     # riscarica tutto dal 2024-01-01
"""
import argparse, csv, io, json, os, sys, urllib.request, zipfile
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CSV_PATH = os.path.join(ROOT, "site", "data", "prezzi.csv")
TOKENS_PATH = os.path.join(ROOT, "tokens.json")
BASE = "https://data.binance.vision/data/spot"
START = date(2024, 1, 1)
FIELDS = ["symbol", "date", "open", "high", "low", "close", "volume_usdt"]


def get(url):
    try:
        with urllib.request.urlopen(url, timeout=40) as r:
            return r.read()
    except Exception:
        return None


def parse(blob):
    out = []
    with zipfile.ZipFile(io.BytesIO(blob)) as z:
        for name in z.namelist():
            for r in csv.reader(io.TextIOWrapper(z.open(name))):
                if not r or not r[0].isdigit():
                    continue
                ts = int(r[0])
                ts = ts // 1000 if ts > 1e14 else ts  # dal 2025 Binance usa i microsecondi
                d = datetime.fromtimestamp(ts / 1000, timezone.utc).date()
                out.append((d, r[1], r[2], r[3], r[4], r[7]))
    return out


def num(s):
    v = float(s)
    return f"{v:.10g}"


def urls_for(pair, since, today):
    """File mensili per i mesi interi dopo `since`, giornalieri per il mese in corso."""
    urls = []
    m = date(since.year, since.month, 1)
    this_month = date(today.year, today.month, 1)
    while m < this_month:
        urls.append(f"{BASE}/monthly/klines/{pair}/1d/{pair}-1d-{m:%Y-%m}.zip")
        m = date(m.year + (m.month == 12), m.month % 12 + 1, 1)
    # Il file mensile del mese appena chiuso può non essere ancora pubblicato:
    # i giornalieri degli ultimi 40 giorni coprono il buco.
    d = max(since, today - timedelta(days=40))
    while d < today:
        urls.append(f"{BASE}/daily/klines/{pair}/1d/{pair}-1d-{d}.zip")
        d += timedelta(days=1)
    return urls


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--full", action="store_true")
    a = ap.parse_args()
    tokens = json.load(open(TOKENS_PATH))["tokens"]
    today = datetime.now(timezone.utc).date()

    rows = {}
    if os.path.exists(CSV_PATH) and not a.full:
        for r in csv.DictReader(open(CSV_PATH)):
            rows[(r["symbol"], r["date"])] = r

    jobs = []
    for t in tokens:
        sym = t["symbol"]
        pair = t.get("pair", sym + "USDT")
        have = [d for (s, d) in rows if s == sym]
        since = (date.fromisoformat(max(have)) + timedelta(days=1)) if have else START
        if since >= today:
            continue
        jobs += [(sym, u) for u in urls_for(pair, since, today)]

    print(f"{len(jobs)} file da scaricare")
    with ThreadPoolExecutor(16) as ex:
        blobs = list(ex.map(lambda j: (j[0], get(j[1])), jobs))

    added = 0
    for sym, blob in blobs:
        if not blob:
            continue
        for d, o, h, l, c, v in parse(blob):
            if d < START or d >= today:  # solo candele chiuse
                continue
            key = (sym, str(d))
            if key not in rows:
                added += 1
            rows[key] = dict(symbol=sym, date=str(d), open=num(o), high=num(h), low=num(l), close=num(c), volume_usdt=num(v))

    os.makedirs(os.path.dirname(CSV_PATH), exist_ok=True)
    with open(CSV_PATH, "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=FIELDS, lineterminator="\n")
        w.writeheader()
        for k in sorted(rows):
            w.writerow({x: rows[k][x] for x in FIELDS})

    last = {}
    for (s, d) in rows:
        last[s] = max(last.get(s, ""), d)
    print(f"{added} candele nuove, {len(rows)} in tutto")
    for t in tokens:
        print(f"  {t['symbol']:5} ultima candela {last.get(t['symbol'], '—')}")
    missing = [t["symbol"] for t in tokens if t["symbol"] not in last]
    if missing:
        print("Nessun dato per:", ", ".join(missing), file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()

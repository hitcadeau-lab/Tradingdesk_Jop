// Weekvoorbereiding (zondag): grote ranges als leidraad, wat er komende week aankomt,
// triggers op de grote moves, 1H en 15m, en je weekdoelen. Per week bewaard in "td.weeks".
// Daarnaast de bewaking van de triggers: raakt de koers een level, dan volgt een melding.
(function (TD) {
  const S = TD.store;
  const KEY = "td.weeks";
  const listeners = new Set();
  let timer = null;
  let running = false;

  // ---------- Weken ----------
  const pad = (n) => String(n).padStart(2, "0");
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  function mondayOf(d) {
    const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
    return x;
  }
  // ISO-weeknummer van de week die op deze maandag begint.
  function isoWeek(monday) {
    // De donderdag van de week bepaalt het jaar; weeknummer = (dag van het jaar van die donderdag − 1) / 7 + 1.
    const t = Date.UTC(monday.getFullYear(), monday.getMonth(), monday.getDate() + 3);
    const y = new Date(t).getUTCFullYear();
    const day = Math.round((t - Date.UTC(y, 0, 1)) / 86400000) + 1;
    return { year: y, week: Math.floor((day - 1) / 7) + 1 };
  }
  function keyOf(monday) {
    const { year, week } = isoWeek(monday);
    return `${year}-W${pad(week)}`;
  }
  // De week die je nu voorbereidt: op zondag de komende week, anders de lopende week.
  function planMonday(now = new Date()) {
    const m = mondayOf(now);
    if (now.getDay() === 0) m.setDate(m.getDate() + 7);
    return m;
  }
  const currentKey = (now = new Date()) => keyOf(mondayOf(now));
  const planKey = (now = new Date()) => keyOf(planMonday(now));
  function mondayOfKey(key) {
    const [y, w] = key.split("-W").map(Number);
    const jan4 = new Date(y, 0, 4);
    const m = mondayOf(jan4);
    m.setDate(m.getDate() + (w - 1) * 7);
    return m;
  }
  function shiftKey(key, weeks) {
    const m = mondayOfKey(key);
    m.setDate(m.getDate() + weeks * 7);
    return keyOf(m);
  }
  function label(key) {
    const m = mondayOfKey(key);
    const sun = new Date(m);
    sun.setDate(sun.getDate() + 6);
    const f = (d, withMonth) => d.toLocaleDateString("nl-NL", withMonth ? { day: "numeric", month: "short" } : { day: "numeric" });
    const same = m.getMonth() === sun.getMonth();
    return `Week ${Number(key.split("-W")[1])} · ${f(m, !same)} – ${f(sun, true)}`;
  }
  function range(key) {
    const m = mondayOfKey(key);
    const end = new Date(m);
    end.setDate(end.getDate() + 7);
    return { from: m.getTime(), to: end.getTime() };
  }

  // ---------- Opslag ----------
  function allWeeks() {
    const w = S._load(KEY, {});
    return w && typeof w === "object" ? w : {};
  }
  function get(key) {
    return allWeeks()[key] || null;
  }
  const DEFAULT_RULES = { aplus: true, news: true, twoHours: true, stopAfter2: true, noMid: true };
  function blank(key) {
    const st = S.getSettings();
    const prev = get(shiftKey(key, -1));
    return {
      key,
      start: ymd(mondayOfKey(key)),
      createdAt: Date.now(),
      updatedAt: Date.now(),
      status: "concept",
      pairs: (prev && prev.pairs && prev.pairs.length ? prev.pairs.map((p) => ({ ...p, h1: null, m15: null, note: "", alerts: {} })) : defaultPairs()),
      events: [],
      eventsFetchedAt: null,
      triggers: [],
      goals: prev && prev.goals ? { ...prev.goals, focus: "", text: "" } : { maxTrades: 5, riskPct: st.defaultRisk || 1, maxLossR: 3, hoursPerDay: 2, rules: { ...DEFAULT_RULES }, focus: "", text: "" },
      review: null,
    };
  }
  function defaultPairs() {
    const wl = S.getWatchlist().filter((w) => w.market !== "stock").slice(0, 3);
    return wl.map((w) => ({ symbol: w.symbol, htf: null, h1: null, m15: null, bias: "", note: "" }));
  }
  function ensure(key) {
    return get(key) || blank(key);
  }
  function save(week) {
    const all = allWeeks();
    week.updatedAt = Date.now();
    all[week.key] = week;
    S._save(KEY, all);
    emit();
    return week;
  }
  function remove(key) {
    const all = allWeeks();
    delete all[key];
    S._save(KEY, all);
    emit();
  }
  function onChange(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }
  function emit() {
    listeners.forEach((fn) => {
      try {
        fn();
      } catch {
        /* luisteraar faalt: negeren */
      }
    });
  }

  // ---------- Ranges zoeken ----------
  const mid = (r) => (r ? (r.high + r.low) / 2 : null);
  // Zijwaartse blokken op de dagchart, zoals een trader ze tekent: periodes van minstens
  // `minLen` candles waarin de closes binnen een band van `m` × de gewone dagbeweging (ATR)
  // blijven. De randen liggen op de uiterste closes (de wicks erbuiten zijn deviaties).
  function boxes(candles, { m = 4.5, minLen = 15 } = {}) {
    const n = candles.length;
    if (n < minLen + 15) return [];
    const trs = [];
    for (let i = 1; i < n; i++) {
      const c = candles[i], p = candles[i - 1];
      trs.push(Math.max(c.high - c.low, Math.abs(c.high - p.close), Math.abs(c.low - p.close)));
    }
    const recent = trs.slice(-120).sort((a, b) => a - b);
    const A = recent[Math.floor(recent.length / 2)];
    const out = [];
    let s = 0;
    while (s < n - minLen) {
      let lo = Infinity, hi = -Infinity, e = s;
      while (e < n) {
        const L = Math.min(lo, candles[e].close), H = Math.max(hi, candles[e].close);
        if (H - L > m * A) break;
        lo = L;
        hi = H;
        e++;
      }
      if (e - s >= minLen && hi > lo) {
        out.push({ low: lo, high: hi, from: candles[s].time, to: candles[e - 1].time, bars: e - s });
        s = e;
      } else s++;
    }
    return out;
  }

  // Grote range (dag- of weekcandles). Voorkeur: het langste zijwaartse blok waar de koers
  // nu in zit (de "oude range" die weer leidend is). Anders de range van de range-engine,
  // en anders de uitersten van de laatste weken.
  function bigRange(candles, tf, weeksBack = 8) {
    const last = candles[candles.length - 1].close;
    const inBox = boxes(candles)
      .filter((b) => last >= b.low - 0.1 * (b.high - b.low) && last <= b.high + 0.1 * (b.high - b.low))
      .sort((a, b) => b.bars - a.bars || b.to - a.to)[0];
    if (inBox) return { tf, high: inBox.high, low: inBox.low, from: inBox.from, source: `zijwaarts blok van ${inBox.bars} dagen` };
    let ranges = [];
    try {
      ranges = TD.rangeEngine.findRanges(candles, { minDevelopBars: tf === "1w" ? 4 : 8 });
    } catch {
      ranges = [];
    }
    const inside = ranges.find((r) => last >= r.low - 0.1 * r.height && last <= r.high + 0.1 * r.height);
    if (inside) return { tf, high: inside.high, low: inside.low, from: inside.startTime, source: "engine", kind: inside.kind };
    const n = tf === "1w" ? weeksBack : weeksBack * 7;
    const sl = candles.slice(-n);
    return { tf, high: Math.max(...sl.map((c) => c.high)), low: Math.min(...sl.map((c) => c.low)), from: sl[0].time, source: `laatste ${weeksBack} weken` };
  }
  // Range op 1H of 15m: de range van de engine, anders de range waar de koers nu in zit.
  function smallRange(candles, tf) {
    const last = candles[candles.length - 1].close;
    try {
      const a = TD.rangeEngine.analyze(candles);
      if (a.range) return { tf, high: a.range.high, low: a.range.low, from: a.range.startTime, source: "engine" };
      const r = TD.rangeEngine.findRanges(candles).find((x) => last >= x.low - 0.15 * x.height && last <= x.high + 0.15 * x.height);
      if (r) return { tf, high: r.high, low: r.low, from: r.startTime, source: "engine" };
    } catch {
      /* geen range */
    }
    return null;
  }
  // Andere ranges op de dagchart (oude ranges werken later als support/resistance).
  // Meest relevant eerst: de range waar de koers in zit, daarna de dichtstbijzijnde.
  function candidates(candles, max = 4) {
    const last = candles[candles.length - 1].close;
    let ranges = [];
    try {
      ranges = TD.rangeEngine.findRanges(candles, { minDevelopBars: 8 });
    } catch {
      return [];
    }
    const out = [];
    const add = (r) => {
      // Bijna dezelfde range (randen binnen 3%) maar één keer tonen.
      if (out.some((x) => Math.abs(x.high - r.high) / r.high < 0.03 && Math.abs(x.low - r.low) / r.low < 0.03)) return;
      const h = r.high - r.low;
      const dist = last > r.high ? (last - r.high) / h : last < r.low ? (r.low - last) / h : 0;
      if (dist > 1.5) return;
      out.push({ ...r, dist });
    };
    // Zijwaartse blokken (de ranges zoals je ze zelf tekent), daarna die van de range-engine.
    for (const b of boxes(candles)) add({ tf: "1d", high: b.high, low: b.low, from: b.from, source: `zijwaarts blok van ${b.bars} dagen` });
    for (const r of ranges) add({ tf: "1d", high: r.high, low: r.low, from: r.startTime, source: "engine", kind: r.kind });
    return out.sort((a, b) => a.dist - b.dist || b.from - a.from).slice(0, max);
  }

  // De laatste grote beweging (dump of pomp) op de dagchart, met fib-niveaus van de terugval.
  // Na een grote dump blijft de trend omlaag zolang de koers niet boven 0,382 terug is
  // (en andersom na een grote pomp). Een sprinter heeft eerst rust nodig.
  const FIBS = [0.236, 0.382, 0.5, 0.618, 0.65];
  function impulse(candles, lookback = 90, minMove = 0.15) {
    const w = candles.slice(-lookback);
    if (w.length < 20) return null;
    let hi = 0, lo = 0;
    w.forEach((c, i) => {
      if (c.high > w[hi].high) hi = i;
      if (c.low < w[lo].low) lo = i;
    });
    const H = w[hi].high, L = w[lo].low;
    const dump = hi < lo; // eerst de top, daarna de bodem
    const move = dump ? (L - H) / H : (H - L) / L;
    if (Math.abs(move) < minMove) return null;
    const last = candles[candles.length - 1].close;
    const lvl = (f) => (dump ? L + f * (H - L) : H - f * (H - L));
    const levels = FIBS.map((f) => ({ f, price: lvl(f) }));
    const key = lvl(0.382);
    const recovered = dump ? last > key : last < key;
    const barsSince = w.length - 1 - (dump ? lo : hi);
    return { dump, from: dump ? H : L, to: dump ? L : H, fromTime: w[dump ? hi : lo].time, toTime: w[dump ? lo : hi].time, move, levels, key, recovered, barsSince };
  }

  // Range-analyse zoals in Range Trading 101: hoeveel tijd zit de koers aan welke kant
  // (bijv. 85/15), hoeveel deviaties (close buiten, daarna terug binnen) en swing failures
  // (alleen een wick buiten) per rand, en hoe snel gaat de koers van rand naar rand?
  function rangeStats(candles, r) {
    if (!r || !(r.high > r.low)) return null;
    const h = r.high - r.low, m = (r.high + r.low) / 2;
    const w = candles.filter((c) => !r.from || c.time >= r.from);
    if (w.length < 10) return null;
    // Verdeling: alleen de closes binnen de range (tijd ver buiten de range telt niet mee).
    const inside = w.filter((c) => c.close >= r.low && c.close <= r.high);
    if (inside.length < 8) return null;
    const lower = inside.filter((c) => c.close < m).length / inside.length;
    const edge = { high: { dev: 0, sfp: 0, bigSfp: 0 }, low: { dev: 0, sfp: 0, bigSfp: 0 } };
    for (let i = 0; i < w.length; i++) {
      const c = w[i];
      for (const side of ["high", "low"]) {
        const up = side === "high";
        const outClose = up ? c.close > r.high : c.close < r.low;
        const outWick = up ? c.high > r.high : c.low < r.low;
        const prevOut = i > 0 && (up ? w[i - 1].close > r.high : w[i - 1].close < r.low);
        if (outClose && !prevOut) {
          // Deviatie: binnen 5 candles weer een close binnen de range.
          const back = w.slice(i + 1, i + 6).some((x) => x.close <= r.high && x.close >= r.low);
          if (back) edge[side].dev++;
        } else if (!outClose && outWick) {
          edge[side].sfp++;
          const depth = (up ? c.high - r.high : r.low - c.low) / h;
          if (depth > 0.15) edge[side].bigSfp++; // grote wick: die rand wordt lastig tradebaar
        }
      }
    }
    // Snelheid: gemiddeld aantal candles van de ene rand (buitenste 20%) naar de andere.
    const zone = (c) => (c.close >= r.high - 0.2 * h ? "H" : c.close <= r.low + 0.2 * h ? "L" : null);
    let last = null, lastI = 0;
    const legs = [];
    w.forEach((c, i) => {
      const z = zone(c);
      if (!z) return;
      if (last && z !== last) legs.push(i - lastI);
      if (z !== last) {
        last = z;
        lastI = i;
      } else lastI = i;
    });
    const avgLeg = legs.length ? legs.reduce((a, b) => a + b, 0) / legs.length : null;
    return { bars: inside.length, lower, upper: 1 - lower, edge, legs: legs.length, avgLeg };
  }

  // Macro-context: S&P 500-futures en de dollar-index (via Yahoo; Mac-app en preview).
  const MACRO = [
    { symbol: "ES=F", name: "S&P 500 (futures)", note: "Crypto en AI-aandelen bewegen vaak mee met de S&P." },
    { symbol: "DX-Y.NYB", name: "Dollar-index (DXY)", note: "Een sterke dollar drukt vaak op crypto en aandelen." },
  ];
  async function macro() {
    const out = [];
    for (const m of MACRO) {
      try {
        const c = await TD.marketData.candles(m.symbol, "1d", 120);
        const last = c[c.length - 1].close, wk = c[Math.max(0, c.length - 6)].close;
        out.push({ ...m, last, week: (last - wk) / wk, impulse: impulse(c, 90, 0.06) });
      } catch (e) {
        out.push({ ...m, error: String(e.message || e) });
      }
    }
    return out;
  }

  async function detect(symbol) {
    const D = TD.marketData;
    const out = { symbol, at: Date.now() };
    const [d1, h1, m15] = await Promise.allSettled([D.candles(symbol, "1d", 300, { fresh: true }), D.candles(symbol, "1h", 300, { fresh: true }), D.candles(symbol, "15m", 300, { fresh: true })]);
    if (d1.status === "fulfilled" && d1.value.length > 40) {
      out.htf = bigRange(d1.value, "1d");
      out.options = candidates(d1.value);
      out.impulse = impulse(d1.value);
      out.last = d1.value[d1.value.length - 1].close;
    } else out.error = d1.reason ? String(d1.reason.message || d1.reason) : "Geen dagcandles.";
    if (h1.status === "fulfilled" && h1.value.length > 40) {
      out.h1 = smallRange(h1.value, "1h");
      out.last = h1.value[h1.value.length - 1].close;
    }
    if (m15.status === "fulfilled" && m15.value.length > 40) {
      out.m15 = smallRange(m15.value, "15m");
      out.last = m15.value[m15.value.length - 1].close;
    }
    return out;
  }

  // Waar zit de koers in de grote range, en wat betekent dat voor de week?
  function position(htf, last) {
    if (!htf || !(htf.high > htf.low) || last === null || last === undefined) return null;
    const p = (last - htf.low) / (htf.high - htf.low);
    let zone, advice;
    if (p > 1.02) {
      zone = "boven de range";
      advice = "Boven de range high. Sluit hij terug binnen (deviatie + reclaim), dan short richting de mid. Blijft hij erboven met acceptatie en een retest, dan is het een breakout.";
    } else if (p < -0.02) {
      zone = "onder de range";
      advice = "Onder de range low. Sluit hij terug binnen (deviatie + reclaim), dan long richting de mid. Blijft hij eronder met acceptatie en een retest, dan is het een breakdown.";
    } else if (p >= 0.8) {
      zone = "bij de range high";
      advice = "Dicht bij de high: wacht op een deviatie boven de high en een reclaim voor een short, of op acceptatie erboven voor een breakout. Geen longs hier.";
    } else if (p <= 0.2) {
      zone = "bij de range low";
      advice = "Dicht bij de low: wacht op een deviatie onder de low en een reclaim voor een long, of op acceptatie eronder voor een breakdown. Geen shorts hier.";
    } else if (p > 0.4 && p < 0.6) {
      zone = "rond de mid";
      advice = "Midden in de range: geen edge. Laat de koers eerst naar een rand komen en zet je triggers daar.";
    } else if (p >= 0.6) {
      zone = "bovenste helft";
      advice = "In de bovenste helft, op weg naar de high. Geduld: de beste trades liggen aan de rand.";
    } else {
      zone = "onderste helft";
      advice = "In de onderste helft, op weg naar de low. Geduld: de beste trades liggen aan de rand.";
    }
    return { pct: p, zone, advice };
  }

  // Voorgestelde triggers uit de ranges van een pair.
  // Elk level is een zone: de koers hoeft de exacte prijs niet te raken (wicks schieten er
  // vaak net voor of net doorheen). Zone = een deel van de hoogte van die range.
  const ZONE = { htf: 0.05, "1h": 0.04, "15m": 0.04, fib: 0.02 };
  const EDGE_IN = 0.2; // de rode zone loopt 20% van de range-hoogte de range in
  const zoneOf = (t) => [t.zoneLo ?? t.price - (+t.zone || 0), t.zoneHi ?? t.price + (+t.zone || 0)];
  const inZone = (t, p) => {
    const [lo, hi] = zoneOf(t);
    return p >= lo && p <= hi;
  };
  const heightOf = (r) => (r && r.high > r.low ? r.high - r.low : null);
  function suggestTriggers(pair) {
    const out = [];
    const add = (tf, kind, price, lbl, height, active) => {
      if (price === null || price === undefined || !isFinite(price)) return;
      const zone = height ? ZONE[tf] * height : 0;
      // Grote range: de zone loopt van 5% buiten de rand tot 20% de range in
      // (dat is ook "bij de range high/low" op de pagina). Anders symmetrisch.
      let zoneLo = +price - zone, zoneHi = +price + zone;
      if (tf === "htf" && height && kind === "high") zoneLo = +price - EDGE_IN * height;
      if (tf === "htf" && height && kind === "low") zoneHi = +price + EDGE_IN * height;
      out.push({ id: `${pair.symbol}|${tf}|${kind}`, symbol: pair.symbol, tf, kind, price: +price, zone, zoneLo, zoneHi, label: lbl, active, hitAt: null, armedAt: null });
    };
    const H = heightOf(pair.htf);
    if (pair.htf) {
      add("htf", "high", pair.htf.high, "Grote range high", H, false);
      add("htf", "mid", mid(pair.htf), "Grote range mid", H, false);
      add("htf", "low", pair.htf.low, "Grote range low", H, false);
    }
    if (pair.h1) {
      add("1h", "high", pair.h1.high, "1H range high", heightOf(pair.h1), false);
      add("1h", "low", pair.h1.low, "1H range low", heightOf(pair.h1), false);
    }
    if (pair.m15) {
      add("15m", "high", pair.m15.high, "15m range high", heightOf(pair.m15), false);
      add("15m", "low", pair.m15.low, "15m range low", heightOf(pair.m15), false);
    }
    // Fib 0,382 van de laatste grote beweging: daarboven (na een dump) is de downtrend voorbij.
    if (pair.impulse && pair.impulse.key) {
      const imp = pair.impulse;
      add("fib", "key", imp.key, `Fib 0,382 van de ${imp.dump ? "dump" : "pomp"} (trend-omslag)`, Math.abs(imp.from - imp.to), false);
    }
    return out;
  }
  // Triggers samenvoegen: bestaande (met hun aan/uit en geraakt) blijven, nieuwe komen erbij.
  function mergeTriggers(week, pair) {
    const fresh = suggestTriggers(pair);
    const keep = (week.triggers || []).filter((t) => t.symbol !== pair.symbol || t.custom);
    for (const t of fresh) {
      const old = (week.triggers || []).find((x) => x.id === t.id);
      if (old) {
        const moved = Math.abs(old.price - t.price) > 1e-9 || Math.abs((old.zone || 0) - t.zone) > 1e-9;
        keep.push({ ...t, active: old.active, armedAt: moved ? (old.active ? Date.now() : null) : old.armedAt, hitAt: moved ? null : old.hitAt, inside: moved ? false : old.inside, checkedAt: moved ? null : old.checkedAt });
      } else keep.push({ ...t, armedAt: t.active ? Date.now() : null });
    }
    week.triggers = keep;
  }

  // ---------- Economische kalender ----------
  // ForexFactory-weekfeed (zondag t/m zaterdag). Op zondag is dat dus de komende week.
  async function fetchEvents() {
    const d = await TD.net.json("https://nfs.faireconomy.media/ff_calendar_thisweek.json");
    if (!Array.isArray(d)) throw new Error("Onverwacht antwoord van de kalender.");
    return d
      .filter((e) => (e.impact === "High" || e.impact === "Medium") && (e.country === "USD" || e.country === "All"))
      .map((e) => ({ id: `ff|${e.title}|${e.date}`, title: e.title, country: e.country, date: e.date, impact: e.impact, forecast: e.forecast || "", previous: e.previous || "" }));
  }
  function mergeEvents(week, list) {
    const keep = new Map((week.events || []).map((e) => [e.id, e]));
    for (const e of list) keep.set(e.id, { ...e, note: (keep.get(e.id) || {}).note || "" });
    week.events = [...keep.values()].sort((a, b) => String(a.date).localeCompare(String(b.date)));
    week.eventsFetchedAt = Date.now();
  }

  // ---------- Resultaat van een week (uit je journal) ----------
  function tradesIn(key) {
    const { from, to } = range(key);
    return S.getTrades().filter((t) => {
      const at = new Date(t.entryDate || t.createdAt || 0).getTime();
      return at >= from && at < to && t.outcome !== "Cancelled";
    });
  }
  function results(key) {
    const list = tradesIn(key);
    const p = S.computePortfolio();
    const closed = list.filter((t) => t.status === "closed");
    const rs = closed.map((t) => p.rows.get(t.id)?.r).filter((v) => v !== null && v !== undefined && isFinite(v));
    const wins = closed.filter((t) => +t.pnl > 0).length;
    return {
      trades: list.length,
      open: list.length - closed.length,
      closed: closed.length,
      wins,
      losses: closed.length - wins,
      totalR: rs.reduce((x, v) => x + v, 0),
      pnl: closed.reduce((x, t) => x + (+t.pnl || 0), 0),
      followed: closed.filter((t) => t.followedPlan === "Yes").length,
      list,
    };
  }

  // ---------- Bewaking van de triggers ----------
  // Elke paar minuten: heeft een 15m-candle sinds het aanzetten het level geraakt?
  async function check() {
    if (running) return;
    running = true;
    try {
      const keys = [...new Set([currentKey(), planKey()])];
      for (const key of keys) {
        const week = get(key);
        if (!week) continue;
        const todo = (week.triggers || []).filter((t) => t.active && !t.hitAt);
        if (!todo.length) continue;
        const bySym = new Map();
        for (const t of todo) bySym.set(t.symbol, [...(bySym.get(t.symbol) || []), t]);
        let changed = false;
        for (const [sym, list] of bySym) {
          let candles;
          try {
            candles = await TD.marketData.candles(sym, "15m", 16, { fresh: true });
          } catch {
            continue;
          }
          for (const t of list) {
            // Alleen nieuwe candles sinds het aanzetten of de vorige controle.
            const since = Math.floor(Math.max(t.armedAt || 0, t.checkedAt || 0, 0) / 1000) || Math.floor((week.updatedAt || Date.now()) / 1000);
            const [lo, hi] = zoneOf(t);
            let hit = null;
            for (const c of candles) {
              if (c.time + 900 <= since) continue;
              const touches = c.low <= hi && c.high >= lo;
              // Zat de koers al in de zone toen je de alert aanzette? Dan pas melden als hij
              // de zone eerst verlaat en daarna opnieuw binnenkomt.
              if (t.inside) {
                if (!touches) t.inside = false;
                continue;
              }
              if (touches) {
                hit = c;
                break;
              }
            }
            const lastC = candles[candles.length - 1];
            if (lastC) t.checkedAt = Math.max(t.checkedAt || 0, (lastC.time + 900) * 1000 - 1);
            changed = true;
            if (!hit) continue;
            t.hitAt = hit.time * 1000;
            if (TD.inbox) TD.inbox.add(message(week, t, hit));
          }
        }
        if (changed) {
          const fresh = get(key) || week;
          fresh.triggers = (fresh.triggers || []).map((x) => week.triggers.find((y) => y.id === x.id) || x);
          save(fresh);
        }
      }
    } finally {
      running = false;
    }
  }
  function message(week, t, c) {
    const sym = TD.util.shortSym(t.symbol);
    const when = new Date(c.time * 1000).toLocaleString("nl-NL", { weekday: "short", hour: "2-digit", minute: "2-digit" });
    const what =
      t.tf === "fib"
        ? "De koers is terug bij de trendgrens van de laatste grote beweging. Sluit de dag erboven (na een dump), dan is de downtrend voorbij en wordt de range weer de leidraad."
        : t.tf === "htf"
        ? "Een level uit je grote range: kijk op de 1H en 15m of er een deviatie + reclaim of een breakout met acceptatie komt. Niet direct instappen."
        : t.tf === "1h"
          ? "Kijk op de 15m of er een deviatie + reclaim of een retest komt. Pas met een trigger instappen."
          : "15m-level geraakt: wacht op de close en de retest voordat je iets doet.";
    return {
      key: `level|${week.key}|${t.id}|${t.price}`,
      kind: "level",
      title: `${sym}: ${t.label} geraakt`,
      body: `${t.label} op ${TD.util.price(t.price)} · de koers komt in de zone ${TD.util.price(zoneOf(t)[0])} – ${TD.util.price(zoneOf(t)[1])} (candle van ${when}). ${what}`,
      link: "#/week",
      symbol: t.symbol,
    };
  }
  function start() {
    if (timer) return;
    const ms = Math.max(2, (TD.inbox && TD.inbox.getConfig().intervalMin) || 5) * 60000;
    timer = setInterval(check, ms);
    setTimeout(check, 8000);
  }

  TD.week = {
    KEY, DEFAULT_RULES,
    keyOf, currentKey, planKey, planMonday, mondayOfKey, shiftKey, label, range,
    allWeeks, get, ensure, save, remove, onChange,
    detect, bigRange, smallRange, candidates, boxes, rangeStats, impulse, macro, MACRO, position, suggestTriggers, mergeTriggers, mid, ZONE, EDGE_IN, zoneOf, inZone,
    fetchEvents, mergeEvents, tradesIn, results,
    check, start,
  };
})(window.TD);

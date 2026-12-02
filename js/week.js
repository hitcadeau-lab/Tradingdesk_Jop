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
      pairs: (prev && prev.pairs && prev.pairs.length ? prev.pairs.map((p) => ({ ...p, h1: null, m15: null, note: "" })) : defaultPairs()),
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
  // Grote range (dag- of weekcandles): de meest recente range waar de koers nu in zit.
  // Lukt dat niet, dan de uitersten van de laatste weken.
  function bigRange(candles, tf, weeksBack = 8) {
    const last = candles[candles.length - 1].close;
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
  async function detect(symbol) {
    const D = TD.marketData;
    const out = { symbol, at: Date.now() };
    const [d1, h1, m15] = await Promise.allSettled([D.candles(symbol, "1d", 300, { fresh: true }), D.candles(symbol, "1h", 300, { fresh: true }), D.candles(symbol, "15m", 300, { fresh: true })]);
    if (d1.status === "fulfilled" && d1.value.length > 40) {
      out.htf = bigRange(d1.value, "1d");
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
  function suggestTriggers(pair) {
    const out = [];
    const add = (tf, kind, price, lbl) => {
      if (price === null || price === undefined || !isFinite(price)) return;
      out.push({ id: `${pair.symbol}|${tf}|${kind}`, symbol: pair.symbol, tf, kind, price: +price, label: lbl, active: tf === "htf", hitAt: null, armedAt: null });
    };
    if (pair.htf) {
      add("htf", "high", pair.htf.high, "Grote range high");
      add("htf", "mid", mid(pair.htf), "Grote range mid");
      add("htf", "low", pair.htf.low, "Grote range low");
    }
    if (pair.h1) {
      add("1h", "high", pair.h1.high, "1H range high");
      add("1h", "low", pair.h1.low, "1H range low");
    }
    if (pair.m15) {
      add("15m", "high", pair.m15.high, "15m range high");
      add("15m", "low", pair.m15.low, "15m range low");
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
        const moved = Math.abs(old.price - t.price) > 1e-9;
        keep.push({ ...t, active: old.active, armedAt: moved ? (old.active ? Date.now() : null) : old.armedAt, hitAt: moved ? null : old.hitAt });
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
            const since = Math.floor((t.armedAt || week.updatedAt || Date.now()) / 1000);
            const hit = candles.find((c) => c.time + 900 > since && c.low <= t.price && c.high >= t.price);
            if (!hit) continue;
            t.hitAt = hit.time * 1000;
            changed = true;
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
      t.tf === "htf"
        ? "Een level uit je grote range: kijk op de 1H en 15m of er een deviatie + reclaim of een breakout met acceptatie komt. Niet direct instappen."
        : t.tf === "1h"
          ? "Kijk op de 15m of er een deviatie + reclaim of een retest komt. Pas met een trigger instappen."
          : "15m-level geraakt: wacht op de close en de retest voordat je iets doet.";
    return {
      key: `level|${week.key}|${t.id}|${t.price}`,
      kind: "level",
      title: `${sym}: ${t.label} geraakt`,
      body: `${t.label} op ${TD.util.price(t.price)} · candle van ${when}. ${what}`,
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
    detect, bigRange, smallRange, position, suggestTriggers, mergeTriggers, mid,
    fetchEvents, mergeEvents, tradesIn, results,
    check, start,
  };
})(window.TD);

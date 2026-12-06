// Week: de grote ranges op de dagchart, zoals Camille ze elke zondag bekijkt.
// Links één grote grafiek met de leidende range (Range High, Mid Range, Range Low), oude
// ranges in grijs en een rode zone bij de rand waar de koers nu zit. Rechts de watchlist.
// Per pair: je plan voor de week en alerts op de randen. Nieuws en weekdoelen zijn optioneel.
(function (TD) {
  const { esc, price, r, shortSym } = TD.util;
  const S = TD.store;
  const W = TD.week;
  const CTX = [{ symbol: "ES=F", name: "S&P 500", context: true }];
  const cache = new Map(); // symbol → { at, candles, auto, options, impulse, last, change, error }
  let selected = null;
  let tf = "1d";
  let viewKey = null;
  let cleanups = [];
  let moreOpen = false;

  const BIAS = [
    ["", "Nog geen plan"],
    ["low", "Long bij de range low"],
    ["high", "Short bij de range high"],
    ["both", "Beide randen"],
    ["breakout", "Breakout afwachten"],
    ["none", "Niets: midden in de range"],
  ];
  const isNum = (v) => v !== "" && v !== null && v !== undefined && isFinite(+v);
  const pctTxt = (v, d = 1) => `${v >= 0 ? "+" : ""}${(v * 100).toLocaleString("nl-NL", { maximumFractionDigits: d })}%`;

  function teardown() {
    cleanups.forEach((f) => {
      try {
        f();
      } catch {
        /* al weg */
      }
    });
    cleanups = [];
  }

  // ---------- Data ----------
  function list() {
    const wl = S.getWatchlist().map((w) => ({ symbol: w.symbol, name: shortSym(w.symbol), market: w.market }));
    return [...wl, ...CTX];
  }
  // Zo veel mogelijk dagcandles: crypto de hele Kraken-geschiedenis, aandelen de koers van
  // het echte aandeel (xStocks volgen dat 1-op-1, maar bestaan op Kraken pas kort).
  async function history(symbol, fresh) {
    const D = TD.marketData;
    const item = list().find((x) => x.symbol === symbol) || {};
    const und = TD.markets && TD.markets.underlying(symbol, item.market);
    if (und && D.stocksAvailable()) {
      try {
        const c = await D.candles(und, "1d", 2500, { fresh });
        if (c.length > 60) return { candles: c, source: `${und} (het aandeel zelf)` };
      } catch {
        /* dan de Kraken-koersen */
      }
    }
    return { candles: await D.candles(symbol, "1d", 2000, { fresh }), source: D.feedLabel(symbol) };
  }
  async function load(symbol, fresh = false) {
    const hit = cache.get(symbol);
    if (hit && !fresh && Date.now() - hit.at < 300000) return hit;
    let out;
    try {
      const { candles: c, source } = await history(symbol, fresh);
      if (c.length < 40) throw new Error(`Nog te weinig koersgeschiedenis (${c.length} dagen) om een grote range te tekenen.`);
      const last = c[c.length - 1].close;
      // Ranges zoeken in het recente deel (ongeveer het laatste jaar); tonen doen we alles.
      const recent = c.slice(-300);
      out = { at: Date.now(), candles: c, source, auto: W.bigRange(recent, "1d"), options: W.candidates(recent, 5), impulse: W.impulse(c), last, change: (last - c[c.length - 2].close) / c[c.length - 2].close };
    } catch (e) {
      out = { at: Date.now(), error: String(e.message || e) };
    }
    cache.set(symbol, out);
    return out;
  }
  const pairOf = (week, symbol) => week.pairs.find((p) => p.symbol === symbol) || null;
  // De leidende range: wat je zelf koos, anders wat de app vond.
  function leading(week, symbol) {
    const p = pairOf(week, symbol);
    if (p && p.htf && p.htf.high > p.htf.low) return p.htf;
    const d = cache.get(symbol);
    return d && d.auto ? d.auto : null;
  }
  // Pair in het weekplan zetten (nodig voor plan, focus en alerts).
  function ensurePair(week, symbol) {
    let p = pairOf(week, symbol);
    if (!p) {
      const d = cache.get(symbol) || {};
      p = { symbol, htf: d.auto ? { ...d.auto } : null, h1: null, m15: null, bias: "", note: "", alerts: {} };
      week.pairs.push(p);
    }
    const d = cache.get(symbol);
    if (d && !d.error) {
      p.last = d.last;
      p.impulse = d.impulse;
      if (!p.htf && d.auto) p.htf = { ...d.auto };
    }
    return p;
  }
  // Alerts: alleen de randen die je zelf aanzet.
  function syncTriggers(week, p) {
    W.mergeTriggers(week, p);
    const on = p.alerts || {};
    for (const t of week.triggers || []) {
      if (t.symbol !== p.symbol) continue;
      const want = t.tf === "htf" ? !!on[t.kind] : t.tf === "fib" ? !!on.fib : false;
      if (want && !t.active) Object.assign(t, { armedAt: Date.now(), hitAt: null, checkedAt: null, inside: isNum(p.last) && W.inZone(t, +p.last) });
      t.active = want;
    }
  }

  // ---------- Pagina ----------
  function render(root) {
    teardown();
    viewKey = W.planKey(); // altijd de week waar je nu mee bezig bent (op zondag: de komende week)
    const week = W.ensure(viewKey);
    const items = list();
    if (!selected || !items.some((x) => x.symbol === selected)) selected = (week.pairs.find((p) => p.focus) || items[0] || {}).symbol;
    const res = W.results(W.currentKey());
    const cur = W.get(W.currentKey());
    const g = (cur && cur.goals && cur.goals.saved && cur.goals) || {};
    const stop = cur && g.maxLossR && res.totalR <= -g.maxLossR;
    const full = cur && g.maxTrades && res.trades >= g.maxTrades;

    root.innerHTML = `
      <div class="page-head">
        <div>
          <h1>Grote ranges</h1>
          <p class="muted small">De dagchart als leidraad voor de week: waar zit de koers in zijn grote range, en bij welke rand wil je deze week iets doen?</p>
        </div>
      </div>
      ${stop ? `<div class="review-lesson neg wk-banner"><strong>Weekverlies bereikt (${r(res.totalR)}).</strong> Je doel was max. ${g.maxLossR}R. Stop met traden tot zondag.</div>` : full ? `<div class="review-lesson warn wk-banner"><strong>Je ${g.maxTrades} trades voor deze week zijn op.</strong> Geen nieuwe trades meer.</div>` : ""}

      <div class="wk-board">
        <section class="panel wk-main">
          <div class="row gap between wk-chart-head">
            <div id="wk-title"></div>
            <div class="row gap">
              <div class="seg">${[["1d", "D"], ["1w", "W"]].map(([k, l]) => `<button class="btn small ${tf === k ? "active" : ""}" data-tf="${k}">${l}</button>`).join("")}</div>
              <button class="btn small" id="wk-refresh" title="Koersen opnieuw ophalen">↻</button>
            </div>
          </div>
          <div class="wk-bigchart" id="wk-chart"><p class="muted pad">Grafiek laden…</p></div>
          <div id="wk-info"></div>
        </section>
        <aside class="panel wk-side">
          <div class="wk-side-head"><strong>Watchlist</strong><span class="muted small">dagrange</span></div>
          <div id="wk-list">${items.map((x) => rowHTML(week, x)).join("")}</div>
          <p class="muted small wk-side-foot">★ = focus deze week · 🔔 = alert aan</p>
        </aside>
      </div>

      <details class="panel wk-more" ${moreOpen ? "open" : ""}>
        <summary>Nieuws en weekdoelen <span class="muted small">(optioneel)</span></summary>
        ${moreHTML(week)}
      </details>`;

    bind(root);
    paint(root);
    // De hele watchlist op de achtergrond laden, zodat je meteen ziet waar elk pair zit.
    (async () => {
      for (const x of items) {
        await load(x.symbol);
        const el = root.querySelector(`[data-sym="${CSS.escape(x.symbol)}"]`);
        if (el && el.isConnected) el.outerHTML = rowHTML(W.ensure(viewKey), x);
        bindRows(root);
      }
    })();
  }

  function rowHTML(week, x) {
    const d = cache.get(x.symbol);
    const p = pairOf(week, x.symbol);
    const rg = leading(week, x.symbol);
    const pos = d && !d.error && rg ? W.position(rg, d.last) : null;
    const zoneCls = !pos ? "" : /bij de range low|onder/.test(pos.zone) ? "pos" : /bij de range high|boven/.test(pos.zone) ? "neg" : "muted";
    const alerts = p && p.alerts && Object.values(p.alerts).some(Boolean);
    return `<button class="wk-row ${x.symbol === selected ? "active" : ""} ${x.context ? "ctx" : ""}" data-sym="${esc(x.symbol)}">
      <span class="wk-row-name">${p && p.focus ? "★ " : ""}${esc(x.name)}${alerts ? " 🔔" : ""}</span>
      <span class="wk-row-price">${d && !d.error ? price(d.last) : d && d.error ? "—" : "…"}${d && !d.error ? ` <em class="${d.change >= 0 ? "pos" : "neg"}">${pctTxt(d.change)}</em>` : ""}</span>
      <span class="wk-row-pos ${zoneCls}">${pos ? esc(pos.zone) : x.context ? "context" : ""}</span>
    </button>`;
  }

  // Grafiek en info van het gekozen pair.
  async function paint(root) {
    const sym = selected;
    const d = await load(sym);
    if (sym !== selected || !root.isConnected) return;
    const week = W.ensure(viewKey);
    const item = list().find((x) => x.symbol === sym) || { name: shortSym(sym) };
    const el = root.querySelector("#wk-chart");
    if (d.error) {
      el.innerHTML = `<p class="muted pad">${esc(d.error)}${item.context ? " (de S&P 500 werkt in de Mac-app en de preview)" : ""}</p>`;
      root.querySelector("#wk-title").innerHTML = `<h3>${esc(item.name)}</h3>`;
      root.querySelector("#wk-info").innerHTML = "";
      return;
    }
    const rg = leading(week, sym);
    const from = new Date(d.candles[0].time * 1000).toLocaleDateString("nl-NL", { month: "short", year: "numeric" });
    root.querySelector("#wk-title").innerHTML = `<h3>${esc(item.name)} <span class="muted small">${price(d.last)} <em class="${d.change >= 0 ? "pos" : "neg"}">${pctTxt(d.change)}</em></span></h3><span class="muted small">${esc(d.source || "")} · vanaf ${esc(from)} · scroll of sleep om in te zoomen</span>`;
    root.querySelector("#wk-info").innerHTML = infoHTML(week, sym, item, d, rg);
    bindInfo(root);
    drawChart(el, d, rg, week);
  }

  function infoHTML(week, sym, item, d, rg) {
    const p = pairOf(week, sym);
    const pos = rg ? W.position(rg, d.last) : null;
    const imp = d.impulse;
    const on = (p && p.alerts) || {};
    const isCur = (o) => rg && Math.abs(o.high - rg.high) < 1e-9 && Math.abs(o.low - rg.low) < 1e-9;
    const impTxt = imp
      ? `${imp.dump ? "Dump" : "Pomp"} van ${pctTxt(imp.move, 0)} (${imp.barsSince} dagen geleden). ${
          imp.dump ? (imp.recovered ? "Boven fib 0,382: de downtrend is gebroken." : `Nog onder fib 0,382 (${price(imp.key)}): downtrend. Niet FOMO'en, wacht op een reclaim.`) : imp.recovered ? "Onder fib 0,382: de uptrend is gebroken." : `Nog boven fib 0,382 (${price(imp.key)}): uptrend.`
        }`
      : "";
    return `
      ${rg ? `<div class="wk-levels"><span><b class="lv-h">Range High</b> ${price(rg.high)}</span><span><b class="lv-m">Mid Range</b> ${price(W.mid(rg))}</span><span><b class="lv-l">Range Low</b> ${price(rg.low)}</span></div>` : `<p class="muted small">Geen range gevonden. Vul hem zelf in onder “Aanpassen”.</p>`}
      ${pos ? `<p class="small"><strong>${esc(pos.zone)}</strong> (${Math.round(pos.pct * 100)}%). ${esc(pos.advice)}</p>` : ""}
      ${impTxt ? `<p class="small muted">${esc(impTxt)}</p>` : ""}
      ${
        d.options && d.options.length > 1
          ? `<div class="wk-opts"><span class="muted small">Ranges op de dagchart:</span>${d.options.map((o, k) => `<button class="chip small ${isCur(o) ? "active" : ""}" data-opt="${k}">${price(o.low)} – ${price(o.high)}</button>`).join("")}</div>`
          : ""
      }
      ${
        item.context
          ? `<p class="muted small">Context: crypto en AI-aandelen bewegen vaak met de S&P 500 mee. Wint hij zijn range terug, dan helpt dat alles.</p>`
          : `<div class="wk-actions">
        <button class="wk-star ${p && p.focus ? "on" : ""}" id="wk-focus" title="Focus-pair van deze week">${p && p.focus ? "★" : "☆"} Focus</button>
        <label class="inline">Plan <select id="wk-bias">${BIAS.map(([k, l]) => `<option value="${k}" ${p && p.bias === k ? "selected" : ""}>${l}</option>`).join("")}</select></label>
        <span class="wk-alerts"><span class="muted small">Alert:</span>
          ${[["high", "High"], ["mid", "Mid"], ["low", "Low"]].map(([k, l]) => `<label class="chk"><input type="checkbox" data-alert="${k}" ${on[k] ? "checked" : ""} ${rg ? "" : "disabled"}> ${l}</label>`).join("")}
          ${d.impulse ? `<label class="chk"><input type="checkbox" data-alert="fib" ${on.fib ? "checked" : ""}> Fib 0,382</label>` : ""}
        </span>
      </div>
      <details class="wk-edit"><summary class="small">Aanpassen</summary>
        <div class="row gap"><label>Range High<input type="number" step="any" id="wk-hi" value="${rg ? +rg.high : ""}"></label><label>Range Low<input type="number" step="any" id="wk-lo" value="${rg ? +rg.low : ""}"></label><button class="btn small" id="wk-save-lvl">Bewaren</button>${p && p.htf && p.htf.edited ? `<button class="btn small" id="wk-reset-lvl">Terug naar automatisch</button>` : ""}</div>
      </details>
      ${alertHint(week, sym)}`
      }`;
  }
  function alertHint(week, sym) {
    const hits = (week.triggers || []).filter((t) => t.symbol === sym && t.hitAt);
    const inside = (week.triggers || []).filter((t) => t.symbol === sym && t.active && t.inside && !t.hitAt);
    if (!hits.length)
      return `<p class="muted small">De rode zone is waar je je trigger zoekt. Een alert gaat af als de koers in de zone van die rand komt; dan ga je op de 1H/15m kijken naar een deviatie, reclaim en retest.${inside.length ? ` De koers zit al in de zone van ${esc(inside.map((t) => t.label.replace("Grote range ", "")).join(" en "))}: je krijgt een melding als hij eruit gaat en opnieuw binnenkomt.` : ""}</p>`;
    return `<p class="small"><strong>Geraakt:</strong> ${hits.map((t) => `${esc(t.label)} (${new Date(t.hitAt).toLocaleString("nl-NL", { weekday: "short", hour: "2-digit", minute: "2-digit" })})`).join(" · ")}</p>`;
  }

  // ---------- Grafiek ----------
  // Weekcandles (maandag t/m zondag) uit dagcandles.
  function weekly(candles) {
    const out = [];
    for (const c of candles) {
      const d = new Date(c.time * 1000);
      const mon = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - ((d.getUTCDay() + 6) % 7)) / 1000;
      const last = out[out.length - 1];
      if (last && last.time === mon) {
        last.high = Math.max(last.high, c.high);
        last.low = Math.min(last.low, c.low);
        last.close = c.close;
      } else out.push({ time: mon, open: c.open, high: c.high, low: c.low, close: c.close });
    }
    return out;
  }
  function drawChart(el, d, rg, week) {
    teardown();
    el.innerHTML = "";
    if (!TD.rangeChart || !TD.rangeChart.available()) {
      el.innerHTML = `<p class="muted pad">De grafiekbibliotheek kon niet laden.</p>`;
      return;
    }
    const LC = window.LightweightCharts;
    const candles = tf === "1w" ? weekly(d.candles) : d.candles;
    const chart = LC.createChart(el, {
      autoSize: true,
      layout: { background: { color: "#0f1115" }, textColor: "#8b919c", fontFamily: "inherit" },
      grid: { vertLines: { color: "#161a21" }, horzLines: { color: "#161a21" } },
      rightPriceScale: { borderColor: "#262a33" },
      timeScale: { borderColor: "#262a33", rightOffset: 8 },
      crosshair: { mode: LC.CrosshairMode.Normal },
      localization: { locale: "nl-NL" },
    });
    const s = chart.addCandlestickSeries(TD.util.candleSeries());
    s.setData(candles.map((c) => ({ time: c.time, open: c.open, high: c.high, low: c.low, close: c.close })));
    const lastT = candles[candles.length - 1].time;
    const startOf = (from) => {
      const c = candles.find((x) => x.time >= from) || candles[0];
      return c.time;
    };
    // Horizontale lijn vanaf het begin van de range tot nu (zoals een ray in TradingView).
    const ray = (from, v, color, title, style, width = 2, label = true) => {
      const ls = chart.addLineSeries({ color, lineWidth: width, lineStyle: style, priceLineVisible: false, lastValueVisible: label, title: label ? title : "", crosshairMarkerVisible: false });
      const t0 = startOf(from);
      ls.setData(t0 < lastT ? [{ time: t0, value: v }, { time: lastT, value: v }] : [{ time: lastT, value: v }]);
    };
    // Oude ranges in grijs: ze werken later vaak weer als support of resistance.
    for (const o of d.options || []) {
      if (rg && Math.abs(o.high - rg.high) < 1e-9 && Math.abs(o.low - rg.low) < 1e-9) continue;
      ray(o.from, o.high, "rgba(139,145,156,.55)", "", LC.LineStyle.Solid, 1, false);
      ray(o.from, o.low, "rgba(139,145,156,.55)", "", LC.LineStyle.Solid, 1, false);
    }
    if (rg) {
      const from = rg.from || candles[Math.max(0, candles.length - 90)].time;
      ray(from, rg.high, "#e6e8ec", "Range High", LC.LineStyle.Solid, 2);
      ray(from, W.mid(rg), "#ef5350", "Mid Range", LC.LineStyle.Dotted, 2);
      ray(from, rg.low, "#e6e8ec", "Range Low", LC.LineStyle.Solid, 2);
    }
    if (d.impulse && !d.impulse.recovered) s.createPriceLine({ price: d.impulse.key, color: "#82a8ff", lineWidth: 1, lineStyle: LC.LineStyle.Dashed, axisLabelVisible: true, title: "Fib 0,382" });
    // Alles laten zien; inzoomen met scrollen of slepen.
    const n = candles.length;
    chart.timeScale().fitContent();

    // Rode zone: een vlak rond de rand waar de koers nu zit (daar zoek je je trigger).
    if (rg) {
      el.style.position = "relative";
      const box = document.createElement("div");
      box.className = "wk-zone";
      el.appendChild(box);
      const h = rg.high - rg.low;
      const nearHigh = Math.abs(d.last - rg.high) < Math.abs(d.last - rg.low);
      // Van 5% buiten de rand tot 20% de range in: daar zoek je je trigger (en daar gaat je alert af).
      const zTop = nearHigh ? rg.high + W.ZONE.htf * h : rg.low + W.EDGE_IN * h;
      const zBot = nearHigh ? rg.high - W.EDGE_IN * h : rg.low - W.ZONE.htf * h;
      const place = () => {
        const x1 = chart.timeScale().timeToCoordinate(startOf(rg.from || candles[Math.max(0, n - 90)].time));
        const y1 = s.priceToCoordinate(zTop), y2 = s.priceToCoordinate(zBot);
        const width = el.clientWidth - (chart.priceScale("right").width() || 60);
        if (y1 === null || y2 === null) return (box.style.display = "none");
        const left = x1 === null ? 0 : Math.max(0, x1);
        Object.assign(box.style, { display: "block", left: `${left}px`, top: `${Math.min(y1, y2)}px`, width: `${Math.max(0, width - left)}px`, height: `${Math.abs(y2 - y1)}px` });
      };
      chart.timeScale().subscribeVisibleLogicalRangeChange(place);
      chart.timeScale().subscribeSizeChange(place);
      const ro = new ResizeObserver(place);
      ro.observe(el);
      setTimeout(place, 50);
      cleanups.push(() => ro.disconnect());
    }
    cleanups.push(() => chart.remove());
  }

  // ---------- Nieuws en weekdoelen (optioneel) ----------
  function moreHTML(week) {
    const g = week.goals || {};
    const ev = (week.events || []).filter((e) => e.impact === "High");
    return `<div class="wk-more-grid">
      <div>
        <h4>Nieuws deze week <span class="muted small">(USD, high impact)</span></h4>
        ${ev.length ? `<ul class="wk-events">${ev.map((e) => `<li class="high"><strong>${new Date(e.date).toLocaleString("nl-NL", { weekday: "short", hour: "2-digit", minute: "2-digit" })}</strong> ${esc(e.title)}</li>`).join("")}</ul>` : `<p class="muted small">Nog niet opgehaald.</p>`}
        <div class="row gap"><button class="btn small" id="ev-fetch">${week.eventsFetchedAt ? "Vernieuwen" : "Kalender ophalen"}</button><a class="btn small" target="_blank" rel="noopener" href="https://www.forexfactory.com/calendar?week=this">ForexFactory ↗</a></div>
        <p class="small muted" id="ev-msg"></p>
      </div>
      <div>
        <h4>Weekdoelen</h4>
        <div class="row gap">
          <label>Max. trades<input type="number" min="0" step="1" id="g-trades" value="${esc(g.maxTrades ?? "")}"></label>
          <label>Max. weekverlies (R)<input type="number" min="0" step="0.5" id="g-loss" value="${esc(g.maxLossR ?? "")}"></label>
        </div>
        <label class="block">Waar wacht ik op?<input type="text" id="g-focus" value="${esc(g.focus || "")}" placeholder="Bijv. BTC naar de range low voor een long na een reclaim"></label>
        <button class="btn small" id="g-save">Bewaren</button> <span class="muted small" id="g-msg"></span>
      </div>
    </div>`;
  }

  // ---------- Acties ----------
  function update(fn) {
    const week = W.ensure(viewKey);
    fn(week);
    W.save(week);
    return week;
  }
  function refreshRow(root, sym) {
    const x = list().find((i) => i.symbol === sym);
    const el = root.querySelector(`[data-sym="${CSS.escape(sym)}"]`);
    if (x && el) el.outerHTML = rowHTML(W.ensure(viewKey), x);
    bindRows(root);
  }
  function bindRows(root) {
    root.querySelectorAll(".wk-row").forEach((b) => {
      if (b.dataset.bound) return;
      b.dataset.bound = "1";
      b.addEventListener("click", () => {
        selected = b.dataset.sym;
        root.querySelectorAll(".wk-row").forEach((x) => x.classList.toggle("active", x.dataset.sym === selected));
        paint(root);
      });
    });
  }
  function bind(root) {
    const $ = (s) => root.querySelector(s);
    root.querySelectorAll("[data-tf]").forEach((b) =>
      b.addEventListener("click", () => {
        tf = b.dataset.tf;
        root.querySelectorAll("[data-tf]").forEach((x) => x.classList.toggle("active", x.dataset.tf === tf));
        paint(root);
      })
    );
    $("#wk-refresh").addEventListener("click", async () => {
      await load(selected, true);
      refreshRow(root, selected);
      paint(root);
    });
    bindRows(root);
    $(".wk-more").addEventListener("toggle", (e) => (moreOpen = e.target.open));
    $("#ev-fetch").addEventListener("click", async () => {
      $("#ev-msg").textContent = "Ophalen…";
      try {
        const evs = await W.fetchEvents();
        update((w) => W.mergeEvents(w, evs));
        moreOpen = true;
        render(root);
      } catch (e) {
        $("#ev-msg").textContent = `Lukt niet: ${e.message}. Check ForexFactory zelf.`;
      }
    });
    $("#g-save").addEventListener("click", () => {
      update((w) => {
        w.goals = { ...(w.goals || {}), maxTrades: isNum($("#g-trades").value) ? +$("#g-trades").value : null, maxLossR: isNum($("#g-loss").value) ? +$("#g-loss").value : null, focus: $("#g-focus").value.trim(), saved: true };
        w.status = "klaar";
      });
      $("#g-msg").textContent = "Bewaard";
    });
  }
  function bindInfo(root) {
    const $ = (s) => root.querySelector(s);
    const sym = selected;
    const d = cache.get(sym);
    root.querySelectorAll("[data-opt]").forEach((b) =>
      b.addEventListener("click", () => {
        const o = d && d.options && d.options[+b.dataset.opt];
        if (!o) return;
        update((w) => {
          const p = ensurePair(w, sym);
          p.htf = { ...o, edited: true };
          syncTriggers(w, p);
        });
        refreshRow(root, sym);
        paint(root);
      })
    );
    $("#wk-focus") &&
      $("#wk-focus").addEventListener("click", () => {
        update((w) => {
          const p = ensurePair(w, sym);
          p.focus = !p.focus;
        });
        refreshRow(root, sym);
        paint(root);
      });
    $("#wk-bias") &&
      $("#wk-bias").addEventListener("change", (e) =>
        update((w) => {
          ensurePair(w, sym).bias = e.target.value;
        })
      );
    root.querySelectorAll("[data-alert]").forEach((c) =>
      c.addEventListener("change", () => {
        update((w) => {
          const p = ensurePair(w, sym);
          p.alerts = { ...(p.alerts || {}), [c.dataset.alert]: c.checked };
          syncTriggers(w, p);
        });
        refreshRow(root, sym);
        // Alleen de uitleg onder de grafiek bijwerken (de grafiek zelf blijft staan).
        const item = list().find((x) => x.symbol === sym) || { name: shortSym(sym) };
        root.querySelector("#wk-info").innerHTML = infoHTML(W.ensure(viewKey), sym, item, d, leading(W.ensure(viewKey), sym));
        bindInfo(root);
      })
    );
    $("#wk-save-lvl") &&
      $("#wk-save-lvl").addEventListener("click", () => {
        const hi = +$("#wk-hi").value, lo = +$("#wk-lo").value;
        if (!(hi > 0 && lo > 0 && hi !== lo)) return alert("Vul een geldige Range High en Range Low in.");
        update((w) => {
          const p = ensurePair(w, sym);
          p.htf = { tf: "1d", high: Math.max(hi, lo), low: Math.min(hi, lo), from: (p.htf && p.htf.from) || null, source: "zelf ingevuld", edited: true };
          syncTriggers(w, p);
        });
        refreshRow(root, sym);
        paint(root);
      });
    $("#wk-reset-lvl") &&
      $("#wk-reset-lvl").addEventListener("click", () => {
        update((w) => {
          const p = ensurePair(w, sym);
          p.htf = d && d.auto ? { ...d.auto } : null;
          syncTriggers(w, p);
        });
        refreshRow(root, sym);
        paint(root);
      });
  }

  // Kleine samenvatting voor het tradeformulier.
  function reminderHTML(symbol) {
    const week = W.get(W.currentKey());
    if (!week) return "";
    const res = W.results(week.key);
    const g = (week.goals && week.goals.saved && week.goals) || {};
    const p = week.pairs.find((x) => x.symbol === symbol);
    const bias = p && p.bias ? (BIAS.find(([k]) => k === p.bias) || [, ""])[1] : "";
    const left = g.maxTrades ? g.maxTrades - res.trades : null;
    const stop = g.maxLossR && res.totalR <= -g.maxLossR;
    const parts = [];
    if (stop) parts.push(`weekverlies bereikt (${r(res.totalR)}): je plan zegt stoppen tot zondag.`);
    else if (left !== null) parts.push(left > 0 ? `nog ${left} trade${left === 1 ? "" : "s"} deze week.` : "je trades voor deze week zijn op.");
    if (bias) parts.push(`${shortSym(symbol)}: ${bias.toLowerCase()}.`);
    if (!parts.length) return "";
    return `<div class="review-lesson ${stop || (left !== null && left <= 0) ? "neg" : "info"} wk-remind"><strong>Weekplan:</strong> ${esc(parts.join(" "))} <a href="#/week">Grote ranges</a></div>`;
  }

  TD.views = TD.views || {};
  TD.views.week = { render, teardown, reminderHTML };
})(window.TD);

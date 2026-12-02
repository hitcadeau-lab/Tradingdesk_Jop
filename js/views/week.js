// Week: de weekvoorbereiding op zondag, in vijf stappen.
// 1. Terugblik vorige week  2. Grote ranges (de leidraad)  3. Wat komt er aan (nieuws)
// 4. Triggers zetten (grote moves, 1H, 15m)  5. Weekdoelen. Daarboven: "Deze week" met je voortgang.
(function (TD) {
  const { esc, money, price, r, shortSym, signClass } = TD.util;
  const S = TD.store;
  const W = TD.week;
  let viewKey = null;
  let cleanups = [];
  let busy = false;

  const BIAS = [
    ["", "Kies je plan…"],
    ["low", "Long bij de range low (deviatie + reclaim)"],
    ["high", "Short bij de range high (deviatie + reclaim)"],
    ["both", "Beide randen: long bij de low, short bij de high"],
    ["breakout", "Breakout: wacht op acceptatie buiten de range + retest"],
    ["none", "Geen trade: midden in de range, afwachten"],
  ];
  const RULES = [
    ["aplus", "Alleen A+ setups: deviatie, reclaim én retest"],
    ["noMid", "Niet rond de mid traden"],
    ["news", "Geen nieuwe trades rond high-impact nieuws"],
    ["twoHours", "Maximaal mijn vaste uren per dag achter de charts"],
    ["stopAfter2", "Na 2 verliezen op een dag: stoppen voor die dag"],
  ];
  const TF_TXT = { htf: "Grote move", "1h": "1H", "15m": "15m", fib: "Trend (fib)" };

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

  const isNum = (v) => v !== "" && v !== null && v !== undefined && isFinite(+v);
  const fmtLvl = (v) => (isNum(v) ? price(+v) : "—");
  function stepState(week, prevWeek) {
    const prevRes = W.results(W.shiftKey(week.key, -1));
    return {
      1: !!(prevWeek && prevWeek.review && prevWeek.review.savedAt) || prevRes.trades === 0,
      2: week.pairs.length > 0 && week.pairs.every((p) => p.htf && p.htf.high > p.htf.low && p.bias),
      3: !!week.eventsFetchedAt || (week.events || []).length > 0 || !!week.noNews,
      4: (week.triggers || []).some((t) => t.active),
      5: week.status === "klaar",
    };
  }

  // ---------- Pagina ----------
  function render(root) {
    teardown();
    viewKey = viewKey || W.planKey();
    const week = W.ensure(viewKey);
    const prevKey = W.shiftKey(viewKey, -1);
    const prevWeek = W.get(prevKey);
    const st = stepState(week, prevWeek);
    const done = Object.values(st).filter(Boolean).length;
    const isCurrent = viewKey === W.currentKey();
    const isPlan = viewKey === W.planKey();
    const sunday = new Date().getDay() === 0;
    const saved = !!W.get(viewKey);

    root.innerHTML = `
      <div class="page-head">
        <div>
          <h1>Weekvoorbereiding</h1>
          <p class="muted small">Zondag de grote ranges als leidraad, kijken wat er aankomt, triggers zetten. Door de week: wachten tot de koers bij jouw levels komt.</p>
        </div>
        <div class="row gap wk-nav">
          <button class="btn small" data-wk="-1" title="Vorige week">‹</button>
          <strong>${esc(W.label(viewKey))}</strong>
          <button class="btn small" data-wk="1" title="Volgende week">›</button>
          ${!isPlan ? `<button class="btn small" data-wk="plan">Naar ${new Date().getDay() === 0 ? "komende" : "deze"} week</button>` : ""}
          <span class="badge ${week.status === "klaar" ? "pos" : "warn"}">${week.status === "klaar" ? "Plan klaar" : saved ? "Concept" : "Nog niet gestart"}</span>
        </div>
      </div>

      ${sunday && isPlan && week.status !== "klaar" ? `<div class="review-lesson info wk-banner"><strong>Het is zondag: tijd voor je weekvoorbereiding.</strong> Neem er rustig de tijd voor. Wat je nu vastlegt, is je plan voor de hele week; door de week hoef je alleen nog te wachten tot de koers bij je levels komt.</div>` : ""}

      ${isCurrent && saved ? dashboardHTML(week) : ""}

      <div class="wk-progress"><span style="width:${done * 20}%"></span></div>
      <p class="muted small">${done} van 5 stappen klaar</p>

      ${stepHTML(1, "Terugblik vorige week", st[1], reviewHTML(prevKey, prevWeek))}
      ${stepHTML(2, "Grote ranges: de leidraad voor de week", st[2], rangesHTML(week))}
      ${stepHTML(3, "Wat komt er aan deze week?", st[3], eventsHTML(week))}
      ${stepHTML(4, "Triggers zetten: grote moves, 1H en 15m", st[4], triggersHTML(week))}
      ${stepHTML(5, "Weekdoelen", st[5], goalsHTML(week))}

      ${saved ? `<p class="muted small wk-foot">Laatst bewaard: ${new Date(week.updatedAt).toLocaleString("nl-NL")} · <button class="link" id="wk-delete">Dit weekplan verwijderen</button></p>` : ""}
    `;
    bind(root, week, prevKey);
    mountCharts(root, week);
  }

  function stepHTML(n, title, ok, body) {
    return `<section class="panel wk-step ${ok ? "done" : ""}" id="wk-step-${n}">
      <h2><span class="wk-num">${ok ? "✓" : n}</span> ${title}</h2>
      ${body}
    </section>`;
  }

  // ---------- Deze week ----------
  function dashboardHTML(week) {
    const res = W.results(week.key);
    const g = week.goals || {};
    const maxT = +g.maxTrades || 0, maxL = +g.maxLossR || 0;
    const stopLoss = maxL > 0 && res.totalR <= -maxL;
    const stopTrades = maxT > 0 && res.trades >= maxT;
    const hits = (week.triggers || []).filter((t) => t.hitAt).sort((a, b) => b.hitAt - a.hitAt);
    const active = (week.triggers || []).filter((t) => t.active && !t.hitAt).length;
    const now = Date.now();
    const soon = (week.events || []).filter((e) => {
      const t = new Date(e.date).getTime();
      return t > now - 3600000 && t < now + 2 * 86400000 && e.impact === "High";
    });
    const bar = (v, max, bad) => `<div class="goal-bar wide"><span class="${bad ? "neg" : ""}" style="width:${max ? Math.min(100, (v / max) * 100) : 0}%"></span></div>`;
    const biasOf = (p) => (BIAS.find(([k]) => k === p.bias) || [, "—"])[1];
    return `<section class="panel wk-now">
      <h2>Deze week</h2>
      ${stopLoss ? `<div class="review-lesson neg"><strong>Weekverlies bereikt (${r(res.totalR)}).</strong> Je doel was maximaal ${maxL}R verlies. Stop met traden tot zondag en kijk dan terug.</div>` : ""}
      ${!stopLoss && stopTrades ? `<div class="review-lesson warn"><strong>Je hebt je ${maxT} trades voor deze week gehad.</strong> Geen nieuwe trades meer: je plan is je plan.</div>` : ""}
      <div class="kpis small">
        <div class="kpi"><span>Trades</span><strong>${res.trades}${maxT ? ` / ${maxT}` : ""}</strong>${bar(res.trades, maxT, stopTrades)}</div>
        <div class="kpi"><span>Resultaat</span><strong class="${signClass(res.totalR)}">${r(res.totalR)}</strong><em>${res.wins} win · ${res.losses} verlies${maxL ? ` · max −${maxL}R` : ""}</em></div>
        <div class="kpi"><span>Triggers</span><strong>${active} actief</strong><em>${hits.length} geraakt</em></div>
        <div class="kpi"><span>Nieuws (48 uur)</span><strong>${soon.length || "Geen"}</strong><em>${soon.length ? esc(soon.map((e) => `${dayTime(e.date)} ${e.title}`).slice(0, 2).join(" · ")) : "high-impact"}</em></div>
      </div>
      <div class="wk-plan-row">${week.pairs
        .slice()
        .sort((a, b) => (b.focus ? 1 : 0) - (a.focus ? 1 : 0))
        .map((p) => `<span class="chip ${p.focus ? "focus" : ""}">${p.focus ? "★ " : ""}<strong>${esc(shortSym(p.symbol))}</strong> ${esc(biasOf(p))}${p.tradeTf ? ` · ${esc(p.tradeTf.toUpperCase())}-range` : ""}</span>`)
        .join("")}</div>
      ${hits.length ? `<p class="small"><strong>Geraakt:</strong> ${hits.slice(0, 6).map((t) => `${esc(shortSym(t.symbol))} ${esc(t.label)} (${new Date(t.hitAt).toLocaleString("nl-NL", { weekday: "short", hour: "2-digit", minute: "2-digit" })})`).join(" · ")}</p>` : ""}
      ${week.goals && week.goals.focus ? `<p class="small"><strong>Waar ik op wacht:</strong> ${esc(week.goals.focus)}</p>` : ""}
    </section>`;
  }

  // ---------- 1. Terugblik ----------
  function reviewHTML(prevKey, prevWeek) {
    const res = W.results(prevKey);
    const rv = (prevWeek && prevWeek.review) || {};
    const g = (prevWeek && prevWeek.goals) || null;
    const goalTxt = g
      ? [
          g.maxTrades ? `${res.trades} van max. ${g.maxTrades} trades ${res.trades <= g.maxTrades ? "✓" : "✗"}` : "",
          g.maxLossR ? `resultaat ${r(res.totalR)} (max. −${g.maxLossR}R) ${res.totalR > -g.maxLossR ? "✓" : "✗"}` : "",
        ]
          .filter(Boolean)
          .join(" · ")
      : "Geen weekplan voor die week.";
    return `
      <p class="muted small">${esc(W.label(prevKey))}. Kijk eerst terug voordat je vooruit kijkt: wat ging goed, wat doe je deze week anders?</p>
      <div class="kpis small">
        <div class="kpi"><span>Trades</span><strong>${res.trades}</strong><em>${res.open} nog open</em></div>
        <div class="kpi"><span>Wins / verliezen</span><strong>${res.wins} / ${res.losses}</strong></div>
        <div class="kpi"><span>Resultaat</span><strong class="${signClass(res.totalR)}">${r(res.totalR)}</strong><em>${money(res.pnl)}</em></div>
        <div class="kpi"><span>Plan gevolgd</span><strong>${res.closed ? `${res.followed} / ${res.closed}` : "—"}</strong></div>
      </div>
      <p class="small"><strong>Doelen:</strong> ${esc(goalTxt)}</p>
      <div class="form-grid wk-review">
        <label>Doelen gehaald?<select id="rv-met">${[["", "—"], ["ja", "Ja"], ["deels", "Deels"], ["nee", "Nee"]].map(([v, l]) => `<option value="${v}" ${rv.met === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>
        <label class="span2">Wat ging goed?<textarea id="rv-good" rows="2" placeholder="Bijv. alleen bij de range low gekocht, netjes gewacht op de retest">${esc(rv.good || "")}</textarea></label>
        <label class="span2">Wat doe ik deze week anders?<textarea id="rv-better" rows="2" placeholder="Bijv. niet meer rond de mid instappen, geen trade vlak voor CPI">${esc(rv.better || "")}</textarea></label>
      </div>
      <button class="btn" id="rv-save">Terugblik bewaren</button>`;
  }

  // ---------- 2. Grote ranges ----------
  function rangesHTML(week) {
    const wl = S.getWatchlist();
    const options = wl.filter((w) => !week.pairs.some((p) => p.symbol === w.symbol));
    const m = week.macro;
    return `
      <p class="muted small">Begin bij de grote range op de <strong>dagchart</strong>: waar zit de koers, en aan welke kant wil je deze week traden? De grote range is leading; de 1H- en 15m-ranges gebruik je alleen voor je trigger. De app zoekt de ranges voor je, maar <strong>controleer ze op je eigen chart</strong> en pas ze aan waar nodig. Kies daarna je <strong>focus</strong>: liever één pair goed dan vijf half.</p>
      <div class="wk-macro">
        <strong>Markt-context</strong>
        ${
          m && m.list
            ? m.list
                .map((x) =>
                  x.error
                    ? `<span class="muted small">${esc(x.name)}: niet beschikbaar</span>`
                    : `<span class="chip" title="${esc(x.note)}">${esc(x.name)} <strong>${price(x.last)}</strong> <em class="${x.week >= 0 ? "pos" : "neg"}">${x.week >= 0 ? "+" : ""}${(x.week * 100).toLocaleString("nl-NL", { maximumFractionDigits: 1 })}% week</em>${
                        x.impulse ? ` · ${x.impulse.recovered ? "hersteld boven" : "nog onder"} fib 0,382 van de ${x.impulse.dump ? "dump" : "pomp"}` : ""
                      }</span>`
                )
                .join("")
            : `<span class="muted small">S&P 500 en de dollar-index (DXY): de risk-on/risk-off-stemming voor crypto en AI-aandelen.</span>`
        }
        <button class="btn small" id="wk-macro">${m ? "Vernieuwen" : "Ophalen"}</button>
      </div>
      <div class="row gap wk-tools">
        <button class="btn primary" id="wk-detect" ${busy ? "disabled" : ""}>${busy ? "Bezig met zoeken…" : "Ranges zoeken voor alle pairs"}</button>
        ${options.length ? `<select id="wk-add"><option value="">+ Pair toevoegen</option>${options.map((w) => `<option value="${esc(w.symbol)}">${esc(shortSym(w.symbol))}</option>`).join("")}</select>` : ""}
      </div>
      ${week.pairs.length ? week.pairs.map((p, i) => pairHTML(week, p, i)).join("") : `<p class="muted">Nog geen pairs. Voeg er een toe.</p>`}`;
  }
  function pairHTML(week, p, i) {
    const pos = W.position(p.htf, p.last);
    const lvl = (k, rng, label) =>
      `<label>${label}<input type="number" step="any" data-lvl="${i}|${k}|${rng}" value="${p[k] && isNum(p[k][rng]) ? +p[k][rng] : ""}"></label>`;
    const tv = TD.markets ? TD.markets.tvSymbol(p.symbol) : null;
    return `<div class="wk-pair" data-pair="${i}">
      <div class="row gap between">
        <h3><button class="wk-star ${p.focus ? "on" : ""}" data-focus="${i}" title="${p.focus ? "Focus-pair van deze week" : "Maak dit je focus-pair"}" aria-label="Focus">${p.focus ? "★" : "☆"}</button> ${esc(shortSym(p.symbol))} ${isNum(p.last) ? `<span class="muted small">koers ${price(p.last)}</span>` : ""}</h3>
        <div class="row gap">
          ${tv ? `<a class="btn small" target="_blank" rel="noopener" href="https://www.tradingview.com/chart/?symbol=${encodeURIComponent(tv)}" title="Open in TradingView om de range te checken en alerts te zetten">TradingView ↗</a>` : ""}
          <a class="btn small" href="#/markt/${encodeURIComponent(p.symbol)}">Markt</a>
          <button class="btn small" data-redetect="${i}" ${busy ? "disabled" : ""}>Opnieuw zoeken</button>
          <button class="icon" data-delpair="${i}" title="Pair verwijderen" aria-label="Pair verwijderen">×</button>
        </div>
      </div>
      ${p.error ? `<p class="neg small">${esc(p.error)}</p>` : ""}
      <div class="wk-pair-grid">
        <div class="wk-chart" id="wk-chart-${i}">${p.htf ? `<p class="muted pad small">Grafiek laden…</p>` : `<p class="muted pad small">Nog geen range. Klik op “Ranges zoeken”, of vul hem zelf in.</p>`}</div>
        <div>
          <div class="form-grid tri">
            <div class="span3 lvl-head"><strong>Grote range (1D)</strong>${p.htf && p.htf.source ? ` <span class="muted small">· ${esc(p.htf.source === "engine" ? "gevonden door de range-engine" : p.htf.source)}${p.htf.edited ? ", aangepast" : ""}</span>` : ""}</div>
            ${lvl("htf", "high", "High")}<label>Mid<input type="text" disabled value="${p.htf && p.htf.high > p.htf.low ? price(W.mid(p.htf)) : ""}"></label>${lvl("htf", "low", "Low")}
            <div class="span3 lvl-head"><strong>1H-range</strong> <span class="muted small">(voor je trigger)</span></div>
            ${lvl("h1", "high", "High")}<span></span>${lvl("h1", "low", "Low")}
            <div class="span3 lvl-head"><strong>15m-range</strong> <span class="muted small">(voor je entry)</span></div>
            ${lvl("m15", "high", "High")}<span></span>${lvl("m15", "low", "Low")}
          </div>
          ${
            (p.options || []).length > 1
              ? `<div class="wk-opts"><span class="muted small">Andere ranges op de dagchart:</span> ${p.options
                  .map((o, k) => {
                    const cur = p.htf && Math.abs(p.htf.high - o.high) < 1e-9 && Math.abs(p.htf.low - o.low) < 1e-9;
                    return `<button class="chip small ${cur ? "active" : ""}" data-opt="${i}|${k}" title="${o.dist ? "Koers zit buiten deze range" : "Koers zit in deze range"}">${price(o.low)} – ${price(o.high)}</button>`;
                  })
                  .join("")}</div>`
              : ""
          }
          ${pos ? `<div class="wk-pos"><div class="wk-pos-bar"><span style="left:${Math.max(0, Math.min(100, pos.pct * 100))}%"></span></div><p class="small"><strong>${esc(pos.zone)}</strong> (${Math.round(pos.pct * 100)}% van low naar high). ${esc(pos.advice)}</p></div>` : ""}
          ${impulseHTML(p)}
          <div id="wk-stats-${i}"></div>
          <label class="block">Ik trade deze week op de range van<select data-tradetf="${i}">${[["", "Kies…"], ["4h", "4H"], ["1h", "1H"], ["15m", "15m"]].map(([k, l]) => `<option value="${k}" ${p.tradeTf === k ? "selected" : ""}>${l}</option>`).join("")}</select></label>
          <p class="muted small">De range die je trade, is leidend: zit je in de 1H-range, dan negeer je de 4H-levels daarbinnen. Kies de gunstigste, niet allemaal tegelijk.</p>
          <label class="block">Mijn plan voor deze week<select data-bias="${i}">${BIAS.map(([k, l]) => `<option value="${k}" ${p.bias === k ? "selected" : ""}>${l}</option>`).join("")}</select></label>
          <label class="block">Notitie<textarea rows="2" data-note="${i}" placeholder="Bijv. weekly open, een oude range high die als support kan werken, of een CME-gap">${esc(p.note || "")}</textarea></label>
        </div>
      </div>
    </div>`;
  }

  // De laatste grote beweging: na een grote dump niet FOMO'en, de trend is pas om boven fib 0,382.
  function impulseHTML(p) {
    const imp = p.impulse;
    if (!imp) return "";
    const pctTxt = (v) => `${v >= 0 ? "+" : ""}${(v * 100).toLocaleString("nl-NL", { maximumFractionDigits: 1 })}%`;
    const lv = imp.levels.map((l) => `${String(l.f).replace(".", ",")}: ${price(l.price)}`).join(" · ");
    const fresh = imp.barsSince <= 10;
    const txt = imp.dump
      ? imp.recovered
        ? `De koers is terug boven fib 0,382 (${price(imp.key)}): de downtrend is gebroken. De range is weer de leidraad.`
        : `De koers zit nog onder fib 0,382 (${price(imp.key)}): nog steeds een downtrend. Pas boven dat level (op de dagchart) wordt long weer interessant.${fresh ? " De dump is vers: niet FOMO'en. Een sprinter heeft eerst rust nodig, dus verwacht eerst zijwaarts en wacht op een reclaim van de range." : ""}`
      : imp.recovered
        ? `De koers is onder fib 0,382 (${price(imp.key)}) gezakt: de uptrend is gebroken. De range is weer de leidraad.`
        : `De koers zit nog boven fib 0,382 (${price(imp.key)}): de uptrend is intact. Shorts pas als hij daaronder sluit.${fresh ? " De pomp is vers: niet FOMO'en in longs, wacht op een terugval en een trigger." : ""}`;
    return `<div class="wk-imp ${imp.dump ? "dump" : "pump"}"><p class="small"><strong>Laatste grote beweging:</strong> ${imp.dump ? "dump" : "pomp"} van ${price(imp.from)} naar ${price(imp.to)} (${pctTxt(imp.move)}), ${imp.barsSince} dag${imp.barsSince === 1 ? "" : "en"} geleden. ${esc(txt)}</p><p class="muted small">Fib-terugval: ${lv}</p></div>`;
  }

  // ---------- 3. Nieuws ----------
  function dayTime(iso) {
    const d = new Date(iso);
    return d.toLocaleString("nl-NL", { weekday: "short", hour: "2-digit", minute: "2-digit" });
  }
  function eventsHTML(week) {
    const ev = week.events || [];
    const { from, to } = W.range(week.key);
    const inWeek = ev.filter((e) => {
      const t = new Date(e.date).getTime();
      return e.custom || (t >= from - 86400000 && t < to);
    });
    const outside = ev.length - inWeek.length;
    const byDay = new Map();
    for (const e of inWeek) {
      const d = new Date(e.date);
      const k = d.toLocaleDateString("nl-NL", { weekday: "long", day: "numeric", month: "short" });
      byDay.set(k, [...(byDay.get(k) || []), e]);
    }
    return `
      <p class="muted small">Groot nieuws (CPI, FOMC, NFP) laat de koers je levels negeren en je stop overslaan. Zet ze in je week, en trade er niet vlak voor of na. Bron: economische kalender van ForexFactory (USD, high en medium impact).</p>
      <div class="row gap wk-tools">
        <button class="btn" id="ev-fetch">${week.eventsFetchedAt ? "Kalender vernieuwen" : "Kalender ophalen"}</button>
        <label class="chk"><input type="checkbox" id="ev-none" ${week.noNews ? "checked" : ""}> Ik heb het nieuws zelf gecheckt</label>
        <a class="btn small" target="_blank" rel="noopener" href="https://www.forexfactory.com/calendar?week=this">ForexFactory ↗</a>
      </div>
      <p class="small muted" id="ev-msg">${week.eventsFetchedAt ? `Opgehaald: ${new Date(week.eventsFetchedAt).toLocaleString("nl-NL")}` : ""}${outside > 0 ? ` · ${outside} event(s) vallen buiten deze week (de kalender toont de lopende week; haal hem op zondag op voor de komende week).` : ""}</p>
      ${
        inWeek.length
          ? [...byDay.entries()]
              .map(
                ([day, list]) => `<div class="wk-day"><h4>${esc(day)}</h4><ul class="wk-events">${list
                  .map(
                    (e) => `<li class="${e.impact === "High" ? "high" : "med"}"><span class="badge ${e.impact === "High" ? "neg" : "warn"}">${e.impact === "High" ? "Hoog" : "Middel"}</span>
                      <strong>${new Date(e.date).toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" })}</strong> ${esc(e.title)} <span class="muted small">${esc(e.country)}${e.forecast ? ` · verwacht ${esc(e.forecast)}` : ""}${e.previous ? ` · vorige ${esc(e.previous)}` : ""}</span>
                      ${e.custom ? `<button class="icon" data-delev="${esc(e.id)}" title="Verwijderen" aria-label="Verwijderen">×</button>` : ""}</li>`
                  )
                  .join("")}</ul></div>`
              )
              .join("")
          : `<p class="muted small">Nog geen events voor deze week.</p>`
      }
      <details class="wk-add-ev"><summary>Zelf een event toevoegen</summary>
        <div class="row gap"><input type="text" id="ev-title" placeholder="Bijv. FOMC, Powell speech, token unlock"><input type="datetime-local" id="ev-date"><select id="ev-impact"><option value="High">Hoog</option><option value="Medium">Middel</option></select><button class="btn small" id="ev-add">Toevoegen</button></div>
      </details>`;
  }

  // ---------- 4. Triggers ----------
  function triggersHTML(week) {
    const T = week.triggers || [];
    if (!T.length)
      return `<p class="muted small">Eerst de ranges in stap 2. Daarna stelt de app hier triggers voor: alerts op de randen van je grote range (de grote moves) en op de 1H- en 15m-ranges.</p>`;
    const rows = week.pairs
      .map((p) => {
        const list = T.filter((t) => t.symbol === p.symbol);
        if (!list.length) return "";
        return `<tbody><tr class="wk-sub"><td colspan="6"><strong>${esc(shortSym(p.symbol))}</strong>${isNum(p.last) ? ` <span class="muted small">koers ${price(p.last)}</span>` : ""}</td></tr>
          ${list
            .map((t) => {
              const dist = isNum(p.last) ? (t.price - p.last) / p.last : null;
              return `<tr class="${t.active ? "" : "muted"}">
                <td><label class="chk"><input type="checkbox" data-trig="${esc(t.id)}" ${t.active ? "checked" : ""}></label></td>
                <td>${esc(TF_TXT[t.tf] || t.tf)}</td><td>${esc(t.label)}</td>
                <td class="num">${price(t.price)}${t.zone ? `<br><span class="muted small">zone ±${price(t.zone)}</span>` : ""}</td>
                <td class="num ${dist === null ? "" : dist > 0 ? "pos" : "neg"}">${dist === null ? "—" : `${dist > 0 ? "+" : ""}${(dist * 100).toLocaleString("nl-NL", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`}</td>
                <td>${t.hitAt ? `<span class="badge pos">Geraakt ${new Date(t.hitAt).toLocaleString("nl-NL", { weekday: "short", hour: "2-digit", minute: "2-digit" })}</span> <button class="link small" data-rearm="${esc(t.id)}">opnieuw</button>` : t.active ? `<span class="badge">Wacht</span>` : ""}</td>
              </tr>`;
            })
            .join("")}</tbody>`;
      })
      .join("");
    return `
      <p class="muted small">Een trigger is een alert: komt de koers in de <strong>zone</strong> rond het level (wicks schieten er vaak net voor of net doorheen), dan krijg je een melding (bij de bel en, als je ntfy aan hebt, op je telefoon). <strong>Dan pas</strong> ga je kijken: komt er een deviatie + reclaim of een breakout met acceptatie op de 1H/15m? Zo hoef je niet de hele dag naar de charts te kijken. Standaard staan de grote moves aan; zet 1H en 15m aan voor de pairs waar de koers dichtbij komt.</p>
      <div class="table-wrap"><table class="table wk-trig"><thead><tr><th>Aan</th><th>Soort</th><th>Level</th><th class="num">Prijs</th><th class="num">Afstand</th><th>Status</th></tr></thead>${rows}</table></div>
      <div class="row gap wk-tools">
        <button class="btn small" id="tr-all-on">Alles aan</button>
        <button class="btn small" id="tr-htf">Alleen grote moves</button>
        <button class="btn small" id="tr-copy" title="Kopieer de actieve levels, om ze ook in TradingView als alert te zetten">Kopieer levels voor TradingView</button>
        <span class="muted small" id="tr-msg"></span>
      </div>
      <p class="muted small">De app controleert de actieve triggers elke paar minuten zolang Tradingdesk open staat (zelfde interval als je trade-meldingen).</p>`;
  }

  // ---------- 5. Weekdoelen ----------
  function goalsHTML(week) {
    const g = week.goals || {};
    const rules = { ...W.DEFAULT_RULES, ...(g.rules || {}) };
    return `
      <p class="muted small">Leg vast wat je deze week wilt, voordat de markt open gaat. Door de week toetst de app je trades hieraan (bovenaan bij “Deze week”).</p>
      <div class="form-grid">
        <label>Max. aantal trades<input type="number" min="0" step="1" id="g-trades" value="${esc(g.maxTrades ?? "")}"></label>
        <label>Risico per trade (%)<input type="number" min="0" step="0.1" id="g-risk" value="${esc(g.riskPct ?? "")}"></label>
        <label>Max. weekverlies (R)<input type="number" min="0" step="0.5" id="g-loss" value="${esc(g.maxLossR ?? "")}"></label>
        <label>Uren per dag achter de charts<input type="number" min="0" step="0.5" id="g-hours" value="${esc(g.hoursPerDay ?? "")}"></label>
      </div>
      <div class="wk-rules">${RULES.map(([k, l]) => `<label class="chk"><input type="checkbox" data-rule="${k}" ${rules[k] ? "checked" : ""}> ${l}${k === "twoHours" && g.hoursPerDay ? ` (${esc(g.hoursPerDay)} uur)` : ""}</label>`).join("")}</div>
      <div class="form-grid">
        <label class="span2">Waar wacht ik op deze week?<textarea id="g-focus" rows="2" placeholder="Bijv. BTC naar de range low (58.200) voor een long na deviatie + reclaim. ETH laat ik met rust tot hij uit de mid is.">${esc(g.focus || "")}</textarea></label>
        <label class="span2">Mijn mindset / waar let ik op<textarea id="g-text" rows="2" placeholder="Bijv. geen haast: geen trade is ook een goede week.">${esc(g.text || "")}</textarea></label>
      </div>
      <div class="row gap">
        <button class="btn primary" id="g-save">${week.status === "klaar" ? "Doelen bijwerken" : "Weekplan klaar ✓"}</button>
        ${week.status === "klaar" ? `<button class="btn" id="g-reopen">Terug naar concept</button>` : ""}
      </div>`;
  }

  // ---------- Grafieken ----------
  async function mountCharts(root, week) {
    if (!TD.rangeChart || !TD.rangeChart.available()) return;
    const LC = window.LightweightCharts;
    for (const [i, p] of week.pairs.entries()) {
      if (!p.htf || !(p.htf.high > p.htf.low)) continue;
      const el = root.querySelector(`#wk-chart-${i}`);
      if (!el) continue;
      let candles;
      try {
        candles = await TD.marketData.candles(p.symbol, "1d", 200);
      } catch (e) {
        el.innerHTML = `<p class="muted pad small">${esc(e.message)}</p>`;
        continue;
      }
      if (!el.isConnected) return;
      el.innerHTML = "";
      const chart = LC.createChart(el, {
        height: 300,
        autoSize: true,
        layout: { background: { color: "#0f1115" }, textColor: "#8b919c", fontFamily: "inherit" },
        grid: { vertLines: { color: "#1f232c" }, horzLines: { color: "#1f232c" } },
        rightPriceScale: { borderColor: "#262a33" },
        timeScale: { borderColor: "#262a33" },
        localization: { locale: "nl-NL" },
      });
      const s = chart.addCandlestickSeries(TD.util.candleSeries());
      s.setData(candles.map((c) => ({ time: c.time, open: c.open, high: c.high, low: c.low, close: c.close })));
      const line = (v, color, title, style, width = 2) => isNum(v) && s.createPriceLine({ price: +v, color, lineWidth: width, lineStyle: style, axisLabelVisible: true, title });
      line(p.htf.high, "#ef5350", "Range high", LC.LineStyle.Solid);
      line(W.mid(p.htf), "#f5a623", "Mid", LC.LineStyle.Dashed);
      line(p.htf.low, "#26a69a", "Range low", LC.LineStyle.Solid);
      // De zones rond de randen (waar je trigger afgaat), als dunne lijnen zonder label.
      const z = W.ZONE.htf * (p.htf.high - p.htf.low);
      const edge = (v, color) => isNum(v) && s.createPriceLine({ price: +v, color, lineWidth: 1, lineStyle: LC.LineStyle.SparseDotted, axisLabelVisible: false, title: "" });
      edge(p.htf.high + z, "rgba(239,83,80,.55)");
      edge(p.htf.high - z, "rgba(239,83,80,.55)");
      edge(p.htf.low + z, "rgba(38,166,154,.55)");
      edge(p.htf.low - z, "rgba(38,166,154,.55)");
      if (p.impulse) line(p.impulse.key, "#82a8ff", "Fib 0,382", LC.LineStyle.Dashed, 1);
      if (p.h1) {
        line(p.h1.high, "#b0b6c2", "1H high", LC.LineStyle.Dotted, 1);
        line(p.h1.low, "#b0b6c2", "1H low", LC.LineStyle.Dotted, 1);
      }
      chart.timeScale().fitContent();
      cleanups.push(() => chart.remove());
      const st = root.querySelector(`#wk-stats-${i}`);
      if (st) {
        // Voor de analyse alle dagcandles sinds het begin van de range.
        let all = candles;
        try {
          all = await TD.marketData.candles(p.symbol, "1d", 300);
        } catch {
          /* dan de 200 van de grafiek */
        }
        st.innerHTML = statsHTML(W.rangeStats(all, p.htf));
      }
    }
  }

  // Range-analyse in gewone taal (Range Trading 101: haal alle informatie uit een range).
  function statsHTML(s) {
    if (!s) return "";
    const pct = (v) => Math.round(v * 100);
    const big = Math.max(s.lower, s.upper);
    const side = s.lower >= s.upper ? "onderste" : "bovenste";
    const other = side === "onderste" ? "bovenste" : "onderste";
    const notes = [];
    notes.push(
      big >= 0.7
        ? `${pct(s.lower)}/${pct(s.upper)}: de koers zit vooral in de ${side} helft. Die kant gaat traag; door de ${other} helft gaat hij meestal snel. Reken daar op snelle TP's en minder triggers.`
        : `${pct(s.lower)}/${pct(s.upper)}: de koers verdeelt zijn tijd redelijk over beide helften.`
    );
    for (const [k, nm] of [["high", "high"], ["low", "low"]]) {
      const e = s.edge[k];
      if (!e.dev && !e.sfp) continue;
      notes.push(
        `Range ${nm}: ${e.dev} deviatie${e.dev === 1 ? "" : "s"}, ${e.sfp} swing failure${e.sfp === 1 ? "" : "s"}${e.bigSfp ? `, waarvan ${e.bigSfp} met een grote wick (die rand is lastiger: je stop wordt groot)` : ""}.${e.dev > e.sfp ? " Meer deviaties dan swing failures: goed tradebaar." : ""}`
      );
    }
    if (s.avgLeg !== null)
      notes.push(
        s.avgLeg <= 3
          ? `Van rand naar rand gaat het snel (gemiddeld ${s.avgLeg.toLocaleString("nl-NL", { maximumFractionDigits: 1 })} dagen): minder gunstig, je krijgt weinig tijd voor een trigger.`
          : `Van rand naar rand duurt gemiddeld ${s.avgLeg.toLocaleString("nl-NL", { maximumFractionDigits: 1 })} dagen: rustige prijsontwikkeling, dat traden we liever.`
      );
    return `<div class="wk-stats"><strong class="small">Range-analyse</strong><ul class="small">${notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul></div>`;
  }

  // ---------- Acties ----------
  function update(fn) {
    const week = W.ensure(viewKey);
    fn(week);
    W.save(week);
    return week;
  }
  async function detectPairs(root, idx) {
    busy = true;
    render(root);
    const week = W.ensure(viewKey);
    const targets = idx === undefined ? week.pairs.map((_, i) => i) : [idx];
    for (const i of targets) {
      const p = week.pairs[i];
      try {
        const d = await W.detect(p.symbol);
        update((w) => {
          const q = w.pairs[i];
          if (!q || q.symbol !== p.symbol) return;
          q.last = d.last ?? q.last;
          q.lastAt = Date.now();
          q.error = d.error || "";
          if (d.htf) q.htf = d.htf;
          q.h1 = d.h1 || q.h1 || null;
          q.m15 = d.m15 || q.m15 || null;
          q.options = d.options || [];
          q.impulse = d.impulse || null;
          W.mergeTriggers(w, q);
        });
      } catch (e) {
        update((w) => {
          if (w.pairs[i]) w.pairs[i].error = String(e.message || e);
        });
      }
    }
    busy = false;
    render(root);
  }

  function bind(root, week, prevKey) {
    const $ = (s) => root.querySelector(s);
    root.querySelectorAll("[data-wk]").forEach((b) =>
      b.addEventListener("click", () => {
        viewKey = b.dataset.wk === "plan" ? W.planKey() : W.shiftKey(viewKey, +b.dataset.wk);
        render(root);
      })
    );
    $("#wk-delete") &&
      $("#wk-delete").addEventListener("click", () => {
        if (!confirm(`Het weekplan van ${W.label(viewKey)} verwijderen?`)) return;
        W.remove(viewKey);
        render(root);
      });

    // 1. Terugblik
    $("#rv-save").addEventListener("click", () => {
      const pw = W.ensure(prevKey);
      pw.review = { met: $("#rv-met").value, good: $("#rv-good").value.trim(), better: $("#rv-better").value.trim(), savedAt: Date.now() };
      W.save(pw);
      if (!W.get(viewKey)) W.save(W.ensure(viewKey));
      render(root);
    });

    // 2. Ranges
    $("#wk-detect").addEventListener("click", () => detectPairs(root));
    root.querySelectorAll("[data-redetect]").forEach((b) => b.addEventListener("click", () => detectPairs(root, +b.dataset.redetect)));
    $("#wk-add") &&
      $("#wk-add").addEventListener("change", (e) => {
        const sym = e.target.value;
        if (!sym) return;
        update((w) => w.pairs.push({ symbol: sym, htf: null, h1: null, m15: null, bias: "", note: "" }));
        detectPairs(root, W.ensure(viewKey).pairs.length - 1);
      });
    root.querySelectorAll("[data-delpair]").forEach((b) =>
      b.addEventListener("click", () => {
        const i = +b.dataset.delpair;
        update((w) => {
          const [p] = w.pairs.splice(i, 1);
          if (p) w.triggers = (w.triggers || []).filter((t) => t.symbol !== p.symbol);
        });
        render(root);
      })
    );
    root.querySelectorAll("[data-lvl]").forEach((inp) =>
      inp.addEventListener("change", () => {
        const [i, k, side] = inp.dataset.lvl.split("|");
        update((w) => {
          const p = w.pairs[+i];
          if (!p) return;
          const cur = p[k] || { tf: k === "htf" ? "1d" : k === "h1" ? "1h" : "15m" };
          cur[side] = isNum(inp.value) ? +inp.value : null;
          cur.edited = true;
          if (k === "htf" && !cur.source) cur.source = "zelf ingevuld";
          p[k] = isNum(cur.high) || isNum(cur.low) ? cur : null;
          if (p[k] && isNum(p[k].high) && isNum(p[k].low) && p[k].high < p[k].low) [p[k].high, p[k].low] = [p[k].low, p[k].high];
          W.mergeTriggers(w, p);
        });
        render(root);
      })
    );
    root.querySelectorAll("[data-opt]").forEach((b) =>
      b.addEventListener("click", () => {
        const [i, k] = b.dataset.opt.split("|").map(Number);
        update((w) => {
          const p = w.pairs[i];
          const o = p && (p.options || [])[k];
          if (!o) return;
          p.htf = { ...o };
          W.mergeTriggers(w, p);
        });
        render(root);
      })
    );
    root.querySelectorAll("[data-tradetf]").forEach((sel) =>
      sel.addEventListener("change", () =>
        update((w) => {
          if (w.pairs[+sel.dataset.tradetf]) w.pairs[+sel.dataset.tradetf].tradeTf = sel.value;
        })
      )
    );
    root.querySelectorAll("[data-focus]").forEach((b) =>
      b.addEventListener("click", () => {
        update((w) => {
          const p = w.pairs[+b.dataset.focus];
          if (p) p.focus = !p.focus;
        });
        render(root);
      })
    );
    $("#wk-macro") &&
      $("#wk-macro").addEventListener("click", async () => {
        const btn = $("#wk-macro");
        btn.disabled = true;
        btn.textContent = "Ophalen…";
        const list = await W.macro();
        update((w) => (w.macro = { at: Date.now(), list }));
        render(root);
      });
    root.querySelectorAll("[data-bias]").forEach((sel) =>
      sel.addEventListener("change", () => {
        update((w) => {
          if (w.pairs[+sel.dataset.bias]) w.pairs[+sel.dataset.bias].bias = sel.value;
        });
        render(root);
      })
    );
    root.querySelectorAll("[data-note]").forEach((ta) =>
      ta.addEventListener("change", () =>
        update((w) => {
          if (w.pairs[+ta.dataset.note]) w.pairs[+ta.dataset.note].note = ta.value;
        })
      )
    );

    // 3. Nieuws
    $("#ev-fetch").addEventListener("click", async () => {
      const msg = $("#ev-msg");
      msg.textContent = "Kalender ophalen…";
      try {
        const list = await W.fetchEvents();
        update((w) => W.mergeEvents(w, list));
        render(root);
      } catch (e) {
        msg.innerHTML = `<span class="neg">Kalender ophalen lukt niet: ${esc(e.message)}.</span> ${
          window.tdDesktop ? "Installeer de nieuwste .dmg, of" : "Gebruik de Mac-app of de preview, of"
        } check het nieuws op ForexFactory en vink “Ik heb het nieuws zelf gecheckt” aan.`;
      }
    });
    $("#ev-none").addEventListener("change", (e) => {
      update((w) => (w.noNews = e.target.checked));
      render(root);
    });
    $("#ev-add").addEventListener("click", () => {
      const title = $("#ev-title").value.trim(), d = $("#ev-date").value;
      if (!title || !d) return alert("Vul een titel en datum/tijd in.");
      update((w) => {
        w.events = [...(w.events || []), { id: "own|" + Date.now(), title, date: new Date(d).toISOString(), impact: $("#ev-impact").value, country: "", custom: true }].sort((a, b) => String(a.date).localeCompare(String(b.date)));
      });
      render(root);
    });
    root.querySelectorAll("[data-delev]").forEach((b) =>
      b.addEventListener("click", () => {
        update((w) => (w.events = (w.events || []).filter((e) => e.id !== b.dataset.delev)));
        render(root);
      })
    );

    // 4. Triggers
    root.querySelectorAll("[data-trig]").forEach((c) =>
      c.addEventListener("change", () => {
        update((w) => {
          const t = (w.triggers || []).find((x) => x.id === c.dataset.trig);
          if (!t) return;
          t.active = c.checked;
          if (c.checked) {
            t.armedAt = Date.now();
            t.hitAt = null;
          }
        });
        render(root);
      })
    );
    root.querySelectorAll("[data-rearm]").forEach((b) =>
      b.addEventListener("click", () => {
        update((w) => {
          const t = (w.triggers || []).find((x) => x.id === b.dataset.rearm);
          if (t) Object.assign(t, { active: true, hitAt: null, armedAt: Date.now() });
        });
        render(root);
      })
    );
    const setAll = (pred) => {
      update((w) => {
        for (const t of w.triggers || []) {
          const on = pred(t);
          if (on && !t.active) Object.assign(t, { armedAt: Date.now(), hitAt: null });
          t.active = on;
        }
      });
      render(root);
    };
    $("#tr-all-on") && $("#tr-all-on").addEventListener("click", () => setAll(() => true));
    $("#tr-htf") && $("#tr-htf").addEventListener("click", () => setAll((t) => t.tf === "htf"));
    $("#tr-copy") &&
      $("#tr-copy").addEventListener("click", async () => {
        const w = W.ensure(viewKey);
        const txt = [W.label(viewKey), ...w.pairs.flatMap((p) => (w.triggers || []).filter((t) => t.symbol === p.symbol && t.active).map((t) => `${shortSym(p.symbol)} · ${t.label}: ${price(t.price)}`))].join("\n");
        try {
          await navigator.clipboard.writeText(txt);
          $("#tr-msg").textContent = "Gekopieerd. Zet ze in TradingView met Alert → Crossing.";
        } catch {
          $("#tr-msg").textContent = "Kopiëren lukt niet in deze omgeving.";
        }
      });

    // 5. Doelen
    $("#g-save").addEventListener("click", () => {
      const rules = {};
      root.querySelectorAll("[data-rule]").forEach((c) => (rules[c.dataset.rule] = c.checked));
      update((w) => {
        w.goals = {
          maxTrades: isNum($("#g-trades").value) ? +$("#g-trades").value : null,
          riskPct: isNum($("#g-risk").value) ? +$("#g-risk").value : null,
          maxLossR: isNum($("#g-loss").value) ? +$("#g-loss").value : null,
          hoursPerDay: isNum($("#g-hours").value) ? +$("#g-hours").value : null,
          rules,
          focus: $("#g-focus").value.trim(),
          text: $("#g-text").value.trim(),
        };
        w.status = "klaar";
      });
      render(root);
      window.scrollTo(0, 0);
    });
    $("#g-reopen") &&
      $("#g-reopen").addEventListener("click", () => {
        update((w) => (w.status = "concept"));
        render(root);
      });
  }

  // Kleine samenvatting voor andere pagina's (bijv. het tradeformulier).
  function reminderHTML(symbol) {
    const week = W.get(W.currentKey());
    if (!week || week.status !== "klaar") return "";
    const res = W.results(week.key);
    const g = week.goals || {};
    const p = week.pairs.find((x) => x.symbol === symbol);
    const bias = p ? (BIAS.find(([k]) => k === p.bias) || [, ""])[1] : "";
    const left = g.maxTrades ? g.maxTrades - res.trades : null;
    const stop = g.maxLossR && res.totalR <= -g.maxLossR;
    return `<div class="review-lesson ${stop || (left !== null && left <= 0) ? "neg" : "info"} wk-remind"><strong>Weekplan:</strong> ${
      stop ? `weekverlies bereikt (${r(res.totalR)}). Je plan zegt: stoppen tot zondag.` : left !== null ? (left > 0 ? `nog ${left} trade${left === 1 ? "" : "s"} deze week.` : "je trades voor deze week zijn op.") : ""
    } ${p ? `${esc(shortSym(symbol))}: ${esc(bias || "geen plan gekozen")}.` : symbol ? `${esc(shortSym(symbol))} staat niet in je weekplan.` : ""} <a href="#/week">Bekijk je week</a></div>`;
  }

  TD.views = TD.views || {};
  TD.views.week = { render, teardown, reminderHTML };
})(window.TD);

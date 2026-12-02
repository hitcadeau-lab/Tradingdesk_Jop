// Kleine hulpfuncties: HTML-escaping, opmaak van getallen en datums.
window.TD = window.TD || {};

(function (TD) {
  function esc(v) {
    return String(v ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function money(v, cur) {
    if (v === null || v === undefined || isNaN(v)) return "—";
    const c = cur ?? TD.store.getSettings().currency;
    const sign = v < 0 ? "-" : "";
    return sign + c + Math.abs(v).toLocaleString("nl-NL", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function pct(v, digits = 1) {
    if (v === null || v === undefined || isNaN(v)) return "—";
    return (v * 100).toLocaleString("nl-NL", { minimumFractionDigits: digits, maximumFractionDigits: digits }) + "%";
  }

  function num(v, digits = 2) {
    if (v === null || v === undefined || v === "" || isNaN(v)) return "—";
    if (!isFinite(v)) return "∞";
    return (+v).toLocaleString("nl-NL", { maximumFractionDigits: digits });
  }

  function r(v) {
    if (v === null || v === undefined || isNaN(v)) return "—";
    return (v >= 0 ? "" : "-") + Math.abs(v).toFixed(2) + "R";
  }

  function date(v, withTime) {
    if (!v) return "—";
    const d = new Date(v);
    if (isNaN(d)) return v;
    return d.toLocaleString("nl-NL", withTime
      ? { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }
      : { day: "2-digit", month: "short", year: "numeric" });
  }

  // Prijs met een passend aantal decimalen (geen "346,470001").
  function price(v) {
    if (v === null || v === undefined || v === "" || isNaN(v)) return "—";
    const a = Math.abs(+v);
    const d = a >= 1000 ? 2 : a >= 10 ? 2 : a >= 1 ? 4 : a >= 0.01 ? 5 : 8;
    return (+v).toLocaleString("nl-NL", { maximumFractionDigits: d });
  }

  // Korte tijdstempel: "23 nov 14:00" (met jaar als het niet dit jaar is).
  function stamp(v) {
    if (!v) return "—";
    const d = new Date(v);
    if (isNaN(d)) return "—";
    const sameYear = d.getFullYear() === new Date().getFullYear();
    return d.toLocaleString("nl-NL", { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }), hour: "2-digit", minute: "2-digit" });
  }

  // "BINANCE:BTCUSDT" -> "BTCUSDT"
  function shortSym(s) {
    // Kraken-perpetuals: "KRAKEN:PF_XBTUSD" → "BTC", "KRAKEN:PF_AMZNXUSD" → "AMZNx".
    const k = window.TD.markets && window.TD.markets.short(s);
    return k || String(s || "").split(":").pop();
  }

  function signClass(v) {
    return v > 0 ? "pos" : v < 0 ? "neg" : "";
  }

  // Huidige datum/tijd in het formaat van <input type="datetime-local">.
  function nowLocal() {
    const d = new Date();
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().slice(0, 16);
  }

  function download(filename, text, type) {
    // In de Mac-app: een echt "Bewaar als"-venster.
    if (window.tdDesktop) {
      window.tdDesktop.saveFile(filename, text);
      return;
    }
    const blob = new Blob([text], { type: type || "text/plain" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 0);
  }

  // Verklein een geüploade afbeelding zodat hij in de browseropslag past.
  function compressImage(file, maxSize = 1280, quality = 0.8) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = reject;
      reader.onload = () => {
        const img = new Image();
        img.onerror = reject;
        img.onload = () => {
          const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
          const c = document.createElement("canvas");
          c.width = Math.round(img.width * scale);
          c.height = Math.round(img.height * scale);
          c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
          resolve(c.toDataURL("image/jpeg", quality));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  // Candlekleuren: groen/rood of neutraal (wit/grijs), volgens Instellingen → Trading.
  const neutral = () => !!(TD.store && TD.store.getSettings().candles === "neutral");
  function candleColors() {
    return neutral() ? { up: "#e6e8ec", down: "#6b7280", upBorder: "#e6e8ec", downBorder: "#9aa1ad" } : { up: "#26a69a", down: "#ef5350", upBorder: "#26a69a", downBorder: "#ef5350" };
  }
  // Opties voor addCandlestickSeries (TradingView Lightweight Charts).
  function candleSeries() {
    const c = candleColors();
    return { upColor: c.up, downColor: c.down, wickUpColor: c.upBorder, wickDownColor: c.downBorder, borderUpColor: c.upBorder, borderDownColor: c.downBorder, borderVisible: neutral() };
  }
  // SVG-grafieken (Leerschool) volgen een klasse op <body>.
  function applyCandleStyle() {
    if (typeof document !== "undefined" && document.body) document.body.classList.toggle("neutral-candles", neutral());
  }
  TD.util = { candleColors, candleSeries, applyCandleStyle, esc, money, pct, num, price, stamp, r, date, shortSym, signClass, nowLocal, download, compressImage };
})(window.TD);

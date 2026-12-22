(function () {
  "use strict";
  var meta = function (n) { var m = document.querySelector('meta[name="' + n + '"]'); return m ? m.content : ""; };
  var API = meta("hutsgo-api");
  var LANG = meta("hutsgo-lang") || "ja";
  var each = function (list, fn) { Array.prototype.forEach.call(list, fn); };

  // ---- KPI events. Own endpoint on XServer (API_URL) first; Plausible / GA4 / Umami if present.
  function track(name, props) {
    props = props || {};
    props.lang = LANG;
    if (API && navigator.sendBeacon) {
      var payload = { ev: name, lang: LANG, hut: props.hut || "", trail: props.trail || "",
                      page: location.pathname, ref: document.referrer };
      navigator.sendBeacon(API + "/track.php", new Blob([JSON.stringify(payload)], { type: "text/plain" }));
    }
    if (window.plausible) window.plausible(name, { props: props });
    if (window.gtag) window.gtag("event", name, props);
    if (window.umami) window.umami.track(name, props);
    if (!API && !window.plausible && !window.gtag && !window.umami) console.debug("[track]", name, props);
  }
  var pageHut = /\/huts\/([a-z0-9_]+)\/$/.exec(location.pathname);
  // 埋め込みの 3D（トップのカード・/movie/ の見本）はページの表示に数えない
  if (!/[?&]embed=1/.test(location.search)) track("pageview", { hut: pageHut ? pageHut[1] : "" });
  document.addEventListener("click", function (e) {
    var a = e.target.closest("[data-track]");
    if (!a) return;
    var ev = a.dataset.track;
    track(/^(official_site|reservation|phone|access)$/.test(ev) ? "outbound_" + ev : ev,
          { hut: a.dataset.hut || "", trail: a.dataset.trail || "" });
    if (a.tagName === "BUTTON" && a.dataset.done) { a.textContent = a.dataset.done; a.disabled = true; }
  });

  // ---- profile marker <-> timeline card sync (anchors work without it)
  function syncMarker() {
    var id = location.hash.slice(1);
    each(document.querySelectorAll(".pm.is-current"), function (a) { a.classList.remove("is-current"); });
    if (!id) return;
    var m = document.querySelector('.pm[href="#' + id + '"]');
    if (m) { m.classList.add("is-current"); track("profile_marker", {}); }
  }
  window.addEventListener("hashchange", syncMarker);
  syncMarker();

  // ---- season status for a chosen date
  function status(el, date) {
    var s = el.dataset.status;
    if (!s) return null;
    if (s === "year_round") return "open";
    if (s === "closed_this_year") return "off";
    if (s === "open" && el.dataset.open && el.dataset.close)
      return date >= el.dataset.open && date <= el.dataset.close ? "open" : "closed";
    return null;
  }
  var SEASON = LANG === "en"
    ? { open: "Open on this date", closed: "Outside the season on this date", off: "Closed this year" }
    : { open: "この日は営業中", closed: "この日は営業期間外", off: "今年は休業" };
  function paint(date) {
    each(document.querySelectorAll("[data-plan-date] [data-status]"), function (el) {
      var st = status(el, date);
      var badge = el.querySelector("[data-season-badge]");
      if (!badge) return;
      badge.className = "season-badge" + (st ? " season-" + st : "");
      badge.textContent = st ? SEASON[st] : "";
    });
  }
  var dateInput = document.getElementById("plan-date");
  if (dateInput) {
    paint(dateInput.value);
    dateInput.addEventListener("change", function () { paint(dateInput.value); track("change_date", {}); });
  }

  // ---- ルートページ「いつ泊まれる？」: 見ている人の今日で、線の位置・営業中の色・「今日◯軒」を付け直す
  var when = document.getElementById("d-when");
  if (when) {
    var d0 = new Date(), today = d0.getFullYear() + "-" + ("0" + (d0.getMonth() + 1)).slice(-2) + "-" + ("0" + d0.getDate()).slice(-2);
    var rows = when.querySelectorAll(".gantt-rows li"), k = 0;
    each(rows, function (li) {
      var st = status(li, today) === "open";
      li.classList.toggle("is-now", st);
      if (st) k++;
    });
    var lead = when.querySelector("[data-when-lead]");
    var dd = (d0.getMonth() + 1) + "/" + d0.getDate();
    lead.textContent = (k ? lead.dataset.fmt : lead.dataset.none).replace("{d}", dd).replace("{n}", lead.dataset.n).replace("{k}", k);
    var line = when.querySelector(".gantt-today"), box = when.querySelector(".gantt");
    var w0 = new Date(when.dataset.w0 + "T00:00:00"), w1 = new Date(when.dataset.w1 + "T00:00:00");
    // 営業期間のデータは 2026 年。月日だけを 2026 年の横軸に置く
    var t0 = new Date(w0.getFullYear(), d0.getMonth(), d0.getDate());
    var frac = (t0 - w0) / (w1 - w0 + 864e5);
    var placeLine = function () {
      var tr = when.querySelector(".gantt-track");
      if (!tr || frac < 0 || frac > 1) { line.hidden = true; return; }
      var a = box.getBoundingClientRect(), b = tr.getBoundingClientRect();
      line.style.left = (b.left - a.left + frac * b.width) + "px";
      line.hidden = false;
    };
    placeLine();
    window.addEventListener("resize", placeLine);
  }

  // ---- contribution form: only shown when an API endpoint is configured
  var contrib = document.getElementById("contrib");
  if (contrib && API) {
    contrib.hidden = false;
    var form = contrib.querySelector("form");
    var out = form.querySelector(".contrib-out");
    var MSG = LANG === "en"
      ? { need: "Please fill in either a facility or a note.", sending: "Sending…",
          thanks: "Received. We will check it before publishing. Thank you.",
          failed: "Could not send. ", retry: "Please try again in a moment." }
      : { need: "設備かひとことのどちらかを入れてください。", sending: "送信中…",
          thanks: "受け取りました。確認してから掲載します。ありがとうございます。",
          failed: "送れませんでした。", retry: "時間をおいてもう一度お試しください。" };
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var fd = new FormData(form);
      fd.append("hut", form.dataset.hut);
      fd.append("lang", LANG);
      if (!fd.get("body") && !fd.get("toilet") && !fd.get("water") && !fd.get("charging") && !fd.get("payment") && !fd.get("shower")) {
        out.className = "contrib-out is-error"; out.textContent = MSG.need; return;
      }
      var btn = form.querySelector("[type=submit]");
      btn.disabled = true; out.className = "contrib-out"; out.textContent = MSG.sending;
      fetch(API + "/post.php", { method: "POST", body: fd }).then(function (r) { return r.json(); }).then(function (j) {
        if (!j.ok) throw new Error(j.error || "error");
        out.textContent = MSG.thanks;
        track("post_submit", { hut: form.dataset.hut });
        form.reset();
      }).catch(function (err) {
        out.className = "contrib-out is-error";
        var known = err.message && err.message !== "error" && err.message !== "Failed to fetch";
        out.textContent = MSG.failed + (known ? err.message : MSG.retry);
      }).then(function () { btn.disabled = false; });
    });
  }

  // ---- filter page
  var dataEl = document.getElementById("hut-data");
  if (!dataEl) return;
  var huts = JSON.parse(dataEl.textContent);
  var base = dataEl.dataset.base || "";
  var L = JSON.parse(dataEl.dataset.i18n || "{}");
  var filter = document.getElementById("filter");
  var results = document.getElementById("results");
  var count = document.getElementById("count");
  var priceOut = document.getElementById("price-out");
  var yen = function (n) { return "¥" + String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ","); };
  var m = /[?&]area=([a-z_]+)/.exec(location.search);
  if (m) each(filter.querySelectorAll("[name=area]"), function (c) { c.checked = c.value === m[1]; });

  function openOn(h, date) {
    if (h.status === "year_round") return true;
    if (h.status === "open" && h.open && h.close) return date >= h.open && date <= h.close;
    return false;
  }
  function val(name) { var el = filter.querySelector("[name=" + name + "]"); return el ? el.value : ""; }
  function checked(name) { var o = []; each(filter.querySelectorAll("[name=" + name + "]:checked"), function (c) { o.push(c.value); }); return o; }
  function render() {
    var date = val("date"), plan = val("plan"), max = Number(val("price")),
        areas = checked("area"), tents = checked("tents").length > 0;
    priceOut.textContent = max >= 20000 ? L.any : yen(max);
    var list = huts.filter(function (h) {
      if (areas.indexOf(h.area_id) < 0) return false;
      if (date && !openOn(h, date)) return false;
      var p = h[plan];
      if (plan === "tent" && p == null) return false;
      if (p != null && max < 20000 && p > max) return false;
      if (tents && !h.tents) return false;
      return true;
    }).sort(function (a, b) { return (a[plan] || 1e9) - (b[plan] || 1e9); });
    count.textContent = list.length ? L.count.replace("{n}", list.length) : "";
    results.innerHTML = list.length ? list.map(function (h) {
      var p = h[plan];
      var planName = { two: L.two, none: L.noMeal, tent: L.tent }[plan];
      var period = h.open ? h.open.slice(5).replace("-", "/") + "〜" + h.close.slice(5).replace("-", "/")
                          : (h.status === "year_round" ? L.yearRound : "");
      var meta = [h.area, h.elev ? yen(h.elev).slice(1) + "m" : L.elevUnknown,
                  h.tents ? L.tents.replace("{n}", h.tents) : "", period].filter(Boolean);
      return '<li><a class="hut-item" href="' + base + '/huts/' + h.id + '/">'
        + '<span class="main"><span class="name">' + h.name + '<span class="dot dot-' + h.conf + '"></span></span>'
        + '<span class="meta">' + meta.join("　") + '</span></span>'
        + '<span class="price">' + (p != null ? yen(p) : L.unknown) + '<small>' + planName + '</small></span>'
        + '</a></li>';
    }).join("") : '<li class="empty">' + L.none + '</li>';
  }
  filter.addEventListener("input", render);
  filter.addEventListener("change", render);
  render();
})();

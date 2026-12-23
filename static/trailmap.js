/* ルートページの「断面図 ⇄ 地図」。地図は map.js を使い、そのルートの小屋だけを出す。
   線は小屋と登山口を順に結んだ目安（登山道そのものではない旨はページに書く）。 */
(function () {
  "use strict";
  var box = document.getElementById("trail-map");
  var sw = document.querySelector(".viewswitch");
  if (!box || !sw || !window.HutsGoMap) return;

  var meta = function (n) { var m = document.querySelector('meta[name="' + n + '"]'); return m ? m.content : ""; };
  var LANG = meta("hutsgo-lang") || "ja";
  var BASE = location.pathname.replace(/\/trails\/.*$/, "");
  if (LANG === "en") BASE = BASE.replace(/\/en$/, "");
  var T = window.HUTSGO_PLAN_STRINGS || {};

  var ids = (box.dataset.huts || "").split(",").filter(Boolean);
  var line = (box.dataset.line || "").split(";").filter(Boolean).map(function (p) {
    var a = p.split(",");
    return { lat: Number(a[0]), lon: Number(a[1]) };
  });
  var api = null, hutsP = null;
  // 小屋の位置: 公開データ（huts.json）に、OpenStreetMap から引いた位置（huts-osm.json、ODbL）を足す（docs/REGIONS.md）
  function hutsJson() {
    return hutsP || (hutsP = Promise.all([
      fetch(BASE + "/data/huts.json").then(function (r) { return r.json(); }),
      fetch(BASE + "/data/huts-osm.json").then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
    ]).then(function (v) {
      var op = (v[1] && v[1].huts) || {};
      v[0].forEach(function (h) {
        var o = op[h.id];
        if (!o) return;
        h.location = h.location || {};
        if (o.lat != null && h.location.lat == null) { h.location.lat = o.lat; h.location.lon = o.lon; }
        if (o.elevation_m != null && h.location.elevation_m == null) h.location.elevation_m = o.elevation_m;
      });
      return v[0];
    }));
  }

  function show(view) {
    var isMap = view === "map", is3d = view === "3d", box3 = document.getElementById("trail-3d");
    box.hidden = !isMap;
    if (box3) box3.hidden = !is3d;
    document.getElementById("trail-map-note").hidden = !(isMap || is3d);
    var fig = document.querySelector("figure.profile");
    if (fig) fig.hidden = isMap || is3d;
    if (is3d) { show3d(box3); }
    var scrub = document.getElementById("trail-scrub");
    if (scrub) scrub.hidden = !is3d;
    sw.querySelectorAll("[data-trailview]").forEach(function (b) {
      b.setAttribute("aria-selected", String(b.dataset.trailview === view));
    });
    if (!isMap) return;
    if (api) { api.redraw(); return; }
    hutsJson().then(function (all) {
      var huts = all.filter(function (h) { return ids.indexOf(h.id) >= 0; });
      api = window.HutsGoMap.create(box, {
        huts: huts,
        lang: LANG,
        lines: line.length > 1 ? [line] : [],
        source: box.dataset.region === "world" ? "topo" : "gsi",
        strings: T,
        nameOf: function (h) {
          var n = h.name || {};
          return LANG === "en" ? (n.en || n.ja || h.id) : (n.ja || n.en || h.id);
        },
        onPick: function (id) { location.href = BASE + (LANG === "en" ? "/en" : "") + "/huts/" + id + "/"; }
      });
    });
  }

  // ---- 地図（3D）: 地図の部品（MapLibre）は押したときだけ読む。航空写真と標高は国土地理院、道は地図の線と同じ
  var map3d = null, VER = "5.24.0";
  function loadLib() {
    if (window.maplibregl) return Promise.resolve();
    return new Promise(function (ok, ng) {
      var css = document.createElement("link"); css.rel = "stylesheet"; css.href = "https://cdn.jsdelivr.net/npm/maplibre-gl@" + VER + "/dist/maplibre-gl.css";
      document.head.appendChild(css);
      var sc = document.createElement("script"); sc.src = "https://cdn.jsdelivr.net/npm/maplibre-gl@" + VER + "/dist/maplibre-gl.js";
      sc.onload = ok; sc.onerror = ng; document.head.appendChild(sc);
    });
  }
  var L = LANG === "en"
    ? { next: "next: {n} in {t}", arrive: "finish: {n}", home: "Back to the whole route", hut: "Mountain hut", th: "Trailhead", peak: "Summit / pass", elev: "Elevation", season: "Open in 2026", yr: "Year-round",
        two: "Dinner & breakfast", tent: "Tent site", unk: "Not confirmed", from: "from ", chk: "Checked ", page: "Hut page →", thpage: "Trailhead page →" }
    : { next: "次は {n} まで {t}", arrive: "{n} に着く", home: "ルート全体に戻る", hut: "山小屋", th: "登山口", peak: "山頂・峠", elev: "標高", season: "2026年の営業", yr: "通年",
        two: "1泊2食", tent: "テント", unk: "未確認", from: "", chk: "確認 ", page: "小屋のページ →", thpage: "登山口のページ →" };
  function md(d) { var a = String(d).split("-"); return Number(a[1]) + "/" + Number(a[2]); }
  function yen(r) { return r ? (r.is_from_price ? L.from : "") + "¥" + Number(r.price).toLocaleString() + (r.is_from_price && LANG !== "en" ? "〜" : "") : L.unk; }
  function escH(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  // 料金・営業は確認日と、公式で確かめたかどうかを添える（null は「未確認」。推測で埋めない）
  function popHtml(p, h) {
    var rows = [], foot = "", pre = BASE + (LANG === "en" ? "/en" : "");
    rows.push("<dt>" + L.elev + "</dt><dd>" + (p.e ? Number(p.e).toLocaleString() + " m" : L.unk) + "</dd>");
    if (p.k === "hut") {
      if (h) {
        var s = h.season_2026, rates = h.rates_2026 || [];
        var rt = function (k) { return rates.filter(function (r) { return r.plan === k; })[0]; };
        rows.push("<dt>" + L.season + "</dt><dd>" + (!s || !s.status ? L.unk : s.status === "year_round" ? L.yr
          : (s.open_date && s.close_date ? md(s.open_date) + "〜" + md(s.close_date) : (s.note ? escH(s.note) : L.unk))) + "</dd>");
        rows.push("<dt>" + L.two + "</dt><dd>" + yen(rt("two_meals")) + "</dd>");
        if (rt("tent")) rows.push("<dt>" + L.tent + "</dt><dd>" + yen(rt("tent")) + "</dd>");
        var pv = (rt("two_meals") || {}).provenance || (s || {}).provenance || h.provenance || {};
        if (pv.last_verified_at) foot = '<p class="t3d-pop-src">' + L.chk + escH(pv.last_verified_at) + (pv.confidence === "verified" ? "" : "（" + L.unk + "）") + "</p>";
      }
      foot += '<a class="t3d-pop-go" href="' + pre + "/huts/" + escH(p.id) + '/">' + L.page + "</a>";
    } else if (p.k === "th" && p.id) {
      foot = '<a class="t3d-pop-go" href="' + pre + "/trailheads/" + escH(p.id) + '/">' + L.thpage + "</a>";
    }
    return '<p class="t3d-pop-k">' + L[p.k] + '</p><p class="t3d-pop-n">' + escH(p.n) + '</p><dl class="t3d-pop-dl">' + rows.join("") + "</dl>" + foot;
  }
  // ---- 3D の下のスライダー: 歩き始めて何分でどこにいるか。▶ で頭から流す
  function fmtMin(v) {
    v = Math.max(0, Math.round(v / 5) * 5);
    var h = Math.floor(v / 60), mm = v % 60;
    if (LANG === "en") return h ? h + "h" + (mm ? String(mm).padStart(2, "0") : "") : mm + " min";
    return h ? h + "時間" + (mm ? mm + "分" : "") : mm + "分";
  }
  function setupScrub(m) {
    var box = document.getElementById("trail-scrub");
    if (!box) return;
    var tr;
    try { tr = JSON.parse(box.dataset.route); } catch (e) { return; }
    var P = tr.p, S = tr.s, END = P[P.length - 1][4];
    var range = box.querySelector("input"), out = box.querySelector(".t3d-read"), btn = box.querySelector(".t3d-play");
    range.max = String(Math.round(END));
    var ticks = box.querySelector(".t3d-ticks");
    S.forEach(function (s) {
      if (s.m <= 0 || s.m >= END) return;
      var i = document.createElement("i");
      i.className = "k-" + s.k; i.style.left = (s.m / END * 100) + "%"; i.title = s.n;
      ticks.appendChild(i);
    });
    function pt(a) { return { type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [a[1], a[0]] } }; }
    function ln(arr) { return { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: arr.map(function (a) { return [a[1], a[0]]; }) } }; }
    m.addSource("pos", { type: "geojson", data: pt(P[0]) });
    m.addSource("done", { type: "geojson", data: ln([P[0], P[0]]) });
    m.addLayer({ id: "done", type: "line", source: "done", paint: { "line-color": "#FFD166", "line-width": 5 },
                 layout: { "line-join": "round", "line-cap": "round" } }, "pts");
    m.addLayer({ id: "pos", type: "circle", source: "pos",
                 paint: { "circle-radius": 8, "circle-color": "#E4572E", "circle-stroke-color": "#fff", "circle-stroke-width": 3, "circle-pitch-alignment": "viewport" } });
    function at(t) {
      var lo = 0, hi = P.length - 1;
      while (hi - lo > 1) { var mid = (lo + hi) >> 1; if (P[mid][4] <= t) lo = mid; else hi = mid; }
      var a = P[lo], b = P[hi], f = b[4] > a[4] ? (t - a[4]) / (b[4] - a[4]) : 0;
      f = Math.max(0, Math.min(1, f));
      var ea = a[3], eb = b[3] == null ? a[3] : b[3];
      return { i: lo, lat: a[0] + (b[0] - a[0]) * f, lon: a[1] + (b[1] - a[1]) * f, km: a[2] + (b[2] - a[2]) * f,
               e: ea == null ? null : ea + (eb - ea) * f };
    }
    var sep = LANG === "en" ? " · " : "・";
    function set(t) {
      var q = at(t);
      m.getSource("pos").setData(pt([q.lat, q.lon]));
      m.getSource("done").setData(ln(P.slice(0, q.i + 1).concat([[q.lat, q.lon]])));
      var nx = S.filter(function (s) { return s.m > t + 0.5; })[0];
      out.innerHTML = "<b>" + fmtMin(t) + "</b>" + sep + q.km.toFixed(1) + " km" +
        (q.e != null ? sep + L.elev + " " + Math.round(q.e).toLocaleString() + " m" : "") + "<br>" +
        (nx ? L.next.replace("{n}", escH(nx.n)).replace("{t}", fmtMin(nx.m - t)) : L.arrive.replace("{n}", escH(S[S.length - 1].n)));
    }
    // 今の位置（分）は別に持つ。スライダーは 1 分刻みなので、そこから読み直して足すと 1 コマの進みが丸めで消えて動かない
    var playing = false, last = 0, raf = 0, pos = 0;
    function stop() { playing = false; cancelAnimationFrame(raf); btn.firstChild.textContent = "▶"; btn.setAttribute("aria-label", btn.dataset.play); }
    function frame(ts) {
      if (!playing) return;
      var dt = last ? ts - last : 0; last = ts;
      pos = Math.min(END, pos + END * dt / 20000);   // 全行程を約 20 秒で
      range.value = String(pos); set(pos);
      if (pos >= END) { stop(); return; }
      raf = requestAnimationFrame(frame);
    }
    btn.addEventListener("click", function () {
      if (playing) { stop(); return; }
      if (pos >= END) pos = 0;
      playing = true; last = 0; btn.firstChild.textContent = "❚❚"; btn.setAttribute("aria-label", btn.dataset.pause);
      raf = requestAnimationFrame(frame);
    });
    range.addEventListener("input", function () { if (playing) stop(); pos = +range.value >= +range.max ? END : +range.value; set(pos); });
    set(0);
    btn.disabled = range.disabled = false;   // 地図を読み終えるまでは押せない（押しても何も起きないため）
  }
  function show3d(el) {
    if (!el || map3d) { if (map3d && map3d.resize) map3d.resize(); return; }   // 読み込み中（"loading"）にもう一度押されても何もしない
    map3d = "loading";
    el.innerHTML = '<p class="t3d-load">' + (LANG === "en" ? "Loading the 3D map…" : "3D の地図を読み込み中…") + "</p>";
    var pts = []; try { pts = JSON.parse(el.dataset.points || "[]"); } catch (e) { pts = []; }
    var sendView = document.querySelector('[data-trailview="3d"]');
    var api = meta("hutsgo-api");
    loadLib().then(function () {
      el.innerHTML = '<p class="t3d-hint">' + (el.dataset.hint || "") + "</p>";
      var GSI = "https://cyberjapandata.gsi.go.jp/xyz/";
      // 標高の「データ無し」（湖など）は gsidem.js で岸の高さに埋める（そのままだと高さ約 8 万 m の縞が立つ）
      var GSIDEM = window.HutsGoGsiDem ? (HutsGoGsiDem.register(), "gsidem://cyberjapandata.gsi.go.jp/xyz/") : GSI;
      // 日本の外（docs/REGIONS.md）: 写真は EOxCloudless（非商用のみ）、標高は AWS Terrain Tiles、道の線は OpenStreetMap
      var world = el.dataset.region === "world";
      var dem = world
        ? { type: "raster-dem", tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"], tileSize: 256, maxzoom: 14, encoding: "terrarium",
            attribution: 'Terrain Tiles (AWS Open Data) · Route © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors' }
        : { type: "raster-dem", tiles: [GSIDEM + "dem_png/{z}/{x}/{y}.png"], tileSize: 256, maxzoom: 14, encoding: "custom",
            redFactor: 655.36, greenFactor: 2.56, blueFactor: 0.01, baseShift: 0, attribution: '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener">地理院タイル</a>' };
      var photo = world
        ? { type: "raster", tiles: ["https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025_3857/default/g/{z}/{y}/{x}.jpg"], tileSize: 256, maxzoom: 15,
            attribution: '<a href="https://s2maps.eu" target="_blank" rel="noopener">EOxCloudless 2025</a> (Contains modified Copernicus Sentinel data 2025)' }
        : { type: "raster", tiles: [GSI + "seamlessphoto/{z}/{x}/{y}.jpg"], tileSize: 256, maxzoom: 18 };
      var m = new maplibregl.Map({
        container: el, attributionControl: false, maxPitch: 80, cooperativeGestures: true, pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
        locale: LANG === "en" ? {} : { "CooperativeGesturesHandler.WindowsHelpText": "Ctrl を押しながらスクロールで拡大・縮小",
          "CooperativeGesturesHandler.MacHelpText": "⌘ を押しながらスクロールで拡大・縮小", "CooperativeGesturesHandler.MobileHelpText": "2本指で地図を動かします" },
        style: { version: 8, glyphs: "https://gsi-cyberjapan.github.io/optimal_bvmap/glyphs/{fontstack}/{range}.pbf",
          sources: { photo: photo, dem: dem,
                     hsdem: (function () { var d = Object.assign({}, dem); delete d.attribution; return d; })() },
          layers: [{ id: "photo", type: "raster", source: "photo", paint: { "raster-saturation": 0.15, "raster-contrast": 0.1 } },
                   { id: "hs", type: "hillshade", source: "hsdem", paint: { "hillshade-exaggeration": 0.25 } }],
          terrain: { source: "dem", exaggeration: 1.3 },
          sky: { "sky-color": "#9cc3e4", "horizon-color": "#e8eef2", "fog-color": "#dde6ea", "sky-horizon-blend": 0.6, "horizon-fog-blend": 0.5, "fog-ground-blend": 0.85 } },
        center: [line[0] ? line[0].lon : 137.65, line[0] ? line[0].lat : 36.3], zoom: 12, pitch: 60
      });
      map3d = m; el.hgMap = m;   // 確認用（ヘッドレスの試験から触る）
      m.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
      // 家のボタン: 回しすぎて迷ったら、最初の向き（ルート全体）に戻る
      var home = null, pop = null;
      m.addControl({
        onAdd: function () {
          var d = document.createElement("div"); d.className = "maplibregl-ctrl maplibregl-ctrl-group";
          var b = document.createElement("button"); b.type = "button"; b.className = "t3d-home";
          b.title = L.home; b.setAttribute("aria-label", L.home);
          b.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M3 11.5 12 4l9 7.5M5.5 9.8V20h4.8v-5.5h3.4V20h4.8V9.8" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>';
          b.addEventListener("click", function () { if (home) { if (pop) pop.remove(); m.flyTo(Object.assign({ duration: 1200, essential: true }, home)); } });
          d.appendChild(b); return d;
        },
        onRemove: function () {}
      }, "top-right");
      var fsc = new maplibregl.FullscreenControl();
      fsc.on("fullscreenstart", function () { m.cooperativeGestures.disable(); });
      fsc.on("fullscreenend", function () { m.cooperativeGestures.enable(); });
      m.addControl(fsc, "top-right");
      m.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-right");
      m.on("error", function (ev) { if (window.console) console.warn("[3d]", ev && ev.error && ev.error.message); });
      var coords = line.map(function (p) { return [p.lon, p.lat]; });
      if (coords.length > 1) {
        var b = coords.reduce(function (bb, c) { return bb.extend(c); }, new maplibregl.LngLatBounds(coords[0], coords[0]));
        // 真上から全体が入る位置を出し、少し引いてから傾ける（傾けたまま合わせると奥の端が切れる）
        var cam = m.cameraForBounds(b, { padding: 40, bearing: -20 }) || {};
        var pts3 = pts.map(function (p) { return [p.lon, p.lat]; }).concat(coords);
        b = pts3.reduce(function (bb, c) { return bb.extend(c); }, b);
        cam = m.cameraForBounds(b, { padding: 36, bearing: -20 }) || cam;
        home = { center: cam.center, zoom: (cam.zoom || 12) - 0.2, pitch: 50, bearing: -20 };
        m.jumpTo(home);
      }
      // 線と点は、地図の設定が読めた時点で載せる（load は写真・標高のタイルを待つので、遅い回線では 30 秒以上なにも出なかった）
      var drawn = false;
      function overlays() {
        if (drawn) return; drawn = true;
        m.addSource("route", { type: "geojson", data: { type: "Feature", geometry: { type: "LineString", coordinates: coords } } });
        m.addLayer({ id: "route-halo", type: "line", source: "route", paint: { "line-color": "#fff", "line-width": 7, "line-opacity": 0.85 }, layout: { "line-join": "round", "line-cap": "round" } });
        m.addLayer({ id: "route", type: "line", source: "route", paint: { "line-color": "#E4572E", "line-width": 4 }, layout: { "line-join": "round", "line-cap": "round" } });
        m.addSource("pts", { type: "geojson", data: { type: "FeatureCollection", features: pts.map(function (p) {
          // 地図の上は短く（「千畳敷（駒ヶ岳ロープウェイ千畳敷駅）」→「千畳敷」）。触ったときの札は正式な名前
          var lab = (p.k === "th" ? p.n.replace(/\s*[（(].*$/, "") || p.n : p.n) + (p.k === "peak" && p.e ? "\n" + Number(p.e).toLocaleString() + "m" : "");
          return { type: "Feature", properties: { i: pts.indexOf(p), k: p.k, label: (p.k === "peak" ? "▲ " : "") + lab }, geometry: { type: "Point", coordinates: [p.lon, p.lat] } };
        }) } });
        m.addLayer({ id: "pts", type: "circle", source: "pts", filter: ["!=", ["get", "k"], "peak"],
          paint: { "circle-radius": 6, "circle-color": ["match", ["get", "k"], "hut", "#2e6b4a", "#fff"], "circle-stroke-color": ["match", ["get", "k"], "hut", "#fff", "#16241d"], "circle-stroke-width": 2.5, "circle-pitch-alignment": "viewport" } });
        m.addLayer({ id: "pts-label", type: "symbol", source: "pts",
          layout: { "text-field": ["get", "label"], "text-font": ["NotoSansJP-Regular"], "text-size": 12, "text-padding": 2,
                  // 山頂を先に置き、重なる名前は上下左右のあいた方へ逃がす
                  "symbol-sort-key": ["match", ["get", "k"], "peak", 0, "hut", 1, 2],
                  "text-variable-anchor": ["bottom", "left", "right", "top"], "text-radial-offset": 0.9, "text-justify": "auto" },
          paint: { "text-color": "#fff", "text-halo-color": "rgba(0,0,0,.75)", "text-halo-width": 1.4 } });
        setupScrub(m);
        // 小屋・登山口・山頂を触ると、名前・標高・営業・料金（確認日つき）とページへのリンクを出す
        // 指の近くにある点のうち、いちばん近いもの（槍ヶ岳と山荘のように重なる所で、隣の名前を拾わない）
        function hit(pt) {
          var fs = m.queryRenderedFeatures([[pt.x - 18, pt.y - 18], [pt.x + 18, pt.y + 18]], { layers: ["pts", "pts-label"] });
          var best = null, bd = 1e9;
          fs.forEach(function (f) {
            var q = pts[f.properties.i]; if (!q) return;
            var s = m.project([q.lon, q.lat]), d = Math.hypot(s.x - pt.x, s.y - pt.y);
            if (d < bd) { bd = d; best = f; }
          });
          return best;
        }
        m.on("click", function (e) {
          var f = hit(e.point);
          if (!f) return;
          var p = pts[f.properties.i];
          if (!p) return;
          if (pop) pop.remove();
          var mine = pop = new maplibregl.Popup({ className: "t3d-pop", maxWidth: "260px", offset: 12, focusAfterOpen: false })
            .setLngLat([p.lon, p.lat]).setHTML(popHtml(p, null)).addTo(m);
          if (p.k === "hut") {
            hutsJson().then(function (all) {
              var h = all.filter(function (x) { return x.id === p.id; })[0];
              if (h && pop === mine && mine.isOpen()) mine.setHTML(popHtml(p, h));
            }).catch(function () { /* 名前と標高だけで出しておく */ });
          }
          if (sendView && api && navigator.sendBeacon) navigator.sendBeacon(api + "/track.php", new Blob([JSON.stringify({ ev: "view_3d_pin", lang: LANG, hut: p.k === "hut" ? p.id : "", trail: sendView.dataset.trail || "", page: location.pathname, ref: "" })], { type: "text/plain" }));
        });
        m.on("mousemove", function (e) { m.getCanvas().style.cursor = hit(e.point) ? "pointer" : ""; });
      }
      if (m.isStyleLoaded()) overlays(); else m.once("style.load", overlays);
    }).catch(function () {
      map3d = null;
      el.innerHTML = '<p class="t3d-load">' + (LANG === "en" ? "Could not load the 3D map." : "3D の地図を読み込めませんでした。通信を確かめてください。") + "</p>";
    });
  }

  sw.addEventListener("click", function (e) {
    var b = e.target.closest("[data-trailview]");
    if (!b) return;
    // 押して 3D を見た数（最初から 3D で開いた分は数えない）
    var api3 = meta("hutsgo-api");
    if (b.dataset.trailview === "3d" && api3 && navigator.sendBeacon) navigator.sendBeacon(api3 + "/track.php", new Blob([JSON.stringify({ ev: "view_3d", lang: LANG, hut: "", trail: b.dataset.trail || "", page: location.pathname, ref: "" })], { type: "text/plain" }));
    show(b.dataset.trailview);
  });
  // WebGL が使える端末は最初から地図（3D）。使えない端末・古いブラウザは断面図のまま
  var gl = false;
  try { var cv = window.WebGLRenderingContext && document.createElement("canvas"); gl = !!(cv && (cv.getContext("webgl2") || cv.getContext("webgl"))); } catch (e) { gl = false; }
  if (gl && document.getElementById("trail-3d")) show("3d");
})();

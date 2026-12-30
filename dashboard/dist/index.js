(function () {
  "use strict";
  var SDK = window.__HERMES_PLUGIN_SDK__;
  var REG = window.__HERMES_PLUGINS__;
  if (!SDK || !REG) return;
  var React = SDK.React, h = React.createElement, hooks = SDK.hooks;
  var NAME = "api-balance";
  var URL = "/api/plugins/" + NAME + "/balance";
  var POLL_MS = 5 * 60 * 1000;

  // ---- shared store (pill + card use one fetch)
  var store = { data: null, error: null, loading: false, subs: [] };
  function emit() { store.subs.forEach(function (f) { f(Date.now()); }); }
  function load(force) {
    if (store.loading) return;
    store.loading = true; emit();
    SDK.fetchJSON(URL + (force ? "?refresh=1" : ""))
      .then(function (d) { store.data = d; store.error = null; })
      .catch(function (e) { store.error = String((e && e.message) || e); })
      .then(function () { store.loading = false; emit(); });
  }
  var timer = null;
  function useStore() {
    var s = hooks.useState(0), set = s[1];
    hooks.useEffect(function () {
      store.subs.push(set);
      if (!store.data && !store.loading) load(false);
      if (!timer) timer = setInterval(function () { load(false); }, POLL_MS);
      var tick = setInterval(function () { set(Date.now()); }, 30000);
      return function () {
        store.subs = store.subs.filter(function (f) { return f !== set; });
        clearInterval(tick);
      };
    }, []);
    return store;
  }

  function money(v, cur) {
    if (v == null || isNaN(v)) return "--";
    var sym = cur === "USD" || !cur ? "$" : cur + " ";
    return sym + Number(v).toFixed(v >= 100 ? 0 : 2);
  }
  function ago(ts) {
    if (!ts) return "never";
    var m = Math.floor((Date.now() / 1000 - ts) / 60);
    if (m < 1) return "just now";
    if (m < 60) return m + " min ago";
    var hr = Math.floor(m / 60);
    return hr + (hr === 1 ? " hour ago" : " hours ago");
  }
  function first(st) { return st.data && st.data.providers && st.data.providers[0]; }

  // ---- card
  function ProviderCard(p, st) {
    if (p.needs_key || p.supported === false) {
      return h("div", { className: "apib-card", key: p.id },
        h("div", { className: "apib-head" },
          h("span", { className: "apib-title" }, p.label + " API"),
          h("span", { className: "apib-badge apib-off" }, h("i", null), p.needs_key ? "Key needed" : "No balance API")),
        h("div", { className: "apib-sub" }, p.needs_key
          ? "Add " + (p.key_name || "the API key") + " in Settings \u2192 Plugins \u2192 API Balance. It stays on the server."
          : (p.message || "No balance info for this provider.")),
        p.key_hint ? h("div", { className: "apib-foot" }, h("span", null, "Get a key at " + p.key_hint)) : null);
    }
    var ok = p.ok && !p.stale;
    var pct = p.percent_left != null ? p.percent_left : 0;
    return h("div", { className: "apib-card" + (p.low ? " apib-low" : ""), key: p.id },
      h("div", { className: "apib-head" },
        h("span", { className: "apib-title" }, p.label + " API"),
        h("span", { className: "apib-badge " + (ok ? "apib-live" : "apib-off") },
          h("i", null), ok ? "Live" : "Offline")),
      h("div", { className: "apib-big" }, money(p.balance, p.currency)),
      h("div", { className: "apib-sub" }, ok ? "Current balance" : (p.stale ? "Last known balance" : (p.error || "Unavailable"))),
      h("div", { className: "apib-bar" }, h("div", { style: { width: pct + "%" } })),
      h("div", { className: "apib-row" },
        h("span", null, "Used today ", h("b", null, money(p.used_today, p.currency))),
        h("span", null, p.low ? h("em", { className: "apib-tag" }, "Low soon") : null, Math.round(pct) + "% left")),
      p.extra && p.extra.diem > 0 ? h("div", { className: "apib-row apib-muted" }, h("span", null, "DIEM " + Number(p.extra.diem).toFixed(2)), h("span", null)) : null,
      h("div", { className: "apib-foot" },
        h("span", null, st.loading ? "Updating..." : "Updated " + ago(st.data && st.data.updated_at)),
        h("button", { className: "apib-btn", disabled: st.loading, onClick: function (e) { e.stopPropagation(); load(true); } },
          st.loading ? "Refreshing" : "Refresh")));
  }

  function BalanceCard() {
    var st = useStore();
    if (!st.data) {
      return h("div", { className: "apib-card" },
        h("div", { className: "apib-sub" }, st.error ? "Couldn't load balance: " + st.error : "Loading balance..."));
    }
    var ps = st.data.providers || [];
    if (!ps.length) return h("div", { className: "apib-card" }, h("div", { className: "apib-sub" }, "No provider detected."));
    return h("div", { className: "apib-grid" }, ps.map(function (p) { return ProviderCard(p, st); }));
  }

  // ---- top-bar pill with drop-down card
  function BalancePill() {
    var st = useStore();
    var o = hooks.useState(false), open = o[0], setOpen = o[1];
    var ref = hooks.useRef(null);
    hooks.useEffect(function () {
      if (!open) return;
      function off(e) { if (ref.current && !ref.current.contains(e.target)) setOpen(false); }
      document.addEventListener("mousedown", off);
      return function () { document.removeEventListener("mousedown", off); };
    }, [open]);
    var p = first(st);
    var label = p ? (p.needs_key ? p.label + " \u00b7 add key" : p.supported === false ? p.label + " \u00b7 no balance API" : p.label + " " + money(p.balance, p.currency)) : (st.error ? "Balance --" : "Balance ...");
    return h("div", { className: "apib-pillwrap", ref: ref },
      h("button", { className: "apib-pill" + (p && p.low ? " apib-low" : ""), title: "API balance", onClick: function () { setOpen(!open); } },
        h("i", { className: p && p.ok && !p.stale ? "apib-dot-on" : "apib-dot-off" }),
        label,
        p && p.low ? h("em", { className: "apib-tag" }, "Low soon") : null),
      open ? h("div", { className: "apib-pop" }, h(BalanceCard)) : null);
  }

  function Page() { return h("div", { style: { padding: 16, maxWidth: 420 } }, h(BalanceCard)); }

  REG.register(NAME, Page);
  REG.registerSlot(NAME, "header-right", BalancePill);
  REG.registerSlot(NAME, "analytics:top", function () { return h("div", { style: { maxWidth: 420, marginBottom: 16 } }, h(BalanceCard)); });
})();

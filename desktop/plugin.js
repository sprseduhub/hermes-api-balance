// API Balance — live provider balance pill + card for the Hermes web/desktop app.
// Backend: dashboard/balance_api.py. Provider keys stay on the server (Hermes secret route).
import { TITLEBAR_AREAS, COMPOSER_AREAS } from '@hermes/plugin-sdk'
import { jsx, jsxs } from 'react/jsx-runtime'
import { useEffect, useRef, useState } from 'react'

const POLL_MS = 5 * 60 * 1000
const CSS = `
.apib-pill{display:inline-flex;align-items:center;gap:6px;height:22px;font-size:11.5px;font-variant-numeric:tabular-nums;color:var(--ui-text-secondary,currentColor);cursor:pointer;padding:0 9px;border-radius:999px;background:transparent;border:1px solid color-mix(in srgb,var(--ui-text-primary,currentColor) 16%,transparent);white-space:nowrap;-webkit-app-region:no-drag}
.apib-pill:hover{background:color-mix(in srgb,var(--ui-text-primary,currentColor) 7%,transparent);color:var(--ui-text-primary,currentColor)}
.apib-dot{width:6px;height:6px;border-radius:50%;display:inline-block;background:#ef4444}
.apib-dot.on{background:#22c55e}.apib-low .apib-dot.on{background:#f59e0b}
.apib-tag{font-style:normal;font-size:10px;font-weight:600;padding:1px 6px;border-radius:999px;color:#f59e0b;background:rgba(245,158,11,.16)}
.apib-pop{position:fixed;z-index:9999;width:300px;border-radius:12px;background:var(--ui-bg-elevated,#161b22);color:var(--ui-text-primary,#e6edf3);border:1px solid color-mix(in srgb,var(--ui-text-primary,#fff) 12%,transparent);box-shadow:0 12px 32px rgba(0,0,0,.35)}
.apib-card{padding:14px 16px;font-size:13px;line-height:1.35}
.apib-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:8px}
.apib-title{font-weight:600;color:var(--ui-text-secondary,inherit)}
.apib-badge{display:inline-flex;align-items:center;gap:5px;font-size:11px;padding:2px 8px;border-radius:999px;border:1px solid color-mix(in srgb,currentColor 14%,transparent)}
.apib-badge .apib-dot.on{box-shadow:0 0 0 3px rgba(34,197,94,.18)}
.apib-big{font-size:30px;font-weight:700;letter-spacing:-.5px;font-variant-numeric:tabular-nums}
.apib-sub{font-size:12px;color:var(--ui-text-tertiary,inherit);margin-bottom:10px}
.apib-bar{height:5px;border-radius:999px;background:color-mix(in srgb,currentColor 12%,transparent);overflow:hidden}
.apib-bar>div{height:100%;border-radius:999px;background:#22c55e;transition:width .4s}
.apib-low .apib-bar>div{background:#f59e0b}
.apib-row{display:flex;justify-content:space-between;align-items:center;gap:6px;margin-top:8px;font-size:12px;font-variant-numeric:tabular-nums}
.apib-row b{font-weight:600}
.apib-foot{display:flex;justify-content:space-between;align-items:center;margin-top:12px;padding-top:10px;border-top:1px solid color-mix(in srgb,currentColor 10%,transparent);font-size:11px;color:var(--ui-text-tertiary,inherit)}
.apib-btn{font:inherit;font-size:11px;padding:3px 10px;border-radius:7px;cursor:pointer;color:var(--ui-text-primary,inherit);background:transparent;border:1px solid color-mix(in srgb,currentColor 20%,transparent)}
.apib-btn:hover{background:color-mix(in srgb,currentColor 8%,transparent)}
.apib-btn:disabled{opacity:.5;cursor:default}
.apib-model{display:block;font-weight:400;font-size:11px;color:var(--ui-text-tertiary,inherit);max-width:170px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
`

function money(v, cur) {
  if (v == null || isNaN(v)) return '--'
  const sym = !cur || cur === 'USD' ? '$' : cur + ' '
  return sym + Number(v).toFixed(v >= 100 ? 0 : 2)
}
function ago(ts) {
  if (!ts) return 'never'
  const m = Math.floor((Date.now() / 1000 - ts) / 60)
  if (m < 1) return 'just now'
  if (m < 60) return m + ' min ago'
  const h = Math.floor(m / 60)
  return h + (h === 1 ? ' hour ago' : ' hours ago')
}

function makeStore(ctx) {
  const s = { data: null, error: null, loading: false, subs: new Set(), timer: null, model: '', at: 0 }
  s.emit = () => s.subs.forEach(f => f(Date.now()))
  s.setModel = m => {
    if (!m || m === s.model) return
    s.model = m
    setTimeout(() => s.load(false), 0)
  }
  s.load = force => {
    if (s.loading) return
    s.loading = true; s.at = Date.now(); s.emit()
    const q = []
    if (force) q.push('refresh=1')
    if (s.model) q.push('model=' + encodeURIComponent(s.model))
    Promise.resolve(ctx.rest('/balance' + (q.length ? '?' + q.join('&') : ''), { timeoutMs: 30000 }))
      .then(d => { s.data = d && d.providers ? d : (d && d.data) || d; s.error = null })
      .catch(e => { s.error = String((e && e.message) || e) })
      .then(() => { s.loading = false; s.emit() })
  }
  return s
}

function useStore(store) {
  const [, set] = useState(0)
  useEffect(() => {
    store.subs.add(set)
    if (!store.data && !store.loading) store.load(false)
    if (!store.timer) store.timer = setInterval(() => store.load(false), POLL_MS)
    const tick = setInterval(() => set(Date.now()), 30000)
    return () => { store.subs.delete(set); clearInterval(tick) }
  }, [])
  return store
}

function KeyHint({ p }) {
  return jsxs('div', { children: [
    jsx('div', { className: 'apib-sub', children: 'Add ' + (p.key_name || 'the API key') + ' in Settings \u2192 Plugins \u2192 API Balance to see your ' + p.label + ' balance. It stays on the server.' }),
    jsx('div', { className: 'apib-foot', children: jsx('span', { children: p.key_hint ? 'Get a key at ' + p.key_hint : '' }) })
  ] })
}

function Head({ p, ok }) {
  return jsxs('div', { className: 'apib-head', children: [
    jsxs('span', { className: 'apib-title', children: [p.label + ' API', p.model ? jsx('span', { className: 'apib-model', children: p.model }) : null] }),
    jsxs('span', { className: 'apib-badge', children: [jsx('i', { className: 'apib-dot' + (ok ? ' on' : '') }), ok ? 'Live' : (p.needs_key ? 'Key needed' : 'Offline')] })
  ] })
}

function Card({ store, p }) {
  if (p.needs_key) return jsxs('div', { className: 'apib-card', children: [jsx(Head, { p, ok: false }), jsx(KeyHint, { p })] })
  if (p.supported === false) return jsxs('div', { className: 'apib-card', children: [jsx(Head, { p, ok: false }),
    jsx('div', { className: 'apib-sub', children: p.message || 'No balance info for this provider.' })] })
  const ok = p.ok && !p.stale
  const pct = p.percent_left != null ? p.percent_left : 0
  return jsxs('div', { className: 'apib-card' + (p.low ? ' apib-low' : ''), children: [
    jsx(Head, { p, ok }),
    jsx('div', { className: 'apib-big', children: money(p.balance, p.currency) }),
    jsx('div', { className: 'apib-sub', children: ok ? 'Current balance' : (p.stale ? 'Last known balance' : (p.error || 'Unavailable')) }),
    jsx('div', { className: 'apib-bar', children: jsx('div', { style: { width: pct + '%' } }) }),
    jsxs('div', { className: 'apib-row', children: [
      jsxs('span', { children: ['Used today ', jsx('b', { children: money(p.used_today, p.currency) })] }),
      jsxs('span', { children: [p.low ? jsx('em', { className: 'apib-tag', style: { marginRight: 6 }, children: 'Low soon' }) : null, Math.round(pct) + '% left'] })
    ] }),
    p.extra && p.extra.diem > 0 ? jsx('div', { className: 'apib-row apib-sub', children: 'DIEM ' + Number(p.extra.diem).toFixed(2) }) : null,
    jsxs('div', { className: 'apib-foot', children: [
      jsx('span', { children: store.loading ? 'Updating...' : 'Updated ' + ago(store.data && store.data.updated_at) }),
      jsx('button', { type: 'button', className: 'apib-btn', disabled: store.loading,
        onClick: e => { e.stopPropagation(); store.load(true) }, children: store.loading ? 'Refreshing' : 'Refresh' })
    ] })
  ] })
}

function Cards({ store }) {
  const st = useStore(store)
  if (!st.data) return jsx('div', { className: 'apib-card apib-sub', children: st.error ? "Couldn't load balance: " + st.error : 'Loading balance...' })
  const ps = st.data.providers || []
  if (!ps.length) return jsx('div', { className: 'apib-card apib-sub', children: 'No provider key found on the server.' })
  return jsx('div', { children: ps.map(p => jsx(Card, { store: st, p }, p.id)) })
}

function Pill({ store }) {
  const st = useStore(store)
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState({ top: 40, right: 12 })
  const btn = useRef(null), pop = useRef(null)
  useEffect(() => {
    if (document.getElementById('apib-style')) return
    const el = document.createElement('style'); el.id = 'apib-style'; el.textContent = CSS
    document.head.appendChild(el)
  }, [])
  useEffect(() => {
    if (!open) return
    const off = e => {
      if (btn.current && btn.current.contains(e.target)) return
      if (pop.current && pop.current.contains(e.target)) return
      setOpen(false)
    }
    document.addEventListener('mousedown', off)
    return () => document.removeEventListener('mousedown', off)
  }, [open])
  const toggle = () => {
    if (!open && btn.current) {
      const r = btn.current.getBoundingClientRect()
      const left = Math.min(Math.max(8, r.right - 300), Math.max(8, r.left), window.innerWidth - 308)
      setPos(r.top > window.innerHeight / 2 ? { bottom: window.innerHeight - r.top + 8, left } : { top: r.bottom + 8, left })
    }
    if (!open && Date.now() - st.at > 60000) st.load(false)
    setOpen(!open)
  }
  const p = st.data && st.data.providers && st.data.providers[0]
  const live = p && p.ok && !p.stale
  return jsxs('span', { style: { display: 'inline-flex' }, children: [
    jsxs('button', { ref: btn, type: 'button', title: 'API balance', className: 'apib-pill' + (p && p.low ? ' apib-low' : ''), onClick: toggle, children: [
      jsx('i', { className: 'apib-dot' + (live ? ' on' : '') }),
      p ? (p.needs_key ? p.label + ' · add key' : p.supported === false ? p.label + ' · no balance API' : p.label + ' ' + money(p.balance, p.currency))
        : (st.error ? 'Balance --' : 'Balance ...'),
      p && p.low ? jsx('em', { className: 'apib-tag', children: 'Low soon' }) : null
    ] }),
    open ? jsx('div', { ref: pop, className: 'apib-pop', style: pos, children: jsx(Cards, { store: st }) }) : null
  ] })
}

export default {
  id: 'api-balance',
  name: 'API Balance',
  register(ctx) {
    const store = makeStore(ctx)
    ctx.register({
      id: 'pill',
      area: (TITLEBAR_AREAS && TITLEBAR_AREAS.right) || 'titlebar.right',
      order: 5,
      render: () => jsx(Pill, { store })
    })
    // Follow the model this chat is running: the pill provider only reads it (returns null).
    ctx.register({
      id: 'model-watch',
      area: (COMPOSER_AREAS && COMPOSER_AREAS.modelPill) || 'composer.modelPill',
      data: { label: c => { try { store.setModel(c && c.model) } catch (e) {} return null } }
    })
    const onVis = () => { if (document.visibilityState === 'visible' && Date.now() - store.at > 60000) store.load(false) }
    document.addEventListener('visibilitychange', onVis)
    // Redesign shell: the floating strip under the chat input (title bar is hidden there).
    ctx.register({
      id: 'underside',
      area: (COMPOSER_AREAS && COMPOSER_AREAS.underside) || 'composer.underside',
      order: 50,
      render: () => jsx(Pill, { store })
    })
    return () => { if (store.timer) clearInterval(store.timer); document.removeEventListener('visibilitychange', onVis) }
  }
}

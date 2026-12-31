// dom.js: tiny helpers for building the page, shared by every screen.
export const $ = s => document.querySelector(s);
/** Build an element. Text always goes in as text, never as HTML, so a hostile song title cannot run code. */
export function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'class') e.className = v;
    else if (k in e && !k.includes('-') && k !== 'list') e[k] = v; else e.setAttribute(k, v);
  }
  e.append(...kids.flat().filter(x => x != null && x !== false)); return e;
}
const SVG = 'http://www.w3.org/2000/svg';
export function icon(n) { const s = document.createElementNS(SVG, 'svg'), u = document.createElementNS(SVG, 'use'); u.setAttribute('href', '#i-' + n); s.setAttribute('aria-hidden', 'true'); s.append(u); return s; }
export const setIcon = (b, n) => b.querySelector('use').setAttribute('href', '#i-' + n);
export const clock = s => { s = Math.max(0, Math.floor(s || 0)); const H = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return (H ? H + ':' + String(m).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0'); };
export const span = s => { const m = Math.round(s / 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
export const plural = (n, w) => `${n.toLocaleString()} ${w}${n === 1 ? '' : 's'}`;
export const size = b => b > 1e9 ? (b / 1e9).toFixed(1) + ' GB' : b > 0 ? Math.max(1, Math.round(b / 1e6)) + ' MB' : '0 MB';
let toastT; export function toast(msg, ms = 3200) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), ms); }
export const chip = (label, on, f, x = {}) => h('button', { class: 'chip', 'aria-pressed': String(!!on), onclick: f, ...x }, label);
/** A round button that shows only an icon. The label is for VoiceOver. */
export const ib = (n, label, f, x = {}) => h('button', { class: 'ib ' + (x.class || ''), type: 'button', 'aria-label': label, onclick: f }, icon(n));
/** A settings line with a switch. */
export const sw = (name, note, on, f, id) => h('label', { class: 'set' }, h('b', {}, name, note && h('small', {}, note)), h('input', { type: 'checkbox', class: 'sw', role: 'switch', checked: on, id, onchange: e => f(e.target.checked) }));

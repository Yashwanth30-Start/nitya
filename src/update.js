// update.js: the installed app keeps itself up to date. See sw.js for how a new version arrives.
// WHY NOT JUST RESTART AT ONCE: that would cut a song. So a new version waits for a quiet moment: right after opening, or when the
// app is out of sight with nothing playing. Any other time, a small bar offers it.
import { VERSION } from './config.js';
const SW = navigator.serviceWorker;
export class Update extends EventTarget {
  /** quiet(): may the app restart now without disturbing you? save(): write everything down first. */
  constructor({ quiet, save }) { super(); this.quiet = quiet; this.save = save; this.ready = false; this.born = Date.now(); this.at = 0; }
  async start() {
    if (!SW || !isSecureContext) return; const had = !!SW.controller;
    SW.addEventListener('message', e => { if (e.data?.version && e.data.version !== 'nitya-' + VERSION) this.#arrived(); });
    SW.addEventListener('controllerchange', () => { if (had || this.asked) SW.controller?.postMessage('version'); this.asked = true; });
    try { this.reg = await SW.register('sw.js', { updateViaCache: 'none' }); } catch { return; } SW.controller?.postMessage('version'); // running an old page under a newer worker? Then it answers with another number
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.check(); else if (this.ready) setTimeout(() => document.hidden && this.apply(true), 1500); }); setInterval(() => this.check(), 30 * 60e3);
  }
  /** Look for a new version now. Resolves to true when one is on its way. */
  async check(now) { if (!this.reg || (!now && Date.now() - this.at < 60e3)) return this.ready; this.at = Date.now(); try { const r = await this.reg.update(); return !!(this.ready || r?.installing || r?.waiting || this.reg.installing); } catch { return this.ready; } }
  #arrived() { this.ready = true; if (Date.now() - this.born < 25e3 && this.apply(true)) return; this.dispatchEvent(new Event('ready')); }
  /** Restart into the new version. soft: only if nothing is disturbed. */
  apply(soft) { if (soft && !this.quiet()) return false; const k = 'nitya-restart', last = +sessionStorage.getItem(k) || 0; if (soft && Date.now() - last < 60e3) return false; /* never restart in a circle */ sessionStorage.setItem(k, Date.now()); Promise.resolve(this.save()).finally(() => location.reload()); return true; }
}

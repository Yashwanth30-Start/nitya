// cassette.js: the tape that floats in the sky. It is a real clock: the left reel empties and the right one fills as the song plays,
// at the speed a real tape would turn. Its label is written for the song that is on.
import { h } from './dom.js';
import { LIB } from './skies.js';

const W = 1024, H = 648, TAU = Math.PI * 2, HUB = [.268, .732], HY = .53; // where the two hubs sit, as shares of the front
export const TAPE_RATIO = H / W;
const font = (x, z, w = 700, s = 'condensed') => { x.font = `${w} ${z}px Anek, "Anek Telugu", system-ui, sans-serif`; try { x.fontStretch = s; } catch { /* older browser */ } };
const fit = (x, text, room) => { if (x.measureText(text).width <= room) return text; while (text.length > 2 && x.measureText(text + '…').width > room) text = text.slice(0, -1); return text.trim() + '…'; };
const rr = (x, a, b, w, z, r) => { x.beginPath(); x.roundRect ? x.roundRect(a, b, w, z, r) : x.rect(a, b, w, z); };

/** Print the front of the tape. The hub holes and the window stay clear, so the reels behind them show. */
export function label(c, { title, by, year }, [a, b, d]) {
  c.width = W; c.height = H; const x = c.getContext('2d'); x.fillStyle = '#1b1720'; rr(x, 0, 0, W, H, 34); x.fill();
  const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, 'rgba(255,255,255,.16)'); g.addColorStop(.12, 'rgba(255,255,255,.03)'); g.addColorStop(1, 'rgba(0,0,0,.25)'); x.fillStyle = g; rr(x, 0, 0, W, H, 34); x.fill();
  for (const [p, q] of [[36, 36], [W - 36, 36], [36, H - 36], [W - 36, H - 36], [W / 2, H - 62]]) { x.fillStyle = '#0b090d'; x.beginPath(); x.arc(p, q, 13, 0, TAU); x.fill(); x.strokeStyle = 'rgba(255,255,255,.35)'; x.lineWidth = 2.5; x.stroke(); x.beginPath(); x.moveTo(p - 7, q); x.lineTo(p + 7, q); x.moveTo(p, q - 7); x.lineTo(p, q + 7); x.stroke(); }
  const L = 62, T = 58, w = W - L * 2, z = 418; x.fillStyle = '#f7e8d2'; rr(x, L, T, w, z, 20); x.fill(); x.save(); x.clip();
  [a, b, d].forEach((c, i) => { x.fillStyle = c; x.fillRect(L, T + z - 96 + i * 32, w, 33); }); x.fillStyle = 'rgba(70,30,20,.05)'; for (let i = 0; i < 260; i++) x.fillRect(L + (i * 197) % w, T + (i * 83) % z, 2 + i % 5, 1.5); x.restore();
  x.fillStyle = '#b5321f'; rr(x, L + 24, T + 24, 62, 62, 10); x.fill(); x.fillStyle = '#fff3df'; font(x, 52, 800, 'normal'); x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('A', L + 55, T + 59); x.textAlign = 'left'; x.textBaseline = 'alphabetic';
  x.strokeStyle = 'rgba(60,30,30,.26)'; x.lineWidth = 2.5; for (const y of [T + 82, T + 136]) { x.beginPath(); x.moveTo(L + 108, y); x.lineTo(L + w - 28, y); x.stroke(); }
  x.fillStyle = '#2b1a20'; font(x, 58); const yr = year ? x.measureText(year).width + 26 : 0; x.fillText(fit(x, title || 'Nitya', w - 150 - yr), L + 112, T + 72); if (year) { x.textAlign = 'right'; x.fillStyle = '#b5321f'; x.fillText(year, L + w - 30, T + 72); x.textAlign = 'left'; } x.fillStyle = '#5a3a3c'; font(x, 42, 500); x.fillText(fit(x, by || '', w - 150), L + 112, T + 126);
  // the dark middle with the window
  const mx = W * .16, my = H * HY - 84, mw = W * .68, mz = 168; x.fillStyle = '#221c26'; rr(x, mx, my, mw, mz, 40); x.fill(); x.strokeStyle = 'rgba(255,255,255,.20)'; x.lineWidth = 3; x.stroke();
  x.globalCompositeOperation = 'destination-out'; for (const u of HUB) { x.beginPath(); x.arc(W * u, H * HY, 62, 0, TAU); x.fill(); } rr(x, W * .405, H * HY - 50, W * .19, 100, 12); x.fill(); x.globalCompositeOperation = 'source-over';
  x.strokeStyle = 'rgba(255,255,255,.30)'; x.lineWidth = 4; for (const u of HUB) { x.beginPath(); x.arc(W * u, H * HY, 63, 0, TAU); x.stroke(); } rr(x, W * .405, H * HY - 50, W * .19, 100, 12); x.stroke(); x.fillStyle = 'rgba(255,255,255,.55)'; for (let i = 0; i <= 5; i++) x.fillRect(W * .42 + i * W * .032, H * HY + 38, 2.5, i % 5 ? 8 : 13);
  // the thicker foot of the shell, with its holes
  x.fillStyle = 'rgba(255,255,255,.05)'; x.beginPath(); x.moveTo(W * .20, H); x.lineTo(W * .235, H - 118); x.lineTo(W * .765, H - 118); x.lineTo(W * .80, H); x.fill(); x.strokeStyle = 'rgba(255,255,255,.14)'; x.lineWidth = 2.5; x.stroke(); for (const u of [.30, .40, .60, .70]) { x.fillStyle = '#08070a'; x.beginPath(); x.arc(W * u, H - 48, u === .30 || u === .70 ? 17 : 13, 0, TAU); x.fill(); x.strokeStyle = 'rgba(255,255,255,.22)'; x.stroke(); }
  return c;
}

// Light: a soft lamp from above left, plus the sky mirrored in the plastic. The sky's own colours are used, so the tape belongs in it.
const VERT = 'varying vec3 n,p; varying vec2 u; void main(){ u=uv; n=normalize(mat3(modelMatrix)*normal); vec4 w=modelMatrix*vec4(position,1.); p=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }';
const LIT = `uniform vec3 top,mid,low,sun; uniform float alpha,glow; varying vec3 n,p; varying vec2 u;
vec3 env(vec3 d){ float y=d.y*.5+.5; vec3 c=mix(low,mid,S(.28,.62,y)); c=mix(c,top,S(.6,1.,y)); return c+sun*pow(max(dot(d,normalize(vec3(.35,.12,.75))),0.),26.)*1.4; }
vec3 lit(vec3 base,float gloss){ vec3 N=normalize(n), V=vec3(0.,0.,1.), R=reflect(-V,N); float d=max(dot(N,normalize(vec3(-.45,.75,.9))),0.), f=pow(1.-max(dot(N,V),0.),3.); return base*(.42+.70*d)+env(R)*gloss*(.10+f*.85)+sun*pow(max(dot(R,normalize(vec3(-.3,.62,.8))),0.),42.)*gloss*.55; }
`;
const HEAD = LIB + LIT;
export class Cassette {
  constructor(T) {
    this.T = T; const g = this.g = new T.Group(), v = () => new T.Vector3(), all = this.all = { top: { value: v() }, mid: { value: v() }, low: { value: v() }, sun: { value: v() }, alpha: { value: 1 }, glow: { value: 0 } };
    const mat = (body, extra = {}, x = {}) => new T.ShaderMaterial({ vertexShader: VERT, fragmentShader: HEAD + body, uniforms: { ...all, ...extra }, transparent: true, ...x }), add = (geo, m, z = 0, order = 0) => { const o = new T.Mesh(geo, m); o.position.z = z; o.renderOrder = 60 + order; o.frustumCulled = false; g.add(o); return o; }, k = TAPE_RATIO;
    const slab = (w, z, r, d) => { const s = new T.Shape(), a = w / 2, b = z / 2; s.moveTo(-a + r, -b); s.lineTo(a - r, -b); s.absarc(a - r, -b + r, r, -Math.PI / 2, 0); s.lineTo(a, b - r); s.absarc(a - r, b - r, r, 0, Math.PI / 2); s.lineTo(-a + r, b); s.absarc(-a + r, b - r, r, Math.PI / 2, Math.PI); s.lineTo(-a, -b + r); s.absarc(-a + r, -b + r, r, Math.PI, Math.PI * 1.5); const q = new T.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelSize: .008, bevelThickness: .008, bevelSegments: 3, curveSegments: 8 }); q.translate(0, 0, -d / 2); return q; };
    add(slab(1, k, .034, .078), mat('void main(){ gl_FragColor=vec4(lit(vec3(.085,.070,.10),1.),alpha); }'), 0, 0);
    // the reels: two discs of brown tape whose size follows the song, and the white hubs
    const disc = new T.CircleGeometry(1, 56), y = (.5 - HY) * k, spool = mat('uniform float grow; void main(){ float r=length(u-.5)*2.; vec3 c=mix(vec3(.17,.085,.05),vec3(.30,.16,.10),.5+.5*sin(r*150.*grow)); c*=.75+.45*pow(abs(cos(atan(u.y-.5,u.x-.5)-.8)),6.); gl_FragColor=vec4(lit(c,.35),alpha); }', { grow: { value: 1 } }), teeth = new T.Shape(); teeth.absarc(0, 0, .058, 0, TAU); const hole = new T.Path(); for (let i = 0; i <= 72; i++) { const a = i / 72 * TAU, tooth = Math.abs(((a / TAU * 6) % 1) - .5) < .13 ? .021 : .036; i ? hole.lineTo(Math.cos(a) * tooth, Math.sin(a) * tooth) : hole.moveTo(Math.cos(a) * tooth, Math.sin(a) * tooth); } teeth.holes.push(hole);
    const hub = new T.ExtrudeGeometry(teeth, { depth: .012, bevelEnabled: false, curveSegments: 40 }), white = mat('void main(){ gl_FragColor=vec4(lit(vec3(.93,.90,.86),.35),alpha); }');
    this.spools = HUB.map(q => { const m = spool.clone(); Object.assign(m.uniforms, all, { grow: { value: 1 } }); const o = add(disc, m, .0485, 1); o.position.set(q - .5, y, .0485); return o; }); this.hubs = HUB.map(q => { const o = add(hub, white, .05, 3); o.position.set(q - .5, y, .05); return o; });
    this.cv = h('canvas'); this.tex = new T.CanvasTexture(this.cv); this.tex.anisotropy = 4; this.tex.generateMipmaps = true; this.tex.minFilter = T.LinearMipmapLinearFilter;
    this.face = add(new T.PlaneGeometry(1, k), mat('uniform sampler2D map; void main(){ vec4 t=texture2D(map,u); float a=t.a; vec3 c=t.rgb/max(a,.001); float sheen=S(.10,.0,abs(u.x*.8+u.y*.5-.62-n.x*2.2))*.13+S(.03,.0,abs(u.x*.8+u.y*.5-.80-n.x*2.2))*.09; gl_FragColor=vec4(lit(c,.16)+sheen*(top+sun)*.6*max(a,.35)+sun*glow*.05,max(a,.13)*alpha); }', { map: { value: this.tex } }), .0545, 4);
    this.turn = [0, 0]; this.mark = '';
  }
  /** Write a new label when the song changes. */
  song(info, voices) { const k = JSON.stringify([info, voices]); if (k === this.mark) return false; this.mark = k; label(this.cv, info, voices); this.tex.needsUpdate = true; return true; }
  tone(c) { const a = this.all, s = (u, v) => u.value.set(...v); s(a.top, c[0]); s(a.mid, c[2]); s(a.low, c[5]); s(a.sun, c[4]); }
  /** at: how far the song is, 0 to 1. on: is it playing? */
  step(dt, at, on, hit) { const area = f => Math.sqrt(.0058 + f * .0212), r = [area(1 - at), area(at)]; this.run = (this.run || 0) + ((on ? 1 : 0) - (this.run || 0)) * Math.min(1, dt * (on ? 2.4 : 4)); this.all.glow.value = hit; r.forEach((v, i) => { const s = this.spools[i]; s.scale.setScalar(v); s.material.uniforms.grow.value = v / .16; this.turn[i] -= dt * this.run * .17 / v * 1.25; s.rotation.z = this.hubs[i].rotation.z = this.turn[i]; }); }
  destroy() { this.tex.dispose(); }
}

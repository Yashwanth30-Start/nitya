// cards.js: the glass cards that circle the tape. Each one is a small player: cover, name, singer, and how far the song is.
// The glass is real in one sense: every card looks up the sky behind it, bends it a little and blurs it, the way thick glass does.
import { h } from './dom.js';
import { LIB } from './skies.js';

export const CW = 640, CH = 352, CARD_RATIO = CH / CW;
const font = (x, z, w) => { x.font = `${w} ${z}px Anek, "Anek Telugu", system-ui, sans-serif`; try { x.fontStretch = 'semi-condensed'; } catch { /* older browser */ } };
const cut = (x, s, room) => { if (x.measureText(s).width <= room) return s; while (s.length > 2 && x.measureText(s + '…').width > room) s = s.slice(0, -1); return s.trim() + '…'; };
/** Two lines at most, broken between words. */
function wrap(x, s, room) { if (x.measureText(s).width <= room) return [s]; const w = s.split(' '), a = [w.shift()]; while (w.length && x.measureText([...a, w[0]].join(' ')).width <= room) a.push(w.shift()); return w.length ? [cut(x, a.join(' '), room), cut(x, w.join(' '), room)] : [cut(x, a.join(' '), room)]; }
/** Write a card's face. The glass itself is not drawn here, only what is printed on it. */
export function face(c, { title, by, tube }, pic, state) {
  c.width = CW; c.height = CH; const x = c.getContext('2d'); x.clearRect(0, 0, CW, CH); const P = 34, A = 152; x.save(); x.beginPath(); x.roundRect ? x.roundRect(P, P, A, A, 18) : x.rect(P, P, A, A); x.clip(); if (pic) { const s = Math.min(pic.width, pic.height); x.drawImage(pic, (pic.width - s) / 2, (pic.height - s) / 2, s, s, P, P, A, A); } else { x.fillStyle = 'rgba(255,255,255,.18)'; x.fillRect(P, P, A, A); } x.restore(); x.strokeStyle = 'rgba(255,255,255,.4)'; x.lineWidth = 2; x.stroke();
  const L = P + A + 26, R = CW - P; x.fillStyle = '#fff'; font(x, 47, 700); const l = wrap(x, title, R - L); l.forEach((s, i) => x.fillText(s, L, P + (l.length > 1 ? 44 : 62) + i * 50)); x.fillStyle = 'rgba(255,255,255,.86)'; font(x, 33, 500); x.fillText(cut(x, by || (tube ? 'YouTube' : ''), R - L), L, P + (l.length > 1 ? 140 : 112));
  x.fillStyle = 'rgba(255,255,255,.34)'; x.fillRect(P, 222, CW - P * 2, 5); // the song's line. The bright part of it is drawn live by the shader
  const tri = (cx, cy, z, dir) => { x.beginPath(); x.moveTo(cx - z * .5 * dir, cy - z * .62); x.lineTo(cx + z * .6 * dir, cy); x.lineTo(cx - z * .5 * dir, cy + z * .62); x.closePath(); x.fill(); }, y = 283; x.fillStyle = '#fff';
  for (const d of [-1, 1]) { tri(CW / 2 + d * 108, y, 30, d); tri(CW / 2 + d * 132, y, 30, d); } if (state === 'on') { x.fillRect(CW / 2 - 19, y - 24, 13, 48); x.fillRect(CW / 2 + 6, y - 24, 13, 48); } else tri(CW / 2 - 2, y, 46, 1); return c;
}
const VERT = 'uniform float bend; varying vec2 u; varying vec3 n; varying vec4 s; void main(){ u=uv; vec3 p=position; float a=p.x*bend; p.x=bend>.001?sin(a)/bend:p.x; p.z=bend>.001?(cos(a)-1.)/bend:0.; n=normalize(mat3(modelMatrix)*vec3(sin(a),0.,cos(a))); s=projectionMatrix*viewMatrix*modelMatrix*vec4(p,1.); gl_Position=s; }';
const GLASS = LIB + `uniform sampler2D sky,map; uniform vec4 look; uniform vec3 tint,ea,eb; uniform float alpha,prog,has,ratio,lit,far; varying vec2 u; varying vec3 n; varying vec4 s;
void main(){ vec2 q=(u-.5)*vec2(1.,ratio); float d=box(q,vec2(.5,.5*ratio),.062), aa=fwidth(d)*1.1; if(d>aa) discard; float cover=1.-S(-aa,aa,d);
  vec2 b=normalize(q+vec2(.0001))*S(-.07,.0,d)*.055+n.xy*vec2(.05,.0); vec2 v=(s.xy/s.w*.5+.5)*look.xy+look.zw+b; vec3 k=texture2D(sky,v,3.2).rgb*.62+texture2D(sky,v+vec2(.03,.02),4.2).rgb*.38; k=mix(k,tint,.50+far*.12); k*=1.06+n.y*.4;
  k*=min(1.,.30/max(dot(k,vec3(.2126,.7152,.0722)),.001)); // never so pale that the white words on it get lost
  float rim=S(.0085,.0025,abs(d+.0062)), soft=exp(d*34.), sw=u.x*.62+(1.-u.y)*.55-n.x*.55; vec3 e=mix(ea,eb,S(.18,.95,sw)); k+=e*(rim*(.80+lit*.5)+soft*(.20+lit*.25)); k+=vec3(1.)*rim*S(.42,.0,abs(sw-.22))*.45+vec3(1.)*S(.55,.0,abs(u.x*.7+u.y-.95-n.x*.9))*.055;
  if(has>.5){ vec4 t=texture2D(map,u); k=mix(k,t.rgb/max(t.a,.001),t.a); } if(prog>0.){ float x0=${(34 / CW).toFixed(4)}, w=1.-2.*x0, y=1.-${(224.5 / CH).toFixed(4)}, at=x0+w*prog; float ln=S(.0125,.0095,abs(u.y-y)/1.)*step(x0,u.x)*step(u.x,at); float kn=S(.0150,.0110,length((u-vec2(at,y))*vec2(1.,ratio))); k=mix(k,vec3(1.),max(ln,kn)); }
  k*=1.-far*.42; gl_FragColor=vec4(k,cover*alpha); }`;
export class Card {
  constructor(T, geo, shared) { this.T = T; this.cv = h('canvas'); this.tex = new T.CanvasTexture(this.cv); this.tex.anisotropy = 4; const v = () => new T.Vector3(); this.m = new T.ShaderMaterial({ vertexShader: VERT, fragmentShader: GLASS, transparent: true, side: T.DoubleSide, depthWrite: false, extensions: { derivatives: true }, uniforms: { ...shared, map: { value: this.tex }, alpha: { value: 1 }, prog: { value: 0 }, has: { value: 0 }, ratio: { value: CARD_RATIO }, lit: { value: 0 }, far: { value: 0 }, bend: { value: .9 } } }); this.o = new T.Mesh(geo, this.m); this.o.frustumCulled = false; this.mark = ''; void v; }
  /** Print this song on the card, unless it is there already. */
  print(info, pic, state) { const k = JSON.stringify([info, !!pic, state]); if (k === this.mark) return; this.mark = k; face(this.cv, info, pic, state); this.tex.needsUpdate = true; this.m.uniforms.has.value = 1; }
  destroy() { this.tex.dispose(); this.m.dispose(); }
}

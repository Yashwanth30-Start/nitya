// stage.js: the 3D picture, made with three.js. One canvas sits behind the whole app and holds five things, back to front:
//   silk     a full-screen cloth that never stops moving. Light orange is the base, and each song lends it a little of its colour.
//   ring     rays around the playing sleeve that answer to the sound.
//   record   slides out of the sleeve and spins while the song plays.
//   sleeves  real boxes with thickness, light and shadow. They follow your finger, because app.js tells them where the list is.
//   petals   marigold, rose, jasmine and leaves, falling in front of and behind the sleeves.
//
// HOW IT LINES UP WITH THE PAGE: the camera is set so that one unit at depth 0 is exactly one CSS pixel. A sleeve can then be
// placed with the same numbers the page uses, and the invisible buttons on the page sit right on top of the 3D sleeves.
// SHADERS are small programs that run on the graphics chip, one per kind of object. They are the text between backticks.
import { drawSleeve, inksOf } from './covers.js';

const FAR = 1150, PETALS = 46, SPRAY = 26, RAYS = 24, clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
const PLACE = 'varying vec2 u; varying vec3 n; void main(){ u=uv; n=normalize(mat3(modelMatrix)*normal); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }';

// The built-in smoothstep is undefined when its first edge is the larger one, and phones differ in what they then do. This one is not.
const EASE = 'float S(float a,float b,float x){ float k=clamp((x-a)/(b-a),0.,1.); return k*k*(3.-2.*k); }';
const SILK = `precision highp float; ${EASE} uniform vec2 r; uniform float t,lift,beat,dark; uniform vec3 lo,mid,hi,a,b,tint;
float H(vec2 p){ float x=sin(p.x*1.05+t*.17+sin(p.y*1.35-t*.13)*1.2), y=sin(p.y*1.6-t*.11+sin(p.x*.95+t*.09+x*.8)*1.35), z=1.-abs(sin(p.x*1.5+p.y*.8+x*1.5+y*1.1-t*.14)); return x*.42+y*.34+z*z*.30+sin(p.x*4.2-p.y*2.6+y*2.2+x*2.+t*.22)*.045; } // two slow swells, one sharp crease, one fine ripple
void main(){
  vec2 q=gl_FragCoord.xy/r, p=(q-.5)*r/min(r.x,r.y)*2.1; p=mat2(.83,.56,-.56,.83)*p; p.y+=lift;
  float e=.02, h=H(p), hx=(H(p+vec2(e,0.))-h)/e, hy=(H(p+vec2(0.,e))-h)/e;           // the height of the cloth here, and how it slopes
  float k=.5+(hx*.62-hy*.58)*(.52+beat*.12); k=.5+(k-.5)/sqrt(1.+(k-.5)*(k-.5)*3.2);                               // light from the upper left
  float m1=.5+.5*sin(p.x*.75-p.y*.5+t*.07+h*1.2), m2=.5+.5*sin(p.y*.95+p.x*.35-t*.055+2.1+h*.9);
  vec3 cloth=mix(mid,a,S(.45,1.,m1)*.85); cloth=mix(cloth,b,S(.5,1.,m2)*.8); cloth=mix(cloth,tint,S(.62,1.,1.-m1)*(.55+beat*.2));
  vec3 c=k<.5?mix(mix(lo,cloth,.18),cloth,S(0.,1.,k*2.)):mix(cloth,hi,S(.1,1.,k*2.-1.)*.80);
  c+=pow(max(k,0.),9.)*.10*(1.-dark);                                                            // the shine along a fold
  float L=dot(pow(c,vec3(2.2)),vec3(.2126,.7152,.0722));                                 // keep it bright (or, at night, dark) enough to read text on
  c=dark>.5?c*min(1.,sqrt(.055/max(L,.001))):mix(c,vec3(1.,.87,.72),clamp((.40-L)*2.4,0.,1.));
  c+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5)*.012;         // a little grain, so the colours do not band
  gl_FragColor=vec4(c,1.); }`;

const BOX = `precision highp float; ${EASE} uniform sampler2D map; uniform float fade,alpha,shine,has; uniform vec3 ground,edge; varying vec2 u; varying vec3 n;
void main(){ vec3 N=normalize(n), c=edge; float l=.70+.34*max(0.,dot(N,normalize(vec3(-.45,.55,.8))));
  if(u.x>=0.){ c=mix(edge,texture2D(map,u).rgb,has); vec2 q=abs(u-.5); float rim=S(.488,.5,max(q.x,q.y)); c=mix(c,c*1.18+.04,rim);   // worn, lighter paper along the edge
    float s=u.x*.78+u.y*.62-shine; c+=exp(-s*s*26.)*.17+exp(-(s-.34)*(s-.34)*160.)*.07; l+=.06; }                                                // a gloss that crosses as the sleeve turns
  c=mix(c*l,ground,fade); gl_FragColor=vec4(c,alpha); }`;

// The soft shadow under a sleeve. It is lighter at the bottom edge, because the song's name is printed there.
const SHADE = `precision highp float; ${EASE} uniform float alpha; varying vec2 u; void main(){ vec2 p=abs(u-.5)*1.5-.43; float d=length(max(p,0.))+min(max(p.x,p.y),0.)-.03; gl_FragColor=vec4(.30,.09,.0,alpha*.34*mix(.55,1.,S(.06,.32,u.y))*S(.27,-.10,d)); }`;

const DISC = `precision highp float; ${EASE} uniform float spin,alpha,got; uniform vec3 ink,one,two; varying vec2 u;
void main(){ vec2 p=(u-.5)*2.; float d=length(p), w=fwidth(d)*1.2, g=atan(p.y,p.x), s=g+spin; if(d>1.)discard;
  float line=.5+.5*sin(d*190.), gap=S(.012,.0,abs(d-.62))+S(.01,.0,abs(d-.81)); vec3 c=vec3(.085,.052,.04)+line*.022-gap*.03;
  float bow=pow(abs(cos(g-.75)),18.)+.55*pow(abs(cos(g+.62)),40.); c+=bow*(.12+.14*line)*mix(vec3(1.,.74,.5),two,.45);           // light on grooves makes a bow tie, and it stands still while the record turns
  c+=.035*pow(.5+.5*cos(s*2.+d*3.),6.); c+=S(.965,.985,d)*.10;
  float f=.5+.5*cos(s*7.), lab=S(.385+w,.385-w,d); vec3 q=one; q=mix(q,two,S(.02,-.02,d-(.20+f*.13))); q=mix(q,ink,S(.012,-.012,d-(.11+f*.03))); q=mix(q,q*.72,S(.345,.355,d)*S(.375,.365,d));
  c=mix(c,q,lab); c=mix(c,vec3(.1,.04,.02),S(.034+w,.034-w,d));
  if(got>=0.){ float a=fract(.25-g/6.28318); c=mix(c,vec3(1.,.86,.62),S(.02,.008,abs(d-.93))*(a<got?1.:.22)); }                 // the ring fills while a song comes in from Drive
  gl_FragColor=vec4(c,alpha*S(1.,1.-w,d)); }`;

const RING = `precision highp float; ${EASE} uniform float v[${RAYS}]; uniform float alpha,inner,t; uniform vec3 ink; varying vec2 u;
void main(){ vec2 p=(u-.5)*2.; float d=length(p), a=abs(atan(p.x,p.y))/3.14159, n=68., c=a*n*.5, q=abs(fract(c)-.5)*2., x=clamp(a*${RAYS}.,0.,${RAYS - 1}.); float i=floor(x), z=0.;
  for(int k=0;k<${RAYS};k++){ float j=float(k); if(j==i)z+=v[k]*(1.-fract(x)); else if(j==i+1.)z+=v[k]*fract(x); }
  float len=.035+z*.26, y=(d-inner)/len; if(y<0.||y>1.)discard; float wide=(1.-y*y)*.62*S(0.,.12,y); gl_FragColor=vec4(ink,alpha*(1.-y*.55)*S(wide,wide-.24,q)*(.45+z*.5)); }`;

// Every petal's path is worked out on the graphics chip from four random numbers and the clock, so the phone's processor has nothing to do.
const FALL = `precision highp float; ${EASE} attribute vec3 position; attribute vec4 s; attribute vec3 tint; attribute float kind; uniform mat4 projectionMatrix,viewMatrix; uniform float t,wind,burst,beat; uniform vec2 box,at; uniform vec3 spray; varying vec3 c; varying vec2 u;
mat3 X(float a){float k=sin(a),q=cos(a);return mat3(1.,0.,0.,0.,q,k,0.,-k,q);} mat3 Y(float a){float k=sin(a),q=cos(a);return mat3(q,0.,-k,0.,1.,0.,k,0.,q);} mat3 Z(float a){float k=sin(a),q=cos(a);return mat3(q,k,0.,-k,q,0.,0.,0.,1.);}
void main(){ float size=mix(9.,19.,s.w), z; vec3 o; mat3 m=Z(t*(.25+s.x*.5)+s.y*6.28)*X(t*(.5+s.z*.7)+s.x*6.28)*Y(t*(.3+s.w*.5));
  if(kind<.5){ float life=fract(s.x+t*(.018+s.z*.022)); z=mix(-330.,170.,s.z); float wide=box.x*(1.-z/1150.)*1.15, x=fract(s.y+wind*(.4+s.z)+sin(t*.23+s.w*6.28)*.045)-.5; o=vec3(x*wide,box.y*(.62-life*1.24),z); }
  else { float b=clamp(burst*(.72+s.z*.5),0.,1.), go=1.-pow(1.-b,3.), a=s.x*6.2832, reach=mix(.35,1.,s.y)*min(box.x,560.)*.62; o=vec3(at,-6.+s.w*90.)+vec3(cos(a)*reach*go,sin(a)*reach*go+130.*go-330.*b*b,0.); size*=S(0.,.08,b)*(1.-S(.62,1.,b)); }
  vec3 p=m*(position*size); vec3 w=m*vec3(0.,0.,1.); c=(kind>.5&&spray.x>=0.?spray*(.88+s.w*.2):tint)*(.80+.26*abs(w.z)+.10*w.y); u=position.xy; gl_Position=projectionMatrix*viewMatrix*vec4(o+p,1.); }`;

/** The colour a sleeve lends to the room. Only warm ones: blue or green mixed into orange turns to mud. */
const warm = inks => { const [r, g, b] = [inks[0], inks[2], inks[3]].filter(c => c[0] > .84 && c[0] > c[2]).sort((x, y) => Math.min(...x) - Math.min(...y))[0] || [1, .72, .3], low = .30; return [Math.max(r, .97), low + g * (1 - low), low + b * (1 - low)]; };

export class Stage {
  /** el: the element behind everything. T: three.js. */
  constructor(el, T, { lost, ratio = 2 } = {}) {
    this.T = T; this.el = el; const R = this.R = new T.WebGLRenderer({ antialias: true, powerPreference: 'low-power', stencil: false }); if (!R.getContext()) throw new Error('no WebGL');
    R.debug.checkShaderErrors = /^(localhost|127\.)/.test(location.hostname); R.setClearColor(0xffa552); R.sortObjects = true; el.append(this.cv = R.domElement); this.cv.addEventListener('webglcontextlost', this.gone = e => { e.preventDefault(); lost?.(); }); this.ratio = Math.min(ratio, devicePixelRatio || 1);
    this.scene = new T.Scene(); this.cam = new T.PerspectiveCamera(40, 1, 60, 4000); this.cam.position.z = FAR; this.t = 30 + Math.random() * 60; this.spin = 0; this.whirl = 0; this.out = 0; this.beat = 0; this.wind = 0; this.burst = 2; this.sway = 0; this.near = 0; this.tilt = { x: 0, y: 0 }; this.tex = new Map(); this.boxes = []; this.moving = false; this.frames = 0;
    const mat = (vertexShader, fragmentShader, uniforms, x = {}) => new T.ShaderMaterial({ vertexShader, fragmentShader, uniforms: Object.fromEntries(Object.entries(uniforms).map(([k, value]) => [k, { value }])), transparent: true, extensions: { derivatives: true }, ...x }), v3 = (x = 1, y = x, z = x) => new T.Vector3(x, y, z); this.mat = mat; this.v3 = v3;
    const quad = this.quad = new T.PlaneGeometry(1, 1), add = (g, m, order, to = this.scene) => { const o = new T.Mesh(g, m); o.renderOrder = order; o.frustumCulled = false; to.add(o); return o; }; this.add = add;
    this.silk = add(new T.PlaneGeometry(2, 2), mat('void main(){ gl_Position=vec4(position.xy,1.,1.); }', SILK, { r: new T.Vector2(1, 1), t: 0, lift: 0, beat: 0, dark: 0, lo: v3(), mid: v3(), hi: v3(), a: v3(), b: v3(), tint: v3() }, { transparent: false, depthTest: false, depthWrite: false }), -100);
    this.crew = new T.Group(); this.scene.add(this.crew); // everything that leans back together when you scroll
    this.ring = add(quad, mat(PLACE, RING, { v: new Float32Array(RAYS), alpha: 0, inner: .58, t: 0, ink: v3(1, .97, .9) }, { depthWrite: false, depthTest: false }), 1, this.crew);
    this.disc = add(quad, mat(PLACE, DISC, { spin: 0, alpha: 1, got: -1, ink: v3(), one: v3(), two: v3() }), 60, this.crew); this.discShade = add(quad, mat(PLACE, SHADE, { alpha: 0 }, { depthWrite: false }), 59, this.crew);
    this.#cut(); this.#petals(); this.size();
  }
  /** The shape of a sleeve: a square with soft corners, pushed out into a thin box. */
  #cut() {
    const T = this.T, r = .035, a = .5, s = new T.Shape(); s.moveTo(-a + r, -a); s.lineTo(a - r, -a); s.absarc(a - r, -a + r, r, -Math.PI / 2, 0); s.lineTo(a, a - r); s.absarc(a - r, a - r, r, 0, Math.PI / 2); s.lineTo(-a + r, a); s.absarc(-a + r, a - r, r, Math.PI / 2, Math.PI); s.lineTo(-a, -a + r); s.absarc(-a + r, -a + r, r, Math.PI, Math.PI * 1.5);
    const g = this.box = new T.ExtrudeGeometry(s, { depth: .03, bevelEnabled: false, curveSegments: 7 }), p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv; g.translate(0, 0, -.03); for (let i = 0; i < p.count; i++) if (n.getZ(i) > .5) u.setXY(i, p.getX(i) + .5, p.getY(i) + .5); else u.setXY(i, -1, -1); // only the front carries the picture
  }
  #petals() {
    const T = this.T, g = new T.InstancedBufferGeometry(), pos = [], idx = [], A = 4, B = 6; for (let j = 0; j <= B; j++) for (let i = 0; i <= A; i++) { const v = j / B, x = i / A * 2 - 1, w = Math.sin(Math.PI * Math.pow(v, .72)) * .42 + .02; pos.push(x * w, v - .5, (x * x * .22 + (v - .5) ** 2 * .8) * .55); } for (let j = 0; j < B; j++) for (let i = 0; i < A; i++) { const k = j * (A + 1) + i; idx.push(k, k + 1, k + A + 1, k + 1, k + A + 2, k + A + 1); }
    const N = PETALS + SPRAY, s = new Float32Array(N * 4).map(Math.random), tint = new Float32Array(N * 3), kind = new Float32Array(N), C = ['#ffb21e', '#ff8a1c', '#ffc94a', '#f45d86', '#ff8f9f', '#fff4dd', '#fffaf0', '#a9bf4c'].map(rgb); for (let i = 0; i < N; i++) { tint.set(C[Math.floor(Math.random() * C.length)], i * 3); kind[i] = i < PETALS ? 0 : 1; } // marigold, rose, jasmine, leaf
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.setAttribute('s', new T.InstancedBufferAttribute(s, 4)); g.setAttribute('tint', new T.InstancedBufferAttribute(tint, 3)); g.setAttribute('kind', new T.InstancedBufferAttribute(kind, 1)); g.instanceCount = N;
    // Petals drift behind words, so they keep the same limit as the silk: never too dark by day, never too bright at night.
    const m = new T.RawShaderMaterial({ vertexShader: FALL, fragmentShader: 'precision highp float; varying vec3 c; varying vec2 u; uniform float dark; void main(){ vec3 q=max(c-max(0.,1.-abs(u.x)*20.)*.09,0.); float L=dot(pow(q,vec3(2.2)),vec3(.2126,.7152,.0722)); q=dark>.5?q*min(1.,pow(.085/max(L,.001),.4545)):mix(q,vec3(1.,.93,.85),clamp((.27-L)*2.2,0.,1.)); gl_FragColor=vec4(q,1.); }', side: T.DoubleSide, uniforms: { t: { value: 0 }, wind: { value: 0 }, burst: { value: 2 }, beat: { value: 0 }, dark: { value: 0 }, box: { value: new T.Vector2() }, at: { value: new T.Vector2() }, spray: { value: this.v3(-1) } } }); this.petals = this.add(g, m, 200); m.transparent = true;
  }
  size() { const w = this.W = this.el.clientWidth || 1, h = this.H = this.el.clientHeight || 1, R = this.R; R.setPixelRatio(this.ratio); R.setSize(w, h); this.cam.fov = Math.atan(h / 2 / FAR) * 360 / Math.PI; this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); this.silk.material.uniforms.r.value.set(w * this.ratio, h * this.ratio); this.petals.material.uniforms.box.value.set(w, h); }
  /** The colours of the room: shadow, cloth, lit side, and two companions. */
  tone(hex, dark) { const u = this.silk.material.uniforms; ['lo', 'mid', 'hi', 'a', 'b'].forEach((k, i) => u[k].value.set(...rgb(hex[i]))); u.dark.value = this.petals.material.uniforms.dark.value = dark ? 1 : 0; this.ground = this.v3(...rgb(hex[1])); if (!this.want) { this.want = u.mid.value.clone(); u.tint.value.copy(this.want); } const i = this.ring.material.uniforms.ink.value; dark ? i.set(.52, .25, .12) : i.set(1, .97, .9); /* behind light text the rays must stay dark */ }
  /** Pictures for the sleeves. Made one per frame at most, so a fast swipe never stutters. */
  #face(t) {
    const key = t.hasArt ? 'art:' + t.id : `${t.album || t.title}|${t.album ? t.year : ''}`; let f = this.tex.get(key); if (f) { this.tex.delete(key); this.tex.set(key, f); return f; }
    if (this.drew === this.frames) return null; this.drew = this.frames; const T = this.T, inks = inksOf(t.album || t.title); f = { inks: inks.map(rgb), map: new T.Texture() }; f.map.anisotropy = Math.min(4, this.R.capabilities.getMaxAnisotropy()); this.tex.set(key, f);
    const put = i => { if (this.dead) return; f.map.image = i; f.map.needsUpdate = true; f.ok = 1; this.moving = true; }; if (!t.hasArt) put(drawSleeve(t.album || t.title, t.album ? t.year : '', 512)); else this.art(t).then(u => { const i = new Image(); i.onload = () => { const c = document.createElement('canvas'), s = Math.min(i.width, i.height); c.width = c.height = 512; const x = c.getContext('2d'); x.drawImage(i, (i.width - s) / 2, (i.height - s) / 2, s, s, 0, 0, 512, 512); put(c); }; i.src = u; });
    while (this.tex.size > 26) { const [k, o] = this.tex.entries().next().value; o.map.dispose(); this.tex.delete(k); } return f;
  }
  #sleeve(i) { return this.boxes[i] ||= (() => { const g = new this.T.Group(), m = this.mat(PLACE, BOX, { map: null, fade: 0, alpha: 1, shine: 0, has: 0, ground: this.v3(), edge: this.v3(.9, .8, .7) }), s = this.mat(PLACE, SHADE, { alpha: 1 }, { depthWrite: false }); g.sh = this.add(this.quad, s, 0, g); g.sh.scale.set(1.5, 1.5, 1); g.sh.position.set(0, -.075, -.055); g.face = this.add(this.box, m, 0, g); this.crew.add(g); return g; })(); }
  /** Flowers fly out from behind the sleeve. */
  flowers(hex) { const u = this.petals.material.uniforms; this.burst = 0; u.spray.value.set(...(hex ? rgb(hex) : [-1, -1, -1])); }

  /** One frame. v: {cx, cy, w, step} where the middle sleeve sits; x: how far the list is scrolled, in songs; pos: the playing one;
   *  near: [{at, t}] songs close to the middle; mode: 0 rest, 1 waiting for Drive, 2 paused, 3 playing; got: 0 to 1; p, y: page scroll. */
  draw(dt, v) {
    this.frames++; const s = Math.min(.1, dt), ease = r => 1 - Math.exp(-s * r), T = this.T, u = this.silk.material.uniforms; this.beat += ((v.level || 0) - this.beat) * ease(5); this.t += s * (.75 + this.beat * .9); this.wind += s * .006 + clamp(Math.abs(v.speed || 0), 0, 12) * Math.sign(v.speed || 0) * -s * .02;
    u.t.value = this.t; u.beat.value = this.beat; u.lift.value = v.y / 900; this.tilt.x += (v.tilt.x - this.tilt.x) * ease(4); this.tilt.y += (v.tilt.y - this.tilt.y) * ease(4);
    // the record comes out only when the playing song is in the middle
    const near = v.pos < 0 ? 9 : Math.abs(v.x - v.pos), want = near < .3 && v.near.length ? [0, .4, .5, 1][v.mode] : 0, was = this.out; this.out += (want - this.out) * ease(want > this.out ? 4.2 : 9); this.whirl += ((v.mode === 3 ? 2.1 : v.mode === 1 ? .5 : 0) - this.whirl) * ease(v.mode === 3 ? 1.8 : 2.6); this.spin = (this.spin + this.whirl * s) % (Math.PI * 200); this.sway += ((v.speed || 0) - this.sway) * ease(10);
    const alive = clamp(1.12 - v.p * 1.6), o = this.out, w = v.w, c = this.crew, on = alive > .01 && w > 20; c.visible = on; this.moving = Math.abs(was - this.out) > .0008 || Math.abs(this.sway) > .02;
    if (on) {
      c.position.set(v.cx - this.W / 2, this.H / 2 - v.cy + v.y * .58, 0); c.rotation.set(-v.p * .52 + this.tilt.y * .16, this.tilt.x * .22, 0); c.scale.setScalar(1 - v.p * .2); let hero = null, k = 0; const list = [...v.near].sort((a, b) => Math.abs(a.at - v.x) - Math.abs(b.at - v.x));
      for (const { at, t } of list) {
        const d = at - v.x, a = Math.abs(d), e = Math.min(1, a), q = Math.sign(d), far = Math.max(0, a - 1), X = d * v.step + q * (e * .1 - far * .2) * w + (1 - e) * o * -.17 * w + q * e * o * (q > 0 ? .2 : .1) * w; if (Math.abs(X) > this.W / 2 + w * .6) continue;
        const f = this.#face(t), g = this.#sleeve(k++), m = g.face.material.uniforms, depth = -e * .34 * w - far * .2 * w - e * o * .16 * w, breathe = Math.sin(this.t * .8 + at) * .018 * (1 - e); g.visible = true; g.scale.setScalar(w * (1 - (v.press && a < .5 ? .03 : 0)));
        g.position.set(X, Math.sin(this.t * .9 + at * 1.7) * 2.2 * (1 - e * .6), depth); g.rotation.set(breathe * .7, -q * e * .66 + (1 - e) * (o * .1 + breathe) + clamp(this.sway * .05, -.22, .22), clamp(this.sway * -.012, -.05, .05)); const order = 100 - Math.round(a * 10) * 3; g.sh.renderOrder = order - 1; g.face.renderOrder = order;
        m.fade.value = Math.min(.5, e * .16 + far * .2); m.alpha.value = alive; g.sh.material.uniforms.alpha.value = alive * (1 - e * .45 - far * .2); m.shine.value = .35 - g.rotation.y * 1.5 + this.tilt.x * .6 + Math.sin(this.t * .25) * .25; m.ground.value = this.ground; m.has.value = f?.ok ? 1 : 0; if (f) { m.map.value = f.map; m.edge.value.set(...(f.ok ? f.inks[1] : f.inks[0])); } else this.moving = true;
        if (at === v.pos || (!hero && a < .5)) hero = { g, f, X, depth, a, order };
      }
      for (; k < this.boxes.length; k++) this.boxes[k].visible = false;
      const show = hero && o > .004, D = this.disc, m = D.material.uniforms; D.visible = this.discShade.visible = !!show; if (show) { const r = w * .465, slide = o * .5 * w; const ry = hero.g.rotation.y, back = .034 * w + 5; D.position.set(hero.X + slide * Math.cos(ry) - back * Math.sin(ry), hero.g.position.y, hero.depth - slide * Math.sin(ry) - back * Math.cos(ry)); /* parallel to the sleeve, or it would cut through it */ D.scale.set(r * 2, r * 2, 1); D.rotation.copy(hero.g.rotation); D.renderOrder = hero.order - 2; m.spin.value = this.spin; m.alpha.value = alive; m.got.value = v.mode === 1 ? v.got || 0 : -1; this.discShade.position.set(D.position.x, D.position.y - w * .05, D.position.z - 4); this.discShade.rotation.copy(D.rotation); this.discShade.scale.set(r * 2.7, r * 2.7, 1); this.discShade.renderOrder = hero.order - 3; this.discShade.material.uniforms.alpha.value = alive * .8; if (hero.f) { const [, i, a, b] = hero.f.inks; m.ink.value.set(...i); m.one.value.set(...a); m.two.value.set(...b); } }
      if (hero?.f && hero.a < .5) { const [r, g, b] = hero.f.warm ||= warm(hero.f.inks), k = u.dark.value ? .5 : 1; this.want.set(r, g * k, b * k); } /* at night a yellow would turn olive, so it leans to red */
      const ring = this.ring, rv = v.rays; ring.visible = !!rv && hero && hero.a < .6; if (ring.visible) { const q = ring.material.uniforms, x = q.v.value; let most = 0; for (let i = 0; i < RAYS; i++) { const j = rv[Math.floor(i * rv.length / RAYS)] || 0; x[i] = j; most = Math.max(most, j); } q.alpha.value = alive * clamp(1 - hero.a * 2.4) * clamp(most * 6) * .9; ring.position.set(hero.X, 0, -.36 * w); ring.scale.set(w * 2.75, w * 2.75, 1); if (most > .01) this.moving = true; }
    }
    if (this.want) u.tint.value.lerp(this.want, ease(1.1)); this.burst = Math.min(2, this.burst + s / 2.6); const q = this.petals.material.uniforms; q.t.value = this.t; q.wind.value = this.wind; q.burst.value = this.burst; q.beat.value = this.beat; q.at.value.set(v.cx - this.W / 2, this.H / 2 - v.cy + v.y * .58);
    if (this.burst < 1.4) this.moving = true; this.R.render(this.scene, this.cam); this.#pace(dt);
  }
  /** A phone that cannot keep up gets a slightly softer picture instead of a jerky one. */
  #pace(dt) { if (dt > .4) return; this.slow = (this.slow || .03) * .96 + dt * .04; if (this.slow > .055 && this.ratio > 1 && this.frames - (this.eased || 0) > 60) { this.eased = this.frames; this.ratio = Math.max(1, this.ratio * .75); this.size(); } }
  destroy() { this.dead = true; this.cv.removeEventListener('webglcontextlost', this.gone); for (const f of this.tex.values()) f.map.dispose(); this.scene.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); }); this.R.dispose(); this.R.forceContextLoss?.(); this.cv.remove(); }
}

// skies.js: the places the music plays in. Each one is a set of colours for ONE painter, a small program that runs on the graphics
// chip (a "fragment shader", written in GLSL). It works out the colour of every pixel, so there are no photos to download.
// Order of `c`: top of the sky, high, middle, horizon, sun or lamp, water near, water far, cloud lit, cloud in shade.
// `voices`: the colours of the low, middle and high notes. `glass`: the tint of every panel, dark enough for white words.
export const SKIES = {
  dusk:   { name: 'Dusk', c: ['#231251', '#5b30a0', '#b9509f', '#ff9672', '#ffd9a0', '#3a2470', '#0e0828', '#ff9fb4', '#4b2a86'], voices: ['#ff5d8f', '#a77bff', '#6fd6ff'], glass: '#2a1454', kind: 0, hills: 1, water: 1 },
  clouds: { name: 'Clouds', c: ['#0d3a4f', '#1d6a7d', '#4b8593', '#f0a08c', '#ffd7b0', '#2f4a68', '#101f38', '#ffb3a1', '#3b4a72'], voices: ['#ff7f8a', '#ffb98a', '#68e0dc'], glass: '#10283e', kind: 0, hills: 0, water: 0 },
  sea:    { name: 'Sea', c: ['#22383d', '#3f6469', '#7a9a97', '#c4cdbf', '#eef3e2', '#2d5157', '#0b1c21', '#cfdcd3', '#3f5f66'], voices: ['#ff8fd0', '#8fd0ff', '#7dfff0'], glass: '#10292e', kind: 0, hills: 0, water: 1.5 },
  garden: { name: 'Garden', c: ['#050b04', '#12210b', '#26380f', '#4c5a14', '#ffb02e', '#1a2a0c', '#040803', '#e2301c', '#5c0d08'], voices: ['#ff4a2a', '#ffb12e', '#ffe28a'], glass: '#121c0a', kind: 1, hills: 0, water: 0 },
  wave:   { name: 'Deep blue', c: ['#02041a', '#060d3a', '#0b1d63', '#1c4a9c', '#7fdcff', '#081238', '#02030f', '#4c8dff', '#071040'], voices: ['#4a6bff', '#38b8ff', '#a6f0ff'], glass: '#0a1236', kind: 2, hills: 0, water: 0 },
};
/** Which place suits a song, when the sky follows the music. */
export function skyFor(t, devotional) { if (!t) return 'dusk'; const y = +t.year || 0; return devotional ? 'garden' : y && y < 1970 ? 'clouds' : y && y < 1990 ? 'sea' : y >= 2000 ? 'wave' : 'dusk'; }
export const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);

/** Shared by every program: S is smoothstep written by hand (some phones get the built-in one wrong when the edges are swapped). */
export const LIB = `precision highp float;
float S(float a,float b,float x){ x=clamp((x-a)/(b-a),0.,1.); return x*x*(3.-2.*x); }
float h1(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float ns(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h1(i),h1(i+vec2(1.,0.)),f.x),mix(h1(i+vec2(0.,1.)),h1(i+vec2(1.,1.)),f.x),f.y); }
float box(vec2 p,vec2 b,float r){ vec2 q=abs(p)-b+r; return length(max(q,0.))+min(max(q.x,q.y),0.)-r; }
`;
/** The painter. low, mid, high and hit are the music, 0 to 1. night: how far the page is scrolled, which lets the sun go down. */
export const PAINT = LIB + `uniform vec2 r; uniform float t,kind,hills,water,night,low,mid,high,hit; uniform vec3 c[9];
float fb(vec2 p){ float s=0.,a=.5; for(int i=0;i<5;i++){ s+=a*ns(p); p=mat2(1.6,1.2,-1.2,1.6)*p+3.7; a*=.5; } return s; }
float f3(vec2 p){ float s=0.,a=.55; for(int i=0;i<3;i++){ s+=a*ns(p); p=mat2(1.6,1.2,-1.2,1.6)*p+1.9; a*=.5; } return s; }
vec3 air(float y){ vec3 q=mix(c[3],c[2],S(0.,.26,y)); q=mix(q,c[1],S(.16,.62,y)); return mix(q,c[0],S(.5,1.05,y)); }
void place(in vec2 q,in float y,out vec3 col){
  float hz=.36, sx=.09; vec2 sun=vec2(sx,.05-night*.12); float k=(y-hz)/(1.-hz);
  if(k>0.||water<.5){ float a=water<.5?y:k; col=air(a); vec2 d=vec2(q.x-sx,(a-sun.y)*.72); float g=length(d);
    col+=c[4]*(exp(-g*(5.2-low*1.5))*(.55+low*.4)+S(.052,.044,g)*.75*step(.5,water)+exp(-g*16.)*.35)*(1.-night*.75);
    float dry=step(water,.5), w=mix(1./(a+.42),1.55-a*.75,dry); vec2 u=vec2(q.x*2.1*w+t*.012,w*2.6-t*.004)+dry*vec2(3.1,5.4); float f=fb(u+vec2(0.,f3(u*1.7+t*.01)*.55)), e=fb(u+vec2(-(q.x-sx)*.35,.32)), m=S(.44-dry*.07,.80-dry*.16,f+a*(.06-dry*.03));
    float lit=clamp((f-e)*2.6+.42,0.,1.)*(1.-a*(.42-dry*.2))+exp(-g*3.)*(.5-dry*.25)+hit*.10; col=mix(col,mix(c[8],c[7],clamp(lit,0.,1.)),m*(.86+dry*.08)*(1.-night*.35)); col+=c[7]*pow(m*(1.-m)*4.,3.)*exp(-g*2.6)*(.28+mid*.3);
    if(water<.5){ float a2=-.62, rb=abs(dot(vec2(q.x+.25,a-.22),vec2(cos(a2),sin(a2)))-.0), al=S(.20,.0,length(vec2(q.x+.25,a-.22))); float s=rb/.022; if(s<1.) col+=(.5+.5*cos(6.283*(vec3(0.,.33,.67)+s*.8)))*al*(1.-s)*.5; }
    float st=h1(floor(q*170.)); vec2 sf=fract(q*170.)-.5; col+=S(.988,1.,st)*S(.35,.05,length(sf))*S(.42,.9,a)*(.12+night)*(.5+.5*sin(t*2.+st*900.)+high*.6)*(1.-m);
    if(hills>.5){ float hl=.085*S(.02,-.36,q.x)*(.55+.9*f3(vec2(q.x*7.,2.)))+.045*S(.17,.40,q.x)*(.6+.8*f3(vec2(q.x*9.,8.))); if(k<hl*1.35){ float dp=k/(hl*1.35+.001); col=mix(col,mix(c[5],c[6],.35+.4*dp),.94); vec2 cell=floor(vec2(q.x*150.,k*210.)); float on=h1(cell); vec2 cf=fract(vec2(q.x*150.,k*210.))-.5; col+=vec3(1.,.72,.38)*S(.86,1.,on)*S(.48,.06,length(cf))*(1.-dp*.6)*1.5*(.7+.5*sin(t*1.3+on*400.)); } }
  } else { float d=-k*(1.-hz)/hz; vec2 u=vec2(q.x/(d*.9+.12),1./(d+.09)); float rp=ns(vec2(u.x*3.+t*.10,u.y*9.+t*.55))-.5, rq=ns(vec2(u.x*8.-t*.14,u.y*22.+t*.9))-.5;
    vec3 up=air(clamp(d*.85+rp*.13,0.,1.)); col=mix(mix(up,c[5],.30+d*.38),c[6],S(.12,1.05,d)*.84); float path=exp(-pow(abs(q.x-sx)/(.030+d*.13),1.6)); float gl=S(.10,.42,rp+rq*.9)*path+S(.24,.46,rq+rp*.4)*.10*(1.-d);
    col+=c[4]*gl*(.55+high*.75)*(1.-night*.7)*(1.-d*.45); col+=c[7]*S(.18,.45,rp)*.10*(1.-d)*water; col+=c[4]*exp(-abs(k)*60.)*exp(-abs(q.x-sx)*5.)*.35*(1.-night); }
}
void garden(in vec2 q,in float y,out vec3 col){
  vec2 p=q*1.0; float g=f3(p*34.)*.6+f3(p*90.)*.5; col=mix(c[1],c[2],g); float bl=ns(vec2(p.x*190.+ns(p*16.)*22.,p.y*42.+ns(p*20.)*9.)); col+=c[3]*S(.60,1.,bl)*.22;
  vec2 L=vec2(.055,.74); float la=length((q-vec2(L.x,L.y)+vec2(0.,.03))*vec2(1.5,1.)), lb=length((q-vec2(-L.x,L.y)+vec2(0.,.03))*vec2(1.5,1.)), sp=S(.80,.0,length((q-vec2(0.,.52))*vec2(1.45,.95))); float lamp=(exp(-la*6.5)+exp(-lb*6.5))*(.85+low*.35)+sp*sp*.75*(.85+low*.25);
  float fl=0.; vec3 fc=vec3(0.); for(int k=0;k<3;k++){ float z=k==0?15.:k==1?24.:38.; vec2 u=p*z+float(k)*7.3, id=floor(u), f=fract(u)-.5; float n=h1(id+float(k)*17.); if(n>.60+f3(p*4.2+4.)*.55-abs(q.x)*.95-S(.45,.0,q.y)*.10){ vec2 o=(vec2(h1(id+3.1),h1(id+9.7))-.5)*.42; f-=o; float a=atan(f.y,f.x)+n*20.+sin(t*.4+n*9.)*.1, R=(.25+.10*abs(cos(a*2.5))+.02*sin(a*9.+n*9.))*(.62+n*.5)*(1.+hit*.10), d=length(f); float m=S(R,R-.06,d); float ve=.82+.18*sin(a*5.+1.6); vec3 pc=mix(c[8],c[7],.18+.82*S(.02,R,d))*(.35+.75*n)*ve+vec3(1.,.6,.2)*S(.055,.015,d)*.35; fc=mix(fc,pc,m); fl=max(fl,m); } }
  col=mix(col,fc,fl); col*=.20+lamp*vec3(1.70,.98,.36)*1.2; col+=c[4]*(exp(-la*15.)+exp(-lb*15.))*.42; float mote=h1(floor(q*60.+vec2(t*.15,t*.35))); vec2 mf=fract(q*60.+vec2(t*.15,t*.35))-.5; col+=c[4]*S(.985,1.,mote)*S(.34,.0,length(mf))*(.25+high)*lamp; col*=1.-night*.45; }
void deep(in vec2 q,in float y,out vec3 col){
  float d=abs(y-.5); col=mix(c[1],c[0],S(.0,.62,d+abs(q.x)*.35)); col+=c[2]*exp(-d*7.)*(.55+low*.5); float f=f3(vec2(q.x*3.+t*.03,y*5.-t*.02)); col+=c[3]*S(.45,.95,f)*.16*(.6+mid*.6);
  for(int k=0;k<3;k++){ float z=30.+float(k)*26.; vec2 u=q*z+vec2(t*(.06+.05*float(k)),t*.09); float n=h1(floor(u)+float(k)*31.); vec2 g=fract(u)-.5; col+=c[4]*S(.975,1.,n)*S(.30,.0,length(g))*(.22+high*.6+night*.3)/(1.+float(k)); } col+=c[4]*exp(-d*d*2600.)*exp(-abs(q.x)*2.)*.10; }
void main(){ vec2 uv=gl_FragCoord.xy/r; vec2 q=vec2((uv.x-.5)*r.x/r.y,uv.y); vec3 col; if(kind<.5) place(q,uv.y,col); else if(kind<1.5) garden(q,uv.y,col); else deep(q,uv.y,col); col=mix(col,col*vec3(.40,.42,.62),night*.55); col=col/(1.+max(col-.72,0.)*.75); gl_FragColor=vec4(clamp(col,0.,1.),1.); }`;

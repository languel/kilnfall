import * as T from "three";

// Stable detail in undeformed model space. The noise is shared by skin,
// hair and irises, with mipmaps for distant views and mobile displays.
function grain() {
  let seed = 731;
  const bytes = Uint8Array.from({ length: 256 * 256 * 4 }, () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed >>> 24;
  });
  const map = new T.DataTexture(bytes, 256, 256);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.magFilter = T.LinearFilter;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.generateMipmaps = map.needsUpdate = true;
  return map;
}
const noise = grain();
const common = `
varying vec3 restP;
varying vec3 N;
varying float visibility;
varying float border;
varying float scalpDistance;
`;
const vertex =
  common +
  `
#include <common>
#include <skinning_pars_vertex>
#include <morphtarget_pars_vertex>
#ifdef USE_SKINNING
 attribute vec3 neutral;
 attribute float ao;
 attribute float seam;
 attribute float hairDistance;
#endif
void main(){
 #include <beginnormal_vertex>
 #include <morphnormal_vertex>
 #include <skinbase_vertex>
 #include <skinnormal_vertex>
 #include <defaultnormal_vertex>
 #include <begin_vertex>
 #include <morphtarget_vertex>
 #include <skinning_vertex>
 #include <project_vertex>
 N=transformedNormal;
 #ifdef USE_SKINNING
 restP=neutral*1000.;
 visibility=ao;
 border=seam;
 scalpDistance=hairDistance;
 #else
 restP=position;
 visibility=1.;
 border=0.;
 scalpDistance=0.;
 #endif
}
`;
const shared =
  common +
  `
uniform sampler2D grain;
uniform vec3 tone;
uniform float feminine;
uniform float power;
uniform float warmth;
uniform vec2 gaze;
uniform float blink;
vec3 light=normalize(vec3(-.8,.82,.84));
vec3 back=normalize(vec3(.84,.56,-.57));
vec3 V=vec3(0.,0.,1.);
float mask(vec2 p,vec2 c,vec2 r){vec2 d=(p-c)/r;return exp(-dot(d,d));}
vec3 speck(vec2 p){return texture2D(grain,p/256.).rgb;}
float glint(vec3 n,vec3 l,float exponent){
 return pow(max(0.,dot(n,normalize(l+V))),exponent);
}
vec3 film(vec3 c){
 c=max(c*power,vec3(0.));
 return clamp(c*(2.51*c+.03)/(c*(2.43*c+.59)+.14),0.,1.);
}
`;
const skin = `
uniform vec3 suitColor;
void main(){
 vec3 p=restP;
 float x=abs(p.x),y=p.y-1600.,z=p.z;
 vec2 q=vec2(x,y);
 float front=smoothstep(40.,72.,z);
 vec2 uv=vec2(p.x+.41*p.z,y-.24*p.z);
 vec3 big=speck(uv*.13);
 // Cross two projections to keep grain from stretching under the chin.
 vec2 sideUV=vec2(z-.46*p.x,y+.62*z);
 vec3 small=(speck(uv*.69)+speck(sideUV*.69))*.5;
 vec3 fine=(speck(uv*3.7)+speck(sideUV*3.7))*.5;
 vec3 dust=speck(sideUV*8.);
 float cheek=mask(q,vec2(42.,21.),vec2(25.,18.))*front;
 float nose=mask(q,vec2(0.,14.),vec2(19.,18.))*front;
 float ear=smoothstep(66.,78.,x)*smoothstep(-32.,6.,y)*(1.-smoothstep(56.,80.,y));
 float eye=mask(q,vec2(32.,48.),vec2(21.,14.))*front;
 float mouthY=y+21.+.9*smoothstep(15.,25.,x);
 float lipTop=7.15+1.4*exp(-pow(abs(x-6.)*.22,2.));
 float lipWidth=1.-smoothstep(5.,31.,x);
 float lip=(1.-smoothstep(-1.1,1.25,abs(mouthY)-mix(9.15,lipTop,step(0.,mouthY))*lipWidth+.55))*smoothstep(72.,83.,z)*(1.-smoothstep(22.,28.,x));
 float cavity=front*mask(q,vec2(0.,-19.),vec2(25.,18.))*(1.-smoothstep(72.,85.,z));
 float lipRidge=speck(vec2(p.x*2.2,y*.21)).x;
 float blush=cheek*.44+nose*.31+ear*.78+eye*.52;
 vec3 skin=tone*vec3(1.+.07*blush,1.-.25*blush,1.-.16*blush);
 skin*=1.+(big.g-.5)*.095+(small.g-.5)*.085+(fine.x-.5)*.075;
 skin*=mix(vec3(1.),vec3(.88,.79,.73),smoothstep(.64,.97,small.r)*.45*front);
 skin=mix(skin,skin*mix(vec3(.84,.54,.62),vec3(.86,.49,.55),feminine)*(.82+.27*lipRidge),lip);
 skin*=1.-.87*cavity;
 float beardShadow=mask(q,vec2(26.,-38.),vec2(34.,23.))*front;
 skin*=1.-beardShadow*vec3(.105,.07,.05);
 float beard=front*(1.-smoothstep(-12.,13.,y-.29*x))*(1.-mask(q,vec2(0.,-20.),vec2(31.,18.)));
 skin=mix(skin,skin*vec3(.57,.65,.72),beard*(1.-feminine)*(.36+.64*smoothstep(.64,.87,fine.b)));
 // Brow density and fine, outward-swept fibres.
 float arch=68.+6.*sin(clamp((x-15.)/43.,0.,1.)*3.45)-.13*(x-28.);
 float t=y-arch;
 float bw=4.6-.8*feminine-2.5*smoothstep(31.,57.,x);
 float fibers=speck(vec2(x*.58,(t-.30*x)*5.)).r;
 float brows=front*smoothstep(9.,17.,x)*(1.-smoothstep(46.,59.,x))*
 (1.-smoothstep(bw*.22,bw+1.7,abs(t)+1.7*(fibers-.45)));
 float lids=front*mask(q,vec2(32.,47.),vec2(14.,8.));
 skin*=1.-.29*lids;
 float u=(x-32.5)/13.5;
 float lash=mask(q,vec2(32.,46.3+u+5.6*(1.-u*u)),vec2(14.,1.05))*front;
 skin*=1.-.84*lash*(1.-smoothstep(.72,1.,abs(u)));
 // Fade the scalp at the shared root boundary around the ears and nape.
 float fade=mix(1.3,.38,smoothstep(62.,107.,y));
 float temple=smoothstep(48.,67.,x)*(1.-smoothstep(27.,45.,z))*smoothstep(-70.,-41.,z)*(1.-smoothstep(67.,96.,y));
 float scalp=smoothstep(mix(-6.*fade,-1.8,temple),mix(14.*fade,6.,temple),
                         scalpDistance+(small.b+fine.r-1.)*mix(4.,1.7,temple));
 float strands=speck(vec2(uv.x*4.6,uv.y*1.2)).r;
 skin=mix(skin,vec3(.019,.011,.008)*(.55+strands),scalp*(.94+.06*fine.b));
 skin=mix(skin,vec3(.028,.015,.011),brows*(.66+.34*fibers));
 // Follow the contoured rib knit at the wrist and base of the neck.
 float aa=clamp(fwidth(border)*.56,.18,1.7);
 float suit=1.-smoothstep(-aa,aa,border);
 float band=smoothstep(-17.7,-16.2,border);
 float stitch=cos((uv.x+uv.y)*3.8);
 vec3 knit=suitColor;
 knit*=.94+.12*fine.r+band*(.19+.065*stitch);
 knit*=1.-.42*exp(-abs(border+17.)*.85);
 knit*=1.+.24*exp(-abs(border+1.)*.8);
 skin*=1.-.25*exp(-abs(border-.6)*.55);
 skin=mix(skin,knit,suit);
 float pore=.108+.03*nose+.05*scalp;
 vec3 n=normalize(N+vec3(fine.rg-.5,0.)*pore+vec3(dust.rg-.5,0.)*.044);
 float facing=max(0.,dot(n,V));
 float occ=clamp(visibility,0.,1.);
 occ=pow(occ,1.6)*.96+.04;
 occ+=.22*lids*(1.-occ);
 float key=dot(n,light);
 vec3 wrap=vec3(.41,.24,.18);
 vec3 direct=max(vec3(0.),(key+wrap)/(1.+wrap));
 vec3 fill=mix(vec3(.095,.086,.084),vec3(.23,.292,.405),n.y*.5+.5);
 float rim=max(0.,dot(n,back));
 vec3 radiance=skin*(direct*vec3(1.01,.96,.92)*warmth+fill+rim*vec3(.98,1.28,1.65))*occ;
 radiance+=skin*vec3(.34,.054,.025)*max(0.,-key)*(.15+ear)*occ;
 float oil=.42+.7*nose+.28*cheek+1.15*lip;
 radiance+=lip*(.45+.55*lipRidge)*glint(n,normalize(vec3(-.32,.72,1.)),64.)*.062*occ;
 float rough=glint(n,light,30.)*.052+glint(n,light,124.)*.037;
 radiance+=(rough*oil+glint(n,back,36.)*vec3(.19,.23,.31))*occ*(1.-.86*suit)*(1.-.86*scalp);
 radiance+=vec3(.04,.053,.066)*pow(1.-facing,4.)*occ*(.23+rim);
 gl_FragColor=vec4(film(radiance),1.);
 #include <colorspace_fragment>
}
`;
const eye = `
void main(){
 vec3 n=normalize(N);
 vec2 p=(restP.xy-gaze)*vec2(1.10,.97);
 float d=length(p);
 float angle=atan(p.y,p.x);
 float fibre=speck(vec2(angle*29.,d*6.)).r;
 float strand=speck(vec2(angle*73.,d*14.)).b;
 float lidY=restP.y+blink*.64+.25*restP.x*restP.x;
 float shade=(1.-smoothstep(-.06,.42,lidY))*.42+.082;
 shade*=1.-.7*smoothstep(.4,.92,abs(restP.x));
 vec3 sclera=mix(vec3(.56,.48,.42),vec3(.40,.22,.17),smoothstep(.51,1.,abs(restP.x)));
 vec3 iris=mix(vec3(.13,.067,.023),vec3(.068,.095,.076),smoothstep(.18,.34,d));
 iris*=.32+.86*fibre+.57*strand;
 iris*=1.-.89*smoothstep(.34,.415,d);
 iris=mix(vec3(.003,.002,.002),iris,smoothstep(.167,.189,d));
 vec3 color=mix(iris,sclera,smoothstep(.413,.448,d));
 color*=shade*(.45+.64*max(dot(n,light),0.));
 color+=vec3(.12,.16,.21)*smoothstep(.08,.42,n.y)*shade;
 float reflection=glint(n,normalize(vec3(-.35,.19,1.)),570.);
 color+=(reflection*vec3(2.4,2.1,1.85)+glint(n,normalize(vec3(.75,.24,1.)),420.)*.21)
     *(1.-smoothstep(.32,.53,lidY));
 gl_FragColor=vec4(film(color),1.);
 #include <colorspace_fragment>
}
`;
const tissue = `
void main(){
 vec3 n=normalize(N);
 float groove=exp(-80.*restP.x*restP.x)*smoothstep(0.,.65,restP.y);
 float wrap=.12+.34*max(0.,dot(n,light));
 vec3 color=tone*wrap*(1.-.32*groove)*(.5+.5*max(0.,restP.z));
 color+=.012*glint(n,light,38.);
 gl_FragColor=vec4(film(color),1.);
 #include <colorspace_fragment>
}
`;
const dental = `
uniform float lower;
void main(){
 vec3 n=normalize(N);
 float depth=smoothstep(.058,.081,restP.z);
 float edge=mix(1.5778-restP.y,restP.y-1.5791,lower)*1000.;
 float shade=(.065+.935*depth*depth)*(.38+.62*smoothstep(-9.,-.7,edge));
 vec3 enamel=mix(tone*vec3(1.,.84,.73),vec3(.87,.86,.81),smoothstep(-6.,0.,edge));
 vec3 color=enamel*(.19+.18*max(0.,dot(n,light))+.09*glint(n,light,42.))*shade*(1.-.36*lower);
 gl_FragColor=vec4(film(color),1.);
 #include <colorspace_fragment>
}
`;
export function portraitMaterial(type, tone) {
  return new T.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: shared + { skin, eye, dental, tissue }[type],
    uniforms: {
      tone: { value: new T.Color(tone) },
      power: { value: 1 },
      warmth: { value: 1 },
      feminine: { value: 0 },
      grain: { value: noise },
      gaze: { value: new T.Vector2() },
      blink: { value: 0 },
      lower: { value: 0 },
    },
  });
}

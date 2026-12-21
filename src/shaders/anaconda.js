// The material coordinates are bound to the body, including under twist.
// The optical highlights are evaluated in view space for the close shot.
export const skinVertex = /* glsl */`
varying vec2 vUV;
varying vec3 vNormalView, vEye;
varying float vGround;
void main() {
  vGround = (modelMatrix * vec4(position,1.)).y;
  vUV = uv;
  vec4 p = modelViewMatrix * vec4(position,1.);
  vNormalView = normalMatrix * normal;
  vEye = -p.xyz;
  gl_Position = projectionMatrix * p;
}
`;

export const skinFragment = /* glsl */`
uniform float uClock, uFade, uBurst, uPower;
varying vec2 vUV;
varying vec3 vNormalView, vEye;
varying float vGround;
float hash(vec2 p) {
  vec3 q=fract(p.xyx*vec3(.1031,.11369,.13787));
  q+=dot(q,q.yzx+19.19);
  return fract((q.x+q.y)*q.z);
}
void main(){
  vec3 N = normalize(vNormalView);
  vec3 V = normalize(vEye);
  float a = vUV.x*6.283185;
  float back = cos(a);
  float t = max(vUV.y,0.);
  float skull = 1.-smoothstep(-.18,.054,vUV.y);
  float side = abs(fract(vUV.x+.5)-.5);
  // A single longitudinal scale grid runs through the shared neck ring.
  vec2 p = vec2(vUV.x*40., t*158.+min(vUV.y,0.)*23.);
  #ifdef LOWER
    p = vec2(vUV.x*37.,t*22.);
  #endif

  // Staggered overlapping scutes. Fade the micro-normal at a distance
  // so the scale highlights do not sparkle at phone resolution.
  float aa = 1.-smoothstep(.32,1.05,length(fwidth(p)));
  p.x += .5*mod(floor(p.y),2.);
  vec2 q=fract(p)-.5;
  float grain=hash(floor(p));
  float seam=max(abs(q.x)*1.76 + .42*abs(q.y),abs(q.y)*1.90 + .58*q.x*q.x);
  float edge = smoothstep(.67,.99,seam);
  float rim = 1.-abs(dot(N,V));
  vec3 T=normalize(cross(N,vec3(.01,1.,.02)));
  vec3 B=cross(N,T);
  vec3 M=normalize(N+aa*(T*q.x*.50+B*q.y*.44)*(1.-edge*.7));
  vec3 light=normalize(vec3(-.38,.81,.46));
  float sky=smoothstep(-.65,.86,M.y);
  float sun=clamp(dot(M,light),0.,1.);
  vec3 H=normalize(light+V);
  float spec=pow(max(0.,dot(M,H)),42.);
  float sheen=pow(max(0.,dot(M,normalize(vec3(.41,.87,.29)+V))),17.);
  // Erode in a wave with an irregular leading edge. Vary the front
  // continuously across each scale, including around the nape.
  float breakUp = .09*sin(11.*a + t*137.) + .07*sin(17.*a - t*263.);
  float erosion = uBurst*2.91 - .16*grain - .72*t + breakUp;
  if(vGround<.002 || erosion>.54 || uFade<.004) discard;

  // Dark olive saddle, ochre flanks and a pale underside. Dorsal
  // blotches alternate down either side of the spine. The smaller
  // flank markings have dark rings and a yellow centre.
  vec3 olive = vec3(.117,.086,.031);
  vec3 ochre = vec3(.319,.201,.065);
  vec3 jet = vec3(.008,.007,.005);
  float noise = sin(53.*a+71.*t)*.008 + (grain-.5)*.017*aa;
  float belly = 1.-smoothstep(-.85,-.48,back+noise);
  vec3 col = mix(ochre,olive,smoothstep(-.17,.94,back));
  col = mix(col,vec3(.45,.308,.135),belly);
  float longitudinal=t*14.5+.13*sin(t*30.)+.24*sin(a)+.19*cos(3.*a);
  float d=length(vec2((side-.114)*11.,(fract(longitudinal)-.5)*3.02));
  float spots=1.-smoothstep(.91,1.05,d+noise*6.);
  float rings=length(vec2((side-.264-.009*sin(t*102.))*23.,(fract(longitudinal*1.47)-.5)*2.95));
  col=mix(col,jet,max(spots,1.-smoothstep(.92,1.12,rings+noise*7.)));
  col=mix(col,vec3(.55,.319,.06),1.-smoothstep(.38,.57,rings+noise*8.));
  col*=1.-.26*edge*aa;
  #ifdef LOWER
    col=mix(vec3(.13,.075,.028),vec3(.41,.253,.093),smoothstep(.03,.26,side));
  #else
    if(skull>0.) {
      float cheek=clamp(vUV.y+1.,0.,1.);
      float band=.238-.075*sin(3.96*cheek)+.023*cheek;
      vec3 crown=mix(vec3(.057,.046,.017),vec3(.224,.137,.037),smoothstep(.115,.28,side));
      float stripe=1.-smoothstep(.023,.032,abs(side-band+noise*.67));
      crown=mix(crown,jet,stripe*smoothstep(.025,.27,cheek));
      crown=mix(crown,vec3(.56,.412,.196),smoothstep(.25,.319,side+noise));
      crown*=1.-.40*edge*aa;
      crown*=.89+.10*sin(cheek*36.+sin(a*1.24))+.10*grain;
      crown*=1.-.48*smoothstep(.337,.39,side);
      col=mix(col,crown,skull);
    }
  #endif
  col*=1.+(grain-.5)*.59*aa;
  col*=.26+.59*sky+.57*sun;
  col+=vec3(.82,.81,.67)*(spec*.38+sheen*.13)*(.48+.52*grain);
  col+=vec3(.40,.38,.29)*pow(rim,3.6)*(.12+.45*sky);
  float flash=pow(max(0.,cos(uClock*5.4+t*15.)),9.);
  col+=vec3(1.,.54,.09)*pow(rim,5.)*(.16+flash*.86)*uPower;
  col+=vec3(1.06,.47,.06)*smoothstep(.14,.58,erosion);
  col*=.42+.58*smoothstep(.015,.12,vGround);
  gl_FragColor=vec4(col,uFade);
}
`;

// The sockets follow the crown ellipses. Reveal the iris between two
// moving lid edges, then constrict the pupil just before the lunge.
export const eyeFragment = /* glsl */`
varying vec2 vUV;
varying vec3 vNormalView, vEye;
uniform float uOpen, uFocus, uOpacity;
void main(){
  vec2 p = (vUV-.5)*2.;
  float x = p.x;
  float h = 1.-smoothstep(.06,.96,abs(x));
  float line = -.26*x+.045*sin(x*4.);
  float y = p.y-line;
  float top = h*(.012+.47*uOpen);
  float bottom = -h*(.018+.44*uOpen);
  float edge=max(y-top,bottom-y);
  float aa=max(.012,fwidth(edge)*.65);
  float rim=1.-smoothstep(.10,.29,edge);
  if(abs(x)>.96 || rim<.003) discard;
  vec2 q=vec2((x-.09)*1.53,p.y+.014);
  float r=length(q);
  float a=atan(q.y,q.x);
  float streak=.5+.25*sin(a*43.+5.*sin(a*8.)+r*12.)+.25*sin(a*89.+cos(16.*a)+r*7.);
  vec3 fire=mix(vec3(.29,.016,.002),vec3(1.44,.416,.023),streak);
  fire*=.46+1.1*smoothstep(.06,.57,r);
  fire+=vec3(1.1,.24,.024)*(1.-smoothstep(.012,.06,abs(r-.48)));
  vec3 iris=mix(fire,vec3(.015,.003,.001),smoothstep(.48,.59,r));
  float slit=abs(q.x)+.73*q.y*q.y-mix(.236,.105,uFocus);
  iris+=vec3(.72,.31,.04)*exp(-abs(slit)*36.);
  iris=mix(vec3(.003,.001,.004),iris,smoothstep(-aa,aa,slit));
  vec3 N=normalize(vNormalView), V=normalize(vEye);
  vec2 shine=q-vec2(-.19,.193)+.074*reflect(-V,N).xy;
  iris+=vec3(.18,.23,.28)*smoothstep(.06,.39,p.y);
  iris+=vec3(2.1,1.95,1.67)*(1.-smoothstep(.034,.084,length(shine)));
  iris+=vec3(1.3,.94,.52)*(1.-smoothstep(.013,.041,length(shine-vec2(.133,.033))));
  iris*=.53+.47*smoothstep(.0,.19,top-y);
  float fold=1.-smoothstep(.01,.065,abs(edge-.118));
  vec3 lid=mix(vec3(.008,.005,.003),vec3(.154,.106,.045),fold*(.68+.28*cos(x*41.)));
  vec3 col=mix(iris,lid,smoothstep(-aa,aa,edge));
  gl_FragColor=vec4(col,rim*uOpacity*(1.-smoothstep(.73,.96,abs(x))));
}
`;

export const shadowFragment = /* glsl */`
varying vec2 vUV;
uniform float uFade;
void main(){
  float softness = 1.-smoothstep(.04,.85,abs(vUV.x));
  gl_FragColor=vec4(.017,.009,.003,.74*softness*vUV.y*uFade);
}
`;

// Two gold slipstreams skim the ground around the animal. The leading
// edge pulses at the nose and breaks up into streaks down the flanks.
export const streakFragment = /* glsl */`
varying vec2 vUV;
uniform float uFade, uClock, uWind, uBurst;
void main(){
  float t=vUV.y;
  float u=vUV.x;
  float s=sign(u);
  float p=t*31.+s*2.9-uClock*11.;
  float n=.55*sin(3.*p)+.23*sin(5.*p)+.1*sin(14.*p);
  float a=abs(u)-(.48+.058*sin(p)+.033*n);
  float flash=pow(.5+.5*cos(.66*p),3.);
  float core=1.-smoothstep(.003,.038+.03*flash,abs(a));
  float halo=exp(-abs(a)*12.);
  float outer=1.-smoothstep(.002,.019,abs(a-.22-.033*sin(p*.65)));
  float alpha=smoothstep(.0,.09,t)*(1.-smoothstep(.48,1.,t))*(.48+.52*flash);
  vec3 col=vec3(1.,.30,.016)*halo*.90+vec3(2.,1.25,.23)*(core+outer*flash);
  gl_FragColor=vec4(col,alpha*uFade*(1.-uWind)*(1.-smoothstep(.01,.34,uBurst)));
}
`;

export const fieldVertex = /* glsl */`
varying vec2 vUV;
void main(){
  vUV=uv;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}
`;
// From the last neck sample to the gloves, the belly presses two torn
// banks into the pitch. Only the leading edge moves. Soil stays in place.
export const scrapeFragment = /* glsl */`
uniform float uAge;
uniform sampler2D uNoise;
varying vec2 vUV;
void main(){
  vec2 p = vec2(vUV.x - .5, .5 - vUV.y) * 2.;
  vec3 dirt = texture2D(uNoise, p * .79).rgb;
  vec3 grit = texture2D(uNoise, p * 3.8).rgb;
  float z = p.y + .19 * (dirt.g - .5);
  float press = smoothstep(.0,.19,uAge);
  float nose = .44 + .29 * press;
  float taper = smoothstep(-.97,-.27,z) * (1. - smoothstep(nose-.18,nose+.16,z));
  float x = p.x + .058 * (dirt.r - .5) + .021 * (grit.b - .5);
  float w = abs(x) - (.17 + .17 * (1.-smoothstep(-.61,.54,z))) * taper;
  float groove = 1. - smoothstep(.0,.06,abs(w));
  float bank = 1. - smoothstep(.0,.085,abs(w - .09));
  float stria = texture2D(uNoise,vec2(x*4.3, p.y*.34)).g;
  float edge = w + .29*(dirt.g-.5) + .18*(grit.r-.5);
  float coverage = (1.-smoothstep(-.19,.31,edge)) * taper;
  float light = .27 + .40*dirt.r + .23*grit.g + .21*stria;
  vec3 soil = mix(vec3(.049,.024,.012),vec3(.29,.154,.062),light);
  soil *= 1. - .71*groove - .27*(1.-smoothstep(-.38,.0,w));
  soil += vec3(.108,.086,.031)*bank*(.27+grit.b);
  float fade = smoothstep(.0,.065,uAge) * (1. - smoothstep(.43,.97,uAge));
  gl_FragColor = vec4(soil,coverage*fade*(.63+.32*grit.b));
}
`;

// Two uneven, low fans of dust shear away from the stopped head. Heavy
// grains settle quickly. Fine particles hang just above the torn edges.
export const impactDustVertex = /* glsl */`
uniform float uAge, uPixels;
varying vec4 vCloud;
void main(){
  float seed = position.x;
  float side = position.z < .5 ? -1. : 1.;
  float along = fract(2.*position.z);
  float t = max(0.,uAge - .12*along - .05*position.y);
  float f = clamp(t/(.39+.48*seed),0.,1.);
  float spread = 1.-exp(-4.7*f);
  vec3 p = vec3(side*(.09+spread*(.26+.64*position.y)), .04, -.09-.62*along);
  p.z += (.31 - .58*along)*spread + .07*seed;
  p.y += (.085+.33*seed)*spread - .084*f*f;
  vec4 view=modelViewMatrix*vec4(p,1.);
  gl_Position=projectionMatrix*view;
  float size=(.12+.57*spread)*(.73+.48*along);
  gl_PointSize=clamp(size*.5*uPixels*projectionMatrix[1][1]/max(.3,-view.z),1.,146.);
  float density=smoothstep(0.,.12,f)*(1.-smoothstep(.24,1.,f));
  vCloud=vec4(position.xy,f,density*(.42-.19*seed));
}
`;

// A short-lived scrape stamped under the nape. The texture stays fixed
// to the pitch. The amber seams cool before the displaced soil settles.
export const furrowVertex = /* glsl */`
attribute float born;
uniform float uAge;
varying vec2 vStrip, vPitch;
varying float vAge;
void main(){
  vStrip=uv;
  vPitch=position.xz;
  vAge=max(0.,uAge-born);
  gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
}
`;
export const furrowFragment = /* glsl */`
uniform sampler2D uNoise;
uniform float uFade;
varying vec2 vStrip,vPitch;
varying float vAge;
void main(){
  vec3 grit=texture2D(uNoise,vPitch*1.34).rgb;
  vec3 drag=texture2D(uNoise,vec2(vStrip.x*.65,vStrip.y*.18)).rgb;
  float w=abs(vStrip.x+.14*(grit.r-.5)+.18*(drag.g-.5));
  float lip=1.-smoothstep(.02,.18,abs(w-.49-.17*(drag.b-.5)));
  float rib=smoothstep(.6,.98,cos(79.*w+2.*drag.r+1.4*vStrip.y));
  float soil=smoothstep(.21,.67,grit.r+.21*drag.b);
  // Hairline forks along the shear boundary left by the belly.
  float y=vStrip.y*1.83+step(0.,vStrip.x)*.48;
  float bend=w*.23+abs(fract(w*2.3+y*.24)-.5)*.18;
  float fault=abs(fract(y+bend+.13*grit.g)-.5);
  float split=abs(fault-max(0.,w-.51)*.58);
  float crack=(1.-smoothstep(.004,.028,min(fault,split+.009)))
    *smoothstep(.18,.4,w)*(1.-smoothstep(.62,.98,w));
  float alpha=max(crack,1.-smoothstep(.24,.86,w+.29*(grit.g-.4)));
  vec3 earth=mix(vec3(.066,.026,.011),vec3(.30,.158,.045),soil);
  earth*=.53+.49*drag.r+.4*rib+.45*lip;
  vec3 edge=mix(vec3(.17,.114,.031),vec3(.54,.42,.105),grit.b);
  vec3 col=mix(earth,edge,lip*.69);
  col+=vec3(1.6,.66,.052)*lip*pow(drag.r,2.)*(1.-smoothstep(.1,.62,vAge));
  col=mix(col,vec3(.026,.009,.004),crack*.97);
  float fade=(1.-smoothstep(.58,1.86,vAge))*uFade;
  gl_FragColor=vec4(col,alpha*fade*(.78+.19*soil)*smoothstep(0.,.72,vStrip.y));
}
`;

// Each edge vertex also emits one small fleck of turf. Emission time is
// stored on the vertex, so a stopped head cannot keep spraying debris.
export const sodVertex = /* glsl */`
attribute float born;
uniform float uAge,uFade,uPixels;
varying vec4 vSod;
void main(){
  float r=fract(sin(uv.y*32.+uv.x*13.)*3881.17);
  float t=max(0.,uAge-born);
  float duration=.17+.24*r;
  float f=clamp(t/duration,0.,1.);
  vec3 p=position;
  p.y+=4.9*t*(duration-t);
  p.xz+=vec2(cos(r*36.),sin(r*36.))*f*(.12+.27*r);
  vec4 view=viewMatrix*vec4(p,1.);
  gl_Position=projectionMatrix*view;
  gl_PointSize=clamp(uPixels*(.015+.038*r)/max(.2,-view.z),1.,16.);
  vSod=vec4(mix(vec3(.142,.057,.012),vec3(.53,.58,.098),smoothstep(.44,.93,r)),
    uFade*(1.-smoothstep(.72,1.,f)));
}
`;
export const sodFragment = /* glsl */`
varying vec4 vSod;
void main(){
  vec2 p=gl_PointCoord-.5;
  float d=abs(p.x-.4*p.y)+abs(p.y);
  gl_FragColor=vec4(vSod.rgb*(1.1-p.y),vSod.a*(1.-smoothstep(.32,.5,d)));
}
`;

// Shear on each bank throws soil out under the belly. Large grains
// fall back quickly, fine dust rolls up and lingers over the old turn.
export const wakeVertex = /* glsl */`
attribute float born;
attribute vec2 outward;
uniform float uAge,uFade,uPixels,uSpacing;
varying vec4 vCloud;
void main(){
  vec2 seed=fract(sin(vec2(uv.y*11.31+uv.x*7.71,uv.y*33.1-uv.x*21.4))*3491.73);
  float age=max(0.,uAge-born);
  float f=age/(.46+.48*seed.y);
  if(f>=1.){
    gl_Position=vec4(2.,2.,2.,1.);
    gl_PointSize=1.;
    return;
  }
  float spread=f*(2.-f);
  vec3 p=position;
  vec2 along=vec2(-outward.y,outward.x)*uv.x;
  p.xz+=outward*(-.21+spread*(.22+.64*seed.x));
  p.xz+=along*(.29*spread-.11+seed.y*.16)+vec2(.15,-.08)*age;
  p.y+=.045+spread*(.11+.46*seed.y)-.16*f*f*(1.-seed.y);
  vec4 view=viewMatrix*vec4(p,1.);
  gl_Position=projectionMatrix*view;
  float size=(.25+.85*spread)*(.62+.63*seed.x);
  gl_PointSize=clamp(size*.5*uPixels*projectionMatrix[1][1]/max(.3,-view.z),1.,152.);
  float opacity=smoothstep(0.,.09,f)*(1.-smoothstep(.19,1.,f));
  vCloud=vec4(seed,f,opacity*uFade*(.29+.21*seed.y)*(uSpacing/.14));
}
`;
export const wakeFragment = /* glsl */`
uniform sampler2D uNoise;
varying vec4 vCloud;
void main(){
  vec2 p=gl_PointCoord-.5;
  vec2 flow=vCloud.xy+vec2(.035,.11)*vCloud.z;
  vec3 eddy=texture2D(uNoise,p*.31+flow).rgb;
  float fine=texture2D(uNoise,p*.71+flow.yx+.09*eddy.rg).a;
  float d=length(p)+.23*(eddy.r-.5)+.13*(fine-.5);
  float density=(1.-smoothstep(.07,.47,d))*smoothstep(.14,.68,.73*eddy.g+.27*fine);
  float light=clamp(.44-p.y+.65*(eddy.b-.5)+.20*vCloud.z,0.,1.);
  vec3 earth=mix(vec3(.16,.065,.018),vec3(.96,.68,.32),light);
  gl_FragColor=vec4(earth,density*vCloud.w);
}
`;

// The rising serpent lifts dust from the breach during the cast.
export const dustVertex = /* glsl */`
uniform float uClock,uPixels,uFade;
uniform vec3 uBreach;
varying float vFade;
varying vec2 vSeed;
void main(){
  float a=position.z*6.283185;
  float t=clamp((uClock-position.y*.30-.145)*1.02,0.,1.);
  vec3 p=uBreach+vec3(cos(a),0.,sin(a))*(.23+(.38+position.x)*t);
  p.y=.063+(.57+position.x*.82)*t*(1.-.52*t);
  vFade=.38*sin(t*3.14159)*uFade;
  vSeed=position.xy;
  vec4 pos=modelViewMatrix*vec4(p,1.);
  gl_Position=projectionMatrix*pos;
  gl_PointSize=clamp(uPixels*(.304+.39*t)*(.47+position.x)/max(-pos.z,.6),1.,124.);
}
`;
export const dustFragment = /* glsl */`
uniform sampler2D uNoise;
varying float vFade;
varying vec2 vSeed;
void main(){
  float n=texture2D(uNoise,gl_PointCoord*.12+vSeed).r;
  float d=length(gl_PointCoord-.5)+.27*(n-.5);
  gl_FragColor=vec4(mix(vec3(.28,.12,.024),vec3(.84,.60,.29),n),vFade*(1.-smoothstep(.13,.5,d)));
}
`;

export const sparksVertex = /* glsl */`
uniform float uClock,uFade,uPixels,uBurst,uPower,uWind;
uniform vec3 uBreach;
varying vec3 vTint;
void main(){
  float r=position.x, h=position.y, a=position.z*6.283185;
  float life=fract(uClock*(.78+h)+r);
  float theta=a+life*4.3;
  float radial=(.21+.93*r)*(.35+life);
  vec3 spiral=vec3(cos(theta)*radial,life*(.68+h*1.82),sin(theta)*radial-.62);
  vec3 chase=vec3(cos(theta)*radial*.71,.22+life*(.33+h),-life*4.6);
  float t=clamp((uClock-.17-h*.31)*1.41,0.,1.);
  float eject=1.-smoothstep(.82,1.21,uClock);
  vec3 plume=uBreach+vec3(cos(a),0.,sin(a))*(.16+t*(.12+1.25*r));
  plume.y=.05+t*(.48+2.72*r)-2.11*t*t;
  vec3 p=mix(chase,mix(spiral,plume,eject),uWind);
  float b=clamp(uBurst*1.38-h*.24,0.,1.);
  vec3 spray=vec3(cos(a),0.,sin(a))*b*(1.4+r*2.4);
  spray.y=.18+(3.+h*5.)*b-7.5*b*b;
  p=mix(p,spray,smoothstep(0.,.14,uBurst));
  float light=mix(sin(life*3.14159),1.-b,smoothstep(0.,.12,uBurst));
  light=mix(light,sin(t*3.14159)*(1.7-.96*t),eject*uWind);
  // Keep the impact readable against the dirt lifted by the gloves.
  light*=1.-.50*smoothstep(.0,.14,uBurst);
  vTint=mix(vec3(.55,.25,.025),vec3(1.85,1.32,.41),r)*light*uFade;
  vec4 pos=modelViewMatrix*vec4(p,1.);
  gl_Position=projectionMatrix*pos;
  gl_PointSize=clamp(uPixels*(.009+.029*h)*(.7+uPower)*light/max(-pos.z,.5),1.,26.);
}
`;
export const sparksFragment = /* glsl */`
varying vec3 vTint;
void main(){
  vec2 p=abs(gl_PointCoord*2.-1.);
  float d=p.x+p.y;
  float a=1.-smoothstep(.14,.89,d);
  gl_FragColor=vec4(vTint*(1.+a*2.),a);
}
`;

// Stagger the particles along a few vortex arms. Depth testing keeps the
// strands behind the shoe, between panels and in front of the serpent.
export const drawVertex = /* glsl */`
uniform float uDraw, uGlove, uWake, uRelease;
varying vec2 vStrip;
varying float vEnergy, vSeed;
void main() {
  float seed = position.y;
  if (uWake > 0.) {
    float life = fract(2.6 * uRelease + position.z * 7.);
    float t = uv.x * (.27 + .62 * seed) + .11 * life;
    float a = position.x + position.z + t * 2.3 + uRelease * 3.;
    float radius = .129 + t * (.07 + .15 * seed);
    float width = uv.y * (.004 + .017 * seed) * (1. - t);
    vec2 ring = vec2(cos(a), sin(a));
    vec3 p = vec3(-t * uWake, ring * radius + vec2(-ring.y, ring.x) * width);
    vStrip = uv;
    vSeed = seed;
    vEnergy = 1.75 * sin(3.14159 * life) * smoothstep(.0, .32, uWake)
      * (1. - smoothstep(.47, 1., uRelease));
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
    return;
  }
  float t = uDraw + .40 * uDraw * uDraw;
  float age = fract(t * (.86 + seed * 1.17) + 5.1 * position.z);
  float tail = uv.x;
  float span = mix(.04, .59, seed * seed) * (1. - .52 * uGlove);
  float flight = mix(1. - age, age, uGlove);
  float spread = 1. - smoothstep(.76, 1., uDraw) * (1. - uGlove);
  float r = .116 + spread * (flight * (.22 + .52 * seed) + span * tail) * (1. - .35 * uGlove);
  float phase = position.x + .71 * t;
  float curl = mix(1.74, -.72, uGlove) * (1. - exp(-3.2 * r));
  float a = phase + curl + .07 * sin(phase * 7. + 12. * r);
  vec2 axis = vec2(cos(a), sin(a));
  float width = (.0055 + .016 * seed * seed) * (1. - .66 * tail);
  vec2 ribbon = axis * r + vec2(-axis.y, axis.x) * uv.y * width;
  vec3 p = vec3(ribbon, position.z * (.18 + r * .91));
  // Skim the soil and kick the lowest trails up along the leather.
  if (p.y < -.085) p.y = -.085 - (p.y + .085) * .46;
  p.y += uGlove * .11 * age * age;
  vStrip = uv;
  vSeed = seed;
  vEnergy = 1.57 * smoothstep(0., .16, age) * (1. - smoothstep(.66, 1., age))
    * smoothstep(0., .19, uDraw) * (1. - smoothstep(.81, 1., uDraw))
    * (1. - smoothstep(.48, .88, r)) * (1. - .17 * uGlove);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
}
`;
export const drawFragment = /* glsl */`
varying vec2 vStrip;
varying float vEnergy, vSeed;
void main() {
  float d = vStrip.y, u = vStrip.x;
  float tip = exp(-1050. * (u - .054) * (u - .054));
  float aa = max(.17, fwidth(d) * .58);
  float core = exp(-d*d/(aa*aa)) * (.17/aa);
  float halo = exp(-4.8*d*d);
  float fade = smoothstep(0., .05, u) * (1. - smoothstep(.03, 1., u));
  vec3 tint = mix(vec3(1., .42, .06), vec3(.71, 1., .51), smoothstep(.74, .98, vSeed));
  vec3 col = tint * (.24 * halo + .75 * core) + vec3(1., .88, .55) * (core + tip * halo);
  gl_FragColor = vec4(col, fade * vEnergy);
}
`;
export const pulseVertex = /* glsl */`
varying vec2 vRadial;
void main() {
  vRadial = position.xy;
  vec4 center = modelViewMatrix * vec4(0., 0., 0., 1.);
  gl_Position = projectionMatrix * (center + vec4(position.xy, 0., 0.));
}
`;
export const pulseFragment = /* glsl */`
uniform float uDraw, uRelease, uGlove;
uniform sampler2D uNoise;
varying vec2 vRadial;
void main() {
  vec2 p = vRadial;
  float r = length(p);
  float power = smoothstep(.03, .65, uDraw);
  // Advect two scales of turbulence along the same spiral as the filaments.
  float a = r * 4.1 + 2.6 * (1. - uDraw);
  vec2 flow = mat2(cos(a),sin(a),-sin(a),cos(a)) * p;
  flow *= 1. + 1.7 * uDraw;
  float noise = texture2D(uNoise, .86 * flow).g * .70 + texture2D(uNoise, 2.4 * flow).r * .30;
  float edge = abs(r - .136);
  float wisp = smoothstep(.40,.77,noise);
  float corona = exp(-edge * 32.) * (.32 + .62 * wisp) + exp(-edge * 8.) * wisp * .17;
  float flash = smoothstep(.91, 1., uDraw) * (1. - smoothstep(0., .43, uRelease));
  float shell = abs(r - .145 - .66 * uRelease + .064 * (noise - .5));
  vec3 col = vec3(1., .51, .064) * corona * power;
  col += vec3(1., .77, .32) * (flash * exp(-r * 8.) + exp(-shell * 52.) * wisp * smoothstep(.0, .21, uRelease));
  gl_FragColor = vec4(col, (1. - smoothstep(0., .93, uRelease)) * (1. - .23 * uGlove));
}
`;

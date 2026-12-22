// x is subsidence, y the strength of the break, z the passing front.
// The displacement is always nonpositive and eases back in place.
export const SUBSIDENCE = .245;
// Both materials must use the same cut, including on bare sand where the
// map never evaluates grassAlbedo. Skip the cost of the other surface early.
export const quakeCut = /* glsl */`
  #include <clipping_planes_fragment>
  if (uQuake.w > 0.) {
    vec2 offset = vGroundPos.xz - uQuake.xy;
    // Return the last few millimetres to the native mesh from the rim in.
    float radius = min(4.14, uQuake.z + .46) * smoothstep(.002,.04,uQuake.w);
    bool inside = dot(offset, offset) < radius * radius;
    #ifdef QUAKE_PATCH
      if (!inside) discard;
    #else
      if (inside) discard;
    #endif
  }
`;

export const quakeProfile = /* glsl */`
uniform vec4 uQuake;
vec3 quakeSurface(vec2 d) {
  float r = length(d);
  float wave = uQuake.w * smoothstep(-.22,.74,uQuake.z-r);
  float sink = -${SUBSIDENCE} * wave * (1.-smoothstep(.36,4.08,r));
  float edge = r + .21*sin(3.3*d.x+2.*d.y)*sin(4.*d.y-.2*d.x);
  // Let the short outer fractures die away before the surface joins the pitch.
  float broken = wave * (1.-smoothstep(2.88,3.98,edge)) * (1.-smoothstep(3.7,4.06,r));
  return vec3(sink, broken, wave);
}
`;

export const soilPose = /* glsl */`
  vec3 relief = quakeSurface(position.xz);
  vec3 transformed = position;
  transformed.xz += aChip.xy * relief.y;
  transformed.y = relief.x + relief.y * position.y;
  vSoil = transformed;
  #ifdef QUAKE_HEIGHT
    transformed.y += QUAKE_HEIGHT(transformed.xz + uQuake.xy);
  #endif
  vPlate = vec4(aChip.zw,aTone,relief.y);
`;

export const soilColor = /* glsl */`
  {
    vec2 world = vGroundPos.xz;
    vec3 surface = diffuseColor.rgb;
    vec3 grain = texture2D(uNoise, world*2.84).rgb;
    vec3 coarse = texture2D(uNoise, world*.69).rgb;
    float cap = vPlate.x + .15*(grain.r-.5) + .14*(coarse.g-.5);
    float strata = .094*sin(167.*vSoil.y + 3.6*grain.b + dot(world,vec2(4.,3.)));
    vec3 clay = mix(vec3(.107,.042,.016),vec3(.38,.219,.096),coarse.r);
    vec3 shale = mix(vec3(.1,.066,.04),vec3(.30,.248,.178),coarse.b);
    vec3 earth = mix(clay,shale,smoothstep(.34,.76,coarse.g*.61+vPlate.z*.39));
    earth *= .63+.71*grain.g+strata;
    float rim = 1.-smoothstep(.025,.15,abs(cap-.76));
    earth += vec3(.091,.062,.037) * rim * (.3+grain.g);

    // Dry grains stay on top. Expose denser ochre sand along the bevel,
    // grading into damp mineral bands deeper down in each fissure.
    vec3 packed = mix(vec3(.19,.106,.049),vec3(.54,.39,.22),smoothstep(.15,.87,cap));
    packed *= .79+.29*grain.g+.16*coarse.r+.58*strata;
    earth = mix(earth,packed,quakeSand);
    float sod = smoothstep(.3,.72,coarse.b + .22*(grain.g-.5));
    float top = mix(.31+.66*sod,.83+.15*grain.g,quakeSand) * smoothstep(.56,.95,cap);
    earth = mix(earth,surface,top);
    earth *= mix(.73+.48*vPlate.z+.13*grain.b,.94+.09*vPlate.z,quakeSand);
    float occlusion = smoothstep(.11,.93,vPlate.y+.08*(grain.b-.5));
    vec3 slab = mix(vec3(.012,.006,.003) + .09*quakeSand*packed,earth,occlusion);
    slab *= 1. - mix(.24,.14,quakeSand) * smoothstep(.045,.32,-vSoil.y);
    // Hairline cracks fill first. The final frames and the outer lip use
    // the unmodified map colour, including the painted line and footprints.
    float exposed = smoothstep(.04,.94,vPlate.w + .15*(grain.r-.5)*vPlate.w);
    diffuseColor.rgb = mix(surface,slab,exposed);
  }
`;

export const quakeDust = /* glsl */`
uniform float uAge, uPixels;
uniform vec4 uWind;
attribute vec4 aBurst;
attribute vec3 aKind;
varying vec4 vCloud;
varying vec2 vFlow;
void main(){
  float t = max(0.,uAge-aBurst.z);
  float fine = aKind.x;
  float life = mix(.35+.43*aBurst.w,1.+.68*aKind.z,fine);
  float f = min(1.,t/life);
  vec3 p = position;
  float lift = 1.-exp(-t*mix(5.,1.48,fine));
  float drop = ${SUBSIDENCE}*(1.-smoothstep(.36,4.08,length(p.xz)));
  p.xz += aBurst.xy*lift*mix(.42,.84,fine);
  p.xz += uWind.xy*uWind.z*t*lift*(.24+fine*.66);
  p.y += .026-drop+(.26+.49*aBurst.w)*lift*(1.-f*.58);
  vec4 mv = modelViewMatrix*vec4(p,1.);
  gl_Position = projectionMatrix*mv;
  float width = mix(.103+.36*lift,.24+.69*lift,fine)*(.68+.6*aKind.y);
  gl_PointSize = clamp(uPixels*projectionMatrix[1][1]*width/max(.05,-mv.z),1.,255.);
  float fade = smoothstep(0.,.14,f)*(1.-smoothstep(.18,.96,f));
  vCloud = vec4(aKind.yz,f,fade*mix(.56,.16,fine)*(.7+.55*aBurst.w));
  vFlow = vec2(fine, atan(aBurst.x,aBurst.y)+f*(aKind.z-.5)*1.8);
}
`;

export const dustColor = /* glsl */`
uniform sampler2D uNoise;
uniform float uNight;
varying vec4 vCloud;
varying vec2 vFlow;
void main(){
  float cs = cos(vFlow.y), sn = sin(vFlow.y);
  vec2 p = gl_PointCoord-.5;
  vec2 q = mat2(cs,sn,-sn,cs)*p;
  q.x *= 1.16;
  vec2 flow = vCloud.xy+vec2(.038,.104)*vCloud.z;
  vec3 curl = texture2D(uNoise,q*.35+flow).rgb;
  vec3 grit = texture2D(uNoise,q*.91+.13*curl.rg+flow.yx).rgb;
  float d = length(q)+.26*(curl.r-.5)+.15*(grit.g-.5);
  float density = (1.-smoothstep(.025,.45,d))*smoothstep(.15,.78,.64*curl.g+.36*grit.r);
  float light = clamp(.51-p.y+.61*(curl.b-.5)+.12*vCloud.z,0.,1.);
  vec3 earth = mix(vec3(.134,.058,.025),vec3(.95,.70,.39),light);
  earth = mix(earth,vec3(.68,.52,.36),.34*vFlow.x);
  gl_FragColor = vec4(earth*mix(vec3(1.),vec3(.21,.24,.34),uNight),density*vCloud.w);
}
`;

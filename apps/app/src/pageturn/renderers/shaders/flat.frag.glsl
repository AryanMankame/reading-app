#version 300 es
// A flat page, with the shadow cast on it by the turning page.
precision highp float;
precision highp int;

// #include common

in vec2 vUV;
in vec2 vXY;

uniform sampler2D uTex;
uniform sampler2D uGrain;
uniform vec2 uPage;         // size of a page
uniform int uShadowKind;    // 0 none, 1 under a curl, 2 under a slide, 3 under the landing flap
uniform vec2 uAxis;
uniform vec2 uN;
uniform float uR;
uniform float uLift;        // 0..1, how high the turning page is lifted
uniform float uShadow;
uniform float uSlideEdge;   // sheet-frame x (y when vertical) of the sliding page's edge
uniform int uVertical;
uniform float uGrainAmount;

out vec4 outColor;

const float PI = 3.14159265358979;

float rectDistance(vec2 p) {
  vec2 d = max(max(-p, p - uPage), 0.0);
  return length(d);
}

void main() {
  vec3 color = pageFilter(texture(uTex, vUV).rgb);
  float g = texture(uGrain, vUV * uPage / 128.0).r - 0.5;
  color *= 1.0 + g * uGrainAmount * 2.0;

  if (uShadowKind == 1) {
    // The roll reaches r past the axis; its shadow falls beyond that, wider
    // and darker the higher the page is lifted.
    float t = dot(vXY - uAxis, uN) - uR;
    float width = mix(4.0, uPage.x * 0.09, uLift);
    float shade = t < 0.0 ? 1.0 : exp(-t / width);
    color *= 1.0 - uShadow * uLift * shade;
  } else if (uShadowKind == 2) {
    float t = (uVertical == 1 ? vXY.y : vXY.x) - uSlideEdge;
    float shade = t < 0.0 ? 0.0 : exp(-t / 14.0);
    color *= 1.0 - uShadow * 0.6 * shade;
  } else if (uShadowKind == 3) {
    // The page across the spine, where the flap lands. The flap is the mirror
    // image (across s = πr/2) of the paper beyond the cylinder.
    float s = dot(vXY - uAxis, uN);
    vec2 mirrored = vXY + uN * (PI * uR - 2.0 * s);
    float dist = rectDistance(mirrored);
    float shade = exp(-dist / max(uR * 2.0, 10.0));
    color *= 1.0 - uShadow * 0.7 * shade * uLift;
  }

  outColor = vec4(color, 1.0);
}

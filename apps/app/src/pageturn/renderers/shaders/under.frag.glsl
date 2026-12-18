#version 300 es
// The page underneath, with the soft shadow cast by the turning page.
precision highp float;
precision highp int;

in vec2 vUV;
in vec2 vXY;

uniform sampler2D uTex;
uniform sampler2D uGrain;
uniform vec2 uPage;
uniform int uMode;          // 0 none, 1 curl shadow, 2 slide shadow
uniform vec2 uAxis;
uniform vec2 uN;
uniform float uR;
uniform float uLift;        // 0..1, how high the turning page is lifted
uniform float uShadow;
uniform float uSlideEdge;   // x of the sliding page's right edge
uniform float uGrainAmount;

out vec4 outColor;

void main() {
  vec3 color = texture(uTex, vUV).rgb;
  float g = texture(uGrain, vUV * uPage / 128.0).r - 0.5;
  color *= 1.0 + g * uGrainAmount * 2.0;

  if (uMode == 1) {
    // The roll reaches r past the axis; its shadow falls beyond that, wider
    // and darker the higher the page is lifted.
    float t = dot(vXY - uAxis, uN) - uR;
    float width = mix(4.0, uPage.x * 0.09, uLift);
    float shade = t < 0.0 ? 1.0 : exp(-t / width);
    color *= 1.0 - uShadow * uLift * shade;
  } else if (uMode == 2) {
    float t = vXY.x - uSlideEdge;
    float shade = t < 0.0 ? 0.0 : exp(-t / 14.0);
    color *= 1.0 - uShadow * 0.6 * shade;
  }

  outColor = vec4(color, 1.0);
}

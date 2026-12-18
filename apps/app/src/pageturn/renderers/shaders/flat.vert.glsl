#version 300 es
// A page lying flat: the page underneath a turn, or a page at rest.
precision highp float;
precision highp int;

layout(location = 0) in vec2 aUV;

uniform vec4 uRect;   // x, y, width, height in the canvas (CSS px)
uniform vec2 uView;
uniform vec2 uSpine;  // top of the spine in the canvas
uniform int uFlip;    // the turning sheet's frame is mirrored

out vec2 vUV;
out vec2 vXY;         // position in the turning sheet's frame (for shadows)

void main() {
  vec2 C = uRect.xy + aUV * uRect.zw;
  vUV = aUV;
  vXY = vec2(uFlip == 1 ? uSpine.x - C.x : C.x - uSpine.x, C.y - uSpine.y);
  vec2 clip = C / uView * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.5, 1.0);
}

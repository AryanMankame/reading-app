#version 300 es
// The page lying underneath the turning one: a flat quad.
precision highp float;
precision highp int;

layout(location = 0) in vec2 aUV;

uniform vec2 uPage;
uniform vec2 uView;
uniform vec2 uOrigin;

out vec2 vUV;
out vec2 vXY;

void main() {
  vec2 X = aUV * uPage;
  vUV = aUV;
  vXY = X;
  vec2 clip = (uOrigin + X) / uView * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.5, 1.0);
}

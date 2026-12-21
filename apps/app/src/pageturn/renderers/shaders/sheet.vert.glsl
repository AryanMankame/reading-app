#version 300 es
// Bends the page around the curl cylinder.
// This is the GPU twin of curlPoint() in pageturn/curl.ts; read the comments
// there for the geometry. Positions are in the sheet frame: CSS pixels from
// the top of the spine, x across the turning page (mirrored when uFlip = 1).
//
// The mesh is aligned with the fold (see docs/adr/0007): column i sits at a
// fixed distance s from the axis, rows run along the axis. One column for the
// flat part before the fold, `uSegments` columns around the cylinder, one for
// the flat flap after it. The rectangle spanned in (s, t) covers the page;
// the fragment shader discards what lies outside the page.
precision highp float;
precision highp int;

layout(location = 0) in vec2 aGrid; // x: column index 0..segments+2, y: row 0 or 1

uniform vec2 uPage;    // page size
uniform vec2 uView;    // canvas size
uniform vec2 uSpine;   // top of the spine in the canvas
uniform int uFlip;     // 1: sheet frame mirrored (left page turning back)
uniform int uMode;     // 1 curl, 2 slide
uniform vec2 uAxis;    // a point on the cylinder axis
uniform vec2 uN;       // unit normal of the axis, pointing into the lifted part
uniform float uR;      // cylinder radius
uniform float uSlide;  // slide offset along the turn axis
uniform int uVertical; // 1: pages slide up and down (swipe up)
uniform float uSegments;
uniform vec4 uRange;   // sMin, sMax, tMin, tMax of the page in (s, t) coordinates

out vec2 vUV;
out vec2 vXY;      // final position, sheet frame
out float vTheta;  // angle around the cylinder: 0 flat, PI upside down
out float vS;      // signed distance from the axis on the flat paper
out vec2 vGrid;

const float PI = 3.14159265358979;

void main() {
  float sMin = uRange.x;
  float sMax = uRange.y;
  float b1 = clamp(0.0, sMin, sMax);
  float b2 = clamp(PI * uR, sMin, sMax);
  float i = aGrid.x;
  float s;
  if (i <= 1.0) s = mix(sMin, b1, i);
  else if (i <= uSegments + 1.0) s = mix(b1, b2, (i - 1.0) / uSegments);
  else s = mix(b2, sMax, i - uSegments - 1.0);
  float t = mix(uRange.z, uRange.w, aGrid.y);

  vec2 along = vec2(-uN.y, uN.x);
  vec2 X = uAxis + uN * s + along * t;   // point on the flat paper
  vec3 P = vec3(X, 0.0);
  float theta = 0.0;

  if (uMode == 1 && s > 0.0) {
    vec2 foot = X - uN * s;
    float halfTurn = PI * uR;
    if (s < halfTurn) {
      theta = s / uR;
      P = vec3(foot + uN * (uR * sin(theta)), uR * (1.0 - cos(theta)));
    } else {
      theta = PI;
      // +0.5 px keeps the flap in front of the page below even when r -> 0.
      P = vec3(foot - uN * (s - halfTurn), 2.0 * uR + 0.5);
    }
  } else if (uMode == 2) {
    if (uVertical == 1) P.y += uSlide;
    else P.x += uSlide;
  }

  vUV = X / uPage;
  vXY = P.xy;
  vTheta = theta;
  vS = s;
  vGrid = aGrid;

  vec2 canvas = vec2(uFlip == 1 ? uSpine.x - P.x : uSpine.x + P.x, uSpine.y + P.y);
  vec2 clip = canvas / uView * 2.0 - 1.0;
  // Higher z (closer to the viewer) -> smaller depth; flat paper sits at 0.
  float depth = -P.z / (4.0 * uPage.x + 1.0);
  gl_Position = vec4(clip.x, -clip.y, depth, 1.0);
}

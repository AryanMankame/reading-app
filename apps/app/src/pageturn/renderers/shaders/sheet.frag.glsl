#version 300 es
// Colours the turning page: front or back side, paper grain, lighting on the
// curve, the crease next to the fold and the shadow of the folded-over flap.
precision highp float;
precision highp int;

// #include common

in vec2 vUV;
in vec2 vXY;
in float vTheta;
in float vS;
in vec2 vGrid;

uniform sampler2D uFront;
uniform sampler2D uBack;
uniform sampler2D uGrain;
uniform int uHasBack;       // 1 when the real back page is known (two-page spread)
uniform int uFrontFlipU;    // sample the front texture mirrored in u
uniform int uBackFlipU;     // sample the back texture mirrored in u
uniform int uSlideShowBack; // slide in a spread: show the back page past half-way
uniform int uFlip;
uniform int uMode;
uniform vec2 uPage;
uniform vec2 uAxis;
uniform vec2 uN;
uniform float uR;
uniform vec3 uBackTint;
uniform float uShowThrough;
uniform float uGrainAmount;
uniform float uFoldShade;
uniform float uFlapShadow;
uniform float uSpecular;
uniform int uWire;

out vec4 outColor;

const float PI = 3.14159265358979;
const float AMBIENT = 0.55;

// Distance from p to the page rectangle (0 inside).
float rectDistance(vec2 p) {
  vec2 d = max(max(-p, p - uPage), 0.0);
  return length(d);
}

vec3 sampleFront(vec2 uv) {
  return pageFilter(texture(uFront, vec2(uFrontFlipU == 1 ? 1.0 - uv.x : uv.x, uv.y)).rgb);
}

vec3 sampleBack(vec2 uv) {
  return pageFilter(texture(uBack, vec2(uBackFlipU == 1 ? 1.0 - uv.x : uv.x, uv.y)).rgb);
}

void main() {
  // The mesh covers more than the page: cut it to the page, with a one-pixel
  // soft edge (MSAA does not smooth edges made by discard).
  vec2 edge = min(vUV, 1.0 - vUV) / max(fwidth(vUV), vec2(1e-6));
  float coverage = clamp(min(edge.x, edge.y) + 0.5, 0.0, 1.0);
  if (coverage <= 0.0) discard;

  // Light from the top-left of the screen, in front of the page (y down).
  // In a mirrored frame, screen-left is +x.
  vec3 L = normalize(vec3(uFlip == 1 ? 0.35 : -0.35, -0.5, 1.0));
  vec3 halfVec = normalize(L + vec3(0.0, 0.0, 1.0));

  float c = cos(vTheta);
  float sn = sin(vTheta);
  // Normal of the front side on the cylinder: (-sin θ · n, cos θ).
  vec3 N = vec3(-sn * uN, c);
  bool front = c >= 0.0;

  vec3 color;
  if (uMode == 2) {
    color = uSlideShowBack == 1 ? sampleBack(vUV) : sampleFront(vUV);
  } else if (front) {
    color = sampleFront(vUV);
  } else {
    N = -N;
    if (uHasBack == 1) {
      color = sampleBack(vUV);
    } else {
      // Thin paper: the front print shows through, mirrored by the geometry
      // itself (we sample the same paper point seen from behind), and faded.
      color = mix(uBackTint, sampleFront(vUV), uShowThrough);
    }
  }

  // Paper grain, fixed to the paper so it moves with the page.
  float g = texture(uGrain, vUV * uPage / 128.0).r - 0.5;
  color *= 1.0 + g * uGrainAmount * 2.0;

  if (uMode == 1) {
    // Diffuse light, normalised so that flat paper keeps its true colour.
    float diffuse = max(dot(N, L), 0.0);
    float light = (AMBIENT + (1.0 - AMBIENT) * diffuse) / (AMBIENT + (1.0 - AMBIENT) * L.z);
    // Soft highlight along the curve (only where the paper is bent).
    float spec = pow(max(dot(N, halfVec), 0.0), 28.0) * uSpecular * sn;
    color = color * light + spec;

    if (vTheta <= 0.0) {
      // Flat part of the page. Darken the crease right next to the fold...
      float crease = exp(vS / max(uR * 0.6, 1.0));
      color *= 1.0 - uFoldShade * crease * step(0.5, uR);
      // ...and add the shadow of the folded-over flap. The flap is the mirror
      // image of the paper beyond the cylinder (across the line s = πr/2), so
      // this point is near the flap's edge when its mirror image is near the
      // page's edge.
      vec2 mirrored = vXY + uN * (PI * uR - 2.0 * vS);
      float dist = rectDistance(mirrored);
      float flap = exp(-dist / max(uR * 1.5, 6.0));
      color *= 1.0 - uFlapShadow * flap;
    }
  }

  if (uWire == 1) {
    vec2 w = fwidth(vGrid);
    vec2 grid = abs(fract(vGrid - 0.5) - 0.5) / max(w, vec2(1e-4));
    float line = 1.0 - min(grid.x, 1.0);
    color = mix(color, front ? vec3(0.85, 0.2, 0.2) : vec3(0.2, 0.45, 0.85), line * 0.8);
  }

  outColor = vec4(color, coverage);
}

// Shared by the page shaders (inserted at "// #include common").

uniform int uFilter;   // 0 none, 1 sepia, 2 dark

// Reading themes applied to any page image (the engine knows nothing about
// the document; a PDF page is just a white image with dark ink).
vec3 pageFilter(vec3 c) {
  if (uFilter == 1) {
    // Sepia: map black..white onto brown ink..cream paper, per channel.
    return mix(vec3(0.24, 0.17, 0.10), vec3(0.957, 0.925, 0.847), c);
  }
  if (uFilter == 2) {
    // Dark: invert brightness but keep colours. In YIQ space, Y is brightness
    // and I/Q are colour; flipping Y alone turns white paper dark and black
    // ink light while a red figure stays red (a plain invert makes it cyan).
    float y = dot(c, vec3(0.299, 0.587, 0.114));
    float i = dot(c, vec3(0.596, -0.274, -0.322)) * 0.85;
    float q = dot(c, vec3(0.211, -0.523, 0.312)) * 0.85;
    y = mix(0.86, 0.13, y); // paper -> 0.13, ink -> 0.86 (softer than pure black/white)
    vec3 rgb = vec3(y + 0.956 * i + 0.621 * q, y - 0.272 * i - 0.647 * q, y - 1.106 * i + 1.703 * q);
    return clamp(rgb * vec3(1.0, 0.97, 0.92), 0.0, 1.0);
  }
  return c;
}

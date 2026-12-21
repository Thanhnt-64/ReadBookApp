export const palette = [[170, 101, 0], [34, 101, 68]]

// Tint neutral, dark source pixels in the selected glyph cells. Preserve coverage
// at antialiased edges and leave paper and colored artwork intact.
export function tint(image, boxes, scale) {
  const {data, width, height} = image
  for (const {rect, color} of boxes) {
    const [left, top, right, bottom] = rect
    for (let y = Math.max(0, Math.ceil(top * scale - .5)); y < Math.min(height, bottom * scale - .5); y++) {
      for (let x = Math.max(0, Math.ceil(left * scale - .5)); x < Math.min(width, right * scale - .5); x++) {
        const pixel = (y * width + x) * 4
        const light = data[pixel]
        if (light >= 248 || Math.abs(light - data[pixel+1]) > 3 || Math.abs(light - data[pixel+2]) > 3) continue
        for (let channel = 0; channel < 3; channel++) {
          data[pixel + channel] = light + color[channel] * (255 - light) / 255
        }
      }
    }
  }
  return image
}

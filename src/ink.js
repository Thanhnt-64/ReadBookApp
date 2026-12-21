const green = [8, 92, 12]
const highlight = [184, 236, 154]

function distance(data, offset, color) {
  return (data[offset] - color[0]) ** 2 +
    (data[offset + 1] - color[1]) ** 2 +
    (data[offset + 2] - color[2]) ** 2
}

function luminance(rgb) {
  const [r, g, b] = rgb.map(channel => {
    const value = channel / 255
    return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4
  })
  return .2126 * r + .7152 * g + .0722 * b
}

const greenLuminance = luminance(green)

// A text-layer rectangle contains both strokes and paper. Use its dominant
// pixel as paper so the glyph mask does not depend on the original ink hue.
function samplePaper(data, width, left, top, right, bottom) {
  const stride = Math.max(1, Math.ceil(Math.sqrt((right - left) * (bottom - top) / 4096)))
  const counts = new Map()
  let count = 0, most = 0, color = 0
  for (let y = top; y < bottom; y += stride) {
    for (let x = left; x < right; x += stride) {
      const pixel = (y * width + x) * 4
      const rgb = (data[pixel] << 16) | (data[pixel + 1] << 8) | data[pixel + 2]
      const seen = (counts.get(rgb) ?? 0) + 1
      counts.set(rgb, seen)
      count++
      if (seen > most) { most = seen; color = rgb }
    }
  }
  return most * 2 >= count ? [color >> 16, (color >> 8) & 255, color & 255] : null
}

export function tint(image, rects, scale) {
  const {data:source, width, height} = image
  const data = new Uint8ClampedArray(source)
  for (const rect of rects) {
    const [left, top, right, bottom] = rect
    const l = Math.max(0, Math.ceil(left * scale - .5))
    const t = Math.max(0, Math.ceil(top * scale - .5))
    const r = Math.min(width, Math.ceil(right * scale - .5))
    const b = Math.min(height, Math.ceil(bottom * scale - .5))
    if (l >= r || t >= b) continue
    const paper = samplePaper(source, width, l, t, r, b)
    let maxDistance = 0, foreground = 0
    if (paper) {
      for (let y = t; y < b; y++) {
        for (let x = l; x < r; x++) {
          const pixel = (y * width + x) * 4
          const fromPaper = distance(source, pixel, paper)
          if (fromPaper > maxDistance) { maxDistance = fromPaper; foreground = pixel }
        }
      }
    }
    const paperLuminance = paper ? luminance(paper) : 0
    const contrast = (Math.max(paperLuminance, greenLuminance) + .05) / (Math.min(paperLuminance, greenLuminance) + .05)
    const useInk = paper && maxDistance > 24 ** 2 && distance(source, foreground, green) > 20 ** 2 && contrast >= 4.5
    const strokeDistance = Math.sqrt(maxDistance)
    for (let y = t; y < b; y++) {
      for (let x = l; x < r; x++) {
        const pixel = (y * width + x) * 4
        // Artwork and low-contrast ink have no reliable mask. Mark the area
        // in green in those cases so the note is still visible and clickable.
        const coverage = useInk ? Math.sqrt(distance(source, pixel, paper)) / strokeDistance : .36
        const color = useInk ? green : highlight
        for (let channel = 0; channel < 3; channel++) {
          const base = useInk ? paper[channel] : source[pixel + channel]
          data[pixel + channel] = base + coverage * (color[channel] - base)
        }
      }
    }
  }
  return new ImageData(data, width, height)
}

const rowHeight = 12
const minimumSpacing = 9 // 8px symbols with a 1px gap
const maxHeight = 60
const inset = 4
const centerY = (height, row, step) => height - inset - (row + 0.5) * step

// Place markers in the price pane using time coordinates only. Stagger crowded
// candles vertically so a symbol never moves into a different candle's column.
export class ChartMarkerRows {
  constructor() {
    this.markers = []
    const renderer = { draw: target => this.draw(target) }
    this.views = [{ zOrder: () => 'normal', renderer: () => renderer }]
  }
  attached({ chart, requestUpdate }) {
    this.scale = chart.timeScale()
    this.requestUpdate = requestUpdate
  }
  detached() { this.scale = null; this.requestUpdate = null }
  paneViews() { return this.views }
  setMarkers(markers) {
    this.markers = markers
    this.requestUpdate?.()
  }

  layout() {
    const points = []
    const width = this.scale?.width() ?? 0
    // Both types share one time-sorted list. Move up only if a marker
    // would overlap another zone start or economic event.
    const lastX = []
    if (width > 0) {
      for (const marker of this.markers) {
        const x = this.scale.timeToCoordinate(marker.time)
        if (x === null || x < 0 || x > width) continue
        let row = 0
        while (row < lastX.length && x - lastX[row] < minimumSpacing) row++
        lastX[row] = x
        points.push({ marker, x, row })
      }
    }
    const rows = lastX.length
    const height = Math.min(maxHeight, rows * rowHeight)
    return { points, height, step: rows ? height / rows : 0 }
  }

  // Preserve the space reserved by native entry, exit and selection arrows.
  fit(info) {
    if (!info) return info
    const { height } = this.layout()
    if (!height) return info
    const { above = 0, below = 0 } = info.margins ?? {}
    return { ...info, margins: { above, below: below + height } }
  }

  // At small bar spacing a single symbol can be wider than several candles.
  // Use its rendered row as well as its X position to resolve a tap.
  markerAt(point, height) {
    if (!point) return
    const { points, step } = this.layout()
    let nearest, distance = 8
    for (const { marker, x, row } of points) {
      const d = Math.hypot(x - point.x, centerY(height, row, step) - point.y)
      if (d < distance) {
        nearest = marker
        distance = d
      }
    }
    return nearest
  }

  draw(target) {
    const { points, step } = this.layout()
    if (!points.length) return
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      ctx.save()
      for (const { marker, x, row } of points) {
        const y = centerY(mediaSize.height, row, step)
        const radius = step / 3
        ctx.fillStyle = marker.color
        if (marker.shape === 'square') {
          ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2)
        } else if (marker.shape === 'circle') {
          ctx.beginPath()
          ctx.arc(x, y, radius, 0, 2 * Math.PI)
          ctx.fill()
        }
      }
      ctx.restore()
    })
  }
}

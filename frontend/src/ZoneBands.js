export const zoneColor = kind => kind === 'range' ? '#459ac9' : kind === 'support' ? '#249c79' : '#d65e70'

export function zonePriceBand({ lower, upper, label, kind }) {
  const low = Number(lower), high = Number(upper)
  if (!['support', 'resistance'].includes(kind) || !Number.isFinite(low) ||
      !Number.isFinite(high) || low <= 0 || high < low) return null
  return { lower: low, upper: high, label, kind }
}

// A series primitive keeps zone boundaries aligned during pan, zoom and resize.
export class ZoneBands {
  constructor() {
    this.bands = []
    this.renderer = { draw: target => this.draw(target) }
    this.views = [{ zOrder: () => 'bottom', renderer: () => this.renderer }]
  }
  attached({ chart, series, requestUpdate }) {
    this.chart = chart
    this.series = series
    this.requestUpdate = requestUpdate
  }
  detached() { this.chart = null; this.series = null; this.requestUpdate = null }
  paneViews() { return this.views }
  setBands(bands, { history = false } = {}) {
    this.bands = bands
    this.history = history
    this.requestUpdate?.()
  }
  autoscaleInfo(from, to) {
    if (!this.history) return null
    const visible = this.bands.filter(band => band.end >= from && band.start <= to)
    if (!visible.length) return null
    return { priceRange: {
      minValue: Math.min(...visible.map(band => band.lower)),
      maxValue: Math.max(...visible.map(band => band.upper)),
    } }
  }
  draw(target) {
    if (!this.chart || !this.series) return
    const scale = this.chart.timeScale()
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const labels = []
      for (const band of this.bands) {
        const first = scale.logicalToCoordinate(band.start)
        const last = scale.logicalToCoordinate(band.end)
        if (first === null || last === null) continue
        const halfBar = Math.abs((scale.logicalToCoordinate(1) ?? 0) - (scale.logicalToCoordinate(0) ?? 0)) / 2
        const a = first - halfBar
        const b = last + halfBar
        const top = this.series.priceToCoordinate(band.upper)
        const bottom = this.series.priceToCoordinate(band.lower)
        if ([a,b,top,bottom].some(value => value === null || !Number.isFinite(value))) continue
        const left = Math.max(0, a), right = Math.min(mediaSize.width, b)
        if (right <= left || bottom < 0 || top > mediaSize.height) continue
        const color = band.color ?? zoneColor(band.kind)
        ctx.save()
        ctx.fillStyle = color + '24'
        ctx.fillRect(left, top, right-left, Math.max(1,bottom-top))
        ctx.strokeStyle = color
        ctx.lineWidth = 1
        if (band.referenceOnly) ctx.setLineDash([3, 3])
        ctx.strokeRect(left, top, right-left, Math.max(1,bottom-top))
        // Keep the label outside its zone, clamping to the pane edge when zoomed in.
        const y = band.kind === 'support'
          ? Math.min(bottom + 10, mediaSize.height - 8)
          : Math.max(top - 10, 8)
        if ((!this.history && !band.state) || (right-left >= 50 && !labels.some(other => Math.abs(other-y) < 14))) {
          ctx.fillStyle = color
          ctx.font = '11px sans-serif'
          ctx.textBaseline = 'middle'
          ctx.fillText(band.label, left+5, y, Math.max(1, right-left-10))
          labels.push(y)
        }
        ctx.restore()
      }
    })
  }
}

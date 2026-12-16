import { useRef, useState } from 'react'

// The chart and the zone card share one active tool in both trade forms.
export default function useTradeChartPicker(form, onChange) {
  const [picker, setPicker] = useState({})
  const [ready, setReady] = useState(false)
  const chartRef = useRef(null)

  function cancelPicker() {
    setPicker({})
  }
  function edit(values) {
    if (picker.originKey && (values.entryZones || values.entryZoneCorrections || values.reviewZones || 'entryAt' in values)) {
      cancelPicker()
    }
    onChange(values)
  }
  function select(key) {
    if (picker.originKey === key) return cancelPicker()
    if (form.zoneBoundary != null) edit({zoneBoundary:null})
    setPicker({tool:'origin', originKey:key})
    chartRef.current?.focus({preventScroll:true})
    chartRef.current?.scrollIntoView({block:'start',behavior:'smooth'})
  }
  return {
    chartProps:{chartRef, picker, onPickerChange:setPicker, onChartReady:setReady, onEdit:edit},
    originPicker:{ready, key:picker.originKey, select},
    cancelPicker, edit,
  }
}

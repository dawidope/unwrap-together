import QRCode from 'qrcode'
import { useMemo, type JSX } from 'react'

/** A link as a QR code, drawn in ink on paper: one path, crisp at any size. */
export function QrCode(p: { value: string; label: string }): JSX.Element {
  const code = useMemo(() => {
    const { modules } = QRCode.create(p.value, { errorCorrectionLevel: 'M' })
    let d = ''
    for (let y = 0; y < modules.size; y++)
      for (let x = 0; x < modules.size; x++) if (modules.get(x, y)) d += `M${x} ${y}h1v1h-1z`
    return { d, size: modules.size }
  }, [p.value])
  return (
    <svg className="ut-qrcode" viewBox={`-2 -2 ${code.size + 4} ${code.size + 4}`} role="img" aria-label={p.label} shapeRendering="crispEdges">
      <rect x="-2" y="-2" width={code.size + 4} height={code.size + 4} fill="#F7F4EE" />
      <path d={code.d} fill="#1C1A17" />
    </svg>
  )
}

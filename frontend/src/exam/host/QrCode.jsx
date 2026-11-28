import { useMemo } from 'react';
import qrcode from 'qrcode-generator';

// QR code rendered as an SVG path (sharp at any size, works offline).
export default function QrCode({ text, size = 256, className = '' }) {
  const { path, count } = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + 4} ${r + 4}h1v1h-1z`;
    return { path: d, count: n + 8 };
  }, [text]);

  return (
    <svg
      viewBox={`0 0 ${count} ${count}`}
      width={size}
      height={size}
      className={`rounded-lg bg-white ${className}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label={`QR code for ${text}`}
      data-testid="qr"
    >
      <path d={path} fill="#000" />
    </svg>
  );
}

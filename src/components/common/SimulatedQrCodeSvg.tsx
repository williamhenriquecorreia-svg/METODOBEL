interface SimulatedQrCodeSvgProps {
  seed: string;
  sizeClass?: string;
  label?: string;
}

export function SimulatedQrCodeSvg({
  seed,
  sizeClass = 'w-36 h-36',
  label = 'QR Code Pix para pagamento imediato',
}: SimulatedQrCodeSvgProps) {
  const cells: boolean[] = [];
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let v = Math.abs(h) || 1337;
  for (let r = 0; r < 11; r++) {
    for (let c = 0; c < 11; c++) {
      const inCorner =
        (r < 3 && c < 3) || (r < 3 && c >= 8) || (r >= 8 && c < 3);
      if (inCorner) {
        cells.push(true);
      } else {
        v = (v * 1664525 + 1013904223) >>> 0;
        cells.push((v & 3) !== 0);
      }
    }
  }

  return (
    <svg
      viewBox="0 0 110 110"
      className={`${sizeClass} rounded-xl border border-slate-200 bg-white p-2 shrink-0`}
      role="img"
      aria-label={label}
    >
      {cells.map((filled, idx) => {
        if (!filled) return null;
        const r = Math.floor(idx / 11);
        const c = idx % 11;
        return (
          <rect
            key={idx}
            x={c * 10 + 1}
            y={r * 10 + 1}
            width={8.5}
            height={8.5}
            rx={1.2}
            fill="#09090b"
          />
        );
      })}
    </svg>
  );
}

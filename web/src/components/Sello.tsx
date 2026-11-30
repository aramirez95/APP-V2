/** Marca de LBS: un sello de radicación en tinta violeta, como los que se estampan en la secretaría. */
export function Sello({ tamano = 36 }: { tamano?: number }) {
  return (
    <svg className="sello" width={tamano} height={tamano} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <g transform="rotate(-9 24 24)">
        <circle cx="24" cy="24" r="21.5" fill="none" stroke="currentColor" strokeWidth="2.2" />
        <circle cx="24" cy="24" r="17" fill="none" stroke="currentColor" strokeWidth="0.9" strokeDasharray="1.6 1.9" />
        <text x="24" y="28.6" textAnchor="middle" fontSize="13" fontWeight="800" fill="currentColor" letterSpacing="0.6">
          LBS
        </text>
      </g>
    </svg>
  );
}

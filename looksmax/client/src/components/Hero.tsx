/** A line-drawn measurement plate: an abstract head with thirds, midline and landmark ticks. Decorative; contains no real person. */
export function MeasurePlate({ className }: { className?: string }) {
  const draw = { strokeDasharray: 1200, strokeDashoffset: 1200, animation: 'draw 2.4s cubic-bezier(.22,.61,.36,1) .2s forwards' } as const;
  return (
    <svg viewBox="0 0 420 540" className={className} role="img" aria-label="Measurement plate showing facial thirds and landmark points">
      <style>{`@keyframes draw{to{stroke-dashoffset:0}} @media (prefers-reduced-motion:reduce){.dr{animation:none!important;stroke-dashoffset:0!important}}`}</style>
      <defs>
        <radialGradient id="mp-bg" cx="50%" cy="38%" r="70%"><stop offset="0" stopColor="#26282d" /><stop offset="1" stopColor="#0b0b0d" /></radialGradient>
        <pattern id="mp-grid" width="30" height="30" patternUnits="userSpaceOnUse"><path d="M30 0H0V30" fill="none" stroke="#ece8e0" strokeOpacity=".05" /></pattern>
      </defs>
      <rect width="420" height="540" fill="url(#mp-bg)" />
      <rect width="420" height="540" fill="url(#mp-grid)" />
      <g fill="none" stroke="#ece8e0" strokeWidth="1">
        <path className="dr" style={draw} d="M210 78c-62 0-98 48-98 118 0 30 6 52 18 82 14 36 36 66 80 66s66-30 80-66c12-30 18-52 18-82 0-70-36-118-98-118z" strokeOpacity=".85" />
        <path className="dr" style={{ ...draw, animationDelay: '.6s' }} d="M150 196c10-9 26-9 38 0M232 196c12-9 28-9 38 0" strokeOpacity=".55" />
        <path className="dr" style={{ ...draw, animationDelay: '.9s' }} d="M210 202c-3 22-9 38-14 50 6 6 22 6 28 0-5-12-11-28-14-50M178 312c18 10 46 10 64 0" strokeOpacity=".45" />
      </g>
      <g stroke="#cdb48a" strokeWidth=".8" strokeOpacity=".75" fill="none">
        {[132, 224, 288, 344].map((y) => <path key={y} d={`M54 ${y}H366`} strokeDasharray="2 5" />)}
        <path d="M210 62V420" strokeDasharray="1 6" />
        <path d="M150 196L270 196" />
      </g>
      <g fill="#cdb48a">
        {[[150, 196], [270, 196], [210, 252], [210, 344], [112, 262], [308, 262]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="2.6" />)}
      </g>
      <g fontFamily="'Geist Mono Variable', monospace" fontSize="8.5" letterSpacing="1.6" fill="#7a7e86">
        <text x="40" y="128">I</text><text x="40" y="220">II</text><text x="40" y="284">III</text><text x="40" y="340">IV</text>
        <text x="298" y="190">CANTHAL</text><text x="40" y="500">PLATE 01 · MEASURED, WITH ERROR BARS</text>
      </g>
      <g stroke="#ece8e0" strokeOpacity=".35"><path d="M16 16h16M16 16v16M404 16h-16M404 16v16M16 524h16M16 524v-16M404 524h-16M404 524v-16" fill="none" /></g>
    </svg>
  );
}

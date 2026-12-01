export function carSvg(color: string, accent: string, number: string): string {
  return `
    <svg viewBox="0 0 96 44" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <ellipse cx="48" cy="38" rx="35" ry="4" fill="rgba(0,0,0,0.35)"/>
      <path d="M8 29 L14 21 Q18 15 29 14 L40 14 L48 8 Q51 7 55 8 L64 14 L74 15 Q83 17 86 23 L88 29 Q89 33 84 34 L74 34 L72 30 Q70 24 63 24 Q56 24 54 30 L54 34 L42 34 L40 30 Q38 24 31 24 Q24 24 22 30 L22 34 L11 34 Q7 33 8 29 Z" fill="${color}"/>
      <path d="M31 16 L40 15 L47 10 L53 9 L60 14 L66 16 Z" fill="${accent}" opacity="0.55"/>
      <path d="M49 10 L53 9 L59 14 L55 17 L47 17 Z" fill="#08111d" opacity="0.9"/>
      <rect x="17" y="23" width="9" height="3" rx="1.5" fill="${accent}" opacity="0.8"/>
      <rect x="78" y="23" width="6" height="4" rx="1.5" fill="${accent}" opacity="0.8"/>
      <circle cx="31" cy="33" r="7" fill="#090b10"/>
      <circle cx="31" cy="33" r="3.2" fill="#dce6f2"/>
      <circle cx="63" cy="33" r="7" fill="#090b10"/>
      <circle cx="63" cy="33" r="3.2" fill="#dce6f2"/>
      <text x="45" y="19" text-anchor="middle" fill="#ffffff" opacity="0.95" font-family="Orbitron, Inter, sans-serif" font-size="9" font-weight="900">${number}</text>
      <path d="M8 31 L14 29 L81 29 L88 31" fill="none" stroke="${accent}" stroke-width="1.2" opacity="0.55"/>
    </svg>
  `;
}

"use client";
// Decorative flight shown ONLY after the server has confirmed a successful sign-in. Honours prefers-reduced-motion (globals.css).
export function Butterfly({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-50 overflow-hidden">
      <style>{`@keyframes dc-fly{0%{transform:translate(-10vw,70vh) rotate(-10deg);opacity:0}15%{opacity:1}50%{transform:translate(45vw,35vh) rotate(8deg)}100%{transform:translate(95vw,8vh) rotate(-6deg);opacity:0}}`}</style>
      <svg width="64" height="64" viewBox="0 0 64 64" style={{ animation: "dc-fly 1s ease-in-out forwards", position: "absolute", left: 0, top: 0 }}>
        <g className="wing"><ellipse cx="20" cy="26" rx="16" ry="20" fill="#1677FF" /><ellipse cx="22" cy="44" rx="10" ry="12" fill="#60B8FF" /></g>
        <g className="wing"><ellipse cx="44" cy="26" rx="16" ry="20" fill="#0B4FA8" /><ellipse cx="42" cy="44" rx="10" ry="12" fill="#60B8FF" /></g>
        <rect x="30" y="14" width="4" height="36" rx="2" fill="#071A33" />
      </svg>
    </div>
  );
}

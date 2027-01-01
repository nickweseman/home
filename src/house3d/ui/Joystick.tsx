import { useRef, useState } from "react";

/** Touch movement pad for the walkthrough. Drag on the scene itself to look around. */
export function Joystick({ onMove }: { onMove: (x: number, y: number) => void }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const move = (e: React.PointerEvent) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    let x = (e.clientX - r.left) / (r.width / 2) - 1, y = (e.clientY - r.top) / (r.height / 2) - 1;
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    setKnob({ x, y });
    onMove(x, y);
  };
  const stop = () => { setKnob({ x: 0, y: 0 }); onMove(0, 0); };
  return (
    <div
      ref={ref}
      className="h3d-joystick"
      aria-label="Walk: drag to move"
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); move(e); }}
      onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) move(e); }}
      onPointerUp={stop}
      onPointerCancel={stop}
    >
      <span style={{ transform: `translate(${knob.x * 34}px, ${knob.y * 34}px)` }} />
    </div>
  );
}

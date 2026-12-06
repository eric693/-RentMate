import { useEffect, useRef, useState } from 'react';
import { Eraser } from 'lucide-react';

// 手寫簽名欄：手指或滑鼠簽名，輸出透明背景 PNG（data URL）。
// 依裝置像素比放大畫布，筆畫在手機上才不會糊。

export default function SignaturePad({ onChange, height = 180 }: { onChange: (dataUrl: string | null) => void; height?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const length = useRef(0);
  const [empty, setEmpty] = useState(true);

  useEffect(() => {
    const c = canvas.current!;
    const fit = () => {
      const ratio = Math.max(window.devicePixelRatio || 1, 1);
      const w = c.offsetWidth;
      // 尺寸沒變就不重設（重設會清掉筆畫）
      if (c.width === Math.round(w * ratio)) return;
      c.width = Math.round(w * ratio);
      c.height = Math.round(height * ratio);
      const g = c.getContext('2d')!;
      g.scale(ratio, ratio);
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.strokeStyle = '#111827';
      g.lineWidth = 2.6;
      length.current = 0;
      setEmpty(true);
      onChange(null);
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [height]);

  const pos = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  function down(e: React.PointerEvent) {
    e.preventDefault();
    canvas.current!.setPointerCapture(e.pointerId);
    drawing.current = true;
    last.current = pos(e);
    const g = canvas.current!.getContext('2d')!;
    g.beginPath();
    g.arc(last.current.x, last.current.y, 1.2, 0, Math.PI * 2);
    g.fillStyle = '#111827';
    g.fill();
  }
  function move(e: React.PointerEvent) {
    if (!drawing.current || !last.current) return;
    e.preventDefault();
    const p = pos(e);
    const g = canvas.current!.getContext('2d')!;
    g.beginPath();
    g.moveTo(last.current.x, last.current.y);
    g.lineTo(p.x, p.y);
    g.stroke();
    length.current += Math.hypot(p.x - last.current.x, p.y - last.current.y);
    last.current = p;
  }
  function up() {
    if (!drawing.current) return;
    drawing.current = false;
    last.current = null;
    // 太短（只點一下）不算簽名
    const ok = length.current > 40;
    setEmpty(!ok);
    onChange(ok ? canvas.current!.toDataURL('image/png') : null);
  }
  function clear() {
    const c = canvas.current!;
    c.getContext('2d')!.clearRect(0, 0, c.width, c.height);
    length.current = 0;
    setEmpty(true);
    onChange(null);
  }

  return (
    <div>
      <div className="relative rounded-xl border-2 border-dashed border-gray-300 bg-white" style={{ height }}>
        <canvas
          ref={canvas}
          className="absolute inset-0 w-full h-full touch-none cursor-crosshair rounded-xl"
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          onPointerLeave={up}
          aria-label="簽名欄，請用手指或滑鼠簽名"
        />
        {empty && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none text-gray-300 text-sm">
            請在此處簽名
          </div>
        )}
        <div className="absolute left-4 right-4 bottom-8 border-b border-gray-200 pointer-events-none" />
      </div>
      <div className="flex justify-between items-center mt-1.5">
        <span className="text-[11px] text-gray-400">請用手指（手機）或滑鼠簽上全名</span>
        <button type="button" onClick={clear} className="text-xs text-gray-500 hover:text-red-500 flex items-center gap-1">
          <Eraser className="w-3.5 h-3.5" />清除重簽
        </button>
      </div>
    </div>
  );
}

import React, { useEffect, useRef } from 'react';

interface MinimapProps {
  onAttachCanvas: (canvas: HTMLCanvasElement | null) => void;
}

/**
 * Developer Debug Minimap (hidden by default; toggled via top-right MAP button).
 * Renders directly onto a dedicated <canvas> managed by GameRuntime
 * so entity coordinates NEVER enter React useState.
 */
export function Minimap({ onAttachCanvas }: MinimapProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    onAttachCanvas(canvasRef.current);
    return () => onAttachCanvas(null);
  }, [onAttachCanvas]);

  return (
    <div
      data-testid="debug-minimap"
      aria-label="Debug tactical minimap"
      onPointerDown={(e) => e.stopPropagation()}
      className="pointer-events-auto relative rounded-lg p-1 bg-[#090d16]/92 border border-white/15 shadow-[0_6px_18px_rgba(0,0,0,0.7)]"
    >
      <canvas
        ref={canvasRef}
        width={76}
        height={96}
        className="block w-[76px] h-[96px] rounded-[5px]"
      />
      <span className="block text-[8px] font-extrabold tracking-[0.12em] text-slate-400 text-center mt-0.5 leading-none">
        MAP
      </span>
    </div>
  );
}

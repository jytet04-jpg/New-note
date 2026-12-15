import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Eraser, Pen, Redo2, Trash2, Undo2, X } from 'lucide-react';
import { PaperStyle } from '../types/models';

interface StrokePath {
  points: { x: number; y: number }[];
  color: string;
  width: number;
  isEraser: boolean;
}

interface DrawingCanvasProps {
  initialImageDataUrl?: string | null;
  onSaveDrawing: (dataUrl: string) => void;
  onCancel: () => void;
}

const COLOR_OPTIONS = [
  '#111111',
  '#7C4DFF',
  '#1E88E5',
  '#43A047',
  '#FB8C00',
  '#E53935',
  '#8E24AA',
];

export function DrawingCanvas({
  initialImageDataUrl,
  onSaveDrawing,
  onCancel,
}: DrawingCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const [paths, setPaths] = useState<StrokePath[]>([]);
  const [undonePaths, setUndonePaths] = useState<StrokePath[]>([]);
  const [activePath, setActivePath] = useState<StrokePath | null>(null);
  const [selectedColor, setSelectedColor] = useState('#111111');
  const [strokeWidth, setStrokeWidth] = useState(5);
  const [isEraser, setIsEraser] = useState(false);
  const [paperStyle, setPaperStyle] = useState<PaperStyle>('BLANK');
  const [bgImage, setBgImage] = useState<HTMLImageElement | null>(null);

  useEffect(() => {
    if (!initialImageDataUrl) {
      setBgImage(null);
      return;
    }
    const img = new Image();
    img.onload = () => setBgImage(img);
    img.src = initialImageDataUrl;
  }, [initialImageDataUrl]);

  const drawScene = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      width: number,
      height: number,
      allPaths: StrokePath[],
      current: StrokePath | null
    ) => {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, width, height);

      if (bgImage) {
        ctx.drawImage(bgImage, 0, 0, width, height);
      }

      // Paper background
      ctx.save();
      if (paperStyle === 'RULED') {
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.4)';
        ctx.lineWidth = 1;
        for (let y = 36; y < height; y += 36) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(width, y);
          ctx.stroke();
        }
      } else if (paperStyle === 'GRID') {
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.3)';
        ctx.lineWidth = 1;
        for (let x = 32; x < width; x += 32) {
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, height);
          ctx.stroke();
        }
        for (let y = 32; y < height; y += 32) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(width, y);
          ctx.stroke();
        }
      } else if (paperStyle === 'DOTTED') {
        ctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
        for (let x = 24; x < width; x += 24) {
          for (let y = 24; y < height; y += 24) {
            ctx.beginPath();
            ctx.arc(x, y, 1.5, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
      ctx.restore();

      const renderList = current ? [...allPaths, current] : allPaths;
      for (const stroke of renderList) {
        if (stroke.points.length < 1) continue;
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = stroke.isEraser ? '#FFFFFF' : stroke.color;
        ctx.lineWidth = stroke.isEraser ? stroke.width * 2.5 : stroke.width;
        ctx.beginPath();
        ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
        for (let i = 1; i < stroke.points.length; i++) {
          ctx.lineTo(stroke.points[i].x, stroke.points[i].y);
        }
        if (stroke.points.length === 1) {
          ctx.lineTo(stroke.points[0].x + 0.01, stroke.points[0].y + 0.01);
        }
        ctx.stroke();
        ctx.restore();
      }
    },
    [bgImage, paperStyle]
  );

  // Sync canvas dimensions & repaint
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const updateSize = () => {
      const rect = container.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      if (canvas.width !== Math.floor(rect.width) || canvas.height !== Math.floor(rect.height)) {
        canvas.width = Math.floor(rect.width);
        canvas.height = Math.floor(rect.height);
      }
      const ctx = canvas.getContext('2d');
      if (ctx) {
        drawScene(ctx, canvas.width, canvas.height, paths, activePath);
      }
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(container);
    return () => observer.disconnect();
  }, [paths, activePath, drawScene]);

  const getPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getPoint(e);
    setUndonePaths([]);
    setActivePath({
      points: [pt],
      color: selectedColor,
      width: strokeWidth,
      isEraser,
    });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!activePath) return;
    const pt = getPoint(e);
    setActivePath((prev) =>
      prev ? { ...prev, points: [...prev.points, pt] } : null
    );
  };

  const handlePointerUp = () => {
    if (!activePath) return;
    setPaths((prev) => [...prev, activePath]);
    setActivePath(null);
  };

  const handleUndo = () => {
    if (paths.length === 0) return;
    const last = paths[paths.length - 1];
    setPaths((prev) => prev.slice(0, -1));
    setUndonePaths((prev) => [...prev, last]);
  };

  const handleRedo = () => {
    if (undonePaths.length === 0) return;
    const next = undonePaths[undonePaths.length - 1];
    setUndonePaths((prev) => prev.slice(0, -1));
    setPaths((prev) => [...prev, next]);
  };

  const handleClear = () => {
    setPaths([]);
    setUndonePaths([]);
    setBgImage(null);
  };

  const handleSave = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    onSaveDrawing(canvas.toDataURL('image/png'));
  };

  return (
    <div className="flex h-full flex-col bg-[#F8F6FC] dark:bg-[#0F0C1B] text-[#1C1833] dark:text-[#F0EBF9]">
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E0D7F4] dark:border-[#362F4A] bg-white dark:bg-[#18132B] px-4 py-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg p-2 hover:bg-black/5 dark:hover:bg-white/10"
            aria-label="Cancel drawing"
          >
            <X className="h-5 w-5" />
          </button>
          <h2 className="font-display text-base font-bold">Sketch Note</h2>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleUndo}
            disabled={paths.length === 0}
            className="rounded-lg p-2 hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-40"
            title="Undo"
          >
            <Undo2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={undonePaths.length === 0}
            className="rounded-lg p-2 hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-40"
            title="Redo"
          >
            <Redo2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleClear}
            className="rounded-lg p-2 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
            title="Clear Canvas"
          >
            <Trash2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="rounded-xl bg-[#673AB7] hover:bg-[#5E35B1] px-4 py-2 text-sm font-semibold text-white transition-colors"
          >
            Save Sketch
          </button>
        </div>
      </div>

      {/* Tool Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E0D7F4] dark:border-[#362F4A] bg-white/80 dark:bg-[#18132B]/80 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setIsEraser(false)}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              !isEraser
                ? 'bg-[#EDE7F6] dark:bg-[#282046] text-[#311B92] dark:text-[#EDE7F6]'
                : 'text-[#4A4458] dark:text-[#C8C0DD] hover:bg-black/5 dark:hover:bg-white/10'
            }`}
          >
            <Pen className="h-3.5 w-3.5" />
            <span>Pen</span>
          </button>
          <button
            type="button"
            onClick={() => setIsEraser(true)}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              isEraser
                ? 'bg-[#EDE7F6] dark:bg-[#282046] text-[#311B92] dark:text-[#EDE7F6]'
                : 'text-[#4A4458] dark:text-[#C8C0DD] hover:bg-black/5 dark:hover:bg-white/10'
            }`}
          >
            <Eraser className="h-3.5 w-3.5" />
            <span>Eraser</span>
          </button>

          <select
            value={paperStyle}
            onChange={(e) => setPaperStyle(e.target.value as PaperStyle)}
            aria-label="Paper style"
            className="ml-2 rounded-lg border border-[#E0D7F4] dark:border-[#362F4A] bg-white dark:bg-[#1E1835] px-2.5 py-1.5 text-xs font-medium"
          >
            <option value="BLANK">Paper: Blank</option>
            <option value="DOTTED">Paper: Dotted</option>
            <option value="RULED">Paper: Ruled</option>
            <option value="GRID">Paper: Grid</option>
          </select>
        </div>

        <div className="flex items-center gap-3">
          {!isEraser && (
            <div className="flex items-center gap-1.5">
              {COLOR_OPTIONS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => setSelectedColor(hex)}
                  style={{ backgroundColor: hex }}
                  className={`h-6 w-6 rounded-full transition-transform ${
                    selectedColor === hex
                      ? 'ring-2 ring-offset-2 ring-[#7C4DFF] scale-110'
                      : 'opacity-80 hover:opacity-100'
                  }`}
                  aria-label={`Color ${hex}`}
                />
              ))}
            </div>
          )}

          <div className="flex items-center gap-2 text-xs">
            <span className="text-[#4A4458] dark:text-[#C8C0DD]">Size</span>
            <input
              type="range"
              min={2}
              max={24}
              value={strokeWidth}
              onChange={(e) => setStrokeWidth(Number(e.target.value))}
              className="w-24 accent-[#673AB7]"
            />
            <span className="w-6 tabular-nums font-mono">{strokeWidth}</span>
          </div>
        </div>
      </div>

      {/* Canvas Container */}
      <div ref={containerRef} className="flex-1 p-4">
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="h-full w-full rounded-2xl border border-[#E0D7F4] dark:border-[#362F4A] bg-white shadow-sm touch-none cursor-crosshair"
        />
      </div>
    </div>
  );
}

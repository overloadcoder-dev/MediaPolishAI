export type BrushMode = 'erase' | 'restore';
export interface BrushPoint {
  x: number;
  y: number;
}
export interface BrushStroke {
  mode: BrushMode;
  size: number;
  softness: number;
  points: BrushPoint[];
}

export function interpolatePoints(from: BrushPoint, to: BrushPoint, spacing: number): BrushPoint[] {
  const distance = Math.hypot(to.x - from.x, to.y - from.y);
  const steps = Math.max(1, Math.ceil(distance / Math.max(1, spacing)));
  return Array.from({ length: steps }, (_, index) => {
    const ratio = (index + 1) / steps;
    return { x: from.x + (to.x - from.x) * ratio, y: from.y + (to.y - from.y) * ratio };
  });
}

export class BrushEditor {
  private baseCanvas = document.createElement('canvas');
  private originalCanvas = document.createElement('canvas');
  private editCanvas = document.createElement('canvas');
  private brushCanvas = document.createElement('canvas');
  private strokes: BrushStroke[] = [];
  private redoStrokes: BrushStroke[] = [];
  private currentStroke: BrushStroke | null = null;
  private pointerId: number | null = null;
  private mode: BrushMode = 'erase';
  private size = 48;
  private softness = 0.35;
  private background = 'transparent';
  private keyboardPoint: BrushPoint = { x: 0, y: 0 };
  private keyboardCursorVisible = false;

  private constructor(
    private displayCanvas: HTMLCanvasElement,
    private onHistoryChange: (undoCount: number, redoCount: number) => void,
  ) {}

  static async create(
    displayCanvas: HTMLCanvasElement,
    result: Blob,
    original: Blob,
    onHistoryChange: (undoCount: number, redoCount: number) => void,
  ): Promise<BrushEditor> {
    const editor = new BrushEditor(displayCanvas, onHistoryChange);
    const [resultBitmap, originalBitmap] = await Promise.all([
      createImageBitmap(result),
      createImageBitmap(original),
    ]);
    editor.prepareCanvases(resultBitmap.width, resultBitmap.height);
    editor.baseCanvas.getContext('2d')!.drawImage(resultBitmap, 0, 0);
    editor.originalCanvas
      .getContext('2d')!
      .drawImage(originalBitmap, 0, 0, resultBitmap.width, resultBitmap.height);
    editor.editCanvas.getContext('2d')!.drawImage(editor.baseCanvas, 0, 0);
    resultBitmap.close();
    originalBitmap.close();
    editor.bindPointerEvents();
    editor.render();
    return editor;
  }

  setMode(mode: BrushMode): void {
    this.mode = mode;
    this.render();
  }
  setSize(size: number): void {
    this.size = Math.max(4, Math.min(240, size));
    this.render();
  }
  setSoftness(softness: number): void {
    this.softness = Math.max(0, Math.min(1, softness));
  }
  setBackground(background: string): void {
    this.background = background;
    this.render();
  }
  setZoom(percent: number): void {
    this.displayCanvas.style.width = `${Math.max(25, Math.min(300, percent))}%`;
  }

  showOriginal(): void {
    const context = this.displayCanvas.getContext('2d')!;
    context.clearRect(0, 0, this.displayCanvas.width, this.displayCanvas.height);
    context.drawImage(this.originalCanvas, 0, 0);
    this.displayCanvas.setAttribute('aria-label', 'Original selected image preview');
  }

  showResult(): void {
    this.render();
  }

  undo(): void {
    const stroke = this.strokes.pop();
    if (!stroke) return;
    this.redoStrokes.push(stroke);
    this.replay();
  }

  redo(): void {
    const stroke = this.redoStrokes.pop();
    if (!stroke) return;
    this.strokes.push(stroke);
    this.replay();
  }

  async export(type: string, quality = 0.92): Promise<Blob | null> {
    const output = document.createElement('canvas');
    output.width = this.editCanvas.width;
    output.height = this.editCanvas.height;
    const context = output.getContext('2d')!;
    if (this.background !== 'transparent') {
      context.fillStyle = this.background;
      context.fillRect(0, 0, output.width, output.height);
    }
    context.drawImage(this.editCanvas, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) => output.toBlob(resolve, type, quality));
    output.width = 0;
    output.height = 0;
    return blob;
  }

  release(): void {
    this.displayCanvas.replaceWith(this.displayCanvas.cloneNode() as HTMLCanvasElement);
    for (const canvas of [
      this.baseCanvas,
      this.originalCanvas,
      this.editCanvas,
      this.brushCanvas,
    ]) {
      canvas.width = 0;
      canvas.height = 0;
    }
    this.strokes = [];
    this.redoStrokes = [];
    this.currentStroke = null;
  }

  private prepareCanvases(width: number, height: number): void {
    for (const canvas of [
      this.baseCanvas,
      this.originalCanvas,
      this.editCanvas,
      this.displayCanvas,
    ]) {
      canvas.width = width;
      canvas.height = height;
    }
    this.keyboardPoint = { x: width / 2, y: height / 2 };
  }

  private bindPointerEvents(): void {
    this.displayCanvas.addEventListener('pointerdown', (event) => this.startStroke(event));
    this.displayCanvas.addEventListener('pointermove', (event) => this.moveStroke(event));
    this.displayCanvas.addEventListener('pointerup', (event) => this.finishStroke(event));
    this.displayCanvas.addEventListener('pointercancel', (event) => this.finishStroke(event));
    this.displayCanvas.addEventListener('focus', () => {
      this.keyboardCursorVisible = true;
      this.render();
    });
    this.displayCanvas.addEventListener('blur', () => {
      this.keyboardCursorVisible = false;
      this.render();
    });
    this.displayCanvas.addEventListener('keydown', (event) => this.handleKeyboard(event));
  }

  private handleKeyboard(event: KeyboardEvent): void {
    const step = event.shiftKey ? Math.max(10, this.size / 2) : Math.max(2, this.size / 8);
    const movement: Record<string, BrushPoint> = {
      ArrowLeft: { x: -step, y: 0 },
      ArrowRight: { x: step, y: 0 },
      ArrowUp: { x: 0, y: -step },
      ArrowDown: { x: 0, y: step },
    };
    const delta = movement[event.key];
    if (delta) {
      event.preventDefault();
      this.keyboardPoint = {
        x: Math.max(0, Math.min(this.editCanvas.width, this.keyboardPoint.x + delta.x)),
        y: Math.max(0, Math.min(this.editCanvas.height, this.keyboardPoint.y + delta.y)),
      };
      this.render();
      return;
    }
    if (event.key !== ' ' && event.key !== 'Enter') return;
    event.preventDefault();
    const stroke: BrushStroke = {
      mode: this.mode,
      size: this.size,
      softness: this.softness,
      points: [{ ...this.keyboardPoint }],
    };
    this.applyPoint(stroke, this.keyboardPoint);
    this.strokes.push(stroke);
    this.redoStrokes = [];
    this.render();
    this.onHistoryChange(this.strokes.length, this.redoStrokes.length);
  }

  private startStroke(event: PointerEvent): void {
    if (this.pointerId !== null) return;
    event.preventDefault();
    this.pointerId = event.pointerId;
    this.displayCanvas.setPointerCapture(event.pointerId);
    const point = this.toCanvasPoint(event);
    this.currentStroke = {
      mode: this.mode,
      size: this.size,
      softness: this.softness,
      points: [point],
    };
    this.applyPoint(this.currentStroke, point);
    this.render();
  }

  private moveStroke(event: PointerEvent): void {
    if (event.pointerId !== this.pointerId || !this.currentStroke) return;
    event.preventDefault();
    const point = this.toCanvasPoint(event);
    const previous = this.currentStroke.points.at(-1)!;
    this.currentStroke.points.push(point);
    for (const interpolated of interpolatePoints(previous, point, this.currentStroke.size / 5)) {
      this.applyPoint(this.currentStroke, interpolated);
    }
    this.render();
  }

  private finishStroke(event: PointerEvent): void {
    if (event.pointerId !== this.pointerId || !this.currentStroke) return;
    this.strokes.push(this.currentStroke);
    this.currentStroke = null;
    this.pointerId = null;
    this.redoStrokes = [];
    this.onHistoryChange(this.strokes.length, this.redoStrokes.length);
  }

  private toCanvasPoint(event: PointerEvent): BrushPoint {
    const rectangle = this.displayCanvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rectangle.left) / rectangle.width) * this.displayCanvas.width,
      y: ((event.clientY - rectangle.top) / rectangle.height) * this.displayCanvas.height,
    };
  }

  private replay(): void {
    const context = this.editCanvas.getContext('2d')!;
    context.clearRect(0, 0, this.editCanvas.width, this.editCanvas.height);
    context.drawImage(this.baseCanvas, 0, 0);
    for (const stroke of this.strokes) {
      if (!stroke.points.length) continue;
      this.applyPoint(stroke, stroke.points[0]!);
      for (let index = 1; index < stroke.points.length; index += 1) {
        const from = stroke.points[index - 1]!;
        const to = stroke.points[index]!;
        for (const point of interpolatePoints(from, to, stroke.size / 5)) {
          this.applyPoint(stroke, point);
        }
      }
    }
    this.render();
    this.onHistoryChange(this.strokes.length, this.redoStrokes.length);
  }

  private applyPoint(stroke: BrushStroke, point: BrushPoint): void {
    const context = this.editCanvas.getContext('2d')!;
    const radius = stroke.size / 2;
    if (stroke.mode === 'erase') {
      context.save();
      context.globalCompositeOperation = 'destination-out';
      context.fillStyle = this.brushGradient(context, point.x, point.y, radius, stroke.softness);
      context.beginPath();
      context.arc(point.x, point.y, radius, 0, Math.PI * 2);
      context.fill();
      context.restore();
      return;
    }

    const diameter = Math.max(2, Math.ceil(stroke.size));
    this.brushCanvas.width = diameter;
    this.brushCanvas.height = diameter;
    const brushContext = this.brushCanvas.getContext('2d')!;
    brushContext.clearRect(0, 0, diameter, diameter);
    brushContext.drawImage(this.originalCanvas, radius - point.x, radius - point.y);
    brushContext.globalCompositeOperation = 'destination-in';
    brushContext.fillStyle = this.brushGradient(
      brushContext,
      radius,
      radius,
      radius,
      stroke.softness,
    );
    brushContext.beginPath();
    brushContext.arc(radius, radius, radius, 0, Math.PI * 2);
    brushContext.fill();
    brushContext.globalCompositeOperation = 'source-over';
    context.drawImage(this.brushCanvas, point.x - radius, point.y - radius);
  }

  private brushGradient(
    context: CanvasRenderingContext2D,
    x: number,
    y: number,
    radius: number,
    softness: number,
  ): string | CanvasGradient {
    if (softness <= 0.01) return 'rgba(0,0,0,1)';
    const gradient = context.createRadialGradient(x, y, radius * (1 - softness), x, y, radius);
    gradient.addColorStop(0, 'rgba(0,0,0,1)');
    gradient.addColorStop(1, 'rgba(0,0,0,0)');
    return gradient;
  }

  private render(): void {
    const context = this.displayCanvas.getContext('2d')!;
    context.clearRect(0, 0, this.displayCanvas.width, this.displayCanvas.height);
    if (this.background !== 'transparent') {
      context.fillStyle = this.background;
      context.fillRect(0, 0, this.displayCanvas.width, this.displayCanvas.height);
    }
    context.drawImage(this.editCanvas, 0, 0);
    if (this.keyboardCursorVisible) {
      context.save();
      context.strokeStyle = this.mode === 'erase' ? '#ff8f8f' : '#71e6c2';
      context.lineWidth = Math.max(1, this.displayCanvas.width / 500);
      context.beginPath();
      context.arc(this.keyboardPoint.x, this.keyboardPoint.y, this.size / 2, 0, Math.PI * 2);
      context.stroke();
      context.restore();
    }
    this.displayCanvas.setAttribute('aria-label', 'Editable processed image preview');
  }
}

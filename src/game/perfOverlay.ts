/**
 * Lightweight, zero-React-overhead performance readout overlay.
 * Updates DOM textContent directly every ~350ms so it never triggers React re-renders.
 */
export class PerfOverlay {
  private el: HTMLDivElement;
  private accumTime = 0;
  private accumFrames = 0;
  private currentFps = 0;
  private visible = false;

  constructor(container: HTMLElement) {
    const el = document.createElement('div');
    el.setAttribute('aria-label', 'Performance metrics');
    el.style.position = 'fixed';
    el.style.top = '6px';
    el.style.left = '50%';
    el.style.transform = 'translateX(-50%)';
    el.style.zIndex = '40';
    el.style.pointerEvents = 'none';
    el.style.display = 'none';
    el.style.fontFamily = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
    el.style.fontSize = '10px';
    el.style.lineHeight = '1.35';
    el.style.padding = '4px 7px';
    el.style.borderRadius = '3px';
    el.style.background = 'rgba(2, 6, 13, 0.78)';
    el.style.border = '1px solid rgba(100, 116, 139, 0.45)';
    el.style.color = '#e2e8f0';
    el.style.letterSpacing = '0.03em';
    el.style.whiteSpace = 'pre';
    el.style.userSelect = 'none';
    el.textContent = 'FPS -- | CALLS -- | TRIS --';
    container.appendChild(el);
    this.el = el;
  }

  public getFps(): number {
    return this.currentFps;
  }

  public isVisible(): boolean {
    return this.visible;
  }

  public setVisible(visible: boolean): void {
    this.visible = visible;
    this.el.style.display = visible ? 'block' : 'none';
  }

  public toggle(): boolean {
    this.setVisible(!this.visible);
    return this.visible;
  }

  public sample(rawDt: number, calls: number, triangles: number, label: string): void {
    this.accumTime += rawDt;
    this.accumFrames++;
    if (this.accumTime < 0.35) return;

    const fps = Math.round(this.accumFrames / this.accumTime);
    this.currentFps = fps;
    this.accumTime = 0;
    this.accumFrames = 0;

    if (!this.visible) return;

    const trisLabel =
      triangles >= 1_000_000
        ? `${(triangles / 1_000_000).toFixed(2)}M`
        : triangles >= 1000
        ? `${(triangles / 1000).toFixed(1)}k`
        : String(triangles);

    const color = fps >= 55 ? '#6ee7b7' : fps >= 30 ? '#fcd34d' : '#fca5a5';
    this.el.style.color = color;
    this.el.style.borderColor =
      fps >= 55
        ? 'rgba(52, 211, 153, 0.45)'
        : fps >= 30
        ? 'rgba(251, 191, 36, 0.5)'
        : 'rgba(248, 113, 113, 0.55)';
    this.el.textContent = `FPS ${fps} | CALLS ${calls} | TRIS ${trisLabel} | ${label.toUpperCase()}`;
  }

  public dispose(): void {
    if (this.el.parentElement) {
      this.el.parentElement.removeChild(this.el);
    }
  }
}

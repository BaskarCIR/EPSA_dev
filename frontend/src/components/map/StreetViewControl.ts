export type StreetViewDropHandler = (lngLat: { lng: number; lat: number }) => void | Promise<void>;

export class StreetViewControl implements mapboxgl.IControl {
  private container!: HTMLElement;
  private button!: HTMLButtonElement;
  private map!: mapboxgl.Map;
  private onDrop: StreetViewDropHandler;
  private isDragging = false;
  private ghostEl: HTMLElement | null = null;

  constructor(onDrop: StreetViewDropHandler) {
    this.onDrop = onDrop;
  }

  onAdd(map: mapboxgl.Map): HTMLElement {
    this.map = map;
    this.container = document.createElement('div');
    this.container.className = 'mapboxgl-ctrl mapboxgl-ctrl-group';

    this.button = document.createElement('button');
    this.button.type = 'button';
    this.button.className = 'mapboxgl-ctrl-icon';
    this.button.title = 'Drag to a street to enter Street View';
    this.button.setAttribute('aria-label', 'Street View');
    this.button.style.display = 'flex';
    this.button.style.alignItems = 'center';
    this.button.style.justifyContent = 'center';

    // Inline Pegman SVG
    this.button.innerHTML = `
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
        <circle cx="12" cy="5" r="3" fill="#fbbc04"/>
        <path d="M7 22l1.2-7.2L6 12l2.4-1.8 1.2 1.6 2.4-1.8 2.4 1.8 1.2-1.6L18 12l-2.2 2.8L17 22h-2l-1-6-2 1.2-2-1.2-1 6H7z" fill="#fbbc04"/>
      </svg>
    `;

    this.button.addEventListener('mousedown', this.startDrag);
    this.button.addEventListener('touchstart', this.startDrag, { passive: false });

    // Clicking without drag starts drag affordance
    this.button.addEventListener('click', (e) => {
      e.preventDefault();
      // noop - users should drag pegman; click alone does nothing
    });

    this.container.appendChild(this.button);
    return this.container;
  }

  onRemove(): void {
    this.teardownDrag();
    this.container?.parentNode?.removeChild(this.container);
  }

  private startDrag = (e: MouseEvent | TouchEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (this.isDragging) return;
    this.isDragging = true;
    try { console.debug('[StreetView] Drag start'); } catch {}

    const mapContainer = this.map.getContainer();

    // Create ghost pegman element
    this.ghostEl = document.createElement('div');
    this.ghostEl.style.position = 'absolute';
    this.ghostEl.style.width = '32px';
    this.ghostEl.style.height = '32px';
    this.ghostEl.style.transform = 'translate(-50%, -100%)';
    this.ghostEl.style.pointerEvents = 'none';
    this.ghostEl.style.zIndex = '100';
    this.ghostEl.innerHTML = this.button.innerHTML;
    mapContainer.appendChild(this.ghostEl);

    const move = (ev: MouseEvent | TouchEvent) => {
      const pt = this.getClientPoint(ev);
      if (!pt) return;
      const rect = mapContainer.getBoundingClientRect();
      this.ghostEl!.style.left = `${pt.x - rect.left}px`;
      this.ghostEl!.style.top = `${pt.y - rect.top}px`;
    };

    const up = async (ev: MouseEvent | TouchEvent) => {
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
      document.removeEventListener('touchmove', move as any);
      document.removeEventListener('touchend', up as any);

      const pt = this.getClientPoint(ev);
      const rect = mapContainer.getBoundingClientRect();
      if (pt && pt.x >= rect.left && pt.x <= rect.right && pt.y >= rect.top && pt.y <= rect.bottom) {
        const x = pt.x - rect.left;
        const y = pt.y - rect.top;
        const lngLat = this.map.unproject([x, y]);
        try {
          try { console.debug('[StreetView] Drop at', { lat: lngLat.lat, lng: lngLat.lng }); } catch {}
          await this.onDrop({ lng: lngLat.lng, lat: lngLat.lat });
        } catch (err) {
          try { console.error('[StreetView] onDrop error', err); } catch {}
        }
      }

      this.teardownDrag();
    };

    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
    document.addEventListener('touchmove', move as any, { passive: false });
    document.addEventListener('touchend', up as any);
  };

  private teardownDrag() {
    this.isDragging = false;
    if (this.ghostEl) {
      try { this.ghostEl.remove(); } catch {}
      this.ghostEl = null;
    }
  }

  private getClientPoint(ev: MouseEvent | TouchEvent): { x: number; y: number } | null {
    if ((ev as TouchEvent).touches && (ev as TouchEvent).touches.length) {
      const t = (ev as TouchEvent).touches[0];
      return { x: t.clientX, y: t.clientY };
    }
    if ((ev as TouchEvent).changedTouches && (ev as TouchEvent).changedTouches.length) {
      const t = (ev as TouchEvent).changedTouches[0];
      return { x: t.clientX, y: t.clientY };
    }
    const m = ev as MouseEvent;
    return { x: m.clientX, y: m.clientY };
  }
}



// BasePopupMultiple.ts
import { GISFeature } from './GISLayerManager';
import mapboxgl from 'mapbox-gl';
import { FeatureCollection } from 'geojson';
import { showHighlight } from './mapHighlight';

export interface GroupedProperties {
  [key: string]: Record<string, string>;
}

export interface BasePopupMultipleProps {
  feature: GISFeature | FeatureCollection;
  lngLat: mapboxgl.LngLat;
  map: mapboxgl.Map;
  title?: string;
  processProperties: (properties: Record<string, any>) => GroupedProperties;
  customButtons?: Array<{
    text: string;
    className?: string;
    onClick: () => void;
  }>;
  onSlideChange?: (index: number, feature: any) => void;
}

export class BasePopupMultiple extends mapboxgl.Popup {
  protected features: any[];
  protected map: mapboxgl.Map;
  protected customButtons?: Array<{ text: string; className?: string; onClick: () => void }>;
  protected onSlideChange?: (index: number, feature: any) => void;
  

  constructor({ feature, lngLat, map, processProperties, customButtons, onSlideChange }: BasePopupMultipleProps) {
    super({
      closeButton: true,
      closeOnClick: false,
      maxWidth: '350px',
      className: 'custom-popup',
    });

    // Normalize input to array of features
    this.features = 'features' in feature ? feature.features : [feature];
    this.map = map;
    this.customButtons = customButtons;
    this.onSlideChange = onSlideChange;

    // Build HTML for each feature slide
    const slidesHtml = this.features.map((feat, idx) => {
      const title =
        feat.properties?.resource_name ||
        feat.properties?.name ||
        feat.properties?.service_territory_name ||
        `Item ${idx + 1}`;

      const groups = processProperties(feat.properties || {});
      showHighlight(map, feat, {
        fillColor: '#00FFFF', // Example highlight color
        fillOpacity: 0.7,
        outlineColor: '#00FFFF',
        outlineWidth: 5,
      }); // Show highlight for the feature

      const tableHtml = Object.entries(groups)
        .map(([groupName, props]) => `
          <tbody>
            ${groupName ? `<tr class="group-header"><td colspan="2" class="popup-group-header">${groupName}</td></tr>` : ''}
            ${Object.entries(props)
              .map(([key, value]) => `
                <tr>
                  <td class="popup-label"><strong>${key}</strong></td>
                  <td class="popup-value">${value}</td>
                </tr>
              `)
              .join('')}
          </tbody>
        `)
        .join('');

      return `
        <div class="popup-slide ${idx === 0 ? 'active' : ''}" data-slide-index="${idx}">
          <div class="popup-title">${title}</div>
          <div class="popup-scroll-container">
            <div class="popup-content">
              <table class="popup-table">${tableHtml}</table>
            </div>
          </div>
        </div>
      `;
    }).join('');

    // Add navigation controls if multiple features
    const controlsHtml =
      this.features.length > 1
        ? `<div class="popup-controls">
            <button class="popup-prev">&laquo; Prev</button>
            <span class="popup-counter">1 of ${this.features.length}</span>
            <button class="popup-next">Next &raquo;</button>
          </div>`
        : '';

    // Custom action buttons
    const buttonsHtml = this.customButtons
      ? `<div class="popup-buttons">
          ${this.customButtons
            .map(
              (btn, idx) => `<button class="popup-action-btn ${btn.className || ''}" data-button-index="${idx}">${btn.text}</button>`
            )
            .join('')}
        </div>`
      : '';

    // Final popup content
    const popupContent = `
      <div class="popup-container">
        <div class="popup-slides">
          ${slidesHtml}
        </div>
        ${controlsHtml}
        ${buttonsHtml}
      </div>
    `;

    this.setLngLat(lngLat).setHTML(popupContent).addTo(map);

    // Setup event listeners after DOM is ready
    this.on('open', () => {
      this.setupEventListeners();
    });

    // Fallback in case 'open' was missed
    setTimeout(() => {
      if (this.isOpen()) this.setupEventListeners();
    }, 100);
    // after adding to map, trigger initial slide callback
    if (this.features.length > 0) {
      this.onSlideChange?.(0, this.features[0]);
    }
  }

  private setupEventListeners(): void {
    const container = this.getElement();
    if (!container) {
      console.warn('Popup container not found. Retrying...');
      setTimeout(() => this.setupEventListeners(), 100);
      return;
    }

    console.log('Setting up event listeners for', this.features.length, 'features');

    try {
      // Slider controls
      if (this.features.length > 1) {
        let current = 0;

        const showSlide = (index: number) => {
          console.log('Showing slide', index);
          const slides = container.querySelectorAll<HTMLElement>('.popup-slide');
          const counter = container.querySelector('.popup-counter');
          
          console.log('Found', slides.length, 'slides');
          slides.forEach((s, i) => {
            s.classList.toggle('active', i === index);
            console.log(`Slide ${i} active:`, i === index);
          });
          
          if (counter) {
            counter.textContent = `${index + 1} of ${this.features.length}`;
          }
          // notify consumer
          this.onSlideChange?.(index, this.features[index]);
        };

        const prevButton = container.querySelector('.popup-prev');
        const nextButton = container.querySelector('.popup-next');

        if (prevButton) {
          prevButton.addEventListener('click', (e) => {
            e.stopPropagation();
            current = (current - 1 + this.features.length) % this.features.length;
            console.log('Prev clicked, new current:', current);
            showSlide(current);
            showHighlight(this.map, this.features[current], {
              fillColor: '#00FFFF', // Example highlight color
              fillOpacity: 0.7,
              outlineColor: '#00FFFF',
              outlineWidth: 5,
            });
          });
        }

        if (nextButton) {
          nextButton.addEventListener('click', (e) => {
            e.stopPropagation();
            current = (current + 1) % this.features.length;
            console.log('Next clicked, new current:', current);
            showSlide(current);
            showHighlight(this.map, this.features[current], {
              fillColor: '#00FFFF', // Example highlight color
              fillOpacity: 0.7,
              outlineColor: '#00FFFF',
              outlineWidth: 5,
            });
          });
        }
      }

      // Custom button handlers
      this.customButtons?.forEach((btn, idx) => {
        const buttonElement = container.querySelector(`[data-button-index="${idx}"]`);
        if (buttonElement) {
          buttonElement.addEventListener('click', (e) => {
            e.stopPropagation();
            btn.onClick();
          });
        }
      });

    } catch (error) {
      console.error('Error setting up popup event listeners:', error);
    }
  }
}
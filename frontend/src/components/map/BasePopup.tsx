import { GISFeature } from './GISLayerManager';
import mapboxgl from 'mapbox-gl';

export interface GroupedProperties {
  [key: string]: Record<string, string>;
}

export interface BasePopupProps {
  feature: GISFeature;
  lngLat: mapboxgl.LngLat;
  map: mapboxgl.Map;
  title: string;
  processProperties: (properties: Record<string, any>) => GroupedProperties;
  customButtons?: Array<{
    text: string;
    className?: string;
    onClick: () => void;
  }>;
}

export class BasePopup extends mapboxgl.Popup {
  protected feature: GISFeature;
  protected map: mapboxgl.Map;
  protected customButtons?: Array<{
    text: string;
    className?: string;
    onClick: () => void;
  }>;

  constructor({ feature, lngLat, map, title, processProperties, customButtons }: BasePopupProps) {
    super({
      closeButton: true,
      closeOnClick: false,
      closeOnMove: false,
      maxWidth: 'none',
      className: 'custom-popup'
    });

    // Initialize protected properties
    this.feature = feature;
    this.map = map;
    this.customButtons = customButtons;

    // Process properties for display
    const displayProperties = processProperties(feature.properties);
    
    // Create and set popup content
    const popupContent = this.createPopupContent(title, displayProperties);
    
    // Set popup position and content
    this.setLngLat(lngLat)
      .setHTML(popupContent)
      .addTo(map);

    // Reset scroll position after popup is added with multiple attempts
    const resetScroll = (attempts = 0) => {
      const container = document.querySelector('.popup-scroll-container');
      if (container) {
        container.scrollTop = 0;
        // Double-check if scroll was actually reset
        if (container.scrollTop !== 0 && attempts < 3) {
          setTimeout(() => resetScroll(attempts + 1), 50);
        }
      }
    };

    // Add event listeners for custom buttons
    const addButtonListeners = () => {
      if (this.customButtons) {
        const container = this.getElement();
        if (container) {
          this.customButtons.forEach((button, index) => {
            const btnElement = container.querySelector(`[data-button-index="${index}"]`);
            if (btnElement) {
              btnElement.addEventListener('click', (e) => {
                e.stopPropagation();
                button.onClick();
              });
            }
          });
        }
      }
    };

    // Initial attempt for scroll reset and button listeners
    setTimeout(() => {
      resetScroll(0);
      addButtonListeners();
    }, 0);
  }

  protected createPopupContent(title: string, groupedProperties: GroupedProperties): string {
    const buttonsHtml = this.customButtons ? `
      <div class="popup-buttons">
        ${this.customButtons.map((button, index) => `
          <button 
            class="popup-action-btn ${button.className || ''}" 
            data-button-index="${index}"
          >
            ${button.text}
          </button>
        `).join('')}
      </div>
    ` : '';

    return `
      <div class="popup-container">
        <div class="popup-title">${title}</div>
        <div class="popup-scroll-container">
          <div class="popup-content">
            <table class="popup-table">
              ${Object.entries(groupedProperties)
                .map(([groupName, properties]) => `
                  <tbody>
                    ${groupName ? `
                    <tr class="group-header">
                      <td colspan="2" class="popup-group-header">${groupName}</td>
                    </tr>
                    ` : ''}
                    ${Object.entries(properties)
                      .map(([key, value]) => `
                        <tr>
                          <td class="popup-label"><strong>${key}</strong></td>
                          <td class="popup-value">${String(value).startsWith('<a') ? value : value}</td>
                        </tr>
                      `)
                      .join('')}
                  </tbody>
                `)
                .join('')}
            </table>
          </div>
        </div>
        ${buttonsHtml}
      </div>
    `;
  }
} 
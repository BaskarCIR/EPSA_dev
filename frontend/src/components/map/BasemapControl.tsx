import { cn } from "@/lib/utils";
import { useState, useEffect, useRef } from "react";
import { MoreHorizontal } from "lucide-react";
import ReactDOM from 'react-dom/client';

// Define the MapStyle interface directly in this file
interface MapStyle {
  name: string;
  url: string;
  thumbnail?: string;
  description?: string;
}

// Show Satellite, Streets, and Dark in main view
const MAIN_STYLES = ['Satellite Streets', 'Streets', 'Dark'];

// Create the BasemapControlUI component outside the class
const BasemapControlUI = ({ 
  mapStyles, 
  currentStyle, 
  onStyleChange, 
  getDisplayName 
}: { 
  mapStyles: MapStyle[];
  currentStyle: string;
  onStyleChange: (style: string) => void;
  getDisplayName: (name: string) => string;
}) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsExpanded(false);
        setShowMore(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  const mainMapStyles = mapStyles.filter(style => MAIN_STYLES.includes(style.name));
  const moreMapStyles = mapStyles.filter(style => !MAIN_STYLES.includes(style.name));
  const currentMapStyle = mapStyles.find(style => style.url === currentStyle) || mapStyles[0];

  return (
    <div 
      ref={containerRef}
      className="relative"
    >
      {/* Current map style button */}
      <button 
        className="flex flex-col items-center"
        onClick={() => setIsExpanded(!isExpanded)}
      >
        <div className="w-[56px] h-[56px] bg-background shadow-md rounded-lg overflow-hidden">
          {currentMapStyle?.thumbnail && (
            <img 
              src={currentMapStyle.thumbnail} 
              alt={currentMapStyle.name}
              className="w-full h-full object-cover"
            />
          )}
        </div>
        <span className="text-xs font-medium mt-1  bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60 px-2.5 py-0.5 rounded-full shadow-sm">
          {getDisplayName(currentMapStyle?.name || '')}
        </span>
      </button>

      {/* Expanded options */}
      {isExpanded && (
        <div className="absolute left-full bottom-0 ml-2 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60 rounded-xl shadow-lg p-1.5 whitespace-nowrap z-10">
          <div className="flex items-center gap-1">
            {mainMapStyles.map((style) => (
              <button
                key={style.url}
                onClick={() => onStyleChange(style.url)}
                className={cn(
                  "flex flex-col items-center p-1 rounded-lg hover:bg-gray-50 transition-all min-w-[56px]",
                  style.url === currentStyle ? "" : ""
                )}
              >
                <div className="w-[56px] h-[56px] rounded-lg overflow-hidden">
                  {style.thumbnail && (
                    <img 
                      src={style.thumbnail} 
                      alt={style.name}
                      className="w-full h-full object-cover"
                    />
                  )}
                </div>
                <span className="text-xs font-medium mt-1">
                  {getDisplayName(style.name)}
                </span>
              </button>
            ))}
            <button 
              onClick={() => setShowMore(!showMore)}
              className={cn(
                "flex flex-col items-center p-1 rounded-lg hover:bg-gray-50 transition-all min-w-[56px]",
                showMore ? "" : ""
              )}
            >
              <div className="w-[56px] h-[56px] rounded-lg overflow-hidden bg-gray-50 flex items-center justify-center">
                <MoreHorizontal className="w-6 h-6 text-gray-600" />
              </div>
              <span className="text-xs font-medium mt-1">
                More
              </span>
            </button>
          </div>

          {/* More options dropdown */}
          {showMore && (
            <div className="mt-1 pt-1 border-t border-gray-200">
              <div className="flex flex-wrap gap-1 max-h-[300px] overflow-y-auto">
                {moreMapStyles.map((style) => (
                  <button
                    key={style.url}
                    onClick={() => onStyleChange(style.url)}
                    className={cn(
                      "flex flex-col items-center p-1 rounded-lg hover:bg-gray-50 transition-all min-w-[56px]",
                      style.url === currentStyle ? "bg-gray-100" : ""
                    )}
                  >
                    <div className="w-[56px] h-[56px] rounded-lg overflow-hidden relative">
                      {style.thumbnail && (
                        <img 
                          src={style.thumbnail} 
                          alt={style.name}
                          className="w-full h-full object-cover"
                        />
                      )}
                      {style.name.includes("Navigation") && (
                        <div className={cn(
                          "absolute bottom-0 left-0 right-0 text-[10px] text-center py-0.5",
                          style.name.includes("Day") ? "bg-blue-500/70" : "bg-gray-900/70"
                        )}>
                          {style.name.includes("Day") ? "Day" : "Night"}
                        </div>
                      )}
                    </div>
                    <span className="text-xs font-medium mt-1">
                      {getDisplayName(style.name)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export class BasemapControl implements mapboxgl.IControl {
  private container: HTMLElement;
  private mapStyles: MapStyle[];
  private _currentStyle: string;
  private onStyleChange: (style: string) => void;
  private root: ReactDOM.Root | null = null;

  constructor(mapStyles: MapStyle[], currentStyle: string, onStyleChange: (style: string) => void) {
    this.container = document.createElement('div');
    this.mapStyles = mapStyles;
    this._currentStyle = currentStyle;
    this.onStyleChange = onStyleChange;
  }

  // Add getter and setter for currentStyle
  get currentStyle(): string {
    return this._currentStyle;
  }

  set currentStyle(style: string) {
    this._currentStyle = style;
    this.updateUI();
  }

  // Make render public and rename to updateUI
  public updateUI(): void {
    if (this.root) {
      this.root.render(
        <BasemapControlUI 
          mapStyles={this.mapStyles}
          currentStyle={this._currentStyle}
          onStyleChange={this.onStyleChange}
          getDisplayName={this.getDisplayName}
        />
      );
    }
  }

  onAdd(_map: mapboxgl.Map): HTMLElement {
    this.container.className = 'mapboxgl-ctrl ';
    this.container.style.padding = '0';
    this.container.style.background = 'none';
    this.container.style.border = 'none';
    
    // Mount the React component
    const root = document.createElement('div');
    this.container.appendChild(root);
    this.root = ReactDOM.createRoot(root);
    this.updateUI();
    
    return this.container;
  }

  onRemove(): void {
    if (this.root) {
      // Schedule the unmount for the next tick to avoid React rendering conflicts
      setTimeout(() => {
        if (this.root) {
          this.root.unmount();
          this.root = null;
        }
      }, 0);
    }
    this.container.remove();
  }

  private getDisplayName(name: string): string {
    if (name === 'Satellite Streets') return 'Satellite';
    if (name.includes('Navigation Day')) return 'Nav Day';
    if (name.includes('Navigation Night')) return 'Nav Night';
    return name.split(' ')[0];
  }
} 
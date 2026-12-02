import React from 'react';
import { createPortal } from 'react-dom';

export interface ConstraintLegendItem {
  color: string;
  label: string;
  isStroke?: boolean;
}

interface ConstraintMapLegendProps {
  items: ConstraintLegendItem[];
  visible: boolean;
}

/**
 * Dynamic legend for Constraint Map layers. Renders as an overlay on the map
 * when the constraint map is visible. Only shows layers that are actually
 * displayed on the map.
 */
export const ConstraintMapLegend: React.FC<ConstraintMapLegendProps> = ({ items, visible }) => {
  if (!visible || items.length === 0) return null;

  return createPortal(
    <div
      className="fixed bottom-16 right-4 z-50 pointer-events-auto bg-background/70 backdrop-blur-md border border-white/10 dark:border-white/10 rounded-lg shadow-lg p-3 max-w-[220px] supports-[backdrop-filter]:bg-background/50"
      role="figure"
      aria-label="Constraint map legend"
    >
      <h4 className="text-xs font-semibold text-foreground mb-2">Constraint Map</h4>
      <div className="space-y-1.5">
        {items.map((item, index) => (
          <div key={index} className="flex items-center gap-2 text-xs">
            {item.isStroke ? (
              <div
                className="w-5 h-0.5 flex-shrink-0 border-t-2"
                style={{
                  borderTopColor: item.color,
                  borderTopStyle: 'solid',
                }}
              />
            ) : (
              <div
                className="w-4 h-3 flex-shrink-0 rounded-sm border border-border"
                style={{ backgroundColor: item.color }}
              />
            )}
            <span className="text-foreground truncate">{item.label}</span>
          </div>
        ))}
      </div>
    </div>,
    document.body
  );
};

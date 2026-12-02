interface LayerInfoContentProps {
  title: string;
  legendItems: Array<{
    color?: string;
    image?: string;
    label: string;
    isStroke?: boolean;
    strokeWidth?: number;
    dasharray?: string; // e.g. "10 6 1 6"
    strokeLinecap?: 'butt' | 'round' | 'square';
  }>;
  dataSource: string;
}

export const LayerInfoContent = ({
  title,
  legendItems,
  dataSource
}: LayerInfoContentProps) => {
  return (
    <div className="space-y-4">
      <h4 className="font-medium text-sm">{title}</h4>
      <div className="space-y-2">
        {legendItems.map((item, index) => (
          <div key={index} className="flex items-center gap-2">
            {item.isStroke && item.color ? (
              <svg width="24" height="10" viewBox="0 0 24 10" aria-hidden="true">
                <line
                  x1="1"
                  y1="5"
                  x2="23"
                  y2="5"
                  stroke={item.color}
                  strokeWidth={item.strokeWidth ?? 2}
                  strokeLinecap={item.strokeLinecap ?? 'butt'}
                  strokeDasharray={item.dasharray}
                />
              </svg>
            ) : item.color ? (
              <div 
                className="w-4 h-4 rounded-sm" 
                style={{ backgroundColor: item.color }}
              />
            ) : item.image ? (
              <img 
                src={item.image} 
                alt={item.label} 
                className="w-4 h-4 bg-white rounded-sm" 
              />
            ) : null}
            <span className="text-sm">{item.label}</span>
          </div>
        ))}
        <div className="text-xs text-muted-foreground">
          Data source: {dataSource}
        </div>
      </div>
    </div>
  );
}; 
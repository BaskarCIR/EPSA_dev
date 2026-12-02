import { useState, ReactNode, useRef, forwardRef, useImperativeHandle, Fragment, useEffect } from 'react';
import { 
  Upload, 
  Ruler,
  X, 
  ChevronRight,
  ChevronLeft,
  MousePointerClick,
  Mountain,
  MoveDiagonal,
  SquareDashed,
  Square,
  SquareDashedMousePointer,
  MapPin
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from '@/lib/utils';
import { handleFileUpload } from '@/utils/fileUploadHandler';
import { toast } from 'sonner';

interface MapQuickToolbarProps {
  mapRef: React.RefObject<mapboxgl.Map>;
  onToolToggle: (toolName: string) => void;
  onMeasureModeChange: (mode: 'area' | 'length' | 'delete') => void;
  onMeasureUnitChange?: (unit: 'feet' | 'miles' | 'km') => void;
  onDrawModeChange: (mode: 'aoi' | 'exclusion', properties: { color: string; epsaFeatureType: 'aoi' | 'exclusion' }) => void;
  projectId?: string;
  className?: string;
  /** Handle a picked file instead of uploading it into the current project. */
  onUploadFile?: (file: File) => Promise<void>;
  /** The file picker was closed without choosing a file. */
  onUploadCancel?: () => void;
}

interface ToolButton {
  icon: ReactNode;
  label: string;
  onClick: () => void;
  isActive?: boolean;
  group?: string;
}

export interface MapQuickToolbarRef {
  fileInputRef: React.RefObject<HTMLInputElement>;
  triggerDrawTool: () => void;
}

export const MapQuickToolbar = forwardRef<MapQuickToolbarRef, MapQuickToolbarProps>(({ 
  onToolToggle, 
  onMeasureModeChange,
  onMeasureUnitChange,
  onDrawModeChange,
  mapRef,
  className,
  projectId,
  onUploadFile,
  onUploadCancel
}, ref) => {
  const [activeTool, setActiveTool] = useState<string | null>(null);
  const [measureMode, setMeasureMode] = useState<'area' | 'length' | null>(null);
  const [drawMode, setDrawMode] = useState<'aoi' | 'exclusion' | null>(null);
  const [expanded, setExpanded] = useState(true);
  const [, setActiveGroup] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [measureUnit, setMeasureUnit] = useState<'feet' | 'miles' | 'km'>('feet');

  useImperativeHandle(ref, () => ({
    fileInputRef: fileInputRef as React.RefObject<HTMLInputElement>,
    triggerDrawTool: () => toggleTool('draw', 'content')
  }));

  // The picker fires "cancel" when closed without a file (React has no prop for it).
  useEffect(() => {
    const input = fileInputRef.current;
    if (!input || !onUploadCancel) return;
    input.addEventListener('cancel', onUploadCancel);
    return () => input.removeEventListener('cancel', onUploadCancel);
  }, [onUploadCancel]);

  const toggleTool = (toolName: string, group?: string) => {
    console.log('MapQuickToolbar toggleTool:', toolName, 'current active:', activeTool);
    
    // If the tool is already active, deactivate it
    if (activeTool === toolName) {
      console.log('Deactivating tool in toolbar:', toolName);
      setActiveTool(null);
      setMeasureMode(null);
      setDrawMode(null);
      setActiveGroup(null);
      onToolToggle(''); // Notify parent that no tool is active
    } else {
      // If switching from one tool to another, first deactivate
      if (activeTool && activeTool !== toolName) {
        console.log('Switching from', activeTool, 'to', toolName, 'in toolbar');
        setActiveTool(null);
        setMeasureMode(null);
        setDrawMode(null);
        setActiveGroup(null);
        onToolToggle(''); // First deactivate current tool
        
        // Small delay to allow cleanup
        setTimeout(() => {
          setActiveTool(toolName);
          setActiveGroup(group || null);
          
          // Set default modes when activating tools
          if (toolName === 'measure') {
            setMeasureMode('length');
            onMeasureModeChange?.('length');
          } else if (toolName === 'draw') {
            setDrawMode('aoi');
            const properties = {
              color: '#FF8C00',
              epsaFeatureType: 'aoi' as const
            };
            onDrawModeChange?.('aoi', properties);
          }
          onToolToggle(toolName);
        }, 50);
      } else {
        // Otherwise, activate this tool directly
        setActiveTool(toolName);
        setActiveGroup(group || null);
        
        // Set default modes when activating tools
        if (toolName === 'measure') {
          setMeasureMode('length');
          onMeasureModeChange?.('length');
          setDrawMode(null);
        } else if (toolName === 'draw') {
          setDrawMode('aoi');
          const properties = {
            color: '#FF8C00',
            epsaFeatureType: 'aoi' as const
          };
          onDrawModeChange?.('aoi', properties);
          setMeasureMode(null);
        } else {
          setMeasureMode(null);
          setDrawMode(null);
        }
        onToolToggle(toolName);
      }
    }
  };

  const changeMeasureMode = (mode: 'area' | 'length' | 'delete') => {
    if (mode === 'delete') {
      onMeasureModeChange?.(mode);
      return;
    }
    
    setMeasureMode(mode);
    onMeasureModeChange?.(mode);
  };

  const drawTools = [
    {
      name: 'Project Area',
      description: 'Draw a project area on the map',
      icon: <Square className="w-4 h-4" />,
      mode: 'aoi' as const,
      properties: {
        color: '#FF8C00',
        epsaFeatureType: 'aoi' as const
      } as const,
      isActive: drawMode === 'aoi'
    },
    {
      name: 'Exclusion Zone',
      description: 'Draw an exclusion zone on the map',
      icon: <SquareDashed className="w-4 h-4" />,
      mode: 'exclusion' as const,
      properties: {
        color: '#ef4444',
        epsaFeatureType: 'exclusion' as const
      } as const,
      isActive: drawMode === 'exclusion'
    }
  ] as const;

  const changeDrawMode = (mode: 'aoi' | 'exclusion') => {
    const tool = drawTools.find(t => t.mode === mode);
    if (tool) {
      // Only change mode if draw tool is active
      if (activeTool === 'draw') {
        setDrawMode(mode);
        onDrawModeChange(mode, tool.properties);
      } else {
        // If draw tool is not active, activate it with the selected mode
        setActiveTool('draw');
        setActiveGroup('content');
        setDrawMode(mode);
        onDrawModeChange(mode, tool.properties);
        onToolToggle('draw');
      }
    }
  };

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (files && files.length > 0) {
      const file = files[0];
      if (!mapRef) {
        toast.error('Map reference not available');
        return;
      }
      
      const input = event.target;
      try {
        if (onUploadFile) {
          await onUploadFile(file);
        } else {
          await handleFileUpload(file, projectId);
        }
        // Close the upload tool
        setActiveTool(null);
        onToolToggle('');
      } catch (error) {
        console.error('Error uploading file:', error);
      } finally {
        // Reset the input so picking the same file again (e.g. after fixing
        // it) still fires a change event.
        if (input) {
          input.value = '';
        }
      }
    }
  };

  const toolGroups = {
    navigation: [
      {
        icon: <MapPin className="h-4 w-4" />,
        label: "Placemark",
        onClick: () => toggleTool('placemark', 'navigation'),
        isActive: activeTool === 'placemark',
        group: 'navigation'
      },
      {
        icon: <MousePointerClick className="h-4 w-4" />,
        label: "Select",
        onClick: () => toggleTool('select', 'navigation'),
        isActive: activeTool === 'select',
        group: 'navigation'
      }
    ],
    measurement: [
      {
        icon: <Ruler className="h-4 w-4" />,
        label: "Measure",
        onClick: () => toggleTool('measure', 'measurement'),
        isActive: activeTool === 'measure',
        group: 'measurement'
      }
    ],
    content: [
      {
        icon: <Upload className="h-4 w-4" />,
        label: "Upload",
        onClick: () => fileInputRef.current?.click(),
        isActive: activeTool === 'upload',
        group: 'content'
      },
      {
        icon: <SquareDashedMousePointer className="h-4 w-4" />,
        label: "Draw Tools",
        onClick: () => toggleTool('draw', 'content'),
        isActive: activeTool === 'draw',
        group: 'content'
      }
    ]
  };

  // Flattened array of all tools for compact mode
  const allTools = [
    ...toolGroups.navigation,
    ...toolGroups.measurement,
    ...toolGroups.content
  ];

  const measureTools = [
    {
      icon: <MoveDiagonal className="h-4 w-4" />,
      label: "Length",
      onClick: () => changeMeasureMode('length'),
      isActive: measureMode === 'length'
    },
    {
      icon: <Mountain className="h-4 w-4" />,
      label: "Area",
      onClick: () => changeMeasureMode('area'),
      isActive: measureMode === 'area'
    }
  ];

  const unitButton = (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="w-8 h-8 rounded-full"
          onClick={() => {
            const next = measureUnit === 'feet' ? 'miles' : measureUnit === 'miles' ? 'km' : 'feet';
            setMeasureUnit(next);
            onMeasureUnitChange?.(next);
          }}
          aria-label="Toggle units"
        >
          <span className="text-[10px] font-semibold uppercase">{measureUnit}</span>
        </Button>
      </TooltipTrigger>
      <TooltipContent side="top" className="font-medium text-xs">
        Units: feet → miles → km
      </TooltipContent>
    </Tooltip>
  );

  const renderTool = (tool: ToolButton) => (
    <Tooltip key={tool.label}>
      <TooltipTrigger asChild>
        <Button
          variant={tool.isActive ? "default" : "ghost"}
          size="icon"
          className={cn(
            "w-8 h-8 rounded-full relative",
            tool.isActive 
              ? 'bg-primary text-primary-foreground shadow-sm' 
              : 'hover:bg-primary/10'
          )}
          onClick={tool.onClick}
          aria-label={tool.label}
        >
          {tool.icon}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="top" className="font-medium text-xs">
        {tool.label}
      </TooltipContent>
    </Tooltip>
  );


  const renderGroupWithDividers = (tools: ToolButton[]) => (
    <div className="flex items-center">
      {tools.map((tool, idx) => (
        <Fragment key={tool.label}>
          {renderTool(tool)}
          {idx < tools.length - 1 && (
            <div className="w-px h-6 bg-border/50 mx-0.5 self-center" />
          )}
        </Fragment>
      ))}
    </div>
  );

  return (
    <div className={cn("absolute bottom-4 left-1/2 -translate-x-1/2 z-10  quick-toolbar", className)}>
      {/* Hidden file input */}
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileChange}
        style={{ display: 'none' }}
        accept=".kml,.kmz,.geojson"
      />
      
      {/* Submenu for measure tool - Displayed above the main toolbar */}
      {activeTool === 'measure' && (
        <div className="mb-2 bg-background/90 backdrop-blur-sm supports-[backdrop-filter]:bg-background/70 px-1.5 py-1 rounded-lg shadow-lg flex flex-row gap-1 border border-border/50 absolute bottom-full left-1/2 -translate-x-1/2 mb-2">
          <TooltipProvider delayDuration={0}>
            {measureTools.map(renderTool)}
            {unitButton}
          </TooltipProvider>
        </div>
      )}

      {/* Draw tool options - Icon with label below */}
      {activeTool === 'draw' && (
        <div className="mb-2 bg-background/95 backdrop-blur-sm supports-[backdrop-filter]:bg-background/80 px-2 py-2 rounded-lg shadow-lg border border-border/50 absolute bottom-full left-1/2 -translate-x-1/2 mb-2">
          <div className="flex gap-3">
            {drawTools.map((tool) => (
              <button
                key={tool.name}
                onClick={() => changeDrawMode(tool.mode)}
                className={cn(
                  "flex flex-col items-center",
                  tool.mode === 'aoi' 
                    ? "text-[#22c55e]"
                    : "text-[#ef4444]"
                )}
                title={tool.name}
              >
                <div className={cn(
                  "p-2 rounded-md transition-colors mb-1",
                  tool.mode === 'aoi' 
                    ? tool.isActive ? "bg-[#22c55e] text-white" : "hover:bg-[#22c55e]/10"
                    : tool.isActive ? "bg-[#ef4444] text-white" : "hover:bg-[#ef4444]/10"
                )}>
                  {tool.icon}
                </div>
                <span className="text-[10px] font-medium">
                  {tool.mode === 'aoi' ? 'Project Area' : 'Exclusion Zone'}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
      
      {/* Toggle button for expanding/collapsing toolbar on small screens */}
      <Button
        variant="outline"
        size="icon"
        className="absolute -left-12 bottom-0 h-8 w-8 rounded-full md:hidden"
        onClick={() => setExpanded(!expanded)}
      >
        {expanded ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
      </Button>
      
      {/* Main Toolbar */}
      <div className="bg-background/90 backdrop-blur-sm supports-[backdrop-filter]:bg-background/70 px-1.5 py-1 rounded-lg shadow-lg flex flex-row gap-1 border border-border/50 transition-all duration-200">
        <TooltipProvider delayDuration={0}>
          {expanded ? (
            // Extended view with tool groups
            <>
              {renderGroupWithDividers(toolGroups.navigation)}

              <div className="w-px h-6 bg-border/50 mx-0.5 self-center" />

              {renderGroupWithDividers(toolGroups.measurement)}

              <div className="w-px h-6 bg-border/50 mx-0.5 self-center" />

              {renderGroupWithDividers(toolGroups.content)}
              
              {activeTool && (
                <>
                  <div className="w-px h-6 bg-border/50 mx-0.5 self-center" />
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="w-8 h-8 rounded-full hover:bg-destructive/10 text-destructive"
                        onClick={() => toggleTool('')}
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="top" className="font-medium text-xs">
                      Cancel
                    </TooltipContent>
                  </Tooltip>
                </>
              )}
            </>
          ) : (
            // Compact view for small screens
            allTools.map(renderTool)
          )}
        </TooltipProvider>
      </div>
    </div>
  );
}); 
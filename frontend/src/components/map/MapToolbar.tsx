import { Search, Bookmark } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { analyticsService } from '@/services/analytics';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';

interface ToolButton {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  isActive: boolean;
}

interface MapToolbarProps {
  onSearchToggle?: () => void;
  isSearchActive?: boolean;
  onBookmarkToggle: () => void;
  isBookmarkActive: boolean;
}

export function MapToolbar({
  onSearchToggle,
  isSearchActive,
  onBookmarkToggle,
  isBookmarkActive,
}: MapToolbarProps) {

  const handleToolClick = (tool: string, action: () => void) => {
    analyticsService.trackMapInteraction('tool_click', tool);
    action();
  };

  const tools: ToolButton[] = [
    ...(onSearchToggle ? [{
      icon: <Search className="h-5 w-5" />,
      label: "Search",
      onClick: () => handleToolClick('search', onSearchToggle),
      isActive: isSearchActive || false
    }] : []),
    {
      icon: <Bookmark className="h-5 w-5" />,
      label: "Bookmarks",
      onClick: () => handleToolClick('bookmarks', onBookmarkToggle),
      isActive: isBookmarkActive
    }
  ];  

  return (
    <div className="absolute left-4 top-16 z-10">
      <div className="bg-background/70 backdrop-blur-md border-white/10 p-1 rounded-lg shadow-lg flex flex-col gap-1">
        <TooltipProvider delayDuration={0}>
          {tools.map((tool) => (
            <Tooltip key={tool.label}>
              <TooltipTrigger asChild>
                <Button
                  variant={tool.isActive ? "default" : "ghost"}
                  size="icon"
                  className={`w-10 h-10 rounded-md ${
                    tool.isActive 
                      ? 'bg-primary text-primary-foreground' 
                      : 'hover:bg-primary/10'
                  }`}
                  onClick={tool.onClick}
                >
                  {tool.icon}
                </Button>
              </TooltipTrigger>
              <TooltipContent side="right" className="font-medium">
                {tool.label}
              </TooltipContent>
            </Tooltip>
          ))}
        </TooltipProvider>
      </div>
    </div>
  );
} 
import { Info, ChevronRight } from 'lucide-react';
import { Checkbox } from "@/components/ui/checkbox";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

interface LayerItemProps {
  icon: React.ReactNode;
  label: string;
  tooltipText: string;
  popoverContent: React.ReactNode;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  showChevron?: boolean;
  onChevronClick?: () => void;
  chevronRotated?: boolean;
  hideCheckbox?: boolean;
  hideInfoBtn?: boolean;
  /** 'pack' renders the row as a layer-pack heading rather than a layer. */
  variant?: 'layer' | 'pack';
}

export const LayerItem = ({
  icon,
  label,
  tooltipText,
  popoverContent,
  checked,
  onCheckedChange,
  showChevron,
  onChevronClick,
  chevronRotated,
  hideCheckbox,
  hideInfoBtn,
  variant = 'layer'
}: LayerItemProps) => {
  const isPack = variant === 'pack';
  return (
    <li
      className={
        isPack
          ? 'mt-3 flex items-center justify-between rounded border-t border-white/15 px-2 pb-1 pt-3 first:mt-0 first:border-t-0'
          : 'flex items-center justify-between py-1.5 hover:bg-white/5 px-2 rounded'
      }
    >
      <div className="flex items-center gap-2">
        <button
          className={
            isPack
              ? 'rounded p-1 text-sky-300'
              : 'p-1 hover:bg-white/10 rounded transition-colors'
          }
        >
          {icon}
        </button>
        <span
          className={
            isPack
              ? 'text-xs font-semibold uppercase tracking-wider text-sky-300'
              : 'text-sm'
          }
        >
          {label}
        </span>
      </div>
      <div className="flex items-center gap-2 float-right">
        {!hideInfoBtn && (
          <TooltipProvider>
            <Popover>
              <Tooltip>
                <TooltipTrigger asChild>
                  <PopoverTrigger asChild>
                    <button className="p-1 hover:bg-white/10 rounded transition-colors">
                      <Info className="w-4 h-4" />
                    </button>
                  </PopoverTrigger>
                </TooltipTrigger>
                <TooltipContent side="left" className="max-w-[200px]">
                  <p className="text-xs">{tooltipText}</p>
                </TooltipContent>
              </Tooltip>
              <PopoverContent sideOffset={220} side="left" align="start" className="w-80 p-4 bg-background/50 backdrop-blur-md border-white/10">
                {popoverContent}
              </PopoverContent>
            </Popover>
          </TooltipProvider>
        )}
        {showChevron && (
          <button 
            className="hover:bg-white/10 rounded transition-colors" 
            onClick={onChevronClick}
          >
            <ChevronRight className={`w-4 h-4 transition-transform ${chevronRotated ? 'rotate-90' : ''}`} />
          </button>
        )}
        {!hideCheckbox && (
          <Checkbox
            id={label.toLowerCase().replace(/\s+/g, '-')}
            checked={checked}
            onCheckedChange={onCheckedChange}
          />
        )}
      </div>
    </li>
  );
}; 
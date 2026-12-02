import React, { useRef, useState, useEffect, useCallback } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface TabItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
}

interface ScrollableTabsProps {
  tabs: TabItem[];
  activeTab: string;
  onTabChange: (tabId: string) => void;
  className?: string;
  /** chip: compact pills (default). segmented: matches shadcn TabsList/TabsTrigger styling. */
  variant?: 'chip' | 'segmented';
}

export const ScrollableTabs: React.FC<ScrollableTabsProps> = ({
  tabs,
  activeTab,
  onTabChange,
  className,
  variant = 'chip',
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [showLeftArrow, setShowLeftArrow] = useState(false);
  const [showRightArrow, setShowRightArrow] = useState(false);

  const updateArrows = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setShowLeftArrow(el.scrollLeft > 4);
    setShowRightArrow(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    updateArrows();
    const el = scrollRef.current;
    if (!el) return;
    el.addEventListener('scroll', updateArrows, { passive: true });
    const ro = new ResizeObserver(updateArrows);
    ro.observe(el);
    return () => {
      el.removeEventListener('scroll', updateArrows);
      ro.disconnect();
    };
  }, [updateArrows, tabs]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const activeEl = el.querySelector(`[data-tab-id="${activeTab}"]`) as HTMLElement;
    if (activeEl) {
      const containerRect = el.getBoundingClientRect();
      const tabRect = activeEl.getBoundingClientRect();
      const offset = tabRect.left - containerRect.left + el.scrollLeft;
      const center = offset - (el.clientWidth / 2) + (tabRect.width / 2);
      el.scrollTo({ left: Math.max(0, center), behavior: 'smooth' });
    }
  }, [activeTab]);

  const scroll = (direction: 'left' | 'right') => {
    const el = scrollRef.current;
    if (!el) return;
    const amount = el.clientWidth * 0.6;
    el.scrollBy({ left: direction === 'left' ? -amount : amount, behavior: 'smooth' });
  };

  const isSegmented = variant === 'segmented';

  return (
    <div className={cn('relative flex items-center gap-0.5', className)}>
      {showLeftArrow && (
        <button
          onClick={() => scroll('left')}
          className="shrink-0 p-1 rounded hover:bg-muted transition-colors"
          aria-label="Scroll tabs left"
        >
          <ChevronLeft className="w-4 h-4 text-muted-foreground" />
        </button>
      )}
      <div
        ref={scrollRef}
        className={cn(
          'flex-1 overflow-x-auto scrollbar-hide flex items-center py-1 px-0.5',
          isSegmented ? 'gap-0.5 bg-muted rounded-lg p-[3px]' : 'gap-1',
        )}
        style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
      >
        {tabs.map((tab) => (
          <button
            key={tab.id}
            data-tab-id={tab.id}
            onClick={() => onTabChange(tab.id)}
            className={cn(
              'shrink-0 whitespace-nowrap transition-colors',
              isSegmented
                ? cn(
                    'inline-flex h-8 min-w-[5rem] items-center justify-center gap-1.5 rounded-md border border-transparent px-2 py-1 text-sm font-medium',
                    activeTab === tab.id
                      ? 'bg-background text-foreground shadow-sm dark:bg-input/30 dark:text-foreground'
                      : 'text-muted-foreground hover:text-foreground',
                  )
                : cn(
                    'px-2.5 py-1.5 rounded-md text-xs font-medium max-w-[140px] truncate',
                    activeTab === tab.id
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground',
                  ),
            )}
            title={tab.label}
          >
            {tab.label}
            {tab.icon && <span className={cn('inline-flex', isSegmented ? '' : 'ml-1')}>{tab.icon}</span>}
          </button>
        ))}
      </div>
      {showRightArrow && (
        <button
          onClick={() => scroll('right')}
          className="shrink-0 p-1 rounded hover:bg-muted transition-colors"
          aria-label="Scroll tabs right"
        >
          <ChevronRight className="w-4 h-4 text-muted-foreground" />
        </button>
      )}
    </div>
  );
};

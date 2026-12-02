import React from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

export interface ReportSection {
  id: string;
  title: string;
  icon?: React.ReactNode;
  disabled?: boolean;
  /** Show a small Beta pill next to the title (e.g. for features in preview). */
  isBeta?: boolean;
}

interface SidebarProps {
  sections: ReportSection[];
  selectedSection: string;
  onSectionChange: (sectionId: string) => void;
}

  export function Sidebar({ sections, selectedSection, onSectionChange }: SidebarProps) {
  const handleSectionSelect = (sectionId: string) => {
    onSectionChange(sectionId);
  };

  return (
    <div className="w-64 h-full p-0 border-r flex flex-col">
    <div className="p-3 border-b font-semibold text-lg">Reports</div>
    <nav className="flex-1 p-2 space-y-2 overflow-y-auto">
      {sections.map((section) => (
        <Button
          key={section.id}
          variant={selectedSection === section.id ? "secondary" : "ghost"}
          className="w-full justify-start h-auto min-h-9 py-2"
          onClick={() => handleSectionSelect(section.id)}
          disabled={section.disabled}
        >
          <span className="flex w-full items-center gap-2 min-w-0 text-left">
            {section.icon ? <span className="shrink-0">{section.icon}</span> : null}
            <span className="truncate">{section.title}</span>
            {section.isBeta ? (
              <Badge
                variant="outline"
                className="ml-auto shrink-0 text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0 h-5 border-primary/50 text-primary"
              >
                Beta
              </Badge>
            ) : null}
          </span>
        </Button>
      ))}
    </nav>
  </div>
);
}

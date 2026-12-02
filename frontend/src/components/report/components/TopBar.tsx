import { Button } from '@/components/ui/button';
import { projectTypeLabel, type ProjectType } from '@/constants/projectTypes';
import { ArrowLeft, Download, LifeBuoy, Loader2, Pencil, FileText, RefreshCw } from 'lucide-react';
import { useTheme } from '@/contexts/theme-context';
import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { ReportProgress } from '../utils/report';
import { useReportStore } from '@/stores/reportStore';
import { PVSystemData } from '../types/reportSectionTypes';
import { SupportDialog } from '@/components/SupportDialog';
import {
  FILENAME_SAFE_DISPLAY_NAME_RULE,
  PROJECT_DISPLAY_NAME_MAX_LEN,
  isDisplayNameValid,
  validateDisplayNameWithMax,
} from '@/lib/displayNameValidation';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface TopBarProps {
  projectName: string;
  projectType?: 'solar' | 'bess' | 'datacenter';
  /** Hybrid projects: the other technologies (see constants/projectTypes). */
  projectComponents?: ProjectType[];
  locationName?: string;
  onBack: () => void;
  onDownload: () => void;
  onKMLExport: () => void;
  onProjectNameChange: (name: string) => void;
  onRegenerate?: () => void;
  isGenerating?: boolean;
  isSaving?: boolean;
  progress?: ReportProgress;
}

export function TopBar({ 
  projectName, 
  projectType,
  projectComponents,
  locationName,
  onBack, 
  onDownload,
  onKMLExport,
  onProjectNameChange,
  onRegenerate,
  isGenerating = false,
  isSaving = false}: TopBarProps) {
  const { theme } = useTheme();
  const [showEditDialog, setShowEditDialog] = useState(false);
  const [editName, setEditName] = useState(projectName);
  const [editNameError, setEditNameError] = useState<string | null>(null);
  const isDarkMode = () => theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);

  // Get PV system data from store
  const sections = useReportStore((state) => state.reportData.sections);
  const sectionData = sections['system_design_equipment'];
  const pvSystemData = sectionData?.data as PVSystemData;

  const [supportDialogOpen, setSupportDialogOpen] = useState(false);
  const handleGetHelp = () => {
    setSupportDialogOpen(true);
  };

  return (
    <>
      <div className="flex items-center justify-between px-6 py-3 border-b">
        <div className="flex items-center gap-1">
          <img
            src={isDarkMode() ? "/img/epsa_icon_white.png" : "/img/epsa_icon_dark.png"}
            alt="EPSA Logo"
            className="w-auto h-8"
          />
          <div className="flex items-center gap-2 relative">
            <span className="text-2xl leading-none">EPSA</span>
          </div>
        <Button variant="ghost" size="icon" onClick={onBack}>
          <ArrowLeft className="w-5 h-5" />
        </Button>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-semibold">{projectName}</h2>
            {isSaving ? (
              <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Saving project name" />
            ) : null}
            <Button
              variant="ghost"
              size="sm"
              className="h-6 w-6 p-0"
              onClick={() => {
                setEditName(projectName);
                setEditNameError(null);
                setShowEditDialog(true);
              }}
            >
              <Pencil className="h-3 w-3" />
            </Button>
          </div>
           {/* Display DC/AC Capacity */}
           {pvSystemData && (
            <div className="flex items-center gap-2">
              <span className="px-2 py-1 text-xs font-medium bg-green-100 dark:bg-green-900 text-green-800 dark:text-green-200 rounded-full">
                {pvSystemData.dc_capacity_mw.toFixed(2)} MWp / {pvSystemData.ac_capacity_mw.toFixed(2)} MWac
              </span>
            </div>
          )}
          {projectType && (
            <span className="px-2 py-1 text-xs font-medium bg-muted rounded-full">
              {projectTypeLabel({ projectType, projectComponents })}
            </span>
          )}
         
        </div>
        {locationName && (
          <span className="ml-4 text-sm text-muted-foreground">{locationName}</span>
        )}
      </div>
      <div className="flex items-center gap-2">
        <div className="relative z-[9999] flex items-center gap-2">
        {onRegenerate && (
            <Button 
              variant="outline" 
              size="sm"
              onClick={onRegenerate}
              title="Regenerate report with fresh data"
            >
              <RefreshCw className="w-4 h-4" />
              Regenerate
            </Button>
          )}
          <Button 
            variant="outline" 
            size="sm"
            onClick={onDownload}
            disabled={isGenerating}
            title={isGenerating ? "Generating report..." : "Download report"}
          >
            {isGenerating ? (
              <div className="w-5 h-5 animate-spin">
                                  <svg className="w-5 h-5" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none"></circle>
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                  </svg>
              </div>
            ) : (
              <Download className="w-5 h-5" />
            )}Download report
          </Button>
          <Button 
            variant="outline" 
            size="sm"
            onClick={onKMLExport}
            title="Export KMZ for Google Earth"
          >
            <FileText className="w-4 h-4" />
            Export KMZ
          </Button>
          
          <Button variant="outline" size="sm" onClick={handleGetHelp}>
            <LifeBuoy className="h-4 w-4" />
            Support
          </Button>
        </div>
      </div>  
    </div>

    {/* Edit Project Dialog */}
    <Dialog open={showEditDialog} onOpenChange={setShowEditDialog}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit Project Name</DialogTitle>
          <DialogDescription>
            Update your project name below.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 py-4">
          <div className="grid gap-2">
            <div className="space-y-1">
              <Input
                id="projectName"
                placeholder="Project name"
                value={editName}
                maxLength={PROJECT_DISPLAY_NAME_MAX_LEN}
                aria-invalid={!!editNameError}
                aria-describedby={editNameError ? 'report-topbar-name-error' : 'report-topbar-name-hint'}
                onChange={(e) => {
                  const value = e.target.value;
                  setEditName(value);
                  const check = validateDisplayNameWithMax(
                    value,
                    PROJECT_DISPLAY_NAME_MAX_LEN,
                    'Project name'
                  );
                  setEditNameError(check.ok ? null : check.message);
                }}
              />
              {editNameError ? (
                <p id="report-topbar-name-error" className="text-sm text-destructive" role="alert">
                  {editNameError}
                </p>
              ) : (
                <p id="report-topbar-name-hint" className="text-xs text-muted-foreground">
                  {FILENAME_SAFE_DISPLAY_NAME_RULE} Max {PROJECT_DISPLAY_NAME_MAX_LEN} characters.
                </p>
              )}
            </div>
          </div>
        </div>
        <DialogFooter>
          <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => setShowEditDialog(false)}>
            Cancel
          </Button>
          <Button 
            onClick={() => {
              const check = validateDisplayNameWithMax(
                editName,
                PROJECT_DISPLAY_NAME_MAX_LEN,
                'Project name'
              );
              if (!check.ok) {
                setEditNameError(check.message || 'Invalid project name');
                return;
              }
              onProjectNameChange(check.trimmed);
              setShowEditDialog(false);
            }} 
            disabled={!isDisplayNameValid(editName, PROJECT_DISPLAY_NAME_MAX_LEN) || isSaving}
          >
            {isSaving ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Saving...
              </>
            ) : (
              'Save Changes'
            )}
          </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <SupportDialog
      open={supportDialogOpen}
      onOpenChange={setSupportDialogOpen}
      defaultMessage="Please help me with:"
    />
    </>
  );
} 
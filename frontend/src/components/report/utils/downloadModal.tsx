import React, { useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { ReportSection } from '../components/Sidebar';
import { SectionData } from './report';
import { FileDown, Share2, RefreshCw } from 'lucide-react';
import { analyticsService } from '@/services/analytics';
import { validateEmailList } from '@/schemas/email';

interface DownloadModalProps {
  isOpen: boolean;
  onClose: () => void;
  onDownload: (
    selectedSections: string[],
    format: 'pdf' | 'docx',
    companyLogo?: string,
    companyLogoName?: string
  ) => void;
  onShareEmail?: (
    selectedSections: string[],
    format: 'pdf' | 'docx',
    emails: string[],
    message: string,
    companyLogo?: string,
    companyLogoName?: string
  ) => void;
  onRegenerate?: () => void;
  sections: ReportSection[];
  reportSections?: Record<string, SectionData>;
  isGenerating?: boolean;
}

export function DownloadModal({
  isOpen,
  onClose,
  onDownload,
  onShareEmail,
  onRegenerate,
  sections,
  reportSections = {},
  isGenerating = false
}: DownloadModalProps) {
  const [selectedSections, setSelectedSections] = useState<string[]>([]);
  const [currentStep, setCurrentStep] = useState<1 | 2 | 3>(1);
  const [actionType, setActionType] = useState<'download' | 'share'>('download');
  const [selectedFormat, setSelectedFormat] = useState<'pdf' | 'docx'>('pdf');
  const [emailAddresses, setEmailAddresses] = useState('');
  const [shareMessage, setShareMessage] = useState('');
  const [companyLogo, setCompanyLogo] = useState<File | null>(null);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [emailListError, setEmailListError] = useState<string | null>(null);

  // Helper function to check if a section has an error
  const hasSectionError = (sectionId: string): boolean => {
    const sectionKey = sectionId.replace(/-/g, '_');
    const sectionData = reportSections[sectionKey];
    return !!(sectionData?.error);
  };

  // Image validation function
  const validateLogo = (file: File): boolean => {
    // Check file size (1MB = 1024 * 1024 bytes)
    if (file.size > 1024 * 1024) {
      const error = 'Logo file size must be less than 1MB';
      setLogoError(error);
      analyticsService.trackError('report_logo_validation_failed', error, {
        logo_name: file.name,
        logo_size: file.size,
        logo_type: file.type,
        validation_type: 'size'
      });
      return false;
    }
    
    // Check file type
    if (!file.type.startsWith('image/')) {
      const error = 'Please select a valid image file';
      setLogoError(error);
      analyticsService.trackError('report_logo_validation_failed', error, {
        logo_name: file.name,
        logo_size: file.size,
        logo_type: file.type,
        validation_type: 'type'
      });
      return false;
    }
    
    setLogoError(null);
    return true;
  };

  // Initialize with all available sections when modal opens
  React.useEffect(() => {
    if (isOpen) {
      const availableSections = sections
        .filter(section => !section.disabled && !hasSectionError(section.id))
        .map(section => section.id);
      setSelectedSections(availableSections);
      setCurrentStep(1);
      setActionType('download');
      setSelectedFormat('pdf');
      setEmailAddresses('');
      setEmailListError(null);
      setShareMessage('');
      setCompanyLogo(null);
      setLogoError(null);
    }
  }, [isOpen, sections, reportSections]);

  const toggleSection = (sectionId: string) => {
    setSelectedSections(current =>
      current.includes(sectionId)
        ? current.filter(id => id !== sectionId)
        : [...current, sectionId]
    );
  };

  const toggleAll = () => {
    const availableSections = sections
      .filter(section => !section.disabled && !hasSectionError(section.id))
      .map(section => section.id);
    
    if (selectedSections.length === availableSections.length) {
      setSelectedSections([]);
    } else {
      setSelectedSections(availableSections);
    }
  };

  const handleNext = () => {
    if (currentStep === 1 && selectedSections.length > 0) {
      setCurrentStep(2);
    } else if (currentStep === 2) {
      setCurrentStep(3);
    }
  };

  const handleBack = () => {
    if (currentStep === 2) {
      setCurrentStep(1);
    } else if (currentStep === 3) {
      setCurrentStep(2);
    }
  };

  const handleDownload = () => {
    if (selectedSections.length > 0) {
      // Track the download event with selected sections
      analyticsService.trackPdfDownload('manual_download');
      analyticsService.trackEvent('report_sections_selected', {
        section_count: selectedSections.length,
        sections: selectedSections,
        has_logo: !!companyLogo
      });

      if (companyLogo) {
        // Convert company logo to base64 if available
        const reader = new FileReader();
        reader.onload = (e) => {
          const result = e.target?.result as string;
          if (result) {
            // Call onDownload with logo data
            onDownload(selectedSections, selectedFormat, result, companyLogo.name);
          } else {
            analyticsService.trackError('report_logo_read_failed', 'Failed to read logo file', {
              logo_name: companyLogo.name,
              logo_size: companyLogo.size,
              logo_type: companyLogo.type
            });
          }
        };
        reader.onerror = (error) => {
          analyticsService.trackError('report_logo_read_error', 'Error reading logo file', {
            logo_name: companyLogo.name,
            logo_size: companyLogo.size,
            logo_type: companyLogo.type,
            error: error.toString()
          });
        };
        reader.readAsDataURL(companyLogo);
      } else {
        // No logo, call onDownload without logo data
        onDownload(selectedSections, selectedFormat);
      }
    }
  };

  const handleShareEmail = () => {
    if (selectedSections.length === 0 || !onShareEmail) return;

    const listCheck = validateEmailList(emailAddresses);
    if (!listCheck.ok) {
      setEmailListError(listCheck.message);
      return;
    }
    setEmailListError(null);
    const emails = listCheck.emails;

    if (emails.length > 0) {

      // Track the share event
      analyticsService.trackEvent('report_shared', {
        section_count: selectedSections.length,
        sections: selectedSections,
        recipient_count: emails.length,
        has_message: !!shareMessage.trim(),
        has_logo: !!companyLogo
      });

      if (companyLogo) {
        const reader = new FileReader();
        reader.onload = (e) => {
          const result = e.target?.result as string;
          if (result) {
            onShareEmail(selectedSections, selectedFormat, emails, shareMessage, result, companyLogo.name);
          } else {
            analyticsService.trackError('report_logo_read_failed', 'Failed to read logo file for share', {
              logo_name: companyLogo.name,
              logo_size: companyLogo.size,
              logo_type: companyLogo.type
            });
            onShareEmail(selectedSections, selectedFormat, emails, shareMessage);
          }
        };
        reader.onerror = (error) => {
          analyticsService.trackError('report_logo_read_error', 'Error reading logo file for share', {
            logo_name: companyLogo.name,
            logo_size: companyLogo.size,
            logo_type: companyLogo.type,
            error: error.toString()
          });
          onShareEmail(selectedSections, selectedFormat, emails, shareMessage);
        };
        reader.readAsDataURL(companyLogo);
      } else {
        onShareEmail(selectedSections, selectedFormat, emails, shareMessage);
      }
    }
  };

  const availableSections = sections.filter(section => !section.disabled && !hasSectionError(section.id));
  const disabledSections = sections.filter(section => section.disabled || hasSectionError(section.id));

  const renderSectionsList = () => (
    <div className="space-y-4">
      <div className="flex items-center space-x-2">
        <Checkbox
          id="select-all"
          checked={selectedSections.length === availableSections.length && availableSections.length > 0}
          onCheckedChange={toggleAll}
        />
        <Label htmlFor="select-all" className="font-medium">
          Select All Available Sections ({availableSections.length})
        </Label>
      </div>

      <Separator />

      <div className="space-y-3 max-h-60 overflow-y-auto">
        {availableSections.map((section) => (
          <div key={section.id} className="flex items-center space-x-2">
            <Checkbox
              id={section.id}
              checked={selectedSections.includes(section.id)}
              onCheckedChange={() => toggleSection(section.id)}
            />
            <Label htmlFor={section.id} className="text-sm">
              {section.title}
            </Label>
          </div>
        ))}
      </div>

      {disabledSections.length > 0 && (
        <>
          <Separator />
          <div className="space-y-2">
            <p className="text-sm font-medium text-muted-foreground">
              Unsuccessful Sections
            </p>
            {disabledSections.map((section) => {
              return (
                <div key={section.id} className="flex items-center space-x-2 opacity-80">
                  <div className="w-4 h-4 border border-red-500 rounded-sm flex items-center justify-center bg-red-50">
                    <span className="text-red-500 leading-none text-[10px]">×</span>
                  </div>
                  <div className="flex flex-col">
                    <Label htmlFor={`disabled-${section.id}`} className="text-sm">
                      {section.title}
                    </Label>
                  </div>
                </div>
              );
            })}

            {/* Retry note */}
            <p className="text-xs text-muted-foreground mt-2">
              Note: You can rerun the report to retry these unsuccessful sections. 
              The rerun will process all sections and will not consume any credits.
            </p>
          </div>
        </>
      )}
    </div>
  );

  const renderStep1 = () => (
    <>
      <DialogHeader>
        <DialogTitle>Step 1: Select Report Sections</DialogTitle>
      </DialogHeader>
      
      <div className="space-y-4">
        {renderSectionsList()}
      </div>

      <DialogFooter>
        {onRegenerate && disabledSections.length > 0 && (
          <Button variant="outline" onClick={onRegenerate} disabled={isGenerating}>
            <RefreshCw className="w-4 h-4 mr-2" />
            Regenerate
          </Button>
        )}
        <Button variant="outline" onClick={onClose} disabled={isGenerating}>
          Cancel
        </Button>
        <Button 
          onClick={handleNext}
          disabled={selectedSections.length === 0 || isGenerating}
        >
          Next
        </Button>
      </DialogFooter>
    </>
  );

  const renderStep2 = () => (
    <>
      <DialogHeader>
        <DialogTitle>Step 2: Company Logo</DialogTitle>
      </DialogHeader>
      
      <div className="space-y-4">
        <div className="space-y-2">
          <Label className="text-base font-medium">Upload Company Logo (Optional)</Label>
          <p className="text-sm text-muted-foreground">
            Add your company logo to be included in the report cover page
          </p>
        </div>

                 <div className="space-y-4">
           <div className="border-2 border-dashed border-gray-300 rounded-lg p-6 text-center ">
             <input
               type="file"
               accept="image/png, image/jpeg"
               onChange={(e) => {
                 const file = e.target.files?.[0];
                 if (file) {
                   if (validateLogo(file)) {
                     setCompanyLogo(file);
                   }
                 }
               }}
               className="hidden"
               id="logo-upload"
             />
                           <label htmlFor="logo-upload" className="cursor-pointer">
                                 {companyLogo ? (
                   <div className="flex items-center justify-between">
                     <p className="text-sm text-green-600">{companyLogo.name}</p>
                     <Button 
                       variant="outline" 
                       size="sm"
                       onClick={(e) => {
                         e.preventDefault();
                         setCompanyLogo(null);
                       }}
                     >
                       Remove Logo
                     </Button>
                   </div>
                 ) : (
                  <div className="space-y-2">
                    <div className="mx-auto w-16 h-16 bg-gray-100 rounded-full flex items-center justify-center">
                      <svg className="w-8 h-8 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6v6m0 0v6m0-6h6m-6 0H6" />
                      </svg>
                    </div>
                    <p className="text-sm text-gray-600">Click to upload logo</p>
                    <p className="text-xs text-gray-500">PNG, JPG up to 1MB</p>
                  </div>
                )}
              </label>
           </div>
           
                       {/* Logo Preview */}
            {companyLogo && (
              <div className="space-y-2">
                <Label className="text-sm font-medium">Preview</Label>
                <div className="flex justify-center">
                  <LogoPreview logoFile={companyLogo} />
                </div>
                <p className="text-xs text-muted-foreground text-center">
                  This is how your logo will appear on the report cover page
                </p>
              </div>
            )}
           
           {/* Error Display */}
           {logoError && (
             <div className="text-red-500 text-sm bg-red-50 border border-red-200 rounded-md p-3">
               <p className="font-medium">Error:</p>
               <p>{logoError}</p>
             </div>
           )}
         </div>
       </div>

      <DialogFooter>
        <Button variant="outline" onClick={handleBack} disabled={isGenerating}>
          Back
        </Button>
        {onRegenerate && disabledSections.length > 0 && (
          <Button variant="outline" onClick={onRegenerate} disabled={isGenerating}>
            <RefreshCw className="w-4 h-4 mr-2" />
            Regenerate
          </Button>
        )}
        <Button onClick={handleNext}>
          {companyLogo ? 'Next' : 'Skip'}
        </Button>
      </DialogFooter>
    </>
  );

  const renderStep3 = () => (
    <>
      <DialogHeader>
        <DialogTitle>Step 3: Choose Action</DialogTitle>
      </DialogHeader>
      
      <div className="space-y-6">
        {/* Action Selection */}
        <div className="space-y-4">
          <Label className="text-base font-medium">How would you like to proceed?</Label>
          
          <div className="grid grid-cols-2 gap-4">
            <Button
              variant={actionType === 'download' ? 'default' : 'outline'}
              onClick={() => setActionType('download')}
              className="h-20 flex flex-col items-center justify-center space-y-2"
            >
              <FileDown style={{ width: '24px', height: '24px' }} />
              <span>Download Report</span>
            </Button>
            
            <Button
              variant={actionType === 'share' ? 'default' : 'outline'}
              onClick={() => setActionType('share')}
              className="h-20 flex flex-col items-center justify-center space-y-2"
            >
              <Share2 style={{ width: '24px', height: '24px' }} />
              <span>Share via Email</span>
            </Button>
          </div>
        </div>

        {/* Format Selection */}
        <div className="space-y-3">
          <Label className="text-base font-medium">Report format</Label>
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant={selectedFormat === 'pdf' ? 'default' : 'outline'}
              onClick={() => setSelectedFormat('pdf')}
              className="h-10"
            >
              PDF
            </Button>
            <Button
              variant={selectedFormat === 'docx' ? 'default' : 'outline'}
              onClick={() => setSelectedFormat('docx')}
              className="h-10"
            >
              MS Word (.docx)
            </Button>
          </div>
        </div>

        {/* Selected Sections Summary */}
        <div className="space-y-2">
          <Label className="text-sm font-medium">Selected Sections ({selectedSections.length})</Label>
          <div className="text-xs text-muted-foreground max-h-20 overflow-y-auto">
            {selectedSections.map(sectionId => {
              const section = sections.find(s => s.id === sectionId);
              return (
                <div key={sectionId} className="inline-block bg-muted px-2 py-1 rounded mr-1 mb-1">
                  {section?.title || sectionId}
                </div>
              );
            })}
          </div>
        </div>

        {/* Email Input Fields (only for share action) */}
        {actionType === 'share' && (
          <div className="space-y-4">
            <Separator />
            
            <div className="space-y-2">
              <Label htmlFor="email-addresses">Email Addresses</Label>
              <Input
                id="email-addresses"
                placeholder="Enter email addresses separated by commas"
                value={emailAddresses}
                aria-invalid={!!emailListError}
                aria-describedby={emailListError ? 'email-list-error' : undefined}
                onChange={(e) => {
                  setEmailAddresses(e.target.value);
                  if (emailListError) setEmailListError(null);
                }}
              />
              {emailListError ? (
                <p id="email-list-error" className="text-sm text-destructive" role="alert">
                  {emailListError}
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Example: john@example.com, jane@example.com
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="share-message">Message (Optional)</Label>
              <Textarea
                id="share-message"
                placeholder="Add a message to include with the report..."
                value={shareMessage}
                onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setShareMessage(e.target.value)}
                rows={3}
              />
            </div>
          </div>
        )}
      </div>

      <DialogFooter>
        <Button variant="outline" onClick={handleBack} disabled={isGenerating}>
          Back
        </Button>
        {onRegenerate && disabledSections.length > 0 && (
          <Button 
            variant="outline" 
            onClick={actionType === 'download' ? onRegenerate : onRegenerate} 
            disabled={isGenerating}
          >
            <RefreshCw className="w-4 h-4 mr-2" />
            Regenerate
          </Button>
        )}
        <Button 
          onClick={actionType === 'download' ? handleDownload : handleShareEmail}
          disabled={
            selectedSections.length === 0 || 
            isGenerating || 
            (actionType === 'share' && !emailAddresses.trim())
          }
        >
          {isGenerating ? (
            <>
              <div className="w-4 h-4 animate-spin mr-2">
                <svg className="w-4 h-4" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none"></circle>
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                </svg>
              </div>
              {actionType === 'download' ? 'Generating...' : 'Sending...'}
            </>
          ) : (
            actionType === 'download' 
              ? `Download Report (${selectedSections.length} sections)`
              : `Share Report (${selectedSections.length} sections)`
          )}
        </Button>
      </DialogFooter>
    </>
  );

  // Logo preview component
  const LogoPreview = ({ logoFile }: { logoFile: File | null }) => {
    if (!logoFile) return null;
    
    return (
      <div className="relative w-3/4 h-auto bg-gray-100 rounded-lg overflow-hidden border ">
        {/* Background Image */}
        <img 
          src="/img/cover_epsa.jpg" 
          alt="Report Background" 
          className="w-full h-full object-cover"
        />
        
        {/* Logo Overlay - Bottom Left */}
        <div className="absolute bottom-1 left-1">
          <span className="text-white text-[12px] font-medium">Prepared for</span>
          <img 
            src={URL.createObjectURL(logoFile)} 
            alt="Company Logo" 
            className="max-w-40 max-h-20 object-contain  rounded p-2 shadow-lg"
          />
        </div>
      </div>
    );
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-md">
        {currentStep === 1 ? renderStep1() : currentStep === 2 ? renderStep2() : renderStep3()}
        <DialogDescription className="sr-only">
          {currentStep === 1 
            ? "Step 1: Select which report sections you want to include"
            : currentStep === 2
            ? "Step 2: Upload company logo for the report"
            : "Step 3: Choose whether to download the report or share it via email"
          }
        </DialogDescription>
      </DialogContent>
    </Dialog>
  );
} 
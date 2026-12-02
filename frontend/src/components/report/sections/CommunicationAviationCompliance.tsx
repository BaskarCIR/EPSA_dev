import React from 'react';
import { ShimmerEffect } from '../components/shimmer';
import { useReportStore } from '../../../stores/reportStore';

interface ComplianceData {
  fcc_compliance?: string;
  faa_compliance?: string;
}

export const CommunicationAviationCompliance: React.FC = () => {
  const sections = useReportStore((state) => state.reportData.sections);
  
  // Get communication and aviation compliance data from store
  const sectionData = sections['communication_aviation_compliance'];
  const complianceData = sectionData?.data as ComplianceData | undefined;

  if (!complianceData) {
    return <ShimmerEffect />;
  }

  return (
    <div className="space-y-4">
      <div className="bg-muted p-4 rounded-lg space-y-4">
        <h3 className="text-lg font-semibold text-foreground">Communication and Aviation Compliance</h3>
        <div className="bg-muted/50 p-4 rounded-lg">
          <p className="text-sm leading-relaxed text-foreground">
            This section provides critical compliance information for communication and aviation requirements 
            that may impact datacenter development. It includes Federal Communication Commission (FCC) 
            compliance considerations and Federal Aviation Administration (FAA) compliance requirements 
            that could affect facility construction, antenna placement, and operational restrictions.
          </p>
        </div>
      </div>

      {/* FCC Compliance Section */}
      <div className="bg-card border rounded-lg p-4 space-y-3">
        <h4 className="text-md font-semibold text-foreground">FCC (Federal Communication Commission) Compliance</h4>
        {complianceData?.fcc_compliance ? (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">{complianceData.fcc_compliance}</p>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground italic">FCC compliance data will be available after report generation.</p>
        )}
      </div>

      {/* FAA Compliance Section */}
      <div className="bg-card border rounded-lg p-4 space-y-3">
        <h4 className="text-md font-semibold text-foreground">FAA (Federal Aviation Administration) Compliance</h4>
        {complianceData?.faa_compliance ? (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">{complianceData.faa_compliance}</p>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground italic">FAA compliance data will be available after report generation.</p>
        )}
      </div>

      {sectionData?.error && (
        <div className="bg-destructive/10 border border-destructive/20 rounded-lg p-4">
          <p className="text-sm text-destructive">
            Error loading compliance data: {sectionData.error}
          </p>
        </div>
      )}
    </div>
  );
};


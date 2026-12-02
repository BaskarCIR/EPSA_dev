import React from 'react';

interface ComplianceData {
  fcc_compliance?: string;
  faa_compliance?: string;
  error?: string;
}

interface Props {
  data: ComplianceData | null;
  screenshotUrl?: string | null;
}

export const CommunicationAviationCompliance: React.FC<Props> = ({ data }) => {
  if (!data) {
    return (
      <div className="text-sm text-muted-foreground italic p-4">
        Communication and aviation compliance data is <strong>not</strong> available.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="bg-muted p-4 rounded-lg space-y-4">
        <h3 className="text-lg font-semibold text-foreground">Communication and Aviation Compliance</h3>
        <div className="bg-muted/50 p-4 rounded-lg">
          <p className="text-sm leading-relaxed text-foreground">
            This section provides critical compliance information for communication and aviation requirements that may
            impact datacenter development. It includes Federal Communication Commission (FCC) compliance considerations
            and Federal Aviation Administration (FAA) compliance requirements that could affect facility construction,
            antenna placement, and operational restrictions.
          </p>
        </div>
      </div>

      <div className="bg-card border rounded-lg p-4 space-y-3">
        <h4 className="text-md font-semibold text-foreground">FCC (Federal Communication Commission) Compliance</h4>
        {data?.fcc_compliance ? (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">{data.fcc_compliance}</p>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground italic">
            FCC compliance data will be available after report generation.
          </p>
        )}
      </div>

      <div className="bg-card border rounded-lg p-4 space-y-3">
        <h4 className="text-md font-semibold text-foreground">FAA (Federal Aviation Administration) Compliance</h4>
        {data?.faa_compliance ? (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">{data.faa_compliance}</p>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground italic">
            FAA compliance data will be available after report generation.
          </p>
        )}
      </div>

      {data?.error && (
        <div className="bg-destructive/10 border border-destructive/20 rounded-lg p-4">
          <p className="text-sm text-destructive">Error loading compliance data: {data.error}</p>
        </div>
      )}
    </div>
  );
};

import React from 'react';
import { ShimmerEffect } from '../components/shimmer';
import { ErrorDisplay } from '../components/ErrorDisplay';
import { Legend } from '../components/Legend';
import { SpeciesImage } from '../../SpeciesImage';

interface SpeciesData {
  survey_phase?: string;
  image_url?: string;
  common_name?: string;
  scientific_name?: string;
  preferred_habitat?: string;
  geographic_range?: string;
  federal_status?: string;
  state_status?: string;
  listing_category?: string;
  location?: string;
  color?: string;
}

interface Props {
  data: Record<string, any>;
  screenshotUrl?: string | null;
}

const speciesColors = [
  '#FF0000', '#00FF00', '#0000FF', '#FF00FF', '#00FFFF',
  '#FFFF00', '#FF8800', '#8800FF', '#00FF88', '#FF0088',
  '#88FF00', '#0088FF', '#FF4444', '#44FF44', '#4444FF',
];

export const ProtectedSpeciesAnalysis: React.FC<Props> = ({ data, screenshotUrl }) => {
  if (!data) return <ShimmerEffect />;

  if (data.error) {
    return <ErrorDisplay error={data.error} />;
  }

  const speciesFeatures = data.species || [];

  const uniqueSpecies: string[] = [...new Set(
    speciesFeatures.map((speciesFeature: any) =>
      speciesFeature.properties?.common_name ||
      speciesFeature.properties?.scientific_name ||
      'Unknown Species'
    )
  ) as Set<string>].sort();

  const speciesColorMap: { [key: string]: string } = {};
  uniqueSpecies.forEach((speciesName: string, index: number) => {
    speciesColorMap[speciesName] = speciesColors[index % speciesColors.length];
  });

  const speciesList: SpeciesData[] = speciesFeatures.map((speciesFeature: any) => {
    const speciesIdentifier = speciesFeature.properties?.common_name ||
                             speciesFeature.properties?.scientific_name ||
                             'Unknown Species';
    const assignedColor = speciesColorMap[speciesIdentifier] || '#CCCCCC';

    return {
      survey_phase: speciesFeature.properties?.survey_phase || "",
      image_url: speciesFeature.properties?.image_url || undefined,
      common_name: speciesFeature.properties?.common_name || "",
      scientific_name: speciesFeature.properties?.scientific_name || "",
      preferred_habitat: speciesFeature.properties?.preferred_habitat || "",
      geographic_range: speciesFeature.properties?.geographic_range || "",
      federal_status: speciesFeature.properties?.federal_status || speciesFeature.properties?.esa_listing_status || "",
      state_status: speciesFeature.properties?.state_status || "",
      listing_category: speciesFeature.properties?.listing_category || speciesFeature.properties?.status_category || "",
      location: speciesFeature.properties?.location || speciesFeature.properties?.address_city || "",
      color: assignedColor,
    };
  });

  return (
    <div className="space-y-4">
      {/* Header and Description */}
      <div className="bg-muted p-4 rounded-lg space-y-4">
        <h3 className="text-lg font-semibold text-foreground">
          Protected Species Analysis Profile - USA
        </h3>
        {data.analysis_summary && (
          <div className="bg-muted/50 p-4 rounded-lg">
            <p className="text-sm leading-relaxed text-foreground">
              {data.analysis_summary}
            </p>
          </div>
        )}
        {screenshotUrl && (
          <div className="bg-muted p-4 rounded-lg space-y-4">
            <h4 className="font-semibold">Protected Species Analysis Map</h4>

            <div className="relative w-full" style={{ paddingBottom: '56.25%' }}>
              <div className="absolute inset-0 bg-muted/50 rounded-lg flex items-center justify-center border overflow-hidden">
                <img
                  src={screenshotUrl}
                  alt="Protected Species Analysis Map"
                  className="w-full h-full object-contain"
                />
              </div>
            </div>
            <Legend tabId="protected-species-analysis" speciesData={speciesFeatures} />
          </div>
        )}
      </div>

      {/* Field Description Section */}
      <div className="bg-muted p-4 rounded-lg space-y-4">
        <h4 className="font-semibold text-foreground">Field Description:</h4>
        <div className="bg-muted/50 p-4 rounded-lg space-y-2">
          <p className="text-sm text-foreground">
            <strong>Phase:</strong> Indicates life cycle stage relevant to the area (e.g., breeding, migratory, resident).
          </p>
          <p className="text-sm text-foreground">
            <strong>Common Name:</strong> Widely recognized name for public and outreach use.
          </p>
          <p className="text-sm text-foreground">
            <strong>Scientific Name:</strong> Always italicized; use binomial nomenclature.
          </p>
          <p className="text-sm text-foreground">
            <strong>Listing Status:</strong> Use official designations (e.g., Endangered, Threatened, Candidate).
          </p>
          <p className="text-sm text-foreground">
            <strong>Geographical Range:</strong> Include area, where it can be historical information & distribution.
          </p>
          <p className="text-sm text-foreground">
            <strong>Habitat:</strong> Natural environment where a species lives, grows, and reproduces.
          </p>
          <p className="text-sm text-foreground">
            <strong>Status Category:</strong> Clarifies jurisdiction (e.g., Federally Listed, State Listed, Under Review).
          </p>
          <p className="text-sm text-foreground">
            <strong>Address City:</strong> Locality within the region where species presence is recorded or monitored.
          </p>
        </div>
      </div>

      {/* Species Table */}
      {speciesList.length > 0 && (
        <div className="bg-muted p-4 rounded-lg space-y-4">
          <h4 className="font-semibold text-foreground">Species Assessment Table</h4>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr className=" border-b-2">
                  <th className="text-left p-3 text-sm font-semibold text-foreground">Color</th>
                  <th className="text-left p-3 text-sm font-semibold text-foreground">Survey Phase</th>
                  <th className="text-left p-3 text-sm font-semibold text-foreground">Images</th>
                  <th className="text-left p-3 text-sm font-semibold text-foreground">Species Name (Common & Scientific)</th>
                  <th className="text-left p-3 text-sm font-semibold text-foreground">Federal Status (USFWS)</th>
                  <th className="text-left p-3 text-sm font-semibold text-foreground">Listing Category</th>
                  <th className="text-left p-3 text-sm font-semibold text-foreground">Location</th>
                </tr>
              </thead>
              <tbody>
                {speciesList.map((species, index) => {
                  const speciesColor = species.color || '#CCCCCC';
                  return (
                    <tr
                      key={index}
                      className="border-b border-border/50 hover:bg-muted/50 transition-colors"
                    >
                      <td className="p-3">
                        <div 
                          className="w-6 h-6 rounded-full border-2 border-foreground/20"
                          style={{ backgroundColor: speciesColor }}
                          title={`Color indicator for ${species.common_name || species.scientific_name || 'Unknown Species'}`}
                        />
                      </td>
                      <td className="p-3 text-sm text-foreground">
                        {species.survey_phase || ""}
                      </td>
                      <td className="p-3">
                        <SpeciesImage
                          imageUrl={species.image_url}
                          alt={species.common_name || "Species image"}
                        />
                      </td>
                      <td className="p-3 text-sm text-foreground">
                        <div>
                          <div className="font-medium">{species.common_name || ""}</div>
                          {species.scientific_name && (
                            <div className="text-xs italic text-muted-foreground mt-1">
                              {species.scientific_name || ""}
                            </div>
                          )}
                        </div>
                      </td>
                    <td className="p-3 text-sm text-foreground">
                      {species.federal_status || ""}
                    </td>
                    <td className="p-3 text-sm text-foreground">
                      {species.listing_category || ""}
                    </td>
                    <td className="p-3 text-sm text-foreground">
                      {species.location || ""}
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};


interface EnergyIndicatorsTableProps {
  energyIndicatorsData: string[][];
  title?: string;
}

export function EnergyIndicatorsTable({ 
  energyIndicatorsData, 
  title = "Energy Indicators" 
}: EnergyIndicatorsTableProps) {
  
  if (!energyIndicatorsData || energyIndicatorsData.length === 0) {
    return (
      <div className="flex items-center justify-center p-8 text-muted-foreground">
        <p>No energy indicators data available</p>
      </div>
    );
  }

  // Debug logging - show all data first
  // console.log('Full Energy Indicators Data:', energyIndicatorsData);
  
  // Check if first row is actually headers or if it contains "Demography"
  const firstRow = energyIndicatorsData[0] || [];
  const isFirstRowSectionHeader = firstRow[0] && ['Demography', 'Economy', 'Climate'].includes(firstRow[0].toString().trim());
  
  // If first row is a section header, don't treat it as table headers
  const headers = isFirstRowSectionHeader ? ['Metric', 'Value', 'Rank/Share', 'Period'] : firstRow;
  const dataRows = isFirstRowSectionHeader ? energyIndicatorsData : energyIndicatorsData.slice(1);
  
  // console.log('Is first row section header:', isFirstRowSectionHeader);
  // console.log('Headers used:', headers);
  // console.log('Data rows to process:', dataRows);

  // Check if a row is a section header
  const isSectionHeader = (row: string[]) => {
    if (!row[0]) return false;
    const firstCell = row[0].toString().trim();
    const sectionHeaders = ['Demography', 'Economy', 'Climate'];
    const isHeader = sectionHeaders.includes(firstCell);
    
    // Debug logging
    // console.log('Checking row:', row, 'First cell:', firstCell, 'Is header:', isHeader);
    
    return isHeader;
  };

  return (
    <div className="w-full">
      <h3 className="text-lg font-semibold mb-4 text-foreground">{title}</h3>
      
      <div className="bg-muted p-4 rounded-lg">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            {/* Only show table headers if first row is not a section header */}
            {!isFirstRowSectionHeader && (
              <thead>
                <tr className="border-b bg-muted/50">
                  <th className="text-left p-2 font-semibold text-foreground">
                    {headers[0] || 'Metric'}
                  </th>
                  <th className="text-center p-2 font-semibold text-foreground">
                    {headers[1] || 'Value'}
                  </th>
                  <th className="text-center p-2 font-semibold text-foreground">
                    {headers[2] || 'Rank/Share'}
                  </th>
                  <th className="text-center p-2 font-semibold text-foreground">
                    {headers[3] || 'Period'}
                  </th>
                </tr>
              </thead>
            )}
            <tbody>
              {dataRows.map((row, index) => {
                const isHeader = isSectionHeader(row);
                
                // Additional debug for specific problematic rows
                if (row[0] && (row[0].includes('Demography') || row[0].includes('Economy') || row[0].includes('Climate'))) {
                  // console.log(`Row ${index}:`, row, 'Detected as header:', isHeader);
                }
                
                if (isHeader) {
                  // Render section header row with prominent styling but keep all cell contents
                  return (
                    <tr key={index} className="bg-primary text-primary-foreground">
                      <td className="p-3 font-bold text-left text-primary-foreground">
                        {row[0]}
                      </td>
                      <td className="p-3 font-bold text-center text-primary-foreground">
                        {row[1]}
                      </td>
                      <td className="p-3 font-bold text-center text-primary-foreground">
                        {row[2]}
                      </td>
                      <td className="p-3 font-bold text-center text-primary-foreground">
                        {row[3]}
                      </td>
                    </tr>
                  );
                } else {
                  // Render regular data row
                  return (
                    <tr 
                      key={index} 
                      className="border-b hover:bg-muted/50 transition-colors"
                    >
                      <td className="p-2 text-foreground font-medium">
                        {row[0]}
                      </td>
                      <td className="p-2 text-center text-foreground font-mono">
                        {row[1]}
                      </td>
                      <td className="p-2 text-center text-foreground">
                        {row[2]}
                      </td>
                      <td className="p-2 text-center text-muted-foreground">
                        {row[3]}
                      </td>
                    </tr>
                  );
                }
              })}
            </tbody>
          </table>
        </div>
        
        {/* Summary footer */}
        <div className="mt-4 p-3 bg-muted/30 rounded-lg border">
          <div className="text-sm text-muted-foreground">
            <strong className="text-foreground">Total Sections:</strong> {dataRows.filter(row => isSectionHeader(row)).length} | {' '}
            <strong className="text-foreground">Total Metrics:</strong> {' '}
            {dataRows.filter(row => !isSectionHeader(row) && row[0]).length}
          </div>
        </div>
      </div>
    </div>
  );
} 
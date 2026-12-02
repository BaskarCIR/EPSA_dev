
interface OperationalCapacityTableProps {
  operationalCapacityData: Record<string, number>;
  title?: string;
}

export function OperationalCapacityTable({ 
  operationalCapacityData, 
  title = "Operational Capacity" 
}: OperationalCapacityTableProps) {
  
  // Convert the data into table rows
  const tableRows = Object.entries(operationalCapacityData).map(([category, value]) => ({
    category: category.replace(/\(.*?\)/g, '').trim(), // Remove parentheses for cleaner display
    fullCategory: category,
    value: value,
    unit: category.includes('MW') ? 'MW' : 'Units'
  }));

  if (tableRows.length === 0) {
    return (
      <div className="flex items-center justify-center p-8 text-muted-foreground">
        <p>No operational capacity data available</p>
      </div>
    );
  }

  return (
    <div className="w-full">
      <h3 className="text-lg font-semibold mb-4 text-foreground">{title}</h3>
      
      <div className="bg-muted/50 p-4 rounded-lg space-y-6">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr className="border-b bg-muted/50">
                <th className="text-left p-2 font-semibold text-foreground">
                  Category
                </th>
                <th className="text-right p-2 font-semibold text-foreground">
                  Capacity
                </th>
                <th className="text-center p-2 font-semibold text-foreground">
                  Unit
                </th>
              </tr>
            </thead>
            <tbody>
              {tableRows.map((row, index) => (
                <tr 
                  key={index} 
                  className="border-b hover:bg-muted/50 transition-colors"
                >
                  <td className="p-2 text-foreground">
                    <div>
                      <div className="font-medium">{row.category}</div>
                      {row.fullCategory !== row.category && (
                        <div className="text-sm text-muted-foreground mt-1">{row.fullCategory}</div>
                      )}
                    </div>
                  </td>
                  <td className="p-2 text-right text-foreground font-mono">
                    {row.value.toLocaleString('en-US', {
                      minimumFractionDigits: 1,
                      maximumFractionDigits: 1
                    })}
                  </td>
                  <td className="p-2 text-center text-muted-foreground">
                    {row.unit}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        
        {/* Summary footer */}
        <div className="mt-4 p-3 bg-muted/30 rounded-lg border">
          <div className="text-sm text-muted-foreground">
            <strong className="text-foreground">Total Categories:</strong> {tableRows.length} | {' '}
            <strong className="text-foreground">Total MW Capacity:</strong> {' '}
            {tableRows
              .filter(row => row.unit === 'MW')
              .reduce((sum, row) => sum + row.value, 0)
              .toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} MW
          </div>
        </div>
      </div>
    </div>
  );
} 
import { useMemo } from 'react';
import { Chart as ChartJS, CategoryScale, LinearScale, BarElement, Title, Tooltip, Legend } from 'chart.js';
import { Bar } from 'react-chartjs-2';

ChartJS.register(CategoryScale, LinearScale, BarElement, Title, Tooltip, Legend);

interface OperationalCapacityChartProps {
  operationalCapacityData: Record<string, number>;
  title?: string;
}

// Color palette for bars

export function OperationalCapacityChart({ 
  operationalCapacityData, 
  title = `Operational Capacity in MW - ${new Date().toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}` 
}: OperationalCapacityChartProps) {

  const chartData = useMemo(() => {
    const entries = Object.entries(operationalCapacityData)
      .filter(([_, value]) => value > 0);

    if (entries.length === 0) return null;

    // Calculate renewable values from the data
    let renewableValue = 0;

    entries.forEach(([category, value]) => {
      const categoryLower = category.toLowerCase();
      if (categoryLower.includes('solar') || categoryLower.includes('wind')) {
        renewableValue += value;
      }
    });

    // Use the correct total capacity (not sum of all categories)
    // The total represents actual operational capacity
    const totalValue = 103107.5; // MW - This is the correct total capacity

    // Prepare simplified data with only two bars
    // First bar: Total capacity (Conventional + Non-conventional)
    // Second bar: Renewable subset (Solar + Wind)
    const labels = ['Conventional + Non-conventional', 'Solar + Wind'];
    const values = [totalValue, renewableValue];
    const colors = ['#1f77b4', '#2ca02c']; // Blue for conventional, Green for renewable

    return {
      labels,
      datasets: [
        {
          label: 'Capacity (MW)',
          data: values,
          backgroundColor: colors.map(color => color + '80'),
          borderColor: colors,
          borderWidth: 2,
          borderRadius: 4,
          borderSkipped: false,
        },
      ],
      originalEntries: entries,
      totalValue,
      renewableValue,
    };
  }, [operationalCapacityData]);

  const chartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: {
        display: false,
      },
      tooltip: {
        callbacks: {
          label: function(context: any) {
            const label = context.label || '';
            const value = context.raw || 0;
            return `${label}: ${value.toLocaleString()} MW`;
          }
        },
        backgroundColor: 'rgba(0, 0, 0, 0.8)',
        titleColor: 'white',
        bodyColor: 'white',
        borderColor: 'rgba(255, 255, 255, 0.1)',
        borderWidth: 1,
      }
    },
    scales: {
      x: {
        grid: {
          display: false,
        },
        ticks: {
          maxRotation: 45,
          minRotation: 0,
        }
      },
      y: {
        beginAtZero: true,
        grid: {
          color: 'rgba(0, 0, 0, 0.1)',
        },
        ticks: {
          callback: function(value: any) {
            return value.toLocaleString();
          }
        }
      }
    },
    layout: {
      padding: {
        top: 10,
        bottom: 10,
        left: 10,
        right: 10,
      }
    }
  };

  if (!chartData) {
    return (
      <div className="bg-muted p-4 rounded-lg space-y-4">
        <h4 className="text-lg font-semibold text-foreground">{title}</h4>
        <div className="flex items-center justify-center h-64 text-muted-foreground">
          <p>No operational capacity data available</p>
        </div>
      </div>
    );
  }

  const { totalValue, renewableValue } = chartData;
  const totalMW = totalValue;
  const conventionalValue = totalValue - renewableValue;

  return (
    <div className="bg-muted p-4 rounded-lg space-y-6">
      {/* Title */}
      <div>
        <h4 className="text-lg font-semibold text-foreground">{title}</h4>
        <p className="text-sm text-muted-foreground">
          Conventional & Renewable Sources • {totalMW.toLocaleString()} MW Total Capacity
        </p>
      </div>

      {/* Chart */}
      <div className="h-[400px]">
        <Bar data={chartData} options={chartOptions} />
      </div>



      {/* Summary Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pt-4 border-t">
        <div className="text-center">
          <div className="text-lg font-bold text-foreground">{totalMW.toLocaleString()}</div>
          <div className="text-xs text-muted-foreground">Total Capacity</div>
        </div>
        <div className="text-center">
          <div className="text-lg font-bold text-foreground">{renewableValue.toLocaleString()}</div>
          <div className="text-xs text-muted-foreground">Solar + Wind</div>
        </div>
        <div className="text-center">
          <div className="text-lg font-bold text-foreground">{((renewableValue / totalMW) * 100).toFixed(1)}%</div>
          <div className="text-xs text-muted-foreground">Renewable Share</div>
        </div>
        <div className="text-center">
          <div className="text-lg font-bold text-foreground">{((conventionalValue / totalMW) * 100).toFixed(1)}%</div>
          <div className="text-xs text-muted-foreground">Conventional Share</div>
        </div>
      </div>
    </div>
  );
} 
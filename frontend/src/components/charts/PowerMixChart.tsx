import { useMemo, useRef } from 'react';
import { Chart as ChartJS, ArcElement, Tooltip, Legend, Title } from 'chart.js';
import { Pie } from 'react-chartjs-2';

ChartJS.register(ArcElement, Tooltip, Legend, Title);

interface PowerMixChartProps {
  powerMixData: Record<string, number>;
  title?: string;
}

// Extended color palette with vibrant colors
const COLOR_PALETTE = [
  '#1f77b4', '#ff7f0e', '#2ca02c', '#d62728', '#9467bd', '#8c564b', '#e377c2', '#7f7f7f', '#bcbd22', '#17becf',
  '#FF6B6B', '#4ECDC4', '#45B7D1', '#96CEB4', '#FECA57', '#FF9FF3', '#54A0FF', '#5F27CD',
  '#00D2D3', '#FF9F43', '#EE5A24', '#0087F7', '#FFC312', '#C44569', '#F79F1F', '#A3CB38',
  '#1289A7', '#D63031', '#74B9FF', '#0984E3', '#6C5CE7', '#A29BFE', '#FD79A8', '#E84393',
  '#00B894', '#00CEC9', '#E17055', '#FDCB6E', '#6C5CE7', '#A29BFE', '#FD79A8', '#E84393',
];

export function PowerMixChart({ powerMixData, title = "Power Mix Distribution" }: PowerMixChartProps) {
  const chartRef = useRef<ChartJS<"pie", number[], string>>(null);

  // Process and prepare data
  const chartData = useMemo(() => {
    // Filter out zero values and sort by value (descending)
    const filteredData = Object.entries(powerMixData)
      .filter(([_, value]) => value > 0)
      .sort((a, b) => b[1] - a[1]);

    const totalCapacity = filteredData.reduce((sum, [_, value]) => sum + value, 0);
    
    if (filteredData.length === 0) return null;

    const labels = filteredData.map(([label, _]) => label);
    const values = filteredData.map(([_, value]) => value);
    const colors = filteredData.map((_, index) => COLOR_PALETTE[index % COLOR_PALETTE.length]);
    const percentages = values.map(value => ((value / totalCapacity) * 100).toFixed(1));

    return {
      labels,
      datasets: [
        {
          data: values,
          backgroundColor: colors,
          borderColor: colors.map(color => color + '80'),
          borderWidth: 2,
          hoverBorderWidth: 3,
          hoverOffset: 8,
        },
      ],
      totalCapacity,
      percentages,
      colors
    };
  }, [powerMixData]);

  const chartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      title: {
        display: false,
      },
      legend: {
        display: false, // We'll create a custom legend
      },
      tooltip: {
        callbacks: {
          label: function(context: any) {
            const label = context.label || '';
            const value = context.raw || 0;
            const percentage = chartData ? chartData.percentages[context.dataIndex] : '0';
            return `${label}: ${value.toLocaleString()} MW (${percentage}%)`;
          }
        },
        backgroundColor: 'rgba(0, 0, 0, 0.8)',
        titleColor: 'white',
        bodyColor: 'white',
        borderColor: 'rgba(255, 255, 255, 0.1)',
        borderWidth: 1,
      }
    },
    layout: {
      padding: {
        top: 10,
        bottom: 10,
        left: 10,
        right: 10,
      }
    },
    animation: {
      animateScale: true,
      animateRotate: true,
    }
  };

  if (!chartData) {
    return (
      <div className="bg-muted p-4 rounded-lg space-y-4">
        <h4 className="text-lg font-semibold text-foreground">{title}</h4>
        <div className="flex items-center justify-center h-64 text-muted-foreground">
          <p>No power mix data available</p>
        </div>
      </div>
    );
  }

  const { totalCapacity, labels, percentages, colors } = chartData;

  return (
    <div className="bg-muted p-4 rounded-lg space-y-6">
      {/* Title */}
      <div>
        <h4 className="text-lg font-semibold text-foreground">{title}</h4>
        <p className="text-sm text-muted-foreground">
          Total Capacity: {totalCapacity.toLocaleString()} MW • {labels.length} Power Sources
        </p>
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        {/* Pie Chart */}
        <div className="flex justify-center items-center">
          <div className="w-full max-w-[400px] h-[300px]">
            <Pie ref={chartRef} data={chartData} options={chartOptions} />
          </div>
        </div>

        {/* Custom Legend */}
        <div className="space-y-2">
          <h5 className="font-medium text-foreground mb-3">Power Sources</h5>
          <div className="space-y-2 max-h-[280px] overflow-y-auto">
            {labels.map((label, index) => (
              <div key={index} className="flex items-center gap-3 p-2 hover:bg-muted/50 rounded transition-colors">
                <div 
                  className="w-4 h-4 rounded-sm border border-border/50 flex-shrink-0"
                  style={{ backgroundColor: colors[index] }}
                />
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-foreground truncate" title={label}>
                    {label}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {chartData.datasets[0].data[index].toLocaleString()} MW ({percentages[index]}%)
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Summary Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pt-4 border-t">
        <div className="text-center">
          <div className="text-lg font-bold text-foreground">{labels.length}</div>
          <div className="text-xs text-muted-foreground">Power Sources</div>
        </div>
        <div className="text-center">
          <div className="text-lg font-bold text-foreground">{totalCapacity.toLocaleString()}</div>
          <div className="text-xs text-muted-foreground">Total MW</div>
        </div>
        <div className="text-center">
          <div className="text-lg font-bold text-foreground">{labels[0]?.split(' ').slice(0, 2).join(' ')}</div>
          <div className="text-xs text-muted-foreground">Largest Source</div>
        </div>
        <div className="text-center">
          <div className="text-lg font-bold text-foreground">{percentages[0]}%</div>
          <div className="text-xs text-muted-foreground">Largest Share</div>
        </div>
      </div>
    </div>
  );
} 
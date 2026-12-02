export const ShimmerEffect = () => (
    <div className="space-y-4">
      <div className="flex items-center gap-2 mb-4">
        <div className="h-4 w-4 rounded-full bg-primary/20 animate-pulse"></div>
        <p className="text-sm text-muted-foreground">EPSA is processing the data...</p>
      </div>
      <div className="animate-pulse space-y-4">
        <div className="h-4 bg-muted rounded w-3/4"></div>
        <div className="h-4 bg-muted rounded w-1/2"></div>
        <div className="h-4 bg-muted rounded w-2/3"></div>
        <div className="mt-6 h-16 bg-muted rounded"></div>
      </div>
    </div>
  );
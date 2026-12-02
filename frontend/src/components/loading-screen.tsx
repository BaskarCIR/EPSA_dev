import { cn } from '@/lib/utils';
import { useTheme } from '@/contexts/theme-context';

interface LoadingScreenProps {
  className?: string;
  isLoading?: boolean; // Control visibility based on actual loading state
  fullScreen?: boolean; // Whether to show as full screen overlay
}

export function LoadingScreen({ className, isLoading = true, fullScreen = true }: LoadingScreenProps) {
  const { theme } = useTheme();

  // Function to determine if dark mode is active (including system preference)
  const isDarkMode = () => {
    if (theme === "dark") return true;
    if (theme === "light") return false;
    // For system theme, check the actual applied class
    return document.documentElement.classList.contains("dark");
  };

  if (!isLoading) return null;

  return (
    <div className={cn(
      "flex items-center justify-center bg-background/80 backdrop-blur-sm",
      fullScreen ? "fixed inset-0 z-50" : "absolute inset-0",
      className
    )}>
      <div className="flex flex-col items-center gap-4">
        <img 
          src={isDarkMode() ? "/img/EPSA-logo-white.png" : "/img/EPSA-logo-black.png"}
          alt="App Logo" 
          className="w-auto h-20 animate-pulse"
        />
      </div>
      
      <div className="absolute bottom-4 right-4">
        <img 
          src="/img/flogo-transparent.png"
          alt="CIR Logo" 
          className="w-auto h-12 opacity-80"
        />
      </div>
    </div>
  );
} 
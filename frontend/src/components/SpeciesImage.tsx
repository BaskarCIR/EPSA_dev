import React, { useState, useEffect, useRef } from 'react';

interface SpeciesImageProps {
  imageUrl: string | null | undefined;
  alt: string;
  className?: string;
}

export const SpeciesImage: React.FC<SpeciesImageProps> = ({
  imageUrl,
  alt,
  className = "w-full h-full object-contain"
}) => {
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    // Reset states when imageUrl changes
    setIsLoading(true);
    setHasError(false);
    
    // Check if image is already loaded (cached images)
    // Use setTimeout to ensure the ref is set after render
    const checkImageLoaded = () => {
      if (imgRef.current?.complete && imgRef.current?.naturalWidth > 0) {
        setIsLoading(false);
      }
    };
    
    // Check immediately and after a brief delay to catch cached images
    checkImageLoaded();
    const timeoutId = setTimeout(checkImageLoaded, 0);
    
    return () => clearTimeout(timeoutId);
  }, [imageUrl]);

  // If no image URL provided, show placeholder
  if (!imageUrl) {
    return (
      <div className="w-24 h-24 bg-muted/50 rounded border flex items-center justify-center">
        <span className="text-xs text-muted-foreground">No image</span>
      </div>
    );
  }

  return (
    <div className="w-24 h-24 bg-muted/50 rounded flex items-center justify-center overflow-hidden relative">
      {isLoading && (
        <div className="absolute inset-0 animate-pulse bg-muted/30 flex items-center justify-center">
          <div className="w-8 h-8 border-2 border-primary/20 border-t-primary/60 rounded-full animate-spin" />
        </div>
      )}
      
      {hasError ? (
        <span className="text-xs text-muted-foreground">Failed to load</span>
      ) : (
        <img
          ref={imgRef}
          src={imageUrl}
          alt={alt}
          className={className}
          loading="lazy"
          onLoad={() => {
            setIsLoading(false);
            setHasError(false);
          }}
          onError={() => {
            setIsLoading(false);
            setHasError(true);
          }}
        />
      )}
    </div>
  );
};
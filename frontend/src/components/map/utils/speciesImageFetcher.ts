import { ref, getDownloadURL } from 'firebase/storage';
import { storage } from '@/lib/firebase';

/**
 * Fetches species image URL from Firebase Storage
 * @param scientificName - The scientific name of the species
 * @returns Promise resolving to image URL or null if not found
 */
export async function getSpeciesImageUrl(scientificName: string): Promise<string | null> {
  if (!scientificName || !scientificName.trim()) {
    return null;
  }
  
  try {
    // Construct Firebase Storage path: IPAC_images/{Scientific Name}.jpg
    const imagePath = `IPAC_images/${scientificName}.jpg`;
    const imageRef = ref(storage, imagePath);
    
    // Get download URL (this will throw if file doesn't exist)
    const url = await getDownloadURL(imageRef);
    return url;
  } catch (error: any) {
    // Handle file not found or permission errors gracefully
    if (error.code === 'storage/object-not-found') {
      console.debug(`Image not found for species: ${scientificName}`);
    } else {
      console.warn(`Error fetching image for ${scientificName}:`, error);
    }
    return null;
  }
}

/**
 * Fetches image URLs for multiple species
 * @param scientificNames - Array of scientific names
 * @returns Promise resolving to Map of scientific_name -> image_url
 */
export async function getSpeciesImageUrls(
  scientificNames: string[]
): Promise<Map<string, string | null>> {
  const results = new Map<string, string | null>();
  
  // Fetch all images in parallel
  const promises = scientificNames.map(async (name) => {
    const url = await getSpeciesImageUrl(name);
    results.set(name, url);
  });
  
  await Promise.allSettled(promises);
  return results;
}
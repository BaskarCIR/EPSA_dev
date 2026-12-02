import { Map } from 'mapbox-gl';

const POWER_ICONS = {
  wind: '/icon/power_wind-034f6dab.png',
  solar: '/icon/power_generator_solar-525f25e7.png',
  generic: '/icon/power_generator-a4138c28.png',
  // Power Plant Icons
  biomass: '/icon/power plants/biomass.png',
  naturalGas: '/icon/power plants/natural gas.png',
  hydroelectric: '/icon/power plants/hydroelectric.png',
  solarPlant: '/icon/power plants/solar.png',
  batteryStorage: '/icon/power plants/battery storage.png',
  petroleum: '/icon/power plants/petroleum.png',
  nuclear: '/icon/power plants/nuclear.png',
  geothermal: '/icon/power plants/geothermal.png',
  coal: '/icon/power plants/coal.png',
  hydroPumped: '/icon/power plants/hydropumped storage.png',
  windPlant: '/icon/power plants/wind.png',
  windTurbine: '/icon/power plants/wind turbine.png',
  otherPower: '/icon/power plants/other.png',
  plant: '/icon/power plants/plant.png',
  // Custom icons
  oilwell: '/icon/oilwell_icon.webp',
  brownfield: '/icon/brownfield.png',
  datacentre: '/img/datacentre.svg'
};

// Function to create SVG triangle icon
const createTriangleIcon = (fillColor: string, strokeColor: string, strokeWidth: number = 1, hollow: boolean = false): string => {
  const size = 24; // Icon size
  const trianglePath = `M ${size / 2},${strokeWidth} L ${size - strokeWidth},${size - strokeWidth} L ${strokeWidth},${size - strokeWidth} Z`;
  const fill = hollow ? 'none' : fillColor;
  
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
      <path fill="${fill}" stroke="${strokeColor}" stroke-width="${strokeWidth}" d="${trianglePath}"/>
    </svg>`
  )}`;
};

// Load triangle icons for FCC/FAA layers
export const loadFccFaaIcons = (map: Map): Promise<void> => {
  return new Promise<void>((resolve, reject) => {
    try {
      const triangleIcons: Array<{ name: string; color: string; stroke: string; hollow: boolean }> = [
        { name: 'triangle-tv-station', color: '#FF0000', stroke: '#000000', hollow: false }, // Bright red for TV stations
        { name: 'triangle-asr-tower', color: '#FF7F00', stroke: '#000000', hollow: false }, // Orange for ASR towers
        { name: 'triangle-faa-obstacle', color: '#FF0000', stroke: '#FF0000', hollow: true } // Hollow red triangle for FAA obstacles
      ];

      let loaded = 0;
      const total = triangleIcons.length;

      triangleIcons.forEach((icon) => {
        const { name, color, stroke, hollow } = icon;
        if (!map.hasImage(name)) {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.onload = () => {
            try {
              const deviceRatio = typeof window !== 'undefined' ? Math.min(3, Math.max(1, Math.round(window.devicePixelRatio || 1))) : 2;
              map.addImage(name, img, { pixelRatio: deviceRatio });
              loaded++;
              if (loaded === total) {
                resolve();
              }
            } catch (error) {
              console.error(`Error adding triangle icon ${name}:`, error);
              loaded++;
              if (loaded === total) {
                resolve(); // Resolve anyway to not block the app
              }
            }
          };
          img.onerror = () => {
            console.error(`Failed to load triangle icon: ${name}`);
            loaded++;
            if (loaded === total) {
              resolve(); // Resolve anyway to not block the app
            }
          };
          const strokeWidth = hollow ? 3 : 1.5; // Thicker stroke for hollow triangles for better visibility
          img.src = createTriangleIcon(color, stroke, strokeWidth, hollow);
        } else {
          loaded++;
          if (loaded === total) {
            resolve();
          }
        }
      });
    } catch (error) {
      console.error('Error loading FCC/FAA triangle icons:', error);
      reject(error);
    }
  });
};

export const loadMapIcons = (map: Map): Promise<void> => {
  const promises = Object.entries(POWER_ICONS).map(([name, url]) => {
    return new Promise<void>((resolve, reject) => {
      const img = new Image();
      // Enable cross-origin to prevent canvas tainting when Mapbox copies to sprite atlas
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const iconName = `power_${name}`;
          if (!map.hasImage(iconName)) {
            // Use higher pixelRatio for crisper rendering at larger icon-size values
            const deviceRatio = typeof window !== 'undefined' ? Math.min(3, Math.max(1, Math.round(window.devicePixelRatio || 1))) : 2;
            map.addImage(iconName, img, { pixelRatio: deviceRatio });
          }
          // console.log(`Successfully loaded icon: ${iconName}`);
          resolve();
        } catch (error) {
          console.error(`Error adding icon ${name}:`, error);
          reject(error);
        }
      };
      img.onerror = () => {
        console.error(`Failed to load icon: ${url}`);
        reject(new Error(`Failed to load icon: ${url}`));
      };
      img.src = url;
    });
  });

  return Promise.all(promises).then(() => {
    // console.log('All power plant icons loaded successfully');
  }).catch((error) => {
    console.error('Error loading some power plant icons:', error);
  });
};

const WIND_TURBINE_ICON = 'power_windTurbine';
const WIND_TURBINE_ICON_URL = '/icon/power plants/wind turbine.png';

/** Load the project-map wind turbine icon. Resolves even if the image fails. */
export const ensureWindTurbineIcon = (map: Map): Promise<void> => {
  if (map.hasImage(WIND_TURBINE_ICON)) return Promise.resolve();
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        if (!map.hasImage(WIND_TURBINE_ICON)) {
          const deviceRatio = typeof window !== 'undefined'
            ? Math.min(3, Math.max(1, Math.round(window.devicePixelRatio || 1)))
            : 2;
          map.addImage(WIND_TURBINE_ICON, img, { pixelRatio: deviceRatio });
        }
      } catch (error) {
        console.error('Error adding wind turbine icon:', error);
      }
      resolve();
    };
    img.onerror = () => resolve();
    img.src = WIND_TURBINE_ICON_URL;
  });
}; 
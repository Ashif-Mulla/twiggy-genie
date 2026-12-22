
export const CITY_COORDINATES = {
    Bengaluru: {
      lat: 12.9716,
      lng: 77.5946,
    },
    Mumbai: {
      lat: 19.0760,
      lng: 72.8777,
    },
    Delhi: {
      lat: 28.6139,
      lng: 77.2090,
    },
    Hyderabad: {
      lat: 17.3850,
      lng: 78.4867,
    },
    Chennai: {
      lat: 13.0827,
      lng: 80.2707,
    },
    Pune: {
      lat: 18.5204,
      lng: 73.8567,
    },
  } as const;
  
  export type SupportedCity =
    keyof typeof CITY_COORDINATES;
  
  export function isSupportedCity(
    city: string
  ): city is SupportedCity {
    return Object.prototype.hasOwnProperty.call(
      CITY_COORDINATES,
      city
    );
  }
  
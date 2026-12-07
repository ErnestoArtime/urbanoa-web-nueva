export const environment = {
  production: false,
  apiBaseUrl: '/api',
  opsApiBaseUrl: '/ops-api',
  opsApiHosts: {
    ip: 'http://185.76.212.27',
    domain: 'https://arinpark.gerteksa.eus',
  },
  externalContentBaseUrl: '/external-content',
  externalContentOrigin: 'https://arinpark.eus',
  storeUrl: 'https://play.google.com/store/apps/details?id=com.gerteksa.r.c.mugipark',
  // Leave empty to keep the current Leaflet/OpenStreetMap fallback.
  googleMapsApiKey: '',
  reverseGeocodeUrl: 'https://nominatim.openstreetmap.org/reverse',
};

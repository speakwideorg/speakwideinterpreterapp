import { ActionSheetIOS, Linking, Platform } from 'react-native';
import { showMessage } from './Toast';

type GeoLoc = { coordinates?: number[] | null } | null | undefined;

/**
 * Builds the URL-encoded destination for a maps directions link.
 *
 * Prefers the street address so Apple/Google Maps show a readable pin label.
 * Falls back to coordinates only when they are real: GeoJSON stores them as
 * [lng, lat], and [0, 0] is the schema default for "no location", which would
 * otherwise drop the pin in the Gulf of Guinea.
 */
export const getMapsDestination = (
  location?: string | null,
  geoLoc?: GeoLoc,
): string | null => {
  const address = typeof location === 'string' ? location.trim() : '';
  if (address) {
    return encodeURIComponent(address);
  }

  const coords = geoLoc?.coordinates;
  if (
    Array.isArray(coords) &&
    coords.length === 2 &&
    Number.isFinite(coords[0]) &&
    Number.isFinite(coords[1]) &&
    (coords[0] !== 0 || coords[1] !== 0)
  ) {
    const [lng, lat] = coords;
    return `${lat},${lng}`;
  }

  return null;
};

const openUrl = async (url: string) => {
  try {
    await Linking.openURL(url);
  } catch (error) {
    console.log('[maps] openURL failed', error);
    showMessage('Unable to open maps on this device');
  }
};

/**
 * Opens driving directions to the session address.
 * Android: Google Maps. iOS: Apple Maps, or a choice of Apple/Google Maps when
 * Google Maps is installed (needs `comgooglemaps` in LSApplicationQueriesSchemes).
 */
export const openDirections = async (
  location?: string | null,
  geoLoc?: GeoLoc,
): Promise<void> => {
  const dest = getMapsDestination(location, geoLoc);
  if (!dest) {
    showMessage('No address available for this session');
    return;
  }

  const googleWebUrl = `https://www.google.com/maps/dir/?api=1&destination=${dest}`;

  if (Platform.OS !== 'ios') {
    await openUrl(googleWebUrl);
    return;
  }

  const appleUrl = `http://maps.apple.com/?daddr=${dest}`;
  const googleAppUrl = `comgooglemaps://?daddr=${dest}&directionsmode=driving`;

  let hasGoogleMaps = false;
  try {
    hasGoogleMaps = await Linking.canOpenURL('comgooglemaps://');
  } catch {
    hasGoogleMaps = false;
  }

  if (!hasGoogleMaps) {
    await openUrl(appleUrl);
    return;
  }

  ActionSheetIOS.showActionSheetWithOptions(
    {
      title: 'Get directions',
      options: ['Apple Maps', 'Google Maps', 'Cancel'],
      cancelButtonIndex: 2,
    },
    buttonIndex => {
      if (buttonIndex === 0) {
        openUrl(appleUrl);
      } else if (buttonIndex === 1) {
        openUrl(googleAppUrl);
      }
    },
  );
};

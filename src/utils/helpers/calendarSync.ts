import { Alert, Linking, PermissionsAndroid, Platform } from 'react-native';
import RNCalendarEvents from 'react-native-calendar-events';
import AsyncStorage from '@react-native-async-storage/async-storage';
import moment from 'moment';

export type CalendarSessionInput = {
  _id: string;
  session_ref_number?: string;
  start_date_time: string;
  end_date_time: string;
  isOnSite?: boolean;
  location?: string;
  formatTitle?: string;
  languages?: string;
  expertise?: string;
};

export type CalendarSyncResult =
  | 'synced'
  | 'already_synced'
  | 'denied'
  | 'no_calendar'
  | 'error';

const storageKey = (sessionId: string) => `synced_cal_event_${sessionId}`;

export const getSyncedCalendarEventId = async (
  sessionId: string,
): Promise<string | null> => {
  try {
    return await AsyncStorage.getItem(storageKey(sessionId));
  } catch {
    return null;
  }
};

/** True if this session was synced earlier and the event still exists. */
export const isSessionSyncedToCalendar = async (
  sessionId: string,
): Promise<boolean> => {
  const eventId = await getSyncedCalendarEventId(sessionId);
  if (!eventId) return false;
  try {
    const status = await RNCalendarEvents.checkPermissions();
    if (status !== 'authorized') return false;
    const existing = await RNCalendarEvents.findEventById(eventId);
    return !!existing;
  } catch {
    return false;
  }
};

export const ensureCalendarPermission = async (
  silent: boolean = false,
): Promise<boolean> => {
  if (Platform.OS === 'android') {
    const hasRead = await PermissionsAndroid.check(
      PermissionsAndroid.PERMISSIONS.READ_CALENDAR,
    );
    const hasWrite = await PermissionsAndroid.check(
      PermissionsAndroid.PERMISSIONS.WRITE_CALENDAR,
    );
    if (hasRead && hasWrite) return true;

    const results = await PermissionsAndroid.requestMultiple([
      PermissionsAndroid.PERMISSIONS.READ_CALENDAR,
      PermissionsAndroid.PERMISSIONS.WRITE_CALENDAR,
    ]);
    const granted =
      results[PermissionsAndroid.PERMISSIONS.READ_CALENDAR] ===
        PermissionsAndroid.RESULTS.GRANTED &&
      results[PermissionsAndroid.PERMISSIONS.WRITE_CALENDAR] ===
        PermissionsAndroid.RESULTS.GRANTED;
    if (granted) return true;
  } else {
    let status = await RNCalendarEvents.checkPermissions();
    if (status !== 'authorized') {
      status = await RNCalendarEvents.requestPermissions();
    }
    if (status === 'authorized') return true;
  }

  if (!silent) {
    Alert.alert(
      'Calendar access needed',
      'Allow calendar access in Settings to add SpeakWide sessions to your calendar.',
      [
        { text: 'Not now', style: 'cancel' },
        { text: 'Open Settings', onPress: () => Linking.openSettings() },
      ],
    );
  }
  return false;
};

/**
 * Adds a session to the device calendar once.
 *
 * - Asks for permission and points to Settings when it is denied/restricted.
 * - Remembers the created event id per session, so a second tap does not
 *   create a duplicate (re-creates it only if the user deleted the event).
 * - Picks a calendar that actually accepts writes (primary first).
 * - Uses UTC ISO timestamps, so the device shows the session in local time.
 */
export const syncSessionToDeviceCalendar = async (
  session: CalendarSessionInput,
  partyName?: string,
  options: { silent?: boolean } = {},
): Promise<CalendarSyncResult> => {
  const silent = !!options.silent;
  try {
    if (!session?._id || !session.start_date_time || !session.end_date_time) {
      return 'error';
    }

    const permitted = await ensureCalendarPermission(silent);
    if (!permitted) return 'denied';

    const existingId = await getSyncedCalendarEventId(session._id);
    if (existingId) {
      const existing = await RNCalendarEvents.findEventById(existingId);
      if (existing) {
        if (!silent) {
          Alert.alert(
            'Already synced',
            'This session is already in your calendar.',
          );
        }
        return 'already_synced';
      }
    }

    const calendars = await RNCalendarEvents.findCalendars();
    const writable = calendars.filter(c => c.allowsModifications);
    const calendar =
      writable.find(c => c.type === 'com.google' && c.isPrimary) ||
      writable.find(c => c.type === 'com.google') ||
      writable.find(c => c.isPrimary) ||
      writable[0];
    if (!calendar) {
      if (!silent) {
        Alert.alert(
          'No calendar available',
          'No writable calendar was found on this device.',
        );
      }
      return 'no_calendar';
    }

    const location = session.isOnSite
      ? session.location || ''
      : session.formatTitle || 'Online Session';

    const notes = [
      session.session_ref_number ? `Ref: ${session.session_ref_number}` : null,
      session.languages ? `Languages: ${session.languages}` : null,
      session.expertise ? `Session type: ${session.expertise}` : null,
      partyName ? `Client: ${partyName}` : null,
    ]
      .filter(Boolean)
      .join('\n');

    const eventId = await RNCalendarEvents.saveEvent(
      `SpeakWide Session ${session.session_ref_number || ''}`.trim(),
      {
        calendarId: calendar.id,
        startDate: moment.utc(session.start_date_time).toISOString(),
        endDate: moment.utc(session.end_date_time).toISOString(),
        location,
        notes,
        description: notes,
      },
    );

    if (!eventId) return 'error';
    await AsyncStorage.setItem(storageKey(session._id), String(eventId));
    return 'synced';
  } catch (error) {
    console.log('[calendarSync] error', error);
    if (!silent) {
      Alert.alert(
        'Sync failed',
        'Could not add this session to your calendar.',
      );
    }
    return 'error';
  }
};

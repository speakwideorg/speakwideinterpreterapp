// src/services/NotificationService.ts

import { Platform } from 'react-native';
import {
  getMessaging,
  onMessage,
  onNotificationOpenedApp,
  getInitialNotification,
  requestPermission as firebaseRequestPermission,
  getToken,
  onTokenRefresh,
  AuthorizationStatus,
} from '@react-native-firebase/messaging';
import { getApp } from '@react-native-firebase/app';
import notifee, {
  EventType,
  AndroidImportance,
  AndroidStyle,
  Notification as NotifeeNotification,
  TriggerType,
  TimestampTrigger,
} from '@notifee/react-native';
import { store } from '../../store/index';
import { setDeviceToken } from '@app/store/slice/auth.slice';
import { unreadCountRequest } from '@app/store/slice/Notification.slice';
import { navigate } from '@app/navigation/RootNaivgation';

type RemoteMessage = {
  data?: Record<string, any>;
  messageId?: string;
  from?: string;
};

type ExtractedData = {
  type?: string;
  title: string;
  body: string;
  session_id?: string;
  notification_id?: string;
  uid: string;
  image_url?: string;
};

let cachedChannelId: string | null = null;
let isInitialized = false;

let unsubscribeForeground: (() => void) | null = null;
let unsubscribeForegroundEvent: (() => void) | null = null;
let unsubscribeBackground: (() => void) | null = null;
let unsubscribeTokenRefresh: (() => void) | null = null;

/***********************
 * UNIFIED DATA PARSER
 ************************/
const extractNotificationData = (msg: RemoteMessage): ExtractedData => {
  if (!msg) {
    return {
      title: 'Notification',
      body: '',
      uid: `${Date.now()}`,
    };
  }

  // FIX: Use msg.data (not msg.data.data)
  const raw = msg.data || {};

  const uid = String(raw.uid || msg.messageId || Date.now());

  return {
    type: raw.type,
    title: raw.title || 'Notification',
    body: raw.body || '',
    session_id: raw.session_id,
    notification_id: raw._id || msg.messageId,
    uid,
    image_url: raw.image_url || raw.picture || raw.imageUrl,
  };
};

/***********************
 * PERMISSIONS (FIREBASE & NOTIFEE)
 ************************/
export const requestNotificationPermission = async (): Promise<boolean> => {
  try {
    const app = getApp();
    const messagingInstance = getMessaging(app);

    const authStatus =
      await firebaseRequestPermission(messagingInstance);

    const enabled =
      authStatus === AuthorizationStatus.AUTHORIZED ||
      authStatus === AuthorizationStatus.PROVISIONAL;

    if (Platform.OS === 'ios') {
      await notifee.requestPermission();
    }

    return enabled;
  } catch (error) {
    console.log('[Notification] Permission error:', error);
    return false;
  }
};

/***********************
 * GET FCM TOKEN
 ************************/
export const getFcmToken = async (): Promise<string | null> => {
  try {
    const app = getApp();
    const messagingInstance = getMessaging(app);

    const token = await getToken(messagingInstance);
    if (token) {
      console.log('====================================');
      console.log('🔥 [FCM DEVICE TOKEN] ===>', token);
      console.log('FCM TOKEN:', token);
      console.log('====================================');
      store.dispatch(setDeviceToken(token));
    }
    return token;
  } catch (error) {
    console.log('[Notification] Error getting FCM token:', error);
    return null;
  }
};

/***********************
 * NAVIGATION HANDLER
 ************************/
export const handleNotificationNavigation = (msg: any) => {
  const data = extractNotificationData(msg);
  if (!data?.type) {
    navigate('Notifications');
    return;
  }

  const _handleNavigate = (type: string) => {
    navigate('DrawerNavigation', {
      screen: 'Dashboard',
      params: {
        screen: 'SessionDetails',
        params: {
          details: {
            _id: data.session_id,
            title: data.title,
            description: data.body,
            notification_id: data.notification_id,
          },
          type: type,
          from: 'notificationList',
        },
      },
    });
  };

  switch (data.type) {
    case 'session_requested':
      _handleNavigate('RequestDetails');
      break;
    case 'session_updated':
      _handleNavigate('RequestDetails');
      break;
    case 'scheduled_session_updated':
      _handleNavigate('ScheduledDetails');
      break;
    case 'session_adjustment_resolved':
      _handleNavigate('CompletedDetails');
      break;
    case 'support_chat':
    case 'support_message':
      navigate('SupportChat');
      break;
    default:
      navigate('Notifications');
      break;
  }
};

/***********************
 * CLEAN LISTENERS
 ************************/
const cleanupListeners = () => {
  try {
    if (unsubscribeForeground) {
      unsubscribeForeground();
      unsubscribeForeground = null;
    }
    if (unsubscribeBackground) {
      unsubscribeBackground();
      unsubscribeBackground = null;
    }
    if (unsubscribeForegroundEvent) {
      unsubscribeForegroundEvent();
      unsubscribeForegroundEvent = null;
    }
    if (unsubscribeTokenRefresh) {
      unsubscribeTokenRefresh();
      unsubscribeTokenRefresh = null;
    }
  } catch (err) {
    console.warn('[Notification] cleanupListeners error', err);
  }
};

/***********************
 * BADGE MANAGEMENT (IOS & ANDROID)
 ************************/
export const updateBadgeCount = async (count: number): Promise<void> => {
  try {
    const validCount = Math.max(0, Number(count) || 0);
    await notifee.setBadgeCount(validCount);
    console.log('[NotificationService] App icon badge count updated to:', validCount);
  } catch (error) {
    console.log('[NotificationService] updateBadgeCount error:', error);
  }
};

export const getBadgeCount = async (): Promise<number> => {
  try {
    return await notifee.getBadgeCount();
  } catch (error) {
    console.log('[NotificationService] getBadgeCount error:', error);
    return 0;
  }
};

/***********************
 * MAIN FCM LISTENERS
 * RETURNS cleanup function
 ************************/
export const registerListenerWithFCM = (): (() => void) => {
  cleanupListeners();

  const app = getApp();
  const messagingInstance = getMessaging(app);

  // FOREGROUND MESSAGE
  unsubscribeForeground = onMessage(messagingInstance, async remoteMessage => {
    const data = extractNotificationData(remoteMessage);
    await displayNotification(data.title, data.body, data);
    console.log('[Notification] Received:', remoteMessage);

    // Refresh unread count & badge when foreground message arrives
    const token = store.getState()?.auth?.token;
    if (token) {
      store.dispatch(unreadCountRequest({}));
    } else {
      const badgeVal = remoteMessage?.data?.badge ?? remoteMessage?.data?.unread_count;
      if (badgeVal !== undefined && badgeVal !== null) {
        const badge = Number(badgeVal);
        if (!isNaN(badge)) {
          await updateBadgeCount(badge);
        }
      }
    }
  });

  // FOREGROUND PRESS (notifee)
  unsubscribeForegroundEvent = notifee.onForegroundEvent(({ type, detail }) => {
    if (type === EventType.PRESS && detail?.notification?.data) {
      const parsed = extractNotificationData({
        data: detail.notification.data,
      });
      handleNotificationNavigation({ data: parsed, from: 'notification' });
    }
  });

  // BACKGROUND APP OPEN (notification pressed)
  unsubscribeBackground = onNotificationOpenedApp(
    messagingInstance,
    remoteMessage => {
      const data = extractNotificationData(remoteMessage);
      handleNotificationNavigation({ data, from: 'notification' });
    },
  );

  // TOKEN REFRESH
  unsubscribeTokenRefresh = onTokenRefresh(messagingInstance, token => {
    console.log('====================================');
    console.log('🔥 [FCM TOKEN REFRESHED] ===>', token);
    console.log('FCM TOKEN:', token);
    console.log('====================================');
    if (token) {
      store.dispatch(setDeviceToken(token));
    }
  });

  // INITIAL NOTIFICATION (app killed → opened via notification)
  getInitialNotification(messagingInstance)
    .then(remoteMessage => {
      if (remoteMessage) {
        const data = extractNotificationData(remoteMessage);
        handleNotificationNavigation({ data });
      }
    })
    .catch(err => {
      console.warn('[Notification] getInitialNotification error', err);
    });

  // NOTE: the BACKGROUND/QUIT message handler must be registered at the app entry
  // point (index.js), outside the React tree — otherwise it won't run when the app
  // is killed. See handleBackgroundMessage below, registered in index.js.

  const cleanup = () => {
    cleanupListeners();
  };

  return cleanup;
};

/***********************
 * BACKGROUND / QUIT MESSAGE HANDLER
 * Registered from index.js via setBackgroundMessageHandler so it fires even when
 * the app is fully closed. Builds and shows the notification via notifee.
 ************************/
export const handleBackgroundMessage = async (
  remoteMessage: RemoteMessage,
): Promise<void> => {
  const data = extractNotificationData(remoteMessage);
  await displayNotification(data.title, data.body, data);
  const badgeVal = remoteMessage?.data?.badge ?? remoteMessage?.data?.unread_count;
  if (badgeVal !== undefined && badgeVal !== null) {
    const badge = Number(badgeVal);
    if (!isNaN(badge)) {
      await updateBadgeCount(badge);
    }
  }
};

/***********************
 * DISPLAY NOTIFICATION
 ************************/
const displayNotification = async (
  title: string,
  body: string,
  data: ExtractedData,
): Promise<void> => {
  try {
    if (!cachedChannelId && Platform.OS === 'android') {
      cachedChannelId = await notifee.createChannel({
        id: 'default',
        name: 'Default',
        importance: AndroidImportance.HIGH,
      });
    }

    await notifee.displayNotification({
      id: data.uid, // ensures unique string
      title,
      body,
      data,
      android: {
        channelId: cachedChannelId!,
        importance: AndroidImportance.HIGH,
        smallIcon: 'ic_launcher',
        style: data.image_url
          ? {
              type: AndroidStyle.BIGPICTURE,
              picture: data.image_url,
            }
          : undefined,
        pressAction: { id: 'default' },
      },
      ios: {
        foregroundPresentationOptions: {
          alert: true,
          badge: true,
          sound: true,
        },
      },
    } as NotifeeNotification);
  } catch (err) {
    console.log('[Notification] Display error:', err);
  }
};

/***********************
 * SCHEDULED SESSION REMINDERS
 ************************/
export const scheduleSessionReminders = async (session: {
  _id: string;
  start_date_time?: string;
  title?: string;
  client_name?: string;
  user_name?: string;
}): Promise<void> => {
  try {
    if (!session?.start_date_time) return;

    const startTime = new Date(session.start_date_time).getTime();
    const now = Date.now();

    if (isNaN(startTime)) return;

    if (!cachedChannelId && Platform.OS === 'android') {
      cachedChannelId = await notifee.createChannel({
        id: 'default',
        name: 'Default',
        importance: AndroidImportance.HIGH,
      });
    }

    const title = session.title || 'Upcoming Session Reminder';
    const otherParty = session.client_name || session.user_name;
    const nameText = otherParty ? ` with ${otherParty}` : '';

    // Schedule 15 minutes before
    const time15Ms = startTime - 15 * 60 * 1000;
    if (time15Ms > now) {
      const trigger15: TimestampTrigger = {
        type: TriggerType.TIMESTAMP,
        timestamp: time15Ms,
      };
      await notifee.createTriggerNotification(
        {
          id: `reminder-15-${session._id}`,
          title,
          body: `Your interpretation session${nameText} starts in 15 minutes. Please be ready!`,
          data: {
            type: 'scheduled_session_updated',
            session_id: session._id,
            uid: `reminder-15-${session._id}`,
          },
          android: {
            channelId: cachedChannelId!,
            importance: AndroidImportance.HIGH,
            pressAction: { id: 'default' },
          },
          ios: {
            foregroundPresentationOptions: {
              alert: true,
              badge: true,
              sound: true,
            },
          },
        },
        trigger15,
      );
    }

    // Schedule 5 minutes before
    const time5Ms = startTime - 5 * 60 * 1000;
    if (time5Ms > now) {
      const trigger5: TimestampTrigger = {
        type: TriggerType.TIMESTAMP,
        timestamp: time5Ms,
      };
      await notifee.createTriggerNotification(
        {
          id: `reminder-5-${session._id}`,
          title,
          body: `Your interpretation session${nameText} starts in 5 minutes! Tap to join.`,
          data: {
            type: 'scheduled_session_updated',
            session_id: session._id,
            uid: `reminder-5-${session._id}`,
          },
          android: {
            channelId: cachedChannelId!,
            importance: AndroidImportance.HIGH,
            pressAction: { id: 'default' },
          },
          ios: {
            foregroundPresentationOptions: {
              alert: true,
              badge: true,
              sound: true,
            },
          },
        },
        trigger5,
      );
    }
  } catch (err) {
    console.log('[NotificationService] scheduleSessionReminders error:', err);
  }
};

/***********************
 * SERVICE WRAPPER (PUBLIC API)
 ************************/
class NotificationService {
  private cleanupFn: (() => void) | null = null;

  async initialize(): Promise<void> {
    try {
      if (isInitialized) {
        if (!this.cleanupFn) {
          this.cleanupFn = registerListenerWithFCM();
        }
        return;
      }

      const permitted = await requestNotificationPermission();
      if (permitted) {
        await getFcmToken();
      }

      this.cleanupFn = registerListenerWithFCM();
      isInitialized = true;
    } catch (err) {
      console.warn('[NotificationService] initialize error', err);
    }
  }

  scheduleReminders(session: any): void {
    scheduleSessionReminders(session);
  }

  cleanup(): void {
    try {
      if (this.cleanupFn) {
        this.cleanupFn();
        this.cleanupFn = null;
      } else {
        cleanupListeners();
      }
    } catch (err) {
      console.warn('[NotificationService] cleanup error', err);
    } finally {
      isInitialized = false;
    }
  }

  updateBadgeCount(count: number): Promise<void> {
    return updateBadgeCount(count);
  }

  getBadgeCount(): Promise<number> {
    return getBadgeCount();
  }

  async reinitialize(): Promise<void> {
    this.cleanup();
    await this.initialize();
  }
}

export default new NotificationService();

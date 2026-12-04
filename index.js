// App ka sabse pehla code (expo-router se bhi pehle).
// Notification aane par Android app ko BACKGROUND me (bina screen) chalata hai. Us waqt
// _layout.tsx load nahi hota, isliye handler yahin register hona chahiye -- warna
// "No task registered for key ReactNativeFirebaseMessagingHeadlessTask" aata tha.
// SPEED: release app me console.log / info / debug band (live chat / gift me baar baar chalte the,
// JS thread par bekaar kaam). Debug (__DEV__) me sab pehle jaisa. console.error / warn chalu rehte hain.
if (!__DEV__) {
  const noop = () => {};
  console.log = noop;
  console.info = noop;
  console.debug = noop;
}
import { getApp } from '@react-native-firebase/app';
import { getMessaging, setBackgroundMessageHandler } from '@react-native-firebase/messaging';

setBackgroundMessageHandler(getMessaging(getApp()), async () => {});

import 'expo-router/entry';

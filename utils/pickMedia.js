// =====================================================================
// GALLERY KHOLNA (photo / video) — saari jagah isi se
//
// DIKKAT: Android 12 ya purane phone par naya "Photo Picker" Google Play services ka hissa
// download karke chalta hai -> kai phones me "Downloading updates to Google Play services..."
// par atak jaata tha, gallery khulti hi nahi thi (app dobara install karne se bhi nahi).
// FIX: Android 12 aur neeche -> purana seedha gallery (legacy), Play services ki zarurat nahi.
// Android 13+ me photo picker phone me hi hota hai -> wahi (tez, permission nahi maangta).
// =====================================================================
import { Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';

export function launchImageLibraryAsync(options = {}) {
  const oldAndroid = Platform.OS === 'android' && Number(Platform.Version) < 33;
  return ImagePicker.launchImageLibraryAsync(oldAndroid ? { ...options, legacy: true } : options);
}

export default launchImageLibraryAsync;

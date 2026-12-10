// ======================================================================
// AppBottomNav - poori app ka ek hi niche wala (negative) nav bar
// Home / Explore / Profile / Messages sab isi ko use karte hain.
// Design badalna ho to sirf is file me badlo => sab page me badal jayega.
//
// Use:  <AppBottomNav />
// Home me seek bar upar chahiye:  <AppBottomNav onLayout={...}><VideoSeekBar /></AppBottomNav>
// ======================================================================
import React, { memo } from 'react';
import { Platform, StyleSheet, Text, TouchableOpacity, View, type LayoutChangeEvent } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { getAuth } from '@react-native-firebase/auth';
import { useRouter } from '../utils/safeRouter';
import { usePathname } from 'expo-router';
// @ts-ignore (JS file)
import { requireLogin } from '../utils/requireLogin';
import { useInboxBadge } from '../utils/messages/useInboxBadge';

// Nav bar niche se kitna upar rahe (system bar ke upar).
// Bar system bar ke andar jaye to number BADHAO, zyada upar lage to KAM karo.
const BOTTOM_GAP = Platform.OS === 'ios' ? 40 : 37;

type Props = {
  onLayout?: (e: LayoutChangeEvent) => void;
  children?: React.ReactNode; // nav ke theek upar kuch dikhana ho (jaise seek bar)
};

// Ye pages ek hi (tabs) ke andar hain -> inke beech jaana = sirf tab badalna (screen dobara nahi banti)
const TAB_PATHS = new Set(['/', '/profile', '/explore', '/messages', '/allvideo', '/follow', '/discover']);

const AppBottomNav = memo(function AppBottomNav({ onLayout, children }: Props) {
  const router = useRouter();
  const pathname = usePathname();

  // TURANT (TikTok jaisa): All Live / User Profile jaise upar wale page se Home dabaya to pehle
  // router.replace('/') NAYA poora Home bana deta tha (feed dobara load -> 6-10 sec kaala screen,
  // aur purana Home bhi memory me pada rehta tha). Ab upar ke pages band karke PEHLE se bane
  // Home par wapas -> feed wahi, video wahi, turant.
  const goTab = (href: string) => {
    try {
      if (!TAB_PATHS.has(pathname) && (router as any).canDismiss && (router as any).canDismiss()) {
        (router as any).dismissAll();
        setTimeout(() => { try { router.navigate(href as any); } catch (e) {} }, 0);
        return;
      }
      if (TAB_PATHS.has(pathname)) { router.navigate(href as any); return; }
    } catch (e) {}
    router.replace(href as any);
  };
  const inboxCount = useInboxBadge();

  const goProfile = () => {
    if (!getAuth().currentUser) {
      router.push('/login' as any);
      return;
    }
    goTab('/profile');
  };

  return (
    <View
      style={[styles.bottomSection, { paddingBottom: BOTTOM_GAP }]}
      onLayout={onLayout}
    >
      {children}

      <View style={styles.bottomNav}>
        {/* HOME */}
        <TouchableOpacity style={styles.navItem} onPress={() => goTab('/')}>
          <Ionicons name="home-outline" size={26} color="#fff" />
        </TouchableOpacity>

        {/* SEARCH */}
        <TouchableOpacity style={styles.navItem} onPress={() => { if (requireLogin(router)) goTab('/explore'); }}>
          <Ionicons name="search" size={28} color="#fff" />
        </TouchableOpacity>

        {/* PLUS */}
        <TouchableOpacity style={styles.navItem} onPress={() => { if (requireLogin(router)) router.push('/camera' as any); }}>
          <View style={styles.plusBtn}>
            <Text style={styles.plusText}>+</Text>
          </View>
        </TouchableOpacity>

        {/* MESSAGES */}
        <TouchableOpacity style={styles.navItem} onPress={() => { if (requireLogin(router)) goTab('/messages'); }}>
          <View>
            <Ionicons name="mail-outline" size={26} color="#fff" />
            {inboxCount > 0 && (
              <View style={styles.badge}>
                <Text style={styles.badgeText}>{inboxCount > 99 ? '99+' : inboxCount}</Text>
              </View>
            )}
          </View>
        </TouchableOpacity>

        {/* PROFILE */}
        <TouchableOpacity style={styles.navItem} onPress={goProfile}>
          <Ionicons name="person-outline" size={26} color="#fff" />
        </TouchableOpacity>
      </View>
    </View>
  );
});

export default AppBottomNav;

const styles = StyleSheet.create({
  bottomSection: {
    position: 'absolute',
    bottom: 0,
    width: '100%',
    backgroundColor: '#000',
    zIndex: 99,
  },
  bottomNav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    height: 56,
  },
  navItem: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  plusBtn: {
    width: 48,
    height: 34,
    borderRadius: 14,
    backgroundColor: '#FFD400',
    justifyContent: 'center',
    alignItems: 'center',
  },
  badge: {
    position: 'absolute',
    top: -6,
    right: -10,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: '#ff2d55',
    justifyContent: 'center',
    alignItems: 'center',
  },
  badgeText: { color: '#fff', fontSize: 10, fontWeight: 'bold' },
  plusText: { fontSize: 28, fontWeight: 'bold', color: '#000', marginTop: -4 },
});

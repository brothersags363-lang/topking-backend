// Messages screen - ab sirf "jodne wala" page hai. Asli kaam in files me:
//   components/messages/*   -> UI (rows, tabs, popups)
//   utils/messages/*        -> Firestore hooks (friends, rooms, notifications)
import { useRouter } from '../../utils/safeRouter';
import { doc, getDoc, getFirestore } from '@react-native-firebase/firestore';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StatusBar, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import AppBottomNav from '../../components/AppBottomNav';
import ChatRoomTab from '../../components/messages/ChatRoomTab';
import { INFO_CONTENT, MessageRow, NOTIF_ROWS, STATIC_ROWS } from '../../components/messages/data';
import InfoModal from '../../components/messages/InfoModal';
import MessagesHeader from '../../components/messages/MessagesHeader';
import MessageTab from '../../components/messages/MessageTab';
import NotifModal from '../../components/messages/NotifModal';
import { BG } from '../../components/messages/theme';
import useTabBack from '../../utils/useTabBack';
import { markInboxSeen } from '../../utils/messages/useInboxBadge';
import { useFocusEffect } from 'expo-router';
import { useAuthUid } from '../../utils/messages/useAuthUid';
import { useFriends } from '../../utils/messages/useFriends';
import { useLiveProfiles } from '../../utils/messages/useLiveProfiles';
import { useNotifications } from '../../utils/messages/useNotifications';
import { useAdminInbox } from '../../utils/messages/useAdminInbox';

// ---- helpers: friend / notification se uid nikalna ----
const friendId = (f: any): string | undefined => f?.uid || f?.userId || f?.friendId || f?.id;
const senderId = (n: any): string | undefined => n?.senderId || n?.fromUid || n?.fromId;

export default function MessagesPage() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const uid = useAuthUid();

  // Mobile back (Message + ChatRoom dono tab): app band nahi hogi, For You (Home) khulega.
  // Popups (Notif/Info) apna back khud sambhalte hain.
  useTabBack();

  // Messages khulte hi (aur jab tak khula hai, naya aaye tab bhi) bottom icon ka count 0
  const { adminRows, reloadSeen } = useAdminInbox(uid);

  useFocusEffect(
    useCallback(() => {
      markInboxSeen();
      reloadSeen(); // Announcements screen se wapas aane par unread count turant update
      return () => markInboxSeen();
    }, [reloadSeen])
  );

  const [tab, setTab] = useState<'chatroom' | 'message'>('chatroom');
  const [staticRows, setStaticRows] = useState<MessageRow[]>(STATIC_ROWS);
  const [modalVisible, setModalVisible] = useState(false);
  const [infoId, setInfoId] = useState<string | null>(null);
  const [selectedType, setSelectedType] = useState('follow');

  const { notifications, notifRows, unreadByType, markTypeRead, refreshCounts } = useNotifications(uid);
  const { friends: rawFriends, loadingMore, loadMore } = useFriends(uid);

  // ---- LIVE dp + name (sabke liye) ----
  const notifList: any[] = useMemo(
    () => (Array.isArray(notifications) ? (notifications as any[]) : []),
    [notifications]
  );

  const allIds = useMemo(
    () =>
      [...rawFriends.map((f: any) => friendId(f)), ...notifList.map((n) => senderId(n))].filter(
        Boolean
      ) as string[],
    [rawFriends, notifList]
  );

  const live = useLiveProfiles(allIds);

  const applyLive = useCallback(
    (item: any, id?: string) => {
      const p = id ? live[id] : undefined;
      if (!p) return item;
      return {
        ...item,
        ...(p.name ? { name: p.name, displayName: p.name, senderName: p.name } : {}),
        ...(p.username ? { username: p.username } : {}),
        ...(p.profileImg
          ? {
              profileImg: p.profileImg,
              photo: p.profileImg,
              photoURL: p.profileImg,
              avatar: p.profileImg,
              profile: p.profileImg,
              senderPhoto: p.profileImg,
              senderImg: p.profileImg,
              senderProfileImg: p.profileImg,
            }
          : {}),
      };
    },
    [live]
  );

  const friends = useMemo(
    () => rawFriends.map((f: any) => applyLive(f, friendId(f))),
    [rawFriends, applyLive]
  );

  const liveNotifications = useMemo(
    () =>
      Array.isArray(notifications) ? notifList.map((n) => applyLive(n, senderId(n))) : notifications,
    [notifications, notifList, applyLive]
  );

  const rows = useMemo(() => [...adminRows, ...notifRows, ...staticRows], [adminRows, notifRows, staticRows]);

  const totalUnread = useMemo(
    () =>
      rows.reduce((sum, r) => sum + r.unread, 0) +
      friends.reduce((sum: number, f: any) => sum + (Number(f.unreadCount) > 0 ? Number(f.unreadCount) : 0), 0),
    [rows, friends]
  );

  useEffect(() => {
    markInboxSeen();
  }, [totalUnread]);

  // Comments / Likes page se wapas aaye -> count taaza (wahan sab "padha" ho chuka)
  useFocusEffect(
    useCallback(() => {
      refreshCounts();
    }, [refreshCounts])
  );

  // ---- popup open/close ----
  const openNotifType = useCallback(
    (type: string) => {
      setSelectedType(type);
      setModalVisible(true);
      markTypeRead(type).catch(() => {});
    },
    [markTypeRead]
  );

  const selectNotifType = useCallback(
    (type: string) => {
      setSelectedType(type);
      markTypeRead(type).catch(() => {});
    },
    [markTypeRead]
  );

  const closeNotif = useCallback(() => setModalVisible(false), []);
  const closeInfo = useCallback(() => setInfoId(null), []);

  const openRow = useCallback(
    (item: MessageRow) => {
      const cfg = NOTIF_ROWS.find((c) => c.id === item.id);
      if (cfg) {
        // ALAG PAGE (Tiki jaisa): Comments / Likes / Followers. Click karte hi count 0.
        markTypeRead(cfg.notifType).catch(() => {});
        router.push({ pathname: '/activity', params: { type: cfg.notifType } } as any);
        return;
      }
      setStaticRows((prev) => prev.map((r) => (r.id === item.id ? { ...r, unread: 0 } : r)));
      if (INFO_CONTENT[item.id]) {
        setInfoId(item.id);
        return;
      }
      router.push(item.route as any);
    },
    [router, openNotifType, markTypeRead]
  );

  // ---- popup ke andar ke actions ----
  const notifOpenHome = useCallback(
    (videoId: string) => {
      setModalVisible(false);
      router.push({ pathname: '/', params: { videoId } } as any);
    },
    [router]
  );

  const notifOpenProfile = useCallback(
    (sid: string) => {
      setModalVisible(false);
      router.push({ pathname: '/userProfile', params: { userId: sid } } as any);
    },
    [router]
  );

  const notifOpenVideo = useCallback(
    async (videoId: string) => {
      if (!videoId) return;
      try {
        const snap = await getDoc(doc(getFirestore(), 'all_videos', videoId));
        if (!snap.exists()) return;
        const videoData = { id: snap.id, ...snap.data() };
        setModalVisible(false);
        setTimeout(() => {
          router.push({
            pathname: '/videoedite',
            params: { videos: JSON.stringify([videoData]), index: '0', userId: uid || '' },
          } as any);
        }, 300);
      } catch (e) {
        __DEV__ && console.log('OPEN VIDEO ERROR =', e);
      }
    },
    [router, uid]
  );

  // "+" dabane par camera khulega
  const addMessage = useCallback(() => router.push('/camera' as any), [router]);

  return (
    <View style={[s.container, { paddingTop: insets.top }]}>
      <StatusBar backgroundColor={BG} barStyle="light-content" />

      <MessagesHeader tab={tab} totalUnread={totalUnread} onChangeTab={setTab} onAdd={addMessage} />

      {tab === 'chatroom' ? (
        <ChatRoomTab />
      ) : (
        <MessageTab
          rows={rows}
          friends={friends}
          loadingMore={loadingMore}
          onLoadMore={loadMore}
          onOpenRow={openRow}
        />
      )}

      <AppBottomNav />

      <InfoModal infoId={infoId} onClose={closeInfo} />

      <NotifModal
        visible={modalVisible}
        selectedType={selectedType}
        notifications={liveNotifications}
        unreadByType={unreadByType}
        onClose={closeNotif}
        onSelectType={selectNotifType}
        onOpenHome={notifOpenHome}
        onOpenProfile={notifOpenProfile}
        onOpenVideo={notifOpenVideo}
      />
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: BG },
});

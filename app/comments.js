import { notifyComment } from '../utils/activityNotify';
import { blockIfProfane, blockIfLiveText } from '../utils/guardText';
import React, { useState, useEffect, useCallback, memo } from 'react';
import {
  View, Text, StyleSheet, FlatList, TextInput, 
  TouchableOpacity, KeyboardAvoidingView, Platform, 
  ActivityIndicator, Keyboard
} from 'react-native';
import Image from '../components/FastImage'; // MEMORY/CRASH FIX: expo-image (downsample + cache) instead of RN Image
import { useLocalSearchParams } from 'expo-router';
import { useRouter } from '../utils/safeRouter';
import { Ionicons } from '@expo/vector-icons';

// FIREBASE IMPORTS
import { db, auth } from './firebaseConfig'; 
import { 
  collection, addDoc, query, orderBy, 
  onSnapshot, serverTimestamp, doc, updateDoc, increment, getDoc, limit 
} from '@react-native-firebase/firestore';
import { onAuthStateChanged } from '@react-native-firebase/auth';
import UserTick from '../components/UserTick';
import { AvatarFrame } from '../components/FramedAvatar';

// PERF FIX: pehle renderComment component ke andar tha, isliye har render
// (jaise TextInput me type karte waqt) par naya function ban raha tha aur
// FlatList ki saari rows re-render ho rahi thi. Ab bahar memo() ke saath
// hai, sirf apne item ke change hone par re-render hoga -> zyada smooth.
const CommentRow = memo(function CommentRow({ item }) {
  return (
    <View style={styles.commentCard}>
      <View style={{ width: 38, height: 38, marginRight: 0 }}>
        <Image source={{ uri: item.profilePic }} style={styles.avatar} />
        <AvatarFrame uid={item.userId} size={38} animated={false} />
      </View>
      <View style={styles.commentContent}>
        <View style={styles.commentHeader}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start' }}>
            <Text style={styles.usernameText}>{item.username}</Text>
            <UserTick uid={item.userId} verified={!!item.verified} verifiedColor={item.verifiedColor} faceVerified={item.faceVerified} size={14} />
          </View>
          <Text style={styles.timeText}>just now</Text>
        </View>
        <Text style={styles.commentBody}>{item.text}</Text>
      </View>
    </View>
  );
});

export default function CommentsScreen() {
  const router = useRouter();
  const { videoId } = useLocalSearchParams();
  
  const [commentText, setCommentText] = useState('');
  const [comments, setComments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [currentUserData, setCurrentUserData] = useState({
    name: 'User',
    photo: 'https://cdn-icons-png.flaticon.com/512/3135/3135715.png' 
  });

  // 1. User Data Fetch
  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, async (user) => {
      if (user) {
        try {
          const userRef = doc(db, 'users', user.uid);
          const userSnap = await getDoc(userRef);
          if (userSnap.exists()) {
            const data = userSnap.data();
            setCurrentUserData({
              name: data.username || data.name || 'User',
              photo: data.profileImg || 'https://cdn-icons-png.flaticon.com/512/3135/3135715.png'
            });
          }
        } catch (e) { console.log(e); }
      }
    });
    return () => unsubscribeAuth();
  }, []);

  // 2. Comments Load
  useEffect(() => {
    if (!videoId) return;
    const q = query(collection(db, 'all_videos', videoId, 'comments'), orderBy('createdAt', 'desc'), limit(100));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const docs = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setComments(docs);
      setLoading(false);
    });
    return () => unsubscribe();
  }, [videoId]);

  // 3. Post Comment
  const postComment = useCallback(async () => {
    const user = auth.currentUser;
    if (!user || !commentText.trim()) return;
    if (blockIfLiveText(commentText)) return;
    const textToSend = commentText;
    setCommentText(''); 
    Keyboard.dismiss();
    try {
      const cRef = await addDoc(collection(db, 'all_videos', videoId, 'comments'), {
        text: textToSend,
        userId: user.uid, 
        username: currentUserData.name,
        profilePic: currentUserData.photo, 
        createdAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'all_videos', videoId), { commentsCount: increment(1) });
      notifyComment({ videoId, commentId: cRef.id, text: textToSend, me: { uid: user.uid, name: currentUserData.name, photo: currentUserData.photo } });
    } catch (error) { console.error(error); }
  }, [commentText, videoId, currentUserData]);

  // ==========================================
  // 4. INSTA-STYLE BACK LOGIC (THE FIX)
  // ==========================================
  const handleBackNavigation = () => {
    if (router.canGoBack()) {
      router.back(); // Yeh user ko wapas usi video par le jayega jahan se wo aaya tha
    } else {
      router.replace('/'); // Safety: Agar koi history nahi hai toh home par bhej do
    }
  };

  // useCallback: FlatList ko stable renderItem reference milta hai,
  // isse rows unnecessarily re-mount/re-render nahi hoti.
  const renderComment = useCallback(({ item }) => <CommentRow item={item} />, []);
  const keyExtractor = useCallback((item) => item.id, []);

  return (
    <View style={styles.container}>
      <View style={styles.commentSheet}></View>
      {/* HEADER */}
      <View style={styles.topHeader}>
        <TouchableOpacity style={styles.backBtn} onPress={handleBackNavigation}>
          <Ionicons name="chevron-down" size={32} color="white" />
        </TouchableOpacity>
        <Text style={styles.title}>Comments</Text>
        <View style={{ width: 45 }} />
      </View>

      {/* LIST */}
      {loading ? (
        <ActivityIndicator size="large" color="#FFD700" style={{ marginTop: 50 }} />
      ) : (
        <FlatList initialNumToRender={8} maxToRenderPerBatch={8} windowSize={7}
          data={comments}
          renderItem={renderComment}
          keyExtractor={keyExtractor}
          contentContainerStyle={{ paddingBottom: 120, paddingHorizontal: 15 }}
          showsVerticalScrollIndicator={false}
          // PERF: kam initial items render karo, batch me render karo,
          // aur off-screen rows ko memory se hata do -> zyada smooth scroll.
          initialNumToRender={12}
          maxToRenderPerBatch={10}
          windowSize={7}
          removeClippedSubviews={false}
        />
      )}

      {/* INPUT */}
      <KeyboardAvoidingView 
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'} 
        style={styles.inputWrapper}
      >
        <View style={styles.inputContainer}>
          <Image source={{ uri: currentUserData.photo }} style={styles.mySmallPhoto} />
          <TextInput
            style={styles.input}
            placeholder={`Comment as ${currentUserData.name}...`}
            placeholderTextColor="#888"
            value={commentText}
            onChangeText={setCommentText}
            multiline
          />
          <TouchableOpacity onPress={postComment} disabled={!commentText.trim()}>
            <Text style={[styles.postText, { opacity: commentText.trim() ? 1 : 0.4 }]}>Post</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
container: {
  flex: 1,
  backgroundColor: '#000'

},

commentSheet: {
  height: "60%",
  backgroundColor: "#000",
  borderTopLeftRadius: 25,
  borderTopRightRadius: 25,

},
  topHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 50, paddingBottom: 15, borderBottomWidth: 0.3, borderBottomColor: '#222' },
  backBtn: { marginLeft: 15 },
  title: { color: 'white', fontSize: 16, fontWeight: 'bold' },
  commentCard: { flexDirection: 'row', marginTop: 20 },
  avatar: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#333' },
  commentContent: { flex: 1, marginLeft: 16 },
  commentHeader: { flexDirection: 'row', alignItems: 'center' },
  usernameText: { color: 'white', fontSize: 13, fontWeight: 'bold' },
  timeText: { color: '#666', fontSize: 11, marginLeft: 8 },
  commentBody: { color: '#eee', fontSize: 14, marginTop: 3 },
  inputWrapper: { position: 'absolute', bottom: Platform.OS === 'ios' ? 40 : 10, width: '100%', backgroundColor: '#000', paddingVertical: 10 },
  inputContainer: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#121212', marginHorizontal: 10, borderRadius: 25, paddingHorizontal: 12, paddingVertical: 8, borderWidth: 0.5, borderColor: '#333' },
  mySmallPhoto: { width: 34, height: 34, borderRadius: 17, borderWidth: 1, borderColor: '#FFD700' },
  input: { flex: 1, color: 'white', paddingHorizontal: 12, fontSize: 14 },
  postText: { color: '#0095f6', fontWeight: 'bold', fontSize: 15, paddingRight: 5 }
});
import PERF from '../../utils/devicePerf';
import { pickVideoUri, fixCdn } from '../../utils/videoSource';
import React, { memo, useCallback, useMemo, useRef } from 'react';
import { View, Text, TouchableOpacity, FlatList, Image, Animated } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import FastImage from '../FastImage';
import { Ionicons } from '@expo/vector-icons';
import { useLiveHost } from '../liveHosts';
import UserTick, { isFaceVerified } from '../UserTick';
import { AvatarFrame } from '../FramedAvatar';
import { AVATAR_FALLBACK, formatCount, height, width } from './feedShared';
import { FeedVideo } from './FeedVideo';
import { LikeButton, HeartPopup } from './LikeButton';
import { FollowPill, ProfilePlus } from './FollowButtons';
import { styles } from './feedStyles';

// ======================================================
// VideoItem — memoized single feed row
// ======================================================
// FIX (biggest perf change): pehle ye poora JSX seedha renderItem
// ke andar tha, aur renderItem ek useCallback tha jiski dependency
// list me activeVideo/currentIndex/pausedVideoId/localLikes/
// followingUsers/starAnimationVideoId the -- yani scroll ke har
// step par, ya kahin bhi like/follow hone par, renderItem ki
// identity badal jaati thi. Isse FlatList currently-mounted SAARE
// cells ko re-render kar deta tha, sirf jo actually change hua wo
// nahi.
//
// Ab actual row JSX ek alag React.memo() component me hai. renderItem
// ab sirf is item ke liye zaroori props compute karke <VideoItem/>
// return karta hai. React.memo apne aap shallow-compare karke sirf
// UN cells ko re-render karega jinke props sach me badle hain --
// baaki sab as-is rahenge. Isse scroll aur like/follow tap dono
// kaafi zyada smooth feel honge.
export const VideoItem = memo(function VideoItem({
  itemHeight,
  fullHeight,
  item,
  index,
  shouldRenderVideo,
  nearVideo,
  isVideoActive,
  isCurrent,
  isPaused,
  showHeart,
  heartTick,
  showStar,
  starCount,
  isLiked,
  followState,
  rotateAnim,
  textAnim,
  starScale,
  starOpacity,
  starRotate,
  starJump,
  starTilt,
  onItemPress,
  onLike,
  onFollow,
  onOpenComments,
  onOpenShare,
  onOpenStar,
  onOpenProfile,
  onOpenMusic,
  onOpenLive,
}) {
  // Is video ka creator abhi live hai? (shared single listener)
  const hostLive = useLiveHost(item.userId);

  // SMOOTH: interpolate har render par naya native node banata tha -> ek baar banao
  const discRotate = useMemo(
    () => rotateAnim.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] }),
    [rotateAnim]
  );

  // SOURCE: jab tak video SAAMNE nahi aayi, har render par dobara chuno (beech me shuru ke 3 sec tayyar
  // ho gaye to saamne aate hi wahi tayyar mp4 = turant). Saamne aate hi link PAKKA (chalti video ka
  // link kabhi nahi badalta -> beech me dobara load / atakna nahi).
  const srcRef = useRef<{ id: string; uri: any; lock: boolean } | null>(null);
  if (!shouldRenderVideo) srcRef.current = null;
  else if (!srcRef.current || srcRef.current.id !== item.id || !srcRef.current.lock) {
    srcRef.current = { id: item.id, uri: pickVideoUri(item, PERF.quality(), false, { cellular: PERF.cellular() }), lock: false };
  }
  if (srcRef.current) srcRef.current.lock = !!isCurrent;
  const videoUri = srcRef.current ? srcRef.current.uri : undefined;

  // HAR MOBILE ME SAME: icons / naam video ke NEECHE wale kinare se naape jaate hain.
  // Pehle screen ke neeche se fixed 110 the -> jis phone ka nav bar ooncha (3-button / bada inset)
  // wahan like / comment / share nav bar ke andar ghus jaate the.
  const navOff = Math.max(0, (fullHeight || itemHeight) - itemHeight);
  const iconK = Math.min(1, Math.max(0.72, (itemHeight - 112) / 410));

  return (
    <TouchableOpacity
      activeOpacity={1}
      style={{ width, height: itemHeight, backgroundColor: '#000' }}
      onPress={(e: any) => onItemPress(item.id, e?.nativeEvent)}
    >

      {shouldRenderVideo ? (
        <FeedVideo
          uri={videoUri}
          // HLS / cache wala source fail ho to seedha mp4 (backup)
          fallbackUri={fixCdn(item.videoUrl480 || item.videoUrl || item.video)}
          active={isVideoActive}
          near={nearVideo}
          videoId={item.id}
          isCurrent={isCurrent}
          thumbnail={item.thumbnail}
        />
      ) : item.thumbnail ? (
        <ExpoImage source={fixCdn(item.thumbnail)} style={{ width, height: itemHeight, backgroundColor: "#000" }} contentFit="cover" cachePolicy="memory-disk" priority="high" transition={0} />
      ) : (
        <View
          style={{
            width,
            height: itemHeight,
            backgroundColor: "#000"
          }}
        />
      )}

      {/* OVERLAY LAYER: poori screen ki height (fullHeight) ka, upar se aligned.
          Isse caption / icons / heart bilkul pehle wali jagah par rehte hain,
          chahe video ab nav bar ke upar tak hi ho. */}
      <View
        pointerEvents="box-none"
        style={{ position: 'absolute', top: 0, left: 0, width, height: fullHeight }}
      >
      {/* Double-tap dil ab tap ki jagah par (components/TapHearts, feed screen ke upar) */}

      {/* PAUSE INDICATOR: tap se video ruke to beech me play icon (taaki pata chale video band hai) */}
      {isPaused && (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width,
            height: itemHeight,
            justifyContent: 'center',
            alignItems: 'center',
          }}
        >
          <View
            style={{
              width: 66,
              height: 66,
              borderRadius: 33,
              backgroundColor: 'rgba(0,0,0,0.55)',
              justifyContent: 'center',
              alignItems: 'center',
            }}
          >
            <Ionicons name="play" size={34} color="#ffffff" style={{ marginLeft: 4 }} />
          </View>
        </View>
      )}

      {showStar && (
        <View
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            justifyContent: "center",
            alignItems: "center",
            zIndex: 99999,
            elevation: 99999,
          }}
          pointerEvents="none"
        >
          {/* Background transparent -- sirf star + uske upar count */}
          <Animated.View
            style={{
              width: 150,
              height: 150,
              justifyContent: "center",
              alignItems: "center",
              opacity: starOpacity,
              transform: [{ scale: starScale }],
            }}
          >
            <Image
              source={require("../../assets/star-logo.webp")}
              style={{ width: 150, height: 150, resizeMode: "contain" }}
            />

            {/* Chamak (shine): star ke upar safed flash, starRotate yahan shine value hai */}
            <Animated.Image
              source={require("../../assets/star-logo.webp")}
              style={{
                position: "absolute",
                width: 150,
                height: 150,
                resizeMode: "contain",
                tintColor: "#ffffff",
                opacity: starRotate.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0, 0.65],
                }),
              }}
            />

            {/* Star ke upar count: 1 / 3 / 10 */}
            <Text
              style={{
                position: "absolute",
                fontSize: 44,
                fontWeight: "900",
                color: "#ffffff",
                textShadowColor: "rgba(0,0,0,0.55)",
                textShadowOffset: { width: 0, height: 2 },
                textShadowRadius: 6,
              }}
            >
              {starCount}
            </Text>
          </Animated.View>
        </View>
      )}

      <View style={styles.overlay} />
      <View style={[styles.bottomLeft, { bottom: navOff + 15 }]}>

        <View style={styles.userRow}>
          {/* USERNAME tap -> profile (live chal raha ho tab bhi) */}
          <TouchableOpacity
            activeOpacity={0.7}
            onPress={() => onOpenProfile(item.userId)}
            hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
            style={{ flexShrink: 1 }}
          >
            <Text style={styles.userName} numberOfLines={1}>
              {item.username || "@user"}
            </Text>
          </TouchableOpacity>

          <UserTick uid={item.userId} verified={item.verified} verifiedColor={item.verifiedColor} faceVerified={isFaceVerified(item)} size={17} />

          <FollowPill userId={item.userId} followState={followState} onFollow={onFollow} />
        </View>

        <Text style={styles.caption} numberOfLines={1} ellipsizeMode="tail">{item.caption}</Text>

        <TouchableOpacity
          style={styles.musicRow}
          activeOpacity={0.8}
          onPress={() => onOpenMusic(item)}
        >
          <Animated.View
            style={[
              styles.musicDiscOuter,
              {
                transform: [{ rotate: discRotate }],
              },
            ]}
          >
            <View style={styles.vinylDisc}>
              <FastImage uri={item.profile} uid={item.userId} fallback={AVATAR_FALLBACK} style={[styles.musicCenterImage, { backgroundColor: "#2a2a2a" }]} contentFit="cover" priority="high" transition={0} />
              <View style={styles.musicDot} />
            </View>
          </Animated.View>

          <View style={styles.musicTextContainer}>
            <Animated.Text
              style={[
                styles.musicText,
                {
                  transform: [
                    { translateX: textAnim }
                  ]
                }
              ]}
              numberOfLines={1}
            >
              🎵 Music • {item.username} • Original Audio
            </Animated.Text>
          </View>
        </TouchableOpacity>

      </View>

      <View
        style={[
          styles.rightIcons,
          { bottom: navOff + 6 },
          // Chhoti screen: poora column thoda chhota (upar For You tab se na takraye), neeche se chipka
          iconK < 1 && { transform: [{ scale: iconK }], transformOrigin: 'right bottom' },
        ]}
      >

        <View style={[styles.iconBox, { marginBottom: 20 }]}>
          {/* DP tap: live chal raha ho -> seedha uske live me, warna profile */}
          <TouchableOpacity
            onPress={() => (hostLive && onOpenLive ? onOpenLive(hostLive) : onOpenProfile(item.userId))}
          >
            {/* FastImage: DP toote (purani file mit gayi) to us user ki TAAZA DP khud le aata hai (pehle kaala dabba) */}
            <FastImage uri={item.profile} uid={item.userId} fallback={AVATAR_FALLBACK} style={[styles.profileImage, { backgroundColor: "#2a2a2a" }, hostLive && styles.profileImageLive]} contentFit="cover" priority="high" transition={0} />
            {/* FRAME: video banane wale ka frame (level / agency / admin / user ki choice) */}
            <AvatarFrame uid={item.userId} size={50} animated={false} />
            {hostLive && (
              <View style={styles.liveTagFeed} pointerEvents="none">
                <Text style={styles.liveTagFeedText}>{hostLive.type === 'video' ? 'LIVE' : 'CHAT'}</Text>
              </View>
            )}
          </TouchableOpacity>

          <ProfilePlus userId={item.userId} followState={followState} onFollow={onFollow} />

        </View>

        <LikeButton
          liked={isLiked}
          count={item.likes}
          videoId={item.id}
          onLike={onLike}
        />

        <TouchableOpacity
          style={styles.iconBox}
          onPress={() => onOpenComments(item)}
        >
          <Ionicons name="chatbubble-ellipses" size={40} color="#ffffff" style={styles.iconShadow} />
          <Text style={styles.iconText}>{formatCount(item.commentsCount)}</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.iconBox}
          onPress={() => onOpenShare(item)}
        >
          <Ionicons name="arrow-redo" size={42} color="#ffffff" style={styles.iconShadow} />
          <Text style={styles.iconText}>{formatCount(item.shares)}</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.iconBox}
          onPress={() => onOpenStar(item.id)}
        >
          <Image
            source={require('../../assets/star-logo.webp')}
            style={styles.starImage}
          />
          <Text style={styles.starUpText}>StarUp</Text>
        </TouchableOpacity>
      </View>
      </View>
    </TouchableOpacity>
  );
});



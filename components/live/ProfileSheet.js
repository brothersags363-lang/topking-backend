// ProfileSheet - sab live rooms ka SAME profile popup (bottom sheet)
// avatar, naam, Followers/Following/Likes, Level card, FAMILY card (agar family me ho), Profile + Follow
// Use: LiveRoom, LivePrivate, MultiGuestRoom, videolive
import React, { useEffect, useState } from "react";
import { View, Text, TouchableOpacity, Modal, StyleSheet } from "react-native";
import { Image as ExpoImage } from "expo-image";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Image from "../FastImage"; // SPEED: cached image
import { useRouter } from "../../utils/safeRouter";
import { Ionicons } from "@expo/vector-icons";
import { doc, getDoc } from "firebase/firestore";
import UserTick from "../UserTick";
import { fmtPoints } from "../../utils/familyUtils";

// children (fragments ke andar bhi) ko flat list banao
const flatten = (nodes) => {
  const out = [];
  React.Children.forEach(nodes, (c) => {
    if (!c) return;
    if (c.type === React.Fragment) out.push(...flatten(c.props.children));
    else out.push(c);
  });
  return out;
};

const AVATAR = "https://avatar.iran.liara.run/public/65";
const PC_AVA = 104;

// 3300 -> 3.3K, 2290000 -> 2.29M (video live jaisa)
const fmtShort = (n) => {
  const v = Number(n) || 0;
  const t = (x) => String(Number(x.toFixed(2)));
  if (v >= 1e6) return t(v / 1e6) + "M";
  if (v >= 1e3) return t(v / 1e3) + "K";
  return String(Math.floor(v));
};

/**
 * Props
 *  db, visible, onClose
 *  user: { uid, name, img, level, verified, verifiedColor }
 *  levelTheme: { bg, border, text, icon }   (getLevelTheme(level))
 *  avatar?: ReactNode            (custom avatar, e.g. <ProfileAvatar/>) - nahi diya to Image + LevelFrame
 *  tags?: ReactNode              (HOST / MOD badges, naam ke saath)
 *  stats?: { followers, following, likes, loading }  (nahi diya to users doc se khud laata hai)
 *  isMe, following, followBack, followBusy, onFollow
 *  onProfile()                   (Profile button / Level card)
 *  topRight?: ReactNode          (extra)
 *  ModalComponent?               (LiveRoom/LivePrivate me SafeModal pass karo)
 *  bottomInset, children         (children = extra action chips)
 */
export default function ProfileSheet({
  db, visible, onClose, user, levelTheme, avatar, tags, stats, isMe, following, followBack,
  followBusy, onFollow, onProfile, bottomInset = 0, ModalComponent = Modal, children,
}) {
  // DESIGN: video live (components/videolive/LiveModals.tsx ProfileCardModal) jaisa hi popup:
  // upar user ki photo blur, neeche dark card, gol-kona photo aadhi bahar, naam + tick, bio,
  // Followers / Following / Likes, family card, [Profile] [+ Follow]. Extra actions (Mute, Remove,
  // Report, Block...) card ke neeche chips me.
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const uid = user?.uid;
  const [info, setInfo] = useState(null);

  useEffect(() => {
    setInfo(null);
    if (!visible || !uid || !db) return;
    let alive = true;
    (async () => {
      try {
        const u = (await getDoc(doc(db, "users", uid))).data() || {};
        const base = {
          followers: Number(u.followersCount || 0),
          following: Number(u.followingCount || 0),
          likes: Number(u.likesCount || u.totalLikes || 0),
          bio: String(u.bioText || "").trim(),
          familyId: u.familyId || "", familyName: u.familyName || "", familyLogo: u.familyLogo || "",
          familyPoints: 0, familyMembers: 0,
        };
        if (alive) setInfo(base);
        if (base.familyId) {
          const f = (await getDoc(doc(db, "families", base.familyId))).data();
          if (!alive) return;
          if (f && f.status === "approved") {
            setInfo({ ...base, familyName: f.name || base.familyName, familyLogo: f.logo || base.familyLogo,
              familyPoints: Number(f.points || 0), familyMembers: Number(f.memberCount || 1) });
          } else {
            setInfo({ ...base, familyId: "" }); // family band / reject -> card nahi
          }
        }
      } catch (e) {}
    })();
    return () => { alive = false; };
  }, [visible, uid, db]);

  if (!user) return null;
  const loading = stats ? !!stats.loading : !info;
  const num = (k) => {
    if (loading) return "—";
    return fmtShort(stats ? stats[k] ?? 0 : info?.[k] ?? 0);
  };
  const goFamily = () => {
    const fid = info?.familyId;
    if (!fid) return;
    onClose && onClose();
    router.push({ pathname: "/familyDetail", params: { id: fid } });
  };
  const items = flatten(children);
  const bottomPad = 18 + Math.max(bottomInset || 0, insets.bottom || 0);

  return (
    <ModalComponent transparent visible={!!visible} animationType="fade" statusBarTranslucent hardwareAccelerated onRequestClose={onClose}>
      <View style={s.screen}>
        {/* Upar: user ki photo blur (tap = band) */}
        <ExpoImage source={{ uri: user.img || AVATAR }} style={StyleSheet.absoluteFill} blurRadius={40} contentFit="cover" />
        <View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(15,35,55,0.35)" }]} />
        <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPressIn={onClose} />
        <TouchableOpacity style={[s.close, { top: (insets.top || 24) + 16 }]} hitSlop={12} onPress={onClose}>
          <Ionicons name="close" size={30} color="#fff" />
        </TouchableOpacity>

        <View style={[s.sheet, { paddingBottom: bottomPad }]}>
          {/* Gol-kona photo, card ke upar aadhi bahar */}
          <TouchableOpacity activeOpacity={0.85} style={s.avaWrap} onPress={onProfile}>
            <ExpoImage source={{ uri: user.img || AVATAR }} style={s.ava} cachePolicy="memory-disk" transition={0} />
          </TouchableOpacity>

          <View style={s.nameRow}>
            <Text style={s.name} numberOfLines={1}>{user.name || user.username || "User"}</Text>
            <UserTick uid={uid} verified={!!user.verified} verifiedColor={user.verifiedColor} size={22} />
            {tags}
          </View>

          {!!info?.bio && <Text style={s.bio} numberOfLines={3}>{info.bio}</Text>}

          {/* Followers / Following / Likes */}
          <View style={s.stats}>
            {[["Followers", "followers"], ["Following", "following"], ["Likes", "likes"]].map(([lab, k]) => (
              <View key={k} style={s.stat}>
                <Text style={s.statN}>{num(k)}</Text>
                <Text style={s.statL}>{lab}</Text>
              </View>
            ))}
          </View>

          {/* FAMILY card (sirf jab user family me ho) */}
          {!!info?.familyId && (
            <TouchableOpacity activeOpacity={0.8} style={s.famCard} onPress={goFamily}>
              <Image source={{ uri: info.familyLogo || AVATAR }} style={s.famLogo} />
              <View style={{ flex: 1, marginLeft: 10 }}>
                <Text style={s.famName} numberOfLines={1}>{info.familyName}</Text>
                <View style={{ flexDirection: "row", alignItems: "center", marginTop: 2 }}>
                  <Ionicons name="people" size={12} color="#aaa" />
                  <Text style={s.famSub}> {info.familyMembers || 1}</Text>
                  <Ionicons name="flame-outline" size={12} color="#aaa" style={{ marginLeft: 8 }} />
                  <Text style={s.famSub}> {fmtPoints(info.familyPoints)}</Text>
                </View>
              </View>
            </TouchableOpacity>
          )}

          {/* Profile (grey) + Follow (yellow) */}
          <View style={s.btns}>
            <TouchableOpacity style={s.profileBtn} activeOpacity={0.85} onPress={onProfile}>
              <Text style={s.profileTxt}>Profile</Text>
            </TouchableOpacity>
            {!isMe && (
              <TouchableOpacity
                disabled={followBusy}
                style={[s.followBtn, following && s.followingBtn, followBusy && { opacity: 0.6 }]}
                activeOpacity={0.85}
                onPress={onFollow}
              >
                {!following && <Ionicons name="add" size={26} color="#111" />}
                <Text style={[s.followTxt, following && { color: "#fff" }]}>
                  {following ? "Following" : followBack ? "Follow Back" : "Follow"}
                </Text>
              </TouchableOpacity>
            )}
          </View>

          {/* Extra actions (Mute / Remove / Admin / Like / Report / Block ...) */}
          {items.length > 0 && <View style={s.chips}>{items}</View>}
        </View>
      </View>
    </ModalComponent>
  );
}

// chhota chip button - extra actions ke liye (Report, Mute, Remove ...)
export const SheetChip = ({ label, onPress, color = "#374151", textColor = "#fff", outline, icon, disabled }) => (
  <TouchableOpacity
    disabled={disabled}
    onPress={onPress}
    style={[s.chip, outline ? { backgroundColor: "transparent", borderWidth: 1, borderColor: color } : { backgroundColor: color }, disabled && { opacity: 0.6 }]}
  >
    {!!icon && <Ionicons name={icon} size={13} color={textColor} style={{ marginRight: 4 }} />}
    <Text numberOfLines={1} style={[s.chipTxt, { color: textColor }]}>{label}</Text>
  </TouchableOpacity>
);

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#22303c" },
  close: { position: "absolute", right: 20, zIndex: 5 },
  sheet: { backgroundColor: "#1A1A1A", borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingHorizontal: 10, paddingTop: PC_AVA / 2 + 16 },
  avaWrap: {
    position: "absolute", top: -PC_AVA / 2, alignSelf: "center", width: PC_AVA, height: PC_AVA,
    borderRadius: 28, borderWidth: 3, borderColor: "#fff", overflow: "hidden", backgroundColor: "#333",
  },
  ava: { width: "100%", height: "100%" },
  nameRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", paddingHorizontal: 20, flexWrap: "wrap" },
  name: { color: "#fff", fontSize: 23, fontWeight: "800", flexShrink: 1, marginRight: 6 },
  bio: { color: "#a8a8a8", fontSize: 14, lineHeight: 20, marginTop: 14, paddingHorizontal: 6 },
  stats: { flexDirection: "row", justifyContent: "space-around", marginTop: 26 },
  stat: { alignItems: "center", minWidth: 80 },
  statN: { color: "#fff", fontSize: 18, fontWeight: "700" },
  statL: { color: "#8a8a8a", fontSize: 13, marginTop: 4 },
  famCard: { flexDirection: "row", alignItems: "center", backgroundColor: "#2b2b2b", borderRadius: 12, paddingHorizontal: 10, paddingVertical: 10, minHeight: 56, marginTop: 16 },
  famLogo: { width: 40, height: 40, borderRadius: 20, backgroundColor: "#222" },
  famName: { color: "#fff", fontSize: 15, fontWeight: "800" },
  famSub: { color: "#ddd", fontSize: 12, fontWeight: "700" },
  btns: { flexDirection: "row", gap: 22, marginTop: 28 },
  profileBtn: { flex: 1, height: 54, borderRadius: 8, backgroundColor: "#3a3a3a", alignItems: "center", justifyContent: "center" },
  profileTxt: { color: "#fff", fontSize: 18, fontWeight: "800" },
  followBtn: { flex: 2, height: 54, borderRadius: 8, backgroundColor: "#FFE600", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4 },
  followingBtn: { backgroundColor: "#3a3a3a" },
  followTxt: { color: "#111", fontSize: 18, fontWeight: "800" },
  chips: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", width: "100%", marginTop: 14 },
  chip: { flexDirection: "row", alignItems: "center", borderRadius: 16, paddingHorizontal: 12, paddingVertical: 7, margin: 4, maxWidth: "100%" },
  chipTxt: { fontWeight: "800", fontSize: 12 },
});

// =====================================================================
// PROFILE STAR BAR (Tiki jaisa) — apni profile + doosre ki profile, dono me EK hi
//
//  [ ⭐ Rank      | Angels        (Share / StarUp) ]   [ 🛡 Family     ]
//  [    No.315    | (o)(o)(o)  >                   ]   [    Team Fire  ]
//
// HAR MOBILE ME SAME: pehle har screen apne size + phone ke font size se naapti thi
// -> kisi phone me Share button dabba ke bahar / upar chadh jata tha.
// Ab: size sirf screen chaudai se (0.86x - 1.12x tak), phone ka bada font asar nahi karta
// (allowFontScaling=false), har cheez ek line, naam lamba ho to "..." — kabhi bahar nahi.
// =====================================================================
import React, { memo } from "react";
import { View, Text, TouchableOpacity, StyleSheet, useWindowDimensions } from "react-native";
import { Image as ExpoImage } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import FastImage from "./FastImage";
import FamilyCell from "./FamilyCell";

const STAR = require("../assets/star-logo.webp");
const AVATAR_FALLBACK = "https://ui-avatars.com/api/?name=U&background=333&color=fff";

export const useBarScale = () => {
  const { width } = useWindowDimensions();
  return Math.min(Math.max(width / 392, 0.86), 1.12);
};

const T = (props) => <Text allowFontScaling={false} numberOfLines={1} {...props} />;

function ProfileStarBar({
  showStar,          // Rank + Angels wala card
  rankText,          // "No.315" / "No.500+" / "--"
  angels = [],       // [{ key, uri }]
  onAngelsPress,
  pill,              // { label: "Share" | "StarUp", icon: "share" | "star", onPress } | null
  familyUserId,
  familyData,
}) {
  const k = useBarScale();
  const z = (n) => Math.round(n * k);

  const card = {
    backgroundColor: "#262626",
    borderRadius: z(8),
    height: z(54),
    paddingHorizontal: z(10),
    flexDirection: "row",
    alignItems: "center",
  };
  const small = { color: "#8d8d8d", fontSize: z(11), lineHeight: z(14) };
  const big = { color: "#fff", fontSize: z(13.5), lineHeight: z(18), fontWeight: "800" };
  const av = z(20);

  return (
    <View style={[st.row, { gap: z(8), marginTop: z(14) }]}>
      {showStar && (
        <View style={[card, { flex: 1, minWidth: 0 }]}>
          {/* Rank */}
          <View style={[st.item, { flexShrink: 0 }]}>
            <ExpoImage source={STAR} style={{ width: z(24), height: z(24), marginRight: z(6) }} contentFit="contain" />
            <View>
              <T style={small}>Rank</T>
              <T style={big}>{rankText}</T>
            </View>
          </View>

          {angels.length > 0 && (
            <>
              <View style={[st.div, { height: z(28), marginHorizontal: z(9) }]} />
              <TouchableOpacity
                style={[st.item, { flexShrink: 1, minWidth: 0 }]}
                activeOpacity={0.8}
                onPress={onAngelsPress}
                hitSlop={{ top: 8, bottom: 8 }}
              >
                <View style={{ minWidth: 0 }}>
                  <T style={small}>Angels</T>
                  <View style={[st.item, { marginTop: z(2) }]}>
                    {angels.slice(0, 3).map((a, i) => (
                      <View
                        key={a.key || i}
                        style={{
                          width: av, height: av, borderRadius: av / 2,
                          marginLeft: i === 0 ? 0 : -z(7), zIndex: 3 - i,
                          borderWidth: 1.5, borderColor: "#262626", overflow: "hidden",
                          backgroundColor: "#3a3a3a",
                        }}
                      >
                        <FastImage uri={a.uri} fallback={AVATAR_FALLBACK} style={{ width: "100%", height: "100%" }} />
                      </View>
                    ))}
                    <Ionicons name="chevron-forward" size={z(13)} color="#8d8d8d" style={{ marginLeft: z(2) }} />
                  </View>
                </View>
              </TouchableOpacity>
            </>
          )}

          <View style={{ flex: 1, minWidth: z(4) }} />

          {!!pill && (
            <TouchableOpacity
              style={[st.pill, { height: z(26), paddingHorizontal: z(9), borderRadius: z(13), marginLeft: z(4) }]}
              activeOpacity={0.8}
              onPress={pill.onPress}
              hitSlop={{ top: 10, bottom: 10, left: 6, right: 6 }}
            >
              {pill.icon === "star" ? (
                <ExpoImage source={STAR} style={{ width: z(14), height: z(14), marginRight: z(4) }} contentFit="contain" />
              ) : (
                <Ionicons name="arrow-redo" size={z(13)} color="#1a1a1a" style={{ marginRight: z(4) }} />
              )}
              <T style={{ color: "#1a1a1a", fontSize: z(12), fontWeight: "800" }}>{pill.label}</T>
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* Family: hai to apna chhota card (naam lamba ho to "..."), nahi to kuch nahi */}
      <FamilyCell
        userId={familyUserId}
        data={familyData}
        fallback={null}
        bar={{ card, small, big, z, alone: !showStar }}
      />
    </View>
  );
}

const st = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center" },
  item: { flexDirection: "row", alignItems: "center" },
  div: { width: StyleSheet.hairlineWidth * 2, backgroundColor: "#3d3d3d" },
  pill: { backgroundColor: "#F2D600", flexDirection: "row", alignItems: "center", flexShrink: 0 },
});

export default memo(ProfileStarBar);

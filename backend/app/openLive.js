import { useLocalSearchParams } from "expo-router";
import { useRouter } from "../utils/safeRouter";
import { doc, getDoc } from "@react-native-firebase/firestore";
import { useEffect } from "react";
import { ActivityIndicator, Alert, View } from "react-native";

import { db } from "./firebaseConfig";

export default function OpenLive() {
  const router = useRouter();
  const { id, key, join } = useLocalSearchParams();

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const roomId = String(id || "");
        const snap = roomId ? await getDoc(doc(db, "rooms", roomId)) : null;

        if (cancelled) return;

        if (!snap || !snap.exists()) {
          Alert.alert("Live", "This live is no longer available.");
          router.replace("/");
          return;
        }

        const data = snap.data() || {};
        const status = String(data.status || "").toLowerCase();
        if (status === "ended" || status === "closed" || status === "inactive") {
          Alert.alert("Live", "This live has ended.");
          router.replace("/");
          return;
        }

        const isVideo = String(data.type || "audio").toLowerCase() === "video";
        const isPrivate = data.isPrivate === true || data.roomType === "private";

        // MultiGuest (Chat Room) apni screen me (pehle LiveRoom me chala jaata tha)
        if (String(data.layout || "") === "multiguest") {
          router.replace({ pathname: "/MultiGuestRoom", params: { id: roomId, ...(join ? { join: String(join) } : {}) } });
          return;
        }
        const j = join ? { join: String(join) } : {};
        if (isVideo) {
          router.replace({ pathname: "/videolive", params: { id: roomId, role: "viewer", ...j } });
        } else if (isPrivate) {
          router.replace({
            pathname: "/LivePrivate",
            params: { id: roomId, ...(key ? { key: String(key) } : {}), ...j },
          });
        } else {
          router.replace({ pathname: "/LiveRoom", params: { id: roomId, ...j } });
        }
      } catch (e) {
        if (!cancelled) router.replace("/");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [id, key, join]);

  return (
    <View style={{ flex: 1, backgroundColor: "#000", justifyContent: "center", alignItems: "center" }}>
      <ActivityIndicator color="#fff" />
    </View>
  );
}

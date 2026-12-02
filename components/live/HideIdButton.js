// Live ke andar Official ka "Hide / Show" button (Settings > Hide ID jaisa, par turant, live chhode bina).
//   hidden = abhi chhupa hai?   onToggle = dabane par   busy = save ho raha
// Sirf Official ko render karo (screen khud decide karti hai).
import React from "react";
import { ActivityIndicator, Text, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";

export default function HideIdButton({ hidden, onToggle, busy, top = 96 }) {
  return (
    <TouchableOpacity
      activeOpacity={0.8}
      onPress={onToggle}
      disabled={busy}
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      style={{
        position: "absolute",
        top,
        right: 10,
        zIndex: 999,
        elevation: 40,
        flexDirection: "row",
        alignItems: "center",
        paddingHorizontal: 11,
        paddingVertical: 6,
        borderRadius: 16,
        backgroundColor: hidden ? "rgba(255,215,0,0.92)" : "rgba(0,0,0,0.6)",
        borderWidth: 1,
        borderColor: hidden ? "#FFD700" : "rgba(255,255,255,0.35)",
      }}
    >
      {busy ? (
        <ActivityIndicator size="small" color={hidden ? "#000" : "#fff"} />
      ) : (
        <Ionicons name={hidden ? "eye-off" : "eye"} size={15} color={hidden ? "#000" : "#fff"} />
      )}
      <Text allowFontScaling={false} style={{ marginLeft: 5, fontSize: 12, fontWeight: "800", color: hidden ? "#000" : "#fff" }}>
        {hidden ? "Hidden · Show me" : "Hide me"}
      </Text>
    </TouchableOpacity>
  );
}

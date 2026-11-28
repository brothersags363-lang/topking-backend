// @ts-nocheck
import React from 'react';
import { View, Text, TouchableOpacity, Modal, ActivityIndicator, ScrollView, Alert, StyleSheet } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import UserTick from '../UserTick';
import { useHostInfos, fmtShort } from './hostStats';
import { gifts } from '../../assets/giftsData';
import { Image as ExpoImage } from 'expo-image';
import { STABLE_AVATAR, PK_DURATION_SEC, PK_FRIEND_MODE, PK_DURATIONS, height } from './constants';
import { MatchTimer } from './LiveWidgets';
import { styles } from './styles';
import { timer } from './tickScheduler';

// Ek host ki row (Tiki jaisa): photo, naam + tick, viewers, PICHHLE 24 GHANTE ke mile stars, Invite
const PkHostRow = React.memo(function PkHostRow({ item, info, pkBusy, onInvite, onUserPress }: any) {
  const busy = !!item.busy;
  const canInvite = !busy && !item.offline;
  const stars24 = info?.stars24h ?? item.stars ?? 0;
  return (
    <View style={pk.row}>
      <TouchableOpacity style={pk.rowLeft} activeOpacity={0.75} onPress={() => onUserPress?.(item)}>
        <ExpoImage source={{ uri: item.img || STABLE_AVATAR }} style={pk.ava} cachePolicy="memory-disk" transition={0} />
        <View style={{ flex: 1, marginLeft: 14 }}>
          <View style={{ flexDirection: "row", alignItems: "center" }}>
            <Text style={pk.name} numberOfLines={1}>{item.name}</Text>
            <UserTick uid={item.hostId} verified={!!info?.verified} verifiedColor={info?.verifiedColor} size={14} />
          </View>
          {busy ? (
            <Text style={[pk.stat, { color: "#FF8A4C", marginLeft: 0, marginTop: 5 }]}>
              {item.busy === "In PK" ? "Playing PK" : item.busy}
            </Text>
          ) : (
            <View style={pk.statRow}>
              <Ionicons name="people" size={12} color="#8d8f9c" />
              <Text style={pk.stat}>{fmtShort(item.viewers)}</Text>
              <MaterialCommunityIcons name="star-circle" size={13} color="#8d8f9c" style={{ marginLeft: 14 }} />
              <Text style={pk.stat}>{fmtShort(stars24)}</Text>
            </View>
          )}
        </View>
      </TouchableOpacity>
      <TouchableOpacity
        style={[pk.invite, !canInvite && pk.inviteOff, pkBusy && { opacity: 0.5 }]}
        disabled={!canInvite || pkBusy}
        activeOpacity={0.85}
        onPress={() => onInvite?.(item)}
      >
        <Text style={[pk.inviteTxt, !canInvite && { color: "#9aa0b4" }]}>{canInvite ? "Invite" : "Busy"}</Text>
      </TouchableOpacity>
    </View>
  );
});

export function PkSheetModal({ pkCandidates, pkDuration, pkFriendRows, pkListVisible, pkLoading, pkRecommended, pkSettingsOpen, setPkDuration, setPkListVisible, setPkSettingsOpen, startRandomMatch, pkBusy, onInvite, onUserPress }: any) {
  // "Friends online" = sirf wo dost jo abhi live hain
  const onlineFriends = (pkFriendRows || []).filter((r: any) => !r.offline);
  const uids = [...onlineFriends, ...(pkRecommended || [])].map((r: any) => r.hostId).filter(Boolean);
  const infos = useHostInfos(uids, !!pkListVisible);
  const row = (r: any) => (
    <PkHostRow key={r.id} item={r} info={infos[r.hostId]} pkBusy={pkBusy} onInvite={onInvite} onUserPress={onUserPress} />
  );
  return (
    <>
      {/* ================= PK: SHEET (host) ================= */}
      <Modal transparent visible={pkListVisible} animationType="slide" onRequestClose={() => setPkListVisible(false)}>
        <TouchableOpacity style={styles.pkSheetOverlay} activeOpacity={1} onPress={() => setPkListVisible(false)}>
          <TouchableOpacity activeOpacity={1} style={[styles.pkSheet, pk.sheet]}>
            <View style={styles.pkSheetHead}>
              <TouchableOpacity style={styles.pkHeadIcon} onPress={() => Alert.alert("PK history", "No PK battles yet.")}>
                <Ionicons name="time-outline" size={24} color="#fff" />
              </TouchableOpacity>
              <Text style={styles.pkLogo}>
                <Text style={{ color: "#29D3F5" }}>P</Text>
                <Text style={{ color: "#FF3FA4" }}>K</Text>
              </Text>
              <View style={{ flexDirection: "row" }}>
                <TouchableOpacity
                  style={styles.pkHeadIcon}
                  onPress={() =>
                    Alert.alert(
                      "PK Battle",
                      "Challenge another live host. The host who receives the most gifts when the timer ends wins. Random Match finds an online host for you automatically."
                    )
                  }
                >
                  <Ionicons name="help-circle-outline" size={26} color="#fff" />
                </TouchableOpacity>
                <TouchableOpacity style={styles.pkHeadIcon} onPress={() => setPkSettingsOpen((v) => !v)}>
                  <Ionicons name="settings-outline" size={23} color="#fff" />
                </TouchableOpacity>
              </View>
            </View>

            {pkSettingsOpen && (
              <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 10 }}>
                <Text style={styles.qtyLbl}>Battle length</Text>
                {PK_DURATIONS.map((d) => (
                  <TouchableOpacity
                    key={d}
                    onPress={() => setPkDuration(d)}
                    style={[styles.qtyChip, pkDuration === d && styles.qtyChipOn]}
                  >
                    <Text style={[styles.qtyChipTxt, pkDuration === d && { color: "#fff" }]}>{d / 60} min</Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}

            {/* Random Match (purple) + Family PK (orange) */}
            <View style={pk.cards}>
              <TouchableOpacity style={{ flex: 1 }} activeOpacity={0.85} onPress={startRandomMatch}>
                <LinearGradient colors={["#C04DFF", "#8A3BFF"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={pk.card}>
                  <Ionicons name="aperture-outline" size={34} color="#fff" />
                  <View style={{ flex: 1, marginLeft: 10 }}>
                    <Text style={pk.cardTitle} numberOfLines={1}>Random Match</Text>
                    <Text style={pk.cardSub} numberOfLines={2}>PK with other hosts online</Text>
                  </View>
                </LinearGradient>
              </TouchableOpacity>
              <TouchableOpacity style={{ flex: 1 }} activeOpacity={0.85} onPress={() => Alert.alert("Family PK", "Family PK is coming soon.")}>
                <LinearGradient colors={["#FFA24A", "#FF6B3D"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={pk.card}>
                  <MaterialCommunityIcons name="trophy" size={32} color="#fff" />
                  <View style={{ flex: 1, marginLeft: 10 }}>
                    <Text style={pk.cardTitle} numberOfLines={1}>Family PK</Text>
                    <Text style={pk.cardSub} numberOfLines={2}>Start a PK against other families</Text>
                  </View>
                </LinearGradient>
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 30 }}>
              <Text style={pk.section}>Friends online</Text>
              {onlineFriends.length === 0 ? (
                <Text style={pk.empty}>Currently there is no friend to PK</Text>
              ) : (
                onlineFriends.map(row)
              )}
              <View style={pk.divider} />

              <Text style={pk.section}>Hosts Recommended</Text>
              {pkLoading && (pkCandidates || []).length === 0 ? (
                <ActivityIndicator color="#FFE600" style={{ marginTop: 30 }} />
              ) : (pkRecommended || []).length === 0 ? (
                <Text style={pk.empty}>No other host is live right now.</Text>
              ) : (
                pkRecommended.map(row)
              )}
            </ScrollView>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </>
  );
}

const pk = StyleSheet.create({
  sheet: { backgroundColor: "#1B1B21", maxHeight: undefined, height: Math.round(height * 0.64) },
  cards: { flexDirection: "row", gap: 10, marginBottom: 4 },
  card: { height: 74, borderRadius: 12, flexDirection: "row", alignItems: "center", paddingHorizontal: 12 },
  cardTitle: { color: "#fff", fontSize: 16, fontWeight: "800" },
  cardSub: { color: "rgba(255,255,255,0.8)", fontSize: 10, marginTop: 2 },
  section: { color: "#fff", fontSize: 17, fontWeight: "800", marginTop: 16 },
  empty: { color: "#8d8f9c", fontSize: 14, marginTop: 6 },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: "#2c2c34", marginTop: 18 },
  row: { flexDirection: "row", alignItems: "center", marginTop: 16 },
  rowLeft: { flex: 1, flexDirection: "row", alignItems: "center" },
  ava: { width: 54, height: 54, borderRadius: 27, backgroundColor: "#333" },
  name: { color: "#fff", fontSize: 15, fontWeight: "700", flexShrink: 1, marginRight: 4 },
  statRow: { flexDirection: "row", alignItems: "center", marginTop: 6 },
  stat: { color: "#8d8f9c", fontSize: 12, marginLeft: 3 },
  invite: { backgroundColor: "#FFE600", width: 88, height: 32, borderRadius: 7, alignItems: "center", justifyContent: "center", marginLeft: 10 },
  inviteOff: { backgroundColor: "#33343c" },
  inviteTxt: { color: "#111", fontSize: 13, fontWeight: "800" },
});

export function PkMatchingModal({ cancelMatching, hostImg, isHost, matchMini, matchStartRef, matching, setMatchMini }: any) {
  return (
    <>
      {/* ================= PK: MATCHING (Random Match) ================= */}
      <Modal
        transparent
        visible={isHost && matching && !matchMini}
        animationType="slide"
        onRequestClose={() => setMatchMini(true)}
      >
        <View style={styles.matchOverlay} pointerEvents="box-none">
          <View style={styles.matchSheet}>
            <TouchableOpacity style={styles.matchChevron} onPress={() => setMatchMini(true)}>
              <Ionicons name="chevron-down" size={22} color="#fff" />
            </TouchableOpacity>
            <View style={styles.matchRow}>
              <View style={[styles.matchAvaRing, { borderColor: "#1E90FF" }]}>
                <ExpoImage source={{ uri: hostImg }} style={styles.matchAva} cachePolicy="memory-disk" transition={0} />
              </View>
              <View style={{ alignItems: "center" }}>
                <Text style={styles.matchTitle}>Matching...</Text>
                <MatchTimer startAt={matchStartRef.current} style={styles.matchTime} />
              </View>
              <View style={[styles.matchAvaRing, { borderColor: "#FF3FA4" }]}>
                <View style={[styles.matchAva, styles.matchUnknown]}>
                  <Ionicons name="person" size={34} color="#3a2030" />
                  <Text style={styles.matchQ}>?</Text>
                </View>
              </View>
            </View>
            <TouchableOpacity style={styles.matchCancel} onPress={cancelMatching}>
              <Text style={styles.matchCancelTxt}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </>
  );
}

export function PkInviteModal({ acceptPkInvite, declinePkInvite, pkBusy, pkInvite, showInvite }: any) {
  return (
    <>
      {/* ================= PK: INCOMING INVITE (host) ================= */}
      <Modal transparent visible={!!showInvite} animationType="fade">
        <View style={styles.overlay}>
          <View style={styles.exitBox}>
            <ExpoImage source={{ uri: pkInvite?.fromImg || STABLE_AVATAR }} style={styles.inviteAva} cachePolicy="memory-disk" transition={0} />
            <Text style={styles.exitTitle}>PK Invite</Text>
            <Text style={styles.exitSub}>{pkInvite?.fromName || "A host"} wants a {Math.round((Number(pkInvite?.duration) || PK_DURATION_SEC) / 60)} min PK battle with you.</Text>
            <View style={styles.btnRow}>
              <TouchableOpacity style={styles.noBtn} onPress={declinePkInvite}>
                <Text style={styles.btnText}>Decline</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.acceptBtn, pkBusy && { opacity: 0.5 }]} disabled={pkBusy} onPress={acceptPkInvite}>
                <Text style={styles.btnText}>Accept</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}

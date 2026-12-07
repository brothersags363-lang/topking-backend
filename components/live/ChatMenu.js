// =====================================================
// LIVE CHAT: message par tap -> Reply / Delete / View profile  (Video Live jaisa)
//   Delete: apna message koi bhi; host / admin / official / mod = kisi ka bhi
//   Reply:  input me "↩ naam" chip, bheja gaya message me  replyTo { id, uid, name, text }
// Live Room + Multi-Guest dono yahi use karte hain.
// =====================================================
import React, { memo } from 'react';
import { Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

export const replyFrom = (c) =>
  c ? { id: c.id || '', uid: c.senderId || c.uid || '', name: c.senderName || c.username || 'User', text: String(c.message || '').slice(0, 80) } : null;

export const ChatMenuSheet = memo(function ChatMenuSheet({ chat, canDelete, onClose, onReply, onDelete, onProfile, bottomInset = 0 }) {
  return (
    <Modal transparent visible={!!chat} animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <TouchableOpacity style={s.overlay} activeOpacity={1} onPress={onClose}>
        <TouchableOpacity activeOpacity={1} style={[s.sheet, { paddingBottom: 14 + bottomInset }]}>
          <Text style={s.title} numberOfLines={1}>{chat?.senderName || chat?.username || 'Comment'}</Text>
          {!!chat?.message && <Text style={s.sub} numberOfLines={2}>{chat.message}</Text>}
          <TouchableOpacity style={s.row} onPress={() => onReply(chat)}>
            <Text style={s.txt}>Reply</Text>
            <Ionicons name="arrow-undo-outline" size={16} color="#9ca3af" />
          </TouchableOpacity>
          {canDelete ? (
            <TouchableOpacity style={s.row} onPress={() => onDelete(chat)}>
              <Text style={[s.txt, { color: '#f87171' }]}>Delete</Text>
              <Ionicons name="trash-outline" size={16} color="#f87171" />
            </TouchableOpacity>
          ) : null}
          {!!chat?.senderId && onProfile ? (
            <TouchableOpacity style={s.row} onPress={() => onProfile(chat)}>
              <Text style={s.txt}>View profile</Text>
              <Ionicons name="person-outline" size={16} color="#9ca3af" />
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity style={s.row} onPress={onClose}>
            <Text style={s.txt}>Cancel</Text>
          </TouchableOpacity>
        </TouchableOpacity>
      </TouchableOpacity>
    </Modal>
  );
});

// input ke andar chhota chip: "↩ naam  ✕"
export const ReplyChip = memo(function ReplyChip({ reply, onClear }) {
  if (!reply) return null;
  return (
    <TouchableOpacity style={s.chip} onPress={onClear} activeOpacity={0.8} hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}>
      <Ionicons name="arrow-undo" size={12} color="#F71084" />
      <Text style={s.chipTxt} numberOfLines={1}>{reply.name}</Text>
      <Ionicons name="close" size={12} color="#fff" />
    </TouchableOpacity>
  );
});

const s = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#17171c', borderTopLeftRadius: 18, borderTopRightRadius: 18, paddingHorizontal: 18, paddingTop: 16 },
  title: { color: '#fff', fontSize: 16, fontWeight: '800' },
  sub: { color: '#9ca3af', fontSize: 13, marginTop: 4, marginBottom: 6 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 14, borderBottomWidth: 0.5, borderBottomColor: '#2a2a30' },
  txt: { color: '#fff', fontSize: 15, fontWeight: '600' },
  chip: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(247,16,132,0.22)', borderRadius: 10, paddingHorizontal: 6, paddingVertical: 2, marginRight: 6, maxWidth: 110 },
  chipTxt: { color: '#fff', fontSize: 11, fontWeight: '700', marginHorizontal: 3, flexShrink: 1 },
});

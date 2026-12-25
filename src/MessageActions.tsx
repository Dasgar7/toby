/** Copy, like, dislike, voice and share row under each answer, plus Retry and Continue. */
import React, { useState } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, Share, StyleSheet, Text, TextInput, View,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { BlurView } from 'expo-blur';
import { C } from './theme';
import { Icon, type IconName } from './Icon';
import { shouldShowContinue } from './agent';
import type { ChatMessage } from './types';

function ActionButton({ icon, label, active, onPress, busy }: { icon: IconName; label: string; active?: boolean; onPress: () => void; busy?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.actionBtn, active && styles.actionBtnActive, pressed && { backgroundColor: C.cardPressed }]}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
    >
      {busy ? <ActivityIndicator size="small" color={C.accent} /> : <Icon name={icon} size={16} color={active ? C.accent : C.sub} />}
    </Pressable>
  );
}

export type MessageActionsProps = {
  message: ChatMessage;
  speaking: boolean;
  continuing: boolean;
  onSpeak: () => void;
  onContinue: () => void;
  onRetry: () => void;
  onFeedback: (verdict: 'like' | 'dislike' | null, note?: string) => void;
};

export function MessageActions({ message, speaking, continuing, onSpeak, onContinue, onRetry, onFeedback }: MessageActionsProps) {
  const [copied, setCopied] = useState(false);
  const [askWhy, setAskWhy] = useState(false);
  const [note, setNote] = useState('');
  const hasText = message.text.trim().length > 0;
  const canAct = hasText && (message.status === 'done' || message.status === 'streaming' || message.status === 'stopped' || message.status === 'error');
  const showContinue = shouldShowContinue(message) && !continuing;

  const copy = () => {
    Clipboard.setStringAsync(message.text).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  };
  const share = () => {
    Share.share({ message: message.text }).catch(() => undefined);
  };
  const like = () => onFeedback(message.feedback === 'like' ? null : 'like');
  const dislike = () => {
    if (message.feedback === 'dislike') {
      onFeedback(null);
      return;
    }
    setNote(message.feedbackNote || '');
    setAskWhy(true);
  };
  const sendFeedback = (withNote: boolean) => {
    onFeedback('dislike', withNote && note.trim() ? note.trim() : undefined);
    setAskWhy(false);
    setNote('');
  };

  return (
    <View style={styles.wrap}>
      {message.error ? (
        <View style={styles.errorCard} accessibilityLiveRegion="polite">
          <View style={styles.errorHead}>
            <Icon name="xCircle" size={18} color={C.red} />
            <Text style={styles.errorTitle}>Something went wrong</Text>
          </View>
          <Text style={styles.errorText}>{message.error}</Text>
          <Pressable onPress={onRetry} style={({ pressed }) => [styles.retryBtn, pressed && { opacity: 0.8 }]} accessibilityRole="button" accessibilityLabel="Retry">
            <Icon name="retry" size={13} color="#1B1206" />
            <Text style={styles.retryText}>Retry</Text>
          </Pressable>
        </View>
      ) : null}

      {canAct ? (
        <View style={styles.row}>
          <ActionButton icon={copied ? 'check' : 'copy'} label={copied ? 'Copied' : 'Copy answer'} active={copied} onPress={copy} />
          <ActionButton icon={message.feedback === 'like' ? 'likeFill' : 'like'} label={message.feedback === 'like' ? 'Remove like' : 'Like answer'} active={message.feedback === 'like'} onPress={like} />
          <ActionButton icon={message.feedback === 'dislike' ? 'dislikeFill' : 'dislike'} label={message.feedback === 'dislike' ? 'Remove dislike' : 'Dislike answer'} active={message.feedback === 'dislike'} onPress={dislike} />
          <ActionButton icon={speaking ? 'stop' : 'speaker'} label={speaking ? 'Stop speaking' : 'Speak answer'} active={speaking} onPress={onSpeak} />
          <ActionButton icon="share" label="Share answer" onPress={share} />
          {showContinue ? (
            <Pressable onPress={onContinue} style={({ pressed }) => [styles.continueBtn, pressed && { opacity: 0.8 }]} accessibilityRole="button" accessibilityLabel="Continue answer">
              <Icon name="arrowDown" size={13} color={C.accent} />
              <Text style={styles.continueText}>Continue</Text>
            </Pressable>
          ) : continuing ? (
            <View style={styles.continueBtn}>
              <ActivityIndicator size="small" color={C.accent} />
              <Text style={styles.continueText}>Continuing...</Text>
            </View>
          ) : null}
        </View>
      ) : null}

      {message.feedback === 'dislike' && message.feedbackNote ? (
        <Text style={styles.note}>Your note: {message.feedbackNote}</Text>
      ) : null}

      <Modal visible={askWhy} transparent animationType="fade" onRequestClose={() => setAskWhy(false)}>
        <KeyboardAvoidingView style={styles.modalRoot} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => sendFeedback(false)} accessibilityLabel="Close feedback" />
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>What was wrong?</Text>
            <Text style={styles.modalSub}>This note is optional. Skip it and Toby still learns from the dislike.</Text>
            <TextInput
              value={note}
              onChangeText={setNote}
              placeholder="Too long, wrong facts, missed the point..."
              placeholderTextColor={C.faint}
              style={styles.input}
              multiline
              maxLength={400}
              accessibilityLabel="Feedback note"
            />
            <View style={styles.modalRow}>
              <Pressable onPress={() => sendFeedback(false)} style={[styles.modalBtn, styles.modalBtnGhost]} accessibilityRole="button" accessibilityLabel="Skip feedback note">
                <Text style={styles.modalBtnGhostText}>Skip</Text>
              </Pressable>
              <Pressable onPress={() => sendFeedback(true)} style={[styles.modalBtn, styles.modalBtnFill]} accessibilityRole="button" accessibilityLabel="Send feedback">
                <Text style={styles.modalBtnFillText}>Send</Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 4, flexWrap: 'wrap' },
  actionBtn: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  actionBtnActive: { backgroundColor: C.accentSoft },
  continueBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, paddingHorizontal: 12, borderRadius: 17,
    backgroundColor: C.accentSoft, borderWidth: StyleSheet.hairlineWidth, borderColor: C.accentLine, marginLeft: 2,
  },
  continueText: { color: C.accent, fontSize: 13.5, fontWeight: '700' },
  note: { color: C.faint, fontSize: 12.5, marginTop: 6 },
  errorCard: {
    borderRadius: 18, backgroundColor: 'rgba(255,69,58,0.10)', borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,69,58,0.38)', padding: 14, marginBottom: 10,
  },
  errorHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  errorTitle: { color: '#FFB4AE', fontSize: 15, fontWeight: '700' },
  errorText: { color: C.text, fontSize: 14.5, lineHeight: 21, marginTop: 6 },
  retryBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', marginTop: 11,
    backgroundColor: C.accent, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999,
  },
  retryText: { color: '#1B1206', fontSize: 14, fontWeight: '700' },
  modalRoot: { flex: 1, justifyContent: 'center', padding: 22, backgroundColor: C.scrim },
  modalCard: {
    borderRadius: 24, backgroundColor: C.sheet, padding: 18, borderWidth: StyleSheet.hairlineWidth, borderColor: C.borderStrong, overflow: 'hidden',
  },
  modalTitle: { color: C.text, fontSize: 19, fontWeight: '700' },
  modalSub: { color: C.sub, fontSize: 13.5, lineHeight: 19, marginTop: 5 },
  input: {
    marginTop: 12, minHeight: 84, borderRadius: 16, backgroundColor: C.sheetRaised, color: C.text,
    paddingHorizontal: 13, paddingVertical: 11, fontSize: 15.5, textAlignVertical: 'top',
    borderWidth: StyleSheet.hairlineWidth, borderColor: C.border,
  },
  modalRow: { flexDirection: 'row', gap: 10, marginTop: 14 },
  modalBtn: { flex: 1, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  modalBtnGhost: { backgroundColor: C.card },
  modalBtnGhostText: { color: C.text, fontSize: 16, fontWeight: '600' },
  modalBtnFill: { backgroundColor: C.accent },
  modalBtnFillText: { color: '#1B1206', fontSize: 16, fontWeight: '700' },
});

export const BlurBackdrop = BlurView;

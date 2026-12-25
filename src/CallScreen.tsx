/** Full-screen voice call with Toby. Turn-taking: hear the user, answer out loud, listen again. */
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import { Bear } from './Bear';
import { C } from './theme';
import { Icon } from './Icon';
import { tokenIsSet, CONFIG } from './config';
import { streamChat, buildZenRequest, messageOf, isAbortError, TobyError, type FetchLike, type HistoryTurn } from './api';
import { speakAnswer, stopSpeaking } from './voice';
import {
  useSpeechRecognitionEvent, ensureMicPermission, startListening, stopListening, abortListening, recognitionErrorMessage,
} from './speech';
import { newId } from './types';
import type { BotProfile } from './types';

type Phase = 'idle' | 'listening' | 'thinking' | 'speaking';
type Bubble = { id: string; role: 'user' | 'assistant'; text: string; done?: boolean };
type RateChoice = 'slow' | 'normal' | 'fast';

export type CallScreenProps = {
  visible: boolean;
  profile: BotProfile;
  chatId: string;
  history: HistoryTurn[];
  onClose: () => void;
  fetchImpl?: FetchLike;
  /** Sample bubbles for screenshots (deep link toby://call?demo=1). */
  demo?: boolean;
};

const RATE_TEXT: Record<RateChoice, string> = { slow: 'Slow', normal: 'Normal', fast: 'Fast' };
const RATE_VALUE: Record<RateChoice, number> = { slow: 0.42, normal: 0.5, fast: 0.56 };

function formatTime(total: number): string {
  const m = Math.floor(total / 60).toString().padStart(2, '0');
  const s = Math.floor(total % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

function CallBackground() {
  return (
    <Svg style={StyleSheet.absoluteFill} width="100%" height="100%">
      <Defs>
        <LinearGradient id="callBg" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#1B130C" />
          <Stop offset="0.5" stopColor="#0B0908" />
          <Stop offset="1" stopColor="#000000" />
        </LinearGradient>
        <RadialGradient id="callGlow" cx="0.5" cy="0.5" r="0.5">
          <Stop offset="0" stopColor="#FFB25C" stopOpacity="0.34" />
          <Stop offset="1" stopColor="#FFB25C" stopOpacity="0" />
        </RadialGradient>
      </Defs>
      <Rect x="0" y="0" width="100%" height="100%" fill="url(#callBg)" />
      <Circle cx="50%" cy="170" r="240" fill="url(#callGlow)" />
    </Svg>
  );
}

export function CallScreen({ visible, profile, chatId, history, onClose, fetchImpl, demo }: CallScreenProps) {
  const insets = useSafeAreaInsets();
  const [phase, setPhase] = useState<Phase>('idle');
  const [started, setStarted] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [bubbles, setBubbles] = useState<Bubble[]>([]);
  const [interim, setInterim] = useState('');
  const [note, setNote] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [handsFree, setHandsFree] = useState(true);
  const [rateChoice, setRateChoice] = useState<RateChoice>('normal');

  const phaseRef = useRef<Phase>('idle');
  const runRef = useRef(false);
  const handlingRef = useRef(false);
  const handsFreeRef = useRef(true);
  const rateRef = useRef(0.5);
  const restartRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const streamRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const pulse = useRef(new Animated.Value(1)).current;

  phaseRef.current = phase;
  handsFreeRef.current = handsFree;
  rateRef.current = RATE_VALUE[rateChoice];

  const goPhase = (next: Phase) => {
    phaseRef.current = next;
    setPhase(next);
  };

  const clearRestart = () => {
    if (restartRef.current) {
      clearTimeout(restartRef.current);
      restartRef.current = null;
    }
  };

  const stopEverything = () => {
    runRef.current = false;
    handlingRef.current = false;
    clearRestart();
    stopSpeaking();
    abortListening();
    streamRef.current?.abort();
    streamRef.current = null;
    setInterim('');
  };

  // Reset each time the screen opens.
  useEffect(() => {
    if (!visible) return;
    stopEverything();
    setSettingsOpen(false);
    setNote('');
    setInterim('');
    if (demo) {
      setStarted(true);
      setSeconds(42);
      setBubbles([
        { id: 'demo-c1', role: 'user', text: 'Find me a good Italian place near me for tonight.', done: true },
        { id: 'demo-c2', role: 'assistant', text: 'I found three good ones nearby. Trattoria Roma is a ten minute walk and has a table at eight. Want me to book it?', done: true },
        { id: 'demo-c3', role: 'user', text: 'Yes, book it for two people.', done: true },
        { id: 'demo-c4', role: 'assistant', text: 'Booked. Table for two at Trattoria Roma, tonight at eight. Anything else?', done: true },
      ]);
      goPhase('idle');
      setNote('Tap the mic to talk again.');
      return;
    }
    setStarted(false);
    setSeconds(0);
    setBubbles([]);
    goPhase('idle');
    return () => {
      stopEverything();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, demo]);

  // Call timer.
  useEffect(() => {
    if (!visible || !started) return;
    const timer = setInterval(() => setSeconds(s => s + 1), 1000);
    return () => clearInterval(timer);
  }, [visible, started]);

  // Keep the newest bubble in view.
  useEffect(() => {
    const timer = setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
    return () => clearTimeout(timer);
  }, [bubbles, interim]);

  // Pulse the mic ring while listening.
  useEffect(() => {
    if (phase !== 'listening') {
      pulse.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1.28, duration: 750, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 750, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [phase, pulse]);

  const updateBubble = (id: string, text: string, done: boolean) => {
    setBubbles(prev => prev.map(b => (b.id === id ? { ...b, text, done } : b)));
  };

  const startListeningNow = () => {
    if (!runRef.current) return;
    clearRestart();
    setInterim('');
    goPhase('listening');
    try {
      startListening('en-US');
    } catch {
      setNote('Speech recognition could not start. Tap Start talking to try again.');
      goPhase('idle');
    }
  };

  const afterSpeech = () => {
    if (!runRef.current) {
      handlingRef.current = false;
      goPhase('idle');
      return;
    }
    handlingRef.current = false;
    if (handsFreeRef.current) {
      setNote('');
      startListeningNow();
    } else {
      goPhase('idle');
      setNote('Tap the mic to talk again.');
    }
  };

  const handleFinal = async (text: string) => {
    if (handlingRef.current) return;
    handlingRef.current = true;
    setInterim('');
    setNote('');
    setBubbles(prev => [...prev, { id: newId(), role: 'user', text, done: true }]);
    goPhase('thinking');
    const replyId = newId();
    setBubbles(prev => [...prev, { id: replyId, role: 'assistant', text: '', done: false }]);
    let reply = '';
    const controller = new AbortController();
    streamRef.current = controller;
    try {
      if (!tokenIsSet(CONFIG.zenSessionToken)) {
        throw new TobyError(
          'Toby is not connected to GNX Smith yet. Add a Zen session token in src/config.ts and rebuild.',
          'config',
          false,
        );
      }
      const request = buildZenRequest({
        history: history.slice(-6),
        text,
        mode: 'instant',
        threadId: `${chatId}-call`,
        personality: `${profile.personality} This is a live voice call. Answer in one or two short spoken sentences. No lists, no markdown, no links.`,
        profileName: profile.name,
      });
      await streamChat({
        request,
        token: CONFIG.zenSessionToken,
        fetchImpl,
        signal: controller.signal,
        onText: delta => {
          reply += delta;
          updateBubble(replyId, reply, false);
        },
      });
      const clean = reply.trim() || 'I could not find an answer that time. Tap the mic and ask again.';
      updateBubble(replyId, clean, true);
      goPhase('speaking');
      speakAnswer(clean, { rate: rateRef.current, onDone: afterSpeech, onError: afterSpeech });
    } catch (err) {
      const cancelled = isAbortError(err) || (err instanceof TobyError && err.code === 'cancelled');
      if (!cancelled) {
        updateBubble(replyId, messageOf(err), true);
        setNote('Tap the mic to try again.');
      } else {
        setBubbles(prev => prev.filter(b => b.id !== replyId || b.text.trim().length > 0));
      }
      handlingRef.current = false;
      goPhase('idle');
    } finally {
      if (streamRef.current === controller) streamRef.current = null;
    }
  };

  // Speech recognition events.
  useSpeechRecognitionEvent('result', (event: any) => {
    if (!visible) return;
    const transcript = event?.results?.[0]?.transcript;
    if (typeof transcript !== 'string') return;
    if (!event.isFinal) {
      if (phaseRef.current === 'listening' && !handlingRef.current) setInterim(transcript);
      return;
    }
    if (handlingRef.current || phaseRef.current !== 'listening') return;
    const text = transcript.trim();
    setInterim('');
    if (!text) return;
    stopListening();
    void handleFinal(text);
  });

  useSpeechRecognitionEvent('error', (event: any) => {
    if (!visible) return;
    const msg = recognitionErrorMessage(event?.error);
    if (msg) setNote(msg);
  });

  useSpeechRecognitionEvent('end', () => {
    if (!visible) return;
    if (phaseRef.current === 'listening' && runRef.current && !handlingRef.current) {
      clearRestart();
      restartRef.current = setTimeout(() => {
        if (runRef.current && phaseRef.current === 'listening' && !handlingRef.current) {
          try {
            startListening('en-US');
          } catch {
            /* next tap will retry */
          }
        }
      }, 450);
    }
  });

  const begin = async () => {
    setSettingsOpen(false);
    const ok = await ensureMicPermission();
    if (!ok) {
      setNote('Microphone and speech recognition permission are needed for a call. Turn them on in iOS Settings.');
      return;
    }
    runRef.current = true;
    handlingRef.current = false;
    setNote('');
    setStarted(true);
    startListeningNow();
  };

  const pauseListening = () => {
    runRef.current = false;
    handlingRef.current = false;
    clearRestart();
    stopListening();
    setInterim('');
    goPhase('idle');
    setNote('Paused. Tap Start talking to resume.');
  };

  const onMic = () => {
    if (phaseRef.current === 'listening') {
      pauseListening();
      return;
    }
    if (phaseRef.current === 'thinking' || phaseRef.current === 'speaking') {
      stopSpeaking();
      streamRef.current?.abort();
      pauseListening();
      return;
    }
    void begin();
  };

  const endCall = () => {
    stopEverything();
    setStarted(false);
    setPhase('idle');
    setSettingsOpen(false);
    onClose();
  };

  const statusLabel =
    phase === 'listening'
      ? 'Listening...'
      : phase === 'thinking'
        ? 'Thinking...'
        : phase === 'speaking'
          ? 'Speaking...'
          : started
            ? 'On a call'
            : 'Ready when you are';

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={endCall}>
      <View style={styles.root}>
        <CallBackground />

        {/* Header: bear, name, timer, live status */}
        <View style={[styles.header, { paddingTop: insets.top + 18 }]}>
          <View style={styles.bearWrap}>
            <Bear size={116} />
          </View>
          <Text style={styles.name}>{profile.name}</Text>
          <Text style={styles.timer}>{formatTime(seconds)}</Text>
          <View style={styles.statusPill}>
            {phase === 'listening' || phase === 'thinking' || phase === 'speaking' ? <View style={styles.liveDot} /> : null}
            <Text style={styles.statusText}>{statusLabel}</Text>
          </View>
        </View>

        {/* Live conversation bubbles */}
        <ScrollView
          ref={scrollRef}
          style={styles.bubbles}
          contentContainerStyle={styles.bubblesContent}
          showsVerticalScrollIndicator={false}
        >
          {bubbles.length === 0 && !interim ? (
            <Text style={styles.emptyHint}>
              {started ? 'Go ahead, I am listening.' : 'Tap Start talking and talk to Toby like on a phone call.'}
            </Text>
          ) : null}
          {bubbles.map(bubble =>
            bubble.role === 'user' ? (
              <View key={bubble.id} style={[styles.bubbleRow, styles.bubbleRowUser]}>
                <View style={[styles.bubble, styles.userBubble]}>
                  <Text style={styles.userBubbleText}>{bubble.text}</Text>
                </View>
              </View>
            ) : (
              <View key={bubble.id} style={styles.bubbleRow}>
                <View style={styles.bubbleBear}>
                  <Bear size={24} />
                </View>
                <View style={[styles.bubble, styles.tobyBubble]}>
                  <Text style={styles.tobyBubbleText}>{bubble.text || '...'}</Text>
                </View>
              </View>
            ),
          )}
          {interim ? (
            <View style={[styles.bubbleRow, styles.bubbleRowUser]}>
              <View style={[styles.bubble, styles.userBubble, { opacity: 0.65 }]}>
                <Text style={styles.userBubbleText}>{interim}</Text>
              </View>
            </View>
          ) : null}
        </ScrollView>

        {note ? <Text style={styles.note}>{note}</Text> : null}

        {/* Settings popover */}
        {settingsOpen ? (
          <View style={[styles.settingsPanel, { bottom: insets.bottom + 162 }]}>
            <Text style={styles.settingsTitle}>Call settings</Text>
            <View style={styles.settingsRow}>
              <Text style={styles.settingsLabel}>Toby's voice speed</Text>
              <View style={styles.segment}>
                {(['slow', 'normal', 'fast'] as RateChoice[]).map(choice => (
                  <Pressable
                    key={choice}
                    onPress={() => setRateChoice(choice)}
                    style={[styles.segmentItem, rateChoice === choice && styles.segmentItemActive]}
                    accessibilityRole="button"
                    accessibilityLabel={`${RATE_TEXT[choice]} voice speed`}
                  >
                    <Text style={[styles.segmentText, rateChoice === choice && styles.segmentTextActive]}>{RATE_TEXT[choice]}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
            <View style={styles.settingsRow}>
              <View style={{ flex: 1, paddingRight: 12 }}>
                <Text style={styles.settingsLabel}>Hands-free</Text>
                <Text style={styles.settingsHint}>Listen again right after Toby speaks.</Text>
              </View>
              <Switch
                value={handsFree}
                onValueChange={setHandsFree}
                trackColor={{ false: 'rgba(255,255,255,0.18)', true: C.accentDeep }}
                thumbColor="#FFFFFF"
                accessibilityLabel="Hands-free turn taking"
              />
            </View>
          </View>
        ) : null}

        {/* Bottom controls */}
        <View style={[styles.controls, { paddingBottom: insets.bottom + 16 }]}>
          {phase === 'idle' ? (
            <Pressable
              onPress={() => void begin()}
              style={({ pressed }) => [styles.startBtn, pressed && { opacity: 0.85, transform: [{ scale: 0.98 }] }]}
              accessibilityRole="button"
              accessibilityLabel="Start talking"
            >
              <Icon name="mic" size={17} color="#1B1206" />
              <Text style={styles.startBtnText}>Start talking</Text>
            </Pressable>
          ) : null}

          <View style={styles.buttonRow}>
            <View style={styles.sideSlot}>
              <Pressable
                onPress={() => setSettingsOpen(v => !v)}
                style={({ pressed }) => [styles.gearBtn, pressed && { opacity: 0.7 }]}
                accessibilityRole="button"
                accessibilityLabel="Call settings"
                hitSlop={10}
              >
                <Icon name="gear" size={17} color={C.sub} />
              </Pressable>
            </View>

            <View style={styles.centerSlot}>
              <View style={styles.micWrap}>
                {phase === 'listening' ? (
                  <Animated.View style={[styles.micRing, { transform: [{ scale: pulse }] }]} pointerEvents="none" />
                ) : null}
                <Pressable
                  onPress={onMic}
                  style={({ pressed }) => [styles.micBtn, phase === 'listening' && styles.micBtnActive, pressed && { opacity: 0.8 }]}
                  accessibilityRole="button"
                  accessibilityLabel={phase === 'listening' ? 'Pause listening' : 'Talk to Toby'}
                >
                  <Icon name={phase === 'listening' ? 'mic' : 'micOff'} size={22} color={phase === 'listening' ? '#1B1206' : C.text} />
                </Pressable>
              </View>
            </View>

            <View style={[styles.sideSlot, { alignItems: 'flex-end' }]}>
              <Pressable
                onPress={endCall}
                style={({ pressed }) => [styles.endBtn, pressed && { opacity: 0.85, transform: [{ scale: 0.96 }] }]}
                accessibilityRole="button"
                accessibilityLabel="End call"
              >
                <Icon name="phoneDown" size={24} color="#FFFFFF" />
              </Pressable>
            </View>
          </View>
          <Text style={styles.footerHint}>
            {phase === 'listening' ? 'Listening. Speak, then pause.' : phase === 'thinking' ? 'Toby is thinking...' : phase === 'speaking' ? 'Toby is answering out loud.' : 'Toby hears you, answers out loud, then listens again.'}
          </Text>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000000' },
  header: { alignItems: 'center', paddingHorizontal: 24 },
  bearWrap: {
    borderRadius: 60, shadowColor: '#FFB25C', shadowOpacity: 0.35, shadowRadius: 28, shadowOffset: { width: 0, height: 6 },
  },
  name: { color: C.text, fontSize: 30, fontWeight: '800', marginTop: 12, letterSpacing: 0.2 },
  timer: { color: C.sub, fontSize: 16, fontVariant: ['tabular-nums'], marginTop: 4, letterSpacing: 1 },
  statusPill: {
    flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 12, paddingHorizontal: 14, paddingVertical: 7,
    borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.07)', borderWidth: StyleSheet.hairlineWidth, borderColor: C.border,
  },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: C.accent },
  statusText: { color: C.text, fontSize: 14, fontWeight: '600' },
  bubbles: { flex: 1, marginTop: 14 },
  bubblesContent: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 18, gap: 10, flexGrow: 1 },
  emptyHint: { color: C.faint, fontSize: 14.5, lineHeight: 21, textAlign: 'center', marginTop: 36, paddingHorizontal: 28 },
  bubbleRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, alignSelf: 'flex-start', maxWidth: '88%' },
  bubbleRowUser: { alignSelf: 'flex-end' },
  bubbleBear: { width: 24, height: 24, borderRadius: 12, overflow: 'hidden', marginBottom: 2 },
  bubble: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 20 },
  userBubble: { backgroundColor: C.accentSoft, borderWidth: StyleSheet.hairlineWidth, borderColor: C.accentLine, borderBottomRightRadius: 6 },
  tobyBubble: { backgroundColor: 'rgba(255,255,255,0.09)', borderWidth: StyleSheet.hairlineWidth, borderColor: C.border, borderBottomLeftRadius: 6 },
  userBubbleText: { color: C.text, fontSize: 16, lineHeight: 22 },
  tobyBubbleText: { color: C.text, fontSize: 16, lineHeight: 22 },
  note: { color: '#FFC98F', fontSize: 13.5, lineHeight: 19, textAlign: 'center', paddingHorizontal: 26, marginBottom: 4 },
  settingsPanel: {
    position: 'absolute', left: 18, right: 18, borderRadius: 22, padding: 16,
    backgroundColor: 'rgba(30,26,23,0.96)', borderWidth: StyleSheet.hairlineWidth, borderColor: C.borderStrong,
  },
  settingsTitle: { color: C.text, fontSize: 15, fontWeight: '700', marginBottom: 10 },
  settingsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 },
  settingsLabel: { color: C.text, fontSize: 15, fontWeight: '600' },
  settingsHint: { color: C.sub, fontSize: 12.5, marginTop: 2, lineHeight: 17 },
  segment: { flexDirection: 'row', backgroundColor: 'rgba(255,255,255,0.07)', borderRadius: 999, padding: 3 },
  segmentItem: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 },
  segmentItemActive: { backgroundColor: C.accent },
  segmentText: { color: C.sub, fontSize: 13, fontWeight: '600' },
  segmentTextActive: { color: '#1B1206', fontWeight: '700' },
  controls: { paddingHorizontal: 20, alignItems: 'center' },
  startBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.accent,
    paddingHorizontal: 30, height: 54, borderRadius: 999, marginBottom: 18,
    shadowColor: '#FFB25C', shadowOpacity: 0.4, shadowRadius: 18, shadowOffset: { width: 0, height: 6 },
  },
  startBtnText: { color: '#1B1206', fontSize: 17.5, fontWeight: '800' },
  buttonRow: { flexDirection: 'row', alignItems: 'center', width: '100%' },
  sideSlot: { flex: 1, justifyContent: 'center' },
  centerSlot: { alignItems: 'center', justifyContent: 'center' },
  micWrap: { width: 72, height: 72, alignItems: 'center', justifyContent: 'center' },
  micRing: { position: 'absolute', width: 66, height: 66, borderRadius: 33, backgroundColor: 'rgba(255,178,92,0.22)' },
  micBtn: {
    width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.12)', borderWidth: StyleSheet.hairlineWidth, borderColor: C.borderStrong,
  },
  micBtnActive: { backgroundColor: C.accent, borderColor: C.accent },
  gearBtn: {
    width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.07)', borderWidth: StyleSheet.hairlineWidth, borderColor: C.border,
  },
  endBtn: {
    width: 68, height: 68, borderRadius: 34, alignItems: 'center', justifyContent: 'center', backgroundColor: C.red,
    shadowColor: C.red, shadowOpacity: 0.45, shadowRadius: 18, shadowOffset: { width: 0, height: 6 },
  },
  footerHint: { color: C.faint, fontSize: 12.5, textAlign: 'center', marginTop: 16, paddingHorizontal: 16 },
});

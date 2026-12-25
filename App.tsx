/** Toby: a general AI agent with his own computer. */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, Animated, FlatList, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlurView } from 'expo-blur';
import * as Haptics from 'expo-haptics';
import * as SplashScreen from 'expo-splash-screen';
import { fetch as expoFetch } from 'expo/fetch';
import { C } from './src/theme';
import { Icon } from './src/Icon';
import { Bear } from './src/Bear';
import { GlassButton, GlassSurface } from './src/NativeGlass';
import { Onboarding } from './src/Onboarding';
import { StepTrail, TypingCursor } from './src/StepTrail';
import { MessageActions } from './src/MessageActions';
import { CallScreen } from './src/CallScreen';
import { ProfileSheet } from './src/ProfileSheet';
import { PreviewSheet } from './src/PreviewSheet';
import { Markdown } from './src/Markdown';
import { agentReducer, initialAgentState, type AgentAction } from './src/agent';
import { continueAnswer, runAgent } from './src/runner';
import type { FetchLike, HistoryTurn } from './src/api';
import { emptyWorkspace, newId, titleFromText } from './src/types';
import type { BotProfile, Chat, ChatApp, ChatMessage, Routine, WorkspaceFile, WorkspaceRun } from './src/types';
import {
  DEFAULT_PROFILE, STARTER_PROMPTS,
  loadChats, loadOnboarded, loadProfile, loadRoutines, makeDemoChat, markDemoSeeded, saveChats, saveOnboarded, saveProfile, saveRoutines, shouldSeedDemo,
} from './src/storage';
import {
  abortListening, ensureMicPermission, recognitionErrorMessage, startListening, stopListening, useSpeechRecognitionEvent,
} from './src/speech';
import { speakAnswer, stopSpeaking } from './src/voice';
import { ensureNotificationPermission, notifyFinished } from './src/notify';

const appFetch: FetchLike = (url, init) => (expoFetch as any)(url, init);

type Busy = { chatId: string; msgId: string; controller: AbortController };

const localDay = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

function makeUserMessage(text: string): ChatMessage {
  return { id: newId(), role: 'user', text, createdAt: new Date().toISOString(), steps: [], thoughts: [], status: 'done' };
}

function upsertFile(files: WorkspaceFile[], file: WorkspaceFile): WorkspaceFile[] {
  return files.some(f => f.name === file.name) ? files.map(f => (f.name === file.name ? file : f)) : [...files, file];
}

function upsertRun(runs: WorkspaceRun[], run: WorkspaceRun): WorkspaceRun[] {
  return runs.some(r => r.id === run.id) ? runs.map(r => (r.id === run.id ? run : r)) : [...runs, run];
}

/** Apply one agent action to the assistant message with `msgId` inside a chat. */
function applyAgentAction(chat: Chat, msgId: string, action: AgentAction): Chat {
  const index = chat.messages.findIndex(m => m.id === msgId);
  const base: ChatMessage =
    index >= 0
      ? chat.messages[index]!
      : action.type === 'start'
        ? action.message
        : { id: msgId, role: 'assistant', text: '', createdAt: new Date().toISOString(), steps: [], thoughts: [], status: 'thinking' };
  const next = agentReducer(initialAgentState(base), action).message;
  const messages = index >= 0 ? chat.messages.map(m => (m.id === msgId ? next : m)) : [...chat.messages, next];
  return { ...chat, messages, updatedAt: new Date().toISOString() };
}

function Root() {
  const insets = useSafeAreaInsets();
  const [ready, setReady] = useState(false);
  const [onboarded, setOnboarded] = useState(false);
  const [chats, setChats] = useState<Chat[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [profile, setProfile] = useState<BotProfile>(DEFAULT_PROFILE);
  const [routines, setRoutines] = useState<Routine[]>([]);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [callOpen, setCallOpen] = useState(false);
  const [callDemo, setCallDemo] = useState(false);
  const [preview, setPreview] = useState<ChatApp | null>(null);
  const [composer, setComposer] = useState('');
  const [busy, setBusy] = useState<Busy | null>(null);
  const [continuingId, setContinuingId] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [composerListening, setComposerListening] = useState(false);
  const [voiceNote, setVoiceNote] = useState('');
  const [scrollTick, setScrollTick] = useState(0);

  const chatsRef = useRef(chats);
  chatsRef.current = chats;
  const profileRef = useRef(profile);
  profileRef.current = profile;
  const routinesRef = useRef(routines);
  routinesRef.current = routines;
  const currentIdRef = useRef(currentId);
  currentIdRef.current = currentId;
  const busyRef = useRef<Busy | null>(null);
  const contRef = useRef<AbortController | null>(null);
  const composerListeningRef = useRef(false);
  const composerRestartRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const listRef = useRef<FlatList<ChatMessage>>(null);
  const sidebarAnim = useRef(new Animated.Value(0)).current;
  const firstSave = useRef(true);

  const updateChat = (chatId: string, fn: (chat: Chat) => Chat) => {
    setChats(prev => prev.map(c => (c.id === chatId ? fn(c) : c)));
  };

  // ---- Load local data and seed the demo chat once ----
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [storedChats, storedProfile, storedRoutines, wasOnboarded] = await Promise.all([
        loadChats(), loadProfile(), loadRoutines(), loadOnboarded(),
      ]);
      if (cancelled) return;
      let list = storedChats;
      if (await shouldSeedDemo()) {
        await markDemoSeeded();
        if (!list.some(c => c.id === 'demo-chat')) list = [makeDemoChat(), ...list];
      }
      setChats(list);
      setCurrentId(wasOnboarded ? (list[0]?.id ?? null) : null);
      setProfile(storedProfile);
      setRoutines(storedRoutines);
      setOnboarded(wasOnboarded);
      setReady(true);
      SplashScreen.hideAsync().catch(() => undefined);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // ---- Save chats (debounced) ----
  useEffect(() => {
    if (!ready) return;
    if (firstSave.current) {
      firstSave.current = false;
      return;
    }
    const timer = setTimeout(() => {
      saveChats(chats).catch(() => undefined);
    }, 250);
    return () => clearTimeout(timer);
  }, [chats, ready]);

  // ---- Cleanup on unmount ----
  useEffect(() => {
    return () => {
      stopSpeaking();
      abortListening();
      busyRef.current?.controller.abort();
      contRef.current?.abort();
      if (composerRestartRef.current) clearTimeout(composerRestartRef.current);
    };
  }, []);

  // ---- Sidebar slide animation ----
  useEffect(() => {
    if (!sidebarOpen) return;
    sidebarAnim.setValue(0);
    Animated.spring(sidebarAnim, { toValue: 1, useNativeDriver: true, speed: 18, bounciness: 0 }).start();
  }, [sidebarOpen, sidebarAnim]);

  // ---- Scroll to end after send or deep link ----
  useEffect(() => {
    if (!scrollTick) return;
    const timer = setTimeout(() => listRef.current?.scrollToEnd({ animated: false }), 650);
    return () => clearTimeout(timer);
  }, [scrollTick]);

  // ---- Profile ----
  const saveProfileSafe = async (next: BotProfile): Promise<boolean> => {
    if (next.notifications && !profileRef.current.notifications) {
      const allowed = await ensureNotificationPermission();
      if (!allowed) return false;
    }
    setProfile(next);
    saveProfile(next).catch(() => undefined);
    return true;
  };

  const updateRoutines = (next: Routine[]) => {
    setRoutines(next);
    saveRoutines(next).catch(() => undefined);
  };

  // ---- Agent runs ----
  const startAgentRun = (args: { chatId: string; text: string; history: ChatMessage[]; assistantId: string; routineId?: string }) => {
    if (busyRef.current || contRef.current) return;
    const controller = new AbortController();
    const busyValue: Busy = { chatId: args.chatId, msgId: args.assistantId, controller };
    busyRef.current = busyValue;
    setBusy(busyValue);
    const dispatch = (action: AgentAction) => {
      setChats(prev => prev.map(c => (c.id === args.chatId ? applyAgentAction(c, args.assistantId, action) : c)));
    };
    void runAgent({
      text: args.text,
      history: args.history,
      chatId: args.chatId,
      messageId: args.assistantId,
      profile: profileRef.current,
      signal: controller.signal,
      dispatch,
      fetchImpl: appFetch,
      onWorkspaceFile: file => {
        updateChat(args.chatId, c => ({ ...c, workspace: { ...c.workspace, files: upsertFile(c.workspace.files, file) } }));
      },
      onWorkspaceRun: run => {
        updateChat(args.chatId, c => ({ ...c, workspace: { ...c.workspace, runs: upsertRun(c.workspace.runs, run) } }));
      },
      onLibrary: item => {
        updateChat(args.chatId, c => ({ ...c, library: c.library.some(l => l.id === item.id) ? c.library : [...c.library, item] }));
      },
      onFinish: () => {
        if (busyRef.current?.controller === controller) {
          busyRef.current = null;
          setBusy(null);
        }
        const p = profileRef.current;
        void notifyFinished(p.notifications, `${p.name} finished`, args.text.slice(0, 90));
        if (args.routineId) {
          const next = routinesRef.current.map(r => (r.id === args.routineId ? { ...r, lastResult: 'Done. Open the chat to read it.' } : r));
          routinesRef.current = next;
          setRoutines(next);
          saveRoutines(next).catch(() => undefined);
        }
      },
    });
  };

  const sendMessage = (raw?: string) => {
    const text = (raw ?? composer).trim();
    if (!text || busyRef.current || contRef.current) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    if (composerListeningRef.current) {
      composerListeningRef.current = false;
      setComposerListening(false);
      stopListening();
    }
    const iso = new Date().toISOString();
    const userMsg = makeUserMessage(text);
    const assistantId = newId();
    const existing = chatsRef.current.find(c => c.id === currentId);
    let chatId: string;
    let prior: ChatMessage[];
    if (!existing) {
      chatId = newId();
      const created: Chat = {
        id: chatId, title: titleFromText(text), createdAt: iso, updatedAt: iso,
        messages: [userMsg], workspace: emptyWorkspace(), library: [],
      };
      setChats(prev => [created, ...prev]);
      setCurrentId(chatId);
      prior = [];
    } else {
      chatId = existing.id;
      prior = existing.messages;
      updateChat(existing.id, c => ({ ...c, messages: [...c.messages, userMsg], updatedAt: iso }));
    }
    setComposer('');
    setVoiceNote('');
    setProfileOpen(false);
    setSidebarOpen(false);
    startAgentRun({ chatId, text, history: prior, assistantId });
    setScrollTick(t => t + 1);
  };

  const stopRun = () => {
    if (contRef.current) {
      contRef.current.abort();
      return;
    }
    busyRef.current?.controller.abort();
  };

  const retryMessage = (chat: Chat, msgId: string) => {
    const index = chat.messages.findIndex(m => m.id === msgId);
    if (index < 1) return;
    let u = index - 1;
    while (u >= 0 && chat.messages[u]!.role !== 'user') u -= 1;
    if (u < 0) return;
    const history = chat.messages.slice(0, u);
    setProfileOpen(false);
    setSidebarOpen(false);
    startAgentRun({ chatId: chat.id, text: chat.messages[u]!.text, history, assistantId: msgId });
    setScrollTick(t => t + 1);
  };

  const continueMessage = (chat: Chat, msgId: string) => {
    if (busyRef.current || contRef.current) return;
    const index = chat.messages.findIndex(m => m.id === msgId);
    if (index < 0) return;
    const message = chat.messages[index]!;
    const history = chat.messages.slice(0, index);
    const controller = new AbortController();
    contRef.current = controller;
    setContinuingId(msgId);
    const dispatch = (action: AgentAction) => {
      setChats(prev => prev.map(c => (c.id === chat.id ? applyAgentAction(c, msgId, action) : c)));
    };
    void continueAnswer({
      history,
      partial: message.text,
      chatId: chat.id,
      profile: profileRef.current,
      signal: controller.signal,
      dispatch,
      fetchImpl: appFetch,
      onFinish: () => {
        if (contRef.current === controller) {
          contRef.current = null;
          setContinuingId(null);
        }
      },
    });
  };

  // ---- Speech output for answers ----
  const toggleSpeak = (message: ChatMessage) => {
    if (speakingId === message.id) {
      stopSpeaking();
      setSpeakingId(null);
      return;
    }
    stopSpeaking();
    const id = message.id;
    setSpeakingId(id);
    speakAnswer(message.text, {
      onDone: () => setSpeakingId(cur => (cur === id ? null : cur)),
      onError: () => setSpeakingId(cur => (cur === id ? null : cur)),
    });
  };

  // ---- Composer voice input ----
  const toggleComposerMic = async () => {
    if (composerListeningRef.current) {
      composerListeningRef.current = false;
      setComposerListening(false);
      stopListening();
      return;
    }
    const allowed = await ensureMicPermission();
    if (!allowed) {
      setVoiceNote('Microphone and speech recognition permission are needed for voice input. Turn them on in iOS Settings.');
      return;
    }
    setVoiceNote('');
    composerListeningRef.current = true;
    setComposerListening(true);
    try {
      startListening('en-US');
    } catch {
      composerListeningRef.current = false;
      setComposerListening(false);
      setVoiceNote('Voice input could not start. Tap the mic to try again.');
    }
  };

  useSpeechRecognitionEvent('result', (event: any) => {
    if (!composerListeningRef.current) return;
    const transcript = event?.results?.[0]?.transcript;
    if (typeof transcript !== 'string') return;
    setComposer(transcript);
    if (event.isFinal) {
      composerListeningRef.current = false;
      setComposerListening(false);
      setComposer(transcript);
    }
  });

  useSpeechRecognitionEvent('error', (event: any) => {
    if (!composerListeningRef.current) return;
    const msg = recognitionErrorMessage(event?.error);
    if (msg) {
      composerListeningRef.current = false;
      setComposerListening(false);
      setVoiceNote(msg);
    }
  });

  useSpeechRecognitionEvent('end', () => {
    if (!composerListeningRef.current) return;
    if (composerRestartRef.current) clearTimeout(composerRestartRef.current);
    composerRestartRef.current = setTimeout(() => {
      if (composerListeningRef.current) {
        try {
          startListening('en-US');
        } catch {
          /* next tap retries */
        }
      }
    }, 400);
  });

  // ---- Chats: new, open, rename, delete ----
  const newChat = () => {
    setCurrentId(null);
    setComposer('');
    setVoiceNote('');
    setSidebarOpen(false);
    setScrollTick(t => t + 1);
  };

  const openChat = (id: string) => {
    setCurrentId(id);
    setSidebarOpen(false);
    setComposer('');
    setVoiceNote('');
    setScrollTick(t => t + 1);
  };

  const renameChat = (chat: Chat) => {
    if (Platform.OS !== 'ios') return;
    Alert.prompt('Rename chat', 'Give this chat a short name.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Save',
        onPress: (value?: string) => {
          const title = (value || '').trim();
          if (title) updateChat(chat.id, c => ({ ...c, title: title.slice(0, 80) }));
        },
      },
    ], 'plain-text', chat.title);
  };

  const deleteChat = (chat: Chat) => {
    Alert.alert('Delete chat?', `"${chat.title}" and its workspace files will be removed from this device.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          if (busyRef.current?.chatId === chat.id) busyRef.current.controller.abort();
          if (currentIdRef.current === chat.id) contRef.current?.abort();
          setChats(prev => prev.filter(c => c.id !== chat.id));
          if (currentIdRef.current === chat.id) setCurrentId(null);
        },
      },
    ]);
  };

  // ---- Routines scheduler (runs while Toby is open) ----
  const runRoutine = (routine: Routine) => {
    if (busyRef.current || contRef.current) return;
    const iso = new Date().toISOString();
    const chatId = newId();
    const userMsg = makeUserMessage(routine.prompt);
    const assistantId = newId();
    const chat: Chat = {
      id: chatId, title: `Routine: ${routine.title}`, createdAt: iso, updatedAt: iso,
      messages: [userMsg], workspace: emptyWorkspace(), library: [],
    };
    const nextRoutines = routinesRef.current.map(r =>
      r.id === routine.id
        ? { ...r, lastRunAt: iso, ...(r.repeat === 'once' ? { doneAt: iso, enabled: false } : {}) }
        : r,
    );
    routinesRef.current = nextRoutines;
    setRoutines(nextRoutines);
    saveRoutines(nextRoutines).catch(() => undefined);
    setChats(prev => [chat, ...prev]);
    setCurrentId(chatId);
    setProfileOpen(false);
    setSidebarOpen(false);
    startAgentRun({ chatId, text: routine.prompt, history: [userMsg], assistantId, routineId: routine.id });
    setScrollTick(t => t + 1);
  };

  useEffect(() => {
    if (!ready) return;
    const check = () => {
      if (busyRef.current || contRef.current) return;
      const now = new Date();
      const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      const today = localDay(now);
      const due = routinesRef.current.find(r => {
        if (!r.enabled) return false;
        if (r.time > hhmm) return false;
        if (r.repeat === 'once' && r.doneAt) return false;
        if (r.lastRunAt) {
          const last = new Date(r.lastRunAt);
          if (!Number.isNaN(last.getTime()) && localDay(last) === today) return false;
        }
        return true;
      });
      if (due) runRoutine(due);
    };
    check();
    const timer = setInterval(check, 20_000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  // ---- Deep links (also used by the simulator screenshot job) ----
  const handleUrl = (url: string) => {
    if (!url) return;
    const lower = url.toLowerCase();
    if (!lower.startsWith('toby://')) return;
    const path = lower.replace('toby://', '').split(/[/?#]/)[0];
    if (path === 'onboarding') {
      setOnboarded(false);
      setSidebarOpen(false);
      setProfileOpen(false);
      setCallOpen(false);
      setPreview(null);
      return;
    }
    if (path === 'home' || path === 'demo') {
      setOnboarded(true);
      saveOnboarded().catch(() => undefined);
      setSidebarOpen(false);
      setProfileOpen(false);
      setCallOpen(false);
      setPreview(null);
      if (path === 'demo') {
        setChats(prev => (prev.some(c => c.id === 'demo-chat') ? prev : [makeDemoChat(), ...prev]));
        setCurrentId('demo-chat');
      }
      setCallDemo(false);
      setScrollTick(t => t + 1);
      return;
    }
    if (path === 'call') {
      setOnboarded(true);
      setSidebarOpen(false);
      setProfileOpen(false);
      setPreview(null);
      setCallDemo(lower.includes('demo=1'));
      setCallOpen(true);
      return;
    }
    if (path === 'profile') {
      setOnboarded(true);
      setSidebarOpen(false);
      setCallOpen(false);
      setPreview(null);
      setProfileOpen(true);
      return;
    }
    if (path === 'sidebar') {
      setOnboarded(true);
      setProfileOpen(false);
      setCallOpen(false);
      setPreview(null);
      setSidebarOpen(true);
    }
  };

  useEffect(() => {
    if (!ready) return;
    Linking.getInitialURL()
      .then(url => {
        if (url) handleUrl(url);
      })
      .catch(() => undefined);
    const sub = Linking.addEventListener('url', event => handleUrl(event.url));
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  // ---- Derived values ----
  const currentChat = chats.find(c => c.id === currentId) || null;
  const sortedChats = useMemo(
    () => [...chats].sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0)),
    [chats],
  );
  const working = Boolean(busy) || Boolean(continuingId);
  const callHistory: HistoryTurn[] = useMemo(
    () =>
      (currentChat?.messages || [])
        .filter(m => m.text.trim() && m.status !== 'error' && m.status !== 'thinking')
        .slice(-8)
        .map(m => ({ role: m.role, text: m.text })),
    [currentChat],
  );

  if (!ready) {
    return (
      <View style={styles.boot}>
        <StatusBar style="light" />
        <Bear size={88} />
        <ActivityIndicator color={C.accent} style={{ marginTop: 18 }} />
      </View>
    );
  }

  if (!onboarded) {
    return (
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        <StatusBar style="light" />
        <Onboarding
          onStart={prompt => {
            setOnboarded(true);
            saveOnboarded().catch(() => undefined);
            setCurrentId(null);
            if (prompt) setTimeout(() => sendMessage(prompt), 80);
          }}
        />
      </View>
    );
  }

  const sidebarTranslate = sidebarAnim.interpolate({ inputRange: [0, 1], outputRange: [-340, 0] });

  const renderMessage = ({ item }: { item: ChatMessage }) => {
    if (item.role === 'user') {
      return (
        <View style={styles.userRow}>
          <View style={styles.userBubble}>
            <Text style={styles.userText} selectable>{item.text}</Text>
          </View>
        </View>
      );
    }
    return (
      <View style={styles.assistantBlock}>
        <StepTrail message={item} onOpenApp={app => setPreview(app)} />
        {item.text ? <Markdown text={item.text} color={C.text} /> : null}
        {item.status === 'streaming' ? <TypingCursor /> : null}
        {item.status === 'thinking' && !item.steps.length && !item.thoughts.length ? (
          <Text style={styles.thinkingHint}>Toby is thinking...</Text>
        ) : null}
        <MessageActions
          message={item}
          speaking={speakingId === item.id}
          continuing={continuingId === item.id}
          onSpeak={() => toggleSpeak(item)}
          onContinue={() => {
            const chat = chatsRef.current.find(c => c.id === currentIdRef.current);
            if (chat) continueMessage(chat, item.id);
          }}
          onRetry={() => {
            const chat = chatsRef.current.find(c => c.id === currentIdRef.current);
            if (chat) retryMessage(chat, item.id);
          }}
          onFeedback={(verdict, note) => {
            const id = currentIdRef.current;
            if (!id) return;
            updateChat(id, c => applyAgentAction(c, item.id, { type: 'feedback', verdict, ...(note !== undefined ? { note } : {}) }));
          }}
        />
      </View>
    );
  };

  return (
    <View style={styles.root}>
      <StatusBar style="light" />

      {/* Header */}
      <View style={[styles.header, { paddingTop: insets.top + 4 }]}>
        <GlassButton onPress={() => setSidebarOpen(true)} label="Open chats" width={40} height={40} radius={20}>
          <Icon name="menu" size={17} color={C.text} />
        </GlassButton>
        <Pressable onPress={() => setProfileOpen(true)} style={styles.titleWrap} accessibilityRole="button" accessibilityLabel={`${profile.name} profile`}>
          <Bear size={34} />
          <View style={{ flex: 1, marginLeft: 9 }}>
            <Text style={styles.headerTitle} numberOfLines={1}>{profile.name}</Text>
            <Text style={styles.headerSub} numberOfLines={1}>{working ? 'Working...' : 'GNX Smith · Ready'}</Text>
          </View>
        </Pressable>
        <GlassButton onPress={() => { setCallDemo(false); setCallOpen(true); }} label="Voice call" width={40} height={40} radius={20}>
          <Icon name="phone" size={16} color={C.text} />
        </GlassButton>
        <GlassButton onPress={() => setProfileOpen(true)} label="Bot menu" width={40} height={40} radius={20}>
          <Icon name="ellipsis" size={17} color={C.text} />
        </GlassButton>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <FlatList
          ref={listRef}
          data={currentChat?.messages ?? []}
          keyExtractor={m => m.id}
          renderItem={renderMessage}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: false })}
          ListEmptyComponent={
            <View style={styles.home}>
              <View style={styles.homeBear}>
                <Bear size={96} />
              </View>
              <Text style={styles.homeTitle}>Hi, I'm {profile.name}</Text>
              <Text style={styles.homeSub}>What should we do today? I can research, draw, write, run code or build an app for you.</Text>
              <View style={styles.starters}>
                {STARTER_PROMPTS.map(prompt => (
                  <Pressable
                    key={prompt}
                    onPress={() => sendMessage(prompt)}
                    style={({ pressed }) => [styles.starterChip, pressed && { backgroundColor: C.cardPressed }]}
                    accessibilityRole="button"
                    accessibilityLabel={prompt}
                  >
                    <Text style={styles.starterText}>{prompt}</Text>
                    <Icon name="chevronRight" size={12} color={C.faint} />
                  </Pressable>
                ))}
              </View>
            </View>
          }
        />

        {/* Composer */}
        <View style={[styles.composerWrap, { paddingBottom: Math.max(insets.bottom, 10) }]}>
          {voiceNote ? <Text style={styles.voiceNote}>{voiceNote}</Text> : null}
          {composerListening ? <Text style={styles.listeningNote}>Listening... tap the mic to stop</Text> : null}
          <GlassSurface radius={28} style={styles.composerBar}>
            <Pressable
              onPress={() => void toggleComposerMic()}
              style={[styles.composerMic, composerListening && { backgroundColor: C.accentSoft }]}
              accessibilityRole="button"
              accessibilityLabel={composerListening ? 'Stop voice input' : 'Voice input'}
              hitSlop={6}
            >
              <Icon name="mic" size={19} color={composerListening ? C.accent : C.sub} />
            </Pressable>
            <TextInput
              value={composer}
              onChangeText={setComposer}
              placeholder="Ask Toby anything..."
              placeholderTextColor={C.faint}
              style={styles.composerInput}
              multiline
              maxLength={4000}
              accessibilityLabel="Message Toby"
            />
            <Pressable
              onPress={working ? stopRun : () => sendMessage()}
              style={[styles.sendBtn, working && styles.sendBtnStop, !working && !composer.trim() && { opacity: 0.55 }]}
              accessibilityRole="button"
              accessibilityLabel={working ? 'Stop' : 'Send'}
              hitSlop={4}
            >
              <Icon name={working ? 'stop' : 'send'} size={working ? 14 : 18} color="#1B1206" />
            </Pressable>
          </GlassSurface>
        </View>
      </KeyboardAvoidingView>

      {/* Chat sidebar */}
      <Modal visible={sidebarOpen} transparent animationType="none" onRequestClose={() => setSidebarOpen(false)}>
        <View style={{ flex: 1 }}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setSidebarOpen(false)} accessibilityLabel="Close chats">
            <BlurView intensity={22} tint="dark" style={StyleSheet.absoluteFill} />
            <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.55)' }]} />
          </Pressable>
          <Animated.View
            style={[
              styles.sidebar,
              { paddingTop: insets.top + 14, paddingBottom: insets.bottom + 14, transform: [{ translateX: sidebarTranslate }] },
            ]}
          >
            <View style={styles.sidebarHead}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
                <Bear size={32} />
                <Text style={styles.sidebarTitle}>{profile.name}</Text>
              </View>
              <Pressable onPress={() => setSidebarOpen(false)} style={styles.sidebarClose} accessibilityRole="button" accessibilityLabel="Close chats" hitSlop={8}>
                <Icon name="close" size={15} color={C.sub} />
              </Pressable>
            </View>

            <Pressable onPress={newChat} style={({ pressed }) => [styles.newChatBtn, pressed && { opacity: 0.85 }]} accessibilityRole="button" accessibilityLabel="New chat">
              <Icon name="plus" size={16} color={C.text} />
              <Text style={styles.newChatText}>New chat</Text>
            </Pressable>

            <Text style={styles.sidebarLabel}>CHATS</Text>
            <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 4, paddingBottom: 12 }}>
              {sortedChats.length === 0 ? (
                <Text style={styles.sidebarEmpty}>No chats yet. Tap New chat to start one.</Text>
              ) : (
                sortedChats.map(chat => {
                  const active = chat.id === currentId;
                  return (
                    <View key={chat.id} style={[styles.chatRow, active && styles.chatRowActive]}>
                      <Pressable onPress={() => openChat(chat.id)} style={{ flex: 1, paddingVertical: 4 }} accessibilityRole="button" accessibilityLabel={`Open chat ${chat.title}`}>
                        <Text style={styles.chatTitle} numberOfLines={1}>{chat.title}</Text>
                        <Text style={styles.chatSub} numberOfLines={1}>
                          {chat.messages.filter(m => m.role === 'assistant' && m.text.trim()).length} answers
                          {chat.workspace.files.length ? ` · ${chat.workspace.files.length} files` : ''}
                        </Text>
                      </Pressable>
                      <Pressable onPress={() => renameChat(chat)} style={styles.chatIconBtn} accessibilityRole="button" accessibilityLabel={`Rename chat ${chat.title}`} hitSlop={6}>
                        <Icon name="pencil" size={14} color={C.sub} />
                      </Pressable>
                      <Pressable onPress={() => deleteChat(chat)} style={styles.chatIconBtn} accessibilityRole="button" accessibilityLabel={`Delete chat ${chat.title}`} hitSlop={6}>
                        <Icon name="trash" size={14} color={C.sub} />
                      </Pressable>
                    </View>
                  );
                })
              )}
            </ScrollView>
            <Text style={styles.sidebarFoot}>Toby 1.0.0 · GNX Smith by Genex</Text>
          </Animated.View>
        </View>
      </Modal>

      {/* Bot profile sheet */}
      <ProfileSheet
        visible={profileOpen}
        onClose={() => setProfileOpen(false)}
        profile={profile}
        onSaveProfile={saveProfileSafe}
        chats={chats}
        currentChatId={currentId}
        routines={routines}
        onSaveRoutines={updateRoutines}
        onOpenApp={app => {
          setProfileOpen(false);
          setPreview(app);
        }}
      />

      {/* Voice call */}
      <CallScreen
        visible={callOpen}
        profile={profile}
        chatId={currentId || 'toby-call'}
        history={callHistory}
        demo={callDemo}
        onClose={() => {
          setCallOpen(false);
          setCallDemo(false);
        }}
        fetchImpl={appFetch}
      />

      {/* Lurk app preview */}
      <PreviewSheet app={preview} onClose={() => setPreview(null)} />
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <Root />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  boot: { flex: 1, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center' },
  root: { flex: 1, backgroundColor: C.bg },
  header: {
    flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.06)',
  },
  titleWrap: { flex: 1, flexDirection: 'row', alignItems: 'center', minHeight: 40, marginLeft: 2 },
  headerTitle: { color: C.text, fontSize: 17.5, fontWeight: '800', letterSpacing: 0.1 },
  headerSub: { color: C.sub, fontSize: 12, marginTop: 1 },
  listContent: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 26, flexGrow: 1 },
  userRow: { alignItems: 'flex-end', marginBottom: 18, marginTop: 4 },
  userBubble: {
    maxWidth: '86%', backgroundColor: C.bubble, borderWidth: StyleSheet.hairlineWidth, borderColor: C.bubbleLine,
    paddingHorizontal: 15, paddingVertical: 11, borderRadius: 22, borderBottomRightRadius: 7,
  },
  userText: { color: C.text, fontSize: 16.5, lineHeight: 23 },
  assistantBlock: { marginBottom: 24, alignSelf: 'stretch' },
  thinkingHint: { color: C.sub, fontSize: 15, marginBottom: 8 },
  home: { flex: 1, alignItems: 'center', paddingTop: 28, paddingHorizontal: 6 },
  homeBear: {
    borderRadius: 60, shadowColor: '#FFB25C', shadowOpacity: 0.35, shadowRadius: 24, shadowOffset: { width: 0, height: 6 },
  },
  homeTitle: { color: C.text, fontSize: 27, fontWeight: '800', marginTop: 18, letterSpacing: -0.2 },
  homeSub: { color: C.sub, fontSize: 15.5, lineHeight: 22.5, textAlign: 'center', marginTop: 8, paddingHorizontal: 8 },
  starters: { width: '100%', gap: 8, marginTop: 24 },
  starterChip: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, minHeight: 50,
    paddingHorizontal: 15, paddingVertical: 11, borderRadius: 18, backgroundColor: C.card,
    borderWidth: StyleSheet.hairlineWidth, borderColor: C.border,
  },
  starterText: { color: C.text, fontSize: 15, lineHeight: 20, flex: 1 },
  composerWrap: { paddingHorizontal: 12, paddingTop: 6 },
  voiceNote: { color: '#FFC98F', fontSize: 13, lineHeight: 18, textAlign: 'center', marginBottom: 7, paddingHorizontal: 10 },
  listeningNote: { color: C.accent, fontSize: 13, fontWeight: '600', textAlign: 'center', marginBottom: 7 },
  composerBar: {
    flexDirection: 'row', alignItems: 'flex-end', paddingLeft: 6, paddingRight: 6, paddingVertical: 6,
    borderRadius: 28, minHeight: 54, borderWidth: StyleSheet.hairlineWidth, borderColor: C.borderStrong, overflow: 'hidden',
  },
  composerMic: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  composerInput: {
    flex: 1, color: C.text, fontSize: 16.5, lineHeight: 22, paddingHorizontal: 8, paddingTop: 10, paddingBottom: 10,
    maxHeight: 118, minHeight: 40,
  },
  sendBtn: {
    width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: C.accent, marginLeft: 2,
  },
  sendBtnStop: { backgroundColor: C.accent },
  sidebar: {
    position: 'absolute', left: 0, top: 0, bottom: 0, width: 318, paddingHorizontal: 16,
    backgroundColor: 'rgba(20,18,17,0.97)', borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: C.borderStrong,
  },
  sidebarHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 },
  sidebarTitle: { color: C.text, fontSize: 22, fontWeight: '800' },
  sidebarClose: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: C.card },
  newChatBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 48, borderRadius: 24,
    backgroundColor: C.accentSoft, borderWidth: StyleSheet.hairlineWidth, borderColor: C.accentLine,
  },
  newChatText: { color: C.text, fontSize: 16.5, fontWeight: '700' },
  sidebarLabel: { color: C.faint, fontSize: 11.5, fontWeight: '700', letterSpacing: 1.1, marginTop: 20, marginBottom: 8, marginLeft: 4 },
  sidebarEmpty: { color: C.sub, fontSize: 14, lineHeight: 20, padding: 10 },
  chatRow: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingLeft: 12, paddingRight: 6, paddingVertical: 9, borderRadius: 15 },
  chatRowActive: { backgroundColor: C.accentSoft, borderWidth: StyleSheet.hairlineWidth, borderColor: C.accentLine },
  chatTitle: { color: C.text, fontSize: 15.5, fontWeight: '600' },
  chatSub: { color: C.sub, fontSize: 12.5, marginTop: 2 },
  chatIconBtn: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  sidebarFoot: { color: C.faint, fontSize: 12, textAlign: 'center', marginTop: 6 },
});

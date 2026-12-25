/** Bot profile sheet: Edit, Library, Computer, Routines and Notifications. */
import React, { useEffect, useMemo, useState } from 'react';
import {
  Image, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View,
} from 'react-native';
import { BlurView } from 'expo-blur';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Bear, CozyCabinArt } from './Bear';
import { C } from './theme';
import { Icon, type IconName } from './Icon';
import { newId } from './types';
import type { BotProfile, Chat, ChatApp, LibraryItem, Routine, WorkspaceFile } from './types';

type ViewName = 'home' | 'edit' | 'library' | 'computer' | 'routines' | 'doc' | 'file';
type LibFilter = 'all' | 'app' | 'image' | 'doc';

export type ProfileSheetProps = {
  visible: boolean;
  onClose: () => void;
  profile: BotProfile;
  /** Returns false when the change was refused (for example notification permission was denied). */
  onSaveProfile: (next: BotProfile) => Promise<boolean>;
  chats: Chat[];
  currentChatId: string | null;
  routines: Routine[];
  onSaveRoutines: (next: Routine[]) => void;
  onOpenApp: (app: ChatApp) => void;
};

const PERSONALITY_PRESETS = [
  'Friendly and warm',
  'Direct and brief',
  'Playful with a little humor',
  'Patient teacher',
];

const mono = Platform.select({ ios: 'Menlo', default: 'monospace' });

function Row({ icon, title, subtitle, onPress, last }: { icon: IconName; title: string; subtitle?: string; onPress: () => void; last?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.row, !last && styles.rowLine, pressed && { backgroundColor: C.cardPressed }]}
      accessibilityRole="button"
      accessibilityLabel={title}
    >
      <View style={styles.rowIcon}>
        <Icon name={icon} size={16} color={C.accent} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.rowTitle}>{title}</Text>
        {subtitle ? <Text style={styles.rowSub}>{subtitle}</Text> : null}
      </View>
      <Icon name="chevronRight" size={13} color={C.faint} />
    </Pressable>
  );
}

function formatDate(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function ProfileSheet({
  visible, onClose, profile, onSaveProfile, chats, currentChatId, routines, onSaveRoutines, onOpenApp,
}: ProfileSheetProps) {
  const insets = useSafeAreaInsets();
  const [view, setView] = useState<ViewName>('home');
  const [nameDraft, setNameDraft] = useState(profile.name);
  const [personalityDraft, setPersonalityDraft] = useState(profile.personality);
  const [libFilter, setLibFilter] = useState<LibFilter>('all');
  const [openDoc, setOpenDoc] = useState<{ title: string; content: string } | null>(null);
  const [openFile, setOpenFile] = useState<WorkspaceFile | null>(null);
  const [notifyNote, setNotifyNote] = useState('');
  const [savedNote, setSavedNote] = useState('');
  const [routineForm, setRoutineForm] = useState(false);
  const [rTitle, setRTitle] = useState('');
  const [rPrompt, setRPrompt] = useState('');
  const [rTime, setRTime] = useState('08:00');
  const [rRepeat, setRRepeat] = useState<'daily' | 'once'>('daily');
  const [rError, setRError] = useState('');

  useEffect(() => {
    if (!visible) return;
    setView('home');
    setNameDraft(profile.name);
    setPersonalityDraft(profile.personality);
    setNotifyNote('');
    setSavedNote('');
    setRoutineForm(false);
    setRError('');
  }, [visible, profile.name, profile.personality]);

  const library = useMemo(() => {
    const items: Array<LibraryItem & { chatTitle: string }> = [];
    for (const chat of chats) {
      for (const item of chat.library || []) {
        items.push({ ...item, chatTitle: chat.title });
      }
    }
    items.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
    return items;
  }, [chats]);

  const filteredLibrary = libFilter === 'all' ? library : library.filter(item => item.kind === libFilter);
  const currentChat = chats.find(c => c.id === currentChatId) || null;
  const runningTasks = currentChat
    ? currentChat.messages.flatMap(m => m.steps.filter(s => s.status === 'running').map(s => `${s.title}${s.detail ? `: ${s.detail}` : ''}`))
    : [];

  const goBack = () => {
    if (view === 'doc') setView('library');
    else if (view === 'file') setView('computer');
    else setView('home');
  };

  const toggleNotifications = async (next: boolean) => {
    const ok = await onSaveProfile({ ...profile, notifications: next });
    if (!ok) {
      setNotifyNote('Allow notifications for Toby in iOS Settings to turn this on.');
    } else {
      setNotifyNote(next ? 'On. Toby will tell you when a job finishes or needs input.' : '');
    }
  };

  const saveEdit = async () => {
    const next: BotProfile = {
      ...profile,
      name: nameDraft.trim() || 'Toby',
      personality: personalityDraft.trim() || 'Friendly, warm and direct.',
    };
    await onSaveProfile(next);
    setSavedNote('Saved.');
    setTimeout(() => setSavedNote(''), 1600);
    setView('home');
  };

  const addRoutine = () => {
    const prompt = rPrompt.trim();
    if (!prompt) {
      setRError('Write the task for Toby first.');
      return;
    }
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(rTime.trim())) {
      setRError('Use HH:MM with a 24 hour clock, for example 08:30.');
      return;
    }
    const routine: Routine = {
      id: newId(),
      title: rTitle.trim() || 'Routine',
      prompt,
      time: rTime.trim(),
      repeat: rRepeat,
      enabled: true,
    };
    onSaveRoutines([...routines, routine]);
    setRTitle('');
    setRPrompt('');
    setRTime('08:00');
    setRRepeat('daily');
    setRError('');
    setRoutineForm(false);
  };

  const subHeader = (title: string) => (
    <View style={styles.subHead}>
      <Pressable onPress={goBack} style={styles.backBtn} accessibilityRole="button" accessibilityLabel="Back" hitSlop={8}>
        <Icon name="chevronLeft" size={16} color={C.accent} />
        <Text style={styles.backText}>Back</Text>
      </Pressable>
      <Text style={styles.subTitle} numberOfLines={1}>{title}</Text>
      <View style={{ width: 66 }} />
    </View>
  );

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.modalRoot} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close profile">
          <BlurView intensity={26} tint="dark" style={StyleSheet.absoluteFill} />
          <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.5)' }]} />
        </Pressable>

        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 12) + 6 }]}>
          <View style={styles.handle} />
          <ScrollView contentContainerStyle={styles.sheetContent} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            {/* HOME */}
            {view === 'home' ? (
              <>
                <View style={styles.profileHead}>
                  <Bear size={54} />
                  <View style={{ flex: 1, marginLeft: 12 }}>
                    <Text style={styles.profileName}>{profile.name}</Text>
                    <Text style={styles.profileSub}>Your Genex agent · GNX Smith</Text>
                  </View>
                  <Pressable onPress={onClose} style={styles.closeBtn} accessibilityRole="button" accessibilityLabel="Close profile">
                    <Icon name="close" size={15} color={C.sub} />
                  </Pressable>
                </View>

                <Text style={styles.sectionLabel}>BOT</Text>
                <View style={styles.card}>
                  <Row icon="pencil" title="Edit" subtitle="Name and personality" onPress={() => setView('edit')} />
                  <Row icon="library" title="Library" subtitle={`${library.length} item${library.length === 1 ? '' : 's'} Toby made`} onPress={() => setView('library')} />
                  <Row icon="laptop" title="Computer" subtitle="Workspace files and running tasks" onPress={() => setView('computer')} />
                  <Row icon="clock" title="Routines" subtitle="Scheduled tasks that run on their own" onPress={() => setView('routines')} />
                  <View style={[styles.row, { alignItems: 'flex-start' }]}>
                    <View style={styles.rowIcon}>
                      <Icon name="bell" size={16} color={C.accent} />
                    </View>
                    <View style={{ flex: 1, paddingRight: 10 }}>
                      <Text style={styles.rowTitle}>Notifications</Text>
                      <Text style={styles.rowSub}>Get notified when this Bot finishes or needs input</Text>
                      {notifyNote ? <Text style={styles.rowNote}>{notifyNote}</Text> : null}
                    </View>
                    <Switch
                      value={profile.notifications}
                      onValueChange={next => void toggleNotifications(next)}
                      trackColor={{ false: 'rgba(255,255,255,0.18)', true: C.accentDeep }}
                      thumbColor="#FFFFFF"
                      accessibilityLabel="Notifications"
                    />
                  </View>
                </View>

                <Text style={styles.sectionLabel}>ABOUT</Text>
                <View style={styles.card}>
                  <View style={[styles.row, { alignItems: 'flex-start' }]}>
                    <View style={styles.rowIcon}>
                      <Icon name="sparkles" size={16} color={C.accent} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.rowTitle}>GNX Smith by Genex</Text>
                      <Text style={styles.rowSub}>Toby plans the work, uses his tools, and writes answers with GNX Smith. Version 1.0.0.</Text>
                    </View>
                  </View>
                </View>
              </>
            ) : null}

            {/* EDIT */}
            {view === 'edit' ? (
              <>
                {subHeader('Edit')}
                <Text style={styles.fieldLabel}>NAME</Text>
                <TextInput
                  value={nameDraft}
                  onChangeText={setNameDraft}
                  placeholder="Toby"
                  placeholderTextColor={C.faint}
                  style={styles.input}
                  maxLength={30}
                  accessibilityLabel="Bot name"
                />
                <Text style={styles.fieldLabel}>PERSONALITY</Text>
                <TextInput
                  value={personalityDraft}
                  onChangeText={setPersonalityDraft}
                  placeholder="How should Toby talk and answer?"
                  placeholderTextColor={C.faint}
                  style={[styles.input, styles.inputMultiline]}
                  multiline
                  maxLength={500}
                  textAlignVertical="top"
                  accessibilityLabel="Personality"
                />
                <View style={styles.presetRow}>
                  {PERSONALITY_PRESETS.map(preset => (
                    <Pressable
                      key={preset}
                      onPress={() => setPersonalityDraft(preset)}
                      style={({ pressed }) => [styles.preset, pressed && { opacity: 0.75 }]}
                      accessibilityRole="button"
                      accessibilityLabel={`Personality preset ${preset}`}
                    >
                      <Text style={styles.presetText}>{preset}</Text>
                    </Pressable>
                  ))}
                </View>
                <Text style={styles.help}>Toby adds this to every request to GNX Smith, so your answers keep this style.</Text>
                <Pressable onPress={() => void saveEdit()} style={({ pressed }) => [styles.primaryBtn, pressed && { opacity: 0.85 }]} accessibilityRole="button" accessibilityLabel="Save profile">
                  <Text style={styles.primaryBtnText}>Save</Text>
                </Pressable>
                {savedNote ? <Text style={styles.savedNote}>{savedNote}</Text> : null}
              </>
            ) : null}

            {/* LIBRARY */}
            {view === 'library' ? (
              <>
                {subHeader('Library')}
                <Text style={styles.help}>Everything Toby made for you: apps from Lurk, images from GNX Image and saved documents.</Text>
                <View style={styles.chips}>
                  {(['all', 'app', 'image', 'doc'] as LibFilter[]).map(filter => (
                    <Pressable
                      key={filter}
                      onPress={() => setLibFilter(filter)}
                      style={[styles.chip, libFilter === filter && styles.chipActive]}
                      accessibilityRole="button"
                      accessibilityLabel={`Show ${filter} items`}
                    >
                      <Text style={[styles.chipText, libFilter === filter && styles.chipTextActive]}>
                        {filter === 'all' ? 'All' : filter === 'app' ? 'Apps' : filter === 'image' ? 'Images' : 'Documents'}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                {filteredLibrary.length === 0 ? (
                  <View style={styles.empty}>
                    <Icon name="library" size={24} color={C.faint} />
                    <Text style={styles.emptyText}>Nothing here yet. Ask Toby to build an app, draw a picture or write a document.</Text>
                  </View>
                ) : (
                  <View style={{ gap: 8 }}>
                    {filteredLibrary.map(item => (
                      <Pressable
                        key={`${item.id}-${item.chatTitle}`}
                        onPress={() => {
                          if (item.kind === 'doc' && item.content) {
                            setOpenDoc({ title: item.title, content: item.content });
                            setView('doc');
                          } else if (item.kind === 'app' && item.url) {
                            onOpenApp({ title: item.title, url: item.url });
                          }
                        }}
                        style={({ pressed }) => [styles.libRow, pressed && { backgroundColor: C.cardPressed }]}
                        accessibilityRole="button"
                        accessibilityLabel={item.title}
                      >
                        {item.kind === 'image' ? (
                          <View style={styles.thumb}>
                            {item.demo ? (
                              <CozyCabinArt />
                            ) : item.url ? (
                              <Image source={{ uri: item.url }} style={StyleSheet.absoluteFill} resizeMode="cover" />
                            ) : null}
                          </View>
                        ) : (
                          <View style={styles.rowIcon}>
                            <Icon name={item.kind === 'app' ? 'bolt' : 'doc'} size={16} color={C.accent} />
                          </View>
                        )}
                        <View style={{ flex: 1 }}>
                          <Text style={styles.libTitle} numberOfLines={1}>{item.title}</Text>
                          <Text style={styles.libSub} numberOfLines={1}>
                            {item.subtitle || (item.kind === 'app' ? 'Built with Lurk' : item.kind === 'doc' ? 'Document' : 'Image')}
                            {item.chatTitle ? ` · ${item.chatTitle}` : ''}
                          </Text>
                        </View>
                        {item.kind === 'app' ? (
                          <View style={styles.libAction}>
                            <Text style={styles.libActionText}>Preview</Text>
                          </View>
                        ) : null}
                      </Pressable>
                    ))}
                  </View>
                )}
              </>
            ) : null}

            {/* DOCUMENT VIEWER */}
            {view === 'doc' && openDoc ? (
              <>
                {subHeader('Document')}
                <Text style={styles.docTitle}>{openDoc.title}</Text>
                <Text style={styles.help}>Saved {formatDate(new Date().toISOString())}. Select the text to copy it.</Text>
                <View style={styles.docBox}>
                  <Text selectable style={styles.docText}>{openDoc.content}</Text>
                </View>
              </>
            ) : null}

            {/* COMPUTER */}
            {view === 'computer' ? (
              <>
                {subHeader('Computer')}
                {!currentChat ? (
                  <View style={styles.empty}>
                    <Icon name="laptop" size={24} color={C.faint} />
                    <Text style={styles.emptyText}>Open or start a chat to see its workspace files and tasks.</Text>
                  </View>
                ) : (
                  <>
                    <Text style={styles.sectionLabel}>RUNNING TASKS</Text>
                    <View style={styles.card}>
                      {runningTasks.length === 0 ? (
                        <Text style={styles.cardEmpty}>No task is running in this chat now.</Text>
                      ) : (
                        runningTasks.map((task, i) => (
                          <View key={i} style={[styles.row, i < runningTasks.length - 1 && styles.rowLine]}>
                            <View style={styles.rowIcon}>
                              <Icon name="laptop" size={16} color={C.accent} />
                            </View>
                            <Text style={styles.rowTitle} numberOfLines={2}>{task}</Text>
                          </View>
                        ))
                      )}
                    </View>

                    <Text style={styles.sectionLabel}>WORKSPACE FILES</Text>
                    <View style={styles.card}>
                      {currentChat.workspace.files.length === 0 ? (
                        <Text style={styles.cardEmpty}>No files yet. When Toby runs a script for this chat, the file is kept here.</Text>
                      ) : (
                        currentChat.workspace.files.map((file, i, arr) => (
                          <Row
                            key={file.name}
                            icon="doc"
                            title={file.name}
                            subtitle={`${file.language} · ${file.content.split('\n').length} lines · ${formatDate(file.createdAt)}`}
                            last={i === arr.length - 1}
                            onPress={() => {
                              setOpenFile(file);
                              setView('file');
                            }}
                          />
                        ))
                      )}
                    </View>

                    <Text style={styles.sectionLabel}>RECENT RUNS</Text>
                    <View style={styles.card}>
                      {currentChat.workspace.runs.length === 0 ? (
                        <Text style={styles.cardEmpty}>No runs yet in this chat.</Text>
                      ) : (
                        currentChat.workspace.runs
                          .slice()
                          .reverse()
                          .slice(0, 6)
                          .map((run, i, arr) => (
                            <View key={run.id} style={[styles.runRow, i < arr.length - 1 && styles.rowLine]}>
                              <View style={styles.runHead}>
                                <Icon name={run.status === 'running' ? 'clock' : run.status === 'done' ? 'checkCircle' : 'xCircle'} size={15} color={run.status === 'running' ? C.accent : run.status === 'done' ? C.green : C.red} />
                                <Text style={styles.runTitle} numberOfLines={1}>{run.command}</Text>
                                <Text style={styles.runLang}>{run.language}</Text>
                              </View>
                              {run.output ? <Text style={styles.runOutput} numberOfLines={3}>{run.output}</Text> : null}
                            </View>
                          ))
                      )}
                    </View>
                    <Text style={styles.help}>Each chat has its own workspace. Files stay on this device. Scripts run on a cloud computer (Wandbox) and can be Python, JavaScript or Bash.</Text>
                  </>
                )}
              </>
            ) : null}

            {/* FILE VIEWER */}
            {view === 'file' && openFile ? (
              <>
                {subHeader(openFile.name)}
                <Text style={styles.help}>{openFile.language} · {formatDate(openFile.createdAt)} · read only</Text>
                <View style={styles.codeBox}>
                  <Text selectable style={styles.codeText}>{openFile.content}</Text>
                </View>
              </>
            ) : null}

            {/* ROUTINES */}
            {view === 'routines' ? (
              <>
                {subHeader('Routines')}
                <Text style={styles.help}>Routines are scheduled tasks. When the time comes, Toby runs the task on his own and saves the answer in a new chat.</Text>
                {routines.length === 0 ? (
                  <View style={styles.empty}>
                    <Icon name="clock" size={24} color={C.faint} />
                    <Text style={styles.emptyText}>No routines yet. Create one, like a morning news brief at 08:00.</Text>
                  </View>
                ) : (
                  <View style={{ gap: 8, marginTop: 10 }}>
                    {routines.map(routine => (
                      <View key={routine.id} style={styles.routineCard}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                          <View style={styles.rowIcon}>
                            <Icon name="clock" size={16} color={C.accent} />
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.routineTitle} numberOfLines={1}>{routine.title}</Text>
                            <Text style={styles.routineTime}>
                              {routine.repeat === 'daily' ? 'Every day' : 'Once'} at {routine.time}
                              {routine.lastRunAt ? ` · last run ${formatDate(routine.lastRunAt)}` : ''}
                            </Text>
                          </View>
                          <Switch
                            value={routine.enabled}
                            onValueChange={next => onSaveRoutines(routines.map(r => (r.id === routine.id ? { ...r, enabled: next, ...(next ? { doneAt: undefined } : {}) } : r)))}
                            trackColor={{ false: 'rgba(255,255,255,0.18)', true: C.accentDeep }}
                            thumbColor="#FFFFFF"
                            accessibilityLabel={`Enable routine ${routine.title}`}
                          />
                        </View>
                        <Text style={styles.routinePrompt} numberOfLines={2}>{routine.prompt}</Text>
                        <Pressable
                          onPress={() => onSaveRoutines(routines.filter(r => r.id !== routine.id))}
                          style={styles.routineDelete}
                          accessibilityRole="button"
                          accessibilityLabel={`Delete routine ${routine.title}`}
                          hitSlop={8}
                        >
                          <Icon name="trash" size={13} color={C.sub} />
                          <Text style={styles.routineDeleteText}>Delete</Text>
                        </Pressable>
                      </View>
                    ))}
                  </View>
                )}

                {routineForm ? (
                  <View style={styles.formCard}>
                    <Text style={styles.fieldLabel}>TITLE</Text>
                    <TextInput value={rTitle} onChangeText={setRTitle} placeholder="Morning brief" placeholderTextColor={C.faint} style={styles.input} maxLength={40} accessibilityLabel="Routine title" />
                    <Text style={styles.fieldLabel}>TASK FOR TOBY</Text>
                    <TextInput
                      value={rPrompt}
                      onChangeText={setRPrompt}
                      placeholder="Research the top AI news and give me a short brief."
                      placeholderTextColor={C.faint}
                      style={[styles.input, styles.inputMultiline]}
                      multiline
                      maxLength={400}
                      textAlignVertical="top"
                      accessibilityLabel="Routine task"
                    />
                    <Text style={styles.fieldLabel}>TIME (HH:MM)</Text>
                    <TextInput value={rTime} onChangeText={setRTime} placeholder="08:00" placeholderTextColor={C.faint} style={styles.input} maxLength={5} keyboardType="numbers-and-punctuation" accessibilityLabel="Routine time" />
                    <View style={styles.chips}>
                      {(['daily', 'once'] as Array<'daily' | 'once'>).map(rep => (
                        <Pressable key={rep} onPress={() => setRRepeat(rep)} style={[styles.chip, rRepeat === rep && styles.chipActive]} accessibilityRole="button" accessibilityLabel={rep === 'daily' ? 'Repeat daily' : 'Run once'}>
                          <Text style={[styles.chipText, rRepeat === rep && styles.chipTextActive]}>{rep === 'daily' ? 'Every day' : 'Once'}</Text>
                        </Pressable>
                      ))}
                    </View>
                    {rError ? <Text style={styles.formError}>{rError}</Text> : null}
                    <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
                      <Pressable onPress={() => { setRoutineForm(false); setRError(''); }} style={[styles.secondaryBtn, { flex: 1 }]} accessibilityRole="button" accessibilityLabel="Cancel new routine">
                        <Text style={styles.secondaryBtnText}>Cancel</Text>
                      </Pressable>
                      <Pressable onPress={addRoutine} style={[styles.primaryBtn, { flex: 1, marginTop: 0 }]} accessibilityRole="button" accessibilityLabel="Add routine">
                        <Text style={styles.primaryBtnText}>Add routine</Text>
                      </Pressable>
                    </View>
                  </View>
                ) : (
                  <Pressable onPress={() => setRoutineForm(true)} style={({ pressed }) => [styles.primaryBtn, pressed && { opacity: 0.85 }]} accessibilityRole="button" accessibilityLabel="New routine">
                    <Text style={styles.primaryBtnText}>New routine</Text>
                  </Pressable>
                )}
                <Text style={styles.help}>Routines run while Toby is open. If a routine time passes while Toby is closed, it runs the next time you open the app.</Text>
              </>
            ) : null}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalRoot: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    maxHeight: '90%', minHeight: 380, backgroundColor: 'rgba(20,18,17,0.97)',
    borderTopLeftRadius: 30, borderTopRightRadius: 30, borderWidth: StyleSheet.hairlineWidth, borderColor: C.borderStrong,
  },
  handle: { alignSelf: 'center', width: 38, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.22)', marginTop: 9, marginBottom: 4 },
  sheetContent: { paddingHorizontal: 18, paddingBottom: 18, paddingTop: 6 },
  profileHead: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  profileName: { color: C.text, fontSize: 21, fontWeight: '800' },
  profileSub: { color: C.sub, fontSize: 13.5, marginTop: 2 },
  closeBtn: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: C.card },
  sectionLabel: { color: C.faint, fontSize: 11.5, fontWeight: '700', letterSpacing: 1.1, marginTop: 16, marginBottom: 8, marginLeft: 4 },
  card: { borderRadius: 20, backgroundColor: C.card, borderWidth: StyleSheet.hairlineWidth, borderColor: C.border, overflow: 'hidden', paddingHorizontal: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingVertical: 12, minHeight: 58 },
  rowLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.border },
  rowIcon: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: C.accentSoft, borderWidth: StyleSheet.hairlineWidth, borderColor: C.accentLine },
  rowTitle: { color: C.text, fontSize: 16.5, fontWeight: '600' },
  rowSub: { color: C.sub, fontSize: 13.5, lineHeight: 19, marginTop: 2 },
  rowNote: { color: C.accent, fontSize: 12.5, lineHeight: 17, marginTop: 4 },
  cardEmpty: { color: C.sub, fontSize: 14, lineHeight: 20, paddingVertical: 14 },
  subHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: 44, marginBottom: 4 },
  backBtn: { flexDirection: 'row', alignItems: 'center', gap: 2, width: 66, height: 40 },
  backText: { color: C.accent, fontSize: 16, fontWeight: '600' },
  subTitle: { color: C.text, fontSize: 17.5, fontWeight: '700', flex: 1, textAlign: 'center' },
  fieldLabel: { color: C.faint, fontSize: 11.5, fontWeight: '700', letterSpacing: 1, marginTop: 14, marginBottom: 7, marginLeft: 2 },
  input: {
    borderRadius: 15, backgroundColor: C.sheetRaised, color: C.text, paddingHorizontal: 13, paddingVertical: 12,
    fontSize: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: C.border,
  },
  inputMultiline: { minHeight: 104, textAlignVertical: 'top' },
  presetRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  preset: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: C.accentSoft, borderWidth: StyleSheet.hairlineWidth, borderColor: C.accentLine },
  presetText: { color: C.accent, fontSize: 13.5, fontWeight: '600' },
  help: { color: C.sub, fontSize: 13.5, lineHeight: 19.5, marginTop: 12 },
  primaryBtn: {
    height: 50, borderRadius: 25, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center', marginTop: 18,
  },
  primaryBtnText: { color: '#1B1206', fontSize: 16.5, fontWeight: '800' },
  savedNote: { color: C.green, fontSize: 14, textAlign: 'center', marginTop: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  chip: { paddingHorizontal: 13, paddingVertical: 8, borderRadius: 999, backgroundColor: C.card, borderWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  chipActive: { backgroundColor: C.accentSoft, borderColor: C.accentLine },
  chipText: { color: C.sub, fontSize: 13.5, fontWeight: '600' },
  chipTextActive: { color: C.accent },
  empty: { alignItems: 'center', gap: 10, paddingVertical: 30, paddingHorizontal: 22 },
  emptyText: { color: C.sub, fontSize: 14.5, lineHeight: 21, textAlign: 'center' },
  libRow: { flexDirection: 'row', alignItems: 'center', gap: 11, padding: 10, borderRadius: 16, backgroundColor: C.card, borderWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  thumb: { width: 46, height: 46, borderRadius: 12, overflow: 'hidden', backgroundColor: C.sheetRaised },
  libTitle: { color: C.text, fontSize: 15.5, fontWeight: '600' },
  libSub: { color: C.sub, fontSize: 12.5, marginTop: 2 },
  libAction: { paddingHorizontal: 11, paddingVertical: 7, borderRadius: 999, backgroundColor: C.accent },
  libActionText: { color: '#1B1206', fontSize: 12.5, fontWeight: '700' },
  docTitle: { color: C.text, fontSize: 21, fontWeight: '800', marginTop: 4 },
  docBox: { marginTop: 12, borderRadius: 16, backgroundColor: C.card, borderWidth: StyleSheet.hairlineWidth, borderColor: C.border, padding: 14 },
  docText: { color: C.text, fontSize: 15.5, lineHeight: 23.5 },
  codeBox: { marginTop: 12, borderRadius: 16, backgroundColor: '#141414', borderWidth: StyleSheet.hairlineWidth, borderColor: C.border, padding: 14 },
  codeText: { color: '#D8DEE9', fontSize: 13, lineHeight: 19.5, fontFamily: mono },
  runRow: { paddingVertical: 11 },
  runHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  runTitle: { color: C.text, fontSize: 14.5, fontWeight: '600', flex: 1 },
  runLang: { color: C.faint, fontSize: 12, fontFamily: mono },
  runOutput: { color: C.sub, fontSize: 12.5, lineHeight: 18, marginTop: 5, fontFamily: mono },
  routineCard: { borderRadius: 18, backgroundColor: C.card, borderWidth: StyleSheet.hairlineWidth, borderColor: C.border, padding: 12 },
  routineTitle: { color: C.text, fontSize: 16, fontWeight: '700' },
  routineTime: { color: C.accent, fontSize: 12.5, marginTop: 2, fontWeight: '600' },
  routinePrompt: { color: C.sub, fontSize: 13.5, lineHeight: 19, marginTop: 8 },
  routineDelete: { flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start', marginTop: 9, paddingVertical: 3 },
  routineDeleteText: { color: C.sub, fontSize: 13, fontWeight: '600' },
  formCard: { marginTop: 12, borderRadius: 20, backgroundColor: C.card, borderWidth: StyleSheet.hairlineWidth, borderColor: C.border, padding: 14 },
  formError: { color: '#FFB4AE', fontSize: 13.5, marginTop: 10 },
  secondaryBtn: { height: 50, borderRadius: 25, backgroundColor: C.cardPressed, alignItems: 'center', justifyContent: 'center' },
  secondaryBtnText: { color: C.text, fontSize: 16, fontWeight: '700' },
});

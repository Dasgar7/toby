/** The live step trail above each answer: thinking line, plan, and tool steps. */
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { C } from './theme';
import { Icon, type IconName } from './Icon';
import { CozyCabinArt } from './Bear';
import { domainOf } from './tools';
import type { ChatApp, ChatMessage, StepImage, TrailStep } from './types';

const KIND_ICON: Record<TrailStep['kind'], IconName> = {
  think: 'sparkles',
  search: 'globe',
  image: 'photo',
  doc: 'doc',
  computer: 'laptop',
  lurk: 'bolt',
};

function useTick(active: boolean) {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setTick(n => n + 1), 500);
    return () => clearInterval(timer);
  }, [active]);
}

function StepMark({ status }: { status: TrailStep['status'] }) {
  if (status === 'running') return <ActivityIndicator size="small" color={C.accent} />;
  if (status === 'done') return <Icon name="checkCircle" size={19} color={C.green} />;
  return <Icon name="xCircle" size={19} color={C.red} />;
}

function lineColor(line: string): string {
  if (line.startsWith('✓')) return '#8FE3A3';
  if (line.startsWith('✕')) return '#FF9A92';
  if (line.startsWith('…')) return C.sub;
  if (line.startsWith('Lurk:')) return C.accent;
  if (line.startsWith('$')) return C.text;
  return C.sub;
}

function GeneratedImage({ image }: { image: StepImage }) {
  const [loading, setLoading] = useState(!image.demo);
  const [failed, setFailed] = useState(false);
  if (image.demo) {
    return (
      <View style={styles.imageWrap}>
        <CozyCabinArt />
      </View>
    );
  }
  return (
    <View style={styles.imageWrap}>
      {failed ? (
        <View style={styles.imageFallback}>
          <Icon name="photo" size={22} color={C.faint} />
          <Text style={styles.imageFallbackText}>The picture link did not load on this device.</Text>
        </View>
      ) : (
        <>
          <Image
            source={{ uri: image.url }}
            style={StyleSheet.absoluteFill}
            resizeMode="cover"
            onLoadEnd={() => setLoading(false)}
            onError={() => {
              setLoading(false);
              setFailed(true);
            }}
          />
          {loading ? (
            <View style={styles.imageLoading}>
              <ActivityIndicator color={C.accent} />
            </View>
          ) : null}
        </>
      )}
    </View>
  );
}

function AppCard({ app, onOpen }: { app: ChatApp; onOpen: () => void }) {
  return (
    <View style={styles.appCard}>
      <View style={styles.appIcon}>
        <Icon name="bolt" size={16} color={C.accent} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.appTitle} numberOfLines={1}>{app.title}</Text>
        <Text style={styles.appUrl} numberOfLines={1}>{app.url.replace(/^https?:\/\//, '').slice(0, 46)}</Text>
      </View>
      <Pressable onPress={onOpen} style={({ pressed }) => [styles.previewBtn, pressed && { opacity: 0.75 }]} accessibilityRole="button" accessibilityLabel={`Preview ${app.title}`}>
        <Icon name="play" size={11} color="#1B1206" />
        <Text style={styles.previewBtnText}>Preview</Text>
      </Pressable>
    </View>
  );
}

function ToolStep({ step, onOpenApp }: { step: TrailStep; onOpenApp: (app: ChatApp) => void }) {
  const lines = (step.lines || []).slice(0, 12);
  return (
    <View style={styles.stepRow}>
      <View style={styles.stepIcon}>
        <Icon name={KIND_ICON[step.kind]} size={15} color={C.accent} />
      </View>
      <View style={{ flex: 1 }}>
        <View style={styles.stepHead}>
          <Text style={styles.stepTitle}>{step.title}</Text>
          <StepMark status={step.status} />
        </View>
        {step.detail ? <Text style={styles.stepDetail}>{step.detail}</Text> : null}
        {lines.length ? (
          <View style={styles.linesBox}>
            {lines.map((line, i) => (
              <Text key={i} style={[styles.line, { color: lineColor(line) }]} numberOfLines={step.kind === 'computer' ? 6 : 2}>
                {line}
              </Text>
            ))}
          </View>
        ) : null}
        {step.image ? <GeneratedImage image={step.image} /> : null}
        {step.app ? <AppCard app={step.app} onOpen={() => onOpenApp(step.app!)} /> : null}
        {step.doc ? (
          <View style={styles.docChip}>
            <Icon name="doc" size={13} color={C.accent} />
            <Text style={styles.docChipText} numberOfLines={1}>Saved to Library: {step.doc.title}</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

export function StepTrail({ message, onOpenApp }: { message: ChatMessage; onOpenApp: (app: ChatApp) => void }) {
  const think = message.steps.find(s => s.kind === 'think');
  const tools = message.steps.filter(s => s.kind !== 'think');
  const thinking = message.status === 'thinking' || message.status === 'streaming' ? !message.thinkingDone && !message.thinkingSeconds : false;
  const running = message.status === 'thinking' || message.steps.some(s => s.status === 'running');
  useTick(running);
  const pulse = useRef(new Animated.Value(0.5)).current;

  useEffect(() => {
    if (!thinking) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 520, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.45, duration: 520, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => {
      loop.stop();
      pulse.setValue(0.6);
    };
  }, [thinking, pulse]);

  if (!message.steps.length && !message.thoughts.length) return null;

  const thinkDone = Boolean(message.thinkingDone || message.thinkingSeconds || think?.status === 'done' || think?.status === 'error');
  const elapsed = think?.startedAt ? Math.max(1, Math.round((Date.now() - think.startedAt) / 1000)) : 1;
  const thinkLabel = thinkDone
    ? think?.status === 'error'
      ? 'Thinking stopped'
      : `Thought for ${message.thinkingSeconds ?? elapsed}s`
    : `Toby is thinking... ${elapsed}s`;

  return (
    <View style={styles.wrap}>
      {think || message.thoughts.length ? (
        <View style={styles.thinkHead}>
          <Animated.View style={{ opacity: thinking ? pulse : 1 }}>
            <Icon name="sparkles" size={15} color={C.accent} />
          </Animated.View>
          <Text style={styles.thinkText}>{thinkLabel}</Text>
        </View>
      ) : null}

      {message.thoughts.length ? (
        <View style={styles.plan}>
          {message.thoughts.map((line, i) => (
            <Text key={i} style={styles.planLine}>{line}</Text>
          ))}
        </View>
      ) : null}

      {tools.map(step => (
        <ToolStep key={step.id} step={step} onOpenApp={onOpenApp} />
      ))}
    </View>
  );
}

/** Small blinking block at the end of a streaming answer. */
export function TypingCursor() {
  const opacity = useRef(new Animated.Value(0.25)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 1, duration: 380, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0.25, duration: 380, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [opacity]);
  return <Animated.View style={[styles.cursor, { opacity }]} />;
}

/** Compact source chips under an answer, used in the demo and as a fallback. */
export function SourceChips({ message }: { message: ChatMessage }) {
  if (!message.sources?.length) return null;
  const items = message.sources.slice(0, 3);
  return (
    <View style={styles.sources}>
      {items.map(s => (
        <View key={s.url} style={styles.sourceChip}>
          <Icon name="globe" size={11} color={C.sub} />
          <Text style={styles.sourceText} numberOfLines={1}>{s.site || domainOf(s.url)}</Text>
        </View>
      ))}
      {message.sources.length > 3 ? <Text style={styles.sourceMore}>+{message.sources.length - 3}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: 2, marginBottom: 10 },
  thinkHead: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 24 },
  thinkText: { color: C.text, fontSize: 15, fontWeight: '600', letterSpacing: 0.1 },
  plan: { marginTop: 6, marginLeft: 7, paddingLeft: 13, borderLeftWidth: 1.5, borderLeftColor: C.accentLine, gap: 5 },
  planLine: { color: C.sub, fontSize: 14.5, lineHeight: 21 },
  stepRow: { flexDirection: 'row', gap: 10, marginTop: 14 },
  stepIcon: {
    width: 27, height: 27, borderRadius: 9, alignItems: 'center', justifyContent: 'center',
    backgroundColor: C.accentSoft, borderWidth: StyleSheet.hairlineWidth, borderColor: C.accentLine, marginTop: 1,
  },
  stepHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 27, gap: 8 },
  stepTitle: { color: C.text, fontSize: 15.5, fontWeight: '600', flex: 1 },
  stepDetail: { color: C.sub, fontSize: 13.5, lineHeight: 19, marginTop: 1 },
  linesBox: {
    marginTop: 8, borderRadius: 12, backgroundColor: C.card, borderWidth: StyleSheet.hairlineWidth,
    borderColor: C.border, paddingHorizontal: 11, paddingVertical: 8, gap: 4,
  },
  line: { fontSize: 12.5, lineHeight: 18 },
  imageWrap: {
    height: 224, borderRadius: 18, overflow: 'hidden', backgroundColor: C.card,
    borderWidth: StyleSheet.hairlineWidth, borderColor: C.borderStrong, marginTop: 10,
  },
  imageLoading: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.25)' },
  imageFallback: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 20 },
  imageFallbackText: { color: C.sub, fontSize: 13.5, textAlign: 'center' },
  appCard: {
    flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10, padding: 10, paddingRight: 10,
    borderRadius: 16, backgroundColor: C.card, borderWidth: StyleSheet.hairlineWidth, borderColor: C.borderStrong,
  },
  appIcon: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: C.accentSoft },
  appTitle: { color: C.text, fontSize: 15, fontWeight: '600' },
  appUrl: { color: C.sub, fontSize: 12, marginTop: 2 },
  previewBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: C.accent,
    paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999,
  },
  previewBtnText: { color: '#1B1206', fontSize: 13.5, fontWeight: '700' },
  docChip: {
    flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 9, alignSelf: 'flex-start',
    paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: C.accentSoft,
  },
  docChipText: { color: C.accent, fontSize: 12.5, fontWeight: '600', maxWidth: 240 },
  cursor: { width: 8, height: 18, borderRadius: 2, backgroundColor: C.accent, marginTop: 4 },
  sources: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  sourceChip: {
    flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, paddingVertical: 4,
    borderRadius: 999, backgroundColor: C.card, borderWidth: StyleSheet.hairlineWidth, borderColor: C.border, maxWidth: 150,
  },
  sourceText: { color: C.sub, fontSize: 11.5, flexShrink: 1 },
  sourceMore: { color: C.faint, fontSize: 11.5 },
});

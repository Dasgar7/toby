/** First launch screen: the bear, what Toby can do, and a single Get started button. */
import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import { Bear } from './Bear';
import { C } from './theme';
import { Icon, type IconName } from './Icon';
import { STARTER_PROMPTS } from './storage';

const FEATURES: Array<{ icon: IconName; title: string; text: string }> = [
  { icon: 'globe', title: 'Research', text: 'Finds facts on the web and reads the pages for you.' },
  { icon: 'photo', title: 'Images', text: 'Draws pictures with GNX Image.' },
  { icon: 'doc', title: 'Documents', text: 'Writes and edits texts, emails and reports.' },
  { icon: 'laptop', title: 'Cloud computer', text: 'Runs scripts and commands in a workspace for each chat.' },
  { icon: 'bolt', title: 'Apps and sites', text: 'Hands big builds to Lurk and brings back the live app.' },
  { icon: 'mic', title: 'Voice', text: 'Talk to Toby in chat or on a live voice call.' },
];

export function Onboarding({ onStart }: { onStart: (prompt?: string) => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.root}>
      <Svg style={StyleSheet.absoluteFill} width="100%" height="100%">
        <Defs>
          <LinearGradient id="onboardBg" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#1B130C" />
            <Stop offset="0.55" stopColor="#0A0807" />
            <Stop offset="1" stopColor="#000000" />
          </LinearGradient>
          <RadialGradient id="onboardGlow" cx="0.5" cy="0.5" r="0.5">
            <Stop offset="0" stopColor="#FFB25C" stopOpacity="0.4" />
            <Stop offset="1" stopColor="#FFB25C" stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#onboardBg)" />
        <Circle cx="50%" cy="160" r="250" fill="url(#onboardGlow)" />
      </Svg>

      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 46, paddingBottom: insets.bottom + 24 }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.bearWrap}>
          <Bear size={148} />
        </View>
        <Text style={styles.title}>Hi, I'm Toby</Text>
        <Text style={styles.subtitle}>
          Your AI agent with his own computer. Ask me to research, write, draw, run code or build an app, and I will do it for you.
        </Text>

        <View style={styles.grid}>
          {FEATURES.map(f => (
            <View key={f.title} style={styles.card}>
              <View style={styles.cardIcon}>
                <Icon name={f.icon} size={16} color={C.accent} />
              </View>
              <Text style={styles.cardTitle}>{f.title}</Text>
              <Text style={styles.cardText}>{f.text}</Text>
            </View>
          ))}
        </View>

        <Pressable
          onPress={() => onStart()}
          style={({ pressed }) => [styles.startBtn, pressed && { opacity: 0.87, transform: [{ scale: 0.985 }] }]}
          accessibilityRole="button"
          accessibilityLabel="Get started"
        >
          <Text style={styles.startText}>Get started</Text>
          <Icon name="chevronRight" size={16} color="#1B1206" />
        </Pressable>

        <Text style={styles.tryLabel}>OR TRY ONE OF THESE</Text>
        <View style={styles.starters}>
          {STARTER_PROMPTS.slice(0, 4).map(prompt => (
            <Pressable
              key={prompt}
              onPress={() => onStart(prompt)}
              style={({ pressed }) => [styles.starterChip, pressed && { backgroundColor: C.cardPressed }]}
              accessibilityRole="button"
              accessibilityLabel={prompt}
            >
              <Text style={styles.starterText}>{prompt}</Text>
              <Icon name="chevronRight" size={12} color={C.faint} />
            </Pressable>
          ))}
        </View>
        <Text style={styles.footnote}>Toby runs on GNX Smith, made by Genex.</Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000000' },
  content: { paddingHorizontal: 22, alignItems: 'center' },
  bearWrap: {
    borderRadius: 80, shadowColor: '#FFB25C', shadowOpacity: 0.4, shadowRadius: 30, shadowOffset: { width: 0, height: 8 },
  },
  title: { color: C.text, fontSize: 34, fontWeight: '800', letterSpacing: -0.4, marginTop: 22 },
  subtitle: { color: C.sub, fontSize: 16.5, lineHeight: 24, textAlign: 'center', marginTop: 10, paddingHorizontal: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 26, width: '100%' },
  card: {
    width: '48%', flexGrow: 1, borderRadius: 20, padding: 14, minHeight: 128,
    backgroundColor: 'rgba(255,255,255,0.055)', borderWidth: StyleSheet.hairlineWidth, borderColor: C.border,
  },
  cardIcon: {
    width: 30, height: 30, borderRadius: 10, alignItems: 'center', justifyContent: 'center',
    backgroundColor: C.accentSoft, borderWidth: StyleSheet.hairlineWidth, borderColor: C.accentLine,
  },
  cardTitle: { color: C.text, fontSize: 15.5, fontWeight: '700', marginTop: 10 },
  cardText: { color: C.sub, fontSize: 13, lineHeight: 18.5, marginTop: 4 },
  startBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 28,
    height: 56, borderRadius: 999, backgroundColor: C.accent, width: '100%',
    shadowColor: '#FFB25C', shadowOpacity: 0.35, shadowRadius: 20, shadowOffset: { width: 0, height: 8 },
  },
  startText: { color: '#1B1206', fontSize: 18, fontWeight: '800' },
  tryLabel: { color: C.faint, fontSize: 11.5, fontWeight: '700', letterSpacing: 1.1, alignSelf: 'flex-start', marginTop: 24, marginBottom: 8, marginLeft: 2 },
  starters: { width: '100%', gap: 8 },
  starterChip: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, minHeight: 46,
    paddingHorizontal: 14, paddingVertical: 10, borderRadius: 16, backgroundColor: C.card,
    borderWidth: StyleSheet.hairlineWidth, borderColor: C.border,
  },
  starterText: { color: C.text, fontSize: 14.5, lineHeight: 19.5, flex: 1 },
  footnote: { color: C.faint, fontSize: 12.5, marginTop: 16, textAlign: 'center' },
});

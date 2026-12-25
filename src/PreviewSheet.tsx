/** In-app preview for an app Lurk built. */
import React, { useState } from 'react';
import { ActivityIndicator, Linking, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { C } from './theme';
import { Icon } from './Icon';

export type PreviewSheetProps = {
  app: { title: string; url: string } | null;
  onClose: () => void;
};

export function PreviewSheet({ app, onClose }: PreviewSheetProps) {
  const insets = useSafeAreaInsets();
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  return (
    <Modal visible={Boolean(app)} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={[styles.root, { paddingTop: insets.top + 8, paddingBottom: insets.bottom }]}>
        <View style={styles.header}>
          <Pressable onPress={onClose} style={styles.headerBtn} accessibilityRole="button" accessibilityLabel="Close preview">
            <Text style={styles.doneText}>Done</Text>
          </Pressable>
          <Text style={styles.title} numberOfLines={1}>{app?.title || 'Preview'}</Text>
          <Pressable
            onPress={() => app?.url && Linking.openURL(app.url).catch(() => undefined)}
            style={styles.headerBtn}
            accessibilityRole="button"
            accessibilityLabel="Open in browser"
          >
            <Icon name="share" size={17} color={C.accent} />
          </Pressable>
        </View>

        <View style={styles.urlBar}>
          <Icon name="bolt" size={12} color={C.accent} />
          <Text style={styles.url} numberOfLines={1}>{app?.url || ''}</Text>
        </View>

        <View style={styles.webWrap}>
          {app?.url ? (
            <WebView
              source={{ uri: app.url }}
              style={styles.web}
              startInLoadingState={false}
              onLoadStart={() => {
                setLoading(true);
                setFailed(false);
              }}
              onLoadEnd={() => setLoading(false)}
              onError={() => {
                setLoading(false);
                setFailed(true);
              }}
              allowsBackForwardNavigationGestures
              setSupportMultipleWindows={false}
            />
          ) : null}
          {loading && !failed ? (
            <View style={styles.overlay} pointerEvents="none">
              <ActivityIndicator color={C.accent} size="large" />
              <Text style={styles.overlayText}>Loading your app...</Text>
            </View>
          ) : null}
          {failed ? (
            <View style={styles.overlay}>
              <Icon name="info" size={26} color={C.sub} />
              <Text style={styles.overlayText}>The preview could not load here. Tap the share button to open it in your browser.</Text>
            </View>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0A0908' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, height: 44 },
  headerBtn: { minWidth: 56, height: 40, justifyContent: 'center', alignItems: 'center' },
  doneText: { color: C.accent, fontSize: 16.5, fontWeight: '700' },
  title: { color: C.text, fontSize: 16.5, fontWeight: '700', flex: 1, textAlign: 'center' },
  urlBar: {
    flexDirection: 'row', alignItems: 'center', gap: 7, marginHorizontal: 16, marginTop: 4, marginBottom: 10,
    paddingHorizontal: 12, height: 36, borderRadius: 12, backgroundColor: C.card, borderWidth: StyleSheet.hairlineWidth, borderColor: C.border,
  },
  url: { color: C.sub, fontSize: 12.5, flex: 1 },
  webWrap: { flex: 1, marginHorizontal: 12, borderRadius: 20, overflow: 'hidden', backgroundColor: '#111111', borderWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  web: { flex: 1, backgroundColor: '#111111' },
  overlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: '#111111', gap: 12, padding: 28 },
  overlayText: { color: C.sub, fontSize: 14.5, lineHeight: 21, textAlign: 'center' },
});

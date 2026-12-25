import React from 'react';
import { Platform, Text } from 'react-native';
import { SymbolView } from 'expo-symbols';

export type IconName =
  | 'menu' | 'phone' | 'phoneDown' | 'ellipsis' | 'plus' | 'send' | 'stop' | 'mic' | 'micOff'
  | 'speaker' | 'speakerOff' | 'copy' | 'like' | 'likeFill' | 'dislike' | 'dislikeFill' | 'share'
  | 'check' | 'checkCircle' | 'xCircle' | 'globe' | 'photo' | 'doc' | 'laptop' | 'bolt' | 'sparkles'
  | 'gear' | 'clock' | 'trash' | 'pencil' | 'bell' | 'chevronLeft' | 'chevronRight' | 'close'
  | 'play' | 'retry' | 'arrowDown' | 'library' | 'search' | 'info';

const SF: Record<IconName, string> = {
  menu: 'line.3.horizontal',
  phone: 'phone.fill',
  phoneDown: 'phone.down.fill',
  ellipsis: 'ellipsis',
  plus: 'plus',
  send: 'arrow.up',
  stop: 'stop.fill',
  mic: 'mic.fill',
  micOff: 'mic.slash.fill',
  speaker: 'speaker.wave.2.fill',
  speakerOff: 'speaker.slash.fill',
  copy: 'doc.on.doc',
  like: 'hand.thumbsup',
  likeFill: 'hand.thumbsup.fill',
  dislike: 'hand.thumbsdown',
  dislikeFill: 'hand.thumbsdown.fill',
  share: 'square.and.arrow.up',
  check: 'checkmark',
  checkCircle: 'checkmark.circle.fill',
  xCircle: 'xmark.circle.fill',
  globe: 'globe',
  photo: 'photo',
  doc: 'doc.text',
  laptop: 'laptopcomputer',
  bolt: 'bolt.fill',
  sparkles: 'sparkles',
  gear: 'gearshape.fill',
  clock: 'clock',
  trash: 'trash',
  pencil: 'pencil',
  bell: 'bell.fill',
  chevronLeft: 'chevron.left',
  chevronRight: 'chevron.right',
  close: 'xmark',
  play: 'play.fill',
  retry: 'arrow.clockwise',
  arrowDown: 'arrow.down',
  library: 'square.stack',
  search: 'magnifyingglass',
  info: 'info.circle',
};

const GLYPH: Record<IconName, string> = {
  menu: '≡', phone: '☎', phoneDown: '✆', ellipsis: '•••', plus: '＋', send: '↑', stop: '■', mic: '🎙', micOff: '🔇',
  speaker: '🔊', speakerOff: '🔈', copy: '⧉', like: '👍', likeFill: '👍', dislike: '👎', dislikeFill: '👎', share: '⇪',
  check: '✓', checkCircle: '✓', xCircle: '✕', globe: '🌐', photo: '🖼', doc: '📄', laptop: '💻', bolt: '⚡', sparkles: '✦',
  gear: '⚙', clock: '◷', trash: '🗑', pencil: '✎', bell: '🔔', chevronLeft: '‹', chevronRight: '›', close: '✕',
  play: '▶', retry: '↻', arrowDown: '↓', library: '▤', search: '⌕', info: 'ⓘ',
};

/** SF Symbol on iOS, a small text glyph elsewhere. */
export function Icon({ name, size = 20, color = '#F5F5F7' }: { name: IconName; size?: number; color?: string }) {
  if (Platform.OS === 'ios') {
    return <SymbolView name={SF[name] as any} size={size} tintColor={color} />;
  }
  return <Text style={{ color, fontSize: size * 0.9, lineHeight: size * 1.15, minWidth: size, textAlign: 'center' }}>{GLYPH[name]}</Text>;
}

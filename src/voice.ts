/** Speech synthesis helpers and pure text helpers for voice. */
import * as Speech from 'expo-speech';

/** The answer as speech: code blocks become words, markdown marks go away. */
export function speechText(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' code block ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_>#|]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Russian words get the Russian voice, everything else English. */
export function voiceFor(text: string): string {
  return /[\u0400-\u04FF]/.test(text) ? 'ru-RU' : 'en-US';
}

export type SpeakOptions = {
  rate?: number;
  onDone?: () => void;
  onError?: () => void;
};

/** Speak an answer out loud with the iOS voice. */
export function speakAnswer(text: string, opts: SpeakOptions = {}): void {
  const words = speechText(text).slice(0, 4000);
  if (!words) {
    opts.onDone?.();
    return;
  }
  try {
    Speech.stop();
    Speech.speak(words, {
      language: voiceFor(words),
      rate: opts.rate ?? 0.5,
      pitch: 1,
      onDone: () => opts.onDone?.(),
      onStopped: () => opts.onDone?.(),
      onError: () => opts.onError?.(),
    });
  } catch {
    opts.onError?.();
  }
}

export function stopSpeaking(): void {
  try {
    Speech.stop();
  } catch {
    /* ignore */
  }
}

export function wait(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/** iOS speech recognition wrappers around expo-speech-recognition. */
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';

export { useSpeechRecognitionEvent };

export async function ensureMicPermission(): Promise<boolean> {
  try {
    const result = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    return Boolean(result.granted);
  } catch {
    return false;
  }
}

export function startListening(lang = 'en-US'): void {
  ExpoSpeechRecognitionModule.start({
    lang,
    interimResults: true,
    continuous: false,
    addsPunctuation: true,
  });
}

export function stopListening(): void {
  try {
    ExpoSpeechRecognitionModule.stop();
  } catch {
    /* ignore */
  }
}

export function abortListening(): void {
  try {
    ExpoSpeechRecognitionModule.abort();
  } catch {
    /* ignore */
  }
}

export function recognitionErrorMessage(code?: string): string {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone or speech recognition permission is off. Turn it on in iOS Settings for Toby.';
    case 'no-speech':
    case 'speech-timeout':
      return '';
    case 'network':
      return 'Speech recognition needs a network connection.';
    case 'busy':
      return 'Speech recognition is busy. Try again in a moment.';
    case 'language-not-supported':
      return 'Speech recognition does not support this language.';
    default:
      return code ? `Speech recognition stopped: ${code}. Tap the mic to try again.` : '';
  }
}

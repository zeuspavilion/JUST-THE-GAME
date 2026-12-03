import type { FollowedRole } from '../types/match';

interface SpeechQueueItem {
  id: string;
  text: string;
  importance: number;
  followedRole: FollowedRole;
  isGoal: boolean;
}

class SpeechEngine {
  private queue: SpeechQueueItem[] = [];
  private isSpeaking = false;
  private maxQueueSize = 2;
  private volume = 0.9;
  private selectedVoiceURI: string | null = null;
  private audioCtx: AudioContext | null = null;
  private unlocked = false;
  private currentUtterance: SpeechSynthesisUtterance | null = null;

  public isSupported(): boolean {
    return typeof window !== 'undefined' && 'speechSynthesis' in window;
  }

  public unlockAudio(): void {
    this.unlocked = true;
    if (typeof window === 'undefined') return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx && !this.audioCtx) {
      this.audioCtx = new AudioCtx();
    }
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
  }

  public setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
  }

  public setVoiceURI(uri: string | null): void {
    this.selectedVoiceURI = uri;
  }

  public getAvailableVoices(): SpeechSynthesisVoice[] {
    if (!this.isSupported()) return [];
    const voices = window.speechSynthesis.getVoices();
    const english = voices.filter((v) => v.lang.toLowerCase().startsWith('en'));
    return english.length > 0 ? english : voices;
  }

  public playCue(kind: 'captain' | 'viceCaptain' | 'goal'): void {
    if (!this.unlocked || this.volume <= 0.02) return;
    if (typeof window === 'undefined') return;

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!this.audioCtx) this.audioCtx = new AudioCtx();
    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }

    const ctx = this.audioCtx;
    const now = ctx.currentTime;

    const playTone = (freq: number, start: number, duration: number, gainPeak: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(gainPeak * this.volume, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + duration + 0.02);
    };

    if (kind === 'goal') {
      playTone(587.33, now, 0.14, 0.16); // D5
      playTone(880.0, now + 0.09, 0.24, 0.18); // A5
    } else if (kind === 'captain') {
      playTone(659.25, now, 0.11, 0.12); // E5
      playTone(987.77, now + 0.08, 0.16, 0.13); // B5
    } else {
      playTone(523.25, now, 0.12, 0.1); // C5
    }
  }

  /**
   * Enqueues a line with rate limiting:
   * Never queues more than `maxQueueSize` lines. If full, drops low-importance lines
   * rather than delaying speech. Returns true if queued/spoken, false if dropped.
   */
  public enqueue(item: SpeechQueueItem): boolean {
    if (!this.isSupported() || this.volume <= 0.01) return false;

    if (this.isSpeaking && this.queue.length >= this.maxQueueSize) {
      // Find lowest importance item currently in queue
      let lowestIdx = 0;
      for (let i = 1; i < this.queue.length; i++) {
        if (this.queue[i].importance < this.queue[lowestIdx].importance) {
          lowestIdx = i;
        }
      }
      if (item.importance > this.queue[lowestIdx].importance) {
        this.queue.splice(lowestIdx, 1);
      } else {
        return false; // Drop low-importance line instead of delaying
      }
    }

    this.queue.push(item);
    this.processNext();
    return true;
  }

  public speakImmediate(text: string): void {
    if (!this.isSupported() || this.volume <= 0.01) return;
    this.clear();
    this.queue.push({
      id: `recap-${Date.now()}`,
      text,
      importance: 1,
      followedRole: null,
      isGoal: false,
    });
    this.processNext();
  }

  public clear(): void {
    this.queue = [];
    this.isSpeaking = false;
    if (this.currentUtterance) {
      this.currentUtterance = null;
    }
    if (this.isSupported()) {
      window.speechSynthesis.cancel();
    }
  }

  private processNext(): void {
    if (this.isSpeaking || this.queue.length === 0 || !this.isSupported()) return;

    const next = this.queue.shift()!;
    this.isSpeaking = true;

    if (next.isGoal) {
      this.playCue('goal');
    } else if (next.followedRole === 'captain') {
      this.playCue('captain');
    } else if (next.followedRole === 'viceCaptain') {
      this.playCue('viceCaptain');
    }

    const utterance = new SpeechSynthesisUtterance(next.text);
    this.currentUtterance = utterance;
    utterance.volume = this.volume;
    utterance.rate = 1.08; // Crisp, slightly brisk sports delivery
    utterance.pitch = next.isGoal ? 1.08 : 1.0;

    const voices = this.getAvailableVoices();
    if (this.selectedVoiceURI) {
      const match = voices.find((v) => v.voiceURI === this.selectedVoiceURI);
      if (match) utterance.voice = match;
    } else if (voices.length > 0) {
      const preferred =
        voices.find((v) => /natural|google|daniel|samantha|ryan/i.test(v.name)) ??
        voices[0];
      utterance.voice = preferred;
    }

    const finish = () => {
      this.currentUtterance = null;
      this.isSpeaking = false;
      this.processNext();
    };

    // Safety timeout in case a browser speech engine hangs
    const safetyMs = Math.max(3500, next.text.length * 140);
    const safetyTimer = setTimeout(() => {
      if (this.isSpeaking) {
        try {
          window.speechSynthesis.cancel();
        } catch {}
        finish();
      }
    }, safetyMs);

    utterance.onend = () => {
      clearTimeout(safetyTimer);
      finish();
    };
    utterance.onerror = () => {
      clearTimeout(safetyTimer);
      finish();
    };

    try {
      window.speechSynthesis.speak(utterance);
    } catch {
      clearTimeout(safetyTimer);
      finish();
    }
  }
}

export const speechEngine = new SpeechEngine();

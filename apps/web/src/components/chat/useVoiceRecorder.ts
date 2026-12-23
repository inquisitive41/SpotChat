import { useEffect, useRef, useState } from 'react';
import { MAX_VOICE_SECONDS } from './api.js';

const MIME_CANDIDATES = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/webm'];

export interface VoiceResult {
  blob: Blob;
  duration: number;
}

/** Records a voice note with the browser's MediaRecorder. */
export function useVoiceRecorder(onDone: (result: VoiceResult) => void) {
  const [isRecording, setIsRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedRef = useRef(0);
  const cancelledRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  const isSupported = typeof window !== 'undefined' && 'MediaRecorder' in window && !!navigator.mediaDevices?.getUserMedia;

  const cleanup = () => {
    if (timerRef.current) window.clearInterval(timerRef.current);
    timerRef.current = null;
    recorderRef.current?.stream.getTracks().forEach((t) => t.stop());
    recorderRef.current = null;
    setIsRecording(false);
    setSeconds(0);
  };

  const stop = (cancel = false) => {
    cancelledRef.current = cancel;
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    else cleanup();
  };

  const start = async () => {
    if (!isSupported || recorderRef.current) return;
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mimeType = MIME_CANDIDATES.find((type) => MediaRecorder.isTypeSupported?.(type));
    const recorder = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 32000 });
    chunksRef.current = [];
    cancelledRef.current = false;
    recorder.ondataavailable = (e) => e.data.size && chunksRef.current.push(e.data);
    recorder.onstop = () => {
      const duration = (Date.now() - startedRef.current) / 1000;
      const blob = new Blob(chunksRef.current, { type: recorder.mimeType || mimeType || 'audio/webm' });
      const cancelled = cancelledRef.current;
      cleanup();
      if (!cancelled && duration >= 0.7 && blob.size > 0) doneRef.current({ blob, duration });
    };
    recorderRef.current = recorder;
    startedRef.current = Date.now();
    recorder.start(250);
    setIsRecording(true);
    timerRef.current = window.setInterval(() => {
      const elapsed = (Date.now() - startedRef.current) / 1000;
      setSeconds(elapsed);
      if (elapsed >= MAX_VOICE_SECONDS) stop();
    }, 200);
  };

  useEffect(() => () => stop(true), []); // eslint-disable-line react-hooks/exhaustive-deps

  return { isSupported, isRecording, seconds, start, stop };
}

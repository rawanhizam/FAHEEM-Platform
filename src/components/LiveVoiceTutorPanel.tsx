import React, { useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  PhoneCall,
  PhoneOff,
  SendHorizontal,
  Volume2,
  VolumeX,
  AlertCircle,
  Sparkles,
} from 'lucide-react';
import { getAuthToken } from '../lib/api';

interface LiveVoiceTutorPanelProps {
  lessonId: number | null;
  lessonTitle?: string | null;
  subjectTitle?: string | null;
  activeSceneSummary?: string | null;
  onTurnPersisted?: () => void;
}

interface TranscriptEntry {
  id: string;
  role: 'user' | 'assistant';
  text: string;
}

const VOICE_OPTIONS = [
  { id: 'Zephyr', label: 'صوت فَهيم (دافئ وواضح)' },
  { id: 'Kore', label: 'صوت معلمة (هادئ ومشجع)' },
  { id: 'Puck', label: 'صوت نشيط وتفاعلي' },
  { id: 'Fenrir', label: 'صوت علمي عميق' },
];

function downsampleBuffer(
  input: Float32Array,
  inputSampleRate: number,
  targetSampleRate: number
): Int16Array {
  if (targetSampleRate >= inputSampleRate) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }
  const ratio = inputSampleRate / targetSampleRate;
  const newLength = Math.round(input.length / ratio);
  const result = new Int16Array(newLength);
  let offsetResult = 0;
  let offsetBuffer = 0;
  while (offsetResult < result.length) {
    const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer && i < input.length; i++) {
      accum += input[i];
      count++;
    }
    const sample = count > 0 ? accum / count : 0;
    const clamped = Math.max(-1, Math.min(1, sample));
    result[offsetResult] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    offsetResult++;
    offsetBuffer = nextOffsetBuffer;
  }
  return result;
}

function int16ToBase64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToInt16(base64: string): Int16Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Int16Array(bytes.buffer);
}

export const LiveVoiceTutorPanel: React.FC<LiveVoiceTutorPanelProps> = ({
  lessonId,
  lessonTitle,
  subjectTitle,
  activeSceneSummary,
  onTurnPersisted,
}) => {
  const [status, setStatus] = useState<'idle' | 'connecting' | 'live'>('idle');
  const [voiceName, setVoiceName] = useState('Zephyr');
  const [micMuted, setMicMuted] = useState(false);
  const [micAvailable, setMicAvailable] = useState(true);
  const [isAssistantSpeaking, setIsAssistantSpeaking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [textInput, setTextInput] = useState('');
  const [transcripts, setTranscripts] = useState<TranscriptEntry[]>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const micMutedRef = useRef(false);
  const connectedRef = useRef(false);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());

  useEffect(() => {
    micMutedRef.current = micMuted;
  }, [micMuted]);

  const stopPlaybackQueue = () => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // ignore
      }
    }
    activeSourcesRef.current.clear();
    if (outputCtxRef.current) {
      nextStartTimeRef.current = outputCtxRef.current.currentTime;
    } else {
      nextStartTimeRef.current = 0;
    }
    setIsAssistantSpeaking(false);
  };

  const schedulePcm24kAudio = (base64Pcm: string) => {
    if (!outputCtxRef.current) {
      outputCtxRef.current = new AudioContext({ sampleRate: 24000 });
    }
    const ctx = outputCtxRef.current;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const pcm16 = base64ToInt16(base64Pcm);
    const float32 = new Float32Array(pcm16.length);
    for (let i = 0; i < pcm16.length; i++) {
      float32[i] = pcm16[i] / 32768;
    }

    const audioBuffer = ctx.createBuffer(1, float32.length, 24000);
    audioBuffer.copyToChannel(float32, 0);

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(ctx.destination);

    const now = ctx.currentTime;
    const startAt = Math.max(now + 0.01, nextStartTimeRef.current);
    source.start(startAt);
    nextStartTimeRef.current = startAt + audioBuffer.duration;
    activeSourcesRef.current.add(source);
    setIsAssistantSpeaking(true);

    source.onended = () => {
      activeSourcesRef.current.delete(source);
      if (activeSourcesRef.current.size === 0) {
        setIsAssistantSpeaking(false);
      }
    };
  };

  const cleanupSession = () => {
    connectedRef.current = false;
    stopPlaybackQueue();

    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
      } catch {
        // ignore
      }
      processorRef.current = null;
    }
    if (inputCtxRef.current) {
      void inputCtxRef.current.close().catch(() => {});
      inputCtxRef.current = null;
    }
    if (outputCtxRef.current) {
      void outputCtxRef.current.close().catch(() => {});
      outputCtxRef.current = null;
    }
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
    if (wsRef.current) {
      try {
        if (wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: 'close' }));
        }
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }
    setStatus('idle');
  };

  useEffect(() => {
    return () => {
      cleanupSession();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const appendTranscript = (role: 'user' | 'assistant', chunk: string) => {
    const clean = chunk;
    if (!clean) return;
    setTranscripts((prev) => {
      const last = prev[prev.length - 1];
      if (last && last.role === role) {
        return [
          ...prev.slice(0, -1),
          { ...last, text: `${last.text}${clean}` },
        ];
      }
      return [...prev, { id: `${Date.now()}-${Math.random()}`, role, text: clean }];
    });
  };

  const startVoiceSession = async () => {
    if (!lessonId) {
      setError('اختر درساً منشوراً أولاً لبدء الشرح الصوتي المباشر معه.');
      return;
    }
    setError(null);
    setStatus('connecting');
    setMicAvailable(true);

    // Initialize output audio context on direct user gesture
    try {
      outputCtxRef.current = new AudioContext({ sampleRate: 24000 });
      if (outputCtxRef.current.state === 'suspended') {
        await outputCtxRef.current.resume();
      }
      nextStartTimeRef.current = outputCtxRef.current.currentTime;
    } catch {
      // fallback on first audio chunk
    }

    // Request microphone if available (gracefully still allows voice-output + text input if blocked)
    let stream: MediaStream | null = null;
    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: true,
            noiseSuppression: true,
          },
        });
        mediaStreamRef.current = stream;
      } catch {
        setMicAvailable(false);
        setMicMuted(true);
      }
    } else {
      setMicAvailable(false);
      setMicMuted(true);
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/api/ai/live-voice`;
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          type: 'init',
          token: getAuthToken() || undefined,
          lessonId,
          voiceName,
          activeSceneSummary: activeSceneSummary || undefined,
        })
      );
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as {
          type: string;
          data?: string;
          text?: string;
          error?: string;
        };

        if (msg.type === 'ready') {
          connectedRef.current = true;
          setStatus('live');

          // Start 16kHz PCM microphone streaming if mic stream was granted
          if (stream) {
            try {
              const inputCtx = new AudioContext({ sampleRate: 16000 });
              inputCtxRef.current = inputCtx;
              const source = inputCtx.createMediaStreamSource(stream);
              const processor = inputCtx.createScriptProcessor(4096, 1, 1);
              processorRef.current = processor;

              processor.onaudioprocess = (ev) => {
                if (!connectedRef.current || micMutedRef.current) return;
                if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
                const channelData = ev.inputBuffer.getChannelData(0);
                const pcm16 = downsampleBuffer(channelData, inputCtx.sampleRate, 16000);
                wsRef.current.send(
                  JSON.stringify({
                    type: 'audio',
                    data: int16ToBase64(pcm16),
                  })
                );
              };

              source.connect(processor);
              processor.connect(inputCtx.destination);
            } catch {
              setMicAvailable(false);
            }
          }
          return;
        }

        if (msg.type === 'audio' && msg.data) {
          schedulePcm24kAudio(msg.data);
          return;
        }

        if (msg.type === 'input_transcript' && msg.text) {
          appendTranscript('user', msg.text);
          return;
        }

        if (msg.type === 'output_transcript' && msg.text) {
          appendTranscript('assistant', msg.text);
          return;
        }

        if (msg.type === 'interrupted') {
          stopPlaybackQueue();
          return;
        }

        if (msg.type === 'turn_complete') {
          onTurnPersisted?.();
          return;
        }

        if (msg.type === 'error') {
          setError(msg.error || 'حدث خطأ في الاتصال الصوتي المباشر.');
          cleanupSession();
          return;
        }

        if (msg.type === 'closed') {
          cleanupSession();
        }
      } catch {
        // ignore malformed frames
      }
    };

    ws.onerror = () => {
      setError('تعذر الاتصال بخادم الشرح الصوتي المباشر.');
      cleanupSession();
    };

    ws.onclose = () => {
      if (connectedRef.current) {
        cleanupSession();
      } else {
        setStatus('idle');
      }
    };
  };

  const sendLiveTextPrompt = (promptText?: string) => {
    const clean = (promptText ?? textInput).trim();
    if (!clean || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    appendTranscript('user', clean);
    wsRef.current.send(JSON.stringify({ type: 'text', text: clean }));
    if (!promptText) setTextInput('');
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-[#F8FAFC] overflow-hidden flex flex-col" dir="rtl">
      {/* Header Bar */}
      <div className="p-4 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center ${
              status === 'live'
                ? 'bg-teal-700 text-white'
                : 'bg-violet-100 text-violet-700'
            }`}
          >
            <Volume2 className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              الشرح الصوتي المباشر مع فَهيم
            </h3>
            <p className="text-xs text-slate-500">
              {lessonTitle
                ? `الدرس: ${lessonTitle}${subjectTitle ? ` · ${subjectTitle}` : ''}`
                : 'اختر درساً من الأعلى لبدء المحادثة الصوتية'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={voiceName}
            disabled={status !== 'idle'}
            onChange={(e) => setVoiceName(e.target.value)}
            aria-label="اختيار صوت المعلم"
            className="text-xs bg-[#F8FAFC] border border-slate-200 rounded-xl px-3 py-2 text-slate-800 disabled:opacity-60"
          >
            {VOICE_OPTIONS.map((v) => (
              <option key={v.id} value={v.id}>
                {v.label}
              </option>
            ))}
          </select>

          {status === 'idle' ? (
            <button
              type="button"
              disabled={!lessonId}
              onClick={startVoiceSession}
              className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
            >
              <PhoneCall className="w-4 h-4" />
              <span>بدء الشرح الصوتي</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={cleanupSession}
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold flex items-center gap-1.5"
            >
              <PhoneOff className="w-4 h-4" />
              <span>إنهاء المكالمة</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="mx-4 mt-3 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {!micAvailable && status === 'live' && (
        <div className="mx-4 mt-3 p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs">
          لم يتم تفعيل الميكروفون في المتصفح — يمكنك كتابة سؤالك أدناه وسيجيبك فَهيم صوتياً فوراً.
        </div>
      )}

      {/* Live Controls & Transcript Area */}
      <div className="p-4 space-y-4 min-h-[280px] flex flex-col justify-between">
        {status === 'idle' && transcripts.length === 0 ? (
          <div className="py-8 text-center space-y-3">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-teal-50 border border-teal-200 text-teal-700 flex items-center justify-center">
              <Mic className="w-6 h-6" />
            </div>
            <div className="space-y-1 max-w-md mx-auto">
              <div className="text-sm font-bold text-slate-900">
                تحدث مع فَهيم بصوتك مباشرة
              </div>
              <p className="text-xs text-slate-500 leading-relaxed">
                اضغط على «بدء الشرح الصوتي» ليساعدك فَهيم في شرح الدرس، طرح أسئلة شفوية، وتبسيط الأفكار الصعبة بصوت عربي طبيعي ومباشر.
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-2.5 max-h-64 overflow-y-auto">
            {status === 'connecting' && (
              <div className="text-center py-6 text-xs text-slate-600 font-semibold">
                جارٍ تجهيز قناة الشرح الصوتي المباشر...
              </div>
            )}
            {transcripts.map((item) => (
              <div
                key={item.id}
                className={`p-3 rounded-xl text-xs leading-relaxed ${
                  item.role === 'user'
                    ? 'bg-teal-700 text-white mr-8'
                    : 'bg-white border border-slate-200 text-slate-800 ml-8'
                }`}
              >
                <div className="text-[10px] font-bold opacity-75 mb-1">
                  {item.role === 'user' ? 'أنت' : 'فَهيم (شرح صوتي)'}
                </div>
                {item.text}
              </div>
            ))}
          </div>
        )}

        {status === 'live' && (
          <div className="space-y-3 pt-3 border-t border-slate-200">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!micAvailable}
                  onClick={() => setMicMuted((v) => !v)}
                  className={`px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 disabled:opacity-40 ${
                    micMuted
                      ? 'bg-slate-200 text-slate-700'
                      : 'bg-emerald-600 text-white hover:bg-emerald-700'
                  }`}
                >
                  {micMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  <span>{micMuted ? 'الميكروفون مكتوم' : 'الميكروفون مفتوح'}</span>
                </button>

                {isAssistantSpeaking && (
                  <button
                    type="button"
                    onClick={stopPlaybackQueue}
                    className="px-3 py-2 rounded-xl bg-amber-100 text-amber-900 text-xs font-semibold flex items-center gap-1.5 hover:bg-amber-200"
                  >
                    <VolumeX className="w-4 h-4" />
                    <span>إيقاف الصوت</span>
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => sendLiveTextPrompt('اشرح لي هذا الدرس بصوتك باختصار ووضوح')}
                  className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 flex items-center gap-1"
                >
                  <Sparkles className="w-3 h-3 text-teal-700" />
                  <span>اشرح الدرس صوتياً</span>
                </button>
                <button
                  type="button"
                  onClick={() => sendLiveTextPrompt('اسألني سؤالاً شفهياً قصيراً لتتأكد من فهمي')}
                  className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-[11px] font-semibold text-slate-700"
                >
                  اختبرني شفوياً
                </button>
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendLiveTextPrompt();
              }}
              className="flex items-center gap-2 bg-white border border-slate-200 rounded-xl p-1.5 pr-3"
            >
              <input
                type="text"
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                placeholder="أو اكتب سؤالاً ليجيبك فَهيم صوتياً..."
                className="flex-1 bg-transparent text-xs text-slate-800 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!textInput.trim()}
                className="w-8 h-8 rounded-lg bg-teal-700 hover:bg-teal-800 text-white flex items-center justify-center disabled:opacity-40"
                aria-label="إرسال سؤال صوتي"
              >
                <SendHorizontal className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};

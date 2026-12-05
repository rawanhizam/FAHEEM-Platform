import type { IncomingMessage, Server as HttpServer } from 'http';
import { WebSocket, WebSocketServer } from 'ws';
import { Modality, type LiveServerMessage } from '@google/genai';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  aiRuns,
  lessons,
  studentConversations,
  studentProfiles,
  subjects,
} from '../../db/schema.ts';
import {
  type AuthenticatedContext,
  extractTokenFromHeaders,
  verifyAuthTokenToContext,
} from './auth.ts';
import { createGeminiClient, LIVE_VOICE_MODEL_NAME } from './gemini.ts';
import { isGuardianOnly } from '../domain/access.ts';
import type { InteractiveSceneSpec } from '../domain/sceneCatalog.ts';

const ALLOWED_LIVE_VOICES = new Set(['Zephyr', 'Kore', 'Puck', 'Charon', 'Fenrir']);

interface LiveClientInitMessage {
  type: 'init';
  token?: string;
  lessonId?: number;
  voiceName?: string;
  activeSceneSummary?: string;
}

interface LiveClientAudioMessage {
  type: 'audio';
  data: string; // base64 16kHz 16-bit PCM
}

interface LiveClientTextMessage {
  type: 'text';
  text: string;
}

interface LiveClientControlMessage {
  type: 'end_turn' | 'close';
}

type LiveClientMessage =
  | LiveClientInitMessage
  | LiveClientAudioMessage
  | LiveClientTextMessage
  | LiveClientControlMessage;

function sendJson(ws: WebSocket, payload: Record<string, unknown>) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

export function attachLiveVoiceWebSocketBridge(httpServer: HttpServer): void {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 * 1024 });

  httpServer.on('upgrade', (req: IncomingMessage, socket, head) => {
    try {
      const host = req.headers.host || 'localhost';
      const parsed = new URL(req.url || '/', `http://${host}`);
      if (parsed.pathname !== '/api/ai/live-voice') {
        return;
      }

      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
    let liveSession: Awaited<ReturnType<ReturnType<typeof createGeminiClient>['live']['connect']>> | null = null;
    let authCtx: AuthenticatedContext | null = null;
    let activeLessonId: number | null = null;
    let isClosed = false;
    let pendingUserTranscript = '';
    let pendingAssistantTranscript = '';

    const cookieToken = extractTokenFromHeaders(
      req.headers.authorization,
      req.headers.cookie
    );

    const flushTurnToDb = async () => {
      const studentId = authCtx?.activeStudentId ?? null;
      const userLine = pendingUserTranscript.trim();
      const assistantLine = pendingAssistantTranscript.trim();
      pendingUserTranscript = '';
      pendingAssistantTranscript = '';

      if (!studentId || !activeLessonId) return;
      try {
        if (userLine) {
          await db.insert(studentConversations).values({
            studentId,
            lessonId: activeLessonId,
            role: 'user',
            content: `🎙️ ${userLine}`,
          });
        }
        if (assistantLine) {
          await db.insert(studentConversations).values({
            studentId,
            lessonId: activeLessonId,
            role: 'assistant',
            content: assistantLine,
          });
        }
      } catch (err) {
        console.error('Failed to persist live voice turn:', err);
      }
    };

    const cleanup = () => {
      if (isClosed) return;
      isClosed = true;
      void flushTurnToDb();
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // ignore close errors
        }
        liveSession = null;
      }
    };

    ws.on('close', cleanup);
    ws.on('error', cleanup);

    ws.on('message', async (rawData) => {
      let msg: LiveClientMessage;
      try {
        msg = JSON.parse(String(rawData)) as LiveClientMessage;
      } catch {
        sendJson(ws, { type: 'error', error: 'صيغة الرسالة الصوتية غير صالحة.' });
        return;
      }

      if (msg.type === 'close') {
        cleanup();
        ws.close();
        return;
      }

      if (msg.type === 'init') {
        if (liveSession) {
          return;
        }
        try {
          const effectiveToken = msg.token || cookieToken || '';
          if (!effectiveToken) {
            sendJson(ws, { type: 'error', error: 'يرجى تسجيل الدخول لبدء المحادثة الصوتية.' });
            ws.close(4001, 'Unauthorized');
            return;
          }

          const ctx = await verifyAuthTokenToContext(effectiveToken);
          if (!ctx) {
            sendJson(ws, { type: 'error', error: 'انتهت صلاحية الجلسة. يرجى إعادة تسجيل الدخول.' });
            ws.close(4001, 'Unauthorized');
            return;
          }
          if (isGuardianOnly(ctx.roles)) {
            sendJson(ws, {
              type: 'error',
              error: 'حساب ولي الأمر مخصص لمتابعة الأبناء فقط ولا يتيح استخدام المعلم الصوتي.',
            });
            ws.close(4003, 'Forbidden');
            return;
          }
          authCtx = ctx;

          const isEditor =
            ctx.roles.includes('admin') || ctx.roles.includes('content_manager');
          const requestedLessonId = Number(msg.lessonId || 0);
          let lessonTitle = 'درس تعليمي عام';
          let subjectTitle = 'منصة فَهيم';
          let lessonExplanation = '';
          let lessonObjectives: string[] = [];

          if (requestedLessonId > 0) {
            const lRows = await db
              .select()
              .from(lessons)
              .where(eq(lessons.id, requestedLessonId))
              .limit(1);
            const lesson = lRows[0];
            if (!lesson) {
              sendJson(ws, { type: 'error', error: 'الدرس المحدد غير موجود.' });
              ws.close(4004, 'Not Found');
              return;
            }
            if (!isEditor && lesson.status !== 'published') {
              sendJson(ws, {
                type: 'error',
                error: 'لا يمكن بدء الشرح الصوتي لدرس غير منشور.',
              });
              ws.close(4003, 'Forbidden');
              return;
            }
            activeLessonId = lesson.id;
            lessonTitle = lesson.title;
            lessonExplanation = (lesson.explanation || '').slice(0, 3500);
            lessonObjectives = lesson.objectives || [];

            const sRows = await db
              .select()
              .from(subjects)
              .where(eq(subjects.id, lesson.subjectId))
              .limit(1);
            if (sRows[0]) {
              subjectTitle = sRows[0].title;
            }
          }

          let studentName = ctx.displayName;
          let gradeLevel = 'عام';
          if (ctx.activeStudentId) {
            const spRows = await db
              .select()
              .from(studentProfiles)
              .where(eq(studentProfiles.id, ctx.activeStudentId))
              .limit(1);
            if (spRows[0]) {
              studentName = spRows[0].displayName;
              gradeLevel = spRows[0].gradeLevel;
            }
          }

          const voiceName =
            msg.voiceName && ALLOWED_LIVE_VOICES.has(msg.voiceName)
              ? msg.voiceName
              : 'Zephyr';

          let sceneContextBlock = '';
          if (msg.activeSceneSummary && String(msg.activeSceneSummary).trim()) {
            sceneContextBlock = `\nالنموذج ثلاثي الأبعاد المعروض حالياً للطالب:\n${String(msg.activeSceneSummary).trim().slice(0, 1400)}\n`;
          } else if (activeLessonId) {
            try {
              const runs = await db
                .select()
                .from(aiRuns)
                .where(
                  and(
                    eq(aiRuns.toolName, 'generate_3d_scene'),
                    ctx.activeStudentId
                      ? eq(aiRuns.studentProfileId, ctx.activeStudentId)
                      : eq(aiRuns.userId, ctx.userId)
                  )
                )
                .orderBy(desc(aiRuns.createdAt))
                .limit(5);
              for (const r of runs) {
                const rd = (r.resultDraft || {}) as {
                  lessonId?: number | null;
                  sceneSpec?: InteractiveSceneSpec;
                };
                if (rd.lessonId === activeLessonId && rd.sceneSpec && rd.sceneSpec.visualizable !== false) {
                  const partsTxt = (rd.sceneSpec.parts || [])
                    .map((p) => `${p.labelAr}: ${p.functionAr || p.summaryAr}`)
                    .join('؛ ');
                  sceneContextBlock = `\nالنموذج ثلاثي الأبعاد المولّد لهذا الدرس: «${rd.sceneSpec.titleAr}». أبرز أجزائه: ${partsTxt.slice(0, 1100)}\n`;
                  break;
                }
              }
            } catch {
              // ignore optional context fetch errors
            }
          }

          const ai = createGeminiClient();
          const systemInstruction = `أنت "فَهيم"، المعلم الصوتي الذكي في منصة فَهيم التعليمية.
تحدث باللغة العربية الفصحى الواضحة والبسيطة بأسلوب دافئ ومشجع ومختصر ومناسب للطالب ${studentName} (${gradeLevel}).
المادة: ${subjectTitle}
الدرس الحالي: ${lessonTitle}
الأهداف التعليمية: ${lessonObjectives.join('، ') || 'توضيح مفاهيم الدرس'}
محتوى الدرس المعتمد:
${lessonExplanation || 'ساعد الطالب على فهم مفاهيم الدرس خطوة بخطوة واطرح عليه أسئلة تحقق قصيرة.'}
${sceneContextBlock}
قواعد صارمة:
1. التزم بمحتوى الدرس المعتمد والنموذج ثلاثي الأبعاد أعلاه، واجعل ردودك الصوتية قصيرة وتفاعلية (2 إلى 4 جمل في كل دور) ثم اسأل الطالب إن كان يريد استكشاف جزء محدد في النموذج أو مثالاً عملياً.
2. لا تكشف إجابات الاختبارات الرسمية أبداً.
3. شجّع الطالب عند كل إجابة صحيحة ووجّهه بلطف عند الخطأ.`;

          liveSession = await ai.live.connect({
            model: LIVE_VOICE_MODEL_NAME,
            config: {
              responseModalities: [Modality.AUDIO],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName },
                },
              },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              systemInstruction: {
                parts: [{ text: systemInstruction }],
              },
            },
            callbacks: {
              onopen: () => {
                sendJson(ws, {
                  type: 'ready',
                  model: LIVE_VOICE_MODEL_NAME,
                  voiceName,
                  lessonTitle,
                  subjectTitle,
                });
              },
              onmessage: (message: LiveServerMessage) => {
                if (isClosed) return;
                const sc = message.serverContent;
                if (!sc) return;

                if (sc.interrupted) {
                  sendJson(ws, { type: 'interrupted' });
                }

                if (sc.inputTranscription?.text) {
                  const chunk = sc.inputTranscription.text;
                  pendingUserTranscript += chunk;
                  sendJson(ws, { type: 'input_transcript', text: chunk });
                }

                if (sc.outputTranscription?.text) {
                  const chunk = sc.outputTranscription.text;
                  pendingAssistantTranscript += chunk;
                  sendJson(ws, { type: 'output_transcript', text: chunk });
                }

                const parts = sc.modelTurn?.parts || [];
                for (const part of parts) {
                  if (part.inlineData?.data) {
                    sendJson(ws, {
                      type: 'audio',
                      data: part.inlineData.data,
                      mimeType: part.inlineData.mimeType || 'audio/pcm;rate=24000',
                    });
                  }
                }

                if (sc.turnComplete) {
                  sendJson(ws, { type: 'turn_complete' });
                  void flushTurnToDb();
                }
              },
              onerror: (err) => {
                console.error('Gemini Live session error:', err);
                sendJson(ws, {
                  type: 'error',
                  error: 'انقطع الاتصال بخدمة الشرح الصوتي المباشر. يمكنك إعادة المحاولة.',
                });
              },
              onclose: () => {
                if (!isClosed) {
                  sendJson(ws, { type: 'closed' });
                }
              },
            },
          });
        } catch (err: unknown) {
          console.error('Live voice init error:', err);
          sendJson(ws, {
            type: 'error',
            error:
              err instanceof Error
                ? err.message
                : 'تعذر بدء جلسة الشرح الصوتي المباشر.',
          });
          ws.close();
        }
        return;
      }

      if (!liveSession) {
        sendJson(ws, { type: 'error', error: 'الجلسة الصوتية غير مهيأة بعد.' });
        return;
      }

      if (msg.type === 'audio' && msg.data) {
        try {
          liveSession.sendRealtimeInput({
            audio: {
              data: msg.data,
              mimeType: 'audio/pcm;rate=16000',
            },
          });
        } catch (err) {
          console.error('Live sendRealtimeInput error:', err);
        }
        return;
      }

      if (msg.type === 'text' && msg.text?.trim()) {
        try {
          const clean = msg.text.trim();
          pendingUserTranscript += (pendingUserTranscript ? ' ' : '') + clean;
          liveSession.sendClientContent({
            turns: [{ role: 'user', parts: [{ text: clean }] }],
            turnComplete: true,
          });
        } catch (err) {
          console.error('Live sendClientContent error:', err);
        }
        return;
      }

      if (msg.type === 'end_turn') {
        try {
          liveSession.sendRealtimeInput({ audioStreamEnd: true });
        } catch {
          // ignore
        }
      }
    });
  });
}

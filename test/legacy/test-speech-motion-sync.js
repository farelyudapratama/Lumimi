#!/usr/bin/env node
/* test-speech-motion-sync.js — kontrak sinkronisasi motion↔audio dua fase.
 *
 * Root cause yang dijaga: applyActions() langsung playMotion lalu speak(),
 * sementara TTS masih fetch 10-16 dtk → motion habis sebelum suara; saat
 * suara mulai tersisa gaze scheduler acak → robotik/patah-patah.
 * Kontrak baru:
 *  - PRE-SPEECH: reaksi (expression/pose) langsung, speech-motion DITUNDA.
 *  - SPEECH: motion/gesture mulai dari onAudioStart = audio benar-benar bunyi
 *    (elemen audio `playing` / utterance `onstart`), bukan speak/fetch/reveal.
 *  - Scheduler mengalah ke MotionRuntime & saat talking bias ke user kecil.
 *
 * Run: node test/legacy/test-speech-motion-sync.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..', '..');
const appSrc = fs.readFileSync(path.join(ROOT, 'static', 'js', 'app.js'), 'utf8');
const brainSrc = fs.readFileSync(path.join(ROOT, 'src', 'client', 'agent', 'brain.ts'), 'utf8');

let pass = 0, fail = 0;
function ok(name, cond, detail) {
  if (cond) { pass++; console.log(`  PASS  ${name}${detail ? '  -> ' + detail : ''}`); }
  else { fail++; console.log(`  FAIL  ${name}${detail ? '  -> ' + detail : ''}`); }
}
function section(t) { console.log(`\n${t}`); }

section('speak(): teruskan onAudioStart + kembalikan status (SUPPRESS tidak bocor)');
ok('job membawa onAudioStart dari opts', /onAudioStart:\s*\n?\s*opts && typeof opts\.onAudioStart/.test(appSrc));
ok('speak SUPPRESS mengembalikan status', /if \(r\.status === "SUPPRESS"\) \{[\s\S]*?return "SUPPRESS"/.test(appSrc));
ok('speak QUEUED mengembalikan status', /if \(r\.status === "QUEUED"\) return "QUEUED"/.test(appSrc));

section('runSpeech(): jangkar sekali-guard, hanya saat claim aktif');
ok('fireAudioStart sekali-guard', /let audioStarted = false;[\s\S]*?const fireAudioStart = \(\) => \{[\s\S]*?if \(audioStarted\) return;/.test(appSrc));
ok('fireAudioStart hormati preempt dan selesai', /const fireAudioStart[\s\S]*?if \(!isActive\(\) \|\| ttsDone\) return;/.test(appSrc));
ok('tanpa model, bacaan langsung tetap memakai audio dan kelas lain tetap memicu audio-start', /if \(!state\.model && job\.cls !== "direct"\) \{\s*fireAudioStart\(\);/.test(appSrc));

section('titik akurat: playing/onstart, BUKAN reveal/fetch/speak');
ok('remote: onplaying memicu start', /audio\.onplaying = \(\) => \{[\s\S]*?fireStart\(\);/.test(appSrc));
ok('remote: play sebelum audio siap tidak memicu start', !/audio\.onplay\s*=/.test(appSrc));
ok('browser: onstart memicu start', /u\.onstart = \(\) => \{[\s\S]*?onAudioStart/.test(appSrc));
ok('browser: onboundary cadangan memicu start', /u\.onboundary = \(\) => \{[\s\S]*?onAudioStart/.test(appSrc));
ok('doRemoteTTS meneruskan onAudioStart dan emosi', /async function doRemoteTTS\(text, markDone, sess, ttsLang, onAudioStart, emotion\)/.test(appSrc));
ok('emosi ikut pada sintesis utuh dan per potongan', appSrc.includes('fetchTTSAudio(text, ttsLang, sig, emotion)') &&
  appSrc.includes('fetchTTSAudio(segments[i], ttsLang, sig, emotion)'));
ok('jalur satu-segmen meneruskan ke playTTSAudio', /playTTSAudio\(\s*blob,[\s\S]*?sess,\s*\n?\s*onAudioStart,?\s*\n?\s*\);/.test(appSrc));

section('jalur panggung mencapai TTS meski opsi emosi kosong');
const delivered = [];
const sandbox = {
  window: {}, state: { model: null }, currentModelConfig: () => ({}),
  ttsRemoteActive: () => true, setTimeout: () => 1, clearTimeout: () => {},
  doRemoteTTS: (text, _done, _sess, _lang, _start, emotion) => delivered.push([text, emotion]),
};
const stageSpeech = appSrc.slice(appSrc.indexOf('  function speak(text, onDone, opts)'), appSrc.indexOf('  // Executor policy:'));
vm.runInNewContext(`${stageSpeech}
  speak("bacaan langsung");
  state.model = {};
  speak("balasan Chat", null, { cls: "companion", emotion: "senang" });
`, sandbox);
ok('bacaan langsung dan balasan Chat sampai ke sintesis', JSON.stringify(delivered) ===
  JSON.stringify([["bacaan langsung", null], ["balasan Chat", "senang"]]));

section('pergantian gestur mengikuti kemajuan waktu audio');
const audio = { paused: false, duration: 14, playbackRate: 1, currentTime: 0, src: 'simulasi' };
const speaking = { model: {}, talking: true, aiLock: true, ttsAudio: audio };
const played = [];
let finish;
const clipStart = appSrc.indexOf('function playSpeechClip(');
const clipEnd = appSrc.indexOf('},', appSrc.indexOf('playEmotionClip(emotion);', clipStart));
const playClip = vm.runInNewContext(`(${appSrc.slice(clipStart,clipEnd+1)})`, {
  state: speaking, clipIsPlaying: () => false, performance: {now: () => audio.currentTime * 1000},
  motionRegistry: {speechMotion: () => ({id: `pose-${played.length}`, duration: 4})},
  motionRuntime: {
    isPlaying: () => !!finish,
    play: (id, opts) => {
      played.push(id);
      finish = () => { finish = null; opts.onDone(); };
      return true;
    },
  },
});
playClip('normal', 'Halo', 14000);
audio.currentTime = 5;
speaking.continueSpeechGesture(audio);
finish();
for (let i=0; i<10; i++) speaking.continueSpeechGesture(audio);
ok('audio berhenti maju: tidak menumpuk gestur', played.length === 1);
audio.currentTime = 6;
speaking.continueSpeechGesture(audio);
ok('ada ruang setelah jeda: pilih gestur berikutnya', played.length === 2);
audio.currentTime = 11;
speaking.continueSpeechGesture(audio);
finish();
audio.currentTime = 13;
speaking.continueSpeechGesture(audio);
ok('sisa audio terlalu pendek: tidak mulai gestur baru', played.length === 2);

section('scheduler: mengalah ke motion runtime saat talking');
ok('yield ke motionRuntime.isPlaying (bukan cuma clip)', /motionRuntime[\s\S]*?\.isPlaying\(\)/.test(appSrc));
ok('talking: bias face-user kuat', /if \(state\.talking\) \{[\s\S]*?r < 0\.85/.test(appSrc));
ok('talking: glance-soft kecil (bukan glance/think besar)', /glance-soft/.test(appSrc) && /ax: s \* R\(2, 4\)/.test(appSrc));
ok('tidak ada glance/think penuh di cabang talking', !/if \(state\.talking\) \{[\s\S]{0,800}?pickGazeIntent\(\)/.test(appSrc));

section('brain.ts dua fase (tanpa fixed delay untuk mulai motion)');
ok('reactionOnly vs speechOnly ada', /reactionOnly/.test(brainSrc) && /speechOnly/.test(brainSrc));
ok('reaction: motion/gesture dilewati', /!reactionOnly && actions\.motion/.test(brainSrc) && /!reactionOnly && gesture/.test(brainSrc));
ok('speech: expression/pose tidak diulang', /!speechOnly/.test(brainSrc));
ok('playSegments mendefer ke onAudioStart', /onAudioStart: startSpeechMotion/.test(brainSrc));
ok('SUPPRESS dimajukan (tidak bocor lock)', /speakStatus === "SUPPRESS"/.test(brainSrc));
ok('tidak ada setTimeout tetap untuk mulai motion', !/setTimeout\([^)]*startSpeechMotion/.test(brainSrc) && !/setTimeout\([^)]*speechOnly/.test(brainSrc));
ok('estimate hanya untuk fitToMs', /fitToMs: actions\.durationMs \|\| estimateSpeechMs\(segmentText\)/.test(brainSrc));

console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);

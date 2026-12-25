#!/usr/bin/env python3
"""Run acceptance/mutation experiments ONLY in a disposable scratch copy.

These small prototypes validate the tests; they are not proposed production
patches, complete synth implementations or evidence of clamp-policy approval.
Requires installed node_modules and Python 3.12+ (safe tar extraction).
"""
from pathlib import Path
import io, json, os, shutil, subprocess, tarfile, tempfile
repository = Path(__file__).resolve().parent.parent
root = Path(tempfile.mkdtemp(prefix="minimoog-pitch-foundation-"))
print("Scratch evidence: " + str(root), flush=True)
archive = subprocess.check_output(["git", "archive", "HEAD"], cwd=repository)
with tarfile.open(fileobj=io.BytesIO(archive)) as files:
    files.extractall(root, filter="data")
# Include the currently reviewed tests when run before committing, too.
for name in subprocess.check_output(["git", "ls-files", "-m", "-o", "--exclude-standard"], cwd=repository, text=True).splitlines():
    destination = root / name
    destination.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(repository / name, destination)
(root / "node_modules").symlink_to(repository / "node_modules", target_is_directory=True)
factory=root/'src/components/OscillatorBank/hooks/useOscillatorFactory.ts'
manager=root/'src/components/Minimoog/hooks/useModulationManager.ts'
original_factory=factory.read_text(); original_manager=manager.read_text()
base=root/'src/components/OscillatorBank/audio/baseOscillator.ts'; original_base=base.read_text()
correct=original_factory.replace('import { useEffect, useRef, useCallback, useMemo } from "react";', 'import { useEffect, useRef, useCallback, useMemo } from "react";\nimport { LinearAutomation } from "@/utils/linearAutomation";')
correct=correct.replace('voice: OscillatorInstance; played:', 'voice: OscillatorInstance; bend: LinearAutomation; played:')
correct=correct.replace('const owned = { context: audioContext, mixer: mixerNode, voice, played:', 'const owned = { context: audioContext, mixer: mixerNode, voice, bend: new LinearAutomation(voice.getNode()!.detune, audioContext.currentTime, 0), played:')
a=correct.index('  useEffect(() => {\n    const owned = voiceRef.current;')
b=correct.index('\n  const triggerAttack',a)
correct=correct[:a]+'''  useEffect(() => {
    const owned = voiceRef.current;
    if (!owned || !audioContext) return;
    const now = audioContext.currentTime;
    owned.bend.hold(now);
    owned.bend.ramp(masterTune * 100 + (state.frequency || 0) * 100 + detuneCents + (pitchWheel - 50) * 4, now + .003);
  }, [audioContext, mixerNode, pitchWheel, masterTune, state.frequency, detuneCents]);
''' + correct[b:]
correct=correct.replace('calculateFrequency(note, masterTune, state.frequency || 0, pitchWheel, detuneCents)', 'calculateFrequency(note, 0, 0, 50, 0)')
manager_correct='''import { useRef, useEffect, useCallback } from "react";
import { useSynthStore } from "@/store/synthStore";
export function useModulationManager(audioContext: AudioContext | null) {
  const { oscillatorModulationOn, modWheel } = useSynthStore();
  const signal = useRef<((time: number) => number) | null>(null);
  const lanes = useRef(new Map<string, { cleanup: () => void; raw: ConstantSourceNode; depth: GainNode }>());
  const settings = useRef({ oscillatorModulationOn, modWheel });
  useEffect(() => {
    settings.current = { oscillatorModulationOn, modWheel };
    for (const lane of lanes.current.values()) lane.depth.gain.setValueAtTime(oscillatorModulationOn ? 150 * (modWheel / 100) ** 2 : 0, audioContext!.currentTime);
  }, [audioContext, oscillatorModulationOn, modWheel]);
  const setModSignalFunction = useCallback((fn: (time: number) => number) => { signal.current = fn; }, []);
  const cleanupAll = useCallback(() => { for (const lane of lanes.current.values()) lane.cleanup(); }, []);
  useEffect(() => () => cleanupAll(), [cleanupAll]);
  const applyModulation = useCallback((node: OscillatorNode, id: string) => {
    if (!audioContext) return () => {};
    const raw = audioContext.createConstantSource(), depth = audioContext.createGain();
    raw.offset.value = signal.current?.(audioContext.currentTime) ?? 0;
    depth.gain.value = settings.current.oscillatorModulationOn ? 150 * (settings.current.modWheel / 100) ** 2 : 0;
    raw.connect(depth); depth.connect(node.detune); raw.start();
    const timer = setInterval(() => {
      if (audioContext.state === "running" && signal.current) raw.offset.setValueAtTime(signal.current(audioContext.currentTime), audioContext.currentTime);
    }, 16);
    const cleanup = () => { clearInterval(timer); raw.stop(); raw.disconnect(); depth.disconnect(); lanes.current.delete(id); };
    lanes.current.set(id, { raw, depth, cleanup }); return cleanup;
  }, [audioContext]);
  return { applyModulation, cleanupAll, isModulationActive: true, setModSignalFunction };
}
'''
results=[]
pattern='(#2|#3|#9|effective persistent voice pitch|moves bend)'
def run(name,f=correct,m=manager_correct,pattern=pattern,files=None,b=original_base):
 factory.write_text(f);manager.write_text(m);base.write_text(b)
 log=root/(name+'.log')
 command=[str(root/'node_modules/.bin/vitest'),'run',*(files or ['src/components/Minimoog/hooks/__tests__/voiceArchitectureAudit.test.ts','src/components/Minimoog/hooks/__tests__/voicePitch.test.ts']),'-t',pattern]
 import os
 env=dict(os.environ,VOICE_AUDIT_RED='1')
 p=subprocess.run(command,cwd=root,env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
 log.write_text(p.stdout)
 results.append({'name':name,'exit':p.returncode,'expectedAccepted':name.startswith('valid-'),'log':str(log),'summary':[x for x in p.stdout.splitlines() if 'Tests ' in x][-1:]})
 print(json.dumps(results[-1]),flush=True)
run('valid-detune-tuning')
# A second valid route carries cents in offset and the normalized signal in gain.
alt=manager_correct.replace('lane.depth.gain.setValueAtTime(oscillatorModulationOn ? 150 * (modWheel / 100) ** 2 : 0,', 'lane.raw.offset.setValueAtTime(oscillatorModulationOn ? 150 * (modWheel / 100) ** 2 : 0,')
alt=alt.replace('raw.offset.value = signal.current?.(audioContext.currentTime) ?? 0;', 'depth.gain.value = signal.current?.(audioContext.currentTime) ?? 0;').replace('depth.gain.value = settings.current.oscillatorModulationOn ?', 'raw.offset.value = settings.current.oscillatorModulationOn ?').replace('raw.offset.setValueAtTime(signal.current(audioContext.currentTime), audioContext.currentTime)', 'depth.gain.setValueAtTime(signal.current(audioContext.currentTime), audioContext.currentTime)')
run('valid-signal-in-gain',m=alt)
# An independent, valid frequency-owned tuning implementation. A short
# linear-Hz bridge splits at the old glide deadline when completion is close.
# This intentionally differs from the detune-based prototype above.
frequency_base=original_base.replace('  let baseFrequency: number | null = null;', '  let liveTune = 0, tuneFactor = 1;\n  let segment = { from: 440, to: 440, start: 0, end: 0 };\n  const noteAt = (time: number) => segment.end <= segment.start || time >= segment.end ? segment.to : segment.from + (segment.to - segment.from) * Math.max(0, (time - segment.start) / (segment.end - segment.start));\n  let baseFrequency: number | null = null;')
frequency_base=frequency_base.replace('    pitch.hold(now);\n    pitch.ramp(Number.isFinite(value) ? value : 440, now + transitionTime);', '    segment = { from: noteAt(now), to: value, start: now, end: now + transitionTime };\n    pitch.hold(now);\n    pitch.ramp(value * tuneFactor, now + transitionTime);')
frequency_base=frequency_base.replace('    getRangeMultiplier,\n    cleanup,', '    getRangeMultiplier,\n    retune: (cents: number) => {\n      if (!pitch || cents === liveTune) return;\n      const now = params.audioContext.currentTime, end = now + .003;\n      const previous = tuneFactor, next = 2 ** (cents / 1200);\n      pitch.hold(now);\n      if (segment.end > now && segment.end < end) {\n        const atDeadline = previous + (next - previous) * (segment.end - now) / .003;\n        pitch.ramp(noteAt(segment.end) * atDeadline, segment.end);\n      }\n      pitch.ramp(noteAt(end) * next, end);\n      if (segment.end > end) pitch.ramp(segment.to * next, segment.end);\n      tuneFactor = next; liveTune = cents;\n    },\n    cleanup,')
frequency_factory=correct.replace('owned.bend.ramp(masterTune * 100 + (state.frequency || 0) * 100 + detuneCents + (pitchWheel - 50) * 4, now + .003);', 'owned.bend.ramp((pitchWheel - 50) * 4, now + .003);\n    owned.voice.retune(masterTune * 100 + (state.frequency || 0) * 100 + detuneCents);')
run('valid-frequency-owned-tuning',f=frequency_factory,b=frequency_base)
run('missing-live-tuning',f=correct.replace('[audioContext, mixerNode, pitchWheel, masterTune, state.frequency, detuneCents]', '[audioContext, mixerNode, pitchWheel]'))
# A wrong tuning repair applies the live destination, losing the remaining glide.
reset=correct.replace('owned.bend.ramp(masterTune * 100 + (state.frequency || 0) * 100 + detuneCents + (pitchWheel - 50) * 4, now + .003);', 'owned.bend.ramp((pitchWheel - 50) * 4, now + .003);\n    if (owned.note) owned.voice.setFrequency(calculateFrequency(owned.note, masterTune, state.frequency || 0, 50, detuneCents), .003);')
run('live-tuning-resets-glide',f=reset)
restart=manager_correct.replace('for (const lane of lanes.current.values()) lane.depth.gain.setValueAtTime(oscillatorModulationOn ? 150 * (modWheel / 100) ** 2 : 0, audioContext!.currentTime);','for (const lane of lanes.current.values()) { lane.depth.gain.setValueAtTime(0, audioContext!.currentTime); setTimeout(() => lane.depth.gain.setValueAtTime(oscillatorModulationOn ? 150 * (modWheel / 100) ** 2 : 0, audioContext!.currentTime), 4); }')
run('four-ms-modulation-dropout',m=restart)
run('original-wheel-writer',f=original_factory)
run('frozen-modulation-phase',m=manager_correct.replace('signal.current(audioContext.currentTime)', '1').replace('signal.current?.(audioContext.currentTime)', '1'))
run('late-glide-completion',f=frequency_factory,b=frequency_base.replace('if (segment.end > now && segment.end < end)', 'if (false && segment.end > now && segment.end < end)'))
# Fixture exceptions must be rejected even with it.fails enabled.
audit=root/'src/components/Minimoog/hooks/__tests__/voiceArchitectureAudit.test.ts'
audit_original=audit.read_text();audit.write_text(audit_original.replace('  const audio = recordingAudioContext();\n  // The shared mock', '  throw new TypeError("deliberately broken fixture");\n  const audio = recordingAudioContext();\n  // The shared mock'))
# No RED: an unrelated error must not silently satisfy expected failure.
factory.write_text(correct);manager.write_text(manager_correct)
p=subprocess.run([str(root/'node_modules/.bin/vitest'),'run',str(audit.relative_to(root)),'-t','#9 master tuning must'],cwd=root,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
(root/'broken-fixture.log').write_text(p.stdout)
results.append({'name':'broken-fixture-with-it-fails','exit':p.returncode,'expectedAccepted':False,'log':str(root/'broken-fixture.log')});print(json.dumps(results[-1]),flush=True)
audit.write_text(audit_original)
factory.write_text(original_factory);manager.write_text(original_manager);base.write_text(original_base)
(root/'experiments.json').write_text(json.dumps(results,indent=2))
reasons = {
    'missing-live-tuning': 'tuning edit must apply live',
    'live-tuning-resets-glide': 'original glide progress',
    'four-ms-modulation-dropout': 'nonzero signal/depth was suppressed',
    'original-wheel-writer': 'bend must retain the original 2s glide trajectory',
    'frozen-modulation-phase': 'source phase must continue',
    'late-glide-completion': 'original glide progress',
    'broken-fixture-with-it-fails': 'deliberately broken fixture',
}
for result in results:
    if (result['exit'] == 0) != result['expectedAccepted']:
        raise SystemExit('Unexpected acceptance result: ' + result['name'])
    if not result['expectedAccepted'] and reasons[result['name']] not in Path(result['log']).read_text():
        raise SystemExit('Rejection did not reach its intended assertion: ' + result['name'])
print('All valid alternatives accepted; all mutations rejected at intended assertions.', flush=True)

#!/usr/bin/env python3
"""Validate composition regressions in a scratch copy; production is untouched.

PR #21's alternate prototypes are retained in that PR's history. These mutations
exercise the final frequency-owner and smoothed-lane implementation instead.
Requires installed node_modules and Python 3.12+ for safe tar extraction.
"""
from pathlib import Path
import io, json, os, shutil, subprocess, tarfile, tempfile, sys
repository = Path(__file__).resolve().parent.parent
root = Path(tempfile.mkdtemp(prefix="minimoog-composition-mutations-"))
print("Scratch evidence: " + str(root), flush=True)
with tarfile.open(fileobj=io.BytesIO(subprocess.check_output(["git", "archive", "HEAD"], cwd=repository))) as files:
    files.extractall(root, filter="data")
for name in subprocess.check_output(["git", "ls-files", "-m", "-o", "--exclude-standard"], cwd=repository, text=True).splitlines():
    target = root / name
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(repository / name, target)
(root / "node_modules").symlink_to(repository / "node_modules", target_is_directory=True)
paths = {
    "factory": "src/components/OscillatorBank/hooks/useOscillatorFactory.ts",
    "frequency": "src/components/OscillatorBank/audio/voiceFrequency.ts",
    "manager": "src/components/Minimoog/hooks/useModulationManager.ts",
    "wiring": "src/components/Minimoog/hooks/useAudio.ts",
    "bounds": "src/utils/frequencyUtils.ts",
    "linear": "src/utils/linearAutomation.ts",
}
originals = {key: (root / path).read_text() for key, path in paths.items()}

def changed(key, before, after):
    assert before in originals[key], "Mutation anchor missing: " + before
    return originals[key].replace(before, after)

cases = [
    ("valid-current", {}, None),
    ("missing-live-tuning", {"factory": changed("factory", "voiceRef.current?.voice.setTuning(calculateTuningRatio(masterTune, state.frequency, detuneCents));", "/* deliberately omitted live tuning */")}, "tuning edit must apply live"),
    ("bend-restarts-glide", {"factory": changed("factory", "voiceRef.current?.voice.setBend(pitchBendCents(pitchWheel));", "const owned = voiceRef.current; owned?.voice.setBend(pitchBendCents(pitchWheel)); if (owned?.note) owned.voice.setFrequency(noteToFrequency(owned.note), .003);")}, "bend must retain the original 2s glide trajectory"),
    ("tuning-applied-twice", {"frequency": changed("frequency", "this.rawTo = Number.isFinite(frequency) && frequency > 0 ? frequency : 440", "this.rawTo = Number.isFinite(frequency) && frequency > 0 ? frequency * this.tuning.to : 440")}, "first note: oscillator1"),
    ("tuning-lost-on-next-note", {"frequency": changed("frequency", "  setNote(frequency: number, seconds: number) {", "  private noteEvents = 0;\n  setNote(frequency: number, seconds: number) {\n    if (this.noteEvents++ > 1) this.setTuning(1);")}, "note after a held edit: oscillator1"),
    ("live-tuning-only-on-oscillator1", {"factory": changed("factory", "voiceRef.current?.voice.setTuning", 'if (oscillatorKey === "oscillator1" || !voiceRef.current?.played) voiceRef.current?.voice.setTuning')}, "live edit: oscillator2"),
    ("interrupted-tuning-jumps", {"frequency": changed("frequency", "const now = this.context.currentTime, current = this.schedule.hold(now);", "const now = this.context.currentTime;\n    if (this.tuning.end > now) this.schedule.reset(this.schedule.valueAt(this.tuning.end), now);\n    const current = this.schedule.hold(now);")}, "second edit must start from the sounding pitch"),
    ("late-glide-completion", {"frequency": changed("frequency", "[this.note.end, this.tuning.end]", "[this.note.end > now && this.note.end < this.tuning.end ? this.tuning.end : this.note.end, this.tuning.end]")}, "original glide progress"),
    ("instant-depth", {"manager": changed("manager", "audioContext.currentTime + PITCH_TRANSITION", "audioContext.currentTime")}, "depth edit begins at effective scheduled depth"),
    ("depth-dropout", {"manager": changed("manager", "      lane.depth.hold(audioContext.currentTime);\n      lane.depth.ramp(target, audioContext.currentTime + PITCH_TRANSITION);", "      lane.depth.reset(0, audioContext.currentTime);\n      setTimeout(() => { lane.depth.hold(audioContext.currentTime); lane.depth.ramp(target, audioContext.currentTime + PITCH_TRANSITION); }, 4);")}, "depth edit begins at effective scheduled depth"),
    ("frozen-modulation-phase", {"manager": changed("manager", "const value = signal.current(audioContext.currentTime);", "const value = 1;")}, "source phase must continue"),
    ("modulation-lanes-disconnected", {"manager": changed("manager", "gain.connect(node.detune);", 'if (id === "oscillator1") gain.connect(node.detune);')}, "full depth: oscillator2"),
    ("modulation-depth-only-on-oscillator1", {"manager": changed("manager", "for (const lane of lanes.current.values())", 'for (const [id, lane] of lanes.current) if (id === "oscillator1")')}, "full depth: oscillator2"),
    ("no-nyquist-headroom", {"bounds": changed("bounds", "Math.min(22050, sampleRate / 2 / (range * 2 ** ((MAX_BEND_CENTS + MAX_MODULATION_CENTS + 1) / 1200)))", "22050")}, "combined effective pitch must stay below Nyquist"),
    ("stale-registration", {"manager": changed("manager", "!lifetime.active || ", "")}, "stale manager must not allocate"),
    ("idle-lanes-sample", {"manager": changed("manager", " && targetRef.current > 0) sample();", ") sample();")}, ("idle oscillator lanes must not consume filter noise", "the held envelope starts when modulation does")),
    ("stale-sample-on-enable", {"manager": changed("manager", "      if (enabling && lane.depth.valueAt(audioContext.currentTime) === 0) lane.sample();\n", "")}, "fade-in must use the current signal"),
    ("resample-during-fade-reversal", {"manager": changed("manager", "enabling && lane.depth.valueAt(audioContext.currentTime) === 0", "enabling")}, "reversal starts at the sounding depth"),
    ("resample-on-depth-edit", {"manager": changed("manager", "if (enabling && lane.depth.valueAt(audioContext.currentTime) === 0) lane.sample();", "if (enabling ? lane.depth.valueAt(audioContext.currentTime) === 0 : target > 0) lane.sample();")}, "depth edits take no samples"),
    ("late-signal-wiring", {"wiring": changed("wiring", "useLayoutEffect", "useEffect")}, "stale modulation source"),
    ("signal-not-wired", {"wiring": changed("wiring", "modulationManager.setModSignalFunction(getModulationSignal);", "")}, "the held envelope starts when modulation does"),
    ("bend-lost-on-new-graph", {"factory": changed("factory", "[audioContext, mixerNode, pitchWheel]", "[pitchWheel]")}, "replacement keeps bend and modulation"),
    ("tuning-lost-on-new-graph", {"factory": changed("factory", "[audioContext, mixerNode, masterTune, state.frequency, detuneCents]", "[masterTune, state.frequency, detuneCents]")}, "replacement keeps tuning"),
    ("interrupted-glide-origin-lost", {"frequency": changed("frequency", "this.rawFrom = this.note.end <= now && this.lastRange === this.range() ? this.rawTo : from;", "this.rawFrom = this.rawTo;")}, "interrupted glide keeps its own origin and deadline"),
    ("stale-getter-hold", {"linear": changed("linear", "const value = this.valueAt(time);", "const value = this.param.value;")}, "second bend must start from the effective scheduled pitch"),
]
results = []
for name, replacements, reason in cases:
    selected = next((arg.split("=", 1)[1] for arg in sys.argv if arg.startswith("--case=")), None)
    if selected and selected != name:
        continue
    for key, path in paths.items():
        (root / path).write_text(replacements.get(key, originals[key]))
    if replacements:
        for key, contents in replacements.items():
            saved = root / "variants" / name / paths[key]
            saved.parent.mkdir(parents=True, exist_ok=True)
            saved.write_text(contents)
    command = [str(root / "node_modules/.bin/vitest"), "run",
        "src/components/Minimoog/hooks/__tests__/voiceArchitectureAudit.test.ts",
        "src/components/Minimoog/hooks/__tests__/voicePitch.test.ts",
        "src/components/Minimoog/hooks/__tests__/pitchComposition.test.ts",
        "src/components/Minimoog/hooks/__tests__/modulationSampling.test.ts",
        "-t", r"^(?!#(?:4|5|6|8) |preexisting:)"]
    result = subprocess.run(command, cwd=root, env=dict(os.environ, VOICE_AUDIT_RED="1"), stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    log = root / (name + ".log"); log.write_text(result.stdout)
    valid = result.returncode == 0 if reason is None else result.returncode != 0 and all(text in result.stdout for text in ((reason,) if isinstance(reason, str) else reason))
    row = {"name": name, "exit": result.returncode, "expectedOutcome": valid, "log": str(log),
        "summary": [line for line in result.stdout.splitlines() if "Tests " in line][-1:]}
    results.append(row); print(json.dumps(row), flush=True)
for key, path in paths.items():
    (root / path).write_text(originals[key])
(root / "experiments.json").write_text(json.dumps(results, indent=2))
if not all(row["expectedOutcome"] for row in results):
    raise SystemExit("At least one mutation missed its expected outcome/assertion; inspect scratch logs.")
print("Current implementation accepted; every mutation rejected at its intended assertion.", flush=True)

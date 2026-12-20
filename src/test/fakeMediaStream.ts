import { vi } from "vitest";

export class FakeMediaStreamTrack
  extends EventTarget
  implements MediaStreamTrack
{
  contentHint = "";
  enabled = true;
  id = crypto.randomUUID();
  kind = "audio";
  label = "Fake microphone";
  muted = false;
  onended = null;
  onmute = null;
  onunmute = null;
  readyState: MediaStreamTrackState = "live";
  stop = vi.fn(() => {
    this.readyState = "ended";
  });
  applyConstraints = vi.fn(() => Promise.resolve());
  clone = vi.fn(() => new FakeMediaStreamTrack());
  getCapabilities = vi.fn(() => ({}));
  getConstraints = vi.fn(() => ({}));
  getSettings = vi.fn(() => ({}));
}

export class FakeMediaStream extends EventTarget implements MediaStream {
  id = crypto.randomUUID();
  onaddtrack = null;
  onremovetrack = null;
  readonly tracks: FakeMediaStreamTrack[] = [new FakeMediaStreamTrack()];

  get active() {
    return this.tracks.some((track) => track.readyState === "live");
  }

  addTrack = vi.fn();
  removeTrack = vi.fn();
  clone = vi.fn(() => new FakeMediaStream());
  getAudioTracks = vi.fn(() => this.tracks);
  getVideoTracks = vi.fn(() => []);
  getTracks = vi.fn(() => this.tracks);
  getTrackById = vi.fn(
    (id: string) => this.tracks.find((track) => track.id === id) ?? null
  );
}

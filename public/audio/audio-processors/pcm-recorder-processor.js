/**
 * Copies the Minimoog's final mix into small float blocks on the audio thread.
 * The extra output is silent: the recorder's zero-gain sink is what keeps this
 * processor pulled by the graph, and the sound path is untouched.
 */
const BLOCK_FRAMES = 4096;

class PcmRecorderProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const settings = options?.processorOptions ?? {};
    this.channelCount = settings.channels === 1 ? 1 : 2;
    this.maxFrames = settings.maxFrames > 0 ? settings.maxFrames : 0;
    this.deferCapture = Boolean(settings.deferCapture);
    this.capturing = !this.deferCapture;
    this.frames = 0;
    this.fill = 0;
    this.capped = false;
    this.buffers = Array.from(
      { length: this.channelCount },
      () => new Float32Array(BLOCK_FRAMES)
    );
    this.port.onmessage = (event) => this.onMessage(event.data);
  }

  onMessage(message) {
    if (!message) return;
    if (message.type === "begin") {
      if (!this.capturing) {
        this.capturing = true;
        this.frames = 0;
      }
      return;
    }
    if (message.type === "stop") {
      this.flush();
      this.port.postMessage({ type: "stopped" });
    }
  }

  flush() {
    if (this.fill === 0) return;
    const channels = this.buffers.map((buffer) =>
      buffer.slice(0, this.fill)
    );
    this.port.postMessage(
      { type: "chunk", frames: this.fill, channels },
      channels.map((channel) => channel.buffer)
    );
    this.buffers = this.buffers.map(() => new Float32Array(BLOCK_FRAMES));
    this.fill = 0;
  }

  process(inputs) {
    if (!this.capturing || this.capped) return true;
    const input = inputs[0];
    if (!input || input.length === 0 || !input[0]) return true;

    const frames = input[0].length;
    for (let frame = 0; frame < frames; frame++) {
      if (this.maxFrames > 0 && this.frames >= this.maxFrames) {
        this.capped = true;
        break;
      }
      for (let channel = 0; channel < this.channelCount; channel++) {
        let value = 0;
        if (this.channelCount === 1) {
          const left = input[0];
          const right = input[1] ?? input[0];
          value = (left[frame] + right[frame]) / 2;
        } else {
          const source = input[channel] ?? input[0];
          value = source[frame];
        }
        this.buffers[channel][this.fill] = value;
      }
      this.fill++;
      this.frames++;
      if (this.fill === BLOCK_FRAMES) this.flush();
    }

    // Fire the cap in the same block that reaches maxFrames, not one block
    // later, so the take stops exactly at the limit.
    if (this.maxFrames > 0 && this.frames >= this.maxFrames) this.capped = true;
    if (this.capped) {
      this.flush();
      this.port.postMessage({ type: "cap", frames: this.frames });
    }
    return true;
  }
}

registerProcessor("pcm-recorder-processor", PcmRecorderProcessor);

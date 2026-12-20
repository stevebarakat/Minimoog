export type MicrophoneErrorFeedback = {
  title: string;
  description: string;
};

const MICROPHONE_CONSTRAINTS: MediaStreamConstraints = {
  audio: {
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
  },
};

export function requestMicrophone(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    return Promise.reject(new DOMException("", "NotSupportedError"));
  }
  return navigator.mediaDevices.getUserMedia(MICROPHONE_CONSTRAINTS);
}

export function stopStream(stream: MediaStream) {
  stream.getTracks().forEach((track) => track.stop());
}

export type MicrophoneConsumer = {
  accept: (stream: MediaStream) => void;
  reject: (error: unknown) => void;
};

export type MicrophoneRequest = {
  consumer: MicrophoneConsumer | null;
};

export function startMicrophoneRequest(
  onSettled: (request: MicrophoneRequest) => void
): MicrophoneRequest {
  const request: MicrophoneRequest = { consumer: null };
  requestMicrophone().then(
    (stream) => {
      onSettled(request);
      if (request.consumer) request.consumer.accept(stream);
      else stopStream(stream);
    },
    (error) => {
      onSettled(request);
      request.consumer?.reject(error);
    }
  );
  return request;
}

function errorName(error: unknown) {
  return error instanceof Error || error instanceof DOMException
    ? error.name
    : "";
}

export function describeMicrophoneError(
  error: unknown
): MicrophoneErrorFeedback {
  switch (errorName(error)) {
    case "NotAllowedError":
    case "SecurityError":
      return {
        title: "Microphone access denied",
        description:
          "Allow microphone access in your browser's site settings, then turn External Input on again.",
      };
    case "NotFoundError":
    case "OverconstrainedError":
      return {
        title: "No microphone found",
        description: "Connect a microphone or audio input, then try again.",
      };
    case "NotReadableError":
    case "AbortError":
      return {
        title: "Microphone unavailable",
        description:
          "Another app may be using the microphone. Close it, then try again.",
      };
    case "NotSupportedError":
      return {
        title: "External Input not supported",
        description:
          "This browser can't capture audio here. Use a current browser over HTTPS.",
      };
    default:
      return {
        title: "External Input failed to start",
        description: "The microphone couldn't be initialized. Try again.",
      };
  }
}

import { beforeEach, describe, expect, it } from "vitest";
import type { WebSocket } from "ws";
import { createBridge } from "../bridge";
import { createUploadCollector } from "../upload";

class FakeSocket {
  sent: string[] = [];
  bufferedAmount = 0;
  send = (data: unknown) => {
    this.sent.push(String(data));
  };
  close = () => undefined;
}

function makeBridge(options: { defaultTimeoutMs?: number } = {}) {
  const holder: { socket: FakeSocket | null; startError: string | null } = {
    socket: null,
    startError: null,
  };
  const collector = createUploadCollector();
  const bridge = createBridge({
    getSocket: () => holder.socket as unknown as WebSocket | null,
    getStartError: () => holder.startError,
    collector,
    defaultTimeoutMs: options.defaultTimeoutMs ?? 5000,
  });
  return { holder, collector, bridge };
}

function requestFrom(socket: FakeSocket, index = 0) {
  return JSON.parse(socket.sent[index]) as { id: number; type: string };
}

describe("page bridge", () => {
  let fake: ReturnType<typeof makeBridge>;

  beforeEach(() => {
    fake = makeBridge();
  });

  it("rejects with the startup error before the no-page error", async () => {
    fake.holder.startError =
      "Minimoog AI bridge could not start: port in use";
    await expect(fake.bridge.send({ type: "getState" })).rejects.toThrow(
      "port in use"
    );
    fake.holder.startError = null;
    await expect(fake.bridge.send({ type: "getState" })).rejects.toThrow(
      "No Minimoog page connected"
    );
  });

  it("survives a reconnect and answers through the live page", async () => {
    const first = new FakeSocket();
    fake.holder.socket = first;
    const firstRequest = fake.bridge.send({ type: "getState" });
    const firstId = requestFrom(first).id;
    fake.bridge.handleMessage(
      first as unknown as WebSocket,
      JSON.stringify({ id: firstId, ok: true, result: { old: true } }),
      false
    );
    await expect(firstRequest).resolves.toEqual({ old: true });

    const second = new FakeSocket();
    fake.holder.socket = second;
    const secondRequest = fake.bridge.send({ type: "listPresets" });
    const secondId = requestFrom(second).id;
    fake.bridge.handleMessage(
      second as unknown as WebSocket,
      JSON.stringify({ id: secondId, ok: true, result: [] }),
      false
    );
    await expect(secondRequest).resolves.toEqual([]);
  });

  it("ignores a late close and frames from a replaced page", async () => {
    const old = new FakeSocket();
    fake.holder.socket = old;
    const pending = fake.bridge.send({ type: "getState" });
    const id = requestFrom(old).id;

    const fresh = new FakeSocket();
    fake.holder.socket = fresh;
    fake.bridge.handleClose(old as unknown as WebSocket);
    fake.bridge.handleMessage(
      old as unknown as WebSocket,
      Buffer.from([1, 2, 3]),
      true
    );

    fake.bridge.handleMessage(
      fresh as unknown as WebSocket,
      JSON.stringify({ id, ok: true, result: "still here" }),
      false
    );
    await expect(pending).resolves.toBe("still here");
  });

  it("rejects pending requests when the current page closes", async () => {
    const socket = new FakeSocket();
    fake.holder.socket = socket;
    const pending = fake.bridge.send({ type: "getState" });
    fake.bridge.handleClose(socket as unknown as WebSocket);
    await expect(pending).rejects.toThrow("closed");
  });

  it("times out when the page does not answer", async () => {
    const socket = new FakeSocket();
    fake.holder.socket = socket;
    fake = makeBridge({ defaultTimeoutMs: 10 });
    fake.holder.socket = socket;
    await expect(fake.bridge.send({ type: "getState" })).rejects.toThrow(
      "did not answer in time"
    );
  });

  it("ties the stop upload to exactly one request", async () => {
    const socket = new FakeSocket();
    fake.holder.socket = socket;

    const stopped = fake.bridge.stopRecording();
    const id = requestFrom(socket).id;
    fake.bridge.handleMessage(
      socket as unknown as WebSocket,
      Buffer.from([1, 2, 3]),
      true
    );
    fake.bridge.handleMessage(
      socket as unknown as WebSocket,
      JSON.stringify({ id, ok: true, result: { byteLength: 3 } }),
      false
    );

    const result = await stopped;
    expect(result.requestId).toBe(id);
    expect(Array.from(result.wav)).toEqual([1, 2, 3]);
  });

  it("refuses an upload whose byte count does not match", async () => {
    const socket = new FakeSocket();
    fake.holder.socket = socket;
    const stopped = fake.bridge.stopRecording();
    const id = requestFrom(socket).id;
    fake.bridge.handleMessage(
      socket as unknown as WebSocket,
      Buffer.from([1, 2]),
      true
    );
    fake.bridge.handleMessage(
      socket as unknown as WebSocket,
      JSON.stringify({ id, ok: true, result: { byteLength: 9 } }),
      false
    );
    await expect(stopped).rejects.toThrow("9 bytes");
  });

  it("increments the play generation before allNotesOff answers", async () => {
    const socket = new FakeSocket();
    fake.holder.socket = socket;
    const cancelling = fake.bridge.cancelSequence();
    expect(fake.bridge.isCancelled(0)).toBe(true);
    const id = requestFrom(socket).id;
    fake.bridge.handleMessage(
      socket as unknown as WebSocket,
      JSON.stringify({ id, ok: true, result: null }),
      false
    );
    await expect(cancelling).resolves.toBe(1);
    expect(fake.bridge.isCancelled(1)).toBe(false);
  });

  it("cancels a running phrase without sending to the page", () => {
    fake.bridge.cancelPlayback();
    expect(fake.bridge.isCancelled(0)).toBe(true);
    expect(fake.holder.socket).toBeNull();
  });

  it("swallows a failed allNotesOff", async () => {
    const socket = new FakeSocket();
    fake.holder.socket = socket;
    const cancelling = fake.bridge.cancelSequence();
    const id = requestFrom(socket).id;
    fake.bridge.handleMessage(
      socket as unknown as WebSocket,
      JSON.stringify({ id, ok: false, error: "no page" }),
      false
    );
    await expect(cancelling).resolves.toBe(1);
  });

  it("answers recorderStatus from the page", async () => {
    const socket = new FakeSocket();
    fake.holder.socket = socket;
    const status = fake.bridge.recorderStatus();
    const id = requestFrom(socket).id;
    fake.bridge.handleMessage(
      socket as unknown as WebSocket,
      JSON.stringify({
        id,
        ok: true,
        result: { attached: true, status: "recording", owner: "ai" },
      }),
      false
    );
    await expect(status).resolves.toEqual({
      attached: true,
      status: "recording",
      owner: "ai",
    });
  });

  it("sends saved and failed notices when a page is there", () => {
    const socket = new FakeSocket();
    fake.holder.socket = socket;
    fake.bridge.notifySaved(4, "/tmp/a.wav");
    fake.bridge.notifySaveFailed(4, "disk full");
    expect(JSON.parse(socket.sent[0])).toEqual({
      type: "recordingSaved",
      id: 4,
      path: "/tmp/a.wav",
    });
    expect(JSON.parse(socket.sent[1])).toEqual({
      type: "recordingSaveFailed",
      id: 4,
      error: "disk full",
    });
  });

  it("does not throw on notices with no page", () => {
    expect(() => fake.bridge.notifySaved(1, "/tmp/a.wav")).not.toThrow();
    expect(() => fake.bridge.notifySaveFailed(1, "nope")).not.toThrow();
  });

  it("reports whether a page is connected", () => {
    expect(fake.bridge.isConnected()).toBe(false);
    fake.holder.socket = new FakeSocket();
    expect(fake.bridge.isConnected()).toBe(true);
  });
});

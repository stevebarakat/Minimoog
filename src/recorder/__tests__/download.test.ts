import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { downloadWav } from "../download";

describe("downloadWav", () => {
  const click = vi.fn();
  let originalCreate: typeof URL.createObjectURL;
  let originalRevoke: typeof URL.revokeObjectURL;

  beforeEach(() => {
    originalCreate = URL.createObjectURL;
    originalRevoke = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => "blob:minimoog-test");
    URL.revokeObjectURL = vi.fn();
    click.mockClear();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement
    ) {
      click(this);
    });
  });

  afterEach(() => {
    URL.createObjectURL = originalCreate;
    URL.revokeObjectURL = originalRevoke;
    vi.restoreAllMocks();
  });

  it("downloads under the take's file name", () => {
    const bytes = new Uint8Array([1, 2, 3, 4]);
    downloadWav({ wav: bytes, fileName: "minimoog_2026-01-02_03-04-05.wav" });

    expect(click).toHaveBeenCalledTimes(1);
    const anchor = click.mock.calls[0][0] as HTMLAnchorElement;
    expect(anchor.download).toBe("minimoog_2026-01-02_03-04-05.wav");
    expect(anchor.href).toBe("blob:minimoog-test");
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    const blob = (URL.createObjectURL as ReturnType<typeof vi.fn>).mock
      .calls[0][0] as Blob;
    expect(blob.size).toBe(bytes.byteLength);
  });

  it("releases the temporary URL and removes the link", () => {
    downloadWav({ wav: new Uint8Array([1]), fileName: "a.wav" });
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:minimoog-test");
    expect(document.querySelector("a[download]")).toBeNull();
  });
});

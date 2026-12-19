import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi } from "vitest";
import { Tooltip } from "../Tooltip";
import { renderWithProviders } from "@/test/testHelpers";

vi.mock("@/utils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils")>()),
  useIsTouchDevice: () => true,
}));

describe("Tooltip on touch devices", () => {
  it("shows the hint without taking focus from the control", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <Tooltip content="Adjusts the volume">
        <button>Volume</button>
      </Tooltip>
    );

    const control = screen.getByRole("button", { name: "Volume" });
    await user.click(control);

    expect(await screen.findByText("Adjusts the volume")).toBeInTheDocument();
    expect(control).toHaveFocus();
  });
});

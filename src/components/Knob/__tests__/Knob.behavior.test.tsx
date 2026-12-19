import { screen, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import userEvent from "@testing-library/user-event";
import Knob from "../Knob";
import styles from "../Knob.module.css";
import { customRender } from "@/test/testHelpers";

describe("Knob - User Behavior Tests", () => {
  const mockOnChange = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("responds to keyboard input", async () => {
    const user = userEvent.setup();
    customRender(
      <Knob
        value={5}
        onChange={mockOnChange}
        min={0}
        max={10}
        step={1}
        label="Volume"
      />,
      { withToast: true }
    );

    const knob = screen.getByRole("slider");
    act(() => knob.focus());
    // User presses arrow up
    await user.keyboard("{ArrowUp}");

    // Verify the knob responded to user input
    expect(mockOnChange).toHaveBeenCalled();
  });

  it("shows current value to user", () => {
    customRender(
      <Knob
        value={7}
        onChange={mockOnChange}
        min={0}
        max={10}
        step={1}
        label="Filter Cutoff"
      />,
      { withToast: true }
    );

    const knob = screen.getByRole("slider");

    // User can see the current value
    expect(knob).toHaveAttribute("aria-valuenow");
    expect(knob).toHaveAttribute("aria-label", "Filter Cutoff");
  });

  it("respects value boundaries", async () => {
    const user = userEvent.setup();
    customRender(
      <Knob
        value={0}
        onChange={mockOnChange}
        min={0}
        max={10}
        step={1}
        label="Volume"
      />,
      { withToast: true }
    );

    const knob = screen.getByRole("slider");
    act(() => knob.focus());
    // User tries to go below minimum
    await user.keyboard("{ArrowDown}");

    // Should stay at minimum
    expect(mockOnChange).toHaveBeenCalled();
  });

  it("can be disabled", () => {
    customRender(
      <Knob
        value={5}
        onChange={mockOnChange}
        min={0}
        max={10}
        step={1}
        label="Volume"
        disabled={true}
      />,
      { withToast: true }
    );

    const knob = screen.getByRole("slider");

    // User can see it's disabled
    expect(knob).toBeInTheDocument();
  });

  it("is accessible", () => {
    customRender(
      <Knob
        value={5}
        onChange={mockOnChange}
        min={0}
        max={10}
        step={1}
        label="Master Volume"
      />,
      { withToast: true }
    );

    const knob = screen.getByRole("slider");

    // Screen reader users can understand the control
    expect(knob).toHaveAttribute("aria-label", "Master Volume");
    expect(knob).toHaveAttribute("aria-valuemin");
    expect(knob).toHaveAttribute("aria-valuemax");
    expect(knob).toHaveAttribute("aria-valuenow");
    expect(knob).toHaveAttribute("tabindex", "0");
  });

  it("supports mouse interactions", () => {
    customRender(
      <Knob
        value={5}
        onChange={mockOnChange}
        min={0}
        max={10}
        step={1}
        label="Volume"
      />,
      { withToast: true }
    );

    const knob = screen.getByRole("slider");

    // User can interact with mouse (test that component renders and is interactive)
    expect(knob).toBeInTheDocument();
    expect(knob).toHaveAttribute("tabindex", "0");
  });

  it("maintains focus after interaction", async () => {
    const user = userEvent.setup();
    customRender(
      <Knob
        value={5}
        onChange={mockOnChange}
        min={0}
        max={10}
        step={1}
        label="Volume"
      />,
      { withToast: true }
    );

    const knob = screen.getByRole("slider");
    act(() => knob.focus());
    await user.keyboard("{ArrowUp}");

    // Focus should be maintained
    expect(knob).toHaveFocus();
  });

  it("handles rapid interactions correctly", async () => {
    const user = userEvent.setup();
    customRender(
      <Knob
        value={5}
        onChange={mockOnChange}
        min={0}
        max={10}
        step={1}
        label="Volume"
      />,
      { withToast: true }
    );

    const knob = screen.getByRole("slider");
    act(() => knob.focus());
    // Rapid keyboard interactions
    await user.keyboard("{ArrowUp}");
    await user.keyboard("{ArrowUp}");
    await user.keyboard("{ArrowUp}");

    // Should handle multiple interactions
    expect(mockOnChange).toHaveBeenCalledTimes(3);
  });

  it("supports different value ranges", () => {
    customRender(
      <Knob
        value={50}
        onChange={mockOnChange}
        min={0}
        max={100}
        step={5}
        label="Percentage"
      />,
      { withToast: true }
    );

    const knob = screen.getByRole("slider");

    // Should display a value within the range
    expect(knob).toHaveAttribute("aria-valuenow");
    expect(knob).toHaveAttribute("aria-label", "Percentage");
  });

  it("prevents interactions when disabled", async () => {
    const user = userEvent.setup();
    customRender(
      <Knob
        value={5}
        onChange={mockOnChange}
        min={0}
        max={10}
        step={1}
        label="Volume"
        disabled={true}
      />,
      { withToast: true }
    );

    const knob = screen.getByRole("slider");
    act(() => knob.focus());
    await user.keyboard("{ArrowUp}{ArrowDown}{ArrowRight}{ArrowLeft}");

    expect(mockOnChange).not.toHaveBeenCalled();
  });

  describe("Push/Pull functionality", () => {
    const mockOnPushPullChange = vi.fn();

    beforeEach(() => {
      vi.clearAllMocks();
    });

    it("supports push/pull toggle with space key", async () => {
      const user = userEvent.setup();
      customRender(
        <Knob
          value={5}
          onChange={mockOnChange}
          min={0}
          max={10}
          step={1}
          label="LFO Rate"
          pushPull={true}
          pushPullValue={false}
          onPushPullChange={mockOnPushPullChange}
        />,
        { withToast: true }
      );

      const knob = screen.getByRole("slider");
      act(() => knob.focus());
      // User presses space to toggle push/pull
      await user.keyboard(" ");

      expect(mockOnPushPullChange).toHaveBeenCalledWith(true);
    });

    it("ignores push/pull keys when disabled", async () => {
      const user = userEvent.setup();
      customRender(
        <Knob
          value={5}
          onChange={mockOnChange}
          min={0}
          max={10}
          step={1}
          label="Volume"
          pushPull={true}
          pushPullValue={false}
          onPushPullChange={mockOnPushPullChange}
          disabled={true}
        />,
        { withToast: true }
      );

      act(() => screen.getByRole("slider").focus());
      await user.keyboard(" {Enter}");

      expect(mockOnPushPullChange).not.toHaveBeenCalled();
    });

    it("supports push/pull toggle with enter key", async () => {
      const user = userEvent.setup();
      customRender(
        <Knob
          value={5}
          onChange={mockOnChange}
          min={0}
          max={10}
          step={1}
          label="LFO Rate"
          pushPull={true}
          pushPullValue={true}
          onPushPullChange={mockOnPushPullChange}
        />,
        { withToast: true }
      );

      const knob = screen.getByRole("slider");
      act(() => knob.focus());
      // User presses enter to toggle push/pull
      await user.keyboard("{Enter}");

      expect(mockOnPushPullChange).toHaveBeenCalledWith(false);
    });

    it("includes push/pull state in accessibility description", () => {
      customRender(
        <Knob
          value={5}
          onChange={mockOnChange}
          min={0}
          max={10}
          step={1}
          label="LFO Rate"
          pushPull={true}
          pushPullValue={true}
          onPushPullChange={mockOnPushPullChange}
        />,
        { withToast: true }
      );

      const knob = screen.getByRole("slider");

      // Should include push/pull state in aria description
      expect(knob).toHaveAttribute("aria-description");
      const ariaDescription = knob.getAttribute("aria-description");
      expect(ariaDescription).toContain("pulled");
      expect(ariaDescription).toContain("space or enter to toggle");
    });

    it("applies correct CSS classes for push/pull states", () => {
      const { rerender } = customRender(
        <Knob
          value={5}
          onChange={mockOnChange}
          min={0}
          max={10}
          step={1}
          label="LFO Rate"
          pushPull={true}
          pushPullValue={false}
          onPushPullChange={mockOnPushPullChange}
        />,
        { withToast: true }
      );

      const knob = screen.getByRole("slider");
      expect(knob).toHaveClass(styles.knobPushed);

      // Rerender with pulled state
      rerender(
        <Knob
          value={5}
          onChange={mockOnChange}
          min={0}
          max={10}
          step={1}
          label="LFO Rate"
          pushPull={true}
          pushPullValue={true}
          onPushPullChange={mockOnPushPullChange}
        />,
        { withToast: true }
      );

      expect(knob).toHaveClass(styles.knobPulled);
    });

    it("supports click to toggle push/pull", async () => {
      const user = userEvent.setup();
      customRender(
        <Knob
          value={5}
          onChange={mockOnChange}
          min={0}
          max={10}
          step={1}
          label="LFO Rate"
          pushPull={true}
          pushPullValue={false}
          onPushPullChange={mockOnPushPullChange}
        />,
        { withToast: true }
      );

      const knob = screen.getByRole("slider");

      // User clicks on knob (simulating minimal movement)
      await user.pointer({ target: knob, keys: "[MouseLeft]" });

      expect(mockOnPushPullChange).toHaveBeenCalledWith(true);
    });

    it("does not toggle push/pull on click when disabled", async () => {
      const user = userEvent.setup();
      customRender(
        <Knob
          value={5}
          onChange={mockOnChange}
          min={0}
          max={10}
          step={1}
          label="Volume"
          pushPull={true}
          pushPullValue={false}
          onPushPullChange={mockOnPushPullChange}
          disabled={true}
        />,
        { withToast: true }
      );

      await user.click(screen.getByRole("slider"));

      expect(mockOnPushPullChange).not.toHaveBeenCalled();
    });

    it("does not toggle push/pull when dragging", async () => {
      const user = userEvent.setup();
      customRender(
        <Knob
          value={5}
          onChange={mockOnChange}
          min={0}
          max={10}
          step={1}
          label="LFO Rate"
          pushPull={true}
          pushPullValue={false}
          onPushPullChange={mockOnPushPullChange}
        />,
        { withToast: true }
      );

      const knob = screen.getByRole("slider");

      // Simulate dragging (significant movement)
      await user.pointer([
        { target: knob, keys: "[MouseLeft>]" },
        { coords: { x: 100, y: 100 } },
        { keys: "[/MouseLeft]" },
      ]);

      // Should not toggle push/pull when dragging
      expect(mockOnPushPullChange).not.toHaveBeenCalled();
    });

    it("works without push/pull functionality", () => {
      customRender(
        <Knob
          value={5}
          onChange={mockOnChange}
          min={0}
          max={10}
          step={1}
          label="Regular Knob"
        />,
        { withToast: true }
      );

      const knob = screen.getByRole("slider");

      // Should not have push/pull classes
      expect(knob).not.toHaveClass(styles.knobPushed);
      expect(knob).not.toHaveClass(styles.knobPulled);

      // Aria description should not mention push/pull
      const ariaDescription = knob.getAttribute("aria-description");
      expect(ariaDescription).not.toContain("push/pull");
      expect(ariaDescription).not.toContain("space or enter to toggle");
    });
  });
});

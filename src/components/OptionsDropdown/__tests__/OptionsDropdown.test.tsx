import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import OptionsDropdown from "../OptionsDropdown";

it("dismisses Options on Escape when Safari leaves pointer focus on the page", () => {
  render(<OptionsDropdown disabled={false} />);
  const trigger = screen.getByRole("button", { name: "User Settings" });
  fireEvent.click(trigger);
  expect(screen.getByRole("listbox", { name: "User settings options" })).toBeInTheDocument();
  expect(trigger).not.toHaveFocus();
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(trigger).toHaveFocus();
  expect(trigger).toHaveAttribute("aria-expanded", "false");
});

it("closes once from an option and restores trigger focus without changing preferences", async () => {
  const user = userEvent.setup();
  render(<OptionsDropdown disabled={false} />);
  const trigger = screen.getByRole("button", { name: "User Settings" });
  act(() => trigger.focus());
  await user.keyboard("{Enter}");
  const welcome = screen.getByRole("button", { name: /Welcome Tour/ });
  const original = welcome.textContent;
  act(() => welcome.focus());
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
  expect(trigger).toHaveFocus();
  await user.keyboard("{Enter}");
  expect(screen.getByRole("button", { name: /Welcome Tour/ })).toHaveTextContent(original!);
});

it("does not intercept Escape or move focus while Options is closed", () => {
  render(<OptionsDropdown disabled={false} />);
  const event = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  document.body.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(false);
  expect(screen.getByRole("button", { name: "User Settings" })).not.toHaveFocus();
});

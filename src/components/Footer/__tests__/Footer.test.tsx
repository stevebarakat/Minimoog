import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import Footer from "../Footer";
import { ToastProvider } from "@/components/Toast/ToastProvider";

const disclaimer = "This is an independent, noncommercial, open-source recreation inspired by the Minimoog Model D. It is not affiliated with, endorsed by, or sponsored by Moog Music or inMusic. All trademarks belong to their respective owners.";
it("opens the exact disclaimer only on request, traps focus and restores the opener on Escape", async () => {
  const user = userEvent.setup();
  render(<ToastProvider><Footer /></ToastProvider>);
  expect(screen.queryByRole("dialog")).toBeNull();
  const trigger = screen.getByRole("button", { name: "About this unofficial recreation" });
  trigger.focus(); await user.keyboard("{Enter}");
  const dialog = screen.getByRole("dialog", { name: "Unofficial Minimoog Model D Recreation" });
  expect(dialog).toHaveAccessibleDescription(disclaimer);
  expect(screen.getAllByText(disclaimer)).toHaveLength(1);
  for (let index=0; index<4; index++) { await user.tab(); expect(dialog).toContainElement(document.activeElement as HTMLElement); }
  await user.keyboard("{Escape}");
  await waitFor(() => expect(trigger).toHaveFocus());
  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole("button", { name: "Close About" }));
  await waitFor(() => expect(trigger).toHaveFocus());
});
it("retains project and third-party attribution links", () => {
  render(<Footer />);
  expect(screen.getByRole("link", { name: "View project on GitHub" })).toHaveAttribute("href", "https://github.com/stevebarakat/minimoog");
  expect(screen.getByRole("link", { name: /Filter.*2004 Victor Lazzarini/ })).toHaveAttribute("href", "/audio/moog-filters/NOTICE.html");
});

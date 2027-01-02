import { readFileSync } from "node:fs";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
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
  expect(dialog).toHaveTextContent("Copyright © 2004 Victor Lazzarini");
  expect(dialog).toHaveTextContent("Dimitri Diakopoulos and MoogLadders contributors");
  expect(dialog).toHaveTextContent("C/WebAssembly adaptation: Steve Barakat");
  expect(dialog).toHaveTextContent(/version 2.1 or, at your option, any later version/);
  expect(dialog).toHaveTextContent("WITHOUT ANY WARRANTY");
  expect(within(dialog).getByRole("link", { name: "Read the LGPL 2.1 license" })).toHaveAttribute("href", "/audio/moog-filters/COPYING.LESSER");
  expect(within(dialog).getByRole("link", { name: "Full filter notices, source and build instructions" })).toHaveAttribute("href", "/audio/moog-filters/NOTICE.html");
  for (let index=0; index<4; index++) { await user.tab(); expect(dialog).toContainElement(document.activeElement as HTMLElement); }
  await user.keyboard("{Escape}");
  await waitFor(() => expect(trigger).toHaveFocus());
  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole("button", { name: "Close About" }));
  await waitFor(() => expect(trigger).toHaveFocus());
});
it("shows only About, Licenses and Credits, and Source Code in that order", () => {
  const { container } = render(<Footer />);
  const controls = Array.from(container.querySelectorAll("a, button"));
  expect(controls.map(control => control.textContent?.trim())).toEqual(["About", "Licenses and Credits", "Source Code"]);
  const separators = container.querySelectorAll('span[aria-hidden="true"]');
  expect(separators).toHaveLength(2);
  for (const separator of separators) {
    expect(separator).toBeEmptyDOMElement();
    expect(separator).not.toHaveAttribute("tabindex");
  }
  expect(container).not.toHaveTextContent("|");
  expect(screen.queryByText(/©.*Steve Barakat/)).toBeNull();
  expect(screen.queryByText(/Copyright.*Victor Lazzarini/)).toBeNull();
  const source = screen.getByRole("link", { name: "Source Code" });
  expect(source).toHaveAttribute("href", "https://github.com/stevebarakat/minimoog");
  for (const control of controls) {
    expect(control.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    expect(control.querySelector("svg")).toHaveAttribute("focusable", "false");
  }
  expect(screen.getByRole("button", { name: "Licenses and Credits" })).not.toHaveAttribute("href");
});

it("shows current attribution and full licenses without engineering history or navigation", async () => {
  const user = userEvent.setup();
  const url = window.location.href;
  render(<ToastProvider><Footer /></ToastProvider>);
  const trigger = screen.getByRole("button", { name: "Licenses and Credits" });
  await user.click(trigger);
  const dialog = screen.getByRole("dialog", { name: "Licenses and Credits" });
  expect(dialog).toHaveAccessibleDescription("");
  expect(dialog).not.toHaveAttribute("aria-describedby");
  expect(window.location.href).toBe(url);
  const texts = Array.from(dialog.querySelectorAll("[data-license-text]")).map(node => node.textContent?.replace(/\s/g, ""));
  for (const path of [
    "public/audio/moog-filters/COPYING.LESSER", "LICENSE",
  ]) expect(texts).toContain(readFileSync(path, "utf8").replace(/\s/g, ""));
  const prose = Array.from(dialog.querySelectorAll("[data-license-text] p"));
  expect(prose.length).toBeGreaterThan(20);
  const preamble = prose.find(node => node.textContent?.trim().startsWith("The licenses for most software"));
  expect(preamble).toHaveTextContent("The licenses for most software are designed to take away your freedom to share and change it.");
  expect(preamble?.querySelector("br")).toBeNull();
  expect(dialog).toHaveTextContent("Copyright © 2004 Victor Lazzarini");
  expect(dialog).toHaveTextContent("Dimitri Diakopoulos and MoogLadders contributors");
  expect(dialog).toHaveTextContent("Minimoog C/WebAssembly adaptation: Steve Barakat");
  expect(dialog).toHaveTextContent(/version 2.1 or, at your option, any later version/);
  expect(dialog).toHaveTextContent(/without warranty/i);
  expect(dialog).not.toHaveTextContent(/GitHub ribbon|ribbon-css|previously deployed|PR #29|regression samples|Source restoration/i);
  await user.click(within(dialog).getByText("Source code and legal files", { selector: "summary" }));
  for (const link of within(dialog).getAllByRole("link")) {
    if (link.getAttribute("href")?.startsWith("/")) {
      expect(link).toHaveAttribute("download");
      expect(link).not.toHaveAttribute("target");
      expect(link.getAttribute("href")).toMatch(/^\/audio\/moog-filters\//);
    } else {
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
    }
  }
  expect(within(dialog).getByRole("link", { name: "Matching filter C source" })).toHaveAttribute("href", "/audio/moog-filters/huovilainen/huovilainenFilterKernel.c");
  expect(within(dialog).getByRole("link", { name: "Build and modification instructions" })).toHaveAttribute("href", "/audio/moog-filters/huovilainen/README.md");
  expect(within(dialog).getByRole("link", { name: "Upstream Unlicense" })).toHaveAttribute("href", "/audio/moog-filters/UNLICENSE");
});

it("supports keyboard reading, contains focus and restores the licenses opener on Escape or Close", async () => {
  const user = userEvent.setup();
  render(<ToastProvider><Footer /></ToastProvider>);
  const trigger = screen.getByRole("button", { name: "Licenses and Credits" });
  trigger.focus();
  await user.keyboard("{Enter}");
  const dialog = screen.getByRole("dialog", { name: "Licenses and Credits" });
  await waitFor(() => expect(screen.getByRole("button", { name: "Close Licenses and Credits" })).toHaveFocus());
  const summary = within(dialog).getByText("GNU Lesser General Public License 2.1", { selector: "summary" });
  await user.click(summary);
  expect(summary.closest("details")).toHaveAttribute("open");
  for (let index = 0; index < 20; index++) {
    await user.tab();
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
  }
  await user.keyboard("{Escape}");
  await waitFor(() => expect(trigger).toHaveFocus());
  await user.keyboard("{Enter}");
  await user.click(screen.getByRole("button", { name: "Close Licenses and Credits" }));
  await waitFor(() => expect(trigger).toHaveFocus());
});

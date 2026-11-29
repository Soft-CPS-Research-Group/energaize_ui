import { useState } from "react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { Modal } from "./Modal";

function Dialogs() {
  const [settings, setSettings] = useState(false);
  const [template, setTemplate] = useState(false);
  return <>
    <button onClick={() => setSettings(true)}>Edit config</button>
    <button>Underlying action</button>
    <Modal title="Config" open={settings} onClose={() => setSettings(false)}>
      <button onClick={() => setTemplate(true)}>Choose template</button>
      <button disabled>Unavailable</button>
    </Modal>
    <Modal title="Templates" open={template} onClose={() => setTemplate(false)}>
      <input aria-label="Search templates" data-dialog-autofocus />
      <button>Use template</button>
    </Modal>
  </>;
}

it("keeps keyboard focus in the active dialog and restores each opener on Escape", async () => {
  const user = userEvent.setup();
  render(<Dialogs />);
  const opener = screen.getByRole("button", { name: "Edit config" });
  await user.click(opener);
  const dialog = screen.getByRole("dialog", { name: "Config" });
  const close = within(dialog).getByRole("button", { name: "Close" });
  const template = within(dialog).getByRole("button", { name: "Choose template" });
  expect(close).toHaveFocus();
  await user.tab({ shift: true });
  expect(template).toHaveFocus();
  await user.tab();
  expect(close).toHaveFocus();
  await user.tab();
  expect(template).toHaveFocus();
  await user.keyboard("{Enter}");
  expect(within(screen.getByRole("dialog", { name: "Templates" })).getByRole("textbox", { name: "Search templates" })).toHaveFocus();
  expect(dialog).toHaveAttribute("inert");
  await user.keyboard("{Escape}");
  expect(dialog).not.toHaveAttribute("inert");
  expect(template).toHaveFocus();
  await user.keyboard("{Escape}");
  expect(opener).toHaveFocus();
});

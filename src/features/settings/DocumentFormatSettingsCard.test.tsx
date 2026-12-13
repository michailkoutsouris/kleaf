import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import { DocumentFormatSettingsCard } from "./DocumentFormatSettingsCard";
import { BusinessProvider } from "@/context/BusinessContext";
import { renderInApp } from "@/test/render";
import { serveRpc } from "@/test/service";

/** The local service: an Austrian business with no format chosen; settings.updateDocumentFormat chooses one. */
let service: ReturnType<typeof serveRpc>;
beforeEach(() => {
  let documentFormat: string | null = null;
  service = serveRpc({
    "settings.getSettings": () => ({ country: "AT", documentFormat, version: 1 }) as never,
    "settings.updateDocumentFormat": (args) => {
      ({ documentFormat } = args);
      return { documentFormat, version: 2 };
    },
  });
});

describe("Date and number format setting", () => {
  it("starts at the country's format and saves the one picked, which the business then prints in", async () => {
    const user = userEvent.setup();
    renderInApp(
      <BusinessProvider>
        <DocumentFormatSettingsCard />
      </BusinessProvider>,
    );

    const select = screen.getByRole("combobox", { name: "Date and number format" });
    await screen.findByText("German (Austria)");
    expect(screen.getByText(/25\.11\.2026/)).toBeInTheDocument();

    await user.click(select);
    await user.click(screen.getByRole("option", { name: "French (France)" }));

    expect(service.sent("settings.updateDocumentFormat")).toEqual([expect.objectContaining({ documentFormat: "fr-FR", expectedVersion: 1 })]);
    expect(await screen.findByText("French (France)")).toBeInTheDocument();
    expect(screen.getByText(/25\/11\/2026/)).toBeInTheDocument();
  });
});

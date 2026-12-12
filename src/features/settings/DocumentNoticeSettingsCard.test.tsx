import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DocumentNoticeSettingsCard } from "./DocumentNoticeSettingsCard";
import { queryClient } from "@/lib/query-client";

/** The local service: settings.getSettings answers `settings`; every request is kept in `sent`. */
let settings: Record<string, unknown> = {};
let sent: Array<{ rpc: string; args: Record<string, unknown> }> = [];
beforeEach(() => {
  sent = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const rpc = url.replace("/api/rpc/", "");
      sent.push({ rpc, args: JSON.parse(String(init.body)) });
      return Response.json(rpc === "settings.getSettings" ? settings : { version: 2 });
    }),
  );
});
afterEach(() => queryClient.clear());

const renderCard = () =>
  render(
    <QueryClientProvider client={queryClient}>
      <DocumentNoticeSettingsCard />
    </QueryClientProvider>,
  );

const NEUTRAL = { en: "This document has not been registered with or checked by any tax authority." };

describe("Notice on documents", () => {
  it("under Other, shows the neutral notice with a switch that turns it off", async () => {
    const validity = { requiresCertifiedChannel: null, notice: { text: NEUTRAL, canTurnOff: true, on: true } };
    settings = { documentValidity: validity, version: 1 };
    renderCard();

    expect(await screen.findByRole("region", { name: "Notice on documents" })).toHaveTextContent(NEUTRAL.en);
    await userEvent.setup().click(screen.getByRole("switch", { name: "Print the notice on documents" }));

    await waitFor(() =>
      expect(sent.find(({ rpc }) => rpc === "settings.updateCountrySettings")?.args).toMatchObject({
        expectedVersion: 1,
        documentValidity: { ...validity, notice: { ...validity.notice, on: false } },
      }),
    );
  });

  it("with the Greek preset, shows the bilingual notice, always on", async () => {
    settings = {
      version: 1,
      documentValidity: {
        requiresCertifiedChannel: true,
        notice: { text: { el: "ΔΕΝ ΑΠΟΤΕΛΕΙ ΦΟΡΟΛΟΓΙΚΟ ΣΤΟΙΧΕΙΟ", en: "NOT A TAX DOCUMENT" }, canTurnOff: false, on: true },
      },
    };
    renderCard();

    expect(await screen.findByRole("region", { name: "Notice on documents" })).toHaveTextContent(
      "ΔΕΝ ΑΠΟΤΕΛΕΙ ΦΟΡΟΛΟΓΙΚΟ ΣΤΟΙΧΕΙΟ / NOT A TAX DOCUMENT",
    );
    const notice = screen.getByRole("switch", { name: "Print the notice on documents" });
    expect(notice).toHaveAttribute("aria-checked", "true");
    expect(notice).toBeDisabled();
  });

  it("shows nothing where self-issued documents are valid", async () => {
    settings = { version: 1, documentValidity: { requiresCertifiedChannel: false, notice: null } };
    renderCard();

    await waitFor(() => expect(sent.map(({ rpc }) => rpc)).toContain("settings.getSettings"));
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(screen.queryByRole("region", { name: "Notice on documents" })).toBeNull();
  });
});

import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import { DocumentNoticeSettingsCard } from "./DocumentNoticeSettingsCard";
import { queryClient } from "@/lib/query-client";
import { renderInApp } from "@/test/render";
import { serveRpc, type RpcFixture } from "@/test/service";

/** The local service: settings.getSettings answers `settings`. */
let settings: RpcFixture<"settings.getSettings"> = {};
let service: ReturnType<typeof serveRpc>;
beforeEach(() => {
  service = serveRpc({ "settings.getSettings": () => settings, "settings.updateCountrySettings": { version: 2 } });
});

const renderCard = () => renderInApp(<DocumentNoticeSettingsCard />);

const NEUTRAL = { en: "This document has not been registered with or checked by any tax authority." };

describe("Notice on documents", () => {
  it("under Other, shows the neutral notice with a switch that turns it off", async () => {
    const validity = { requiresCertifiedChannel: null, notice: { text: NEUTRAL, canTurnOff: true, on: true } };
    settings = { documentValidity: validity, version: 1 };
    renderCard();

    expect(await screen.findByRole("region", { name: "Notice on documents" })).toHaveTextContent(NEUTRAL.en);
    await userEvent.setup().click(screen.getByRole("switch", { name: "Print the notice on documents" }));

    await waitFor(() =>
      expect(service.sent("settings.updateCountrySettings")[0]).toMatchObject({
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

    await waitFor(() => expect(service.calls()).toContain("settings.getSettings"));
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(screen.queryByRole("region", { name: "Notice on documents" })).toBeNull();
  });
});

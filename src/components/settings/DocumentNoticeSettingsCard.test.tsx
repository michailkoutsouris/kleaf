import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DocumentNoticeSettingsCard } from "@/components/settings/DocumentNoticeSettingsCard";

const switchDocumentNoticeMock = vi.hoisted(() => vi.fn());
const settings = vi.hoisted(() => ({ documentValidity: null as unknown }));

vi.mock("@/lib/rpc-hooks", () => ({ useRpcQuery: () => ({ data: settings }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/lib/document-series-storage", () => ({
  switchDocumentNotice: (...args: unknown[]) => switchDocumentNoticeMock(...args),
}));

const NEUTRAL = { en: "This document has not been registered with or checked by any tax authority." };

beforeEach(() => switchDocumentNoticeMock.mockReset().mockResolvedValue(undefined));

describe("Notice on documents", () => {
  it("under Other, shows the neutral notice with a switch that turns it off", async () => {
    const validity = { requiresCertifiedChannel: null, notice: { text: NEUTRAL, canTurnOff: true, on: true } };
    settings.documentValidity = validity;
    render(<DocumentNoticeSettingsCard />);

    expect(screen.getByRole("region", { name: "Notice on documents" })).toHaveTextContent(NEUTRAL.en);
    await userEvent.setup().click(screen.getByRole("switch", { name: "Print the notice on documents" }));

    expect(switchDocumentNoticeMock).toHaveBeenCalledWith(validity, false);
  });

  it("with the Greek preset, shows the bilingual notice, always on", () => {
    settings.documentValidity = {
      requiresCertifiedChannel: true,
      notice: { text: { el: "ΔΕΝ ΑΠΟΤΕΛΕΙ ΦΟΡΟΛΟΓΙΚΟ ΣΤΟΙΧΕΙΟ", en: "NOT A TAX DOCUMENT" }, canTurnOff: false, on: true },
    };
    render(<DocumentNoticeSettingsCard />);

    expect(screen.getByRole("region", { name: "Notice on documents" })).toHaveTextContent("ΔΕΝ ΑΠΟΤΕΛΕΙ ΦΟΡΟΛΟΓΙΚΟ ΣΤΟΙΧΕΙΟ / NOT A TAX DOCUMENT");
    const notice = screen.getByRole("switch", { name: "Print the notice on documents" });
    expect(notice).toHaveAttribute("aria-checked", "true");
    expect(notice).toBeDisabled();
  });

  it("shows nothing where self-issued documents are valid", () => {
    settings.documentValidity = { requiresCertifiedChannel: false, notice: null };
    render(<DocumentNoticeSettingsCard />);

    expect(screen.queryByRole("region", { name: "Notice on documents" })).toBeNull();
  });
});

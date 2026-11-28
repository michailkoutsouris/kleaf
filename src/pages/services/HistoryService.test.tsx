import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { setLanguage } from "@/lib/i18n";

const entry = (id: string, changeSource: string, entityLabel: string) => ({
  id,
  createdAt: Date.UTC(2026, 10, 24, 10),
  changeSource,
  action: "create",
  entityType: "customer",
  entityPublicId: `CUS-${id.toUpperCase().padEnd(8, "A")}`,
  entityLabel,
  before: null,
  after: { full_name: entityLabel },
  reversedAt: null,
  reversalOfId: null,
  reversible: true,
});

vi.mock("@/lib/rpc-hooks", () => ({
  useRpcQuery: () => ({
    data: {
      entries: [
        entry("a", "desktop", "Maria Example"),
        entry("b", "mcp:Claude Desktop", "Nikos Example"),
        entry("c", "browser", "Eleni Example"),
      ],
    },
    isPending: false,
  }),
}));

import HistoryService from "@/pages/services/HistoryService";

describe("HistoryService", () => {
  beforeEach(() => setLanguage("en"));

  it("shows where each change came from in place of a person", () => {
    render(
      <MemoryRouter>
        <HistoryService />
      </MemoryRouter>,
    );

    expect(screen.getByText("Desktop app")).toBeInTheDocument();
    expect(screen.getByText("MCP: Claude Desktop")).toBeInTheDocument();
    expect(screen.getByText("Browser view")).toBeInTheDocument();
    expect(screen.queryByText("Unknown")).not.toBeInTheDocument();
  });

  it("gives each row its time under the day's heading, not the date again", () => {
    render(
      <MemoryRouter>
        <HistoryService />
      </MemoryRouter>,
    );

    const times = [...document.querySelectorAll("time")];
    expect(times).toHaveLength(3);
    for (const time of times) expect(time.textContent).not.toMatch(/2026|Nov/);
    expect(screen.getByText(/November 24, 2026/)).toBeInTheDocument();
  });
});

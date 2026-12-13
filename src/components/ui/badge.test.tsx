import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { VocabularyBadge } from "@/components/ui/badge";
import { StarIcon } from "@/components/ui/phosphor-icons";
import { defineVocabulary } from "@/lib/vocabulary";

const KINDS = defineVocabulary({ open: { label: "Open", tone: "success" }, plain: { label: "Plain" } }, { open: StarIcon });

describe("VocabularyBadge", () => {
  it("shows a value's label in its tone, and a value without a tone as neutral", () => {
    const { container } = render(
      <>
        <VocabularyBadge vocabulary={KINDS} value="open" />
        <VocabularyBadge vocabulary={KINDS} value="plain" />
      </>,
    );
    expect(screen.getByText("Open").className).toContain("kleaf-tone-success");
    expect(screen.getByText("Plain").className).toContain("kleaf-tone-neutral");
    // Every badge reads icon + label: the vocabulary's icon, else the tone's.
    expect(container.querySelectorAll("svg")).toHaveLength(2);
  });
});

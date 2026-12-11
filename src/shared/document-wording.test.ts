import { describe, expect, it } from "vitest";

import { documentWording } from "./document-wording";
import { LANGUAGE_CODES } from "./i18n-core";

describe("document wording", () => {
  // A document's source labels are translated by looking each label up across
  // every language (translateSourceMetadataLabels), so one text must name one key.
  it("never uses one source label text for two keys, in any language", () => {
    const keyOf = new Map<string, string>();
    for (const language of LANGUAGE_CODES) {
      for (const [key, label] of Object.entries(documentWording(language).source)) {
        expect(keyOf.get(label) ?? key, `"${label}" (${language})`).toBe(key);
        keyOf.set(label, key);
      }
    }
  });
});

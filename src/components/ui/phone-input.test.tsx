import * as React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PhoneInput } from "@/components/ui/phone-input";

const i18nState = vi.hoisted(() => ({
  language: "en" as "en" | "el",
}));

const translations = {
  en: {
    "Enter number": "Enter number",
  },
  el: {
    "Enter number": "Εισαγάγετε αριθμό",
  },
} as const;

vi.mock("@/lib/i18n", () => ({
  getLanguage: () => i18nState.language,
  t: (key: keyof (typeof translations)["en"]) =>
    translations[i18nState.language][key] || key,
}));

vi.mock("react-circle-flags", () => ({
  CircleFlag: ({ countryCode }: { countryCode: string }) => (
    <div data-testid={`flag-${countryCode}`} />
  ),
}));

function ControlledPhoneInput({
  defaultCountry,
  initialValue = "",
  inline = false,
}: {
  defaultCountry?: string;
  initialValue?: string;
  inline?: boolean;
}) {
  const [value, setValue] = React.useState(initialValue);

  return (
    <>
      <PhoneInput
        value={value}
        defaultCountry={defaultCountry}
        inline={inline}
        onChange={(event) => setValue(event.target.value)}
      />
      <output data-testid="phone-value">{value}</output>
    </>
  );
}

describe("PhoneInput", () => {
  beforeEach(() => {
    i18nState.language = "en";
  });

  it("prefills the default calling code on first empty mount", async () => {
    render(<ControlledPhoneInput defaultCountry="GR" />);

    await waitFor(() => {
      expect(screen.getByTestId("phone-value")).toHaveTextContent("+30");
    });

    expect(screen.getByDisplayValue("+30")).toBeInTheDocument();
    expect(screen.getByTestId("flag-gr")).toBeInTheDocument();
  });

  it("preselects legacy values and updates the displayed flag from the number", () => {
    render(
      <ControlledPhoneInput
        defaultCountry="GR"
        initialValue="+4915112345678"
      />,
    );

    expect(screen.getByDisplayValue("+4915112345678")).toBeInTheDocument();
    expect(screen.getByTestId("flag-de")).toBeInTheDocument();
  });

  it("emits normalized E.164 values as the user types", async () => {
    const user = userEvent.setup();

    render(<ControlledPhoneInput defaultCountry="GR" />);

    const input = await screen.findByRole("textbox");
    await user.clear(input);
    await user.type(input, "6971234567");

    await waitFor(() => {
      expect(screen.getByTestId("phone-value")).toHaveTextContent(
        "+306971234567",
      );
    });
  });

  it("localizes the placeholder copy", () => {
    render(<PhoneInput />);
    expect(screen.getByPlaceholderText("Enter number")).toBeInTheDocument();

    i18nState.language = "el";
    render(<PhoneInput />);
    expect(screen.getByPlaceholderText("Εισαγάγετε αριθμό")).toBeInTheDocument();
  });

  it("supports compact inline usage without rendering a standalone flag", () => {
    render(
      <ControlledPhoneInput
        defaultCountry="GR"
        initialValue="+306971234567"
        inline
      />,
    );

    expect(screen.queryByTestId("flag-gr")).not.toBeInTheDocument();
    expect(screen.getByDisplayValue("+306971234567").parentElement).toHaveClass(
      "rounded-l-none",
    );
  });
});

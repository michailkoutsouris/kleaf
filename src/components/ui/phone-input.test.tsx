import * as React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { PhoneInput } from "@/components/ui/phone-input";
import { setLanguage, t } from "@/lib/i18n";

function ControlledPhoneInput({
  country,
  initialValue = "",
}: {
  country?: string;
  initialValue?: string;
}) {
  const [value, setValue] = React.useState(initialValue);

  return (
    <>
      <PhoneInput
        value={value}
        country={country}
        onChange={setValue}
      />
      <output data-testid="phone-value">{value}</output>
    </>
  );
}

describe("PhoneInput", () => {
  it("shows the default country's flag and writes nothing on mount", () => {
    render(<ControlledPhoneInput country="GR" />);

    expect(screen.getByTestId("phone-value")).toHaveTextContent("");
    expect(screen.getByRole("textbox")).toHaveValue("");
    expect(screen.getByText("🇬🇷")).toBeInTheDocument();
  });

  it("shows the flag of the number's own country, not the default one", () => {
    render(
      <ControlledPhoneInput
        country="GR"
        initialValue="+4915112345678"
      />,
    );

    expect(screen.getByDisplayValue("+4915112345678")).toBeInTheDocument();
    expect(screen.getByText("🇩🇪")).toBeInTheDocument();
  });

  it("emits normalized E.164 values as the user types", async () => {
    const user = userEvent.setup();

    render(<ControlledPhoneInput country="GR" />);

    const input = await screen.findByRole("textbox");
    await user.clear(input);
    await user.type(input, "6971234567");

    await waitFor(() => {
      expect(screen.getByTestId("phone-value")).toHaveTextContent(
        "+306971234567",
      );
    });
  });

  it("words its placeholder in the interface language", () => {
    setLanguage("el");
    render(<PhoneInput />);
    expect(screen.getByPlaceholderText(t("Enter number", undefined, "el"))).toBeInTheDocument();
    expect(screen.queryByPlaceholderText("Enter number")).not.toBeInTheDocument();
  });
});

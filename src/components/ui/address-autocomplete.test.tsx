import * as React from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { AddressAutocomplete } from "@/components/ui/address-autocomplete";
import type { AddressAutocompleteValue } from "@/shared/address";

function AddressAutocompleteHarness({
  initialAddress,
}: {
  initialAddress: AddressAutocompleteValue;
}) {
  const [address, setAddress] = React.useState(initialAddress);
  const [searchInput, setSearchInput] = React.useState("");

  return (
    <AddressAutocomplete
      address={address}
      setAddress={setAddress}
      searchInput={searchInput}
      setSearchInput={setSearchInput}
      dialogTitle="Edit address details"
    />
  );
}

describe("AddressAutocomplete", () => {
  it("opens the manual dialog from the populated input and hides the edit button", async () => {
    const user = userEvent.setup();

    render(
      <AddressAutocompleteHarness
        initialAddress={{
          address1: "42 Ermou Street",
          address2: "",
          formattedAddress: "42 Ermou Street, 10563 Athens, Greece",
          city: "Athens",
          region: "",
          postalCode: "10563",
          country: "Greece",
          countryAlpha3: "GRC",
          streetName: "Ermou Street",
          streetNumber: "42",
          lat: null,
          lng: null,
        }}
      />,
    );

    expect(
      screen.queryByRole("button", { name: "Edit address" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Clear address" }),
    ).toBeInTheDocument();

    await user.click(
      screen.getByDisplayValue("42 Ermou Street, 10563 Athens, Greece"),
    );

    expect(
      await screen.findByRole("heading", { name: "Edit address details" }),
    ).toBeInTheDocument();
  });
});

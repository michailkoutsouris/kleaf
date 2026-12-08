import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

// jsdom lacks the pointer-capture methods Radix Select calls.
beforeAll(() => {
  Object.assign(HTMLElement.prototype, {
    hasPointerCapture: () => false,
    setPointerCapture: () => {},
    releasePointerCapture: () => {},
    scrollIntoView: () => {},
  });
});

function Harness({ onChange }: { onChange: (value: string) => void }) {
  const [value, setValue] = useState("");
  return (
    <Select
      none="No category"
      value={value}
      onValueChange={(next) => {
        setValue(next);
        onChange(next);
      }}
    >
      <SelectTrigger aria-label="Category">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="tools">Tools</SelectItem>
      </SelectContent>
    </Select>
  );
}

describe("Select with none", () => {
  it('shows the none row for "" and gives "" back when it is picked', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);

    const trigger = screen.getByRole("combobox", { name: "Category" });
    expect(trigger).toHaveTextContent("No category");

    await user.click(trigger);
    await user.click(await screen.findByRole("option", { name: "Tools" }));
    expect(onChange).toHaveBeenLastCalledWith("tools");

    await user.click(trigger);
    await user.click(await screen.findByRole("option", { name: "No category" }));
    expect(onChange).toHaveBeenLastCalledWith("");
    expect(trigger).toHaveTextContent("No category");
  });
});

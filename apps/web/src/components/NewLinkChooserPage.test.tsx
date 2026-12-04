import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { NewLinkChooserPage } from "./NewLinkChooserPage";

describe("NewLinkChooserPage", () => {
  it("links to the receive and send flows", () => {
    render(
      <MemoryRouter>
        <NewLinkChooserPage />
      </MemoryRouter>
    );
    expect(screen.getByRole("link", { name: /receive files/i })).toHaveAttribute("href", "/links/new/receive");
    expect(screen.getByRole("link", { name: /send files/i })).toHaveAttribute("href", "/links/new/send");
  });
});

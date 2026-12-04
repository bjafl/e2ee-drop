import { render as rtlRender, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import type { ReactElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { RequestLinkPage } from "./RequestLinkPage";

function render(ui: ReactElement) {
  return rtlRender(<MemoryRouter>{ui}</MemoryRouter>);
}

describe("RequestLinkPage", () => {
  it("submits and shows the resulting receive link", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({ slug: "abc123" }) })
    );
    render(<RequestLinkPage />);
    fireEvent.click(screen.getByRole("button", { name: /create link/i }));
    await waitFor(() => expect(screen.getByText(/abc123/)).toBeInTheDocument());
  });

  it("shows an error message when the request fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false }));
    render(<RequestLinkPage />);
    fireEvent.click(screen.getByRole("button", { name: /create link/i }));
    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
  });

  it("I4: also links the initiator to their own send page for the new link", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({ slug: "abc123" }) })
    );
    render(<RequestLinkPage />);
    fireEvent.click(screen.getByRole("button", { name: /create link/i }));

    const link = await screen.findByRole("link", { name: /send page/i });
    expect(link).toHaveAttribute("href", "/send/abc123");
  });

  it("I7: pre-fills the retention field with a default value instead of leaving it blank", () => {
    render(<RequestLinkPage />);
    expect(screen.getByLabelText(/delete received files after/i)).toHaveValue(1);
  });
});

describe("RequestLinkPage claim policies and expiry", () => {
  const stubFetch = () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ slug: "abc123" }) });
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  };
  const sentBody = (f: ReturnType<typeof vi.fn>) => JSON.parse(f.mock.calls[0][1].body);

  it("sends defaults", async () => {
    const f = stubFetch();
    render(<RequestLinkPage />);
    fireEvent.click(screen.getByRole("button", { name: /create link/i }));
    await waitFor(() => expect(f).toHaveBeenCalled());
    expect(sentBody(f)).toMatchObject({ claimLoginPolicy: null, claimPinPolicy: null, expiresInHours: 168 });
  });

  it("sends chosen policies and expiry", async () => {
    const f = stubFetch();
    render(<RequestLinkPage />);
    fireEvent.click(screen.getByLabelText("Hide login option"));
    fireEvent.click(screen.getByLabelText("Require PIN"));
    fireEvent.change(screen.getByLabelText(/expires after/i), { target: { value: "720" } });
    fireEvent.click(screen.getByRole("button", { name: /create link/i }));
    await waitFor(() => expect(f).toHaveBeenCalled());
    expect(sentBody(f)).toMatchObject({ claimLoginPolicy: "hide", claimPinPolicy: "require", expiresInHours: 720 });
  });

  it("require login disables and resets PIN control", async () => {
    const f = stubFetch();
    render(<RequestLinkPage />);
    fireEvent.click(screen.getByLabelText("Require PIN"));
    fireEvent.click(screen.getByLabelText("Require login"));
    expect(screen.getByLabelText("Require PIN")).toBeDisabled();
    expect(screen.getByLabelText("Hide PIN")).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /create link/i }));
    await waitFor(() => expect(f).toHaveBeenCalled());
    expect(sentBody(f)).toMatchObject({ claimLoginPolicy: "require", claimPinPolicy: null });
  });

  it("retention max follows expiry", () => {
    render(<RequestLinkPage />);
    const retention = screen.getByLabelText(/delete received files after/i);
    const expiry = screen.getByLabelText(/expires after/i);
    expect(retention).toHaveAttribute("max", "7");
    fireEvent.change(expiry, { target: { value: "24" } });
    expect(retention).toHaveAttribute("max", "1");
  });

  it("clamps retention when expiry shrinks", () => {
    render(<RequestLinkPage />);
    const retention = screen.getByLabelText(/delete received files after/i);
    fireEvent.change(retention, { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText(/expires after/i), { target: { value: "24" } });
    expect(retention).toHaveValue(1);
  });

  it("explains that the link and its files are deleted on expiry", () => {
    render(<RequestLinkPage />);
    expect(screen.getByText("The link and any files sent through it are deleted when it expires.")).toBeInTheDocument();
  });

  it("clamps typed retention above the max before sending", async () => {
    const f = stubFetch();
    render(<RequestLinkPage />);
    const retention = screen.getByLabelText(/delete received files after/i);
    fireEvent.change(retention, { target: { value: "99" } });
    expect(retention).toHaveValue(7);
    fireEvent.change(retention, { target: { value: "0" } });
    expect(retention).toHaveValue(1);
    fireEvent.change(retention, { target: { value: "99" } });
    fireEvent.click(screen.getByRole("button", { name: /create link/i }));
    await waitFor(() => expect(f).toHaveBeenCalled());
    expect(sentBody(f)).toMatchObject({ retentionDays: 7 });
  });
});

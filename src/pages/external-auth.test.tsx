import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { AuthContext, type AuthContextValue } from "../context/useAuth";
import LoginPage from "./LoginPage";
import VerifyEmailPage from "./VerifyEmailPage";
import { verifyExternalEmail } from "../api/auth";

vi.mock("../api/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api/auth")>();
  return { ...actual, verifyExternalEmail: vi.fn() };
});

const authValue: AuthContextValue = {
  user: null,
  loading: false,
  loginWithUsv: vi.fn(),
  registerWithUsv: vi.fn(),
  loginAsExternal: vi.fn(),
  registerExternal: vi.fn(),
  logout: vi.fn(),
  updateUserName: vi.fn(),
};

function renderLogin() {
  return render(
    <AuthContext.Provider value={authValue}>
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

describe("autentificare public extern", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("înregistrează contul și oferă verificarea pentru linkul demonstrativ", async () => {
    const user = userEvent.setup();
    vi.mocked(authValue.registerExternal).mockResolvedValue({
      userId: 10,
      emailVerificationRequired: true,
      verificationToken: "mock-token",
    });
    renderLogin();

    await user.click(screen.getByRole("button", { name: "Intră sau creează un cont extern" }));
    await user.click(screen.getByRole("button", { name: "Nu ai cont? Creează unul" }));
    await user.type(screen.getByLabelText("Nume complet"), "Vlad Ciobanu");
    await user.type(screen.getByLabelText("E-mail"), "vlad@example.com");
    await user.type(screen.getByLabelText("Parolă"), "ParolaExterna123");
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Creează cont" }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Contul a fost creat. Deschide linkul trimis pe e-mail pentru a-l activa.",
    );
    expect(authValue.registerExternal).toHaveBeenCalledWith({
      name: "Vlad Ciobanu",
      email: "vlad@example.com",
      password: "ParolaExterna123",
      acceptTerms: true,
    });
    expect(screen.getByRole("link", { name: "Deschide verificarea demonstrativă" })).toHaveAttribute(
      "href",
      "/verifica-email?token=mock-token",
    );
  });

  it("autentifică publicul extern cu e-mail și parolă", async () => {
    const user = userEvent.setup();
    vi.mocked(authValue.loginAsExternal).mockResolvedValue(undefined);
    renderLogin();

    await user.click(screen.getByRole("button", { name: "Intră sau creează un cont extern" }));
    await user.type(screen.getByLabelText("E-mail"), "vlad@example.com");
    await user.type(screen.getByLabelText("Parolă"), "ParolaExterna123");
    await user.click(screen.getByRole("button", { name: "Autentifică-te" }));

    await waitFor(() => {
      expect(authValue.loginAsExternal).toHaveBeenCalledWith(
        "vlad@example.com",
        "ParolaExterna123",
      );
    });
  });

  it("verifică tokenul primit în linkul de e-mail", async () => {
    vi.mocked(verifyExternalEmail).mockResolvedValue();
    render(
      <MemoryRouter initialEntries={["/verifica-email?token=valid-token"]}>
        <VerifyEmailPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText(/Adresa a fost verificată/)).toBeInTheDocument();
    await waitFor(() => expect(verifyExternalEmail).toHaveBeenCalledWith("valid-token"));
  });
});

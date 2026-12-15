import { useEffect, type ReactNode } from "react";
import { useScrollLock } from "../../hooks/useScrollLock";

type Props = {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** Lățimea ferestrei: „md” (implicit) sau „lg” pentru conținut mai lat (ex. un tabel). */
  size?: "md" | "lg";
};

export default function Modal({ open, title, onClose, children, size = "md" }: Props) {
  // Cât timp fereastra e deschisă, pagina din spate nu se derulează.
  useScrollLock(open);

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
        className={`max-h-[calc(100dvh-2rem)] w-full ${size === "lg" ? "max-w-3xl" : "max-w-md"} overflow-y-auto rounded-xl bg-white p-5 shadow-xl`}
      >
        <h2 id="modal-title" className="text-lg font-semibold">{title}</h2>
        <div className="mt-4">{children}</div>
      </section>
    </div>
  );
}

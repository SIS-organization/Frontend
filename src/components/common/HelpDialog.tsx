import Button from "./Button";
import Modal from "./Modal";
import { FaqList, TeamContacts } from "./HelpContent";

// Fereastra „Ai nevoie de ajutor?” din pagina de autentificare: cui scrii și răspunsuri rapide.
// Contactele și întrebările sunt comune cu pagina „Ajutor și regulament” (HelpContent.tsx).

export default function HelpDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title="Ai nevoie de ajutor?">
      <p className="text-sm text-muted">Scrie-ne un e-mail și îți răspundem cât de repede putem.</p>

      <div className="mt-4">
        <TeamContacts />
      </div>

      <h3 className="mt-5 text-[11px] font-bold uppercase tracking-wide text-primary">Întrebări frecvente</h3>
      <div className="mt-2">
        <FaqList />
      </div>

      <div className="mt-5 flex justify-end">
        <Button onClick={onClose} autoFocus>
          Închide
        </Button>
      </div>
    </Modal>
  );
}

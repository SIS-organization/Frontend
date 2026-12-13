import Button from "./Button";
import Modal from "./Modal";

type Props = {
  open: boolean;
  /** Numele contului, ca utilizatorul să vadă din ce cont iese. */
  name?: string | null;
  onCancel: () => void;
  onConfirm: () => void;
};

// Întrebarea de dinainte de deconectare (folosită în aplicație și în zona de administrare).
export default function LogoutConfirmDialog({ open, name, onCancel, onConfirm }: Props) {
  return (
    <Modal open={open} onClose={onCancel} title="Te deconectezi?">
      <p className="text-sm text-muted">
        {name ? (
          <>
            Vei ieși din contul <strong className="font-semibold text-heading">{name}</strong>.
          </>
        ) : (
          "Vei ieși din cont."
        )}{" "}
        Ca să continui, va trebui să intri din nou în cont.
      </p>
      <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        {/* Focusul pornește pe varianta sigură: un Enter apăsat din greșeală nu deconectează. */}
        <Button variant="outline" onClick={onCancel} autoFocus>
          Rămân conectat
        </Button>
        <Button variant="danger" onClick={onConfirm}>
          Deconectează-mă
        </Button>
      </div>
    </Modal>
  );
}

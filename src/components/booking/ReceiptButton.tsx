import { useState } from "react";
import { saveFile } from "../../admin/download";
import { downloadReceipt } from "../../api/payments";

type Props = {
  paymentId: string | number;
  receiptNumber?: string | null;
  className?: string;
};

/**
 * Butonul „Descarcă chitanța (PDF)”: cere PDF-ul de la server (GET /payments/{id}/receipt)
 * și îl salvează pe calculator. Se afișează doar pentru plățile încasate sau rambursate.
 */
export default function ReceiptButton({ paymentId, receiptNumber, className = "" }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const download = async () => {
    setBusy(true);
    setError(null);
    try {
      const file = await downloadReceipt(paymentId);
      // Numele vine de la server („chitanta-CH-2026-000012.pdf”); `saveFile` îl curăță.
      saveFile(file.blob, file.filename ?? `chitanta-${receiptNumber ?? paymentId}.pdf`);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "Chitanța nu a putut fi descărcată.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className="inline-flex flex-col items-end gap-1">
      <button
        type="button"
        disabled={busy}
        onClick={() => void download()}
        className={`h-8 rounded-lg bg-primary px-3 text-[12px] font-semibold text-white hover:opacity-90 disabled:opacity-50 ${className}`}
      >
        {busy ? "Se descarcă…" : "Descarcă PDF"}
      </button>
      {error && (
        <span role="alert" className="text-[11px] text-red-700">
          {error}
        </span>
      )}
    </span>
  );
}

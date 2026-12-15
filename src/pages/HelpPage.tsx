import { useEffect, useState } from "react";
import { getRules, type Rules } from "../api/catalog";
import { FaqList, TeamContacts } from "../components/common/HelpContent";

// Pagina „Ajutor și regulament” (/ajutor), din linkul de jos al meniului din stânga:
//   - cifrele importante (din `parameters` de la GET /rules, deci mereu cele din configurare);
//   - regulamentul, numerotat, primit de la server;
//   - contactul echipei și întrebările frecvente.

export default function HelpPage() {
  const [rules, setRules] = useState<Rules | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    getRules(controller.signal)
      .then(setRules)
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Regulamentul nu a putut fi încărcat.");
      });
    return () => controller.abort();
  }, []);

  const p = rules?.parameters;
  const facts = p
    ? [
        { value: `${p.slotDurationMinutes} min`, label: "durata unui interval" },
        { value: String(p.monthlyIncludedBookings), label: "rezervări la preț redus pe lună" },
        { value: `${p.paymentTimeoutMinutes} min`, label: "pentru plată, apoi intervalul se eliberează" },
        { value: `${p.minCancellationNoticeHours} h`, label: "înainte, ultima anulare cu rambursare" },
        { value: `${p.reminderLeadHours} h`, label: "înainte primești reminderul" },
      ]
    : [];

  return (
    <div className="max-w-[900px]">
      <p className="text-[11px] font-bold uppercase tracking-wide text-primary">Totul despre baza sportivă</p>
      <h1 className="mt-2 text-[38px] leading-tight font-normal tracking-tight text-heading">Ajutor și regulament</h1>
      <p className="mt-2 text-[15px] text-muted">Regulile rezervărilor, plăților și anulărilor, plus cui scrii dacă ai nevoie de ajutor.</p>

      {error && (
        <p role="alert" className="mt-6 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">
          Regulamentul nu a putut fi încărcat: {error}
        </p>
      )}
      {!rules && !error && <p className="mt-6 text-sm text-muted">Se încarcă regulamentul…</p>}

      {facts.length > 0 && (
        <section aria-label="Cifrele importante" className="mt-7 grid grid-cols-2 gap-3 md:grid-cols-5">
          {facts.map((fact) => (
            <div key={fact.label} className="rounded-xl border border-black/10 bg-white px-4 py-3">
              <p className="text-[24px] leading-none text-primary">{fact.value}</p>
              <p className="mt-1.5 text-[12px] leading-snug text-muted">{fact.label}</p>
            </div>
          ))}
        </section>
      )}

      {rules && rules.rules.length > 0 && (
        <section className="mt-7 rounded-2xl border border-black/10 bg-white p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg text-heading">Regulamentul</h2>
            {rules.version && <span className="text-[12px] text-muted">Versiunea {rules.version}</span>}
          </div>
          {/* Regulile vin de la server și sunt afișate ca text simplu. */}
          <ol className="mt-4 flex flex-col divide-y divide-black/5">
            {rules.rules.map((rule, index) => (
              <li key={`${rule.code}-${index}`} className="flex gap-4 py-3.5">
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-lime text-[12px] font-bold text-heading">
                  {rule.code || index + 1}
                </span>
                <div>
                  <p className="text-[14px] font-semibold text-heading">{rule.title}</p>
                  <p className="mt-1 text-[13px] leading-relaxed text-muted">{rule.description}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}

      <section className="mt-7">
        <h2 className="text-lg text-heading">Ai nevoie de ajutor?</h2>
        <p className="mt-1 text-sm text-muted">Scrie-ne un e-mail și îți răspundem cât de repede putem.</p>
        <div className="mt-3">
          <TeamContacts columns />
        </div>
      </section>

      <section className="mt-7">
        <h2 className="text-lg text-heading">Întrebări frecvente</h2>
        <div className="mt-3">
          <FaqList extended />
        </div>
      </section>
    </div>
  );
}

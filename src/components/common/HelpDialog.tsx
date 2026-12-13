import Button from "./Button";
import Modal from "./Modal";

// Fereastra „Ai nevoie de ajutor?” din pagina de autentificare: cui scrii și răspunsuri rapide.

// Echipa care se ocupă de aplicație. Adresele se schimbă doar aici.
const TEAM = [
  { name: "Sergiu Puiu", email: "sergiu.puiu@student.usv.ro" },
  { name: "Alex-Iustin Moraru", email: "alex.moraru@student.usv.ro" },
  { name: "Samuel Ciobotar", email: "samuel.ciobotar@student.usv.ro" },
];

const FAQ = [
  {
    question: "Nu pot intra în cont",
    answer: "Folosește adresa instituțională: @student.usv.ro pentru studenți sau @usm.ro pentru cadrele didactice.",
  },
  {
    question: "Am o problemă cu o plată",
    answer: "Scrie-ne codul rezervării (ex. USV-1211-184) și ultimele 4 cifre ale cardului. Nu trimite niciodată numărul complet al cardului.",
  },
  {
    question: "Vreau să anulez o rezervare",
    answer: "Din „Programările mele” → Detalii → Anulează rezervarea. Suma plătită se întoarce integral pe card.",
  },
];

const initials = (name: string) =>
  name
    .split(/[\s-]+/)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

export default function HelpDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title="Ai nevoie de ajutor?">
      <p className="text-sm text-muted">Scrie-ne un e-mail și îți răspundem cât de repede putem.</p>

      <ul className="mt-4 flex flex-col gap-2">
        {TEAM.map((person) => (
          <li key={person.email}>
            <a
              href={`mailto:${person.email}?subject=${encodeURIComponent("USV Sport – ajutor")}`}
              className="flex items-center gap-3 rounded-xl border border-black/10 p-3 hover:border-primary hover:bg-bg"
            >
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-lime text-xs font-bold text-sidebar">
                {initials(person.name)}
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-heading">{person.name}</span>
                <span className="block truncate text-[13px] text-primary">{person.email}</span>
              </span>
            </a>
          </li>
        ))}
      </ul>

      <h3 className="mt-5 text-[11px] font-bold uppercase tracking-wide text-primary">Întrebări frecvente</h3>
      <div className="mt-2 flex flex-col gap-2">
        {FAQ.map((item) => (
          <details key={item.question} className="group rounded-xl bg-bg px-4 py-3 text-sm">
            <summary className="cursor-pointer font-medium text-heading marker:text-primary">{item.question}</summary>
            <p className="mt-2 text-[13px] leading-relaxed text-muted">{item.answer}</p>
          </details>
        ))}
      </div>

      <div className="mt-5 flex justify-end">
        <Button onClick={onClose} autoFocus>
          Închide
        </Button>
      </div>
    </Modal>
  );
}

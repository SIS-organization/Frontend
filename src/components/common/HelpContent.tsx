// Conținutul de ajutor folosit în două locuri: fereastra „Ai nevoie de ajutor?” de la
// autentificare și pagina „Ajutor și regulament” (/ajutor). Contactele echipei și
// întrebările frecvente se schimbă doar aici.

// Echipa care se ocupă de aplicație.
const TEAM = [
  { name: "Sergiu Puiu", email: "sergiu.puiu@student.usv.ro" },
  { name: "Alex-Iustin Moraru", email: "alex.moraru@student.usv.ro" },
  { name: "Samuel Ciobotar", email: "samuel.ciobotar@student.usv.ro" },
];

// Întrebările de bază (vizibile și înainte de autentificare).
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

// Întrebările despre funcțiile din aplicație (doar în pagina „Ajutor și regulament”).
const APP_FAQ = [
  {
    question: "Intervalul care îmi trebuie e ocupat",
    answer: "Apasă intervalul „Ocupat” din calendarul facilității și intră pe lista de așteptare. Dacă se eliberează, primești o ofertă în „Notificări”.",
  },
  {
    question: "Unde găsesc chitanța?",
    answer: "În „Plățile mele” sau în „Detalii” la rezervare: butonul „Descarcă PDF”, pentru orice plată încasată.",
  },
  {
    question: "Am găsit ceva stricat la o facilitate",
    answer: "Trimite o sesizare din „Sesizări” (poți adăuga o fotografie). Răspunsul administratorului apare tot acolo.",
  },
  {
    question: "Nu mai vreau notificări pe e-mail",
    answer: "În „Notificări” → „Preferințe” alegi ce categorii vin și pe e-mail. Incidentele urgente vin mereu.",
  },
];

const initials = (name: string) =>
  name
    .split(/[\s-]+/)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

/** Contactele echipei, ca linkuri de e-mail. */
export function TeamContacts({ columns = false }: { columns?: boolean }) {
  return (
    <ul className={columns ? "grid gap-2 sm:grid-cols-3" : "flex flex-col gap-2"}>
      {TEAM.map((person) => (
        <li key={person.email}>
          <a
            href={`mailto:${person.email}?subject=${encodeURIComponent("USV Sport – ajutor")}`}
            className="flex items-center gap-3 rounded-xl border border-black/10 bg-white p-3 hover:border-primary hover:bg-bg"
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
  );
}

/** Întrebările frecvente, ca secțiuni care se deschid; `extended` adaugă și pe cele din aplicație. */
export function FaqList({ extended = false }: { extended?: boolean }) {
  return (
    <div className="flex flex-col gap-2">
      {[...FAQ, ...(extended ? APP_FAQ : [])].map((item) => (
        <details key={item.question} className="group rounded-xl bg-bg px-4 py-3 text-sm">
          <summary className="cursor-pointer font-medium text-heading marker:text-primary">{item.question}</summary>
          <p className="mt-2 text-[13px] leading-relaxed text-muted">{item.answer}</p>
        </details>
      ))}
    </div>
  );
}

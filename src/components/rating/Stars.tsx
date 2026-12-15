// Stelele evaluărilor: afișarea unei note (`Stars`) și alegerea ei (`StarPicker`).

const STAR = "M12 3.5l2.6 5.3 5.9.9-4.25 4.1 1 5.8L12 16.9l-5.25 2.7 1-5.8L3.5 9.7l5.9-.9L12 3.5z";

function Star({ filled, className }: { filled: boolean; className: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
      <path d={STAR} fill={filled ? "#e0a92e" : "none"} stroke={filled ? "#e0a92e" : "#b9c2bf"} strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}

/** O notă afișată (rotunjită la cea mai apropiată stea), cu textul pentru cititoarele de ecran. */
export function Stars({ value, size = "size-4" }: { value: number; size?: string }) {
  const rounded = Math.round(value);
  return (
    <span className="inline-flex items-center gap-0.5" role="img" aria-label={`${value} din 5 stele`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} filled={n <= rounded} className={size} />
      ))}
    </span>
  );
}

const LABELS = ["", "Slab", "Acceptabil", "Bun", "Foarte bun", "Excelent"];

/** Alegerea notei 1–5: un grup de butoane radio, folosibil și de la tastatură. */
export function StarPicker({ value, onChange, disabled }: { value: number; onChange: (score: number) => void; disabled?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <div role="radiogroup" aria-label="Nota" className="flex gap-1">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={`${n} ${n === 1 ? "stea" : "stele"} – ${LABELS[n]}`}
            disabled={disabled}
            onClick={() => onChange(n)}
            className="rounded p-0.5 hover:scale-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50"
          >
            <Star filled={n <= value} className="size-8" />
          </button>
        ))}
      </div>
      <span className="text-[13px] font-semibold text-heading">{LABELS[value] ?? ""}</span>
    </div>
  );
}

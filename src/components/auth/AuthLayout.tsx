import { useState, type ReactNode } from "react";
import campusPhoto from "../../assets/login-campus.jpg";
import HelpDialog from "../common/HelpDialog";
import { ArrowUpRightIcon, DumbbellIcon, PulseIcon, TargetIcon, VolleyballIcon, WavesIcon } from "./LoginIcons";

const sportIcons = [DumbbellIcon, WavesIcon, TargetIcon, VolleyballIcon];

// Cadrul comun al paginilor de autentificare: antetul, fotografia din campus și subsolul.
export default function AuthLayout({ children }: { children: ReactNode }) {
  const [helpOpen, setHelpOpen] = useState(false);

  return (
    <div className="flex min-h-screen flex-col bg-bg">
      <header className="flex h-20 shrink-0 items-center justify-between border-b border-black/10 bg-white px-5 md:px-12">
        <div className="flex items-center gap-3">
          <span className="grid size-[34px] place-items-center rounded-md bg-lime text-heading">
            <PulseIcon className="size-5" />
          </span>
          <span className="flex flex-col">
            <span className="text-xl leading-tight text-heading">USV Sport</span>
            <span className="text-[9px] font-semibold uppercase tracking-wide text-heading/80">Campus în mișcare</span>
          </span>
        </div>

        <div className="flex items-center gap-8 text-xs">
          <span className="hidden text-muted md:inline">Universitatea „Ștefan cel Mare” din Suceava</span>
          <span className="hidden h-5 w-px bg-black/10 md:block" />
          <button
            type="button"
            onClick={() => setHelpOpen(true)}
            className="flex items-center gap-1 font-semibold text-primary hover:underline"
          >
            Ai nevoie de ajutor?
            <ArrowUpRightIcon className="size-3" />
          </button>
        </div>
      </header>

      <main className="flex flex-1 gap-[76px] p-5 md:p-6">
        {/* Cardul din stânga, cu fotografia din campus exportată din designul Figma. */}
        <section className="relative hidden w-[664px] shrink-0 flex-col justify-between overflow-hidden rounded-2xl bg-sidebar p-12 text-white lg:flex">
          <img src={campusPhoto} alt="" className="absolute inset-0 size-full object-cover" />
          <div className="absolute inset-0 bg-linear-to-b from-black/25 via-black/5 to-[#0b202a]/90" />

          <div className="relative flex items-center gap-3">
            <span className="grid size-[46px] place-items-center rounded-md border border-white/60 text-base font-bold">
              USV
            </span>
            <div>
              <p className="text-[13px] font-semibold">Universitatea „Ștefan cel Mare”</p>
              <p className="text-[11px] text-white/60">Suceava · România</p>
            </div>
          </div>

          <div className="relative mt-16 flex flex-col">
            <span className="w-fit rounded bg-lime px-2 py-1 text-[11px] font-semibold uppercase text-heading">
              Campus în mișcare
            </span>
            <h2 className="mt-4 text-5xl leading-[1.1] font-semibold tracking-tight">
              Mai multă mișcare.
              <br />
              Mai aproape de tine.
            </h2>
            <p className="mt-7 max-w-[460px] text-[15px] leading-relaxed text-white/85">
              Teren, fitness, bazin sau sală de sport. Spațiile campusului, într-un singur loc.
            </p>
            <div className="mt-9 flex items-center gap-4">
              {sportIcons.map((SportIcon, index) => (
                <span key={index} className="grid size-11 place-items-center rounded-full border border-white/40">
                  <SportIcon className="size-5" />
                </span>
              ))}
              <span className="ml-1 text-[11px] text-white/70">Un campus. Mai multe posibilități.</span>
            </div>
          </div>
        </section>

        <section className="mx-auto flex w-full max-w-[576px] flex-col self-center py-8 lg:mx-0">
          {children}
        </section>
      </main>

      <footer className="px-5 py-6 text-[11px] text-muted md:px-12">
        <span>© 2026 USV Sport. Universitatea „Ștefan cel Mare” din Suceava.</span>
      </footer>

      <HelpDialog open={helpOpen} onClose={() => setHelpOpen(false)} />
    </div>
  );
}

import { useEffect } from "react";

// Blocarea derulării paginii din spatele unei ferestre (popup). Cât timp `active` e true,
// pagina nu se mai derulează; lățimea barei de derulare devine spațiu în dreapta, ca
// pagina din spate să nu „sară” în lateral. Mai multe ferestre deschise una peste alta
// împart aceeași blocare (un contor), iar valorile inițiale revin doar la ultima închidere.

let locks = 0;
let saved: { overflow: string; paddingRight: string } | null = null;

export function useScrollLock(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const root = document.documentElement;
    if (locks === 0) {
      const scrollbar = window.innerWidth - root.clientWidth;
      saved = { overflow: root.style.overflow, paddingRight: root.style.paddingRight };
      root.style.overflow = "hidden";
      if (scrollbar > 0) root.style.paddingRight = `${scrollbar}px`;
    }
    locks += 1;
    return () => {
      locks -= 1;
      if (locks === 0 && saved) {
        root.style.overflow = saved.overflow;
        root.style.paddingRight = saved.paddingRight;
        saved = null;
      }
    };
  }, [active]);
}

import { useEffect } from "react";
import { jeKlavesniceOtevrena, jeTextovePole } from "../lib/klavesnice";

/**
 * Marks `html.klavesnice` while the phone keyboard is open. The styles in
 * nocturne.css then hide the bottom bar and give its place to the page, so
 * only the text field moves up.
 */
export function useKlavesnice(): void {
  useEffect(() => {
    const vyrez = window.visualViewport;
    if (vyrez === null || !window.matchMedia("(pointer: coarse)").matches) return;
    const html = document.documentElement;
    let sirka = window.innerWidth;
    let plnaVyska = 0;
    let otevrena = false;
    let casovac = 0;

    function zmer(): void {
      if (vyrez === null) return;
      // Pinch zoom shrinks the viewport too, the scale cancels it out.
      const vyska = vyrez.height * vyrez.scale;
      if (window.innerWidth !== sirka) {
        sirka = window.innerWidth;
        plnaVyska = 0;
      }
      plnaVyska = Math.max(plnaVyska, vyska);
      otevrena = jeKlavesniceOtevrena({ vyska, plnaVyska, pise: jeTextovePole(document.activeElement), byla: otevrena });
      html.classList.toggle("klavesnice", otevrena);
      // Android shrinks the page itself. iOS lays the keyboard over it and pans
      // the page, so the chat gets the visible height and the pan is undone.
      if (otevrena && window.innerHeight - vyska > 1 && vyrez.scale === 1) {
        html.style.setProperty("--vyska-okna", `${String(Math.round(vyska))}px`);
        if (document.querySelector("[data-vyska-okna]") !== null) window.scrollTo(0, 0);
      } else {
        html.style.removeProperty("--vyska-okna");
      }
    }

    // A window resized for another reason (split screen) must not keep the bar hidden.
    function poOpusteni(): void {
      window.clearTimeout(casovac);
      casovac = window.setTimeout(() => {
        if (jeTextovePole(document.activeElement)) return;
        plnaVyska = 0;
        zmer();
      }, 700);
    }

    zmer();
    vyrez.addEventListener("resize", zmer);
    // iOS may pan the page after the keyboard is already open.
    vyrez.addEventListener("scroll", zmer);
    document.addEventListener("focusin", zmer);
    document.addEventListener("focusout", poOpusteni);
    return () => {
      window.clearTimeout(casovac);
      vyrez.removeEventListener("resize", zmer);
      vyrez.removeEventListener("scroll", zmer);
      document.removeEventListener("focusin", zmer);
      document.removeEventListener("focusout", poOpusteni);
      html.classList.remove("klavesnice");
      html.style.removeProperty("--vyska-okna");
    };
  }, []);
}

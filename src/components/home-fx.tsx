"use client";

import { useEffect } from "react";

/**
 * The home page's two small motions (src/app/(home)/page.tsx), nothing else:
 *
 *   - numbers with `data-count` count up from 0 the first time they scroll
 *     into view (the server already rendered the real number, so without
 *     JavaScript or with reduced motion it simply stays);
 *   - the hero's layers follow the pointer a little (`--mx`/`--my`, -1..1 on
 *     `.hx-hero`; the CSS decides how far each layer moves). Mouse only.
 */
export function HomeFx({ locale }: { locale: string }) {
  useEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (still) return;

    /* Count-up */
    const fmt = new Intl.NumberFormat(locale);
    const run = (el: HTMLElement) => {
      const to = Number(el.dataset.count);
      if (!Number.isFinite(to) || to <= 0) return;
      const start = performance.now(), ms = 1400;
      const step = (now: number) => {
        const t = Math.min(1, (now - start) / ms);
        el.textContent = fmt.format(Math.round(to * (1 - Math.pow(1 - t, 3))));
        if (t < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    };
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        io.unobserve(e.target);
        run(e.target as HTMLElement);
      }
    }, { threshold: 0.4 });
    document.querySelectorAll<HTMLElement>("[data-count]").forEach((el) => io.observe(el));

    /* Pointer parallax */
    const hero = document.querySelector<HTMLElement>(".hx-hero");
    let frame = 0;
    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || !hero) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const r = hero.getBoundingClientRect();
        hero.style.setProperty("--mx", (((e.clientX - r.left) / r.width) * 2 - 1).toFixed(3));
        hero.style.setProperty("--my", (((e.clientY - r.top) / r.height) * 2 - 1).toFixed(3));
      });
    };
    hero?.addEventListener("pointermove", move);
    return () => {
      io.disconnect();
      hero?.removeEventListener("pointermove", move);
      cancelAnimationFrame(frame);
    };
  }, [locale]);
  return null;
}

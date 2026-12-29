import { clsx } from "clsx"
import { extendTailwindMerge } from "tailwind-merge"

/* The theme adds text sizes (design/tokens.json → --text-*). tailwind-merge must know they are SIZES, or it treats
   `text-footnote` as a colour and drops it when a real text colour follows in the same cn() call. */
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: { "font-size": [{ text: ["micro", "footnote", "callout"] }] },
    /* design/tokens.json radius.card / radius.dialog / radius.pill: tell tailwind-merge they are radii so a later
       `rounded-card` replaces an earlier `rounded-md` instead of both being kept. */
    theme: { radius: ["card", "dialog", "pill"] },
  },
})

/** Merge class names; later Tailwind utilities win over earlier ones. */
export function cn(...inputs) {
  return twMerge(clsx(inputs))
}
